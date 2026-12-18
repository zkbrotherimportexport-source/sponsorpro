"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import {
  BellRing,
  CheckCheck,
  Eye,
  Filter,
  Mail,
  RefreshCw,
  RotateCcw,
  Send,
  Trash2,
  Zap,
} from "lucide-react";
import { useAuth } from "@/context/AuthContext";
import { useData } from "@/context/DataContext";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { Modal } from "@/components/ui/Modal";
import { StatusBadge } from "@/components/ui/Badge";
import { Pagination } from "@/components/ui/Pagination";
import { SortHeader } from "@/components/ui/SortHeader";
import { ToastStack, type ToastMessage } from "@/components/ui/Toast";
import { selectAlertsForClear, type AlertClearScope } from "@/lib/log-utils";
import { manualAlertSchema } from "@/lib/schemas";
import {
  clearAlertLogs,
  deleteAlertLog,
  markAlertRead,
  saveAlertLog,
  updateWorker,
  writeAuditLog,
} from "@/lib/firebase/firestore-service";
import {
  formatDate,
  formatDateTime,
  getDaysUntilExpiry,
  getFriendlyErrorMessage,
  getReminderMilestone,
} from "@/lib/utils";
import type { AlertRecord, Worker } from "@/types";

export function AlertsView() {
  const { actor, permissions, permissionError, getIdToken } = useAuth();
  const {
    alerts,
    workers,
    integrationSettings,
    orgSettings,
    syncError,
    globalSearch,
  } = useData();

  const [localSearch, setLocalSearch] = useState("");
  const [thresholdFilter, setThresholdFilter] = useState("All");
  const [statusFilter, setStatusFilter] = useState("All");
  const [sortField, setSortField] = useState("createdAt");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("desc");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  const [queueFilter, setQueueFilter] = useState<"all" | "due" | "critical" | "sent">("all");
  const [previewItem, setPreviewItem] = useState<{
    worker: Worker;
    days: number;
    milestone: string;
  } | null>(null);
  const [dispatching, setDispatching] = useState(false);
  const [composeOpen, setComposeOpen] = useState(false);
  const [selectedWorkerId, setSelectedWorkerId] = useState("");
  const [recipientEmail, setRecipientEmail] = useState("");
  const [ccEmail, setCcEmail] = useState("");
  const [subject, setSubject] = useState("");
  const [message, setMessage] = useState("");
  const [sendingManual, setSendingManual] = useState(false);

  const [viewAlert, setViewAlert] = useState<AlertRecord | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<AlertRecord | null>(null);
  const [deletingLog, setDeletingLog] = useState(false);
  const [clearModalOpen, setClearModalOpen] = useState(false);
  const [clearScope, setClearScope] = useState<AlertClearScope>("read");
  const [clearingLogs, setClearingLogs] = useState(false);

  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  const pushToast = (type: "success" | "error", text: string) => {
    const id = Date.now() + Math.random();
    setToasts((p) => [...p, { id, type, text }]);
    setTimeout(() => setToasts((p) => p.filter((t) => t.id !== id)), 5000);
  };

  // Compute automated 90 / 60 / 30 / 7-day queue
  const expiryQueue = useMemo(() => {
    const enabled = integrationSettings.autoThresholds || {
      days90: true,
      days60: true,
      days30: true,
      days7: true,
    };
    const items: Array<{
      worker: Worker;
      days: number;
      milestone: "90d" | "60d" | "30d" | "7d" | "expired";
      alreadySent: boolean;
    }> = [];

    for (const w of workers) {
      const days = getDaysUntilExpiry(w.visaExpiry);
      const milestone = getReminderMilestone(days);
      if (days === null || !milestone) continue;
      if (milestone === "90d" && !enabled.days90) continue;
      if (milestone === "60d" && !enabled.days60) continue;
      if (milestone === "30d" && !enabled.days30) continue;
      if (milestone === "7d" && !enabled.days7) continue;

      const alreadySent = Boolean(w.remindersSent?.[milestone]);
      items.push({ worker: w, days, milestone, alreadySent });
    }

    return items.sort((a, b) => a.days - b.days);
  }, [workers, integrationSettings.autoThresholds]);

  const dueQueue = useMemo(
    () => expiryQueue.filter((item) => !item.alreadySent),
    [expiryQueue]
  );

  const visibleQueue = useMemo(() => {
    if (queueFilter === "due") return expiryQueue.filter((i) => !i.alreadySent);
    if (queueFilter === "critical")
      return expiryQueue.filter((i) => i.milestone === "7d" || i.milestone === "expired");
    if (queueFilter === "sent") return expiryQueue.filter((i) => i.alreadySent);
    return expiryQueue;
  }, [expiryQueue, queueFilter]);

  const handleMarkAllRead = async () => {
    const unread = alerts.filter((a) => !a.read);
    if (unread.length === 0) return;
    try {
      await Promise.all(unread.map((a) => markAlertRead(a.id, true)));
      pushToast("success", `Marked ${unread.length} alerts as read.`);
    } catch (err) {
      pushToast("error", getFriendlyErrorMessage(err, "Failed to update alert status."));
    }
  };

  const handleDeleteAlert = async () => {
    if (!actor) {
      pushToast(
        "error",
        permissionError || syncError || "Account sync is required before deleting alert logs."
      );
      return;
    }
    if (!permissions.canDeleteWorkers || !deleteTarget) return;
    setDeletingLog(true);
    try {
      await deleteAlertLog(
        deleteTarget.id,
        `${deleteTarget.workerName} (${deleteTarget.subject})`,
        actor
      );
      pushToast("success", "Alert log entry deleted.");
      if (viewAlert?.id === deleteTarget.id) setViewAlert(null);
      setDeleteTarget(null);
    } catch (err) {
      pushToast("error", getFriendlyErrorMessage(err, "Failed to delete alert log."));
    } finally {
      setDeletingLog(false);
    }
  };

  const alertsToClear = useMemo(
    () => selectAlertsForClear(alerts, clearScope),
    [alerts, clearScope]
  );

  const handleClearAlertLogs = async () => {
    if (!actor) {
      pushToast(
        "error",
        permissionError || syncError || "Account sync is required before clearing logs."
      );
      return;
    }
    if (!permissions.canDeleteWorkers) return;
    if (alertsToClear.length === 0) {
      pushToast("error", "No alert logs match that selection.");
      return;
    }
    setClearingLogs(true);
    try {
      const label =
        clearScope === "all"
          ? "All Delivery Logs"
          : clearScope === "read"
            ? "Read / Acknowledged Logs"
            : "Failed Logs";
      const removed = await clearAlertLogs(
        alertsToClear.map((a) => a.id),
        label,
        actor
      );
      pushToast("success", `Cleared ${removed} alert log ${removed === 1 ? "entry" : "entries"}.`);
      setClearModalOpen(false);
    } catch (err) {
      pushToast("error", getFriendlyErrorMessage(err, "Failed to clear alert logs."));
    } finally {
      setClearingLogs(false);
    }
  };

  const handleDispatchDueReminders = async (onlyItems = dueQueue) => {
    if (!actor) {
      pushToast(
        "error",
        permissionError || syncError || "Account sync is required before sending alerts."
      );
      return;
    }
    if (!permissions.canDispatchAlerts) return;
    if (onlyItems.length === 0) {
      pushToast("success", "All active 90/60/30/7-day expiry reminders are already dispatched.");
      return;
    }

    setDispatching(true);
    try {
      const token = await getIdToken();
      const res = await fetch("/api/brevo/reminders", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          ccEmail: integrationSettings.brevoComplianceCcEmail || orgSettings.contactEmail,
          senderName: integrationSettings.brevoSenderName,
          senderEmail: integrationSettings.brevoSenderEmail,
          items: onlyItems.map((q) => ({
            workerId: q.worker.id,
            workerName: q.worker.fullName,
            employeeCode: q.worker.employeeCode,
            email: q.worker.email,
            visaType: q.worker.visaType,
            visaNumber: q.worker.visaNumber,
            cosNumber: q.worker.cosNumber,
            visaExpiry: q.worker.visaExpiry,
            daysRemaining: q.days,
            threshold: q.milestone,
            branch: q.worker.branch,
            jobTitle: q.worker.jobTitle,
          })),
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Failed to dispatch reminder batch.");
      }

      const results = (data.results || []) as Array<{
        workerId: string;
        workerName: string;
        email: string;
        threshold: "90d" | "60d" | "30d" | "7d" | "expired";
        daysRemaining: number;
        subject: string;
        ok: boolean;
        messageId: string;
        error: string;
      }>;

      for (const r of results) {
        await saveAlertLog({
          workerId: r.workerId,
          workerName: r.workerName,
          recipientEmail: r.email,
          ccEmail: integrationSettings.brevoComplianceCcEmail || "",
          threshold: r.threshold,
          daysRemaining: r.daysRemaining,
          subject: r.subject,
          messagePreview: `${r.threshold} automated expiry notification (${r.daysRemaining}d remaining).`,
          channel: "Email",
          status: r.ok ? "Sent" : "Failed",
          messageId: r.messageId || "",
          errorMessage: r.error || "",
          sentBy: actor.uid,
          sentByName: actor.name,
          read: false,
        });

        if (r.ok) {
          const w = workers.find((x) => x.id === r.workerId);
          await updateWorker(
            r.workerId,
            {
              fullName: r.workerName,
              remindersSent: {
                ...(w?.remindersSent || {}),
                [r.threshold]: new Date().toISOString(),
              },
            },
            actor
          );
        }
      }

      await writeAuditLog(actor, {
        action: "DISPATCH_ALERT",
        entityType: "Alert",
        entityId: "expiry-batch",
        entityName: `${results.length} Expiry Alerts`,
        details: `Alert batch run: ${data.sentCount} sent, ${data.failedCount} failed`,
      });

      if (data.failedCount > 0) {
        pushToast(
          "error",
          `Sent ${data.sentCount} alerts; ${data.failedCount} failed (check delivery logs below).`
        );
      } else {
        pushToast("success", `Dispatched ${data.sentCount} expiry alerts successfully.`);
      }
    } catch (err) {
      pushToast(
        "error",
        err instanceof Error ? err.message : "Failed to run expiry check."
      );
    } finally {
      setDispatching(false);
    }
  };

  const openComposeModal = () => {
    setSelectedWorkerId("");
    setRecipientEmail("");
    setCcEmail(integrationSettings.brevoComplianceCcEmail || orgSettings.contactEmail);
    setSubject("");
    setMessage("");
    setComposeOpen(true);
  };

  const handleSendManual = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!actor) {
      pushToast(
        "error",
        permissionError || syncError || "Account sync is required before sending emails."
      );
      return;
    }
    if (!permissions.canDispatchAlerts) return;
    const worker = workers.find((w) => w.id === selectedWorkerId);

    const parsed = manualAlertSchema.safeParse({
      recipientEmail,
      ccEmail,
      subject,
      message,
      workerId: worker?.id || "",
      workerName: worker?.fullName || "Compliance Message",
    });

    if (!parsed.success) {
      pushToast("error", parsed.error.issues[0]?.message || "Check email fields.");
      return;
    }

    setSendingManual(true);
    try {
      const token = await getIdToken();
      const res = await fetch("/api/brevo/send", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          toEmail: parsed.data.recipientEmail,
          toName: parsed.data.workerName,
          ccEmail: parsed.data.ccEmail,
          subject: parsed.data.subject,
          message: parsed.data.message,
          senderName: integrationSettings.brevoSenderName,
          senderEmail: integrationSettings.brevoSenderEmail,
        }),
      });
      const json = await res.json();

      await saveAlertLog({
        workerId: parsed.data.workerId,
        workerName: parsed.data.workerName,
        recipientEmail: parsed.data.recipientEmail,
        ccEmail: parsed.data.ccEmail || "",
        threshold: "manual",
        daysRemaining: null,
        subject: parsed.data.subject,
        messagePreview: parsed.data.message.slice(0, 140),
        channel: "Email",
        status: res.ok && json.ok ? "Sent" : "Failed",
        messageId: json.messageId || "",
        errorMessage: json.error || "",
        sentBy: actor.uid,
        sentByName: actor.name,
        read: false,
      });

      if (!res.ok || !json.ok) {
        throw new Error(json.error || "Email send failed.");
      }

      await writeAuditLog(actor, {
        action: "DISPATCH_ALERT",
        entityType: "Alert",
        entityId: parsed.data.workerId || "manual",
        entityName: parsed.data.workerName,
        details: `Sent manual compliance email to ${parsed.data.recipientEmail}`,
      });

      pushToast("success", `Message delivered to ${parsed.data.recipientEmail}.`);
      setComposeOpen(false);
    } catch (err) {
      pushToast("error", err instanceof Error ? err.message : "Email dispatch failed.");
    } finally {
      setSendingManual(false);
    }
  };

  const handleSort = (field: string) => {
    if (sortField === field) setSortDir((d) => (d === "asc" ? "desc" : "asc"));
    else {
      setSortField(field);
      setSortDir("desc");
    }
    setPage(1);
  };

  const filteredAlerts = useMemo(() => {
    const q = (localSearch || globalSearch).trim().toLowerCase();
    return alerts
      .filter((a) => {
        if (q) {
          const hay = `${a.workerName} ${a.recipientEmail} ${a.subject} ${a.messagePreview}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        if (thresholdFilter !== "All" && a.threshold !== thresholdFilter) return false;
        if (statusFilter !== "All" && a.status !== statusFilter) return false;
        return true;
      })
      .sort((a, b) => {
        const dir = sortDir === "asc" ? 1 : -1;
        switch (sortField) {
          case "workerName":
            return a.workerName.localeCompare(b.workerName) * dir;
          case "threshold":
            return a.threshold.localeCompare(b.threshold) * dir;
          case "status":
            return a.status.localeCompare(b.status) * dir;
          case "createdAt":
          default:
            return (a.createdAt || "").localeCompare(b.createdAt || "") * dir;
        }
      });
  }, [alerts, localSearch, globalSearch, thresholdFilter, statusFilter, sortField, sortDir]);

  const paginatedAlerts = useMemo(() => {
    const start = (page - 1) * pageSize;
    return filteredAlerts.slice(start, start + pageSize);
  }, [filteredAlerts, page, pageSize]);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col gap-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-xs sm:p-5 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-[#1a365d] sm:text-2xl">
            Alerts, Messages &amp; Expiry Engine
          </h1>
          <p className="mt-1 text-xs text-slate-500 sm:text-sm">
            Automated 90, 60, 30, and 7-day visa expiry notifications and compliance
            messaging.
          </p>
        </div>

        <div className="grid w-full grid-cols-1 gap-2 sm:flex sm:w-auto sm:items-center sm:gap-2.5 shrink-0">
          {permissions.canDispatchAlerts && (
            <>
              <button
                type="button"
                onClick={openComposeModal}
                className="inline-flex h-10 items-center justify-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 whitespace-nowrap"
              >
                <Mail className="h-4 w-4 shrink-0 text-[#1a365d]" />
                Compose Message
              </button>
              <button
                type="button"
                onClick={() => void handleDispatchDueReminders()}
                disabled={dispatching}
                className="inline-flex h-10 items-center justify-center gap-1.5 rounded-xl bg-[#1a365d] px-4 text-xs font-semibold text-white shadow-xs transition hover:bg-[#13294b] disabled:opacity-60 whitespace-nowrap"
              >
                <Zap className="h-4 w-4 shrink-0 text-[#d4af37]" />
                {dispatching
                  ? "Dispatching Alerts..."
                  : `Run 90/60/30/7d Dispatch (${dueQueue.length} due)`}
              </button>
            </>
          )}
        </div>
      </div>

      {/* Automated Expiry Reminder Queue */}
      <section className="rounded-2xl border border-slate-200 bg-white shadow-xs">
        <div className="flex flex-col gap-3 border-b border-slate-200 px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-5">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Upcoming Expiry Notification Queue ({visibleQueue.length})
            </h2>
            <p className="text-xs text-slate-500">
              Deduplicated milestone alerts — workers receive one automated email per
              threshold (90d, 60d, 30d, 7d, Expired).
            </p>
          </div>
          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 self-start sm:self-auto">
            <BellRing className="h-3.5 w-3.5 shrink-0 text-[#1a365d]" />
            CC: {integrationSettings.brevoComplianceCcEmail || orgSettings.contactEmail || "Not set"}
          </span>
        </div>

        {/* Queue Segmented Filter Bar */}
        <div className="border-b border-slate-100 bg-slate-50/70 px-4 py-2.5 sm:px-5">
          <div className="grid grid-cols-2 gap-1.5 rounded-xl border border-slate-200 bg-white p-1 sm:inline-flex sm:flex-wrap sm:items-center">
            {(
              [
                ["all", `All (${expiryQueue.length})`],
                ["due", `Due Now (${dueQueue.length})`],
                [
                  "critical",
                  `Critical ≤7d (${
                    expiryQueue.filter(
                      (i) => i.milestone === "7d" || i.milestone === "expired"
                    ).length
                  })`,
                ],
                ["sent", `Sent (${expiryQueue.filter((i) => i.alreadySent).length})`],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => setQueueFilter(id)}
                className={`inline-flex h-8 items-center justify-center rounded-lg px-3 text-xs font-semibold transition whitespace-nowrap tabular-nums ${
                  queueFilter === id
                    ? "bg-[#1a365d] text-white shadow-xs"
                    : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {visibleQueue.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-500">
            No workers match this expiry alert queue view.
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {visibleQueue.map((item) => (
              <div
                key={`${item.worker.id}-${item.milestone}`}
                className="flex flex-col gap-3 px-5 py-3.5 sm:flex-row sm:items-center sm:justify-between"
              >
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-semibold text-slate-900">
                      {item.worker.fullName}
                    </span>
                    <StatusBadge
                      label={item.milestone.toUpperCase()}
                      tone={
                        item.milestone === "expired" || item.milestone === "7d"
                          ? "rose"
                          : item.milestone === "30d" || item.milestone === "60d"
                            ? "amber"
                            : "sky"
                      }
                    />
                    <StatusBadge
                      label={item.alreadySent ? "Milestone Sent" : "Due Now"}
                      tone={item.alreadySent ? "emerald" : "gold"}
                      dot={false}
                    />
                  </div>
                  <p className="mt-0.5 text-xs text-slate-500">
                    {item.worker.email} · Expiry: {formatDate(item.worker.visaExpiry)} (
                    {item.days < 0 ? `${Math.abs(item.days)}d overdue` : `${item.days}d left`})
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2 self-start sm:self-center">
                  <button
                    type="button"
                    onClick={() => setPreviewItem(item)}
                    className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                  >
                    <Eye className="h-3.5 w-3.5 text-[#1a365d]" />
                    Preview
                  </button>
                  {permissions.canDispatchAlerts && (
                    <button
                      type="button"
                      disabled={dispatching}
                      onClick={() => void handleDispatchDueReminders([item])}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-[#1a365d] hover:bg-slate-50"
                    >
                      <RefreshCw className="h-3.5 w-3.5" />
                      {item.alreadySent ? "Resend Alert" : "Send Now"}
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Alert Delivery Logs Filters */}
      <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs font-semibold text-slate-700">
            <Filter className="h-3.5 w-3.5 text-[#1a365d]" />
            Email Delivery &amp; Message Log
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {(localSearch || thresholdFilter !== "All" || statusFilter !== "All") && (
              <button
                type="button"
                onClick={() => {
                  setLocalSearch("");
                  setThresholdFilter("All");
                  setStatusFilter("All");
                  setPage(1);
                }}
                className="inline-flex items-center gap-1 text-xs font-semibold text-rose-700 hover:underline"
              >
                <RotateCcw className="h-3 w-3" />
                Reset
              </button>
            )}
            {alerts.some((a) => !a.read) && (
              <button
                type="button"
                onClick={() => void handleMarkAllRead()}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-semibold text-[#1a365d] hover:bg-slate-50"
              >
                <CheckCheck className="h-3.5 w-3.5" />
                Mark All Read
              </button>
            )}
            {permissions.canDeleteWorkers && alerts.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  setClearScope(alerts.some((a) => a.read) ? "read" : "all");
                  setClearModalOpen(true);
                }}
                className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1 text-xs font-semibold text-rose-700 hover:bg-rose-100"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Clear Logs ({alerts.length})
              </button>
            )}
          </div>
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <input
            type="search"
            value={localSearch}
            onChange={(e) => {
              setLocalSearch(e.target.value);
              setPage(1);
            }}
            placeholder="Search worker, email, subject..."
            className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs focus:border-[#1a365d] focus:bg-white focus:outline-none"
          />
          <select
            value={thresholdFilter}
            onChange={(e) => {
              setThresholdFilter(e.target.value);
              setPage(1);
            }}
            className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs"
          >
            <option value="All">All Alert Types</option>
            <option value="7d">7-Day Critical</option>
            <option value="30d">30-Day High</option>
            <option value="60d">60-Day Medium</option>
            <option value="90d">90-Day Upcoming</option>
            <option value="expired">Expired</option>
            <option value="application">Application Update</option>
            <option value="manual">Manual Message</option>
          </select>
          <select
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value);
              setPage(1);
            }}
            className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs"
          >
            <option value="All">All Delivery Statuses</option>
            <option value="Sent">Sent</option>
            <option value="Acknowledged">Acknowledged</option>
            <option value="Failed">Failed</option>
          </select>
        </div>
      </div>

      {/* Alert History Table */}
      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
        {paginatedAlerts.length === 0 ? (
          <div className="p-10 text-center text-xs text-slate-500">
            No alerts or messages match the selected filters.
          </div>
        ) : (
          <>
            <div className="hidden overflow-x-auto md:block">
              <table className="w-full border-collapse text-left text-xs">
                <thead className="border-b border-slate-200 bg-slate-50/90">
                  <tr>
                    <th className="px-4 py-3">
                      <SortHeader label="Recipient" field="workerName" sortField={sortField} sortDir={sortDir} onSort={handleSort} />
                    </th>
                    <th className="px-4 py-3">
                      <SortHeader label="Type" field="threshold" sortField={sortField} sortDir={sortDir} onSort={handleSort} />
                    </th>
                    <th className="px-4 py-3 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                      Subject &amp; Preview
                    </th>
                    <th className="px-4 py-3">
                      <SortHeader label="Status" field="status" sortField={sortField} sortDir={sortDir} onSort={handleSort} />
                    </th>
                    <th className="px-4 py-3">
                      <SortHeader label="Timestamp" field="createdAt" sortField={sortField} sortDir={sortDir} onSort={handleSort} />
                    </th>
                    <th className="px-4 py-3 text-right text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                      Actions
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {paginatedAlerts.map((al) => (
                    <tr key={al.id} className="hover:bg-slate-50/80">
                      <td className="px-4 py-3.5">
                        <div className="font-semibold text-slate-900">{al.workerName}</div>
                        <div className="text-[11px] text-slate-500">{al.recipientEmail}</div>
                      </td>
                      <td className="px-4 py-3.5">
                        <StatusBadge label={al.threshold} dot={false} />
                      </td>
                      <td className="px-4 py-3.5 max-w-md">
                        <div className="font-medium text-slate-800 truncate">{al.subject}</div>
                        <div className="text-[11px] text-slate-500 truncate">
                          {al.errorMessage ? `Error: ${al.errorMessage}` : al.messagePreview}
                        </div>
                      </td>
                      <td className="px-4 py-3.5">
                        <StatusBadge label={al.status} />
                      </td>
                      <td className="px-4 py-3.5 whitespace-nowrap text-slate-600 tabular-nums">
                        {formatDateTime(al.createdAt)}
                      </td>
                      <td className="px-4 py-3.5 text-right">
                        <div className="flex items-center justify-end gap-1">
                          <button
                            type="button"
                            onClick={() => setViewAlert(al)}
                            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-[#1a365d]"
                            title={`View alert ${al.subject}`}
                            aria-label={`View alert ${al.subject}`}
                          >
                            <Eye className="h-4 w-4" />
                          </button>
                          {!al.read ? (
                            <button
                              type="button"
                              onClick={() => void markAlertRead(al.id, true)}
                              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-medium text-[#1a365d] hover:bg-slate-50 whitespace-nowrap"
                              aria-label={`Mark read ${al.subject}`}
                            >
                              <CheckCheck className="h-3.5 w-3.5" />
                              Mark Read
                            </button>
                          ) : (
                            <span className="px-1.5 text-[11px] text-slate-400">Read</span>
                          )}
                          {permissions.canDeleteWorkers && (
                            <button
                              type="button"
                              onClick={() => setDeleteTarget(al)}
                              className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                              title={`Delete alert log ${al.subject}`}
                              aria-label={`Delete alert log ${al.subject}`}
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="divide-y divide-slate-200 md:hidden">
              {paginatedAlerts.map((al) => (
                <div key={al.id} className="p-4 space-y-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="text-sm font-semibold text-slate-900">{al.workerName}</div>
                      <div className="text-[11px] text-slate-500">{al.recipientEmail}</div>
                    </div>
                    <StatusBadge label={al.status} />
                  </div>
                  <div className="text-xs font-medium text-slate-800">{al.subject}</div>
                  <div className="text-[11px] text-slate-500 line-clamp-2">
                    {al.errorMessage ? `Error: ${al.errorMessage}` : al.messagePreview}
                  </div>
                  <div className="flex items-center justify-between text-[11px] text-slate-400">
                    <span>{formatDateTime(al.createdAt)}</span>
                    <StatusBadge label={al.threshold} dot={false} className="text-[10px]" />
                  </div>
                  <div className="flex items-center gap-2 pt-0.5">
                    <button
                      type="button"
                      onClick={() => setViewAlert(al)}
                      className="inline-flex h-8 flex-1 items-center justify-center gap-1.5 rounded-lg bg-[#1a365d] px-3 text-xs font-semibold text-white"
                    >
                      <Eye className="h-3.5 w-3.5 text-[#d4af37]" />
                      View Message
                    </button>
                    {!al.read && (
                      <button
                        type="button"
                        onClick={() => void markAlertRead(al.id, true)}
                        className="inline-flex h-8 items-center justify-center gap-1 rounded-lg border border-slate-300 px-3 text-xs font-semibold text-[#1a365d]"
                      >
                        <CheckCheck className="h-3.5 w-3.5" />
                        Read
                      </button>
                    )}
                    {permissions.canDeleteWorkers && (
                      <button
                        type="button"
                        onClick={() => setDeleteTarget(al)}
                        className="inline-flex h-8 items-center justify-center rounded-lg border border-rose-200 px-2.5 text-rose-600 hover:bg-rose-50"
                        aria-label={`Delete alert log ${al.subject}`}
                        title={`Delete alert log ${al.subject}`}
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
          totalItems={filteredAlerts.length}
          onPageChange={setPage}
          onPageSizeChange={setPageSize}
        />
      </div>

      {/* Manual Message Composer Modal */}
      <Modal
        open={composeOpen}
        onClose={() => setComposeOpen(false)}
        size="lg"
        title="Send Compliance Message"
        subtitle="Transactional email logged automatically to alerts & audit trail"
      >
        <form onSubmit={handleSendManual} className="space-y-4">
          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">
              Quick Select Sponsored Worker (Optional)
            </label>
            <select
              value={selectedWorkerId}
              onChange={(e) => {
                const id = e.target.value;
                setSelectedWorkerId(id);
                const w = workers.find((x) => x.id === id);
                if (w) {
                  setRecipientEmail(w.email);
                  setSubject(`Compliance Notice — ${w.fullName}`);
                }
              }}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
            >
              <option value="">— Custom Recipient —</option>
              {workers.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.fullName} ({w.email})
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">To Email *</label>
              <input
                type="email"
                required
                value={recipientEmail}
                onChange={(e) => setRecipientEmail(e.target.value)}
                placeholder="worker@example.com"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">CC Compliance Email</label>
              <input
                type="email"
                value={ccEmail}
                onChange={(e) => setCcEmail(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">Subject *</label>
            <input
              required
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              placeholder="Document Upload / Visa Extension Action Required"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">Message *</label>
            <textarea
              required
              rows={5}
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              placeholder="Write your compliance instruction or visa reminder..."
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setComposeOpen(false)}
              className="rounded-xl border border-slate-300 px-4 py-2 text-xs font-semibold"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={sendingManual}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#1a365d] px-5 py-2 text-xs font-semibold text-white hover:bg-[#13294b]"
            >
              <Send className="h-3.5 w-3.5 text-[#d4af37]" />
              {sendingManual ? "Sending..." : "Send Message"}
            </button>
          </div>
        </form>
      </Modal>

      {/* Expiry Email Preview Modal */}
      <Modal
        open={Boolean(previewItem)}
        onClose={() => setPreviewItem(null)}
        size="lg"
        title="Compliance Alert Email Preview"
        subtitle={
          previewItem
            ? `To: ${previewItem.worker.email} · CC: ${
                integrationSettings.brevoComplianceCcEmail || orgSettings.contactEmail
              }`
            : ""
        }
      >
        {previewItem && (
          <div className="space-y-4 text-xs">
            <div className="overflow-hidden rounded-xl border border-slate-200">
              <div className="border-b-4 border-[#d4af37] bg-[#1a365d] px-5 py-4 text-white">
                <div className="text-sm font-bold">UK Visas &amp; Immigration · Sponsorship Management System</div>
                <div className="text-[11px] text-slate-200">
                  UKVI Sponsor Compliance &amp; Visa Expiry Automated Notice
                </div>
              </div>
              <div className="space-y-3 bg-white p-5 text-slate-700">
                <div className="rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-2.5 font-semibold text-amber-950">
                  {previewItem.days < 0
                    ? `EXPIRED ${Math.abs(previewItem.days)} DAYS AGO`
                    : `EXPIRES IN ${previewItem.days} DAYS`}{" "}
                  — Action Required for {previewItem.worker.fullName}
                </div>
                <p>
                  Dear {previewItem.worker.fullName} &amp; Compliance Team,
                </p>
                <p>
                  This automated <strong>{previewItem.milestone.toUpperCase()}</strong>{" "}
                  compliance milestone reminds you to verify right-to-work documents,
                  CoS renewal availability, and UKVI extension scheduling before{" "}
                  <strong>{formatDate(previewItem.worker.visaExpiry)}</strong>.
                </p>
                <div className="grid grid-cols-2 gap-2 rounded-lg border border-slate-200 bg-slate-50 p-3">
                  <div>
                    <span className="text-slate-400">Code: </span>
                    <strong>{previewItem.worker.employeeCode}</strong>
                  </div>
                  <div>
                    <span className="text-slate-400">Visa Ref: </span>
                    <strong>{previewItem.worker.visaNumber}</strong>
                  </div>
                  <div>
                    <span className="text-slate-400">CoS #: </span>
                    <strong>{previewItem.worker.cosNumber || "Not Linked"}</strong>
                  </div>
                  <div>
                    <span className="text-slate-400">Branch: </span>
                    <strong>{previewItem.worker.branch}</strong>
                  </div>
                </div>
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setPreviewItem(null)}
                className="rounded-xl border border-slate-300 px-4 py-2 text-xs font-semibold"
              >
                Close
              </button>
              {permissions.canDispatchAlerts && (
                <button
                  type="button"
                  onClick={() => {
                    const target = previewItem;
                    setPreviewItem(null);
                    void handleDispatchDueReminders([
                      { ...target, alreadySent: false } as (typeof expiryQueue)[number],
                    ]);
                  }}
                  className="rounded-xl bg-[#1a365d] px-4 py-2 text-xs font-semibold text-white"
                >
                  Dispatch This Alert Now
                </button>
              )}
            </div>
          </div>
        )}
      </Modal>

      {/* Alert Log Details Modal */}
      <Modal
        open={Boolean(viewAlert)}
        onClose={() => setViewAlert(null)}
        size="lg"
        title={viewAlert ? viewAlert.subject : "Alert Log Details"}
        subtitle={
          viewAlert
            ? `Sent to ${viewAlert.workerName} (${viewAlert.recipientEmail})`
            : ""
        }
      >
        {viewAlert && (
          <div className="space-y-4 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 p-3.5">
              <div className="flex flex-wrap items-center gap-2">
                <StatusBadge label={viewAlert.status} />
                <StatusBadge label={viewAlert.threshold} dot={false} />
                <StatusBadge label={viewAlert.channel} dot={false} tone="navy" />
              </div>
              <span className="text-slate-500 tabular-nums">
                {formatDateTime(viewAlert.createdAt)}
              </span>
            </div>

            <div className="grid grid-cols-1 gap-2 rounded-xl border border-slate-200 p-3.5 sm:grid-cols-2">
              <div>
                <span className="text-slate-400">Recipient: </span>
                <strong className="text-slate-800">{viewAlert.recipientEmail}</strong>
              </div>
              <div>
                <span className="text-slate-400">CC: </span>
                <strong className="text-slate-800">{viewAlert.ccEmail || "None"}</strong>
              </div>
              <div>
                <span className="text-slate-400">Sent By: </span>
                <strong className="text-slate-800">{viewAlert.sentByName || "System"}</strong>
              </div>
              <div>
                <span className="text-slate-400">Message ID: </span>
                <span className="font-mono text-slate-700">
                  {viewAlert.messageId || "—"}
                </span>
              </div>
              {viewAlert.workerId && (
                <div className="sm:col-span-2">
                  <span className="text-slate-400">Linked Worker: </span>
                  <Link
                    href={`/workers?focus=${viewAlert.workerId}`}
                    onClick={() => setViewAlert(null)}
                    className="font-semibold text-[#1a365d] hover:underline"
                  >
                    Open {viewAlert.workerName} Profile →
                  </Link>
                </div>
              )}
            </div>

            {viewAlert.errorMessage && (
              <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-rose-800">
                <div className="font-semibold">Delivery Error</div>
                <p className="mt-1 whitespace-pre-wrap">{viewAlert.errorMessage}</p>
              </div>
            )}

            <div className="rounded-xl border border-slate-200 bg-white p-3.5">
              <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                Message Content
              </div>
              <p className="mt-1.5 whitespace-pre-wrap text-slate-700 leading-relaxed">
                {viewAlert.messagePreview}
              </p>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 pt-3">
              <div className="flex flex-wrap gap-2">
                {!viewAlert.read && (
                  <button
                    type="button"
                    onClick={async () => {
                      await markAlertRead(viewAlert.id, true);
                      setViewAlert((prev) =>
                        prev ? { ...prev, read: true, status: "Acknowledged" } : null
                      );
                      pushToast("success", "Alert marked as read.");
                    }}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-[#1a365d] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#13294b]"
                  >
                    <CheckCheck className="h-3.5 w-3.5" />
                    Mark Read
                  </button>
                )}
                {permissions.canDeleteWorkers && (
                  <button
                    type="button"
                    onClick={() => {
                      const target = viewAlert;
                      setViewAlert(null);
                      setDeleteTarget(target);
                    }}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2 text-xs font-semibold text-rose-700 hover:bg-rose-100"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Delete Entry
                  </button>
                )}
              </div>
              <button
                type="button"
                onClick={() => setViewAlert(null)}
                className="rounded-xl border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Close
              </button>
            </div>
          </div>
        )}
      </Modal>

      {/* Clear Delivery Logs Modal */}
      <Modal
        open={clearModalOpen}
        onClose={() => !clearingLogs && setClearModalOpen(false)}
        size="md"
        title="Clear Alert Delivery Logs"
        subtitle="Remove old notification logs from the Alert History queue"
      >
        <div className="space-y-4 text-xs">
          <div className="space-y-2">
            {(
              [
                {
                  id: "read" as const,
                  label: "Clear Read / Acknowledged Logs Only",
                  count: alerts.filter((a) => a.read).length,
                  desc: "Keeps unread notifications and failed delivery alerts.",
                },
                {
                  id: "failed" as const,
                  label: "Clear Failed Logs Only",
                  count: alerts.filter((a) => a.status === "Failed").length,
                  desc: "Removes historical failed email attempts while retaining sent notices.",
                },
                {
                  id: "all" as const,
                  label: "Clear All Delivery Logs",
                  count: alerts.length,
                  desc: "Permanently deletes every log entry currently stored in Alerts & Messages.",
                },
              ]
            ).map((opt) => (
              <label
                key={opt.id}
                className={`flex cursor-pointer items-start justify-between gap-3 rounded-xl border p-3 transition ${
                  clearScope === opt.id
                    ? "border-[#1a365d] bg-slate-50"
                    : "border-slate-200 hover:bg-slate-50/70"
                }`}
              >
                <div className="flex items-start gap-2.5">
                  <input
                    type="radio"
                    name="alertClearScope"
                    checked={clearScope === opt.id}
                    onChange={() => setClearScope(opt.id)}
                    className="mt-0.5 h-4 w-4 text-[#1a365d]"
                  />
                  <div>
                    <div className="font-semibold text-slate-900">{opt.label}</div>
                    <div className="text-[11px] text-slate-500">{opt.desc}</div>
                  </div>
                </div>
                <span className="rounded-md bg-white px-2 py-0.5 text-[11px] font-bold text-[#1a365d] border border-slate-200 tabular-nums">
                  {opt.count}
                </span>
              </label>
            ))}
          </div>

          <div className="flex justify-end gap-2 border-t border-slate-200 pt-3">
            <button
              type="button"
              disabled={clearingLogs}
              onClick={() => setClearModalOpen(false)}
              className="rounded-xl border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={clearingLogs || alertsToClear.length === 0}
              onClick={() => void handleClearAlertLogs()}
              className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 px-4 py-2 text-xs font-semibold text-white hover:bg-rose-700 disabled:opacity-50"
            >
              <Trash2 className="h-3.5 w-3.5" />
              {clearingLogs
                ? "Clearing..."
                : `Clear ${alertsToClear.length} Log${alertsToClear.length === 1 ? "" : "s"}`}
            </button>
          </div>
        </div>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={handleDeleteAlert}
        busy={deletingLog}
        title="Delete Alert Log Entry"
        description={`Remove the alert log "${deleteTarget?.subject || ""}" for ${deleteTarget?.workerName || ""}?`}
        confirmLabel="Delete Log"
      />

      <ToastStack
        toasts={toasts}
        onDismiss={(id) => setToasts((p) => p.filter((t) => t.id !== id))}
      />
    </div>
  );
}
