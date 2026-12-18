"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  CheckCircle2,
  ClipboardCheck,
  Columns3,
  CreditCard,
  Edit3,
  FileCheck2,
  Filter,
  Mail,
  Plus,
  Receipt,
  RotateCcw,
  Table2,
  Trash2,
  XCircle,
} from "lucide-react";
import { useAuth } from "@/context/AuthContext";
import { useData } from "@/context/DataContext";
import { CosPaymentModal } from "@/components/cos/CosPaymentModal";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { DeletedArchiveModal } from "@/components/ui/DeletedArchiveModal";
import { Modal } from "@/components/ui/Modal";
import { StatusBadge } from "@/components/ui/Badge";
import { Pagination } from "@/components/ui/Pagination";
import { SortHeader } from "@/components/ui/SortHeader";
import { ToastStack, type ToastAction, type ToastMessage } from "@/components/ui/Toast";
import { APPLICATION_STAGES, VISA_TYPES } from "@/lib/constants";
import {
  calculateDynamicCosFees,
  formatPaymentStatusLabel,
  normalizeCosPaymentConfig,
  resolveCosPayment,
} from "@/lib/cos-payment";
import { applicationSchema } from "@/lib/schemas";
import {
  createApplication,
  deleteApplication,
  permanentlyDeleteRecord,
  restoreApplication,
  saveAlertLog,
  updateApplication,
} from "@/lib/firebase/firestore-service";
import {
  formatCurrencyGbp,
  formatDate,
  formatDateTime,
  getFriendlyErrorMessage,
} from "@/lib/utils";
import type {
  ApplicationChecklist,
  ApplicationPriority,
  ApplicationRecord,
  ApplicationStage,
  CosAllocation,
  VisaType,
} from "@/types";

const DEFAULT_CHECKLIST: ApplicationChecklist = {
  passportVerified: false,
  cosAssigned: false,
  contractSigned: false,
  englishMet: false,
  salaryCompliant: false,
  maintenanceMet: false,
};

export function ApplicationsView() {
  const { actor, permissions, permissionError, getIdToken } = useAuth();
  const {
    applications,
    archivedApplications,
    workers,
    cosAllocations,
    cosPaymentConfig,
    integrationSettings,
    orgSettings,
    syncing,
    syncError,
    globalSearch,
  } = useData();

  const normalizedPaymentConfig = useMemo(
    () => normalizeCosPaymentConfig(cosPaymentConfig),
    [cosPaymentConfig]
  );

  const [localSearch, setLocalSearch] = useState("");
  const [stageFilter, setStageFilter] = useState("All");
  const [priorityFilter, setPriorityFilter] = useState("All");
  const [routeFilter, setRouteFilter] = useState("All");
  const [sortField, setSortField] = useState("targetDate");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("asc");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  const [viewMode, setViewMode] = useState<"table" | "board">("table");
  const [createOpen, setCreateOpen] = useState(false);
  const [editingApp, setEditingApp] = useState<ApplicationRecord | null>(null);
  const [reviewApp, setReviewApp] = useState<ApplicationRecord | null>(null);
  const [paymentCosTarget, setPaymentCosTarget] = useState<CosAllocation | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<ApplicationRecord | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [archiveOpen, setArchiveOpen] = useState(false);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  // Create form state
  const [refNum, setRefNum] = useState("");
  const [workerId, setWorkerId] = useState("");
  const [visaRoute, setVisaRoute] = useState<VisaType>("Global Business Mobility");
  const [appType, setAppType] =
    useState<ApplicationRecord["applicationType"]>("Visa Extension");
  const [cosNumber, setCosNumber] = useState("");
  const [priority, setPriority] = useState<ApplicationPriority>("Standard");
  const [targetDate, setTargetDate] = useState("");
  const [assignedOfficer, setAssignedOfficer] = useState("");
  const [reviewNotes, setReviewNotes] = useState("");
  const [formErr, setFormErr] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  // Review workflow state
  const [checklist, setChecklist] = useState<ApplicationChecklist>(DEFAULT_CHECKLIST);
  const [decisionNote, setDecisionNote] = useState("");
  const [newVisaExpiry, setNewVisaExpiry] = useState("");
  const [notifyWorker, setNotifyWorker] = useState(true);
  const [transitioning, setTransitioning] = useState(false);

  const pushToast = (type: "success" | "error", text: string, action?: ToastAction) => {
    const id = Date.now() + Math.random();
    setToasts((p) => [...p, { id, type, text, action }]);
    setTimeout(
      () => setToasts((p) => p.filter((t) => t.id !== id)),
      action ? 9000 : 4500
    );
  };

  const openCreateModal = (preselectedWorkerId = "") => {
    setEditingApp(null);
    setFormErr(null);
    setRefNum(`APP-SP-${new Date().getFullYear()}-${Math.floor(100 + Math.random() * 899)}`);
    const targetWorker =
      workers.find((w) => w.id === preselectedWorkerId) || workers[0];
    setWorkerId(targetWorker?.id || "");
    const route = targetWorker?.visaType;
    setVisaRoute(
      !route || route === ("Skilled Worker" as unknown)
        ? "Global Business Mobility"
        : route
    );
    setCosNumber(targetWorker?.cosNumber || "");
    setAppType("Visa Extension");
    setPriority("Standard");
    setTargetDate(new Date(Date.now() + 21 * 86400000).toISOString().slice(0, 10));
    setAssignedOfficer(actor?.name || "Compliance Officer");
    setReviewNotes("");
    setCreateOpen(true);
  };

  const openEditModal = (app: ApplicationRecord) => {
    setEditingApp(app);
    setFormErr(null);
    setRefNum(app.referenceNumber);
    setWorkerId(app.workerId);
    setVisaRoute(app.visaRoute);
    setAppType(app.applicationType);
    setCosNumber(app.cosNumber || "");
    setPriority(app.priority);
    setTargetDate(app.targetDate || "");
    setAssignedOfficer(app.assignedOfficer || "");
    setReviewNotes(app.reviewNotes || "");
    setCreateOpen(true);
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormErr(null);
    if (!actor) {
      setFormErr(
        permissionError || syncError || "Account sync is required before saving applications."
      );
      return;
    }
    if (!permissions.canCreateApplications) return;
    const worker = workers.find((w) => w.id === workerId);
    if (!worker) {
      setFormErr("Please select a worker.");
      return;
    }

    const parsed = applicationSchema.safeParse({
      referenceNumber: refNum,
      workerId: worker.id,
      workerName: worker.fullName,
      workerEmail: worker.email,
      visaRoute,
      applicationType: appType,
      cosNumber,
      priority,
      status: editingApp ? editingApp.status : "Draft",
      targetDate,
      submittedDate: editingApp?.submittedDate || "",
      decisionDate: editingApp?.decisionDate || "",
      assignedOfficer,
      reviewNotes,
    });

    if (!parsed.success) {
      setFormErr(parsed.error.issues[0]?.message || "Check required fields.");
      return;
    }

    setSaving(true);
    try {
      if (editingApp) {
        await updateApplication(
          editingApp.id,
          {
            referenceNumber: parsed.data.referenceNumber,
            workerId: parsed.data.workerId,
            workerName: parsed.data.workerName,
            workerEmail: parsed.data.workerEmail,
            visaRoute: parsed.data.visaRoute,
            applicationType: parsed.data.applicationType,
            cosNumber: parsed.data.cosNumber,
            priority: parsed.data.priority,
            targetDate: parsed.data.targetDate,
            assignedOfficer: parsed.data.assignedOfficer,
            reviewNotes: parsed.data.reviewNotes,
          },
          actor,
          "UPDATE",
          `Updated application details for ${parsed.data.referenceNumber}`
        );
        pushToast("success", `Updated application ${parsed.data.referenceNumber}.`);
      } else {
        await createApplication(
          {
            ...parsed.data,
            checklist: {
              ...DEFAULT_CHECKLIST,
              cosAssigned: Boolean(parsed.data.cosNumber),
            },
            stageHistory: [
              {
                stage: "Draft",
                actorName: actor.name,
                actorRole: actor.role,
                note: reviewNotes || "Application drafted",
                timestamp: new Date().toISOString(),
              },
            ],
          },
          actor
        );
        pushToast("success", `Created application ${parsed.data.referenceNumber}.`);
      }
      setCreateOpen(false);
    } catch (err) {
      setFormErr(
        getFriendlyErrorMessage(
          err,
          editingApp ? "Failed to update application." : "Failed to create application."
        )
      );
    } finally {
      setSaving(false);
    }
  };

  const openReview = (app: ApplicationRecord) => {
    setReviewApp(app);
    setChecklist(app.checklist || DEFAULT_CHECKLIST);
    setDecisionNote(app.reviewNotes || "");
    setNewVisaExpiry("");
    setNotifyWorker(true);
  };

  const handleTransition = async (nextStage: ApplicationStage) => {
    if (!actor) {
      pushToast(
        "error",
        permissionError || syncError || "Account sync is required before updating stages."
      );
      return;
    }
    if (!reviewApp) return;

    if (
      (nextStage === "Approved" || nextStage === "Rejected") &&
      !permissions.canApproveApplications
    ) {
      pushToast("error", "Only Managers or Admins can Approve or Reject applications.");
      return;
    }

    setTransitioning(true);
    try {
      const nowIso = new Date().toISOString();
      const todayIso = nowIso.slice(0, 10);
      const history = [
        ...(reviewApp.stageHistory || []),
        {
          stage: nextStage,
          actorName: actor.name,
          actorRole: actor.role,
          note: decisionNote || `Moved to ${nextStage}`,
          timestamp: nowIso,
        },
      ];

      const auditAction =
        nextStage === "Approved"
          ? "APPROVE"
          : nextStage === "Rejected"
            ? "REJECT"
            : "UPDATE";

      await updateApplication(
        reviewApp.id,
        {
          referenceNumber: reviewApp.referenceNumber,
          workerName: reviewApp.workerName,
          status: nextStage,
          checklist,
          reviewNotes: decisionNote,
          stageHistory: history,
          submittedDate:
            nextStage === "Submitted to UKVI"
              ? reviewApp.submittedDate || todayIso
              : reviewApp.submittedDate,
          decisionDate:
            nextStage === "Approved" || nextStage === "Rejected"
              ? todayIso
              : reviewApp.decisionDate,
        },
        actor,
        auditAction,
        `Application ${reviewApp.referenceNumber} transitioned to ${nextStage}`,
        nextStage === "Approved" && newVisaExpiry
          ? { newVisaExpiry }
          : undefined
      );

      // Optional email notification on stage update
      if (notifyWorker && reviewApp.workerEmail && permissions.canDispatchAlerts) {
        const token = await getIdToken();
        const subject = `[UK Visas & Immigration Update] Application ${reviewApp.referenceNumber} is now ${nextStage}`;
        const msg = `Your ${reviewApp.applicationType} (${reviewApp.visaRoute}) application ${reviewApp.referenceNumber} has moved to status: ${nextStage}.\n\nOfficer Note: ${decisionNote || "Reviewed by Compliance Team."}`;
        const res = await fetch("/api/brevo/send", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            toEmail: reviewApp.workerEmail,
            toName: reviewApp.workerName,
            ccEmail: integrationSettings.brevoComplianceCcEmail || orgSettings.contactEmail,
            subject,
            message: msg,
            senderName: integrationSettings.brevoSenderName,
            senderEmail: integrationSettings.brevoSenderEmail,
            tags: ["sponsorpro", "application-status"],
          }),
        });
        const emailJson = await res.json().catch(() => ({}));
        await saveAlertLog({
          workerId: reviewApp.workerId,
          workerName: reviewApp.workerName,
          recipientEmail: reviewApp.workerEmail,
          ccEmail: integrationSettings.brevoComplianceCcEmail || "",
          threshold: "application",
          daysRemaining: null,
          subject,
          messagePreview: msg,
          channel: "Email",
          status: res.ok && emailJson.ok ? "Sent" : "Failed",
          messageId: emailJson.messageId || "",
          errorMessage: emailJson.error || "",
          sentBy: actor.uid,
          sentByName: actor.name,
          read: false,
        });
      }

      pushToast("success", `${reviewApp.referenceNumber} updated to ${nextStage}.`);
      setReviewApp(null);
    } catch (err) {
      pushToast(
        "error",
        getFriendlyErrorMessage(err, "Failed to update application stage.")
      );
    } finally {
      setTransitioning(false);
    }
  };

  const handleSaveChecklistOnly = async () => {
    if (!actor) {
      pushToast(
        "error",
        permissionError || syncError || "Account sync is required before saving checklists."
      );
      return;
    }
    if (!reviewApp) return;
    setTransitioning(true);
    try {
      await updateApplication(
        reviewApp.id,
        {
          referenceNumber: reviewApp.referenceNumber,
          workerName: reviewApp.workerName,
          checklist,
          reviewNotes: decisionNote,
        },
        actor,
        "UPDATE",
        `Updated verification checklist for ${reviewApp.referenceNumber}`
      );
      pushToast("success", "Checklist & review notes saved.");
      setReviewApp(null);
    } catch (err) {
      pushToast("error", getFriendlyErrorMessage(err, "Failed to save checklist."));
    } finally {
      setTransitioning(false);
    }
  };

  const handleQuickStageChange = async (
    app: ApplicationRecord,
    nextStage: ApplicationStage
  ) => {
    if (nextStage === app.status) return;
    if (!actor) {
      pushToast(
        "error",
        permissionError || syncError || "Account sync is required before updating stages."
      );
      return;
    }
    if (
      (nextStage === "Approved" || nextStage === "Rejected") &&
      !permissions.canApproveApplications
    ) {
      pushToast("error", "Only Managers or Admins can Approve or Reject applications.");
      return;
    }
    if (!permissions.canApproveApplications && ["Approved", "Rejected"].includes(app.status)) {
      pushToast("error", "Completed applications can only be modified by a Manager or Admin.");
      return;
    }

    try {
      const nowIso = new Date().toISOString();
      const todayIso = nowIso.slice(0, 10);
      const history = [
        ...(app.stageHistory || []),
        {
          stage: nextStage,
          actorName: actor.name,
          actorRole: actor.role,
          note: `Stage updated to ${nextStage}`,
          timestamp: nowIso,
        },
      ];
      const auditAction =
        nextStage === "Approved"
          ? "APPROVE"
          : nextStage === "Rejected"
            ? "REJECT"
            : "UPDATE";

      await updateApplication(
        app.id,
        {
          referenceNumber: app.referenceNumber,
          workerName: app.workerName,
          status: nextStage,
          stageHistory: history,
          submittedDate:
            nextStage === "Submitted to UKVI"
              ? app.submittedDate || todayIso
              : app.submittedDate,
          decisionDate:
            nextStage === "Approved" || nextStage === "Rejected"
              ? todayIso
              : app.decisionDate,
        },
        actor,
        auditAction,
        `Application ${app.referenceNumber} transitioned to ${nextStage}`
      );
      pushToast("success", `${app.referenceNumber} updated to ${nextStage}.`);
    } catch (err) {
      pushToast(
        "error",
        getFriendlyErrorMessage(err, "Failed to update application stage.")
      );
    }
  };

  const confirmDelete = async () => {
    if (!actor) {
      pushToast(
        "error",
        permissionError || syncError || "Account sync is required before deleting applications."
      );
      return;
    }
    if (!permissions.canDeleteWorkers || !deleteTarget) return;
    const target = deleteTarget;
    setDeleting(true);
    try {
      await deleteApplication(target.id, target.referenceNumber, actor);
      setDeleteTarget(null);
      pushToast("success", `Moved ${target.referenceNumber} to Recently Deleted.`, {
        label: "Undo",
        onClick: async () => {
          try {
            await restoreApplication(target.id, actor);
            pushToast("success", `Restored application ${target.referenceNumber}.`);
          } catch (err) {
            pushToast("error", getFriendlyErrorMessage(err, "Unable to restore application."));
          }
        },
      });
    } catch (err) {
      pushToast("error", getFriendlyErrorMessage(err, "Delete failed."));
    } finally {
      setDeleting(false);
    }
  };

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get("action") === "new" && permissions.canCreateApplications) {
      openCreateModal(params.get("workerId") || "");
    }
  }, [permissions.canCreateApplications, workers.length]);

  const hasActiveFilters =
    Boolean(localSearch) ||
    stageFilter !== "All" ||
    priorityFilter !== "All" ||
    routeFilter !== "All";

  const resetFilters = () => {
    setLocalSearch("");
    setStageFilter("All");
    setPriorityFilter("All");
    setRouteFilter("All");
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
    return applications
      .filter((a) => {
        if (q) {
          const hay = [
            a.referenceNumber,
            a.workerName,
            a.cosNumber,
            a.assignedOfficer,
            a.visaRoute,
          ]
            .join(" ")
            .toLowerCase();
          if (!hay.includes(q)) return false;
        }
        if (stageFilter !== "All" && a.status !== stageFilter) return false;
        if (priorityFilter !== "All" && a.priority !== priorityFilter) return false;
        if (routeFilter !== "All" && a.visaRoute !== routeFilter) return false;
        return true;
      })
      .sort((a, b) => {
        const dir = sortDir === "asc" ? 1 : -1;
        switch (sortField) {
          case "referenceNumber":
            return a.referenceNumber.localeCompare(b.referenceNumber) * dir;
          case "workerName":
            return a.workerName.localeCompare(b.workerName) * dir;
          case "status":
            return a.status.localeCompare(b.status) * dir;
          case "targetDate":
          default:
            return (a.targetDate || "").localeCompare(b.targetDate || "") * dir;
        }
      });
  }, [
    applications,
    localSearch,
    globalSearch,
    stageFilter,
    priorityFilter,
    routeFilter,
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
            Applications &amp; Approval Workflows
          </h1>
          <p className="mt-1 text-xs text-slate-500 sm:text-sm">
            Track visa applications from Draft and Document Verification through Manager
            Approval and UKVI submission.
          </p>
        </div>
        <div className="grid w-full grid-cols-1 gap-2.5 sm:flex sm:w-auto sm:flex-wrap sm:items-center sm:gap-2.5 shrink-0">
          {permissions.canDeleteWorkers && (
            <button
              type="button"
              onClick={() => setArchiveOpen(true)}
              className="inline-flex h-10 items-center justify-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 whitespace-nowrap"
            >
              <RotateCcw className="h-3.5 w-3.5 shrink-0 text-[#1a365d]" />
              <span>Recently Deleted</span>
              {archivedApplications.length > 0 && (
                <span className="rounded-full bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-900 tabular-nums">
                  {archivedApplications.length}
                </span>
              )}
            </button>
          )}
          <div className="grid h-10 grid-cols-2 rounded-xl border border-slate-200 bg-slate-100 p-1 text-xs font-semibold sm:inline-flex">
            <button
              type="button"
              onClick={() => setViewMode("table")}
              className={`inline-flex items-center justify-center gap-1.5 rounded-lg px-3 transition whitespace-nowrap ${
                viewMode === "table"
                  ? "bg-white text-[#1a365d] shadow-xs"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              <Table2 className="h-3.5 w-3.5 shrink-0" />
              Table
            </button>
            <button
              type="button"
              onClick={() => setViewMode("board")}
              className={`inline-flex items-center justify-center gap-1.5 rounded-lg px-3 transition whitespace-nowrap ${
                viewMode === "board"
                  ? "bg-white text-[#1a365d] shadow-xs"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              <Columns3 className="h-3.5 w-3.5 shrink-0" />
              Pipeline
            </button>
          </div>
          {permissions.canCreateApplications && (
            <button
              type="button"
              onClick={() => openCreateModal()}
              className="inline-flex h-10 items-center justify-center gap-2 rounded-xl bg-[#1a365d] px-4 text-xs font-semibold text-white shadow-xs transition hover:bg-[#13294b] whitespace-nowrap"
            >
              <Plus className="h-4 w-4 shrink-0 text-[#d4af37]" />
              New Application
            </button>
          )}
        </div>
      </div>

      {/* Stage Summary Strip */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        {[
          { label: "All Cases", count: applications.length, tone: "border-slate-200 bg-white text-slate-900" },
          { label: "Document Review", count: applications.filter((a) => a.status === "Document Review").length, tone: "border-amber-200 bg-amber-50 text-amber-900" },
          { label: "Submitted to UKVI", count: applications.filter((a) => a.status === "Submitted to UKVI").length, tone: "border-sky-200 bg-sky-50 text-sky-900" },
          { label: "Approved", count: applications.filter((a) => a.status === "Approved").length, tone: "border-emerald-200 bg-emerald-50 text-emerald-900" },
          { label: "Priority / Urgent", count: applications.filter((a) => a.priority !== "Standard" && a.status !== "Approved").length, tone: "border-rose-200 bg-rose-50 text-rose-900" },
        ].map((card) => (
          <div key={card.label} className={`rounded-2xl border p-3.5 shadow-xs ${card.tone}`}>
            <div className="text-[11px] font-medium opacity-80">{card.label}</div>
            <div className="mt-1 text-2xl font-bold tabular-nums">{card.count}</div>
          </div>
        ))}
      </div>

      {/* Filters */}
      <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs font-semibold text-slate-700">
            <Filter className="h-3.5 w-3.5 text-[#1a365d]" />
            Filter Applications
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
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <input
            type="search"
            value={localSearch}
            onChange={(e) => {
              setLocalSearch(e.target.value);
              setPage(1);
            }}
            placeholder="Search Ref #, worker, CoS, officer..."
            className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs focus:border-[#1a365d] focus:bg-white focus:outline-none"
          />
          <select
            value={stageFilter}
            onChange={(e) => {
              setStageFilter(e.target.value);
              setPage(1);
            }}
            className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs"
          >
            <option value="All">All Workflow Stages</option>
            {APPLICATION_STAGES.map((st) => (
              <option key={st} value={st}>
                {st}
              </option>
            ))}
          </select>
          <select
            value={priorityFilter}
            onChange={(e) => {
              setPriorityFilter(e.target.value);
              setPage(1);
            }}
            className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs"
          >
            <option value="All">All Priorities</option>
            <option value="Standard">Standard</option>
            <option value="Priority">Priority</option>
            <option value="Super Priority">Super Priority</option>
          </select>
          <select
            value={routeFilter}
            onChange={(e) => {
              setRouteFilter(e.target.value);
              setPage(1);
            }}
            className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs"
          >
            <option value="All">All Visa Routes</option>
            {VISA_TYPES.map((vt) => (
              <option key={vt} value={vt}>
                {vt}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Pipeline Board View OR Table View */}
      {viewMode === "board" ? (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-5">
          {(
            [
              "Draft",
              "Document Review",
              "CoS Assigned",
              "Submitted to UKVI",
              "Approved",
            ] as ApplicationStage[]
          ).map((colStage) => {
            const items = filtered.filter((a) => a.status === colStage);
            return (
              <div
                key={colStage}
                className="flex flex-col rounded-2xl border border-slate-200 bg-white shadow-xs"
              >
                <div className="flex items-center justify-between border-b border-slate-200 bg-slate-50/80 px-4 py-3">
                  <span className="text-xs font-bold text-[#1a365d]">{colStage}</span>
                  <span className="rounded-full bg-white px-2 py-0.5 text-[11px] font-bold text-slate-700 border border-slate-200 tabular-nums">
                    {items.length}
                  </span>
                </div>
                <div className="flex-1 space-y-2.5 p-3">
                  {items.length === 0 ? (
                    <div className="rounded-xl border border-dashed border-slate-200 py-6 text-center text-[11px] text-slate-400">
                      No cases
                    </div>
                  ) : (
                    items.map((app) => {
                      const checks = Object.values(app.checklist || {}).filter(Boolean).length;
                      return (
                        <div
                          key={app.id}
                          onClick={() => openReview(app)}
                          className="cursor-pointer rounded-xl border border-slate-200 bg-white p-3 text-xs transition hover:border-[#1a365d]/40 hover:shadow-xs"
                        >
                          <div className="flex items-center justify-between gap-1">
                            <span className="font-mono font-bold text-[#1a365d]">
                              {app.referenceNumber}
                            </span>
                            <StatusBadge
                              label={app.priority}
                              dot={false}
                              className="px-1.5 py-0 text-[10px]"
                            />
                          </div>
                          <div className="mt-1.5 font-semibold text-slate-900">
                            {app.workerName}
                          </div>
                          <div className="mt-0.5 text-[11px] text-slate-500">
                            {app.applicationType}
                          </div>
                          <div className="mt-2 flex items-center justify-between border-t border-slate-100 pt-2 text-[10px] text-slate-500">
                            <span>Checklist {checks}/6</span>
                            <span className="tabular-nums">{formatDate(app.targetDate)}</span>
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              </div>
            );
          })}
        </div>
      ) : (
      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
        {syncing && applications.length === 0 ? (
          <div className="space-y-3 p-6">
            {[1, 2, 3, 4].map((i) => (
              <div key={i} className="h-12 animate-pulse rounded-xl bg-slate-100" />
            ))}
          </div>
        ) : paginated.length === 0 ? (
          <div className="p-12 text-center">
            <FileCheck2 className="mx-auto h-10 w-10 text-slate-300" />
            <p className="mt-2 text-sm font-semibold text-slate-800">
              No applications found
            </p>
          </div>
        ) : (
          <>
            <div className="hidden overflow-x-auto md:block">
              <table className="w-full border-collapse text-left text-xs">
                <thead className="border-b border-slate-200 bg-slate-50/90">
                  <tr>
                    <th className="px-4 py-3">
                      <SortHeader label="Reference" field="referenceNumber" sortField={sortField} sortDir={sortDir} onSort={handleSort} />
                    </th>
                    <th className="px-4 py-3">
                      <SortHeader label="Worker" field="workerName" sortField={sortField} sortDir={sortDir} onSort={handleSort} />
                    </th>
                    <th className="px-4 py-3 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                      Type &amp; Route
                    </th>
                    <th className="px-4 py-3 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                      Checklist
                    </th>
                    <th className="px-4 py-3">
                      <SortHeader label="Target Date" field="targetDate" sortField={sortField} sortDir={sortDir} onSort={handleSort} />
                    </th>
                    <th className="px-4 py-3">
                      <SortHeader label="Stage" field="status" sortField={sortField} sortDir={sortDir} onSort={handleSort} />
                    </th>
                    <th className="px-4 py-3 text-right text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                      Actions
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {paginated.map((app) => {
                    const checks = Object.values(app.checklist || {}).filter(Boolean).length;
                    return (
                      <tr key={app.id} className="hover:bg-slate-50/80">
                        <td className="px-4 py-3.5">
                          <div className="font-mono font-bold text-[#1a365d]">
                            {app.referenceNumber}
                          </div>
                          <StatusBadge
                            label={app.priority}
                            tone={
                              app.priority === "Super Priority"
                                ? "rose"
                                : app.priority === "Priority"
                                  ? "amber"
                                  : "slate"
                            }
                            dot={false}
                            className="mt-1 text-[10px]"
                          />
                        </td>
                        <td className="px-4 py-3.5">
                          <div className="font-semibold text-slate-900">
                            {app.workerName}
                          </div>
                          <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500">
                            <span>CoS: {app.cosNumber || "Pending"} · Officer: {app.assignedOfficer}</span>
                            {(() => {
                              const linkedCos = app.cosNumber
                                ? cosAllocations.find(
                                    (c) => c.cosNumber === app.cosNumber.trim().toUpperCase()
                                  )
                                : undefined;
                              if (!linkedCos) return null;
                              const pay = resolveCosPayment(linkedCos, normalizedPaymentConfig);
                              return (
                                <StatusBadge
                                  label={`Fee: ${formatPaymentStatusLabel(pay.paymentStatus)}`}
                                  dot={false}
                                  className="px-1.5 py-0 text-[10px]"
                                />
                              );
                            })()}
                          </div>
                        </td>
                        <td className="px-4 py-3.5">
                          <div className="font-medium text-slate-800">
                            {app.applicationType}
                          </div>
                          <div className="text-[11px] text-slate-500">{app.visaRoute}</div>
                        </td>
                        <td className="px-4 py-3.5">
                          <span className="inline-flex items-center gap-1 rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-700 tabular-nums">
                            {checks}/6 ready
                          </span>
                        </td>
                        <td className="px-4 py-3.5 tabular-nums text-slate-700">
                          {formatDate(app.targetDate)}
                        </td>
                        <td className="px-4 py-3.5">
                          {permissions.canCreateApplications &&
                          (permissions.canApproveApplications ||
                            !["Approved", "Rejected"].includes(app.status)) ? (
                            <select
                              aria-label={`Change stage for ${app.referenceNumber}`}
                              value={app.status}
                              onChange={(e) =>
                                void handleQuickStageChange(
                                  app,
                                  e.target.value as ApplicationStage
                                )
                              }
                              className="h-7 rounded-lg border border-slate-200 bg-white px-2 text-[11px] font-semibold text-[#1a365d] focus:border-[#1a365d] focus:outline-none"
                            >
                              {APPLICATION_STAGES.map((st) => (
                                <option
                                  key={st}
                                  value={st}
                                  disabled={
                                    (st === "Approved" || st === "Rejected") &&
                                    !permissions.canApproveApplications
                                  }
                                >
                                  {st}
                                </option>
                              ))}
                            </select>
                          ) : (
                            <StatusBadge label={app.status} />
                          )}
                        </td>
                        <td className="px-4 py-3.5 text-right">
                          <div className="flex justify-end gap-1">
                            <button
                              type="button"
                              onClick={() => openReview(app)}
                              className="inline-flex items-center gap-1 rounded-lg bg-[#1a365d] px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-[#13294b]"
                              aria-label={`Open workflow for ${app.referenceNumber}`}
                            >
                              <ClipboardCheck className="h-3.5 w-3.5 text-[#d4af37]" />
                              Workflow
                            </button>
                            {permissions.canCreateApplications &&
                              (permissions.canApproveApplications ||
                                !["Approved", "Rejected"].includes(app.status)) && (
                                <button
                                  type="button"
                                  onClick={() => openEditModal(app)}
                                  className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-[#1a365d]"
                                  title={`Edit ${app.referenceNumber}`}
                                  aria-label={`Edit ${app.referenceNumber}`}
                                >
                                  <Edit3 className="h-4 w-4" />
                                </button>
                              )}
                            {permissions.canDeleteWorkers && (
                              <button
                                type="button"
                                onClick={() => setDeleteTarget(app)}
                                className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                                title={`Delete ${app.referenceNumber}`}
                                aria-label={`Delete ${app.referenceNumber}`}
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
              {paginated.map((app) => (
                <div key={app.id} className="p-4 space-y-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="font-mono text-xs font-bold text-[#1a365d]">
                        {app.referenceNumber}
                      </div>
                      <div className="text-sm font-semibold text-slate-900">
                        {app.workerName}
                      </div>
                    </div>
                    <StatusBadge label={app.status} />
                  </div>
                  <div className="text-xs text-slate-600">
                    {app.applicationType} · {app.visaRoute} · Target{" "}
                    {formatDate(app.targetDate)}
                  </div>
                  <div className="flex items-center gap-2 pt-0.5">
                    <button
                      type="button"
                      onClick={() => openReview(app)}
                      className="inline-flex h-8 flex-1 items-center justify-center gap-1.5 rounded-lg bg-[#1a365d] px-3 text-xs font-semibold text-white"
                    >
                      <ClipboardCheck className="h-3.5 w-3.5 text-[#d4af37]" />
                      Workflow
                    </button>
                    {permissions.canCreateApplications &&
                      (permissions.canApproveApplications ||
                        !["Approved", "Rejected"].includes(app.status)) && (
                        <button
                          type="button"
                          onClick={() => openEditModal(app)}
                          className="inline-flex h-8 items-center justify-center gap-1 rounded-lg border border-slate-300 px-3 text-xs font-semibold text-slate-700"
                        >
                          <Edit3 className="h-3.5 w-3.5" />
                          Edit
                        </button>
                      )}
                    {permissions.canDeleteWorkers && (
                      <button
                        type="button"
                        onClick={() => setDeleteTarget(app)}
                        className="inline-flex h-8 items-center justify-center rounded-lg border border-rose-200 px-2.5 text-rose-600 hover:bg-rose-50"
                        aria-label={`Delete ${app.referenceNumber}`}
                        title={`Delete ${app.referenceNumber}`}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              ))}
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
      )}

      {/* Create / Edit Application Modal */}
      <Modal
        open={createOpen}
        onClose={() => {
          setCreateOpen(false);
          setEditingApp(null);
        }}
        size="lg"
        title={
          editingApp
            ? `Edit Application · ${editingApp.referenceNumber}`
            : "Start New Sponsorship Application"
        }
        subtitle={
          editingApp
            ? "Update application metadata, linked CoS, SLA target, or assigned officer"
            : "Creates a tracked UKVI application workflow linked to a sponsored worker"
        }
      >
        <form onSubmit={handleCreate} className="space-y-4">
          {formErr && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2 text-xs text-rose-800">
              {formErr}
            </div>
          )}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">Reference Number *</label>
              <input
                required
                value={refNum}
                onChange={(e) => setRefNum(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">Worker *</label>
              <select
                required
                value={workerId}
                onChange={(e) => {
                  const id = e.target.value;
                  setWorkerId(id);
                  const w = workers.find((x) => x.id === id);
                  if (w) {
                    setVisaRoute(w.visaType);
                    setCosNumber(w.cosNumber);
                  }
                }}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
              >
                <option value="">Select worker...</option>
                {workers.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.fullName} ({w.employeeCode})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">Application Type *</label>
              <select
                value={appType}
                onChange={(e) =>
                  setAppType(e.target.value as ApplicationRecord["applicationType"])
                }
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
              >
                <option value="New Entry Clearance">New Entry Clearance</option>
                <option value="Visa Extension">Visa Extension</option>
                <option value="Change of Employment">Change of Employment</option>
                <option value="Dependent Visa">Dependent Visa</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">Visa Route *</label>
              <select
                value={visaRoute}
                onChange={(e) => setVisaRoute(e.target.value as VisaType)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
              >
                {VISA_TYPES.map((vt) => (
                  <option key={vt} value={vt}>
                    {vt}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">Priority Service *</label>
              <select
                value={priority}
                onChange={(e) => setPriority(e.target.value as ApplicationPriority)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
              >
                <option value="Standard">Standard</option>
                <option value="Priority">Priority (5 Working Days)</option>
                <option value="Super Priority">Super Priority (24 Hours)</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">Linked CoS #</label>
              <input
                list="app-cos-suggestions"
                value={cosNumber}
                onChange={(e) => setCosNumber(e.target.value)}
                placeholder="Select or enter CoS #"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm uppercase"
              />
              <datalist id="app-cos-suggestions">
                {cosAllocations
                  .filter(
                    (c) =>
                      c.status === "Available" ||
                      c.status === "Assigned" ||
                      c.workerId === workerId
                  )
                  .map((c) => (
                    <option key={c.id} value={c.cosNumber}>
                      {c.cosType} · {c.workerName || "Unassigned"} ({c.status})
                    </option>
                  ))}
              </datalist>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">Target Decision Date *</label>
              <input
                type="date"
                required
                value={targetDate}
                onChange={(e) => setTargetDate(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">Assigned Officer *</label>
              <input
                required
                value={assignedOfficer}
                onChange={(e) => setAssignedOfficer(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">Initial Notes</label>
            <textarea
              rows={2}
              value={reviewNotes}
              onChange={(e) => setReviewNotes(e.target.value)}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>

          {/* Applicable CoS Fee & Payment Preview */}
          {(() => {
            const matchedCos = cosNumber.trim()
              ? cosAllocations.find(
                  (c) => c.cosNumber === cosNumber.trim().toUpperCase()
                )
              : undefined;
            const inferredCosType =
              appType === "Visa Extension" || appType === "Change of Employment"
                ? "Undefined"
                : "Defined";
            const feeRes = matchedCos
              ? resolveCosPayment(matchedCos, normalizedPaymentConfig)
              : null;
            const estimated = calculateDynamicCosFees(normalizedPaymentConfig, {
              cosType: matchedCos?.cosType || inferredCosType,
              durationYears: feeRes?.iscDurationYears || 1,
              selectedOptionalFeeIds: feeRes?.selectedFeeIds || [],
            });
            const displayItems = feeRes?.feeLineItems.length
              ? feeRes.feeLineItems
              : estimated.lineItems;
            const totalPayable = feeRes ? feeRes.totalAmountGbp : estimated.totalPayableGbp;

            return (
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-xs space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 font-semibold text-[#1a365d]">
                    <CreditCard className="h-3.5 w-3.5 text-[#d4af37]" />
                    {matchedCos
                      ? `Linked CoS ${matchedCos.cosNumber} Fee Summary`
                      : `Estimated CoS Fee Schedule (${inferredCosType})`}
                  </div>
                  <div className="flex items-center gap-2">
                    {feeRes && (
                      <StatusBadge
                        label={formatPaymentStatusLabel(feeRes.paymentStatus)}
                        dot={false}
                      />
                    )}
                    <span className="font-bold text-[#1a365d] tabular-nums">
                      Payable: {formatCurrencyGbp(totalPayable)}
                    </span>
                  </div>
                </div>
                <div className="space-y-1 text-[11px] text-slate-600 tabular-nums">
                  {displayItems.map((item) => (
                    <div key={item.feeId} className="flex justify-between gap-2">
                      <span>
                        {item.name}
                        {item.perYear ? ` (${item.quantity} yr)` : ""}
                      </span>
                      <span className="font-medium text-slate-800">
                        {formatCurrencyGbp(item.totalGbp)}
                      </span>
                    </div>
                  ))}
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 pt-2 text-[11px] text-slate-500">
                  <span>
                    Accepted Methods:{" "}
                    {normalizedPaymentConfig.paymentMethods
                      .filter((m) => m.active)
                      .map((m) => m.name)
                      .join(" · ") || "Configured by Admin"}
                  </span>
                  {feeRes && feeRes.outstandingBalanceGbp > 0 && (
                    <span className="font-semibold text-amber-700 tabular-nums">
                      Outstanding: {formatCurrencyGbp(feeRes.outstandingBalanceGbp)}
                    </span>
                  )}
                </div>
              </div>
            );
          })()}
            <div className="flex flex-wrap justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => {
                  setCreateOpen(false);
                  setEditingApp(null);
                }}
                className="rounded-xl border border-slate-300 px-4 py-2 text-xs font-semibold"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="rounded-xl bg-[#1a365d] px-5 py-2 text-xs font-semibold text-white"
              >
                {saving
                  ? "Saving..."
                  : editingApp
                    ? "Save Application Changes"
                    : "Create Draft Application"}
              </button>
            </div>
        </form>
      </Modal>

      {/* Workflow & Approval Modal */}
      <Modal
        open={Boolean(reviewApp)}
        onClose={() => setReviewApp(null)}
        size="xl"
        title={
          reviewApp
            ? `Approval Workflow · ${reviewApp.referenceNumber}`
            : "Workflow"
        }
        subtitle={
          reviewApp
            ? `${reviewApp.workerName} · ${reviewApp.applicationType} (${reviewApp.visaRoute})`
            : ""
        }
      >
        {reviewApp && (
          <div className="space-y-5">
            {/* Visual 5-Step Workflow Stepper */}
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="text-xs font-medium text-slate-500">Current Stage:</span>
                  <StatusBadge label={reviewApp.status} />
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs text-slate-500">
                    Target Date: <strong>{formatDate(reviewApp.targetDate)}</strong>
                  </span>
                  {permissions.canCreateApplications &&
                    (permissions.canApproveApplications ||
                      !["Approved", "Rejected"].includes(reviewApp.status)) && (
                      <button
                        type="button"
                        onClick={() => {
                          const target = reviewApp;
                          setReviewApp(null);
                          openEditModal(target);
                        }}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-[#1a365d] hover:bg-slate-100"
                      >
                        <Edit3 className="h-3 w-3" />
                        Edit Details
                      </button>
                    )}
                </div>
              </div>

              <div className="grid grid-cols-5 gap-1.5 pt-1 text-center text-[10px] font-semibold">
                {(
                  [
                    "Draft",
                    "Document Review",
                    "CoS Assigned",
                    "Submitted to UKVI",
                    "Approved",
                  ] as ApplicationStage[]
                ).map((step, idx) => {
                  const stageOrder = [
                    "Draft",
                    "Document Review",
                    "CoS Assigned",
                    "Submitted to UKVI",
                    "Approved",
                  ];
                  const activeIdx = stageOrder.indexOf(reviewApp.status);
                  const reached =
                    reviewApp.status === "Rejected"
                      ? idx === 0
                      : activeIdx >= idx;
                  return (
                    <div key={step} className="space-y-1">
                      <div
                        className={`h-1.5 rounded-full transition ${
                          reviewApp.status === "Rejected" && idx === 4
                            ? "bg-rose-500"
                            : reached
                              ? "bg-[#1a365d]"
                              : "bg-slate-200"
                        }`}
                      />
                      <span
                        className={`block truncate ${
                          reached ? "text-[#1a365d]" : "text-slate-400"
                        }`}
                      >
                        {step.replace("Document ", "").replace("Submitted to ", "")}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* CoS Fee Breakdown, Payment Status & Balance Integration */}
            {(() => {
              const linkedCos = reviewApp.cosNumber
                ? cosAllocations.find(
                    (c) => c.cosNumber === reviewApp.cosNumber.trim().toUpperCase()
                  )
                : undefined;
              const inferredCosType =
                reviewApp.applicationType === "Visa Extension" ||
                reviewApp.applicationType === "Change of Employment"
                  ? "Undefined"
                  : "Defined";

              if (!linkedCos) {
                const est = calculateDynamicCosFees(normalizedPaymentConfig, {
                  cosType: inferredCosType,
                  durationYears: 1,
                });
                return (
                  <div className="flex flex-col gap-2 rounded-xl border border-amber-200 bg-amber-50/70 p-3.5 text-xs sm:flex-row sm:items-center sm:justify-between">
                    <div>
                      <div className="font-semibold text-amber-900">
                        No CoS Linked Yet · Estimated Fee {formatCurrencyGbp(est.totalPayableGbp)}
                      </div>
                      <div className="mt-0.5 text-[11px] text-amber-800">
                        Allocate {inferredCosType === "Undefined" ? "an" : "a"} {inferredCosType} CoS to record fees and set Paid / Unpaid status.
                      </div>
                    </div>
                    <Link
                      href={`/cos?action=new&workerId=${reviewApp.workerId}`}
                      className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-lg bg-[#1a365d] px-3 py-1.5 text-[11px] font-semibold text-white hover:bg-[#13294b]"
                    >
                      <Receipt className="h-3.5 w-3.5 text-[#d4af37]" />
                      Allocate CoS
                    </Link>
                  </div>
                );
              }

              const pay = resolveCosPayment(linkedCos, normalizedPaymentConfig);
              return (
                <div className="rounded-xl border border-slate-200 bg-white p-3.5 text-xs space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono font-bold text-[#1a365d]">
                        CoS {linkedCos.cosNumber} Fees
                      </span>
                      <StatusBadge
                        label={formatPaymentStatusLabel(pay.paymentStatus)}
                        dot={false}
                      />
                    </div>
                    <button
                      type="button"
                      onClick={() => setPaymentCosTarget(linkedCos)}
                      className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-[11px] font-semibold ${
                        pay.paymentStatus === "Pending" || pay.paymentStatus === "Failed"
                          ? "bg-emerald-700 text-white hover:bg-emerald-800"
                          : "border border-slate-300 bg-white text-[#1a365d] hover:bg-slate-50"
                      }`}
                    >
                      <CreditCard className="h-3.5 w-3.5" />
                      {pay.paymentStatus === "Paid"
                        ? "View Payment & Receipt"
                        : "Update Payment Status"}
                    </button>
                  </div>

                  <div className="grid grid-cols-3 gap-2 rounded-lg bg-slate-50 px-3 py-2 text-[11px] tabular-nums">
                    <div>
                      <span className="text-slate-500">Total Payable: </span>
                      <strong className="text-slate-900">
                        {formatCurrencyGbp(pay.totalAmountGbp)}
                      </strong>
                    </div>
                    <div>
                      <span className="text-slate-500">Paid: </span>
                      <strong className="text-emerald-700">
                        {formatCurrencyGbp(pay.amountPaidGbp)}
                      </strong>
                    </div>
                    <div>
                      <span className="text-slate-500">Outstanding: </span>
                      <strong
                        className={
                          pay.outstandingBalanceGbp > 0
                            ? "text-amber-700"
                            : "text-slate-700"
                        }
                      >
                        {formatCurrencyGbp(pay.outstandingBalanceGbp)}
                      </strong>
                    </div>
                  </div>
                </div>
              );
            })()}

            {/* Compliance Checklist */}
            <div>
              <h3 className="mb-2.5 text-xs font-semibold uppercase tracking-wider text-slate-600">
                UKVI Compliance Verification Checklist
              </h3>
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                {(
                  [
                    ["passportVerified", "Valid Passport Verified"],
                    ["cosAssigned", "Certificate of Sponsorship (CoS) Assigned"],
                    ["contractSigned", "Signed Employment Contract Uploaded"],
                    ["englishMet", "English Language Requirement Met"],
                    ["salaryCompliant", "SOC Going-Rate Salary Compliant"],
                    ["maintenanceMet", "A-Rated Sponsor Maintenance Certified"],
                  ] as const
                ).map(([key, label]) => (
                  <label
                    key={key}
                    className="flex cursor-pointer items-center gap-2.5 rounded-xl border border-slate-200 p-3 text-xs font-medium text-slate-700 hover:bg-slate-50"
                  >
                    <input
                      type="checkbox"
                      checked={Boolean(checklist[key])}
                      onChange={(e) =>
                        setChecklist((prev) => ({
                          ...prev,
                          [key]: e.target.checked,
                        }))
                      }
                      className="h-4 w-4 rounded border-slate-300 text-[#1a365d]"
                    />
                    {label}
                  </label>
                ))}
              </div>
            </div>

            {/* Officer Notes + Email Toggle */}
            <div className="space-y-3">
              <div>
                <label className="mb-1 block text-xs font-semibold text-slate-700">
                  Review / Approval Decision Notes
                </label>
                <textarea
                  rows={2}
                  value={decisionNote}
                  onChange={(e) => setDecisionNote(e.target.value)}
                  placeholder="Enter UKVI GWF reference, verification remarks, or approval rationale..."
                  className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs"
                />
              </div>

              {permissions.canApproveApplications && reviewApp.status !== "Approved" && (
                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    New Visa Expiry Date on Approval (optional — syncs Worker profile)
                  </label>
                  <input
                    type="date"
                    value={newVisaExpiry}
                    onChange={(e) => setNewVisaExpiry(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-xs sm:w-64"
                  />
                </div>
              )}

              {permissions.canDispatchAlerts && (
                <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-slate-700">
                  <input
                    type="checkbox"
                    checked={notifyWorker}
                    onChange={(e) => setNotifyWorker(e.target.checked)}
                    className="h-4 w-4 rounded border-slate-300 text-[#1a365d]"
                  />
                  <Mail className="h-3.5 w-3.5 text-[#1a365d]" />
                  Email worker ({reviewApp.workerEmail}) when changing stage
                </label>
              )}
            </div>

            {/* Stage Action Buttons */}
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 pt-4">
              <button
                type="button"
                disabled={transitioning}
                onClick={() => void handleSaveChecklistOnly()}
                className="rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Save Checklist Only
              </button>

              <div className="flex flex-wrap gap-2">
                {reviewApp.status === "Draft" && (
                  <button
                    type="button"
                    disabled={transitioning}
                    onClick={() => void handleTransition("Document Review")}
                    className="rounded-xl bg-amber-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-amber-700"
                  >
                    Move to Document Review
                  </button>
                )}
                {(reviewApp.status === "Draft" ||
                  reviewApp.status === "Document Review") && (
                  <button
                    type="button"
                    disabled={transitioning}
                    onClick={() => void handleTransition("CoS Assigned")}
                    className="rounded-xl bg-sky-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-sky-800"
                  >
                    Mark CoS Assigned
                  </button>
                )}
                {!["Submitted to UKVI", "Approved", "Rejected"].includes(
                  reviewApp.status
                ) && (
                  <button
                    type="button"
                    disabled={transitioning}
                    onClick={() => void handleTransition("Submitted to UKVI")}
                    className="rounded-xl bg-[#1a365d] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#13294b]"
                  >
                    Submit to UKVI
                  </button>
                )}
                {permissions.canApproveApplications &&
                  reviewApp.status !== "Approved" && (
                    <button
                      type="button"
                      disabled={transitioning}
                      onClick={() => void handleTransition("Approved")}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-700"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      Approve
                    </button>
                  )}
                {permissions.canApproveApplications &&
                  reviewApp.status !== "Rejected" && (
                    <button
                      type="button"
                      disabled={transitioning}
                      onClick={() => void handleTransition("Rejected")}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-rose-700"
                    >
                      <XCircle className="h-3.5 w-3.5" />
                      Reject
                    </button>
                  )}
              </div>
            </div>

            {/* Stage History Timeline */}
            {reviewApp.stageHistory?.length > 0 && (
              <div className="border-t border-slate-200 pt-4">
                <h4 className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-500">
                  Workflow Audit History
                </h4>
                <div className="space-y-2">
                  {reviewApp.stageHistory.map((ev, i) => (
                    <div
                      key={i}
                      className="flex flex-col justify-between gap-1 rounded-lg bg-slate-50 px-3 py-2 text-xs sm:flex-row sm:items-center"
                    >
                      <div>
                        <StatusBadge label={ev.stage} className="mr-2 text-[10px]" />
                        <span className="font-medium text-slate-800">{ev.note}</span>{" "}
                        <span className="text-slate-500">
                          — {ev.actorName} ({ev.actorRole})
                        </span>
                      </div>
                      <span className="text-[11px] text-slate-400">
                        {formatDateTime(ev.timestamp)}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </Modal>

      <CosPaymentModal
        open={Boolean(paymentCosTarget)}
        cos={paymentCosTarget}
        onClose={() => setPaymentCosTarget(null)}
        onSuccess={(msg) => pushToast("success", msg)}
      />

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={confirmDelete}
        busy={deleting}
        title={`Delete Application · ${deleteTarget?.referenceNumber || ""}`}
        description={`Deleting application ${deleteTarget?.referenceNumber || ""} for ${deleteTarget?.workerName || ""} will move it to Recently Deleted.`}
        doubleConfirmNote="Confirm one more time to move this application to Recently Deleted. You can click Undo right after deleting."
        confirmLabel="Delete Application"
      />

      <DeletedArchiveModal
        open={archiveOpen}
        onClose={() => setArchiveOpen(false)}
        title={`Recently Deleted Applications (${archivedApplications.length})`}
        emptyLabel="No deleted applications waiting to be restored."
        items={archivedApplications.map((a) => ({
          id: a.id,
          title: `${a.referenceNumber} (${a.workerName})`,
          subtitle: `${a.applicationType} · Previous stage: ${a.archivedPreviousStatus || "Draft"}`,
          deletedAt: a.archivedAt,
        }))}
        canPermanentDelete={permissions.canManageSettings || permissions.canApproveApplications}
        onRestore={async (item) => {
          if (!actor) {
            pushToast("error", permissionError || syncError || "Account sync required.");
            return;
          }
          try {
            const res = await restoreApplication(item.id, actor);
            pushToast("success", `Restored application ${res.referenceNumber}.`);
          } catch (err) {
            pushToast("error", getFriendlyErrorMessage(err, "Unable to restore application."));
          }
        }}
        onPermanentDelete={async (item) => {
          if (!actor) {
            pushToast("error", permissionError || syncError || "Account sync required.");
            return;
          }
          try {
            await permanentlyDeleteRecord("applications", item.id, item.title, actor);
            pushToast("success", `Permanently deleted ${item.title}.`);
          } catch (err) {
            pushToast("error", getFriendlyErrorMessage(err, "Permanent delete failed."));
          }
        }}
      />

      <ToastStack
        toasts={toasts}
        onDismiss={(id) => setToasts((p) => p.filter((t) => t.id !== id))}
      />
    </div>
  );
}
