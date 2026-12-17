"use client";

import { useEffect, useMemo, useState } from "react";
import {
  CheckCircle2,
  Copy,
  Download,
  Edit3,
  Eye,
  FilePlus2,
  Filter,
  Plus,
  RotateCcw,
  Trash2,
  Users,
  XCircle,
} from "lucide-react";
import { useAuth } from "@/context/AuthContext";
import { useData } from "@/context/DataContext";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { StatusBadge } from "@/components/ui/Badge";
import { Pagination } from "@/components/ui/Pagination";
import { SortHeader } from "@/components/ui/SortHeader";
import { ToastStack, type ToastMessage } from "@/components/ui/Toast";
import { WorkerFormModal } from "./WorkerFormModal";
import { WorkerProfileDrawer } from "./WorkerProfileDrawer";
import { BRANCHES, VISA_TYPES } from "@/lib/constants";
import {
  createWorker,
  deleteWorker,
  updateWorker,
} from "@/lib/firebase/firestore-service";
import {
  formatCurrencyGbp,
  formatDate,
  getDaysUntilExpiry,
  getExpiryBucket,
  getFriendlyErrorMessage,
} from "@/lib/utils";
import type { Worker } from "@/types";

export function WorkersView() {
  const { actor, permissions, permissionError } = useAuth();
  const { workers, documents, cosAllocations, syncing, syncError, globalSearch } = useData();

  const [localSearch, setLocalSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("All");
  const [visaTypeFilter, setVisaTypeFilter] = useState("All");
  const [branchFilter, setBranchFilter] = useState("All");
  const [expiryFilter, setExpiryFilter] = useState("All");
  const [rtwFilter, setRtwFilter] = useState("All");
  const [sortField, setSortField] = useState<string>("visaExpiry");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("asc");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  const [formOpen, setFormOpen] = useState(false);
  const [editingWorker, setEditingWorker] = useState<Worker | null>(null);
  const [selectedWorkerId, setSelectedWorkerId] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Worker | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  const pushToast = (type: "success" | "error", text: string) => {
    const id = Date.now() + Math.random();
    setToasts((p) => [...p, { id, type, text }]);
    setTimeout(() => setToasts((p) => p.filter((t) => t.id !== id)), 4500);
  };

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const focus = params.get("focus");
    const expiry = params.get("expiry");
    const status = params.get("status");
    const action = params.get("action");
    if (focus) setSelectedWorkerId(focus);
    if (expiry && ["expired", "7d", "30d", "60d", "90d", "safe"].includes(expiry)) {
      setExpiryFilter(expiry);
    }
    if (status) setStatusFilter(status);
    if (action === "new" && permissions.canCreateEditWorkers) {
      setEditingWorker(null);
      setFormOpen(true);
    }
  }, [permissions.canCreateEditWorkers]);

  const selectedWorker = useMemo(
    () => workers.find((w) => w.id === selectedWorkerId) || null,
    [workers, selectedWorkerId]
  );

  const docCountByWorker = useMemo(() => {
    const map: Record<string, number> = {};
    documents.forEach((d) => {
      map[d.workerId] = (map[d.workerId] || 0) + 1;
    });
    return map;
  }, [documents]);

  const counts = useMemo(() => {
    let active = 0;
    let expiring30 = 0;
    let expired = 0;
    let rtwPending = 0;
    workers.forEach((w) => {
      if (w.visaStatus === "Active") active++;
      const d = getDaysUntilExpiry(w.visaExpiry);
      if (d !== null && d < 0) expired++;
      else if (d !== null && d <= 30) expiring30++;
      if (!w.rightToWorkVerified) rtwPending++;
    });
    return { total: workers.length, active, expiring30, expired, rtwPending };
  }, [workers]);

  const hasActiveFilters =
    Boolean(localSearch) ||
    statusFilter !== "All" ||
    visaTypeFilter !== "All" ||
    branchFilter !== "All" ||
    expiryFilter !== "All" ||
    rtwFilter !== "All";

  const resetFilters = () => {
    setLocalSearch("");
    setStatusFilter("All");
    setVisaTypeFilter("All");
    setBranchFilter("All");
    setExpiryFilter("All");
    setRtwFilter("All");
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
    return workers
      .filter((w) => {
        if (q) {
          const hay = [
            w.fullName,
            w.employeeCode,
            w.email,
            w.passportNumber,
            w.visaNumber,
            w.cosNumber,
            w.jobTitle,
            w.branch,
            w.nationality,
          ]
            .join(" ")
            .toLowerCase();
          if (!hay.includes(q)) return false;
        }
        if (statusFilter !== "All" && w.visaStatus !== statusFilter) return false;
        if (visaTypeFilter !== "All" && w.visaType !== visaTypeFilter) return false;
        if (branchFilter !== "All" && w.branch !== branchFilter) return false;
        if (rtwFilter === "Verified" && !w.rightToWorkVerified) return false;
        if (rtwFilter === "Pending" && w.rightToWorkVerified) return false;

        if (expiryFilter !== "All") {
          const days = getDaysUntilExpiry(w.visaExpiry);
          if (expiryFilter === "expired" && (days === null || days >= 0)) return false;
          if (expiryFilter === "7d" && (days === null || days < 0 || days > 7)) return false;
          if (expiryFilter === "30d" && (days === null || days < 0 || days > 30)) return false;
          if (expiryFilter === "60d" && (days === null || days < 0 || days > 60)) return false;
          if (expiryFilter === "90d" && (days === null || days < 0 || days > 90)) return false;
          if (expiryFilter === "safe" && (days === null || days <= 90)) return false;
        }
        return true;
      })
      .sort((a, b) => {
        const dir = sortDir === "asc" ? 1 : -1;
        switch (sortField) {
          case "fullName":
            return a.fullName.localeCompare(b.fullName) * dir;
          case "employeeCode":
            return a.employeeCode.localeCompare(b.employeeCode) * dir;
          case "salaryGbp":
            return (a.salaryGbp - b.salaryGbp) * dir;
          case "visaStatus":
            return a.visaStatus.localeCompare(b.visaStatus) * dir;
          case "visaExpiry":
          default:
            return (a.visaExpiry || "").localeCompare(b.visaExpiry || "") * dir;
        }
      });
  }, [
    workers,
    localSearch,
    globalSearch,
    statusFilter,
    visaTypeFilter,
    branchFilter,
    rtwFilter,
    expiryFilter,
    sortField,
    sortDir,
  ]);

  const paginated = useMemo(() => {
    const start = (page - 1) * pageSize;
    return filtered.slice(start, start + pageSize);
  }, [filtered, page, pageSize]);

  const handleSaveWorker = async (
    values: Omit<Worker, "id" | "createdAt" | "updatedAt" | "createdBy" | "remindersSent">
  ) => {
    if (!actor) {
      throw new Error(
        permissionError ||
          syncError ||
          "Your account permissions are not synced yet. Click Retry Sync above or sign in again."
      );
    }
    try {
      if (editingWorker) {
        await updateWorker(editingWorker.id, values, actor);
        pushToast("success", `Updated ${values.fullName}.`);
      } else {
        await createWorker(values, actor);
        if (hasActiveFilters) {
          resetFilters();
        } else {
          setPage(1);
        }
        pushToast("success", `Added sponsored worker ${values.fullName}.`);
      }
    } catch (err) {
      throw new Error(getFriendlyErrorMessage(err, "Failed to save worker."));
    }
  };

  const confirmDelete = async () => {
    if (!actor) {
      pushToast(
        "error",
        permissionError || syncError || "Account sync is required before deleting workers."
      );
      return;
    }
    if (!permissions.canDeleteWorkers || !deleteTarget) return;
    setDeleting(true);
    try {
      await deleteWorker(deleteTarget.id, deleteTarget.fullName, actor);
      pushToast(
        "success",
        `Deleted worker ${deleteTarget.fullName} and cleaned linked records.`
      );
      setDeleteTarget(null);
    } catch (err) {
      pushToast("error", getFriendlyErrorMessage(err, "Delete failed."));
    } finally {
      setDeleting(false);
    }
  };

  const handleExportCsv = () => {
    const headers = [
      "Code",
      "Full Name",
      "Email",
      "Nationality",
      "Job Title",
      "SOC",
      "Branch",
      "Visa Route",
      "Visa Expiry",
      "CoS #",
      "Salary (GBP)",
      "RTW Verified",
      "Status",
    ];
    const escape = (v: unknown) =>
      `"${String(v ?? "").replace(/"/g, '""')}"`;
    const rows = filtered.map((w) =>
      [
        w.employeeCode,
        w.fullName,
        w.email,
        w.nationality,
        w.jobTitle,
        w.socCode,
        w.branch,
        w.visaType,
        w.visaExpiry,
        w.cosNumber,
        w.salaryGbp,
        w.rightToWorkVerified ? "Yes" : "No",
        w.visaStatus,
      ]
        .map(escape)
        .join(",")
    );
    const csv = [headers.map(escape).join(","), ...rows].join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `sponsorpro-workers-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    pushToast("success", `Exported ${filtered.length} worker records to CSV.`);
  };

  return (
    <div className="space-y-5">
      {/* Page Header */}
      <div className="flex flex-col gap-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-xs sm:p-5 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-[#1a365d] sm:text-2xl">
            Sponsored Workers Directory
          </h1>
          <p className="mt-1 text-xs text-slate-500 sm:text-sm">
            Manage worker profiles, visa validity, Right-to-Work checks, and
            compliance document vaults.
          </p>
        </div>
        <div className="grid w-full grid-cols-2 gap-2.5 sm:flex sm:w-auto sm:items-center sm:gap-2.5 shrink-0">
          <button
            type="button"
            onClick={handleExportCsv}
            disabled={filtered.length === 0}
            className="inline-flex h-10 items-center justify-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap"
          >
            <Download className="h-3.5 w-3.5 shrink-0 text-[#1a365d]" />
            Export CSV
          </button>
          {permissions.canCreateEditWorkers && (
            <button
              type="button"
              onClick={() => {
                setEditingWorker(null);
                setFormOpen(true);
              }}
              className="inline-flex h-10 items-center justify-center gap-1.5 rounded-xl bg-[#1a365d] px-3.5 text-xs font-semibold text-white shadow-xs transition hover:bg-[#13294b] whitespace-nowrap sm:px-4 sm:text-sm"
            >
              <Plus className="h-4 w-4 shrink-0 text-[#d4af37]" />
              <span>
                Add <span className="hidden sm:inline">Sponsored </span>Worker
              </span>
            </button>
          )}
        </div>
      </div>

      {/* Quick Segment Filter Bar */}
      <div className="rounded-2xl border border-slate-200 bg-white p-1.5 shadow-xs">
        <div className="grid grid-cols-2 gap-1.5 sm:flex sm:flex-wrap sm:items-center">
          {[
            {
              label: `All (${counts.total})`,
              active: !hasActiveFilters,
              onClick: resetFilters,
              spanMobile: true,
            },
            {
              label: `Active (${counts.active})`,
              active: statusFilter === "Active" && expiryFilter === "All",
              onClick: () => {
                resetFilters();
                setStatusFilter("Active");
              },
              spanMobile: false,
            },
            {
              label: `Expiring ≤30d (${counts.expiring30})`,
              active: expiryFilter === "30d",
              onClick: () => {
                resetFilters();
                setExpiryFilter("30d");
              },
              spanMobile: false,
            },
            {
              label: `Expired (${counts.expired})`,
              active: expiryFilter === "expired",
              onClick: () => {
                resetFilters();
                setExpiryFilter("expired");
              },
              spanMobile: false,
            },
            {
              label: `RTW Pending (${counts.rtwPending})`,
              active: rtwFilter === "Pending",
              onClick: () => {
                resetFilters();
                setRtwFilter("Pending");
              },
              spanMobile: false,
            },
          ].map((chip) => (
            <button
              key={chip.label}
              type="button"
              onClick={chip.onClick}
              className={`inline-flex h-9 items-center justify-center rounded-xl px-3 text-xs font-semibold transition whitespace-nowrap tabular-nums ${
                chip.spanMobile ? "col-span-2 sm:col-span-1" : ""
              } ${
                chip.active
                  ? "bg-[#1a365d] text-white shadow-xs"
                  : "bg-slate-50 text-slate-600 hover:bg-slate-100 hover:text-slate-900 sm:bg-transparent"
              }`}
            >
              {chip.label}
            </button>
          ))}

          {hasActiveFilters && (
            <button
              type="button"
              onClick={resetFilters}
              className="col-span-2 inline-flex h-9 items-center justify-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-3 text-xs font-semibold text-rose-700 hover:bg-rose-100 whitespace-nowrap sm:col-span-1 sm:ml-auto"
            >
              <RotateCcw className="h-3 w-3 shrink-0" />
              Reset Filters
            </button>
          )}
        </div>
      </div>

      {/* Filters Toolbar */}
      <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs space-y-3">
        <div className="flex items-center gap-2 text-xs font-semibold text-slate-700">
          <Filter className="h-3.5 w-3.5 text-[#1a365d]" />
          Search &amp; Advanced Filters
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-6">
          <input
            type="search"
            value={localSearch}
            onChange={(e) => {
              setLocalSearch(e.target.value);
              setPage(1);
            }}
            placeholder="Filter name, passport, CoS..."
            className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs focus:border-[#1a365d] focus:bg-white focus:outline-none"
          />
          <select
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value);
              setPage(1);
            }}
            className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs focus:border-[#1a365d] focus:outline-none"
          >
            <option value="All">All Visa Statuses</option>
            <option value="Active">Active</option>
            <option value="Expiring Soon">Expiring Soon</option>
            <option value="Expired">Expired</option>
            <option value="Pending Renewal">Pending Renewal</option>
            <option value="Suspended">Suspended</option>
          </select>
          <select
            value={expiryFilter}
            onChange={(e) => {
              setExpiryFilter(e.target.value);
              setPage(1);
            }}
            className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs focus:border-[#1a365d] focus:outline-none"
          >
            <option value="All">All Expiry Windows</option>
            <option value="expired">Expired</option>
            <option value="7d">Critical (≤ 7 Days)</option>
            <option value="30d">High (≤ 30 Days)</option>
            <option value="60d">Medium (≤ 60 Days)</option>
            <option value="90d">Upcoming (≤ 90 Days)</option>
            <option value="safe">Valid (&gt; 90 Days)</option>
          </select>
          <select
            value={visaTypeFilter}
            onChange={(e) => {
              setVisaTypeFilter(e.target.value);
              setPage(1);
            }}
            className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs focus:border-[#1a365d] focus:outline-none"
          >
            <option value="All">All Visa Routes</option>
            {VISA_TYPES.map((vt) => (
              <option key={vt} value={vt}>
                {vt}
              </option>
            ))}
          </select>
          <select
            value={branchFilter}
            onChange={(e) => {
              setBranchFilter(e.target.value);
              setPage(1);
            }}
            className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs focus:border-[#1a365d] focus:outline-none"
          >
            <option value="All">All Branches</option>
            {BRANCHES.map((b) => (
              <option key={b} value={b}>
                {b}
              </option>
            ))}
          </select>
          <select
            value={rtwFilter}
            onChange={(e) => {
              setRtwFilter(e.target.value);
              setPage(1);
            }}
            className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs focus:border-[#1a365d] focus:outline-none"
          >
            <option value="All">RTW Check: All</option>
            <option value="Verified">RTW Verified</option>
            <option value="Pending">RTW Pending</option>
          </select>
        </div>
      </div>

      {/* Table (Desktop/Tablet) + Adaptive Cards (Mobile) */}
      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
        {syncing && workers.length === 0 ? (
          <div className="space-y-3 p-6">
            {[1, 2, 3, 4].map((i) => (
              <div key={i} className="h-12 animate-pulse rounded-xl bg-slate-100" />
            ))}
          </div>
        ) : paginated.length === 0 ? (
          <div className="flex flex-col items-center justify-center p-12 text-center">
            <Users className="h-10 w-10 text-slate-300" />
            <p className="mt-3 text-sm font-semibold text-slate-800">
              No workers match your current filters
            </p>
            <p className="mt-1 text-xs text-slate-500">
              Clear your filters or add a new sponsored worker to get started.
            </p>
            {hasActiveFilters && (
              <button
                type="button"
                onClick={resetFilters}
                className="mt-3 rounded-xl border border-slate-300 px-3.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Reset Filters
              </button>
            )}
          </div>
        ) : (
          <>
            {/* Desktop Table */}
            <div className="hidden overflow-x-auto md:block">
              <table className="w-full border-collapse text-left text-xs">
                <thead className="border-b border-slate-200 bg-slate-50/90">
                  <tr>
                    <th className="px-4 py-3">
                      <SortHeader label="Worker" field="fullName" sortField={sortField} sortDir={sortDir} onSort={handleSort} />
                    </th>
                    <th className="px-4 py-3">
                      <SortHeader label="Code" field="employeeCode" sortField={sortField} sortDir={sortDir} onSort={handleSort} />
                    </th>
                    <th className="px-4 py-3 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                      Role &amp; CoS
                    </th>
                    <th className="px-4 py-3">
                      <SortHeader label="Visa Expiry" field="visaExpiry" sortField={sortField} sortDir={sortDir} onSort={handleSort} />
                    </th>
                    <th className="px-4 py-3">
                      <SortHeader label="Salary" field="salaryGbp" sortField={sortField} sortDir={sortDir} onSort={handleSort} />
                    </th>
                    <th className="px-4 py-3">
                      <SortHeader label="Status" field="visaStatus" sortField={sortField} sortDir={sortDir} onSort={handleSort} />
                    </th>
                    <th className="px-4 py-3 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                      Docs / RTW
                    </th>
                    <th className="px-4 py-3 text-right text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                      Actions
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {paginated.map((w) => {
                    const days = getDaysUntilExpiry(w.visaExpiry);
                    const bucket = getExpiryBucket(w.visaExpiry);
                    const passportDays = getDaysUntilExpiry(w.passportExpiry);
                    const docCount = docCountByWorker[w.id] || 0;
                    return (
                      <tr key={w.id} className="group transition hover:bg-slate-50/80">
                        <td className="px-4 py-3.5">
                          <button
                            type="button"
                            onClick={() => setSelectedWorkerId(w.id)}
                            className="text-left font-semibold text-slate-900 hover:text-[#1a365d] hover:underline"
                          >
                            {w.fullName}
                          </button>
                          <div className="flex items-center gap-1.5 text-[11px] text-slate-500">
                            <span>
                              {w.nationality} · {w.email}
                            </span>
                            <button
                              type="button"
                              onClick={async () => {
                                await navigator.clipboard.writeText(w.email);
                                pushToast("success", `Copied ${w.email}`);
                              }}
                              className="opacity-0 transition group-hover:opacity-100 text-slate-400 hover:text-[#1a365d]"
                              title="Copy email"
                              aria-label={`Copy email for ${w.fullName}`}
                            >
                              <Copy className="h-3 w-3" />
                            </button>
                          </div>
                        </td>
                        <td className="px-4 py-3.5 font-mono text-xs font-medium text-slate-700">
                          {w.employeeCode}
                        </td>
                        <td className="px-4 py-3.5">
                          <div className="font-medium text-slate-800">{w.jobTitle}</div>
                          <div className="text-[11px] text-slate-500">
                            SOC {w.socCode} · CoS:{" "}
                            <span className="font-mono font-medium text-slate-700">
                              {w.cosNumber || "None"}
                            </span>
                          </div>
                        </td>
                        <td className="px-4 py-3.5">
                          <div className="font-medium text-slate-900 tabular-nums">
                            {formatDate(w.visaExpiry)}
                          </div>
                          {days !== null && (
                            <div
                              className={`text-[11px] font-semibold tabular-nums ${
                                bucket === "expired" || bucket === "7d"
                                  ? "text-rose-600"
                                  : bucket === "30d" || bucket === "60d"
                                    ? "text-amber-600"
                                    : "text-slate-500"
                              }`}
                            >
                              {days < 0
                                ? `Expired ${Math.abs(days)}d ago`
                                : `${days}d remaining`}
                            </div>
                          )}
                          {passportDays !== null && passportDays <= 180 && (
                            <div className="text-[10px] font-semibold text-amber-700">
                              Passport: {passportDays < 0 ? "Expired" : `${passportDays}d left`}
                            </div>
                          )}
                        </td>
                        <td className="px-4 py-3.5 font-semibold text-slate-800 tabular-nums">
                          {formatCurrencyGbp(w.salaryGbp)}
                        </td>
                        <td className="px-4 py-3.5">
                          <StatusBadge label={w.visaStatus} />
                        </td>
                        <td className="px-4 py-3.5">
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => setSelectedWorkerId(w.id)}
                              className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-medium text-slate-700 hover:bg-slate-100"
                            >
                              <FilePlus2 className="h-3 w-3 text-[#1a365d]" />
                              {docCount}
                            </button>
                            {w.rightToWorkVerified ? (
                              <span title="RTW Verified">
                                <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                              </span>
                            ) : (
                              <span title="RTW Pending">
                                <XCircle className="h-4 w-4 text-rose-500" />
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="px-4 py-3.5">
                          <div className="flex items-center justify-end gap-1">
                            <button
                              type="button"
                              onClick={() => setSelectedWorkerId(w.id)}
                              className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-[#1a365d]"
                              title="View Profile & Vault"
                              aria-label={`View profile for ${w.fullName}`}
                            >
                              <Eye className="h-4 w-4" />
                            </button>
                            {permissions.canCreateEditWorkers && (
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingWorker(w);
                                  setFormOpen(true);
                                }}
                                className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-[#1a365d]"
                                title="Edit Worker"
                                aria-label={`Edit worker ${w.fullName}`}
                              >
                                <Edit3 className="h-4 w-4" />
                              </button>
                            )}
                            {permissions.canDeleteWorkers && (
                              <button
                                type="button"
                                onClick={() => setDeleteTarget(w)}
                                className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                                title="Delete Worker"
                                aria-label={`Delete worker ${w.fullName}`}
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

            {/* Mobile Card Layout */}
            <div className="divide-y divide-slate-200 md:hidden">
              {paginated.map((w) => {
                const days = getDaysUntilExpiry(w.visaExpiry);
                return (
                  <div key={w.id} className="p-4 space-y-2.5">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <button
                          type="button"
                          onClick={() => setSelectedWorkerId(w.id)}
                          className="text-left text-sm font-bold text-[#1a365d]"
                        >
                          {w.fullName}
                        </button>
                        <div className="text-xs text-slate-500">
                          {w.employeeCode} · {w.jobTitle}
                        </div>
                      </div>
                      <StatusBadge label={w.visaStatus} />
                    </div>
                    <div className="grid grid-cols-2 gap-2 text-xs text-slate-600">
                      <div>
                        <span className="text-slate-400">Expiry: </span>
                        <strong className="text-slate-800">{formatDate(w.visaExpiry)}</strong>
                        {days !== null && (
                          <span className="ml-1 text-[11px] font-semibold">
                            ({days < 0 ? `${Math.abs(days)}d ago` : `${days}d`})
                          </span>
                        )}
                      </div>
                      <div>
                        <span className="text-slate-400">CoS: </span>
                        <span className="font-mono">{w.cosNumber || "—"}</span>
                      </div>
                    </div>
                    <div className="flex items-center gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => setSelectedWorkerId(w.id)}
                        className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-[#1a365d] py-1.5 text-xs font-semibold text-white"
                      >
                        <Eye className="h-3.5 w-3.5 text-[#d4af37]" />
                        Profile &amp; Docs ({docCountByWorker[w.id] || 0})
                      </button>
                      {permissions.canCreateEditWorkers && (
                        <button
                          type="button"
                          onClick={() => {
                            setEditingWorker(w);
                            setFormOpen(true);
                          }}
                          className="inline-flex items-center justify-center gap-1 rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700"
                          aria-label={`Edit worker ${w.fullName}`}
                        >
                          <Edit3 className="h-3.5 w-3.5" />
                          Edit
                        </button>
                      )}
                      {permissions.canDeleteWorkers && (
                        <button
                          type="button"
                          onClick={() => setDeleteTarget(w)}
                          className="inline-flex items-center justify-center rounded-lg border border-rose-200 px-2.5 py-1.5 text-rose-600"
                          aria-label={`Delete worker ${w.fullName}`}
                          title="Delete Worker"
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

      <WorkerFormModal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        editingWorker={editingWorker}
        cosAllocations={cosAllocations}
        onSave={handleSaveWorker}
      />

      <WorkerProfileDrawer
        worker={selectedWorker}
        onClose={() => setSelectedWorkerId(null)}
        onToast={pushToast}
      />

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={confirmDelete}
        busy={deleting}
        title={`Delete Worker · ${deleteTarget?.fullName || ""}`}
        description={`Deleting ${deleteTarget?.fullName || "this worker"} (${deleteTarget?.employeeCode || ""}) will permanently remove their profile, linked documents, and linked applications, and unlink any assigned CoS record.`}
        confirmLabel="Delete Worker"
      />

      <ToastStack
        toasts={toasts}
        onDismiss={(id) => setToasts((p) => p.filter((t) => t.id !== id))}
      />
    </div>
  );
}
