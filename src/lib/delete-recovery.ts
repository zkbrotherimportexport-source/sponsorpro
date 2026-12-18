import type { ApplicationStage, CosAllocation, CosStatus, Worker } from "@/types";

export function isZahoorKhanRecord(
  w: Pick<Worker, "employeeCode" | "fullName" | "email">
): boolean {
  const code = (w.employeeCode || "").trim().toUpperCase();
  const name = (w.fullName || "").trim().toLowerCase();
  const email = (w.email || "").trim().toLowerCase();
  return (
    code === "SP-UK-102" ||
    name === "zahoor khan" ||
    email === "zahoor.khan@company-staff.uk"
  );
}

export function shouldAutoRestoreZahoorKhan(
  w: Pick<
    Worker,
    "employeeCode" | "fullName" | "email" | "archived" | "zahoorRestored20261217"
  >
): boolean {
  return (
    isZahoorKhanRecord(w) &&
    Boolean(w.archived) &&
    !Boolean(w.zahoorRestored20261217)
  );
}

export interface WorkerRestoreFields {
  archived: boolean;
  archivedAt: string;
  archivedBy: string;
  cosNumber: string;
  cosId: string;
  updatedBy: string;
  updatedByName: string;
  updatedAt: string;
}

export function buildWorkerRestoreFields(params: {
  worker: Partial<Worker>;
  matchedCos?: Pick<CosAllocation, "id" | "cosNumber"> | null;
  actorUid: string;
  actorName: string;
  now: string;
}): WorkerRestoreFields {
  const { worker, matchedCos, actorUid, actorName, now } = params;
  return {
    archived: false,
    archivedAt: "",
    archivedBy: "",
    cosNumber:
      (worker.archivedCosNumber || worker.cosNumber || matchedCos?.cosNumber || "").trim(),
    cosId: (worker.archivedCosId || worker.cosId || matchedCos?.id || "").trim(),
    updatedBy: actorUid,
    updatedByName: actorName,
    updatedAt: now,
  };
}

export function resolveRestoredCosStatus(
  previousStatus?: CosStatus,
  hasWorker?: boolean
): CosStatus {
  if (previousStatus && previousStatus !== "Withdrawn") {
    return previousStatus;
  }
  return hasWorker ? "Assigned" : "Available";
}

export function resolveRestoredApplicationStage(
  previousStatus?: ApplicationStage
): ApplicationStage {
  if (previousStatus && previousStatus !== "Withdrawn") {
    return previousStatus;
  }
  return "Draft";
}

export function getDoubleConfirmStepMeta(step: 1 | 2, finalLabel = "Confirm Delete") {
  if (step === 1) {
    return {
      step: 1 as const,
      badge: "Warning 1 of 2",
      headline: "First Delete Warning — Please Review",
      buttonLabel: "Continue to Final Warning",
    };
  }
  return {
    step: 2 as const,
    badge: "Final Warning 2 of 2",
    headline: "Final Delete Confirmation — Confirm Again",
    buttonLabel: finalLabel,
  };
}
