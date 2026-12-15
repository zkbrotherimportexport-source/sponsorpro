"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import {
  Activity,
  AlertCircle,
  ArrowRight,
  Award,
  BellRing,
  Building2,
  CheckCircle2,
  Clock,
  Database,
  ExternalLink,
  FileCheck2,
  FileText,
  Globe,
  Mail,
  ShieldCheck,
  Sparkles,
  Users,
  X,
} from "lucide-react";
import { useAuth } from "@/context/AuthContext";
import { useData } from "@/context/DataContext";
import { StatusBadge } from "@/components/ui/Badge";
import { ToastStack, type ToastMessage } from "@/components/ui/Toast";
import { seedZkBrothersData } from "@/lib/firebase/seed";
import {
  saveAlertLog,
  updateWorker,
  writeAuditLog,
} from "@/lib/firebase/firestore-service";
import { ZK_BRAND } from "@/lib/constants";
import {
  formatCurrencyGbp,
  formatDate,
  formatDateTime,
  getDaysUntilExpiry,
  getExpiryBucket,
  getFriendlyErrorMessage,
} from "@/lib/utils";
import type { Worker } from "@/types";

export function DashboardView() {
  const { actor, permissions, permissionError, getIdToken } = useAuth();
  const {
    workers,
    documents,
    cosAllocations,
    applications,
    alerts,
    auditLogs,
    quotaSettings,
    orgSettings,
    integrationSettings,
    syncing,
    syncError,
    globalSearch,
  } = useData();

  const [seeding, setSeeding] = useState(false);
  const [onboardingDismissed, setOnboardingDismissed] = useState(false);
  const [sendingQuickAlertId, setSendingQuickAlertId] = useState<string | null>(null);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  const pushToast = (type: "success" | "error", text: string) => {
    const id = Date.now() + Math.random();
    setToasts((prev) => [...prev, { id, type, text }]);
    setTimeout(() => setToasts((prev) => prev.filter((t) => t.id !== id)), 4500);
  };

  const q = globalSearch.trim().toLowerCase();
  const filteredWorkers = q
    ? workers.filter(
        (w) =>
          w.fullName.toLowerCase().includes(q) ||
          w.employeeCode.toLowerCase().includes(q) ||
          w.cosNumber.toLowerCase().includes(q) ||
          w.jobTitle.toLowerCase().includes(q) ||
          w.branch.toLowerCase().includes(q)
      )
    : workers;

  // Expiry buckets
  const buckets = {
    expired: [] as Worker[],
    "7d": [] as Worker[],
    "30d": [] as Worker[],
    "60d": [] as Worker[],
    "90d": [] as Worker[],
    safe: [] as Worker[],
  };

  filteredWorkers.forEach((w) => {
    const b = getExpiryBucket(w.visaExpiry);
    if (b !== "none") buckets[b].push(w);
  });

  const expiringWithin90 = [
    ...buckets.expired,
    ...buckets["7d"],
    ...buckets["30d"],
    ...buckets["60d"],
    ...buckets["90d"],
  ].sort(
    (a, b) =>
      (getDaysUntilExpiry(a.visaExpiry) ?? 9999) -
      (getDaysUntilExpiry(b.visaExpiry) ?? 9999)
  );

  // CoS Quota calculations
  const definedUsed = cosAllocations.filter(
    (c) => c.cosType === "Defined" && (c.status === "Assigned" || c.status === "Used")
  ).length;
  const undefinedUsed = cosAllocations.filter(
    (c) => c.cosType === "Undefined" && (c.status === "Assigned" || c.status === "Used")
  ).length;
  const totalQuotaCap =
    quotaSettings.definedQuotaTotal + quotaSettings.undefinedQuotaTotal;
  const totalQuotaUsed = definedUsed + undefinedUsed;
  const quotaPct =
    totalQuotaCap > 0 ? Math.min(100, Math.round((totalQuotaUsed / totalQuotaCap) * 100)) : 0;

  // Applications summary
  const pendingApps = applications.filter(
    (a) => !["Approved", "Rejected", "Withdrawn"].includes(a.status)
  );
  const stageCounts = [
    { stage: "Draft", count: applications.filter((a) => a.status === "Draft").length },
    { stage: "Document Review", count: applications.filter((a) => a.status === "Document Review").length },
    { stage: "CoS Assigned", count: applications.filter((a) => a.status === "CoS Assigned").length },
    { stage: "Submitted to UKVI", count: applications.filter((a) => a.status === "Submitted to UKVI").length },
    { stage: "Approved", count: applications.filter((a) => a.status === "Approved").length },
  ];

  // Compliance metrics
  const rtwVerifiedCount = workers.filter((w) => w.rightToWorkVerified).length;
  const rtwRate =
    workers.length > 0 ? Math.round((rtwVerifiedCount / workers.length) * 100) : 0;
  const activeCosCount = cosAllocations.filter((c) =>
    ["Available", "Assigned", "Used"].includes(c.status)
  ).length;
  const annualPayroll = workers.reduce((sum, w) => sum + (Number(w.salaryGbp) || 0), 0);

  // Visa Health Donut Segments
  const statusHealth = useMemo(() => {
    const active = filteredWorkers.filter((w) => w.visaStatus === "Active").length;
    const expiring = filteredWorkers.filter((w) => w.visaStatus === "Expiring Soon").length;
    const expired = filteredWorkers.filter((w) => w.visaStatus === "Expired").length;
    const other = Math.max(0, filteredWorkers.length - active - expiring - expired);
    const total = Math.max(1, filteredWorkers.length);
    return {
      total: filteredWorkers.length,
      items: [
        { label: "Active", count: active, color: "#10b981", pct: Math.round((active / total) * 100) },
        { label: "Expiring Soon", count: expiring, color: "#f59e0b", pct: Math.round((expiring / total) * 100) },
        { label: "Expired", count: expired, color: "#ef4444", pct: Math.round((expired / total) * 100) },
        { label: "Renewal / Other", count: other, color: "#64748b", pct: Math.round((other / total) * 100) },
      ],
    };
  }, [filteredWorkers]);

  // Branch Distribution
  const branchBreakdown = useMemo(() => {
    const counts: Record<string, number> = {};
    filteredWorkers.forEach((w) => {
      counts[w.branch] = (counts[w.branch] || 0) + 1;
    });
    return Object.entries(counts)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5);
  }, [filteredWorkers]);

  const handleSeed = async () => {
    if (!actor) {
      pushToast(
        "error",
        permissionError || syncError || "Account sync is required before loading sample records."
      );
      return;
    }
    setSeeding(true);
    try {
      await seedZkBrothersData(actor);
      pushToast("success", "ZK Brothers sample workforce, CoS, applications & alerts loaded.");
    } catch (err) {
      pushToast("error", getFriendlyErrorMessage(err, "Failed to load sample data."));
    } finally {
      setSeeding(false);
    }
  };

  const handleQuickEmailReminder = async (worker: Worker) => {
    if (!actor) {
      pushToast(
        "error",
        permissionError || syncError || "Account sync is required before sending alerts."
      );
      return;
    }
    if (!permissions.canDispatchAlerts) return;
    setSendingQuickAlertId(worker.id);
    try {
      const token = await getIdToken();
      const days = getDaysUntilExpiry(worker.visaExpiry) ?? 0;
      const threshold =
        days < 0
          ? "expired"
          : days <= 7
            ? "7d"
            : days <= 30
              ? "30d"
              : days <= 60
                ? "60d"
                : "90d";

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
          items: [
            {
              workerId: worker.id,
              workerName: worker.fullName,
              employeeCode: worker.employeeCode,
              email: worker.email,
              visaType: worker.visaType,
              visaNumber: worker.visaNumber,
              cosNumber: worker.cosNumber,
              visaExpiry: worker.visaExpiry,
              daysRemaining: days,
              threshold,
              branch: worker.branch,
              jobTitle: worker.jobTitle,
            },
          ],
        }),
      });
      const json = await res.json();
      const r = json.results?.[0];
      if (!res.ok || !r?.ok) {
        await saveAlertLog({
          workerId: worker.id,
          workerName: worker.fullName,
          recipientEmail: worker.email,
          ccEmail: integrationSettings.brevoComplianceCcEmail || "",
          threshold,
          daysRemaining: days,
          subject: `Visa Expiry Alert: ${worker.fullName}`,
          messagePreview: `Failed dispatch for ${worker.visaExpiry}`,
          channel: "Email",
          status: "Failed",
          messageId: "",
          errorMessage: r?.error || json.error || "Email delivery failed",
          sentBy: actor.uid,
          sentByName: actor.name,
          read: false,
        });
        throw new Error(r?.error || json.error || "Email send failed");
      }

      await saveAlertLog({
        workerId: worker.id,
        workerName: worker.fullName,
        recipientEmail: worker.email,
        ccEmail: integrationSettings.brevoComplianceCcEmail || "",
        threshold,
        daysRemaining: days,
        subject: r.subject,
        messagePreview: `Automated ${threshold} visa expiry reminder dispatched (${days} days).`,
        channel: "Email",
        status: "Sent",
        messageId: r.messageId,
        errorMessage: "",
        sentBy: actor.uid,
        sentByName: actor.name,
        read: false,
      });

      await updateWorker(
        worker.id,
        {
          fullName: worker.fullName,
          remindersSent: {
            ...(worker.remindersSent || {}),
            [threshold]: new Date().toISOString(),
          },
        },
        actor
      ).catch(() => {});

      await writeAuditLog(actor, {
        action: "DISPATCH_ALERT",
        entityType: "Alert",
        entityId: worker.id,
        entityName: worker.fullName,
        details: `Sent ${threshold} expiry alert to ${worker.email}`,
      });

      pushToast("success", `Expiry reminder sent to ${worker.fullName} (${worker.email}).`);
    } catch (err) {
      pushToast(
        "error",
        err instanceof Error ? err.message : "Could not dispatch email alert."
      );
    } finally {
      setSendingQuickAlertId(null);
    }
  };

  // Compute SVG donut stroke offsets
  const donutRadius = 40;
  const donutCircumference = 2 * Math.PI * donutRadius;
  let runningOffset = 0;

  return (
    <div className="space-y-6">
      {/* Header Banner */}
      <div className="flex flex-col gap-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs lg:flex-row lg:items-center lg:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-xl font-bold tracking-tight text-[#1a365d] sm:text-2xl">
              Sponsor Compliance Overview
            </h1>
            <StatusBadge
              label={`Licence ${orgSettings.sponsorLicenceNumber}`}
              tone="gold"
              dot={false}
            />
          </div>
          <p className="mt-1 text-xs text-slate-500 sm:text-sm">
            {orgSettings.legalEntity} · Real-time visa expiry tracking, CoS quotas,
            UKVI applications, and automated alerts.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          {workers.length === 0 && permissions.canSeedDemo && (
            <button
              type="button"
              onClick={() => void handleSeed()}
              disabled={seeding}
              className="inline-flex items-center gap-2 rounded-xl border border-[#d4af37] bg-amber-50 px-3.5 py-2 text-xs font-semibold text-amber-900 transition hover:bg-amber-100 disabled:opacity-60"
            >
              <Sparkles className="h-4 w-4 text-[#b78916]" />
              {seeding ? "Loading Sample Data..." : "Load Sample Data"}
            </button>
          )}
          <Link
            href="/workers"
            className="inline-flex items-center gap-2 rounded-xl bg-[#1a365d] px-4 py-2 text-xs font-semibold text-white shadow-xs transition hover:bg-[#13294b] whitespace-nowrap"
          >
            <Users className="h-4 w-4 text-[#d4af37]" />
            Manage Workers
          </Link>
          <Link
            href="/alerts"
            className="inline-flex items-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 whitespace-nowrap"
          >
            <BellRing className="h-4 w-4 text-[#1a365d]" />
            Expiry Engine
          </Link>
        </div>
      </div>

      {/* Executive KPI Cards (Always Above the Fold) */}
      {syncing && workers.length === 0 ? (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {[1, 2, 3, 4].map((i) => (
            <div
              key={i}
              className="h-32 animate-pulse rounded-2xl border border-slate-200 bg-white p-5"
            >
              <div className="h-3 w-24 rounded bg-slate-200" />
              <div className="mt-4 h-7 w-16 rounded bg-slate-200" />
              <div className="mt-4 h-2.5 w-32 rounded bg-slate-100" />
            </div>
          ))}
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <Link
            href="/workers"
            className="group rounded-2xl border border-slate-200 bg-white p-5 shadow-xs transition hover:border-[#1a365d]/30 hover:shadow-md"
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                Sponsored Workers
              </span>
              <span className="rounded-xl bg-[#1a365d]/10 p-2 text-[#1a365d] transition group-hover:bg-[#1a365d] group-hover:text-white">
                <Users className="h-4.5 w-4.5" />
              </span>
            </div>
            <div className="mt-3 flex items-baseline gap-2">
              <span className="text-3xl font-bold text-slate-900 tabular-nums">
                {workers.length}
              </span>
              <span className="text-xs font-medium text-emerald-600">
                {workers.filter((w) => w.visaStatus === "Active").length} active
              </span>
            </div>
            <div className="mt-2 flex items-center justify-between text-xs text-slate-500">
              <span>Sponsored payroll</span>
              <span className="font-semibold text-slate-700 tabular-nums">
                {formatCurrencyGbp(annualPayroll)}/yr
              </span>
            </div>
          </Link>

          <Link
            href="/workers?expiry=90d"
            className="group rounded-2xl border border-slate-200 bg-white p-5 shadow-xs transition hover:border-rose-300 hover:shadow-md"
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                Visa Expiries (≤90d)
              </span>
              <span className="rounded-xl bg-rose-50 p-2 text-rose-600 transition group-hover:bg-rose-600 group-hover:text-white">
                <Clock className="h-4.5 w-4.5" />
              </span>
            </div>
            <div className="mt-3 flex items-baseline gap-2">
              <span className="text-3xl font-bold text-slate-900 tabular-nums">
                {expiringWithin90.length}
              </span>
              <span className="text-xs font-semibold text-rose-600 tabular-nums">
                {buckets.expired.length + buckets["7d"].length} critical (≤7d)
              </span>
            </div>
            <div className="mt-2 flex items-center justify-between text-xs text-slate-500">
              <span>Alerts logged</span>
              <span className="font-semibold text-slate-700 tabular-nums">
                {alerts.filter((a) => a.status === "Sent").length} sent
              </span>
            </div>
          </Link>

          <Link
            href="/cos"
            className="group rounded-2xl border border-slate-200 bg-white p-5 shadow-xs transition hover:border-amber-300 hover:shadow-md"
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                Active CoS &amp; Quota
              </span>
              <span className="rounded-xl bg-amber-50 p-2 text-[#b78916] transition group-hover:bg-[#d4af37] group-hover:text-white">
                <Award className="h-4.5 w-4.5" />
              </span>
            </div>
            <div className="mt-3 flex items-baseline gap-2">
              <span className="text-3xl font-bold text-slate-900 tabular-nums">
                {activeCosCount}
              </span>
              <span className="text-xs font-medium text-slate-600 tabular-nums">
                active · {totalQuotaUsed}/{totalQuotaCap} used
              </span>
            </div>
            <div className="mt-3 h-2 w-full overflow-hidden rounded-full bg-slate-100">
              <div
                className="h-full rounded-full bg-gradient-to-r from-[#1a365d] to-[#d4af37] transition-all"
                style={{ width: `${quotaPct}%` }}
              />
            </div>
          </Link>

          <Link
            href="/applications"
            className="group rounded-2xl border border-slate-200 bg-white p-5 shadow-xs transition hover:border-sky-300 hover:shadow-md"
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                Pending Applications
              </span>
              <span className="rounded-xl bg-sky-50 p-2 text-sky-600 transition group-hover:bg-sky-600 group-hover:text-white">
                <FileCheck2 className="h-4.5 w-4.5" />
              </span>
            </div>
            <div className="mt-3 flex items-baseline gap-2">
              <span className="text-3xl font-bold text-slate-900 tabular-nums">
                {pendingApps.length}
              </span>
              <span className="text-xs font-medium text-sky-700 tabular-nums">
                {applications.filter((a) => a.status === "Submitted to UKVI").length} at UKVI
              </span>
            </div>
            <div className="mt-2 flex items-center justify-between text-xs text-slate-500">
              <span>Right-to-Work compliance</span>
              <span className="font-semibold text-emerald-700 tabular-nums">
                {rtwRate}% verified
              </span>
            </div>
          </Link>
        </div>
      )}

      {/* Compact Dismissible Workspace Prompt (Only when empty) */}
      {!syncing && workers.length === 0 && !onboardingDismissed && (
        <div className="flex flex-col gap-3 rounded-2xl border border-dashed border-[#1a365d]/30 bg-white px-5 py-4 shadow-xs sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-3">
            <div className="rounded-xl bg-[#1a365d]/10 p-2.5 text-[#1a365d]">
              <Database className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-slate-900">
                No Sponsored Workers Yet
              </h2>
              <p className="text-xs text-slate-500">
                Add your first worker under Workers{permissions.canSeedDemo ? " or load ZK Brothers sample data to preview analytics" : ""}.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <Link
              href="/workers?action=new"
              className="rounded-xl bg-[#1a365d] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#13294b]"
            >
              Add First Worker
            </Link>
            <button
              type="button"
              onClick={() => setOnboardingDismissed(true)}
              className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
              aria-label="Dismiss onboarding tip"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}

      {/* Main Analytics Grid */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        {/* Visa Expiry Tracking Timeline (90/60/30/7 Days) */}
        <section className="rounded-2xl border border-slate-200 bg-white shadow-xs xl:col-span-7">
          <div className="flex flex-col gap-2 border-b border-slate-200 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Visa Expiry Tracking (90 / 60 / 30 / 7 Days)
              </h2>
              <p className="text-xs text-slate-500">
                Click any window below to filter workers or dispatch an instant email reminder
              </p>
            </div>
            <Link
              href="/workers"
              className="inline-flex shrink-0 items-center gap-1 text-xs font-semibold text-[#1a365d] hover:underline whitespace-nowrap"
            >
              View All Workers
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>

          {/* Clickable Bucket Pills */}
          <div className="grid grid-cols-2 gap-2.5 border-b border-slate-100 bg-slate-50/70 p-4 sm:grid-cols-5">
            {[
              { key: "expired", label: "Expired", count: buckets.expired.length, tone: "border-rose-200 bg-rose-50 text-rose-800 hover:border-rose-400" },
              { key: "7d", label: "≤ 7 Days", count: buckets["7d"].length, tone: "border-rose-200 bg-rose-50/70 text-rose-700 hover:border-rose-400" },
              { key: "30d", label: "≤ 30 Days", count: buckets["30d"].length, tone: "border-orange-200 bg-orange-50 text-orange-800 hover:border-orange-400" },
              { key: "60d", label: "≤ 60 Days", count: buckets["60d"].length, tone: "border-amber-200 bg-amber-50 text-amber-800 hover:border-amber-400" },
              { key: "90d", label: "≤ 90 Days", count: buckets["90d"].length, tone: "border-sky-200 bg-sky-50 text-sky-800 hover:border-sky-400" },
            ].map((b) => (
              <Link
                key={b.key}
                href={`/workers?expiry=${b.key}`}
                className={`rounded-xl border px-3 py-2 text-center transition ${b.tone}`}
              >
                <div className="text-lg font-bold tabular-nums">{b.count}</div>
                <div className="text-[11px] font-medium">{b.label}</div>
              </Link>
            ))}
          </div>

          <div className="divide-y divide-slate-100">
            {expiringWithin90.length === 0 ? (
              <div className="flex flex-col items-center justify-center px-6 py-10 text-center">
                <CheckCircle2 className="h-9 w-9 text-emerald-500" />
                <p className="mt-2 text-sm font-medium text-slate-800">
                  No visas expiring within the next 90 days
                </p>
                <p className="text-xs text-slate-500">
                  All active sponsored workers have valid leave beyond 90 days.
                </p>
              </div>
            ) : (
              expiringWithin90.slice(0, 6).map((w) => {
                const days = getDaysUntilExpiry(w.visaExpiry) ?? 0;
                const badgeLabel =
                  days < 0
                    ? `Expired ${Math.abs(days)}d ago`
                    : days === 0
                      ? "Expires Today"
                      : `${days}d left`;
                const badgeTone =
                  days <= 7 ? "rose" : days <= 60 ? "amber" : "sky";
                return (
                  <div
                    key={w.id}
                    className="flex flex-col gap-3 px-5 py-3.5 transition hover:bg-slate-50/70 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold text-sm text-slate-900">
                          {w.fullName}
                        </span>
                        <span className="font-mono text-[11px] text-slate-500">
                          {w.employeeCode}
                        </span>
                        <StatusBadge label={badgeLabel} tone={badgeTone} />
                      </div>
                      <p className="mt-0.5 text-xs text-slate-500 truncate">
                        {w.jobTitle} · {w.branch} · Expiry:{" "}
                        <strong className="text-slate-700">
                          {formatDate(w.visaExpiry)}
                        </strong>
                      </p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      {permissions.canDispatchAlerts && (
                        <button
                          type="button"
                          onClick={() => void handleQuickEmailReminder(w)}
                          disabled={sendingQuickAlertId === w.id}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-[#1a365d] transition hover:border-[#1a365d]/40 hover:bg-slate-50 disabled:opacity-50"
                        >
                          <Mail className="h-3.5 w-3.5 text-[#d4af37]" />
                          {sendingQuickAlertId === w.id ? "Sending..." : "Remind"}
                        </button>
                      )}
                      <Link
                        href={`/workers?focus=${w.id}`}
                        className="rounded-lg bg-slate-100 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-200"
                      >
                        Profile
                      </Link>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </section>

        {/* Right Column: CoS Quotas & Application Pipeline */}
        <div className="space-y-6 xl:col-span-5">
          {/* Worker Quotas Card */}
          <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <h2 className="text-base font-semibold text-slate-900">
                  Worker CoS Allocation Quotas
                </h2>
                <p className="text-xs text-slate-500">
                  Allocation Year {quotaSettings.allocationYear} · Licence valid until{" "}
                  {formatDate(quotaSettings.licenceExpiryDate)}
                </p>
              </div>
              <Link
                href="/cos"
                className="shrink-0 whitespace-nowrap text-xs font-semibold text-[#1a365d] hover:underline"
              >
                Manage CoS
              </Link>
            </div>

            <div className="mt-5 space-y-4">
              <div>
                <div className="mb-1.5 flex items-center justify-between text-xs">
                  <span className="font-medium text-slate-700">
                    Defined CoS (Out-of-country)
                  </span>
                  <span className="font-semibold text-slate-900 tabular-nums">
                    {definedUsed} / {quotaSettings.definedQuotaTotal} used
                  </span>
                </div>
                <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-100">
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

              <div>
                <div className="mb-1.5 flex items-center justify-between text-xs">
                  <span className="font-medium text-slate-700">
                    Undefined CoS (In-country / Extensions)
                  </span>
                  <span className="font-semibold text-slate-900 tabular-nums">
                    {undefinedUsed} / {quotaSettings.undefinedQuotaTotal} used
                  </span>
                </div>
                <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-100">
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

              <div className="grid grid-cols-3 gap-2 pt-2 text-center">
                <div className="rounded-xl bg-slate-50 p-2.5 border border-slate-100">
                  <div className="text-sm font-bold text-slate-900 tabular-nums">
                    {cosAllocations.filter((c) => c.status === "Available").length}
                  </div>
                  <div className="text-[11px] text-slate-500">Available</div>
                </div>
                <div className="rounded-xl bg-slate-50 p-2.5 border border-slate-100">
                  <div className="text-sm font-bold text-slate-900 tabular-nums">
                    {cosAllocations.filter((c) => c.status === "Assigned").length}
                  </div>
                  <div className="text-[11px] text-slate-500">Assigned</div>
                </div>
                <div className="rounded-xl bg-slate-50 p-2.5 border border-slate-100">
                  <div className="text-sm font-bold text-slate-900 tabular-nums">
                    {cosAllocations.filter((c) => c.status === "Draft").length}
                  </div>
                  <div className="text-[11px] text-slate-500">Draft Requests</div>
                </div>
              </div>
            </div>
          </section>

          {/* Pending Applications Summary */}
          <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-base font-semibold text-slate-900">
                Application Approval Pipeline
              </h2>
              <Link
                href="/applications"
                className="shrink-0 whitespace-nowrap text-xs font-semibold text-[#1a365d] hover:underline"
              >
                Review Queue
              </Link>
            </div>
            <div className="mt-4 space-y-2.5">
              {stageCounts.map((item) => {
                const maxVal = Math.max(1, applications.length);
                const widthPct = Math.round((item.count / maxVal) * 100);
                return (
                  <div key={item.stage} className="space-y-1">
                    <div className="flex justify-between text-xs">
                      <span className="font-medium text-slate-700">{item.stage}</span>
                      <span className="font-semibold text-slate-900 tabular-nums">
                        {item.count}
                      </span>
                    </div>
                    <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100">
                      <div
                        className="h-full rounded-full bg-[#1a365d]/80 transition-all"
                        style={{ width: `${widthPct}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        </div>
      </div>

      {/* Workforce Analytics Row: Visa Health Donut & Branch Distribution */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs lg:col-span-6">
          <h2 className="text-base font-semibold text-slate-900">
            Workforce Visa Health Breakdown
          </h2>
          <p className="text-xs text-slate-500">
            Real-time compliance distribution across active sponsored workers
          </p>

          <div className="mt-5 flex flex-col items-center gap-6 sm:flex-row">
            <div className="relative h-32 w-32 shrink-0">
              <svg viewBox="0 0 100 100" className="h-full w-full -rotate-90">
                <circle
                  cx="50"
                  cy="50"
                  r={donutRadius}
                  fill="none"
                  stroke="#f1f5f9"
                  strokeWidth="12"
                />
                {statusHealth.total > 0 &&
                  statusHealth.items.map((seg) => {
                    if (seg.count === 0) return null;
                    const len = (seg.count / statusHealth.total) * donutCircumference;
                    const offset = runningOffset;
                    runningOffset += len;
                    return (
                      <circle
                        key={seg.label}
                        cx="50"
                        cy="50"
                        r={donutRadius}
                        fill="none"
                        stroke={seg.color}
                        strokeWidth="12"
                        strokeDasharray={`${len} ${donutCircumference}`}
                        strokeDashoffset={-offset}
                      />
                    );
                  })}
              </svg>
              <div className="absolute inset-0 flex flex-col items-center justify-center">
                <span className="text-xl font-bold text-slate-900 tabular-nums">
                  {statusHealth.total}
                </span>
                <span className="text-[10px] font-medium uppercase text-slate-500">
                  Workers
                </span>
              </div>
            </div>

            <div className="grid w-full grid-cols-2 gap-2.5 text-xs">
              {statusHealth.items.map((seg) => (
                <div
                  key={seg.label}
                  className="flex items-center justify-between rounded-xl border border-slate-100 bg-slate-50 px-3 py-2"
                >
                  <span className="flex items-center gap-2 font-medium text-slate-700">
                    <span
                      className="h-2.5 w-2.5 rounded-full"
                      style={{ backgroundColor: seg.color }}
                    />
                    {seg.label}
                  </span>
                  <span className="font-bold text-slate-900 tabular-nums">
                    {seg.count}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </section>

        <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs lg:col-span-6">
          <h2 className="text-base font-semibold text-slate-900">
            Workforce by Branch Location
          </h2>
          <p className="text-xs text-slate-500">
            Distribution of sponsored personnel across ZK Brothers worksites
          </p>

          <div className="mt-4 space-y-3">
            {branchBreakdown.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-200 p-6 text-center text-xs text-slate-400">
                Branch statistics appear automatically as workers are added.
              </div>
            ) : (
              branchBreakdown.map(([branch, count]) => {
                const maxBranch = Math.max(1, branchBreakdown[0][1]);
                const pct = Math.round((count / maxBranch) * 100);
                return (
                  <div key={branch} className="space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-medium text-slate-700 truncate">{branch}</span>
                      <span className="font-bold text-[#1a365d] tabular-nums">
                        {count}
                      </span>
                    </div>
                    <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100">
                      <div
                        className="h-full rounded-full bg-gradient-to-r from-[#1a365d] to-[#2b4c7e]"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </section>
      </div>

      {/* Bottom Grid: Recent Activities + Business & Vault Summary */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Recent Activities */}
        <section className="rounded-2xl border border-slate-200 bg-white shadow-xs lg:col-span-7">
          <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
            <div className="flex items-center gap-2">
              <Activity className="h-4.5 w-4.5 text-[#1a365d]" />
              <h2 className="text-base font-semibold text-slate-900">
                Recent Compliance Activities
              </h2>
            </div>
            <Link
              href="/settings?tab=audit"
              className="text-xs font-semibold text-[#1a365d] hover:underline"
            >
              Full Audit Log
            </Link>
          </div>
          <div className="divide-y divide-slate-100">
            {auditLogs.length === 0 ? (
              <div className="px-5 py-8 text-center text-xs text-slate-500">
                Audit activity events will stream here in real time as actions occur.
              </div>
            ) : (
              auditLogs.slice(0, 7).map((log) => (
                <div
                  key={log.id}
                  className="flex flex-col gap-1 px-5 py-3 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <StatusBadge label={log.action} dot={false} className="text-[10px]" />
                      <span className="text-xs font-semibold text-slate-800 truncate">
                        {log.entityName}
                      </span>
                    </div>
                    <p className="mt-0.5 text-xs text-slate-500 truncate">
                      {log.details} — <span className="font-medium">{log.actorName}</span>
                    </p>
                  </div>
                  <span className="shrink-0 text-[11px] text-slate-400 tabular-nums">
                    {formatDateTime(log.createdAt)}
                  </span>
                </div>
              ))
            )}
          </div>
        </section>

        {/* ZK Brothers Business & Document Vault Card */}
        <section className="space-y-4 lg:col-span-5">
          <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <FileText className="h-4.5 w-4.5 text-[#1a365d]" />
                <h2 className="text-base font-semibold text-slate-900">
                  Document Vault Status
                </h2>
              </div>
              <span className="text-xs font-semibold text-slate-600 tabular-nums">
                {documents.length} files stored
              </span>
            </div>
            <div className="mt-4 grid grid-cols-2 gap-3 text-xs">
              <div className="rounded-xl border border-slate-100 bg-slate-50 p-3">
                <div className="text-slate-500">Verified Docs</div>
                <div className="mt-1 text-lg font-bold text-emerald-700 tabular-nums">
                  {documents.filter((d) => d.verified).length}
                </div>
              </div>
              <div className="rounded-xl border border-slate-100 bg-slate-50 p-3">
                <div className="text-slate-500">Pending Review</div>
                <div className="mt-1 text-lg font-bold text-amber-700 tabular-nums">
                  {documents.filter((d) => !d.verified).length}
                </div>
              </div>
            </div>
            {!integrationSettings.cloudinaryCloudName && (
              <div className="mt-3 flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
                <span>
                  Configure Document Storage in{" "}
                  <Link href="/settings?tab=integrations" className="font-semibold underline">
                    Settings → System Config
                  </Link>{" "}
                  to enable direct document uploads.
                </span>
              </div>
            )}
          </div>

          <div className="rounded-2xl bg-[#1a365d] p-5 text-white shadow-xs">
            <div className="flex items-center gap-3">
              <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-white p-1">
                <img
                  src={ZK_BRAND.logoPath}
                  alt="ZK Brothers"
                  className="h-full w-full object-contain"
                />
              </div>
              <div>
                <h3 className="text-sm font-bold text-white">
                  {orgSettings.legalEntity}
                </h3>
                <p className="text-xs text-[#f6e05e]">
                  Authorising Officer: {orgSettings.authorisingOfficer}
                </p>
              </div>
            </div>
            <div className="mt-4 space-y-2 text-xs text-slate-200">
              <div className="flex items-start gap-2">
                <Building2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#d4af37]" />
                <span>{orgSettings.ukAddress}</span>
              </div>
              <div className="flex items-center gap-2">
                <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-[#d4af37]" />
                <span>{orgSettings.intlAddress}</span>
              </div>
              <div className="pt-1 flex flex-wrap items-center gap-4">
                <a
                  href={orgSettings.website}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 font-semibold text-[#f6e05e] hover:underline"
                >
                  <Globe className="h-3.5 w-3.5" />
                  zkbrothers.uk
                  <ExternalLink className="h-3 w-3" />
                </a>
                <span>{orgSettings.contactPhone}</span>
              </div>
            </div>
          </div>
        </section>
      </div>

      <ToastStack
        toasts={toasts}
        onDismiss={(id) => setToasts((p) => p.filter((t) => t.id !== id))}
      />
    </div>
  );
}
