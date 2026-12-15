"use client";

import { useEffect, useMemo, useState } from "react";
import {
  Award,
  Edit3,
  Filter,
  Plus,
  RotateCcw,
  SlidersHorizontal,
  Trash2,
  UserPlus,
} from "lucide-react";
import { useAuth } from "@/context/AuthContext";
import { useData } from "@/context/DataContext";
import { ConfirmDialog } from "@/components/ui/ConfirmDialog";
import { Modal } from "@/components/ui/Modal";
import { StatusBadge } from "@/components/ui/Badge";
import { Pagination } from "@/components/ui/Pagination";
import { SortHeader } from "@/components/ui/SortHeader";
import { ToastStack, type ToastMessage } from "@/components/ui/Toast";
import { BRANCHES, SOC_CODES } from "@/lib/constants";
import { cosSchema, quotaSettingsSchema } from "@/lib/schemas";
import {
  createCosAllocation,
  deleteCosAllocation,
  saveSettingsDoc,
  updateCosAllocation,
} from "@/lib/firebase/firestore-service";
import { formatCurrencyGbp, formatDate, getDaysUntilExpiry, getFriendlyErrorMessage } from "@/lib/utils";
import type { CosAllocation, CosStatus, CosType } from "@/types";

export function CosView() {
  const { actor, permissions, permissionError } = useAuth();
  const { cosAllocations, workers, quotaSettings, syncing, syncError, globalSearch } = useData();

  const [localSearch, setLocalSearch] = useState("");
  const [typeFilter, setTypeFilter] = useState("All");
  const [statusFilter, setStatusFilter] = useState("All");
  const [branchFilter, setBranchFilter] = useState("All");
  const [sortField, setSortField] = useState("expiryDate");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("asc");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  const [modalOpen, setModalOpen] = useState(false);
  const [quotaModalOpen, setQuotaModalOpen] = useState(false);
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

  const openCreateModal = (preselectedWorkerId = "") => {
    setEditingCos(null);
    setFormErr(null);
    setCosNumber(`C2G9Z${Math.floor(10000 + Math.random() * 89999)}X`);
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
    setModalOpen(true);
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

    const linkedWorker = workers.find((w) => w.id === workerId);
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
        await createCosAllocation(parsed.data, actor);
        pushToast("success", `Allocated CoS ${parsed.data.cosNumber}.`);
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
    branchFilter !== "All";

  const resetFilters = () => {
    setLocalSearch("");
    setTypeFilter("All");
    setStatusFilter("All");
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
          const hay = [c.cosNumber, c.workerName, c.jobTitle, c.socCode, c.branch]
            .join(" ")
            .toLowerCase();
          if (!hay.includes(q)) return false;
        }
        if (typeFilter !== "All" && c.cosType !== typeFilter) return false;
        if (statusFilter !== "All" && c.status !== statusFilter) return false;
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
      <div className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-bold text-[#1a365d] sm:text-2xl">
            Worker CoS &amp; Quota Allocation
          </h1>
          <p className="mt-0.5 text-xs text-slate-500 sm:text-sm">
            Allocate Defined &amp; Undefined Certificates of Sponsorship, monitor 3-month
            CoS expiry windows, and enforce UKVI annual quotas.
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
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
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              <SlidersHorizontal className="h-4 w-4 text-[#1a365d]" />
              Configure Quota
            </button>
          )}
          {permissions.canManageCos && (
            <button
              type="button"
              onClick={() => openCreateModal()}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#1a365d] px-4 py-2 text-xs font-semibold text-white shadow-xs hover:bg-[#13294b]"
            >
              <Plus className="h-4 w-4 text-[#d4af37]" />
              Allocate CoS
            </button>
          )}
        </div>
      </div>

      {/* Quota Summary Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
          <div className="text-xs font-medium text-slate-500">Defined CoS Quota</div>
          <div className="mt-1.5 flex items-baseline gap-2">
            <span className="text-2xl font-bold text-[#1a365d] tabular-nums">
              {definedUsed} / {quotaSettings.definedQuotaTotal}
            </span>
            <span className="text-xs text-slate-500">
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

        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
          <div className="text-xs font-medium text-slate-500">Undefined CoS Quota</div>
          <div className="mt-1.5 flex items-baseline gap-2">
            <span className="text-2xl font-bold text-[#8a6d14] tabular-nums">
              {undefinedUsed} / {quotaSettings.undefinedQuotaTotal}
            </span>
            <span className="text-xs text-slate-500">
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

        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
          <div className="text-xs font-medium text-slate-500">Ready / Available CoS</div>
          <div className="mt-1.5 text-2xl font-bold text-sky-700 tabular-nums">
            {cosAllocations.filter((c) => c.status === "Available").length}
          </div>
          <p className="mt-1 text-[11px] text-slate-500">
            Pre-approved and ready to link to workers
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
          <div className="text-xs font-medium text-slate-500">Active Allocation Year</div>
          <div className="mt-1.5 text-2xl font-bold text-slate-900 tabular-nums">
            {quotaSettings.allocationYear}
          </div>
          <p className="mt-1 text-[11px] text-slate-500">
            Licence expires {formatDate(quotaSettings.licenceExpiryDate)}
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
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <input
            type="search"
            value={localSearch}
            onChange={(e) => {
              setLocalSearch(e.target.value);
              setPage(1);
            }}
            placeholder="Search CoS #, worker, job..."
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
                            {permissions.canManageCos &&
                              (c.status === "Available" || c.status === "Draft") && (
                                <button
                                  type="button"
                                  onClick={() => openEditModal(c)}
                                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] font-semibold text-[#1a365d] hover:bg-slate-100"
                                  title="Assign to Worker"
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
                                title="Edit CoS"
                              >
                                <Edit3 className="h-4 w-4" />
                              </button>
                            )}
                            {permissions.canManageUsers && (
                              <button
                                type="button"
                                onClick={() => setDeleteTarget(c)}
                                className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                                title="Delete CoS"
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
              {paginated.map((c) => (
                <div key={c.id} className="p-4 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="font-mono text-sm font-bold text-[#1a365d]">
                      {c.cosNumber}
                    </span>
                    <StatusBadge label={c.status} />
                  </div>
                  <div className="text-xs text-slate-700">
                    {c.workerName || "Unassigned"} · {c.jobTitle} ({c.cosType})
                  </div>
                  <div className="flex items-center justify-between text-xs text-slate-500">
                    <span>Expires {formatDate(c.expiryDate)}</span>
                    {permissions.canManageCos && (
                      <button
                        type="button"
                        onClick={() => openEditModal(c)}
                        className="font-semibold text-[#1a365d]"
                      >
                        Edit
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
              disabled={saving}
              className="rounded-xl bg-[#1a365d] px-5 py-2 text-xs font-semibold text-white hover:bg-[#13294b]"
            >
              {saving ? "Saving..." : editingCos ? "Save CoS" : "Create CoS"}
            </button>
          </div>
        </form>
      </Modal>

      {/* Quota Config Modal */}
      <Modal
        open={quotaModalOpen}
        onClose={() => setQuotaModalOpen(false)}
        size="md"
        title="Configure Annual CoS Quotas"
        subtitle="Update ZK Brothers' annual UKVI Defined & Undefined sponsorship caps"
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
