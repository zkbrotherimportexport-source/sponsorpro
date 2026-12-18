import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type Unsubscribe,
  onSnapshot,
} from "firebase/firestore";
import { db } from "./client";
import type {
  AlertRecord,
  ApplicationRecord,
  AuditAction,
  AuditLog,
  CosAllocation,
  CosFeeLineItem,
  CosPaymentConfigSettings,
  CosPaymentStatus,
  CosPaymentTransaction,
  IntegrationSettings,
  OrgSettings,
  ProofVerificationStatus,
  QuotaSettings,
  TeamUser,
  UserRole,
  Worker,
  WorkerDocument,
} from "@/types";
import {
  CORE_EXPANSION_RECORDS,
  DEFAULT_INTEGRATION_SETTINGS,
  DEFAULT_ORG_SETTINGS,
  DEFAULT_QUOTA_SETTINGS,
  getTotalQuotaCap,
  isCoreExpansionCosNumber,
  isLegacyTestWorker,
  isMuhammadZulKashifCos,
  isMuhammadZulKashifWorker,
  normalizeBrandPrefix,
  normalizeVisaRoute,
  sanitizeIntegrationSettings,
  sanitizeOrgSettings,
  sanitizeQuotaSettings,
  STANDARD_WORKER_SALARY_GBP,
} from "@/lib/constants";
import {
  computeOutstandingBalance,
  DEFAULT_COS_FEE_GBP,
  DEFAULT_COS_PAYMENT_CONFIG,
  generateReceiptNumber,
  isLegacySeed600FeeConfig,
  normalizeCosPaymentConfig,
  normalizeLegacyCosPaymentRecord,
  normalizeLegacyCosTxRecord,
  validatePaymentVerificationGate,
} from "@/lib/cos-payment";
import {
  buildWorkerRestoreFields,
  isZahoorKhanRecord,
  resolveRestoredApplicationStage,
  resolveRestoredCosStatus,
  shouldAutoRestoreZahoorKhan,
} from "@/lib/delete-recovery";
import { deriveVisaStatus } from "@/lib/utils";

export interface ActorMeta {
  uid: string;
  name: string;
  email: string;
  role: UserRole;
}

export async function writeAuditLog(
  actor: ActorMeta,
  entry: {
    action: AuditAction;
    entityType: AuditLog["entityType"];
    entityId: string;
    entityName: string;
    details: string;
  }
) {
  await addDoc(collection(db, "auditLogs"), {
    actorUid: actor.uid,
    actorName: actor.name,
    actorEmail: actor.email,
    actorRole: actor.role,
    action: entry.action,
    entityType: entry.entityType,
    entityId: entry.entityId,
    entityName: entry.entityName,
    details: entry.details,
    createdAt: new Date().toISOString(),
    serverTs: serverTimestamp(),
  });
}

// ---------- User & Bootstrap Helpers ----------

export async function getUserProfile(uid: string): Promise<TeamUser | null> {
  const snap = await getDoc(doc(db, "users", uid));
  if (!snap.exists()) return null;
  return { ...(snap.data() as TeamUser), uid: snap.id };
}

export async function isBootstrapClaimed(): Promise<boolean> {
  const snap = await getDoc(doc(db, "metadata", "bootstrap"));
  return snap.exists();
}

export async function createOrBootstrapUserProfile(params: {
  uid: string;
  email: string;
  fullName: string;
  department?: string;
  phone?: string;
}): Promise<TeamUser> {
  const existing = await getUserProfile(params.uid);
  if (existing) return existing;

  const claimed = await isBootstrapClaimed();
  const now = new Date().toISOString();
  const role: UserRole = claimed ? "Staff" : "Admin";

  const rawName = (params.fullName || params.email.split("@")[0] || "UK Visas & Immigration User").trim();
  const safeName = rawName.length >= 2 ? rawName : `${rawName} User`;

  const profile: TeamUser = {
    uid: params.uid,
    email: params.email.trim().toLowerCase(),
    fullName: safeName,
    role,
    department: params.department?.trim() || "Compliance & Operations",
    phone: params.phone?.trim() || "",
    active: true,
    createdAt: now,
    updatedAt: now,
  };

  if (!claimed) {
    // Commit user profile + bootstrap lock first so security rules see the Admin profile before seeding settings
    const userBatch = writeBatch(db);
    userBatch.set(doc(db, "users", params.uid), profile);
    userBatch.set(doc(db, "metadata", "bootstrap"), {
      claimedByUid: params.uid,
      claimedByEmail: profile.email,
      claimedAt: now,
    });
    await userBatch.commit();

    const settingsBatch = writeBatch(db);
    settingsBatch.set(doc(db, "settings", "organization"), DEFAULT_ORG_SETTINGS, { merge: true });
    settingsBatch.set(doc(db, "settings", "quotas"), DEFAULT_QUOTA_SETTINGS, { merge: true });
    settingsBatch.set(doc(db, "settings", "integrations"), DEFAULT_INTEGRATION_SETTINGS, { merge: true });
    settingsBatch.set(doc(db, "settings", "paymentConfig"), DEFAULT_COS_PAYMENT_CONFIG, { merge: true });
    await settingsBatch.commit().catch(() => {
      // Non-fatal: in-memory defaults cover missing settings docs until saved
    });
  } else {
    await setDoc(doc(db, "users", params.uid), profile);
  }

  return profile;
}

export async function updateOwnUserProfile(
  uid: string,
  updates: { fullName: string; department: string; phone: string },
  actor: ActorMeta
): Promise<void> {
  await updateDoc(doc(db, "users", uid), {
    fullName: updates.fullName.trim(),
    department: updates.department.trim(),
    phone: updates.phone.trim(),
    updatedAt: new Date().toISOString(),
  });
  await writeAuditLog(actor, {
    action: "UPDATE",
    entityType: "User",
    entityId: uid,
    entityName: updates.fullName.trim(),
    details: "Updated own user profile details",
  });
}

// ---------- Duplicate & Quota Validators ----------

async function assertNoDuplicateWorker(
  candidate: { employeeCode: string; passportNumber: string; email: string },
  excludeId?: string
): Promise<void> {
  const code = candidate.employeeCode.trim().toUpperCase();
  const passport = candidate.passportNumber.trim().toUpperCase();
  const email = candidate.email.trim().toLowerCase();

  const allSnap = await getDocs(collection(db, "workers"));
  for (const d of allSnap.docs) {
    if (excludeId && d.id === excludeId) continue;
    const w = d.data() as Worker;
    if (w.archived || isLegacyTestWorker(w)) continue;
    if ((w.employeeCode || "").trim().toUpperCase() === code) {
      throw new Error(`Duplicate employee code: "${code}" is already assigned to ${w.fullName}.`);
    }
    if ((w.passportNumber || "").trim().toUpperCase() === passport) {
      throw new Error(`Duplicate passport number: "${passport}" already exists on ${w.fullName}.`);
    }
    if ((w.email || "").trim().toLowerCase() === email) {
      throw new Error(`Duplicate worker email: "${email}" is already registered to ${w.fullName}.`);
    }
  }
}

async function assertValidCosAndQuota(
  candidate: {
    cosNumber: string;
    cosType: CosAllocation["cosType"];
    status: CosAllocation["status"];
    workerId: string;
  },
  excludeCosId?: string
): Promise<void> {
  const cosRefUpper = candidate.cosNumber.trim().toUpperCase();
  const [cosSnap, quotaSnap] = await Promise.all([
    getDocs(collection(db, "cosAllocations")),
    getDoc(doc(db, "settings", "quotas")),
  ]);

  let activeCountOfType = 0;
  let totalActiveUsed = 0;
  for (const d of cosSnap.docs) {
    const existing = d.data() as CosAllocation;
    if (d.id !== excludeCosId) {
      if ((existing.cosNumber || "").trim().toUpperCase() === cosRefUpper) {
        throw new Error(`Duplicate CoS reference: "${cosRefUpper}" already exists.`);
      }
      if (
        candidate.workerId &&
        existing.workerId === candidate.workerId &&
        (existing.status === "Assigned" || existing.status === "Used") &&
        (candidate.status === "Assigned" || candidate.status === "Used")
      ) {
        // Allowed only if replacing/updating, warn when duplicate active CoS is assigned to same worker
        if (existing.cosNumber !== cosRefUpper && existing.status === "Assigned") {
          throw new Error(
            `Worker already holds an active Assigned CoS (${existing.cosNumber}). Mark it Used or Withdrawn first.`
          );
        }
      }
      if (existing.status === "Assigned" || existing.status === "Used") {
        totalActiveUsed++;
        if (existing.cosType === candidate.cosType) {
          activeCountOfType++;
        }
      }
    }
  }

  if (candidate.status === "Assigned" || candidate.status === "Used") {
    const rawQuota = quotaSnap.exists()
      ? { ...DEFAULT_QUOTA_SETTINGS, ...(quotaSnap.data() as Partial<QuotaSettings>) }
      : DEFAULT_QUOTA_SETTINGS;
    const quota = sanitizeQuotaSettings(rawQuota);
    const cap =
      candidate.cosType === "Defined"
        ? quota.definedQuotaTotal
        : quota.undefinedQuotaTotal;
    if (activeCountOfType + 1 > cap) {
      throw new Error(
        `${candidate.cosType} CoS quota reached (${activeCountOfType}/${cap}). Increase the annual quota cap before assigning another ${candidate.cosType} CoS.`
      );
    }
    const totalCap = getTotalQuotaCap(quota);
    if (totalActiveUsed + 1 > totalCap) {
      throw new Error(
        `Annual sponsor licence quota reached (${totalActiveUsed}/${totalCap}). Increase the quota cap before assigning another CoS.`
      );
    }
  }
}

async function assertNoDuplicateApplication(
  referenceNumber: string,
  excludeId?: string
): Promise<void> {
  const refUpper = referenceNumber.trim().toUpperCase();
  const snap = await getDocs(
    query(collection(db, "applications"), where("referenceNumber", "==", refUpper))
  );
  for (const d of snap.docs) {
    if (!excludeId || d.id !== excludeId) {
      throw new Error(`Duplicate application reference "${refUpper}" already exists.`);
    }
  }
}

// ---------- Workers ----------

async function syncWorkerCosInBatch(
  batch: ReturnType<typeof writeBatch>,
  params: {
    workerId: string;
    workerName: string;
    nextCosNumber: string;
    prevCosId?: string;
    actor: ActorMeta;
    now: string;
  }
): Promise<string> {
  const { workerId, workerName, nextCosNumber, prevCosId, actor, now } = params;
  if (actor.role !== "Admin" && actor.role !== "Manager") {
    return prevCosId && nextCosNumber ? prevCosId : "";
  }

  const cosRefUpper = nextCosNumber.trim().toUpperCase();
  let resolvedCosId = "";

  if (cosRefUpper) {
    const matchSnap = await getDocs(
      query(collection(db, "cosAllocations"), where("cosNumber", "==", cosRefUpper))
    );
    const cosDoc = matchSnap.docs[0];
    if (cosDoc) {
      const cosData = cosDoc.data() as CosAllocation;
      if (
        !cosData.workerId ||
        cosData.workerId === workerId ||
        cosData.status === "Available" ||
        cosData.status === "Draft"
      ) {
        if (cosData.status === "Available" || cosData.status === "Draft") {
          await assertValidCosAndQuota(
            {
              cosNumber: cosRefUpper,
              cosType: cosData.cosType,
              status: "Assigned",
              workerId,
            },
            cosDoc.id
          );
        }
        batch.update(cosDoc.ref, {
          workerId,
          workerName,
          status: cosData.status === "Used" ? "Used" : "Assigned",
          updatedBy: actor.uid,
          updatedAt: now,
        });
        resolvedCosId = cosDoc.id;
      }
    }
  }

  if (prevCosId && prevCosId !== resolvedCosId) {
    const prevCosSnap = await getDoc(doc(db, "cosAllocations", prevCosId));
    if (prevCosSnap.exists()) {
      const prevData = prevCosSnap.data() as CosAllocation;
      if (prevData.workerId === workerId) {
        batch.update(prevCosSnap.ref, {
          workerId: "",
          workerName: "",
          status: prevData.status === "Assigned" ? "Available" : prevData.status,
          updatedBy: actor.uid,
          updatedAt: now,
        });
      }
    }
  }

  return resolvedCosId;
}

export async function createWorker(
  data: Omit<Worker, "id" | "createdAt" | "updatedAt" | "createdBy" | "remindersSent">,
  actor: ActorMeta
): Promise<string> {
  const normalized = {
    ...data,
    employeeCode: data.employeeCode.trim().toUpperCase(),
    passportNumber: data.passportNumber.trim().toUpperCase(),
    visaNumber: data.visaNumber.trim().toUpperCase(),
    cosNumber: (data.cosNumber || "").trim().toUpperCase(),
    email: data.email.trim().toLowerCase(),
  };

  await assertNoDuplicateWorker(normalized);

  const now = new Date().toISOString();
  const workerRef = doc(collection(db, "workers"));
  const batch = writeBatch(db);
  const resolvedCosId = await syncWorkerCosInBatch(batch, {
    workerId: workerRef.id,
    workerName: normalized.fullName,
    nextCosNumber: normalized.cosNumber,
    actor,
    now,
  });

  batch.set(workerRef, {
    ...normalized,
    salaryStandardized1035: true,
    cosId: resolvedCosId || normalized.cosId || "",
    remindersSent: {},
    createdBy: actor.uid,
    updatedBy: actor.uid,
    updatedByName: actor.name,
    createdAt: now,
    updatedAt: now,
  });
  await batch.commit();

  await writeAuditLog(actor, {
    action: "CREATE",
    entityType: "Worker",
    entityId: workerRef.id,
    entityName: normalized.fullName,
    details: `Created sponsored worker ${normalized.fullName} (${normalized.employeeCode}) on ${normalized.visaType}`,
  });
  return workerRef.id;
}

export async function updateWorker(
  id: string,
  data: Partial<Worker>,
  actor: ActorMeta
): Promise<void> {
  const existingSnap = await getDoc(doc(db, "workers", id));
  if (!existingSnap.exists()) {
    throw new Error("Worker record no longer exists.");
  }
  const current = existingSnap.data() as Worker;

  const normalized: Partial<Worker> = { ...data };
  if (typeof normalized.employeeCode === "string") {
    normalized.employeeCode = normalized.employeeCode.trim().toUpperCase();
  }
  if (typeof normalized.passportNumber === "string") {
    normalized.passportNumber = normalized.passportNumber.trim().toUpperCase();
  }
  if (typeof normalized.visaNumber === "string") {
    normalized.visaNumber = normalized.visaNumber.trim().toUpperCase();
  }
  if (typeof normalized.cosNumber === "string") {
    normalized.cosNumber = normalized.cosNumber.trim().toUpperCase();
  }
  if (typeof normalized.email === "string") {
    normalized.email = normalized.email.trim().toLowerCase();
  }

  await assertNoDuplicateWorker(
    {
      employeeCode: normalized.employeeCode ?? current.employeeCode,
      passportNumber: normalized.passportNumber ?? current.passportNumber,
      email: normalized.email ?? current.email,
    },
    id
  );

  const now = new Date().toISOString();
  const batch = writeBatch(db);
  const newName = normalized.fullName ?? current.fullName;
  const newEmail = normalized.email ?? current.email;

  if (typeof normalized.cosNumber === "string" && normalized.cosNumber !== (current.cosNumber || "")) {
    normalized.cosId = await syncWorkerCosInBatch(batch, {
      workerId: id,
      workerName: newName,
      nextCosNumber: normalized.cosNumber,
      prevCosId: current.cosId,
      actor,
      now,
    });
  }

  batch.update(doc(db, "workers", id), {
    ...normalized,
    salaryStandardized1035: true,
    ...(isMuhammadZulKashifWorker({
      employeeCode: normalized.employeeCode ?? current.employeeCode,
      fullName: newName,
      email: newEmail,
      cosNumber: normalized.cosNumber ?? current.cosNumber,
    })
      ? { zulDirectorMigrated20261218: true }
      : {}),
    updatedBy: actor.uid,
    updatedByName: actor.name,
    updatedAt: now,
  });

  // Maintain referential consistency if name or email changed
  if (newName !== current.fullName || newEmail !== current.email) {
    const [cosSnap, docSnap, appSnap] = await Promise.all([
      getDocs(query(collection(db, "cosAllocations"), where("workerId", "==", id))),
      getDocs(query(collection(db, "documents"), where("workerId", "==", id))),
      getDocs(query(collection(db, "applications"), where("workerId", "==", id))),
    ]);

    cosSnap.docs.forEach((d) =>
      batch.update(d.ref, { workerName: newName, updatedAt: now })
    );
    docSnap.docs.forEach((d) =>
      batch.update(d.ref, { workerName: newName })
    );
    appSnap.docs.forEach((d) =>
      batch.update(d.ref, {
        workerName: newName,
        workerEmail: newEmail,
        updatedAt: now,
      })
    );
  }

  await batch.commit();

  await writeAuditLog(actor, {
    action: "UPDATE",
    entityType: "Worker",
    entityId: id,
    entityName: newName,
    details: `Updated worker profile (${Object.keys(normalized).join(", ")})`,
  });
}

export async function deleteWorker(
  id: string,
  workerName: string,
  actor: ActorMeta
): Promise<void> {
  const now = new Date().toISOString();
  const [workerSnap, cosSnap, docSnap, appSnap] = await Promise.all([
    getDoc(doc(db, "workers", id)),
    getDocs(query(collection(db, "cosAllocations"), where("workerId", "==", id))),
    getDocs(query(collection(db, "documents"), where("workerId", "==", id))),
    getDocs(query(collection(db, "applications"), where("workerId", "==", id))),
  ]);

  const currentWorker = workerSnap.exists() ? (workerSnap.data() as Worker) : null;
  const isPrivileged = actor.role === "Admin" || actor.role === "Manager";
  const batch = writeBatch(db);

  batch.update(doc(db, "workers", id), {
    archived: true,
    archivedAt: now,
    archivedBy: actor.uid,
    archivedCosNumber: currentWorker?.cosNumber || "",
    archivedCosId: currentWorker?.cosId || "",
    cosId: "",
    cosNumber: "",
    updatedBy: actor.uid,
    updatedByName: actor.name,
    updatedAt: now,
  });

  if (isPrivileged) {
    cosSnap.docs.forEach((d) => {
      const c = d.data() as CosAllocation;
      batch.update(d.ref, {
        workerId: "",
        workerName: "",
        status: c.status === "Assigned" ? "Available" : c.status,
        updatedAt: now,
      });
    });
  }

  docSnap.docs.forEach((d) => {
    const docData = d.data() as WorkerDocument;
    if (!docData.archived) {
      batch.update(d.ref, {
        archived: true,
        archivedAt: now,
        archivedBy: actor.uid,
      });
    }
  });

  appSnap.docs.forEach((d) => {
    const app = d.data() as ApplicationRecord;
    if (!app.archived && (isPrivileged || (app.status !== "Approved" && app.status !== "Rejected"))) {
      batch.update(d.ref, {
        archivedPreviousStatus: app.status,
        status: "Withdrawn",
        archived: true,
        archivedAt: now,
        archivedBy: actor.uid,
        updatedBy: actor.uid,
        updatedAt: now,
      });
    }
  });

  await batch.commit();

  await writeAuditLog(actor, {
    action: "DELETE",
    entityType: "Worker",
    entityId: id,
    entityName: workerName,
    details: `Moved worker ${workerName} to Recently Deleted (archived ${docSnap.size} document(s) & ${appSnap.size} application(s))`,
  });
}

export async function restoreWorker(
  id: string,
  actor: ActorMeta
): Promise<{ workerName: string }> {
  const now = new Date().toISOString();
  const [workerSnap, docSnap, appSnap, cosSnap] = await Promise.all([
    getDoc(doc(db, "workers", id)),
    getDocs(query(collection(db, "documents"), where("workerId", "==", id))),
    getDocs(query(collection(db, "applications"), where("workerId", "==", id))),
    getDocs(collection(db, "cosAllocations")),
  ]);

  if (!workerSnap.exists()) {
    throw new Error("Worker record no longer exists and cannot be restored.");
  }

  const current = workerSnap.data() as Worker;
  const targetCosNum = (current.archivedCosNumber || current.cosNumber || "")
    .trim()
    .toUpperCase();
  const matchedCosDoc = cosSnap.docs.find((d) => {
    const c = d.data() as CosAllocation;
    if (c.archived) return false;
    if (current.archivedCosId && d.id === current.archivedCosId) return true;
    if (targetCosNum && (c.cosNumber || "").trim().toUpperCase() === targetCosNum) return true;
    return c.workerId === id || (c.workerName || "").trim().toLowerCase() === current.fullName.trim().toLowerCase();
  });

  const matchedCos = matchedCosDoc
    ? { id: matchedCosDoc.id, cosNumber: (matchedCosDoc.data() as CosAllocation).cosNumber }
    : null;

  const restoreFields = buildWorkerRestoreFields({
    worker: current,
    matchedCos,
    actorUid: actor.uid,
    actorName: actor.name,
    now,
  });

  const isPrivileged = actor.role === "Admin" || actor.role === "Manager";
  const batch = writeBatch(db);
  batch.update(doc(db, "workers", id), {
    ...restoreFields,
    ...(isZahoorKhanRecord(current) ? { zahoorRestored20261217: true } : {}),
  });

  if (isPrivileged && restoreFields.cosId && matchedCosDoc) {
    const c = matchedCosDoc.data() as CosAllocation;
    if (!c.workerId || c.workerId === id) {
      batch.update(matchedCosDoc.ref, {
        workerId: id,
        workerName: current.fullName,
        status: c.status === "Available" ? "Assigned" : c.status,
        updatedBy: actor.uid,
        updatedAt: now,
      });
    }
  }

  docSnap.docs.forEach((d) => {
    const docData = d.data() as WorkerDocument;
    if (docData.archived) {
      batch.update(d.ref, {
        archived: false,
        archivedAt: "",
        archivedBy: "",
      });
    }
  });

  appSnap.docs.forEach((d) => {
    const app = d.data() as ApplicationRecord;
    const restoredStage = resolveRestoredApplicationStage(app.archivedPreviousStatus);
    if (
      app.archived &&
      (isPrivileged ||
        (app.status !== "Approved" &&
          app.status !== "Rejected" &&
          restoredStage !== "Approved" &&
          restoredStage !== "Rejected"))
    ) {
      batch.update(d.ref, {
        archived: false,
        archivedAt: "",
        archivedBy: "",
        status: restoredStage,
        updatedBy: actor.uid,
        updatedAt: now,
      });
    }
  });

  await batch.commit();

  await writeAuditLog(actor, {
    action: "RESTORE",
    entityType: "Worker",
    entityId: id,
    entityName: current.fullName,
    details: `Restored worker ${current.fullName} (${current.employeeCode}) from Recently Deleted`,
  });

  return { workerName: current.fullName };
}

// ---------- Documents ----------

export async function saveWorkerDocument(
  data: Omit<WorkerDocument, "id" | "uploadedAt" | "uploadedBy" | "uploadedByName">,
  actor: ActorMeta
): Promise<string> {
  const now = new Date().toISOString();
  const ref = await addDoc(collection(db, "documents"), {
    ...data,
    uploadedBy: actor.uid,
    uploadedByName: actor.name,
    uploadedAt: now,
  });
  await writeAuditLog(actor, {
    action: "UPLOAD",
    entityType: "Document",
    entityId: ref.id,
    entityName: `${data.docType} — ${data.workerName}`,
    details: `Uploaded ${data.fileName} (${data.docType}) to Cloudinary`,
  });
  return ref.id;
}

export async function updateWorkerDocument(
  id: string,
  data: Partial<WorkerDocument>,
  actor: ActorMeta
): Promise<void> {
  await updateDoc(doc(db, "documents", id), data);
  await writeAuditLog(actor, {
    action: "UPDATE",
    entityType: "Document",
    entityId: id,
    entityName: data.fileName || id,
    details: `Updated document compliance status`,
  });
}

export async function deleteWorkerDocument(
  id: string,
  label: string,
  actor: ActorMeta
): Promise<void> {
  const now = new Date().toISOString();
  await updateDoc(doc(db, "documents", id), {
    archived: true,
    archivedAt: now,
    archivedBy: actor.uid,
  });
  await writeAuditLog(actor, {
    action: "DELETE",
    entityType: "Document",
    entityId: id,
    entityName: label,
    details: `Moved document ${label} to Recently Deleted`,
  });
}

export async function restoreWorkerDocument(
  id: string,
  label: string,
  actor: ActorMeta
): Promise<void> {
  await updateDoc(doc(db, "documents", id), {
    archived: false,
    archivedAt: "",
    archivedBy: "",
  });
  await writeAuditLog(actor, {
    action: "RESTORE",
    entityType: "Document",
    entityId: id,
    entityName: label,
    details: `Restored document ${label} from Recently Deleted`,
  });
}

// ---------- CoS Allocations ----------

export async function createCosAllocation(
  data: Omit<CosAllocation, "id" | "createdAt" | "updatedAt" | "assignedBy">,
  actor: ActorMeta
): Promise<string> {
  const normalized = {
    ...data,
    cosNumber: data.cosNumber.trim().toUpperCase(),
  };

  await assertValidCosAndQuota({
    cosNumber: normalized.cosNumber,
    cosType: normalized.cosType,
    status: normalized.status,
    workerId: normalized.workerId,
  });

  const now = new Date().toISOString();
  const isPaid = normalized.paymentStatus === "Paid";
  const batch = writeBatch(db);
  const cosRef = doc(collection(db, "cosAllocations"));
  batch.set(cosRef, {
    ...normalized,
    default1035PaidMigrated: true,
    ...(isPaid
      ? {
          paidAt: normalized.paidAt || now,
          paidBy: normalized.paidBy || actor.uid,
          paidByName: normalized.paidByName || actor.name,
        }
      : {}),
    assignedBy: actor.name,
    createdBy: actor.uid,
    updatedBy: actor.uid,
    createdAt: now,
    updatedAt: now,
  });

  if (
    normalized.workerId &&
    (normalized.status === "Assigned" || normalized.status === "Used")
  ) {
    batch.update(doc(db, "workers", normalized.workerId), {
      cosNumber: normalized.cosNumber,
      cosId: cosRef.id,
      updatedBy: actor.uid,
      updatedByName: actor.name,
      updatedAt: now,
    });
  }

  await batch.commit();
  const payNote =
    isPaid && typeof normalized.paymentAmountGbp === "number"
      ? ` · Paid £${normalized.paymentAmountGbp}${normalized.paymentReference ? ` (${normalized.paymentReference})` : ""}`
      : "";
  await writeAuditLog(actor, {
    action: "CREATE",
    entityType: "CoS",
    entityId: cosRef.id,
    entityName: normalized.cosNumber,
    details: `Created ${normalized.cosType} CoS ${normalized.cosNumber} (${normalized.status})${normalized.workerName ? ` for ${normalized.workerName}` : ""}${payNote}`,
  });
  return cosRef.id;
}

export async function updateCosAllocation(
  id: string,
  data: Partial<CosAllocation>,
  actor: ActorMeta
): Promise<void> {
  const existingSnap = await getDoc(doc(db, "cosAllocations", id));
  if (!existingSnap.exists()) {
    throw new Error("CoS allocation record no longer exists.");
  }
  const current = existingSnap.data() as CosAllocation;

  const nextCosNumber = (data.cosNumber ?? current.cosNumber).trim().toUpperCase();
  const nextCosType = data.cosType ?? current.cosType;
  const nextStatus = data.status ?? current.status;
  const nextWorkerId = data.workerId ?? current.workerId;

  await assertValidCosAndQuota(
    {
      cosNumber: nextCosNumber,
      cosType: nextCosType,
      status: nextStatus,
      workerId: nextWorkerId,
    },
    id
  );

  const now = new Date().toISOString();
  const markedPaidNow =
    data.paymentStatus === "Paid" && current.paymentStatus !== "Paid";
  const batch = writeBatch(db);
  batch.update(doc(db, "cosAllocations", id), {
    ...data,
    default1035PaidMigrated: true,
    ...(markedPaidNow
      ? {
          paidAt: data.paidAt || now,
          paidBy: data.paidBy || actor.uid,
          paidByName: data.paidByName || actor.name,
        }
      : {}),
    cosNumber: nextCosNumber,
    ...(isMuhammadZulKashifCos({
      cosNumber: nextCosNumber,
      workerName: data.workerName ?? current.workerName,
    })
      ? { zulDirectorMigrated20261218: true }
      : {}),
    ...(isCoreExpansionCosNumber(nextCosNumber)
      ? { coreDefinedCosMigrated20261218: true }
      : {}),
    updatedBy: actor.uid,
    updatedAt: now,
  });

  // Unlink previous worker if reassigned or unassigned
  if (
    current.workerId &&
    (current.workerId !== nextWorkerId ||
      !["Assigned", "Used"].includes(nextStatus))
  ) {
    const prevWorkerSnap = await getDoc(doc(db, "workers", current.workerId));
    if (prevWorkerSnap.exists()) {
      batch.update(prevWorkerSnap.ref, {
        cosNumber: "",
        cosId: "",
        updatedAt: now,
      });
    }
  }

  if (nextWorkerId && ["Assigned", "Used"].includes(nextStatus)) {
    batch.update(doc(db, "workers", nextWorkerId), {
      cosNumber: nextCosNumber,
      cosId: id,
      updatedBy: actor.uid,
      updatedByName: actor.name,
      updatedAt: now,
    });
  }

  await batch.commit();
  await writeAuditLog(actor, {
    action: "UPDATE",
    entityType: "CoS",
    entityId: id,
    entityName: nextCosNumber,
    details: `Updated CoS allocation (${nextStatus})`,
  });
}

export async function recordCosPayment(
  id: string,
  payment: {
    paymentStatus: NonNullable<CosAllocation["paymentStatus"]>;
    feeTier: NonNullable<CosAllocation["feeTier"]>;
    sponsorSize: NonNullable<CosAllocation["sponsorSize"]>;
    iscDurationYears: number;
    iscExempt: boolean;
    priorityService: boolean;
    cosFeeGbp: number;
    iscFeeGbp: number;
    priorityFeeGbp: number;
    paymentAmountGbp: number;
    paymentMethodId?: string;
    paymentMethod: CosAllocation["paymentMethod"];
    paymentReference: string;
    payerName: string;
    cardLast4: string;
    paymentNotes: string;
    selectedFeeIds?: string[];
    feeLineItems?: CosFeeLineItem[];
    proofUrl?: string;
    proofFileName?: string;
    proofPublicId?: string;
    proofStatus?: ProofVerificationStatus;
    verificationConfirmed?: boolean;
    verificationNote?: string;
    rejectionReason?: string;
  },
  opts: { issueOnPayment?: boolean },
  actor: ActorMeta
): Promise<{ nextStatus: CosAllocation["status"]; paidAt: string; receiptNumber: string }> {
  const existingSnap = await getDoc(doc(db, "cosAllocations", id));
  if (!existingSnap.exists()) {
    throw new Error("CoS allocation record no longer exists.");
  }
  const current = existingSnap.data() as CosAllocation;

  if (
    payment.paymentStatus === "Paid" ||
    payment.paymentStatus === "Failed" ||
    payment.paymentStatus === "Refunded"
  ) {
    const gate = validatePaymentVerificationGate({
      targetStatus: payment.paymentStatus,
      canVerifyPayments: true,
      verificationConfirmed: Boolean(payment.verificationConfirmed),
      requiresProof: false,
      hasProof: Boolean(payment.proofUrl || current.proofUrl),
      rejectionReason: payment.rejectionReason || payment.paymentNotes,
    });
    if (!gate.ok) {
      throw new Error(gate.error);
    }
  }

  let nextStatus = current.status;
  if (opts.issueOnPayment && payment.paymentStatus === "Paid") {
    if (current.workerId && (current.status === "Draft" || current.status === "Available")) {
      nextStatus = "Assigned";
    } else if (!current.workerId && current.status === "Draft") {
      nextStatus = "Available";
    }
  }

  if (nextStatus !== current.status) {
    await assertValidCosAndQuota(
      {
        cosNumber: current.cosNumber,
        cosType: current.cosType,
        status: nextStatus,
        workerId: current.workerId,
      },
      id
    );
  }

  const now = new Date().toISOString();
  const resolvedPaidAt =
    payment.paymentStatus === "Paid"
      ? current.paidAt || now
      : current.paidAt || "";
  const receiptNumber =
    current.receiptNumber || generateReceiptNumber(current.cosNumber);
  const amountPaidGbp =
    payment.paymentStatus === "Paid" ? payment.paymentAmountGbp : 0;
  const outstandingBalanceGbp = computeOutstandingBalance(
    payment.paymentAmountGbp,
    amountPaidGbp,
    payment.paymentStatus
  );
  const proofStatus: ProofVerificationStatus =
    payment.proofStatus ||
    (payment.paymentStatus === "Paid"
      ? "Verified"
      : payment.paymentStatus === "Failed"
        ? "Rejected"
        : payment.proofUrl || current.proofUrl
          ? "Pending Review"
          : "Not Submitted");

  const batch = writeBatch(db);
  batch.update(doc(db, "cosAllocations", id), {
    ...payment,
    paymentReference: payment.paymentReference.trim().toUpperCase(),
    amountPaidGbp,
    outstandingBalanceGbp,
    proofStatus,
    receiptNumber,
    status: nextStatus,
    paidAt: resolvedPaidAt,
    paidBy: payment.paymentStatus === "Paid" ? current.paidBy || actor.uid : "",
    paidByName:
      payment.paymentStatus === "Paid" ? current.paidByName || actor.name : "",
    verifiedBy: actor.uid,
    ...(payment.paymentStatus === "Paid" || payment.paymentStatus === "Failed"
      ? {
          verifiedByName: actor.name,
          verifiedAt: now,
        }
      : {}),
    default1035PaidMigrated: true,
    updatedBy: actor.uid,
    updatedAt: now,
  });

  if (
    current.workerId &&
    nextStatus !== current.status &&
    (nextStatus === "Assigned" || nextStatus === "Used")
  ) {
    const workerSnap = await getDoc(doc(db, "workers", current.workerId));
    if (workerSnap.exists()) {
      batch.update(workerSnap.ref, {
        cosNumber: current.cosNumber,
        cosId: id,
        updatedBy: actor.uid,
        updatedByName: actor.name,
        updatedAt: now,
      });
    }
  }

  await batch.commit();

  await writeAuditLog(actor, {
    action:
      payment.paymentStatus === "Paid"
        ? "APPROVE"
        : payment.paymentStatus === "Failed"
          ? "REJECT"
          : "UPDATE",
    entityType: "CoS",
    entityId: id,
    entityName: current.cosNumber,
    details: `CoS payment ${payment.paymentStatus}: £${payment.paymentAmountGbp} (${payment.paymentMethod || "N/A"}${payment.paymentReference ? ` · Ref ${payment.paymentReference.trim().toUpperCase()}` : ""})${nextStatus !== current.status ? ` · Status -> ${nextStatus}` : ""}`,
  });

  return { nextStatus, paidAt: resolvedPaidAt, receiptNumber };
}

export async function submitCosPaymentSubmission(
  params: {
    cosId: string;
    cosNumber: string;
    applicationId?: string;
    applicationRef?: string;
    workerId?: string;
    workerName?: string;
    paymentMethodId: string;
    paymentMethodName: string;
    paymentReference: string;
    payerName: string;
    cardLast4?: string;
    proofUrl?: string;
    proofFileName?: string;
    proofPublicId?: string;
    feeLineItems: CosFeeLineItem[];
    selectedFeeIds: string[];
    durationYears: number;
    totalPayableGbp: number;
    submissionNote?: string;
  },
  actor: ActorMeta
): Promise<{ transactionId: string; receiptNumber: string }> {
  const now = new Date().toISOString();
  const normalizedRef = params.paymentReference.trim().toUpperCase();
  const receiptNumber = generateReceiptNumber(params.cosNumber);
  const hasProof = Boolean(params.proofUrl?.trim());
  const proofStatus: ProofVerificationStatus = hasProof
    ? "Pending Review"
    : "Not Submitted";

  const txPayload: Omit<CosPaymentTransaction, "id"> = {
    cosId: params.cosId,
    cosNumber: params.cosNumber.trim().toUpperCase(),
    applicationId: params.applicationId || "",
    applicationRef: params.applicationRef || "",
    workerId: params.workerId || "",
    workerName: params.workerName || "",
    receiptNumber,
    paymentReference: normalizedRef,
    paymentMethodId: params.paymentMethodId,
    paymentMethodName: params.paymentMethodName,
    paymentStatus: "Pending",
    proofStatus,
    proofUrl: params.proofUrl?.trim() || "",
    proofFileName: params.proofFileName?.trim() || "",
    proofPublicId: params.proofPublicId?.trim() || "",
    feeLineItems: params.feeLineItems,
    totalPayableGbp: params.totalPayableGbp,
    amountPaidGbp: 0,
    outstandingBalanceGbp: params.totalPayableGbp,
    payerName: params.payerName.trim(),
    cardLast4: params.cardLast4?.trim() || "",
    submissionNote: params.submissionNote?.trim() || "",
    verificationNote: "",
    rejectionReason: "",
    verificationConfirmed: false,
    submittedBy: actor.uid,
    submittedByName: actor.name,
    submittedAt: now,
    updatedAt: now,
  };

  let transactionId = "";
  try {
    const txRef = await addDoc(collection(db, "cosTransactions"), txPayload);
    transactionId = txRef.id;
  } catch (err) {
    // Allow Managers/Admins to keep working on CoS doc if remote security rules haven't deployed cosTransactions yet
    if (actor.role !== "Admin" && actor.role !== "Manager") {
      throw err;
    }
  }

  if (params.cosId && (actor.role === "Admin" || actor.role === "Manager")) {
    await updateDoc(doc(db, "cosAllocations", params.cosId), {
      paymentStatus: "Pending",
      proofStatus,
      proofUrl: txPayload.proofUrl,
      proofFileName: txPayload.proofFileName,
      proofPublicId: txPayload.proofPublicId,
      paymentMethodId: params.paymentMethodId,
      paymentMethod: params.paymentMethodName,
      paymentReference: normalizedRef,
      payerName: txPayload.payerName,
      cardLast4: txPayload.cardLast4,
      paymentNotes: txPayload.submissionNote,
      feeLineItems: params.feeLineItems,
      selectedFeeIds: params.selectedFeeIds,
      iscDurationYears: params.durationYears,
      paymentAmountGbp: params.totalPayableGbp,
      amountPaidGbp: 0,
      outstandingBalanceGbp: params.totalPayableGbp,
      receiptNumber,
      rejectionReason: "",
      ...(transactionId ? { latestTransactionId: transactionId } : {}),
      default1035PaidMigrated: true,
      updatedBy: actor.uid,
      updatedAt: now,
    }).catch(() => {});
  }

  await writeAuditLog(actor, {
    action: hasProof ? "UPLOAD" : "UPDATE",
    entityType: "CoS",
    entityId: params.cosId || transactionId || params.cosNumber,
    entityName: params.cosNumber.trim().toUpperCase(),
    details: `${hasProof ? "Uploaded payment proof" : "Submitted CoS fee payment"} (${params.paymentMethodName} · £${params.totalPayableGbp} · Ref ${normalizedRef}) — awaiting Admin verification`,
  });

  return { transactionId: transactionId || receiptNumber, receiptNumber };
}

export async function verifyCosPaymentTransaction(
  params: {
    cosId: string;
    cosNumber: string;
    transactionId?: string;
    decision: CosPaymentStatus;
    verificationConfirmed: boolean;
    verificationNote: string;
    rejectionReason?: string;
    requiresProof: boolean;
    issueOnPayment?: boolean;
    paymentMethodId?: string;
    paymentMethodName?: string;
    paymentReference?: string;
    payerName?: string;
    cardLast4?: string;
    proofUrl?: string;
    proofFileName?: string;
    proofPublicId?: string;
    feeLineItems?: CosFeeLineItem[];
    selectedFeeIds?: string[];
    durationYears?: number;
    totalPayableGbp?: number;
  },
  actor: ActorMeta
): Promise<{
  nextCosStatus: CosAllocation["status"] | null;
  receiptNumber: string;
  verifiedAt: string;
}> {
  const cosSnap = params.cosId
    ? await getDoc(doc(db, "cosAllocations", params.cosId))
    : null;
  const currentCos =
    cosSnap && cosSnap.exists() ? (cosSnap.data() as CosAllocation) : null;

  const existingTxSnap = params.transactionId
    ? await getDoc(doc(db, "cosTransactions", params.transactionId)).catch(() => null)
    : null;
  const existingTx =
    existingTxSnap && existingTxSnap.exists()
      ? (existingTxSnap.data() as CosPaymentTransaction)
      : null;

  const effectiveProofUrl =
    params.proofUrl ?? existingTx?.proofUrl ?? currentCos?.proofUrl ?? "";

  const gate = validatePaymentVerificationGate({
    targetStatus: params.decision,
    canVerifyPayments: true,
    verificationConfirmed:
      params.decision === "Paid" ? true : Boolean(params.verificationConfirmed),
    requiresProof: false,
    hasProof: Boolean(effectiveProofUrl.trim()),
    rejectionReason: params.rejectionReason,
  });

  if (!gate.ok) {
    throw new Error(gate.error);
  }

  const now = new Date().toISOString();
  const totalPayableGbp =
    params.totalPayableGbp ??
    existingTx?.totalPayableGbp ??
    currentCos?.paymentAmountGbp ??
    0;
  const amountPaidGbp = params.decision === "Paid" ? totalPayableGbp : 0;
  const outstandingBalanceGbp = computeOutstandingBalance(
    totalPayableGbp,
    amountPaidGbp,
    params.decision
  );
  const nextProofStatus: ProofVerificationStatus =
    params.decision === "Paid"
      ? "Verified"
      : params.decision === "Failed"
        ? "Rejected"
        : params.decision === "Pending"
          ? effectiveProofUrl.trim()
            ? "Pending Review"
            : "Not Submitted"
          : existingTx?.proofStatus || currentCos?.proofStatus || "Verified";

  const receiptNumber =
    existingTx?.receiptNumber ||
    currentCos?.receiptNumber ||
    generateReceiptNumber(params.cosNumber);

  const methodId =
    params.paymentMethodId ||
    existingTx?.paymentMethodId ||
    currentCos?.paymentMethodId ||
    "";
  const methodName =
    params.paymentMethodName ||
    existingTx?.paymentMethodName ||
    currentCos?.paymentMethod ||
    "";
  const payRef = (
    params.paymentReference ||
    existingTx?.paymentReference ||
    currentCos?.paymentReference ||
    ""
  )
    .trim()
    .toUpperCase();

  if (existingTxSnap && existingTxSnap.exists()) {
    await updateDoc(doc(db, "cosTransactions", existingTxSnap.id), {
      paymentStatus: params.decision,
      proofStatus: nextProofStatus,
      amountPaidGbp,
      outstandingBalanceGbp,
      verificationConfirmed: params.verificationConfirmed,
      verificationNote: params.verificationNote.trim(),
      rejectionReason:
        params.decision === "Failed" ? (params.rejectionReason || "").trim() : "",
      verifiedBy: actor.uid,
      verifiedByName: actor.name,
      verifiedAt: now,
      default1035PaidMigrated: true,
      updatedAt: now,
      ...(methodId ? { paymentMethodId: methodId } : {}),
      ...(methodName ? { paymentMethodName: methodName } : {}),
      ...(payRef ? { paymentReference: payRef } : {}),
    }).catch(() => {});
  } else {
    const newTx: Omit<CosPaymentTransaction, "id"> = {
      cosId: params.cosId,
      cosNumber: params.cosNumber.trim().toUpperCase(),
      workerId: currentCos?.workerId || "",
      workerName: currentCos?.workerName || "",
      receiptNumber,
      paymentReference: payRef || `VER-${params.cosNumber.trim().toUpperCase()}`,
      paymentMethodId: methodId,
      paymentMethodName: methodName || "Manual Verification",
      paymentStatus: params.decision,
      proofStatus: nextProofStatus,
      proofUrl: effectiveProofUrl,
      proofFileName:
        params.proofFileName || currentCos?.proofFileName || "",
      proofPublicId:
        params.proofPublicId || currentCos?.proofPublicId || "",
      feeLineItems: params.feeLineItems || currentCos?.feeLineItems || [],
      totalPayableGbp,
      amountPaidGbp,
      outstandingBalanceGbp,
      payerName: params.payerName || currentCos?.payerName || actor.name,
      cardLast4: params.cardLast4 || currentCos?.cardLast4 || "",
      submissionNote: currentCos?.paymentNotes || "",
      verificationNote: params.verificationNote.trim(),
      rejectionReason:
        params.decision === "Failed" ? (params.rejectionReason || "").trim() : "",
      verificationConfirmed: params.verificationConfirmed,
      submittedBy: actor.uid,
      submittedByName: actor.name,
      submittedAt: now,
      verifiedBy: actor.uid,
      verifiedByName: actor.name,
      verifiedAt: now,
      default1035PaidMigrated: true,
      updatedAt: now,
    };
    await addDoc(collection(db, "cosTransactions"), newTx).catch(() => {});
  }

  let nextCosStatus: CosAllocation["status"] | null = currentCos?.status ?? null;
  if (currentCos && cosSnap) {
    if (params.issueOnPayment && params.decision === "Paid") {
      if (
        currentCos.workerId &&
        (currentCos.status === "Draft" || currentCos.status === "Available")
      ) {
        nextCosStatus = "Assigned";
      } else if (!currentCos.workerId && currentCos.status === "Draft") {
        nextCosStatus = "Available";
      }
    }

    if (nextCosStatus && nextCosStatus !== currentCos.status) {
      await assertValidCosAndQuota(
        {
          cosNumber: currentCos.cosNumber,
          cosType: currentCos.cosType,
          status: nextCosStatus,
          workerId: currentCos.workerId,
        },
        cosSnap.id
      );
    }

    const batch = writeBatch(db);
    batch.update(cosSnap.ref, {
      status: nextCosStatus || currentCos.status,
      paymentStatus: params.decision,
      proofStatus: nextProofStatus,
      amountPaidGbp,
      outstandingBalanceGbp,
      paymentAmountGbp: totalPayableGbp,
      ...(params.feeLineItems ? { feeLineItems: params.feeLineItems } : {}),
      ...(params.selectedFeeIds ? { selectedFeeIds: params.selectedFeeIds } : {}),
      ...(typeof params.durationYears === "number"
        ? { iscDurationYears: params.durationYears }
        : {}),
      ...(methodId ? { paymentMethodId: methodId } : {}),
      ...(methodName ? { paymentMethod: methodName } : {}),
      ...(payRef ? { paymentReference: payRef } : {}),
      ...(params.payerName ? { payerName: params.payerName.trim() } : {}),
      ...(params.cardLast4 !== undefined ? { cardLast4: params.cardLast4 } : {}),
      ...(effectiveProofUrl ? { proofUrl: effectiveProofUrl } : {}),
      ...(params.proofFileName ? { proofFileName: params.proofFileName } : {}),
      receiptNumber,
      verificationNote: params.verificationNote.trim(),
      rejectionReason:
        params.decision === "Failed" ? (params.rejectionReason || "").trim() : "",
      verifiedBy: actor.uid,
      verifiedByName: actor.name,
      verifiedAt: now,
      paidAt:
        params.decision === "Paid"
          ? currentCos.paidAt || now
          : params.decision === "Pending"
            ? ""
            : currentCos.paidAt || "",
      paidBy: params.decision === "Paid" ? actor.uid : "",
      paidByName: params.decision === "Paid" ? actor.name : "",
      default1035PaidMigrated: true,
      updatedBy: actor.uid,
      updatedAt: now,
    });

    if (
      currentCos.workerId &&
      nextCosStatus &&
      nextCosStatus !== currentCos.status &&
      (nextCosStatus === "Assigned" || nextCosStatus === "Used")
    ) {
      const workerSnap = await getDoc(doc(db, "workers", currentCos.workerId));
      if (workerSnap.exists()) {
        batch.update(workerSnap.ref, {
          cosNumber: currentCos.cosNumber,
          cosId: cosSnap.id,
          updatedBy: actor.uid,
          updatedByName: actor.name,
          updatedAt: now,
        });
      }
    }

    await batch.commit();
  }

  await writeAuditLog(actor, {
    action:
      params.decision === "Paid"
        ? "APPROVE"
        : params.decision === "Failed"
          ? "REJECT"
          : "UPDATE",
    entityType: "CoS",
    entityId: params.cosId || params.transactionId || params.cosNumber,
    entityName: params.cosNumber.trim().toUpperCase(),
    details:
      params.decision === "Paid"
        ? `Verified and approved payment (£${totalPayableGbp} · Ref ${payRef || receiptNumber}) -> Paid`
        : params.decision === "Failed"
          ? `Rejected payment proof / marked Failed: ${params.rejectionReason || "Verification failed"}`
          : params.decision === "Pending"
            ? `Updated payment status back to Pending (£${totalPayableGbp} · Ref ${payRef || receiptNumber})`
            : `Recorded refund for CoS payment (£${totalPayableGbp})`,
  });

  return { nextCosStatus, receiptNumber, verifiedAt: now };
}

export async function deleteCosAllocation(
  id: string,
  cosNumber: string,
  actor: ActorMeta
): Promise<void> {
  const now = new Date().toISOString();
  const snap = await getDoc(doc(db, "cosAllocations", id));
  const current = snap.exists() ? (snap.data() as CosAllocation) : null;

  const batch = writeBatch(db);
  batch.update(doc(db, "cosAllocations", id), {
    archived: true,
    archivedAt: now,
    archivedBy: actor.uid,
    archivedPreviousStatus: current?.status || "Available",
    archivedWorkerId: current?.workerId || "",
    archivedWorkerName: current?.workerName || "",
    workerId: "",
    workerName: "",
    status: "Withdrawn",
    updatedBy: actor.uid,
    updatedAt: now,
  });

  if (current?.workerId) {
    const workerSnap = await getDoc(doc(db, "workers", current.workerId));
    if (workerSnap.exists()) {
      batch.update(workerSnap.ref, {
        cosNumber: "",
        cosId: "",
        updatedAt: now,
      });
    }
  }

  await batch.commit();

  await writeAuditLog(actor, {
    action: "DELETE",
    entityType: "CoS",
    entityId: id,
    entityName: cosNumber,
    details: `Moved CoS allocation ${cosNumber} to Recently Deleted`,
  });
}

export async function restoreCosAllocation(
  id: string,
  actor: ActorMeta
): Promise<{ cosNumber: string }> {
  const now = new Date().toISOString();
  const snap = await getDoc(doc(db, "cosAllocations", id));
  if (!snap.exists()) {
    throw new Error("CoS allocation no longer exists and cannot be restored.");
  }
  const current = snap.data() as CosAllocation;
  let restoredWorkerId = current.archivedWorkerId || "";
  let restoredWorkerName = current.archivedWorkerName || "";

  let workerExists = false;
  if (restoredWorkerId) {
    const workerSnap = await getDoc(doc(db, "workers", restoredWorkerId));
    if (workerSnap.exists() && !(workerSnap.data() as Worker).archived) {
      workerExists = true;
      restoredWorkerName = (workerSnap.data() as Worker).fullName;
    } else {
      restoredWorkerId = "";
      restoredWorkerName = "";
    }
  }

  const nextStatus = resolveRestoredCosStatus(
    current.archivedPreviousStatus,
    workerExists
  );

  const batch = writeBatch(db);
  batch.update(doc(db, "cosAllocations", id), {
    archived: false,
    archivedAt: "",
    archivedBy: "",
    status: nextStatus,
    workerId: restoredWorkerId,
    workerName: restoredWorkerName,
    updatedBy: actor.uid,
    updatedAt: now,
  });

  if (workerExists && (nextStatus === "Assigned" || nextStatus === "Used")) {
    batch.update(doc(db, "workers", restoredWorkerId), {
      cosNumber: current.cosNumber,
      cosId: id,
      updatedBy: actor.uid,
      updatedByName: actor.name,
      updatedAt: now,
    });
  }

  await batch.commit();

  await writeAuditLog(actor, {
    action: "RESTORE",
    entityType: "CoS",
    entityId: id,
    entityName: current.cosNumber,
    details: `Restored CoS allocation ${current.cosNumber} (${nextStatus})`,
  });

  return { cosNumber: current.cosNumber };
}

// ---------- Applications ----------

export async function createApplication(
  data: Omit<ApplicationRecord, "id" | "createdAt" | "updatedAt" | "createdBy">,
  actor: ActorMeta
): Promise<string> {
  const refUpper = data.referenceNumber.trim().toUpperCase();
  await assertNoDuplicateApplication(refUpper);

  const now = new Date().toISOString();
  const ref = await addDoc(collection(db, "applications"), {
    ...data,
    referenceNumber: refUpper,
    cosNumber: (data.cosNumber || "").trim().toUpperCase(),
    createdBy: actor.uid,
    updatedBy: actor.uid,
    createdAt: now,
    updatedAt: now,
  });
  await writeAuditLog(actor, {
    action: "CREATE",
    entityType: "Application",
    entityId: ref.id,
    entityName: `${refUpper} (${data.workerName})`,
    details: `Created ${data.applicationType} application in stage ${data.status}`,
  });
  return ref.id;
}

export async function updateApplication(
  id: string,
  data: Partial<ApplicationRecord>,
  actor: ActorMeta,
  auditAction: AuditAction = "UPDATE",
  auditNote?: string,
  workerUpdates?: { newVisaExpiry?: string }
): Promise<void> {
  const existingSnap = await getDoc(doc(db, "applications", id));
  const existing = existingSnap.exists()
    ? (existingSnap.data() as ApplicationRecord)
    : null;

  const nextRefUpper =
    typeof data.referenceNumber === "string"
      ? data.referenceNumber.trim().toUpperCase()
      : existing?.referenceNumber;

  if (
    nextRefUpper &&
    existing &&
    nextRefUpper !== (existing.referenceNumber || "").trim().toUpperCase()
  ) {
    await assertNoDuplicateApplication(nextRefUpper, id);
  }

  const normalizedData: Partial<ApplicationRecord> = {
    ...data,
    ...(typeof data.referenceNumber === "string"
      ? { referenceNumber: nextRefUpper }
      : {}),
    ...(typeof data.cosNumber === "string"
      ? { cosNumber: data.cosNumber.trim().toUpperCase() }
      : {}),
  };

  const now = new Date().toISOString();
  const batch = writeBatch(db);
  batch.update(doc(db, "applications", id), {
    ...normalizedData,
    updatedBy: actor.uid,
    updatedAt: now,
  });

  const cosNum = (data.cosNumber || existing?.cosNumber || "").trim().toUpperCase();

  // Sync CoS allocation when moving into CoS Assigned (for Admin / Manager)
  if (
    data.status === "CoS Assigned" &&
    existing &&
    cosNum &&
    (actor.role === "Admin" || actor.role === "Manager")
  ) {
    const workerSnap = await getDoc(doc(db, "workers", existing.workerId));
    const currentWorker = workerSnap.exists() ? (workerSnap.data() as Worker) : null;
    const resolvedCosId = await syncWorkerCosInBatch(batch, {
      workerId: existing.workerId,
      workerName: existing.workerName,
      nextCosNumber: cosNum,
      prevCosId: currentWorker?.cosId,
      actor,
      now,
    });
    if (workerSnap.exists()) {
      batch.update(workerSnap.ref, {
        cosNumber: cosNum,
        ...(resolvedCosId ? { cosId: resolvedCosId } : {}),
        updatedBy: actor.uid,
        updatedByName: actor.name,
        updatedAt: now,
      });
    }
  }

  // When an application is Approved, mark linked Assigned CoS as Used and refresh worker status/expiry
  if (data.status === "Approved" && existing) {
    if (cosNum) {
      const cosSnap = await getDocs(
        query(collection(db, "cosAllocations"), where("cosNumber", "==", cosNum))
      );
      cosSnap.docs.forEach((d) => {
        const c = d.data() as CosAllocation;
        if (c.status === "Assigned") {
          batch.update(d.ref, { status: "Used", updatedAt: now });
        }
      });
    }

    const workerSnap = await getDoc(doc(db, "workers", existing.workerId));
    if (workerSnap.exists()) {
      const w = workerSnap.data() as Worker;
      const nextExpiry = workerUpdates?.newVisaExpiry?.trim() || w.visaExpiry;
      const expiryChanged = Boolean(
        workerUpdates?.newVisaExpiry?.trim() &&
          workerUpdates.newVisaExpiry.trim() !== w.visaExpiry
      );
      const nextStatus = deriveVisaStatus(nextExpiry, "Active");
      batch.update(workerSnap.ref, {
        visaExpiry: nextExpiry,
        visaStatus: nextStatus,
        ...(cosNum ? { cosNumber: cosNum } : {}),
        ...(expiryChanged ? { remindersSent: {} } : {}),
        updatedBy: actor.uid,
        updatedByName: actor.name,
        updatedAt: now,
      });
    }
  }

  await batch.commit();

  await writeAuditLog(actor, {
    action: auditAction,
    entityType: "Application",
    entityId: id,
    entityName: data.referenceNumber || existing?.referenceNumber || data.workerName || id,
    details: auditNote || `Updated application status to ${data.status || "updated"}`,
  });
}

export async function deleteApplication(
  id: string,
  refNum: string,
  actor: ActorMeta
): Promise<void> {
  const now = new Date().toISOString();
  const isPrivileged = actor.role === "Admin" || actor.role === "Manager";
  const snap = await getDoc(doc(db, "applications", id));
  const app = snap.exists() ? (snap.data() as ApplicationRecord) : null;

  if (!isPrivileged && app && (app.status === "Approved" || app.status === "Rejected")) {
    throw new Error(
      "Approved or Rejected applications require Admin or Manager role to delete."
    );
  }

  await updateDoc(doc(db, "applications", id), {
    archivedPreviousStatus: app?.status || "Draft",
    status: "Withdrawn",
    archived: true,
    archivedAt: now,
    archivedBy: actor.uid,
    updatedBy: actor.uid,
    updatedAt: now,
  });

  await writeAuditLog(actor, {
    action: "DELETE",
    entityType: "Application",
    entityId: id,
    entityName: refNum,
    details: `Moved application ${refNum} to Recently Deleted`,
  });
}

export async function restoreApplication(
  id: string,
  actor: ActorMeta
): Promise<{ referenceNumber: string }> {
  const now = new Date().toISOString();
  const snap = await getDoc(doc(db, "applications", id));
  if (!snap.exists()) {
    throw new Error("Application record no longer exists and cannot be restored.");
  }
  const app = snap.data() as ApplicationRecord;
  const isPrivileged = actor.role === "Admin" || actor.role === "Manager";
  const restoredStage = resolveRestoredApplicationStage(app.archivedPreviousStatus);

  if (!isPrivileged && (restoredStage === "Approved" || restoredStage === "Rejected")) {
    throw new Error(
      "Restoring Approved or Rejected applications requires Admin or Manager role."
    );
  }

  await updateDoc(doc(db, "applications", id), {
    archived: false,
    archivedAt: "",
    archivedBy: "",
    status: restoredStage,
    updatedBy: actor.uid,
    updatedAt: now,
  });

  await writeAuditLog(actor, {
    action: "RESTORE",
    entityType: "Application",
    entityId: id,
    entityName: app.referenceNumber,
    details: `Restored application ${app.referenceNumber} (${restoredStage})`,
  });

  return { referenceNumber: app.referenceNumber };
}

export async function permanentlyDeleteRecord(
  entity: "workers" | "cosAllocations" | "applications" | "documents",
  id: string,
  label: string,
  actor: ActorMeta
): Promise<void> {
  if (entity === "workers") {
    const workerSnap = await getDoc(doc(db, "workers", id));
    const current = workerSnap.exists() ? (workerSnap.data() as Worker) : null;
    if (current && isZahoorKhanRecord(current) && typeof window !== "undefined") {
      window.localStorage.setItem("sponsorpro_zahoor_purged_20261217", "1");
    }
    const [docSnap, appSnap] = await Promise.all([
      getDocs(query(collection(db, "documents"), where("workerId", "==", id))),
      getDocs(query(collection(db, "applications"), where("workerId", "==", id))),
    ]);
    const batch = writeBatch(db);
    batch.delete(doc(db, "workers", id));
    docSnap.docs.forEach((d) => batch.delete(d.ref));
    appSnap.docs.forEach((d) => batch.delete(d.ref));
    await batch.commit();
  } else {
    await deleteDoc(doc(db, entity, id));
  }

  const entityTypeMap: Record<typeof entity, AuditLog["entityType"]> = {
    workers: "Worker",
    cosAllocations: "CoS",
    applications: "Application",
    documents: "Document",
  };

  await writeAuditLog(actor, {
    action: "DELETE",
    entityType: entityTypeMap[entity],
    entityId: id,
    entityName: label,
    details: `Permanently deleted ${entityTypeMap[entity]} record ${label}`,
  });
}

// ---------- Alerts ----------

export async function saveAlertLog(
  data: Omit<AlertRecord, "id" | "createdAt">
): Promise<string> {
  const ref = await addDoc(collection(db, "alerts"), {
    ...data,
    createdAt: new Date().toISOString(),
  });
  return ref.id;
}

export async function markAlertRead(id: string, read = true): Promise<void> {
  await updateDoc(doc(db, "alerts", id), {
    read,
    status: read ? "Acknowledged" : "Sent",
  });
}

export async function deleteAlertLog(
  id: string,
  label: string,
  actor: ActorMeta
): Promise<void> {
  await deleteDoc(doc(db, "alerts", id));
  await writeAuditLog(actor, {
    action: "DELETE",
    entityType: "Alert",
    entityId: id,
    entityName: label,
    details: `Deleted alert log entry (${label})`,
  });
}

export async function clearAlertLogs(
  ids: string[],
  scopeLabel: string,
  actor: ActorMeta
): Promise<number> {
  if (ids.length === 0) return 0;
  const chunkSize = 400;
  for (let i = 0; i < ids.length; i += chunkSize) {
    const chunk = ids.slice(i, i + chunkSize);
    const batch = writeBatch(db);
    chunk.forEach((id) => batch.delete(doc(db, "alerts", id)));
    await batch.commit();
  }
  await writeAuditLog(actor, {
    action: "DELETE",
    entityType: "Alert",
    entityId: "bulk-clear",
    entityName: `${ids.length} Alert Logs`,
    details: `Cleared ${ids.length} alert log entries (${scopeLabel})`,
  });
  return ids.length;
}

// ---------- Settings & Team ----------

export async function saveSettingsDoc<T extends object>(
  settingId: "organization" | "quotas" | "integrations" | "paymentConfig",
  data: T,
  actor: ActorMeta
): Promise<void> {
  await setDoc(
    doc(db, "settings", settingId),
    { ...data, updatedAt: new Date().toISOString() },
    { merge: true }
  );
  await writeAuditLog(actor, {
    action: "UPDATE",
    entityType: "Settings",
    entityId: settingId,
    entityName: `Settings (${settingId})`,
    details: `Updated ${settingId} configuration`,
  });
}

export async function saveCosPaymentConfig(
  config: CosPaymentConfigSettings,
  actor: ActorMeta
): Promise<void> {
  const normalized = normalizeCosPaymentConfig(config);
  await saveSettingsDoc("paymentConfig", normalized, actor);
}

export async function setAuditLogsClearedBefore(
  cutoffIso: string,
  actor: ActorMeta
): Promise<void> {
  await setDoc(
    doc(db, "settings", "organization"),
    {
      auditClearedBefore: cutoffIso,
      updatedAt: new Date().toISOString(),
    },
    { merge: true }
  );
  await writeAuditLog(actor, {
    action: "UPDATE",
    entityType: "Settings",
    entityId: "audit-clear",
    entityName: cutoffIso ? "Cleared Audit Log View" : "Restored Audit Log View",
    details: cutoffIso
      ? `Archived audit trail entries recorded on or before ${cutoffIso}`
      : "Restored all archived audit trail entries to active view",
  });
}

export async function updateTeamUserRole(
  targetUid: string,
  targetName: string,
  updates: {
    role?: UserRole;
    active?: boolean;
    department?: string;
    fullName?: string;
    phone?: string;
  },
  actor: ActorMeta
): Promise<void> {
  await updateDoc(doc(db, "users", targetUid), {
    ...updates,
    updatedAt: new Date().toISOString(),
  });
  await writeAuditLog(actor, {
    action: updates.role ? "ROLE_CHANGE" : "UPDATE",
    entityType: "User",
    entityId: targetUid,
    entityName: updates.fullName || targetName,
    details: `Updated team account (${Object.keys(updates).join(", ")})`,
  });
}

export async function deleteTeamUser(
  targetUid: string,
  targetName: string,
  actor: ActorMeta
): Promise<void> {
  await deleteDoc(doc(db, "users", targetUid));
  await writeAuditLog(actor, {
    action: "DELETE",
    entityType: "User",
    entityId: targetUid,
    entityName: targetName,
    details: `Removed team member profile (${targetName})`,
  });
}

// ---------- Real-time Subscribers ----------

export function subscribeCollection<T>(
  collectionName: string,
  orderField: string,
  onData: (rows: T[]) => void,
  onError?: (err: Error) => void,
  maxRows = 500
): Unsubscribe {
  const q = query(
    collection(db, collectionName),
    orderBy(orderField, "desc"),
    limit(maxRows)
  );
  return onSnapshot(
    q,
    (snap) => {
      const items = snap.docs.map((d) => ({
        ...(d.data() as Record<string, unknown>),
        id: d.id,
      })) as T[];
      onData(items);
    },
    (err) => {
      if (onError) onError(err);
    }
  );
}

export function subscribeSettingsDoc<T>(
  settingId: string,
  fallback: T,
  onData: (data: T) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  return onSnapshot(
    doc(db, "settings", settingId),
    (snap) => {
      if (snap.exists()) {
        onData({ ...fallback, ...(snap.data() as Partial<T>) });
      } else {
        onData(fallback);
      }
    },
    (err) => {
      if (onError) onError(err);
    }
  );
}

export async function countWorkers(): Promise<number> {
  const snap = await getDocs(query(collection(db, "workers"), limit(1)));
  return snap.size;
}

export async function ensureCoreExpansionRecords(
  actor: ActorMeta,
  opts?: { writeAudit?: boolean }
): Promise<{ insertedWorkers: number; insertedCos: number }> {
  const now = new Date().toISOString();
  const [orgSnap, quotaSnap, intSnap, payCfgSnap, workersSnap, cosSnap] = await Promise.all([
    getDoc(doc(db, "settings", "organization")),
    getDoc(doc(db, "settings", "quotas")),
    getDoc(doc(db, "settings", "integrations")),
    getDoc(doc(db, "settings", "paymentConfig")),
    getDocs(collection(db, "workers")),
    getDocs(collection(db, "cosAllocations")),
  ]);

  const batch = writeBatch(db);
  let hasWrites = false;

  if (actor.role === "Admin") {
    if (!orgSnap.exists()) {
      batch.set(doc(db, "settings", "organization"), DEFAULT_ORG_SETTINGS);
      hasWrites = true;
    }
    if (!intSnap.exists()) {
      batch.set(doc(db, "settings", "integrations"), DEFAULT_INTEGRATION_SETTINGS);
      hasWrites = true;
    }
    if (!payCfgSnap.exists()) {
      batch.set(doc(db, "settings", "paymentConfig"), DEFAULT_COS_PAYMENT_CONFIG);
      hasWrites = true;
    }
  }
  if ((actor.role === "Admin" || actor.role === "Manager") && !quotaSnap.exists()) {
    batch.set(doc(db, "settings", "quotas"), DEFAULT_QUOTA_SETTINGS);
    hasWrites = true;
  }

  const existingCosByNum = new Map<string, string>();
  cosSnap.docs.forEach((d) => {
    const key = String((d.data() as CosAllocation).cosNumber || "").trim().toUpperCase();
    if (key) existingCosByNum.set(key, d.id);
  });

  const existingWorkerByCos = new Map<string, { id: string; cosId?: string }>();
  const existingEmployeeCodes = new Set<string>();
  const existingPassports = new Set<string>();
  const existingEmails = new Set<string>();
  workersSnap.docs.forEach((d) => {
    const w = d.data() as Worker;
    const cosKey = String(w.cosNumber || "").trim().toUpperCase();
    if (cosKey) existingWorkerByCos.set(cosKey, { id: d.id, cosId: w.cosId });
    if (w.employeeCode) existingEmployeeCodes.add(w.employeeCode.trim().toUpperCase());
    if (w.passportNumber) existingPassports.add(w.passportNumber.trim().toUpperCase());
    if (w.email) existingEmails.add(w.email.trim().toLowerCase());
  });

  let insertedWorkers = 0;
  let insertedCos = 0;

  CORE_EXPANSION_RECORDS.forEach((rec, index) => {
    const cosKey = rec.cosNumber.trim().toUpperCase();
    const existingWorker = existingWorkerByCos.get(cosKey);
    const existingWorkerId = existingWorker?.id;
    const existingCosId = existingCosByNum.get(cosKey);
    const preferredCosId = existingCosId || existingWorker?.cosId;

    const workerRef = existingWorkerId
      ? doc(db, "workers", existingWorkerId)
      : doc(collection(db, "workers"));
    const cosRef = preferredCosId
      ? doc(db, "cosAllocations", preferredCosId)
      : doc(collection(db, "cosAllocations"));

    if (!existingWorkerId) {
      let codeCandidate = rec.employeeCode;
      if (existingEmployeeCodes.has(codeCandidate.toUpperCase())) {
        codeCandidate = `SP-UK-${201 + index}`;
      }
      existingEmployeeCodes.add(codeCandidate.toUpperCase());

      let passportCandidate = rec.passportNumber;
      if (existingPassports.has(passportCandidate.toUpperCase())) {
        passportCandidate = `PK${rec.cosNumber.replace(/\D/g, "") || 770 + index}`;
      }
      existingPassports.add(passportCandidate.toUpperCase());

      let emailCandidate = rec.email;
      if (existingEmails.has(emailCandidate.toLowerCase())) {
        emailCandidate = `${rec.cosNumber.toLowerCase()}@company-staff.uk`;
      }
      existingEmails.add(emailCandidate.toLowerCase());

      batch.set(workerRef, {
        employeeCode: codeCandidate,
        fullName: rec.fullName,
        email: emailCandidate,
        phone: rec.phone,
        nationality: rec.nationality,
        dateOfBirth: rec.dateOfBirth,
        passportNumber: passportCandidate,
        passportExpiry: rec.passportExpiry,
        visaType: rec.visaType,
        visaNumber: rec.visaNumber,
        visaStatus: rec.visaStatus,
        visaIssueDate: rec.visaIssueDate,
        visaExpiry: rec.visaExpiry,
        cosNumber: rec.cosNumber,
        cosId: cosRef.id,
        jobTitle: rec.jobTitle,
        socCode: rec.socCode,
        salaryGbp: rec.salaryGbp,
        branch: rec.branch,
        department: rec.department,
        rightToWorkVerified: true,
        remindersSent: {},
        notes: rec.notes,
        zulDirectorMigrated20261218: true,
        createdBy: actor.uid,
        createdAt: now,
        updatedAt: now,
      });
      insertedWorkers++;
      hasWrites = true;
    }

    if (!existingCosId && (actor.role === "Admin" || actor.role === "Manager")) {
      batch.set(cosRef, {
        cosNumber: rec.cosNumber,
        cosType: rec.cosType,
        status: rec.cosStatus,
        workerId: workerRef.id,
        workerName: rec.fullName,
        jobTitle: rec.jobTitle,
        socCode: rec.socCode,
        salaryGbp: rec.salaryGbp,
        branch: rec.branch,
        issueDate: rec.cosIssueDate,
        expiryDate: rec.cosExpiryDate,
        workStartDate: rec.visaIssueDate,
        workEndDate: rec.visaExpiry,
        assignedBy: actor.name,
        notes: rec.notes,
        paymentStatus: "Paid",
        paymentAmountGbp: DEFAULT_COS_FEE_GBP,
        amountPaidGbp: DEFAULT_COS_FEE_GBP,
        outstandingBalanceGbp: 0,
        cosFeeGbp: DEFAULT_COS_FEE_GBP,
        iscFeeGbp: 0,
        priorityFeeGbp: 0,
        paymentMethodId: "pm-bank-transfer",
        paymentMethod: "Bank Transfer",
        proofStatus: "Verified",
        paidAt: now,
        paidBy: actor.uid,
        paidByName: actor.name,
        default1035PaidMigrated: true,
        zulDirectorMigrated20261218: true,
        coreDefinedCosMigrated20261218: true,
        createdAt: now,
        updatedAt: now,
      });
      insertedCos++;
      hasWrites = true;
    }
  });

  if (hasWrites) {
    await batch.commit();
  }

  if (opts?.writeAudit) {
    await writeAuditLog(actor, {
      action: "SEED",
      entityType: "System",
      entityId: "seed-compliance-core",
      entityName: "Expansion Worker CoS Dataset",
      details: `Loaded ${insertedWorkers} workers and ${insertedCos} assigned Expansion Worker CoS records.`,
    });
  }

  return { insertedWorkers, insertedCos };
}

export async function standardizeAllWorkerSalaries(
  actor: ActorMeta,
  targetSalaryGbp = STANDARD_WORKER_SALARY_GBP
): Promise<{ updatedWorkers: number; updatedCos: number }> {
  const now = new Date().toISOString();
  const [workersSnap, cosSnap] = await Promise.all([
    getDocs(collection(db, "workers")),
    getDocs(collection(db, "cosAllocations")),
  ]);

  const ops: Promise<unknown>[] = [];
  let updatedWorkers = 0;
  let updatedCos = 0;

  workersSnap.docs.forEach((d) => {
    const w = d.data() as Worker;
    if (Number(w.salaryGbp) !== targetSalaryGbp || !w.salaryStandardized1035) {
      updatedWorkers++;
      ops.push(
        updateDoc(doc(db, "workers", d.id), {
          salaryGbp: targetSalaryGbp,
          salaryStandardized1035: true,
          updatedBy: actor.uid,
          updatedByName: actor.name,
          updatedAt: now,
        })
      );
    }
  });

  if (actor.role === "Admin" || actor.role === "Manager") {
    cosSnap.docs.forEach((d) => {
      const c = d.data() as CosAllocation;
      if (Number(c.salaryGbp) !== targetSalaryGbp || !c.salaryStandardized1035) {
        updatedCos++;
        ops.push(
          updateDoc(doc(db, "cosAllocations", d.id), {
            salaryGbp: targetSalaryGbp,
            salaryStandardized1035: true,
            updatedBy: actor.uid,
            updatedAt: now,
          })
        );
      }
    });
  }

  if (ops.length > 0) {
    await Promise.allSettled(ops);
    await writeAuditLog(actor, {
      action: "UPDATE",
      entityType: "Worker",
      entityId: "bulk-salary-standardize",
      entityName: `Standard Salary £${targetSalaryGbp}`,
      details: `Standardized salary to £${targetSalaryGbp} across ${updatedWorkers} worker(s) and ${updatedCos} CoS record(s).`,
    }).catch(() => {});
  }

  return { updatedWorkers, updatedCos };
}

export async function syncAndMigrateComplianceWorkspace(
  actor: ActorMeta
): Promise<void> {
  const now = new Date().toISOString();
  const [workersSnap, appsSnap, cosSnap] = await Promise.all([
    getDocs(collection(db, "workers")),
    getDocs(collection(db, "applications")),
    getDocs(collection(db, "cosAllocations")),
  ]);

  const ops: Promise<unknown>[] = [];

  const isPrivileged = actor.role === "Admin" || actor.role === "Manager";

  let foundZahoorDoc = false;
  const zahoorCosDoc = cosSnap.docs.find((cDoc) => {
    const c = cDoc.data() as CosAllocation;
    return (c.cosNumber || "").trim().toUpperCase() === "C5591A284";
  });

  workersSnap.docs.forEach((d) => {
    const w = d.data() as Worker;
    if (isLegacyTestWorker(w)) {
      if (isPrivileged) {
        ops.push(
          deleteDoc(doc(db, "workers", d.id)).catch(() =>
            !w.archived
              ? updateDoc(doc(db, "workers", d.id), {
                  archived: true,
                  archivedAt: now,
                  archivedBy: actor.uid,
                  cosId: "",
                  cosNumber: "",
                  updatedBy: actor.uid,
                  updatedByName: actor.name,
                  updatedAt: now,
                })
              : Promise.resolve()
          )
        );
      } else if (!w.archived) {
        ops.push(
          updateDoc(doc(db, "workers", d.id), {
            archived: true,
            archivedAt: now,
            archivedBy: actor.uid,
            cosId: "",
            cosNumber: "",
            updatedBy: actor.uid,
            updatedByName: actor.name,
            updatedAt: now,
          })
        );
      }
      return;
    }

    if (isZahoorKhanRecord(w)) {
      foundZahoorDoc = true;
      if (shouldAutoRestoreZahoorKhan(w)) {
        const matchedCos = zahoorCosDoc
          ? {
              id: zahoorCosDoc.id,
              cosNumber: (zahoorCosDoc.data() as CosAllocation).cosNumber,
            }
          : { id: w.archivedCosId || w.cosId || "", cosNumber: "C5591A284" };
        const restoreFields = buildWorkerRestoreFields({
          worker: w,
          matchedCos,
          actorUid: actor.uid,
          actorName: actor.name,
          now,
        });
        ops.push(
          updateDoc(doc(db, "workers", d.id), {
            ...restoreFields,
            zahoorRestored20261217: true,
          })
        );
        ops.push(
          getDocs(query(collection(db, "documents"), where("workerId", "==", d.id))).then(
            (docSnap) =>
              Promise.allSettled(
                docSnap.docs
                  .filter((docItem) => Boolean((docItem.data() as WorkerDocument).archived))
                  .map((docItem) =>
                    updateDoc(docItem.ref, {
                      archived: false,
                      archivedAt: "",
                      archivedBy: "",
                    })
                  )
              )
          )
        );
      }
    }

    const nextRoute = normalizeVisaRoute(w.visaType);
    const nextCode = normalizeBrandPrefix(w.employeeCode, "SP-");
    const needsSalary1035 =
      !w.salaryStandardized1035 && Number(w.salaryGbp) !== STANDARD_WORKER_SALARY_GBP;
    const needsZulDirector =
      isMuhammadZulKashifWorker(w) &&
      !w.zulDirectorMigrated20261218 &&
      (w.jobTitle || "").trim() === "Senior Manager";
    if (
      w.visaType !== nextRoute ||
      w.employeeCode !== nextCode ||
      needsSalary1035 ||
      needsZulDirector
    ) {
      ops.push(
        updateDoc(doc(db, "workers", d.id), {
          visaType: nextRoute,
          employeeCode: nextCode || w.employeeCode,
          ...(needsSalary1035
            ? {
                salaryGbp: STANDARD_WORKER_SALARY_GBP,
                salaryStandardized1035: true,
              }
            : {}),
          ...(needsZulDirector
            ? {
                jobTitle: "Director",
                zulDirectorMigrated20261218: true,
              }
            : {}),
          updatedBy: actor.uid,
          updatedByName: actor.name,
          updatedAt: now,
        })
      );
    }
  });

  // Safety net: if Zahoor Khan was permanently removed prior to soft-archive, recreate once from CORE_EXPANSION_RECORDS[1]
  const zahoorPurgedFlag =
    typeof window !== "undefined" &&
    window.localStorage.getItem("sponsorpro_zahoor_purged_20261217") === "1";
  const zahoorSeedFlag =
    typeof window !== "undefined" &&
    window.localStorage.getItem("sponsorpro_zahoor_restored_20261217") === "1";
  if (!foundZahoorDoc && !zahoorPurgedFlag && !zahoorSeedFlag) {
    const rec = CORE_EXPANSION_RECORDS[1];
    ops.push(
      addDoc(collection(db, "workers"), {
        employeeCode: rec.employeeCode,
        fullName: rec.fullName,
        email: rec.email,
        phone: rec.phone,
        nationality: rec.nationality,
        dateOfBirth: rec.dateOfBirth,
        passportNumber: rec.passportNumber,
        passportExpiry: rec.passportExpiry,
        visaType: rec.visaType,
        visaNumber: rec.visaNumber,
        visaStatus: rec.visaStatus,
        visaIssueDate: rec.visaIssueDate,
        visaExpiry: rec.visaExpiry,
        cosNumber: rec.cosNumber,
        cosId: zahoorCosDoc?.id || "",
        jobTitle: rec.jobTitle,
        socCode: rec.socCode,
        salaryGbp: STANDARD_WORKER_SALARY_GBP,
        salaryStandardized1035: true,
        branch: rec.branch,
        department: rec.department,
        rightToWorkVerified: true,
        remindersSent: {},
        notes: rec.notes,
        zahoorRestored20261217: true,
        createdBy: actor.uid,
        createdAt: now,
        updatedAt: now,
      }).then(() => {
        if (typeof window !== "undefined") {
          window.localStorage.setItem("sponsorpro_zahoor_restored_20261217", "1");
        }
      })
    );
  }

  if (isPrivileged) {
    cosSnap.docs.forEach((d) => {
      const c = d.data() as CosAllocation;
      if ((c.cosNumber || "").trim().toUpperCase() === "ASF") {
        if (actor.role === "Admin") {
          ops.push(deleteDoc(doc(db, "cosAllocations", d.id)).catch(() => {}));
        } else {
          ops.push(
            updateDoc(doc(db, "cosAllocations", d.id), {
              archived: true,
              workerId: "",
              workerName: "",
              status: "Withdrawn",
              updatedBy: actor.uid,
              updatedAt: now,
            }).catch(() => {})
          );
        }
        return;
      }
      const needsCosSalary1035 =
        !c.salaryStandardized1035 && Number(c.salaryGbp) !== STANDARD_WORKER_SALARY_GBP;
      const needsDefaultPaid1035 = !c.default1035PaidMigrated;
      const needsZulCosDirector =
        isMuhammadZulKashifCos(c) &&
        !c.zulDirectorMigrated20261218 &&
        (c.jobTitle || "").trim() === "Senior Manager";
      const needsCoreDefinedCos =
        isCoreExpansionCosNumber(c.cosNumber) &&
        !c.coreDefinedCosMigrated20261218 &&
        c.cosType === "Undefined";
      if (
        needsCosSalary1035 ||
        needsDefaultPaid1035 ||
        needsZulCosDirector ||
        needsCoreDefinedCos
      ) {
        const normalizedPay = needsDefaultPaid1035
          ? normalizeLegacyCosPaymentRecord(c)
          : c;
        ops.push(
          updateDoc(doc(db, "cosAllocations", d.id), {
            ...(needsCosSalary1035
              ? {
                  salaryGbp: STANDARD_WORKER_SALARY_GBP,
                  salaryStandardized1035: true,
                }
              : {}),
            ...(needsDefaultPaid1035
              ? {
                  paymentStatus: normalizedPay.paymentStatus,
                  proofStatus: normalizedPay.proofStatus,
                  paymentAmountGbp: normalizedPay.paymentAmountGbp,
                  amountPaidGbp: normalizedPay.amountPaidGbp,
                  outstandingBalanceGbp: normalizedPay.outstandingBalanceGbp,
                  cosFeeGbp: normalizedPay.cosFeeGbp,
                  iscFeeGbp: normalizedPay.iscFeeGbp,
                  priorityFeeGbp: normalizedPay.priorityFeeGbp,
                  feeLineItems: normalizedPay.feeLineItems,
                  default1035PaidMigrated: true,
                }
              : {}),
            ...(needsZulCosDirector
              ? {
                  jobTitle: "Director",
                  zulDirectorMigrated20261218: true,
                }
              : {}),
            ...(needsCoreDefinedCos
              ? {
                  cosType: "Defined",
                  coreDefinedCosMigrated20261218: true,
                }
              : {}),
            updatedBy: actor.uid,
            updatedAt: now,
          })
        );
      }
    });
  }
  appsSnap.docs.forEach((d) => {
    const a = d.data() as ApplicationRecord;
    if (!isPrivileged && (a.status === "Approved" || a.status === "Rejected")) {
      return;
    }
    const nextRoute = normalizeVisaRoute(a.visaRoute);
    const nextRef = normalizeBrandPrefix(a.referenceNumber, "SP-");
    if (a.visaRoute !== nextRoute || a.referenceNumber !== nextRef) {
      ops.push(
        updateDoc(doc(db, "applications", d.id), {
          visaRoute: nextRoute,
          referenceNumber: nextRef || a.referenceNumber,
          updatedAt: now,
        })
      );
    }
  });

  if (isPrivileged) {
    const quotaSnap = await getDoc(doc(db, "settings", "quotas"));
    if (quotaSnap.exists()) {
      const qRaw = quotaSnap.data() as QuotaSettings;
      const qClean = sanitizeQuotaSettings(qRaw);
      if (
        qClean.definedQuotaTotal !== qRaw.definedQuotaTotal ||
        qClean.undefinedQuotaTotal !== qRaw.undefinedQuotaTotal
      ) {
        ops.push(
          setDoc(
            doc(db, "settings", "quotas"),
            { ...qClean, updatedAt: now },
            { merge: true }
          )
        );
      }
    } else {
      ops.push(setDoc(doc(db, "settings", "quotas"), DEFAULT_QUOTA_SETTINGS));
    }
  }

  const orgSnap = await getDoc(doc(db, "settings", "organization"));
  const orgRaw = orgSnap.exists()
    ? (orgSnap.data() as OrgSettings & { recordsSyncedV1?: boolean })
    : undefined;

  if (!orgRaw?.recordsSyncedV1) {
    const coreCosSet = new Set(
      CORE_EXPANSION_RECORDS.map((r) => r.cosNumber.trim().toUpperCase())
    );
    const hasCoreWorker = workersSnap.docs.some((d) =>
      coreCosSet.has(String((d.data() as Worker).cosNumber || "").trim().toUpperCase())
    );
    const staffSyncedFlag =
      typeof window !== "undefined" &&
      window.localStorage.getItem("sponsorpro_core_workers_synced_v1") === "1";

    if (actor.role === "Admin" || actor.role === "Manager" || (!hasCoreWorker && !staffSyncedFlag)) {
      await ensureCoreExpansionRecords(actor, { writeAudit: false });
      if (typeof window !== "undefined") {
        window.localStorage.setItem("sponsorpro_core_workers_synced_v1", "1");
      }
    }
  }

  if (actor.role === "Admin") {
    const intSnap = await getDoc(doc(db, "settings", "integrations"));

    const baseOrg = orgRaw
      ? { ...DEFAULT_ORG_SETTINGS, ...orgRaw }
      : DEFAULT_ORG_SETTINGS;
    const cleanOrg = sanitizeOrgSettings(baseOrg);
    const orgDirty =
      !orgSnap.exists() ||
      !orgRaw?.recordsSyncedV1 ||
      cleanOrg.companyName !== baseOrg.companyName ||
      cleanOrg.legalEntity !== baseOrg.legalEntity ||
      cleanOrg.sponsorLicenceNumber !== baseOrg.sponsorLicenceNumber ||
      cleanOrg.authorisingOfficer !== baseOrg.authorisingOfficer ||
      cleanOrg.website !== baseOrg.website ||
      cleanOrg.contactEmail !== baseOrg.contactEmail ||
      cleanOrg.contactPhone !== baseOrg.contactPhone ||
      cleanOrg.ukAddress !== baseOrg.ukAddress ||
      cleanOrg.intlAddress !== baseOrg.intlAddress;

    if (orgDirty) {
      ops.push(
        setDoc(
          doc(db, "settings", "organization"),
          { ...cleanOrg, recordsSyncedV1: true, updatedAt: now },
          { merge: true }
        )
      );
    }

    if (intSnap.exists()) {
      const intRaw = intSnap.data() as IntegrationSettings;
      const cleanInt = sanitizeIntegrationSettings(intRaw);
      if (
        cleanInt.cloudinaryFolder !== intRaw.cloudinaryFolder ||
        cleanInt.brevoSenderName !== intRaw.brevoSenderName ||
        cleanInt.brevoSenderEmail !== intRaw.brevoSenderEmail ||
        cleanInt.brevoComplianceCcEmail !== intRaw.brevoComplianceCcEmail
      ) {
        ops.push(
          setDoc(
            doc(db, "settings", "integrations"),
            { ...cleanInt, updatedAt: now },
            { merge: true }
          )
        );
      }
    }

    const payCfgSnap = await getDoc(doc(db, "settings", "paymentConfig"));
    if (payCfgSnap.exists()) {
      const payRaw = payCfgSnap.data() as CosPaymentConfigSettings;
      if (!payRaw.default1035Migrated && isLegacySeed600FeeConfig(payRaw.feeItems)) {
        ops.push(
          setDoc(
            doc(db, "settings", "paymentConfig"),
            { ...normalizeCosPaymentConfig(payRaw), updatedAt: now },
            { merge: true }
          )
        );
      }
    } else {
      ops.push(setDoc(doc(db, "settings", "paymentConfig"), DEFAULT_COS_PAYMENT_CONFIG));
    }

    const txSnap = await getDocs(collection(db, "cosTransactions"));
    txSnap.docs.forEach((d) => {
      const tx = d.data() as CosPaymentTransaction;
      if (!tx.default1035PaidMigrated) {
        const cleanTx = normalizeLegacyCosTxRecord(tx);
        ops.push(
          updateDoc(doc(db, "cosTransactions", d.id), {
            paymentStatus: cleanTx.paymentStatus,
            proofStatus: cleanTx.proofStatus,
            verificationConfirmed: cleanTx.verificationConfirmed,
            totalPayableGbp: cleanTx.totalPayableGbp,
            amountPaidGbp: cleanTx.amountPaidGbp,
            outstandingBalanceGbp: cleanTx.outstandingBalanceGbp,
            feeLineItems: cleanTx.feeLineItems,
            default1035PaidMigrated: true,
            updatedAt: now,
          }).catch(() => {})
        );
      }
    });
  }

  if (ops.length > 0) {
    await Promise.allSettled(ops);
  }
}

export type { OrgSettings, QuotaSettings, IntegrationSettings };
