"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  Award,
  CreditCard,
  Edit3,
  ExternalLink,
  Eye,
  FileCheck2,
  Filter,
  Info,
  Plus,
  Receipt,
  RefreshCw,
  RotateCcw,
  Settings2,
  ShieldCheck,
  SlidersHorizontal,
  Trash2,
  Upload,
  UserPlus,
} from "lucide-react";
import { useAuth } from "@/context/AuthContext";
import { useData } from "@/context/DataContext";
import { CosPaymentModal } from "@/components/cos/CosPaymentModal";
import { CosLedgerTab } from "@/components/cos/CosLedgerTab";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { Modal } from "@/components/ui/Modal";
import { StatusBadge } from "@/components/ui/Badge";
import { Pagination } from "@/components/ui/Pagination";
import { SortHeader } from "@/components/ui/SortHeader";
import { ToastStack, type ToastMessage } from "@/components/ui/Toast";
import { BRANCHES, SOC_CODES } from "@/lib/constants";
import {
  calculateDynamicCosFees,
  computeOutstandingBalance,
  COS_FEE_GBM_GBP,
  COS_PAYMENT_STATUSES,
  generateCosPaymentReference,
  normalizeCosPaymentConfig,
  resolveCosPayment,
  sanitizeCardLast4,
  summarizeCosPayments,
  validatePaymentVerificationGate,
} from "@/lib/cos-payment";
import { uploadToCloudinary, validateDocumentFile } from "@/lib/cloudinary/client";
import { cosSchema, quotaSettingsSchema } from "@/lib/schemas";
import {
  createCosAllocation,
  deleteCosAllocation,
  saveSettingsDoc,
  submitCosPaymentSubmission,
  updateCosAllocation,
} from "@/lib/firebase/firestore-service";
import {
  formatCurrencyGbp,
  formatDate,
  formatDateTime,
  getDaysUntilExpiry,
  getFriendlyErrorMessage,
} from "@/lib/utils";
import type {
  CosAllocation,
  CosFeeTier,
  CosPaymentStatus,
  CosSponsorSize,
  CosStatus,
  CosType,
  ProofVerificationStatus,
} from "@/types";

export function CosView() {
  const { actor, permissions, permissionError, getIdToken } = useAuth();
  const {
    cosAllocations,
    cosTransactions,
    cosPaymentConfig,
    integrationSettings,
    workers,
    quotaSettings,
    syncing,
    syncError,
    globalSearch,
  } = useData();

  const normalizedPaymentConfig = useMemo(
    () => normalizeCosPaymentConfig(cosPaymentConfig),
    [cosPaymentConfig]
  );
  const activePaymentMethods = useMemo(
    () => normalizedPaymentConfig.paymentMethods.filter((m) => m.active),
    [normalizedPaymentConfig]
  );

  const [activeTab, setActiveTab] = useState<"allocations" | "ledger">("allocations");
  const [localSearch, setLocalSearch] = useState("");
  const [typeFilter, setTypeFilter] = useState("All");
  const [statusFilter, setStatusFilter] = useState("All");
  const [paymentFilter, setPaymentFilter] = useState("All");
  const [branchFilter, setBranchFilter] = useState("All");
  const [sortField, setSortField] = useState("expiryDate");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("asc");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  const [modalOpen, setModalOpen] = useState(false);
  const [quotaModalOpen, setQuotaModalOpen] = useState(false);
  const [viewCos, setViewCos] = useState<CosAllocation | null>(null);
  const [paymentTarget, setPaymentTarget] = useState<CosAllocation | null>(null);
  const [editingCos, setEditingCos] = useState<CosAllocation | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<CosAllocation | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  // Form states
  const [cosNumber, setCosNumber] = useState("");
  const [cosType, setCosType] = useState<CosType>("Defined");
  const [status, setStatus] = useState<CosStatus>("Available");
  const [workerId, setWorkerId] = useState("");
  const [jobTitle, setJobTitle] = useState("");
  const [socCode, setSocCode] = useState("1161");
  const [salaryGbp, setSalaryGbp] = useState("38700");
  const [branch, setBranch] = useState(BRANCHES[0]);
  const [issueDate, setIssueDate] = useState("");
  const [expiryDate, setExpiryDate] = useState("");
  const [workStartDate, setWorkStartDate] = useState("");
  const [workEndDate, setWorkEndDate] = useState("");
  const [notes, setNotes] = useState("");

  // Dynamic CoS fee & payment form states
  const [feeTier, setFeeTier] = useState<CosFeeTier>("Custom");
  const [sponsorSize, setSponsorSize] = useState<CosSponsorSize>("Small / Charitable");
  const [durationYears, setDurationYears] = useState(1);
  const [selectedFeeIds, setSelectedFeeIds] = useState<string[]>([]);
  const [paymentStatus, setPaymentStatus] = useState<CosPaymentStatus>("Pending");
  const [paymentMethodId, setPaymentMethodId] = useState("");
  const [paymentReference, setPaymentReference] = useState("");
  const [payerName, setPayerName] = useState("");
  const [cardLast4, setCardLast4] = useState("");
  const [paymentNotes, setPaymentNotes] = useState("");
  const [proofUrl, setProofUrl] = useState("");
  const [proofFileName, setProofFileName] = useState("");
  const [proofPublicId, setProofPublicId] = useState("");
  const [uploadingProof, setUploadingProof] = useState(false);
  const [verificationConfirmed, setVerificationConfirmed] = useState(false);
  const [rejectionReason, setRejectionReason] = useState("");
  const proofInputRef = useRef<HTMLInputElement | null>(null);

  const [formErr, setFormErr] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  // Quota form states
  const [definedTotal, setDefinedTotal] = useState(String(quotaSettings.definedQuotaTotal));
  const [undefinedTotal, setUndefinedTotal] = useState(String(quotaSettings.undefinedQuotaTotal));
  const [allocationYear, setAllocationYear] = useState(quotaSettings.allocationYear);
  const [licenceExpiryDate, setLicenceExpiryDate] = useState(quotaSettings.licenceExpiryDate);

  const pushToast = (type: "success" | "error", text: string) => {
    const id = Date.now() + Math.random();
    setToasts((p) => [...p, { id, type, text }]);
    setTimeout(() => setToasts((p) => p.filter((t) => t.id !== id)), 4500);
  };

  const definedUsed = cosAllocations.filter(
    (c) => c.cosType === "Defined" && (c.status === "Assigned" || c.status === "Used")
  ).length;
  const undefinedUsed = cosAllocations.filter(
    (c) => c.cosType === "Undefined" && (c.status === "Assigned" || c.status === "Used")
  ).length;
  const paymentSummary = useMemo(
    () => summarizeCosPayments(cosAllocations, normalizedPaymentConfig),
    [cosAllocations, normalizedPaymentConfig]
  );

  const pendingReviewCount = useMemo(() => {
    const txPending = cosTransactions.filter(
      (t) => t.paymentStatus === "Pending" && t.proofStatus === "Pending Review"
    ).length;
    return Math.max(txPending, paymentSummary.pendingVerificationCount);
  }, [cosTransactions, paymentSummary.pendingVerificationCount]);

  const optionalFeeItems = useMemo(
    () =>
      normalizedPaymentConfig.feeItems.filter(
        (f) =>
          f.active &&
          f.optional &&
          (f.appliesToCosType === "All" || f.appliesToCosType === cosType)
      ),
    [normalizedPaymentConfig, cosType]
  );

  const selectedMethod = useMemo(
    () =>
      activePaymentMethods.find((m) => m.id === paymentMethodId) ||
      activePaymentMethods[0] ||
      null,
    [activePaymentMethods, paymentMethodId]
  );

  const dynamicFeeResult = useMemo(
    () =>
      calculateDynamicCosFees(normalizedPaymentConfig, {
        cosType,
        durationYears,
        selectedOptionalFeeIds: selectedFeeIds,
        paymentStatus,
      }),
    [normalizedPaymentConfig, cosType, durationYears, selectedFeeIds, paymentStatus]
  );

  const openCreateModal = (preselectedWorkerId = "") => {
    setEditingCos(null);
    setFormErr(null);
    const nextCosRef = `C2G9Z${Math.floor(10000 + Math.random() * 89999)}X`;
    setCosNumber(nextCosRef);
    setCosType("Defined");
    const preWorker = workers.find((w) => w.id === preselectedWorkerId);
    setStatus(preWorker ? "Assigned" : "Available");
    setWorkerId(preWorker ? preWorker.id : "");
    setJobTitle(preWorker ? preWorker.jobTitle : "");
    setSocCode(preWorker ? preWorker.socCode : "1161");
    setSalaryGbp(preWorker ? String(preWorker.salaryGbp) : "38700");
    setBranch(preWorker ? preWorker.branch : BRANCHES[0]);
    const today = new Date().toISOString().slice(0, 10);
    const in90 = new Date(Date.now() + 90 * 86400000).toISOString().slice(0, 10);
    setIssueDate(today);
    setExpiryDate(in90);
    setWorkStartDate(today);
    setWorkEndDate("");
    setNotes("");

    const defaultMethod = activePaymentMethods[0];
    setFeeTier("Custom");
    setSponsorSize("Small / Charitable");
    setDurationYears(1);
    setSelectedFeeIds([]);
    setPaymentStatus("Pending");
    setPaymentMethodId(defaultMethod?.id || "");
    setPaymentReference(
      generateCosPaymentReference(
        nextCosRef,
        undefined,
        defaultMethod?.referencePrefix || "PAY"
      )
    );
    setPayerName(actor?.name || "");
    setCardLast4("");
    setPaymentNotes("");
    setProofUrl("");
    setProofFileName("");
    setProofPublicId("");
    setVerificationConfirmed(false);
    setRejectionReason("");
    setModalOpen(true);
  };

  const openEditModal = (c: CosAllocation) => {
    setEditingCos(c);
    setFormErr(null);
    setCosNumber(c.cosNumber);
    setCosType(c.cosType);
    setStatus(c.status);
    setWorkerId(c.workerId);
    setJobTitle(c.jobTitle);
    setSocCode(c.socCode);
    setSalaryGbp(String(c.salaryGbp));
    setBranch(c.branch);
    setIssueDate(c.issueDate);
    setExpiryDate(c.expiryDate);
    setWorkStartDate(c.workStartDate || "");
    setWorkEndDate(c.workEndDate || "");
    setNotes(c.notes || "");

    const resolvedPay = resolveCosPayment(c, normalizedPaymentConfig);
    const matchedMethod =
      activePaymentMethods.find((m) => m.id === resolvedPay.paymentMethodId) ||
      activePaymentMethods.find((m) => m.name === resolvedPay.paymentMethod) ||
      activePaymentMethods[0];
    setFeeTier(resolvedPay.feeTier || "Custom");
    setSponsorSize(resolvedPay.sponsorSize);
    setDurationYears(resolvedPay.iscDurationYears || 1);
    setSelectedFeeIds(resolvedPay.selectedFeeIds || []);
    setPaymentStatus(resolvedPay.paymentStatus);
    setPaymentMethodId(matchedMethod?.id || "");
    setPaymentReference(
      resolvedPay.paymentReference ||
        generateCosPaymentReference(
          c.cosNumber,
          undefined,
          matchedMethod?.referencePrefix || "PAY"
        )
    );
    setPayerName(resolvedPay.payerName || actor?.name || "");
    setCardLast4(resolvedPay.cardLast4 || "");
    setPaymentNotes(resolvedPay.paymentNotes || "");
    setProofUrl(resolvedPay.proofUrl || "");
    setProofFileName(resolvedPay.proofFileName || "");
    setProofPublicId(c.proofPublicId || "");
    setVerificationConfirmed(resolvedPay.paymentStatus === "Paid");
    setRejectionReason(resolvedPay.rejectionReason || "");
    setModalOpen(true);
  };

  const handleModalProofUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setFormErr(null);

    const validationErr = validateDocumentFile(file);
    if (validationErr) {
      setFormErr(validationErr);
      e.target.value = "";
      return;
    }

    if (!integrationSettings.cloudinaryCloudName?.trim()) {
      setFormErr(
        "File upload storage is not configured in Settings → System Config. Paste a verified HTTPS receipt link below instead."
      );
      e.target.value = "";
      return;
    }

    setUploadingProof(true);
    try {
      const token = await getIdToken();
      const uploaded = await uploadToCloudinary({
        file,
        cloudName: integrationSettings.cloudinaryCloudName,
        uploadPreset: integrationSettings.cloudinaryUploadPreset,
        folder: `${integrationSettings.cloudinaryFolder || "sponsorpro/documents"}/cos-proofs`,
        authToken: token ?? undefined,
      });
      setProofUrl(uploaded.secureUrl);
      setProofFileName(file.name);
      setProofPublicId(uploaded.publicId);
    } catch (err) {
      setFormErr(getFriendlyErrorMessage(err, "Failed to upload payment proof."));
    } finally {
      setUploadingProof(false);
      e.target.value = "";
    }
  };

  const handleSaveCos = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormErr(null);
    if (!actor) {
      setFormErr(
        permissionError || syncError || "Account sync is required before assigning CoS."
      );
      return;
    }
    if (!permissions.canManageCos) {
      setFormErr("Only Managers or Administrators can create or edit CoS records.");
      return;
    }

    if (
      paymentStatus === "Paid" ||
      paymentStatus === "Failed" ||
      paymentStatus === "Refunded"
    ) {
      const gate = validatePaymentVerificationGate({
        targetStatus: paymentStatus,
        canVerifyPayments: permissions.canVerifyCosPayments,
        verificationConfirmed,
        requiresProof: Boolean(selectedMethod?.requiresProof),
        hasProof: Boolean(proofUrl.trim()),
        rejectionReason,
      });
      if (!gate.ok) {
        setFormErr(gate.error || "Payment verification gate check failed.");
        return;
      }
    }

    const linkedWorker = workers.find((w) => w.id === workerId);
    const isCard = selectedMethod?.methodType === "Card Payment";
    const totalDueGbp = dynamicFeeResult.totalPayableGbp;
    const amountPaidGbp = paymentStatus === "Paid" ? totalDueGbp : 0;
    const outstandingBalanceGbp = computeOutstandingBalance(
      totalDueGbp,
      amountPaidGbp,
      paymentStatus
    );
    const proofStatus: ProofVerificationStatus =
      paymentStatus === "Paid"
        ? "Verified"
        : paymentStatus === "Failed"
          ? "Rejected"
          : proofUrl.trim()
            ? "Pending Review"
            : "Not Submitted";

    const parsed = cosSchema.safeParse({
      cosNumber: cosNumber.toUpperCase(),
      cosType,
      status: linkedWorker && status === "Available" ? "Assigned" : status,
      workerId,
      workerName: linkedWorker ? linkedWorker.fullName : "",
      jobTitle,
      socCode,
      salaryGbp: Number(salaryGbp),
      branch,
      issueDate,
      expiryDate,
      workStartDate,
      workEndDate,
      notes,
      paymentStatus,
      feeTier,
      sponsorSize,
      iscDurationYears: durationYears,
      iscExempt: false,
      priorityService: selectedFeeIds.length > 0,
      cosFeeGbp:
        dynamicFeeResult.lineItems[0]?.totalGbp ?? COS_FEE_GBM_GBP,
      iscFeeGbp: dynamicFeeResult.lineItems
        .filter((li) => li.perYear)
        .reduce((s, li) => s + li.totalGbp, 0),
      priorityFeeGbp: dynamicFeeResult.optionalTotalGbp,
      paymentAmountGbp: totalDueGbp,
      amountPaidGbp,
      outstandingBalanceGbp,
      selectedFeeIds,
      feeLineItems: dynamicFeeResult.lineItems,
      paymentMethodId: selectedMethod?.id || "",
      paymentMethod: selectedMethod?.name || "",
      paymentReference: paymentReference.trim().toUpperCase(),
      payerName: payerName.trim(),
      cardLast4: isCard ? sanitizeCardLast4(cardLast4) : "",
      paymentNotes: paymentNotes.trim(),
      proofUrl: proofUrl.trim(),
      proofFileName: proofFileName.trim(),
      proofPublicId,
      proofStatus,
      rejectionReason: paymentStatus === "Failed" ? rejectionReason.trim() : "",
    });

    if (!parsed.success) {
      setFormErr(parsed.error.issues[0]?.message || "Check required CoS fields.");
      return;
    }

    setSaving(true);
    try {
      if (editingCos) {
        await updateCosAllocation(editingCos.id, parsed.data, actor);
        pushToast("success", `Updated CoS ${parsed.data.cosNumber}.`);
      } else {
        const createdId = await createCosAllocation(parsed.data, actor);
        if (proofUrl.trim() && paymentStatus === "Pending" && selectedMethod) {
          await submitCosPaymentSubmission(
            {
              cosId: createdId,
              cosNumber: parsed.data.cosNumber,
              workerId: parsed.data.workerId,
              workerName: parsed.data.workerName,
              paymentMethodId: selectedMethod.id,
              paymentMethodName: selectedMethod.name,
              paymentReference:
                parsed.data.paymentReference ||
                generateCosPaymentReference(parsed.data.cosNumber),
              payerName: parsed.data.payerName || actor.name,
              cardLast4: parsed.data.cardLast4,
              proofUrl: proofUrl.trim(),
              proofFileName: proofFileName.trim() || "payment-receipt",
              proofPublicId,
              feeLineItems: dynamicFeeResult.lineItems,
              selectedFeeIds,
              durationYears,
              totalPayableGbp: totalDueGbp,
              submissionNote: parsed.data.paymentNotes,
            },
            actor
          ).catch(() => {});
        }
        const payLabel =
          parsed.data.paymentStatus === "Paid"
            ? ` (Paid ${formatCurrencyGbp(parsed.data.paymentAmountGbp)})`
            : proofUrl.trim()
              ? " (Proof submitted for review)"
              : "";
        pushToast("success", `Allocated CoS ${parsed.data.cosNumber}${payLabel}.`);
      }
      setModalOpen(false);
    } catch (err) {
      setFormErr(getFriendlyErrorMessage(err, "Failed to save CoS."));
    } finally {
      setSaving(false);
    }
  };

  const handleSaveQuota = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!actor) {
      pushToast(
        "error",
        permissionError || syncError || "Account sync is required before updating quotas."
      );
      return;
    }
    if (!permissions.canAdjustQuota) return;
    const parsed = quotaSettingsSchema.safeParse({
      definedQuotaTotal: Number(definedTotal),
      undefinedQuotaTotal: Number(undefinedTotal),
      allocationYear,
      licenceExpiryDate,
    });
    if (!parsed.success) {
      pushToast("error", parsed.error.issues[0]?.message || "Invalid quota input.");
      return;
    }
    try {
      await saveSettingsDoc("quotas", parsed.data, actor);
      pushToast("success", "Annual CoS quota settings updated.");
      setQuotaModalOpen(false);
    } catch (err) {
      pushToast("error", getFriendlyErrorMessage(err, "Failed to update quota settings."));
    }
  };

  const confirmDelete = async () => {
    if (!actor) {
      pushToast(
        "error",
        permissionError || syncError || "Account sync is required before deleting CoS records."
      );
      return;
    }
    if (!permissions.canManageUsers || !deleteTarget) return;
    setDeleting(true);
    try {
      await deleteCosAllocation(deleteTarget.id, deleteTarget.cosNumber, actor);
      pushToast("success", `Deleted CoS ${deleteTarget.cosNumber}.`);
      setDeleteTarget(null);
    } catch (err) {
      pushToast("error", getFriendlyErrorMessage(err, "Delete failed."));
    } finally {
      setDeleting(false);
    }
  };

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get("action") === "new" && permissions.canManageCos) {
      openCreateModal(params.get("workerId") || "");
    }
  }, [permissions.canManageCos, workers.length]);

  const hasActiveFilters =
    Boolean(localSearch) ||
    typeFilter !== "All" ||
    statusFilter !== "All" ||
    paymentFilter !== "All" ||
    branchFilter !== "All";

  const resetFilters = () => {
    setLocalSearch("");
    setTypeFilter("All");
    setStatusFilter("All");
    setPaymentFilter("All");
    setBranchFilter("All");
    setPage(1);
  };

  const handleSort = (field: string) => {
    if (sortField === field) {
      setSortDir((d) => (d === "asc" ? "desc" : "asc"));
    } else {
      setSortField(field);
      setSortDir("asc");
    }
    setPage(1);
  };

  const filtered = useMemo(() => {
    const q = (localSearch || globalSearch).trim().toLowerCase();
    return cosAllocations
      .filter((c) => {
        if (q) {
          const hay = [
            c.cosNumber,
            c.workerName,
            c.jobTitle,
            c.socCode,
            c.branch,
            c.paymentReference || "",
          ]
            .join(" ")
            .toLowerCase();
          if (!hay.includes(q)) return false;
        }
        if (typeFilter !== "All" && c.cosType !== typeFilter) return false;
        if (statusFilter !== "All" && c.status !== statusFilter) return false;
        if (paymentFilter !== "All") {
          const resolvedPay = resolveCosPayment(c, normalizedPaymentConfig);
          if (resolvedPay.paymentStatus !== paymentFilter) return false;
        }
        if (branchFilter !== "All" && c.branch !== branchFilter) return false;
        return true;
      })
      .sort((a, b) => {
        const dir = sortDir === "asc" ? 1 : -1;
        switch (sortField) {
          case "cosNumber":
            return a.cosNumber.localeCompare(b.cosNumber) * dir;
          case "salaryGbp":
            return (a.salaryGbp - b.salaryGbp) * dir;
          case "paymentAmountGbp":
            return (
              (resolveCosPayment(a, normalizedPaymentConfig).totalAmountGbp -
                resolveCosPayment(b, normalizedPaymentConfig).totalAmountGbp) *
              dir
            );
          case "status":
            return a.status.localeCompare(b.status) * dir;
          case "expiryDate":
          default:
            return (a.expiryDate || "").localeCompare(b.expiryDate || "") * dir;
        }
      });
  }, [
    cosAllocations,
    localSearch,
    globalSearch,
    typeFilter,
    statusFilter,
    paymentFilter,
    branchFilter,
    sortField,
    sortDir,
  ]);

  const paginated = useMemo(() => {
    const start = (page - 1) * pageSize;
    return filtered.slice(start, start + pageSize);
  }, [filtered, page, pageSize]);

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col gap-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-xs sm:p-5 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-[#1a365d] sm:text-2xl">
            Worker CoS &amp; Quota Allocation
          </h1>
          <p className="mt-1 text-xs text-slate-500 sm:text-sm">
            Allocate Defined &amp; Undefined Certificates of Sponsorship, monitor 3-month
            CoS expiry windows, and enforce UKVI annual quotas.
          </p>
        </div>

        <div className="grid w-full grid-cols-2 gap-2.5 sm:flex sm:w-auto sm:flex-wrap sm:items-center sm:gap-2.5 shrink-0">
          {permissions.canManageSettings && (
            <Link
              href="/settings?tab=fees"
              className="inline-flex h-10 items-center justify-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 whitespace-nowrap"
            >
              <Settings2 className="h-4 w-4 shrink-0 text-[#d4af37]" />
              Fee Rules
            </Link>
          )}
          {permissions.canAdjustQuota && (
            <button
              type="button"
              onClick={() => {
                setDefinedTotal(String(quotaSettings.definedQuotaTotal));
                setUndefinedTotal(String(quotaSettings.undefinedQuotaTotal));
                setAllocationYear(quotaSettings.allocationYear);
                setLicenceExpiryDate(quotaSettings.licenceExpiryDate);
                setQuotaModalOpen(true);
              }}
              className="inline-flex h-10 items-center justify-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 whitespace-nowrap"
            >
              <SlidersHorizontal className="h-4 w-4 shrink-0 text-[#1a365d]" />
              Configure Quota
            </button>
          )}
          {permissions.canManageCos && (
            <button
              type="button"
              onClick={() => openCreateModal()}
              className="col-span-2 inline-flex h-10 items-center justify-center gap-1.5 rounded-xl bg-[#1a365d] px-4 text-xs font-semibold text-white shadow-xs transition hover:bg-[#13294b] whitespace-nowrap sm:col-span-1"
            >
              <Plus className="h-4 w-4 shrink-0 text-[#d4af37]" />
              Allocate CoS
            </button>
          )}
        </div>
      </div>

      {/* Sub-Navigation Tabs: Allocations vs Payments & Verification Ledger */}
      <div className="rounded-2xl border border-slate-200 bg-white p-1.5 shadow-xs">
        <div className="grid grid-cols-2 gap-1.5 sm:inline-flex">
          <button
            type="button"
            onClick={() => setActiveTab("allocations")}
            className={`inline-flex h-9 items-center justify-center gap-2 rounded-xl px-4 text-xs font-semibold transition whitespace-nowrap ${
              activeTab === "allocations"
                ? "bg-[#1a365d] text-white shadow-xs"
                : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
            }`}
          >
            <Award className="h-3.5 w-3.5 text-[#d4af37]" />
            CoS Allocations ({cosAllocations.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("ledger")}
            className={`inline-flex h-9 items-center justify-center gap-2 rounded-xl px-4 text-xs font-semibold transition whitespace-nowrap ${
              activeTab === "ledger"
                ? "bg-[#1a365d] text-white shadow-xs"
                : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
            }`}
          >
            <Receipt className="h-3.5 w-3.5 text-[#d4af37]" />
            <span>Payments &amp; Verification</span>
            {pendingReviewCount > 0 && (
              <span className="rounded-full bg-amber-400 px-1.5 py-0.5 text-[10px] font-bold text-[#1a365d] tabular-nums">
                {pendingReviewCount}
              </span>
            )}
          </button>
        </div>
      </div>

      {activeTab === "ledger" ? (
        <CosLedgerTab
          onSelectCos={(target) => setPaymentTarget(target)}
          onToast={pushToast}
        />
      ) : (
        <>

      {/* Quota & Payment Summary Cards */}
      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-5">
        <div className="rounded-2xl border border-slate-200 bg-white p-3.5 shadow-xs sm:p-4">
          <div className="text-[11px] font-medium text-slate-500 sm:text-xs">Defined CoS Quota</div>
          <div className="mt-1.5 flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
            <span className="text-xl font-bold text-[#1a365d] tabular-nums sm:text-2xl">
              {definedUsed} / {quotaSettings.definedQuotaTotal}
            </span>
            <span className="text-[11px] text-slate-500 sm:text-xs">
              ({Math.max(0, quotaSettings.definedQuotaTotal - definedUsed)} left)
            </span>
          </div>
          <div className="mt-2.5 h-2 rounded-full bg-slate-100">
            <div
              className="h-full rounded-full bg-[#1a365d]"
              style={{
                width: `${
                  quotaSettings.definedQuotaTotal > 0
                    ? Math.min(100, (definedUsed / quotaSettings.definedQuotaTotal) * 100)
                    : 0
                }%`,
              }}
            />
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-3.5 shadow-xs sm:p-4">
          <div className="text-[11px] font-medium text-slate-500 sm:text-xs">Undefined CoS Quota</div>
          <div className="mt-1.5 flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
            <span className="text-xl font-bold text-[#8a6d14] tabular-nums sm:text-2xl">
              {undefinedUsed} / {quotaSettings.undefinedQuotaTotal}
            </span>
            <span className="text-[11px] text-slate-500 sm:text-xs">
              ({Math.max(0, quotaSettings.undefinedQuotaTotal - undefinedUsed)} left)
            </span>
          </div>
          <div className="mt-2.5 h-2 rounded-full bg-slate-100">
            <div
              className="h-full rounded-full bg-[#d4af37]"
              style={{
                width: `${
                  quotaSettings.undefinedQuotaTotal > 0
                    ? Math.min(100, (undefinedUsed / quotaSettings.undefinedQuotaTotal) * 100)
                    : 0
                }%`,
              }}
            />
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-3.5 shadow-xs sm:p-4">
          <div className="text-[11px] font-medium text-slate-500 sm:text-xs">Ready / Available</div>
          <div className="mt-1.5 text-xl font-bold text-sky-700 tabular-nums sm:text-2xl">
            {cosAllocations.filter((c) => c.status === "Available").length}
          </div>
          <p className="mt-1 text-[11px] text-slate-500">
            Ready to assign to workers
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-3.5 shadow-xs sm:p-4">
          <div className="text-[11px] font-medium text-slate-500 sm:text-xs">Allocation Year</div>
          <div className="mt-1.5 text-xl font-bold text-slate-900 tabular-nums sm:text-2xl">
            {quotaSettings.allocationYear}
          </div>
          <p className="mt-1 text-[11px] text-slate-500">
            Expires {formatDate(quotaSettings.licenceExpiryDate)}
          </p>
        </div>

        <div className="col-span-2 rounded-2xl border border-slate-200 bg-white p-3.5 shadow-xs sm:p-4 lg:col-span-1">
          <div className="text-[11px] font-medium text-slate-500 sm:text-xs">CoS Fee Payments</div>
          <div className="mt-1.5 flex items-baseline gap-2">
            <span className="text-xl font-bold text-emerald-700 tabular-nums sm:text-2xl">
              {formatCurrencyGbp(paymentSummary.totalPaidGbp)}
            </span>
            <span className="text-xs font-medium text-slate-500">paid</span>
          </div>
          <p className="mt-1 text-[11px] text-slate-500 tabular-nums">
            Bal {formatCurrencyGbp(paymentSummary.totalOutstandingGbp)}
            {pendingReviewCount > 0 ? ` · ${pendingReviewCount} proof review` : ""}
          </p>
        </div>
      </div>

      {/* Filters */}
      <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs font-semibold text-slate-700">
            <Filter className="h-3.5 w-3.5 text-[#1a365d]" />
            Filter CoS Records
          </div>
          {hasActiveFilters && (
            <button
              type="button"
              onClick={resetFilters}
              className="inline-flex items-center gap-1 text-xs font-semibold text-rose-700 hover:underline"
            >
              <RotateCcw className="h-3 w-3" />
              Reset Filters
            </button>
          )}
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <input
            type="search"
            value={localSearch}
            onChange={(e) => {
              setLocalSearch(e.target.value);
              setPage(1);
            }}
            placeholder="Search CoS #, worker, payment ref..."
            className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs focus:border-[#1a365d] focus:bg-white focus:outline-none"
          />
          <select
            value={typeFilter}
            onChange={(e) => {
              setTypeFilter(e.target.value);
              setPage(1);
            }}
            className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs"
          >
            <option value="All">All CoS Types</option>
            <option value="Defined">Defined</option>
            <option value="Undefined">Undefined</option>
          </select>
          <select
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value);
              setPage(1);
            }}
            className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs"
          >
            <option value="All">All Statuses</option>
            <option value="Draft">Draft</option>
            <option value="Available">Available</option>
            <option value="Assigned">Assigned</option>
            <option value="Used">Used</option>
            <option value="Expired">Expired</option>
            <option value="Withdrawn">Withdrawn</option>
          </select>
          <select
            value={paymentFilter}
            onChange={(e) => {
              setPaymentFilter(e.target.value);
              setPage(1);
            }}
            className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs"
          >
            <option value="All">All Payments</option>
            {COS_PAYMENT_STATUSES.map((st) => (
              <option key={st} value={st}>
                Payment: {st}
              </option>
            ))}
          </select>
          <select
            value={branchFilter}
            onChange={(e) => {
              setBranchFilter(e.target.value);
              setPage(1);
            }}
            className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs"
          >
            <option value="All">All Branches</option>
            {BRANCHES.map((b) => (
              <option key={b} value={b}>
                {b}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Table */}
      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
        {syncing && cosAllocations.length === 0 ? (
          <div className="space-y-3 p-6">
            {[1, 2, 3, 4].map((i) => (
              <div key={i} className="h-12 animate-pulse rounded-xl bg-slate-100" />
            ))}
          </div>
        ) : paginated.length === 0 ? (
          <div className="p-12 text-center">
            <Award className="mx-auto h-10 w-10 text-slate-300" />
            <p className="mt-2 text-sm font-semibold text-slate-800">No CoS records found</p>
          </div>
        ) : (
          <>
            <div className="hidden overflow-x-auto md:block">
              <table className="w-full border-collapse text-left text-xs">
                <thead className="border-b border-slate-200 bg-slate-50/90">
                  <tr>
                    <th className="px-4 py-3">
                      <SortHeader label="CoS Reference" field="cosNumber" sortField={sortField} sortDir={sortDir} onSort={handleSort} />
                    </th>
                    <th className="px-4 py-3 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                      Type
                    </th>
                    <th className="px-4 py-3 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                      Assigned Worker
                    </th>
                    <th className="px-4 py-3 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                      Role &amp; SOC
                    </th>
                    <th className="px-4 py-3">
                      <SortHeader label="Salary" field="salaryGbp" sortField={sortField} sortDir={sortDir} onSort={handleSort} />
                    </th>
                    <th className="px-4 py-3">
                      <SortHeader label="Payment & Fees" field="paymentAmountGbp" sortField={sortField} sortDir={sortDir} onSort={handleSort} />
                    </th>
                    <th className="px-4 py-3">
                      <SortHeader label="CoS Expiry" field="expiryDate" sortField={sortField} sortDir={sortDir} onSort={handleSort} />
                    </th>
                    <th className="px-4 py-3">
                      <SortHeader label="Status" field="status" sortField={sortField} sortDir={sortDir} onSort={handleSort} />
                    </th>
                    <th className="px-4 py-3 text-right text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                      Actions
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {paginated.map((c) => {
                    const days = getDaysUntilExpiry(c.expiryDate);
                    const pay = resolveCosPayment(c, normalizedPaymentConfig);
                    const needsVerify =
                      permissions.canVerifyCosPayments &&
                      pay.paymentStatus === "Pending" &&
                      pay.proofStatus === "Pending Review";
                    return (
                      <tr key={c.id} className="hover:bg-slate-50/80">
                        <td className="px-4 py-3.5 font-mono font-bold text-[#1a365d]">
                          {c.cosNumber}
                        </td>
                        <td className="px-4 py-3.5">
                          <StatusBadge
                            label={c.cosType}
                            tone={c.cosType === "Defined" ? "navy" : "gold"}
                            dot={false}
                          />
                        </td>
                        <td className="px-4 py-3.5 font-medium text-slate-800">
                          {c.workerName || <span className="text-slate-400">Unassigned</span>}
                        </td>
                        <td className="px-4 py-3.5">
                          <div className="font-medium text-slate-800">{c.jobTitle}</div>
                          <div className="text-[11px] text-slate-500">
                            SOC {c.socCode} · {c.branch}
                          </div>
                        </td>
                        <td className="px-4 py-3.5 font-semibold text-slate-800 tabular-nums">
                          {formatCurrencyGbp(c.salaryGbp)}
                        </td>
                        <td className="px-4 py-3.5">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-semibold text-slate-900 tabular-nums">
                              {formatCurrencyGbp(pay.totalAmountGbp)}
                            </span>
                            <StatusBadge
                              label={pay.paymentStatus}
                              dot={false}
                              className="px-2 py-0 text-[10px]"
                            />
                            {pay.proofStatus !== "Not Submitted" && (
                              <StatusBadge
                                label={pay.proofStatus}
                                dot={false}
                                className="px-2 py-0 text-[10px]"
                              />
                            )}
                          </div>
                          {pay.outstandingBalanceGbp > 0 && (
                            <div className="mt-0.5 text-[10px] font-medium text-amber-700 tabular-nums">
                              Outstanding: {formatCurrencyGbp(pay.outstandingBalanceGbp)}
                            </div>
                          )}
                          {pay.paymentReference && (
                            <div className="mt-0.5 font-mono text-[10px] text-slate-500">
                              {pay.paymentReference}
                            </div>
                          )}
                        </td>
                        <td className="px-4 py-3.5">
                          <div className="tabular-nums">{formatDate(c.expiryDate)}</div>
                          {c.status === "Assigned" && days !== null && (
                            <span
                              className={`text-[11px] font-semibold ${
                                days <= 14 ? "text-rose-600" : "text-slate-500"
                              }`}
                            >
                              {days < 0 ? "Lapsed" : `${days}d to use`}
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-3.5">
                          <StatusBadge label={c.status} />
                        </td>
                        <td className="px-4 py-3.5 text-right">
                          <div className="flex justify-end gap-1">
                            <button
                              type="button"
                              onClick={() => setViewCos(c)}
                              className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-[#1a365d]"
                              title={`View CoS ${c.cosNumber}`}
                              aria-label={`View CoS ${c.cosNumber}`}
                            >
                              <Eye className="h-4 w-4" />
                            </button>
                            {needsVerify ? (
                              <button
                                type="button"
                                onClick={() => setPaymentTarget(c)}
                                className="inline-flex items-center gap-1 rounded-lg bg-amber-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-amber-700 whitespace-nowrap"
                                title={`Verify payment proof for CoS ${c.cosNumber}`}
                              >
                                <ShieldCheck className="h-3 w-3" />
                                Verify
                              </button>
                            ) : pay.paymentStatus === "Pending" ||
                              pay.paymentStatus === "Failed" ? (
                              <button
                                type="button"
                                onClick={() => setPaymentTarget(c)}
                                className="inline-flex items-center gap-1 rounded-lg bg-emerald-700 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-emerald-800 whitespace-nowrap"
                                title={`Submit payment or proof for CoS ${c.cosNumber}`}
                              >
                                <CreditCard className="h-3 w-3" />
                                Pay / Proof
                              </button>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setPaymentTarget(c)}
                                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-semibold text-[#1a365d] hover:bg-slate-50 whitespace-nowrap"
                                title={`Receipt for CoS ${c.cosNumber}`}
                              >
                                <Receipt className="h-3 w-3 text-[#d4af37]" />
                                Receipt
                              </button>
                            )}
                            {permissions.canManageCos &&
                              (c.status === "Available" || c.status === "Draft") && (
                                <button
                                  type="button"
                                  onClick={() => openEditModal(c)}
                                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] font-semibold text-[#1a365d] hover:bg-slate-100 whitespace-nowrap"
                                  title={`Assign CoS ${c.cosNumber}`}
                                >
                                  <UserPlus className="h-3 w-3 text-[#d4af37]" />
                                  Assign
                                </button>
                              )}
                            {permissions.canManageCos && (
                              <button
                                type="button"
                                onClick={() => openEditModal(c)}
                                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-[#1a365d]"
                                title={`Edit CoS ${c.cosNumber}`}
                                aria-label={`Edit CoS ${c.cosNumber}`}
                              >
                                <Edit3 className="h-4 w-4" />
                              </button>
                            )}
                            {permissions.canManageUsers && (
                              <button
                                type="button"
                                onClick={() => setDeleteTarget(c)}
                                className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                                title={`Delete CoS ${c.cosNumber}`}
                                aria-label={`Delete CoS ${c.cosNumber}`}
                              >
                                <Trash2 className="h-4 w-4" />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <div className="divide-y divide-slate-200 md:hidden">
              {paginated.map((c) => {
                const pay = resolveCosPayment(c, normalizedPaymentConfig);
                return (
                  <div key={c.id} className="p-4 space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => setViewCos(c)}
                        className="font-mono text-sm font-bold text-[#1a365d] hover:underline"
                      >
                        {c.cosNumber}
                      </button>
                      <StatusBadge label={c.status} />
                    </div>
                    <div className="text-xs text-slate-700">
                      {c.workerName || "Unassigned"} · {c.jobTitle} ({c.cosType}) · Expires{" "}
                      <span className="font-medium text-slate-900">{formatDate(c.expiryDate)}</span>
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-100 bg-slate-50 px-3 py-2 text-xs">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold text-slate-900 tabular-nums">
                          {formatCurrencyGbp(pay.totalAmountGbp)}
                        </span>
                        <StatusBadge
                          label={pay.paymentStatus}
                          dot={false}
                          className="px-2 py-0 text-[10px]"
                        />
                        {pay.outstandingBalanceGbp > 0 && (
                          <span className="text-[10px] font-medium text-amber-700 tabular-nums">
                            Bal: {formatCurrencyGbp(pay.outstandingBalanceGbp)}
                          </span>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() => setPaymentTarget(c)}
                        className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-semibold whitespace-nowrap ${
                          pay.paymentStatus === "Pending" || pay.paymentStatus === "Failed"
                            ? "bg-emerald-700 text-white"
                            : "border border-slate-200 bg-white text-[#1a365d]"
                        }`}
                      >
                        {pay.paymentStatus === "Pending" || pay.paymentStatus === "Failed" ? (
                          <>
                            <CreditCard className="h-3 w-3" />
                            Pay / Proof
                          </>
                        ) : (
                          <>
                            <Receipt className="h-3 w-3 text-[#d4af37]" />
                            Receipt
                          </>
                        )}
                      </button>
                    </div>
                    <div className="flex items-center gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => setViewCos(c)}
                        className="inline-flex h-8 flex-1 items-center justify-center gap-1.5 rounded-lg bg-[#1a365d] px-3 text-xs font-semibold text-white"
                      >
                        <Eye className="h-3.5 w-3.5 text-[#d4af37]" />
                        View Details
                      </button>
                      {permissions.canManageCos && (
                        <button
                          type="button"
                          onClick={() => openEditModal(c)}
                          className="inline-flex h-8 items-center justify-center gap-1 rounded-lg border border-slate-300 px-3 text-xs font-semibold text-slate-700"
                        >
                          <Edit3 className="h-3.5 w-3.5" />
                          Edit
                        </button>
                      )}
                      {permissions.canManageUsers && (
                        <button
                          type="button"
                          onClick={() => setDeleteTarget(c)}
                          className="inline-flex h-8 items-center justify-center rounded-lg border border-rose-200 px-2.5 text-rose-600 hover:bg-rose-50"
                          aria-label={`Delete CoS ${c.cosNumber}`}
                          title={`Delete CoS ${c.cosNumber}`}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </>
        )}

        <Pagination
          page={page}
          pageSize={pageSize}
          totalItems={filtered.length}
          onPageChange={setPage}
          onPageSizeChange={setPageSize}
        />
      </div>
        </>
      )}

      {/* Add / Edit CoS Modal */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        size="lg"
        title={editingCos ? `Edit CoS · ${editingCos.cosNumber}` : "Allocate New CoS"}
        subtitle="Assigning a CoS to a worker synchronizes both records automatically"
      >
        <form onSubmit={handleSaveCos} className="space-y-4">
          {formErr && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2 text-xs text-rose-800">
              {formErr}
            </div>
          )}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">CoS Reference Number *</label>
              <input
                required
                value={cosNumber}
                onChange={(e) => setCosNumber(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm uppercase"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">CoS Category *</label>
              <select
                value={cosType}
                onChange={(e) => setCosType(e.target.value as CosType)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
              >
                <option value="Defined">Defined (Entry Clearance)</option>
                <option value="Undefined">Undefined (In-Country / Extension)</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">Status *</label>
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value as CosStatus)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
              >
                <option value="Draft">Draft</option>
                <option value="Available">Available</option>
                <option value="Assigned">Assigned</option>
                <option value="Used">Used</option>
                <option value="Expired">Expired</option>
                <option value="Withdrawn">Withdrawn</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">Assign to Worker</label>
              <select
                value={workerId}
                onChange={(e) => {
                  const id = e.target.value;
                  setWorkerId(id);
                  const w = workers.find((x) => x.id === id);
                  if (w) {
                    setJobTitle(w.jobTitle);
                    setSocCode(w.socCode);
                    setSalaryGbp(String(w.salaryGbp));
                    setBranch(w.branch);
                    if (status === "Available" || status === "Draft") setStatus("Assigned");
                  }
                }}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
              >
                <option value="">— Unassigned —</option>
                {workers.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.fullName} ({w.employeeCode})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">Job Title *</label>
              <input
                required
                value={jobTitle}
                onChange={(e) => setJobTitle(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">SOC Code *</label>
              <select
                value={socCode}
                onChange={(e) => setSocCode(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
              >
                {SOC_CODES.map((s) => (
                  <option key={s.code} value={s.code}>
                    {s.code} — {s.title}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">Salary (GBP £) *</label>
              <input
                type="number"
                required
                value={salaryGbp}
                onChange={(e) => setSalaryGbp(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">Branch *</label>
              <select
                value={branch}
                onChange={(e) => setBranch(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
              >
                {BRANCHES.map((b) => (
                  <option key={b} value={b}>
                    {b}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">Issue Date *</label>
              <input
                type="date"
                required
                value={issueDate}
                onChange={(e) => setIssueDate(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">CoS Expiry Date *</label>
              <input
                type="date"
                required
                value={expiryDate}
                onChange={(e) => setExpiryDate(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
          </div>
          {/* Dynamic Admin-Configured CoS Fees & Payment Section */}
          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-semibold text-[#1a365d]">
                <CreditCard className="h-4 w-4 text-[#d4af37]" />
                Applicable CoS Fees &amp; Payment Options
              </div>
              <span className="text-sm font-bold text-[#1a365d] tabular-nums">
                Total Payable: {formatCurrencyGbp(dynamicFeeResult.totalPayableGbp)}
              </span>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">
                  Sponsorship Duration (Years)
                </label>
                <select
                  value={durationYears}
                  onChange={(e) => setDurationYears(Number(e.target.value))}
                  className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs"
                >
                  {[1, 2, 3, 4, 5].map((y) => (
                    <option key={y} value={y}>
                      {y} {y === 1 ? "Year" : "Years"}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">
                  Payment Status
                </label>
                <select
                  value={paymentStatus}
                  onChange={(e) => setPaymentStatus(e.target.value as CosPaymentStatus)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold"
                >
                  <option value="Pending">Pending (Awaiting Payment / Verification)</option>
                  {permissions.canVerifyCosPayments && (
                    <>
                      <option value="Paid">Paid (Requires Verified Confirmation)</option>
                      <option value="Failed">Failed</option>
                      <option value="Refunded">Refunded</option>
                    </>
                  )}
                </select>
              </div>
            </div>

            {optionalFeeItems.length > 0 && (
              <div className="flex flex-wrap gap-3 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs">
                <span className="font-semibold text-slate-600">Optional Fee Items:</span>
                {optionalFeeItems.map((fee) => (
                  <label key={fee.id} className="inline-flex cursor-pointer items-center gap-1.5 text-slate-700">
                    <input
                      type="checkbox"
                      checked={selectedFeeIds.includes(fee.id)}
                      onChange={() =>
                        setSelectedFeeIds((prev) =>
                          prev.includes(fee.id)
                            ? prev.filter((x) => x !== fee.id)
                            : [...prev, fee.id]
                        )
                      }
                      className="h-3.5 w-3.5 rounded border-slate-300 text-[#1a365d]"
                    />
                    <span>
                      {fee.name} ({formatCurrencyGbp(fee.amountGbp)}
                      {fee.perYear ? "/yr" : ""})
                    </span>
                  </label>
                ))}
              </div>
            )}

            {/* Dynamic Line Item Breakdown */}
            <div className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-[11px] space-y-1 tabular-nums">
              {dynamicFeeResult.lineItems.map((li) => (
                <div key={li.feeId} className="flex items-center justify-between text-slate-700">
                  <span>
                    {li.name}
                    {li.perYear ? ` (${li.quantity} yr × ${formatCurrencyGbp(li.unitAmountGbp)})` : ""}
                  </span>
                  <strong className="text-slate-900">{formatCurrencyGbp(li.totalGbp)}</strong>
                </div>
              ))}
            </div>

            {/* Payment Method & Instructions */}
            <div className="grid grid-cols-1 gap-3 border-t border-slate-200 pt-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">
                  Payment Method
                </label>
                <select
                  value={paymentMethodId}
                  onChange={(e) => {
                    const nextId = e.target.value;
                    setPaymentMethodId(nextId);
                    const nextM = activePaymentMethods.find((m) => m.id === nextId);
                    if (nextM && (!paymentReference || /^(BACS|CARD|ACCT|PAY)-/.test(paymentReference))) {
                      setPaymentReference(
                        generateCosPaymentReference(cosNumber, undefined, nextM.referencePrefix)
                      );
                    }
                  }}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
                >
                  {activePaymentMethods.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name} ({m.methodType})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">
                  Payment Reference
                </label>
                <div className="flex gap-1.5">
                  <input
                    value={paymentReference}
                    onChange={(e) => setPaymentReference(e.target.value)}
                    placeholder="PAY-..."
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-xs uppercase"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      setPaymentReference(
                        generateCosPaymentReference(
                          cosNumber,
                          undefined,
                          selectedMethod?.referencePrefix || "PAY"
                        )
                      )
                    }
                    title="Generate Reference"
                    className="inline-flex shrink-0 items-center rounded-lg border border-slate-300 bg-white px-2.5 text-slate-600 hover:bg-slate-100"
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            </div>

            {selectedMethod && (
              <div className="rounded-lg border border-[#1a365d]/15 bg-white p-2.5 text-[11px] text-slate-600 space-y-1">
                <div className="flex items-center justify-between font-semibold text-[#1a365d]">
                  <span className="inline-flex items-center gap-1">
                    <Info className="h-3 w-3 text-[#d4af37]" />
                    {selectedMethod.name} Instructions
                  </span>
                  <span className="text-[10px] text-slate-500">
                    {selectedMethod.requiresProof ? "Proof Required" : "Proof Optional"}
                  </span>
                </div>
                {selectedMethod.instructions && <p>{selectedMethod.instructions}</p>}
                {selectedMethod.accountDetails && (
                  <p className="font-mono text-[10px] text-slate-800">{selectedMethod.accountDetails}</p>
                )}
              </div>
            )}

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <input
                value={payerName}
                onChange={(e) => setPayerName(e.target.value)}
                placeholder="Payer / authorising contact name"
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
              />
              {selectedMethod?.methodType === "Card Payment" ? (
                <input
                  value={cardLast4}
                  maxLength={4}
                  inputMode="numeric"
                  onChange={(e) => setCardLast4(sanitizeCardLast4(e.target.value))}
                  placeholder="Card Last 4 (Optional)"
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-xs tabular-nums"
                />
              ) : (
                <input
                  value={paymentNotes}
                  onChange={(e) => setPaymentNotes(e.target.value)}
                  placeholder="Payment / remittance note (optional)"
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
                />
              )}
            </div>

            {/* Proof Upload / Receipt Link */}
            <div className="rounded-lg border border-dashed border-slate-300 bg-white p-2.5 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="font-medium text-slate-700">
                  Attach Proof of Payment / Receipt (Optional)
                </span>
                <input
                  ref={proofInputRef}
                  type="file"
                  accept=".pdf,.jpg,.jpeg,.png,.webp,.doc,.docx"
                  onChange={handleModalProofUpload}
                  className="hidden"
                />
                <button
                  type="button"
                  disabled={uploadingProof}
                  onClick={() => proofInputRef.current?.click()}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-slate-50 px-2.5 py-1 text-[11px] font-semibold text-[#1a365d] hover:bg-slate-100"
                >
                  <Upload className="h-3 w-3 text-[#d4af37]" />
                  {uploadingProof ? "Uploading..." : "Upload Receipt"}
                </button>
              </div>
              <input
                type="url"
                value={proofUrl}
                onChange={(e) => setProofUrl(e.target.value)}
                placeholder="Or paste verified receipt URL (https://...)"
                className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
              />
              {proofUrl.trim() && (
                <div className="flex items-center justify-between text-[11px] text-emerald-800">
                  <span className="inline-flex items-center gap-1 truncate">
                    <FileCheck2 className="h-3.5 w-3.5 text-emerald-600" />
                    {proofFileName || "Proof attached"}
                  </span>
                  <a
                    href={proofUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-0.5 font-semibold text-[#1a365d] hover:underline"
                  >
                    View <ExternalLink className="h-3 w-3" />
                  </a>
                </div>
              )}
            </div>

            {permissions.canVerifyCosPayments && paymentStatus === "Paid" && (
              <label className="flex cursor-pointer items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-medium text-emerald-900">
                <input
                  type="checkbox"
                  checked={verificationConfirmed}
                  onChange={(e) => setVerificationConfirmed(e.target.checked)}
                  className="h-4 w-4 rounded border-emerald-400 text-emerald-700"
                />
                <span>
                  I confirm that payment confirmation / proof has been verified before marking Paid.
                </span>
              </label>
            )}

            {permissions.canVerifyCosPayments && paymentStatus === "Failed" && (
              <input
                value={rejectionReason}
                onChange={(e) => setRejectionReason(e.target.value)}
                placeholder="Rejection / failure reason (min 3 characters) *"
                className="w-full rounded-lg border border-rose-300 bg-white px-3 py-2 text-xs"
              />
            )}
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">Notes</label>
            <textarea
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div className="flex justify-end gap-2 border-t border-slate-200 pt-4">
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="rounded-xl border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving || uploadingProof}
              className="rounded-xl bg-[#1a365d] px-5 py-2 text-xs font-semibold text-white hover:bg-[#13294b]"
            >
              {saving
                ? "Saving..."
                : editingCos
                  ? "Save CoS"
                  : paymentStatus === "Paid"
                    ? `Verify & Issue CoS (${formatCurrencyGbp(dynamicFeeResult.totalPayableGbp)})`
                    : "Create CoS"}
            </button>
          </div>
        </form>
      </Modal>

      {/* CoS Details Modal */}
      <Modal
        open={Boolean(viewCos)}
        onClose={() => setViewCos(null)}
        size="lg"
        title={viewCos ? `CoS Details · ${viewCos.cosNumber}` : "CoS Details"}
        subtitle={viewCos ? `${viewCos.cosType} Certificate of Sponsorship` : ""}
      >
        {viewCos && (() => {
          const pay = resolveCosPayment(viewCos, normalizedPaymentConfig);
          return (
            <div className="space-y-4 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 p-3.5">
                <div className="flex flex-wrap items-center gap-2">
                  <StatusBadge label={viewCos.status} />
                  <StatusBadge
                    label={viewCos.cosType}
                    tone={viewCos.cosType === "Defined" ? "navy" : "gold"}
                    dot={false}
                  />
                  <StatusBadge
                    label={`Payment: ${pay.paymentStatus}`}
                    tone={
                      pay.paymentStatus === "Paid"
                        ? "emerald"
                        : pay.paymentStatus === "Pending"
                          ? "amber"
                          : "slate"
                    }
                    dot={false}
                  />
                </div>
                <span className="font-semibold text-[#1a365d] tabular-nums">
                  Fee Total: {formatCurrencyGbp(pay.totalAmountGbp)}
                </span>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="rounded-xl border border-slate-200 p-3 space-y-1.5">
                  <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                    Assignment &amp; Employment
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-slate-500">Assigned Worker</span>
                    {viewCos.workerId ? (
                      <Link
                        href={`/workers?focus=${viewCos.workerId}`}
                        onClick={() => setViewCos(null)}
                        className="font-semibold text-[#1a365d] hover:underline"
                      >
                        {viewCos.workerName || "View Worker"}
                      </Link>
                    ) : (
                      <span className="font-medium text-slate-600">Unassigned</span>
                    )}
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-slate-500">Job Title</span>
                    <span className="font-semibold text-slate-800">{viewCos.jobTitle}</span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-slate-500">SOC Code</span>
                    <span className="font-mono font-semibold text-slate-800">{viewCos.socCode}</span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-slate-500">Salary</span>
                    <span className="font-semibold text-slate-800 tabular-nums">
                      {formatCurrencyGbp(viewCos.salaryGbp)}/yr
                    </span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-slate-500">Branch</span>
                    <span className="font-medium text-slate-800">{viewCos.branch}</span>
                  </div>
                </div>

                <div className="rounded-xl border border-slate-200 p-3 space-y-1.5">
                  <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                    Dates &amp; Manual Fee Ledger
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-slate-500">Issue Date</span>
                    <span className="font-medium text-slate-800">{formatDate(viewCos.issueDate)}</span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-slate-500">CoS Expiry Date</span>
                    <span className="font-semibold text-slate-900">{formatDate(viewCos.expiryDate)}</span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-slate-500">Work Dates</span>
                    <span className="font-medium text-slate-800">
                      {viewCos.workStartDate ? formatDate(viewCos.workStartDate) : "—"} to{" "}
                      {viewCos.workEndDate ? formatDate(viewCos.workEndDate) : "—"}
                    </span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-slate-500">Payment Method</span>
                    <span className="font-medium text-slate-800">{pay.paymentMethod || "Pending"}</span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-slate-500">Payment Reference</span>
                    <span className="font-mono font-semibold text-[#1a365d]">
                      {pay.paymentReference || "—"}
                    </span>
                  </div>
                    <div className="flex justify-between gap-2">
                      <span className="text-slate-500">Outstanding Balance</span>
                      <span
                        className={`font-semibold tabular-nums ${
                          pay.outstandingBalanceGbp > 0
                            ? "text-amber-700"
                            : "text-emerald-700"
                        }`}
                      >
                        {formatCurrencyGbp(pay.outstandingBalanceGbp)}
                      </span>
                    </div>
                    <div className="flex justify-between gap-2">
                      <span className="text-slate-500">Proof Verification</span>
                      <StatusBadge
                        label={pay.proofStatus}
                        dot={false}
                        className="px-2 py-0 text-[10px]"
                      />
                    </div>
                    {pay.rejectionReason && (
                      <div className="rounded-lg bg-rose-50 px-2.5 py-1.5 text-[11px] text-rose-800">
                        Rejection Reason: {pay.rejectionReason}
                      </div>
                    )}
                    {viewCos.paidAt && (
                      <div className="flex justify-between gap-2">
                        <span className="text-slate-500">Recorded On</span>
                        <span className="text-slate-700">{formatDateTime(viewCos.paidAt)}</span>
                      </div>
                    )}
                </div>
              </div>

              {viewCos.notes && (
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                  <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                    Compliance Notes
                  </div>
                  <p className="mt-1 text-slate-700 whitespace-pre-wrap">{viewCos.notes}</p>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 pt-3">
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      const target = viewCos;
                      setViewCos(null);
                      setPaymentTarget(target);
                    }}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-800"
                  >
                    <Receipt className="h-3.5 w-3.5" />
                    {pay.paymentStatus === "Paid"
                      ? "View Fee Receipt"
                      : "Manage Payment & Proof"}
                  </button>
                  {permissions.canManageCos && (
                    <button
                      type="button"
                      onClick={() => {
                        const target = viewCos;
                        setViewCos(null);
                        openEditModal(target);
                      }}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-[#1a365d] hover:bg-slate-50"
                    >
                      <Edit3 className="h-3.5 w-3.5" />
                      Edit CoS
                    </button>
                  )}
                  {permissions.canManageUsers && (
                    <button
                      type="button"
                      onClick={() => {
                        const target = viewCos;
                        setViewCos(null);
                        setDeleteTarget(target);
                      }}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2 text-xs font-semibold text-rose-700 hover:bg-rose-100"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      Delete
                    </button>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => setViewCos(null)}
                  className="rounded-xl border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Close
                </button>
              </div>
            </div>
          );
        })()}
      </Modal>

      <CosPaymentModal
        open={Boolean(paymentTarget)}
        cos={paymentTarget}
        onClose={() => setPaymentTarget(null)}
        onSuccess={(msg) => pushToast("success", msg)}
      />

      {/* Quota Config Modal */}
      <Modal
        open={quotaModalOpen}
        onClose={() => setQuotaModalOpen(false)}
        size="md"
        title="Configure Annual CoS Quotas"
        subtitle="Update annual UKVI Defined & Undefined sponsorship caps"
      >
        <form onSubmit={handleSaveQuota} className="space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">Defined CoS Cap</label>
              <input
                type="number"
                min={0}
                required
                value={definedTotal}
                onChange={(e) => setDefinedTotal(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">Undefined CoS Cap</label>
              <input
                type="number"
                min={0}
                required
                value={undefinedTotal}
                onChange={(e) => setUndefinedTotal(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">Allocation Year</label>
              <input
                required
                value={allocationYear}
                onChange={(e) => setAllocationYear(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">Sponsor Licence Expiry</label>
              <input
                type="date"
                required
                value={licenceExpiryDate}
                onChange={(e) => setLicenceExpiryDate(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setQuotaModalOpen(false)}
              className="rounded-xl border border-slate-300 px-4 py-2 text-xs font-semibold"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="rounded-xl bg-[#1a365d] px-4 py-2 text-xs font-semibold text-white"
            >
              Save Quota Settings
            </button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={confirmDelete}
        busy={deleting}
        title={`Delete CoS · ${deleteTarget?.cosNumber || ""}`}
        description={`Deleting CoS ${deleteTarget?.cosNumber || ""} will remove this Certificate of Sponsorship and unlink it from any associated worker.`}
        confirmLabel="Delete CoS"
      />

      <ToastStack
        toasts={toasts}
        onDismiss={(id) => setToasts((p) => p.filter((t) => t.id !== id))}
      />
    </div>
  );
}
