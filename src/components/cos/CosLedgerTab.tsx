"use client";

import { useMemo, useState } from "react";
import {
  Download,
  ExternalLink,
  FileCheck2,
  Filter,
  Receipt,
  RotateCcw,
  ShieldCheck,
} from "lucide-react";
import { useAuth } from "@/context/AuthContext";
import { useData } from "@/context/DataContext";
import { StatusBadge } from "@/components/ui/Badge";
import { Pagination } from "@/components/ui/Pagination";
import { SortHeader } from "@/components/ui/SortHeader";
import {
  COS_PAYMENT_STATUSES,
  PROOF_VERIFICATION_STATUSES,
  normalizeCosPaymentConfig,
  resolveCosPayment,
  summarizeCosTransactions,
} from "@/lib/cos-payment";
import { exportReportToPdf } from "@/lib/exports/pdf";
import {
  formatCurrencyGbp,
  formatDateTime,
  getFriendlyErrorMessage,
} from "@/lib/utils";
import type { CosAllocation, CosPaymentTransaction } from "@/types";

interface CosLedgerTabProps {
  onSelectCos: (cos: CosAllocation) => void;
  onToast: (type: "success" | "error", text: string) => void;
}

export function CosLedgerTab({ onSelectCos, onToast }: CosLedgerTabProps) {
  const { actor, permissions, permissionError } = useAuth();
  const {
    cosAllocations,
    cosTransactions,
    cosPaymentConfig,
    orgSettings,
    syncError,
    globalSearch,
  } = useData();

  const normalizedConfig = useMemo(
    () => normalizeCosPaymentConfig(cosPaymentConfig),
    [cosPaymentConfig]
  );

  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("All");
  const [proofFilter, setProofFilter] = useState("All");
  const [sortField, setSortField] = useState("submittedAt");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("desc");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  // Merge real transaction records with synthesized records from CoS allocations that lack a cosTransactions doc
  const mergedTransactions = useMemo<CosPaymentTransaction[]>(() => {
    const representedCosIds = new Set<string>();
    const representedReceipts = new Set<string>();
    for (const tx of cosTransactions) {
      if (tx.cosId) representedCosIds.add(tx.cosId);
      if (tx.receiptNumber) representedReceipts.add(tx.receiptNumber);
    }

    const fallbackEntries: CosPaymentTransaction[] = [];
    for (const cos of cosAllocations) {
      const resolved = resolveCosPayment(cos, normalizedConfig);
      const hasActivity =
        Boolean(resolved.paymentReference) ||
        Boolean(resolved.proofUrl) ||
        resolved.paymentStatus !== "Pending" ||
        resolved.totalAmountGbp > 0;

      if (!hasActivity) continue;
      if (
        representedCosIds.has(cos.id) ||
        (resolved.receiptNumber && representedReceipts.has(resolved.receiptNumber))
      ) {
        continue;
      }

      fallbackEntries.push({
        id: `cos-record-${cos.id}`,
        cosId: cos.id,
        cosNumber: cos.cosNumber,
        workerId: cos.workerId,
        workerName: cos.workerName,
        receiptNumber: resolved.receiptNumber || `RCPT-${cos.cosNumber}`,
        paymentReference: resolved.paymentReference || "PENDING-REF",
        paymentMethodId: resolved.paymentMethodId || "",
        paymentMethodName: resolved.paymentMethod || "Configured Method",
        paymentStatus: resolved.paymentStatus,
        proofStatus: resolved.proofStatus,
        proofUrl: resolved.proofUrl,
        proofFileName: resolved.proofFileName,
        feeLineItems: resolved.feeLineItems,
        totalPayableGbp: resolved.totalAmountGbp,
        amountPaidGbp: resolved.amountPaidGbp,
        outstandingBalanceGbp: resolved.outstandingBalanceGbp,
        payerName: resolved.payerName || cos.assignedBy || "Compliance Officer",
        cardLast4: resolved.cardLast4,
        submissionNote: resolved.paymentNotes,
        verificationNote: resolved.verificationNote,
        rejectionReason: resolved.rejectionReason,
        verificationConfirmed: resolved.paymentStatus === "Paid",
        submittedBy: cos.createdBy || "",
        submittedByName: resolved.payerName || cos.assignedBy || "System",
        submittedAt: resolved.paidAt || cos.updatedAt || cos.createdAt,
        verifiedByName: resolved.verifiedByName,
        verifiedAt: resolved.verifiedAt,
        updatedAt: cos.updatedAt || cos.createdAt,
      });
    }

    return [...cosTransactions, ...fallbackEntries];
  }, [cosTransactions, cosAllocations, normalizedConfig]);

  const summary = useMemo(
    () => summarizeCosTransactions(mergedTransactions),
    [mergedTransactions]
  );

  const filtered = useMemo(() => {
    const q = (search || globalSearch).trim().toLowerCase();
    return mergedTransactions
      .filter((tx) => {
        if (q) {
          const hay = [
            tx.receiptNumber,
            tx.cosNumber,
            tx.workerName || "",
            tx.paymentReference,
            tx.paymentMethodName,
            tx.payerName,
          ]
            .join(" ")
            .toLowerCase();
          if (!hay.includes(q)) return false;
        }
        if (statusFilter !== "All" && tx.paymentStatus !== statusFilter) return false;
        if (proofFilter !== "All" && tx.proofStatus !== proofFilter) return false;
        return true;
      })
      .sort((a, b) => {
        const dir = sortDir === "asc" ? 1 : -1;
        switch (sortField) {
          case "receiptNumber":
            return a.receiptNumber.localeCompare(b.receiptNumber) * dir;
          case "cosNumber":
            return a.cosNumber.localeCompare(b.cosNumber) * dir;
          case "totalPayableGbp":
            return (a.totalPayableGbp - b.totalPayableGbp) * dir;
          case "paymentStatus":
            return a.paymentStatus.localeCompare(b.paymentStatus) * dir;
          case "submittedAt":
          default:
            return (a.submittedAt || "").localeCompare(b.submittedAt || "") * dir;
        }
      });
  }, [mergedTransactions, search, globalSearch, statusFilter, proofFilter, sortField, sortDir]);

  const paginated = useMemo(() => {
    const start = (page - 1) * pageSize;
    return filtered.slice(start, start + pageSize);
  }, [filtered, page, pageSize]);

  const handleSort = (field: string) => {
    if (sortField === field) {
      setSortDir((d) => (d === "asc" ? "desc" : "asc"));
    } else {
      setSortField(field);
      setSortDir("asc");
    }
    setPage(1);
  };

  const openLinkedCos = (tx: CosPaymentTransaction) => {
    const found =
      cosAllocations.find((c) => c.id === tx.cosId) ||
      cosAllocations.find((c) => c.cosNumber === tx.cosNumber);
    if (!found) {
      onToast("error", `Linked CoS ${tx.cosNumber} record could not be found.`);
      return;
    }
    onSelectCos(found);
  };

  const handleDownloadTxReceipt = async (tx: CosPaymentTransaction) => {
    if (!actor) {
      onToast(
        "error",
        permissionError || syncError || "Account sync is required before exporting receipts."
      );
      return;
    }
    try {
      const rows: (string | number)[][] = (tx.feeLineItems || []).map((item) => [
        item.name,
        `${item.category}${item.perYear ? ` (${item.quantity} yr)` : ""}`,
        formatCurrencyGbp(item.unitAmountGbp),
        item.quantity,
        formatCurrencyGbp(item.totalGbp),
      ]);
      rows.push([
        "Settlement & Proof",
        `${tx.paymentMethodName} · Ref ${tx.paymentReference} · Proof ${tx.proofStatus}`,
        "—",
        "—",
        formatCurrencyGbp(tx.totalPayableGbp),
      ]);
      await exportReportToPdf({
        title: `CoS Payment Receipt · ${tx.receiptNumber}`,
        subtitle: `${orgSettings.companyName} (Licence ${orgSettings.sponsorLicenceNumber}) · CoS ${tx.cosNumber} · ${tx.workerName || "Unassigned"}`,
        generatedBy: `${actor.name} (${actor.role})`,
        summaryCards: [
          { label: "Receipt #", value: tx.receiptNumber },
          { label: "Status", value: tx.paymentStatus },
          { label: "Payable", value: formatCurrencyGbp(tx.totalPayableGbp) },
          { label: "Paid", value: formatCurrencyGbp(tx.amountPaidGbp) },
          { label: "Balance", value: formatCurrencyGbp(tx.outstandingBalanceGbp) },
        ],
        columns: ["Fee Item", "Details", "Unit (GBP)", "Qty", "Subtotal (GBP)"],
        rows,
        fileName: `cos-receipt-${tx.cosNumber}-${tx.receiptNumber}.pdf`,
      });
    } catch (err) {
      onToast("error", getFriendlyErrorMessage(err, "Failed to generate PDF receipt."));
    }
  };

  const handleExportCsv = () => {
    if (!actor) {
      onToast(
        "error",
        permissionError || syncError || "Account sync is required before exporting ledger."
      );
      return;
    }
    const headers = [
      "Receipt #",
      "CoS #",
      "Worker",
      "Payment Method",
      "Payment Ref",
      "Payable (GBP)",
      "Paid (GBP)",
      "Balance (GBP)",
      "Proof Status",
      "Payment Status",
      "Submitted At",
      "Verified By",
    ];
    const escape = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`;
    const rows = filtered.map((tx) =>
      [
        tx.receiptNumber,
        tx.cosNumber,
        tx.workerName || "Unassigned",
        tx.paymentMethodName,
        tx.paymentReference,
        tx.totalPayableGbp,
        tx.amountPaidGbp,
        tx.outstandingBalanceGbp,
        tx.proofStatus,
        tx.paymentStatus,
        tx.submittedAt,
        tx.verifiedByName || "",
      ]
        .map(escape)
        .join(",")
    );
    const csv = [headers.map(escape).join(","), ...rows].join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `cos-payment-ledger-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    onToast("success", "Payment ledger CSV downloaded.");
  };

  const hasFilters =
    Boolean(search) || statusFilter !== "All" || proofFilter !== "All";

  return (
    <div className="space-y-4">
      {/* Summary Metrics */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="rounded-2xl border border-emerald-200 bg-emerald-50/70 p-4 shadow-xs">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-emerald-800">
            Verified Paid Total
          </div>
          <div className="mt-1 text-2xl font-bold text-emerald-900 tabular-nums">
            {formatCurrencyGbp(summary.totalPaidGbp)}
          </div>
          <div className="mt-0.5 text-[11px] text-emerald-700">
            {summary.paidCount} settled transactions
          </div>
        </div>

        <div className="rounded-2xl border border-amber-200 bg-amber-50/70 p-4 shadow-xs">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-amber-800">
            Outstanding Balance
          </div>
          <div className="mt-1 text-2xl font-bold text-amber-900 tabular-nums">
            {formatCurrencyGbp(summary.totalOutstandingGbp)}
          </div>
          <div className="mt-0.5 text-[11px] text-amber-700">
            {summary.pendingCount} awaiting completion
          </div>
        </div>

        <div className="rounded-2xl border border-sky-200 bg-sky-50/70 p-4 shadow-xs">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-sky-800">
            Pending Proof Review
          </div>
          <div className="mt-1 text-2xl font-bold text-sky-900 tabular-nums">
            {summary.pendingVerificationCount}
          </div>
          <div className="mt-0.5 text-[11px] text-sky-700">
            Submitted receipts awaiting Admin approval
          </div>
        </div>

        <div className="rounded-2xl border border-rose-200 bg-rose-50/70 p-4 shadow-xs">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-rose-800">
            Failed / Refunded
          </div>
          <div className="mt-1 text-2xl font-bold text-rose-900 tabular-nums">
            {summary.failedCount + summary.refundedCount}
          </div>
          <div className="mt-0.5 text-[11px] text-rose-700">
            {summary.failedCount} failed · {summary.refundedCount} refunded
          </div>
        </div>
      </div>

      {/* Filters */}
      <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs font-semibold text-slate-700">
            <Filter className="h-3.5 w-3.5 text-[#1a365d]" />
            Filter Transactions &amp; Verification Queue
          </div>
          <div className="flex items-center gap-2">
            {hasFilters && (
              <button
                type="button"
                onClick={() => {
                  setSearch("");
                  setStatusFilter("All");
                  setProofFilter("All");
                  setPage(1);
                }}
                className="inline-flex items-center gap-1 text-xs font-semibold text-rose-700 hover:underline"
              >
                <RotateCcw className="h-3 w-3" />
                Reset
              </button>
            )}
            <button
              type="button"
              onClick={handleExportCsv}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-[#1a365d] hover:bg-slate-50"
            >
              <Download className="h-3.5 w-3.5 text-[#d4af37]" />
              Export Ledger CSV
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <input
            type="search"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
            placeholder="Search receipt #, CoS #, worker, ref..."
            className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs focus:border-[#1a365d] focus:bg-white focus:outline-none"
          />
          <select
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value);
              setPage(1);
            }}
            className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs"
          >
            <option value="All">All Payment Statuses</option>
            {COS_PAYMENT_STATUSES.map((st) => (
              <option key={st} value={st}>
                Payment: {st}
              </option>
            ))}
          </select>
          <select
            value={proofFilter}
            onChange={(e) => {
              setProofFilter(e.target.value);
              setPage(1);
            }}
            className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs"
          >
            <option value="All">All Proof Review States</option>
            {PROOF_VERIFICATION_STATUSES.map((ps) => (
              <option key={ps} value={ps}>
                Proof: {ps}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Ledger Table & Mobile Cards */}
      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
        {paginated.length === 0 ? (
          <div className="p-12 text-center">
            <Receipt className="mx-auto h-10 w-10 text-slate-300" />
            <p className="mt-2 text-sm font-semibold text-slate-800">
              No payment transactions match your filters
            </p>
          </div>
        ) : (
          <>
            <div className="hidden overflow-x-auto md:block">
              <table className="w-full border-collapse text-left text-xs">
                <thead className="border-b border-slate-200 bg-slate-50/90">
                  <tr>
                    <th className="px-4 py-3">
                      <SortHeader
                        label="Receipt / Ref"
                        field="receiptNumber"
                        sortField={sortField}
                        sortDir={sortDir}
                        onSort={handleSort}
                      />
                    </th>
                    <th className="px-4 py-3">
                      <SortHeader
                        label="CoS & Worker"
                        field="cosNumber"
                        sortField={sortField}
                        sortDir={sortDir}
                        onSort={handleSort}
                      />
                    </th>
                    <th className="px-4 py-3 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                      Method
                    </th>
                    <th className="px-4 py-3">
                      <SortHeader
                        label="Payable / Balance"
                        field="totalPayableGbp"
                        sortField={sortField}
                        sortDir={sortDir}
                        onSort={handleSort}
                      />
                    </th>
                    <th className="px-4 py-3 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                      Proof Review
                    </th>
                    <th className="px-4 py-3">
                      <SortHeader
                        label="Status"
                        field="paymentStatus"
                        sortField={sortField}
                        sortDir={sortDir}
                        onSort={handleSort}
                      />
                    </th>
                    <th className="px-4 py-3">
                      <SortHeader
                        label="Submitted"
                        field="submittedAt"
                        sortField={sortField}
                        sortDir={sortDir}
                        onSort={handleSort}
                      />
                    </th>
                    <th className="px-4 py-3 text-right text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                      Actions
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {paginated.map((tx) => (
                    <tr key={tx.id} className="hover:bg-slate-50/80">
                      <td className="px-4 py-3.5">
                        <div className="font-mono font-bold text-[#1a365d]">
                          {tx.receiptNumber}
                        </div>
                        <div className="font-mono text-[10px] text-slate-500">
                          {tx.paymentReference}
                        </div>
                      </td>
                      <td className="px-4 py-3.5">
                        <div className="font-mono font-semibold text-slate-900">
                          {tx.cosNumber}
                        </div>
                        <div className="text-[11px] text-slate-500">
                          {tx.workerName || "Unassigned"}
                        </div>
                      </td>
                      <td className="px-4 py-3.5 text-slate-700">
                        <div>{tx.paymentMethodName}</div>
                        <div className="text-[10px] text-slate-400">
                          {tx.payerName}
                        </div>
                      </td>
                      <td className="px-4 py-3.5 tabular-nums">
                        <div className="font-bold text-slate-900">
                          {formatCurrencyGbp(tx.totalPayableGbp)}
                        </div>
                        <div
                          className={`text-[10px] font-medium ${
                            tx.outstandingBalanceGbp > 0
                              ? "text-amber-700"
                              : "text-emerald-700"
                          }`}
                        >
                          {tx.outstandingBalanceGbp > 0
                            ? `Bal: ${formatCurrencyGbp(tx.outstandingBalanceGbp)}`
                            : `Paid: ${formatCurrencyGbp(tx.amountPaidGbp)}`}
                        </div>
                      </td>
                      <td className="px-4 py-3.5">
                        <div className="flex items-center gap-1.5">
                          <StatusBadge
                            label={tx.proofStatus}
                            dot={false}
                            className="px-2 py-0 text-[10px]"
                          />
                          {tx.proofUrl && (
                            <a
                              href={tx.proofUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              title="Open uploaded proof"
                              className="inline-flex items-center gap-0.5 text-[11px] font-semibold text-[#1a365d] hover:underline"
                            >
                              <FileCheck2 className="h-3.5 w-3.5 text-emerald-600" />
                              <ExternalLink className="h-3 w-3" />
                            </a>
                          )}
                        </div>
                      </td>
                      <td className="px-4 py-3.5">
                        <StatusBadge label={tx.paymentStatus} />
                      </td>
                      <td className="px-4 py-3.5 text-[11px] text-slate-500 tabular-nums">
                        <div>{formatDateTime(tx.submittedAt)}</div>
                        {tx.verifiedByName && (
                          <div className="text-[10px] text-emerald-700">
                            Verified: {tx.verifiedByName}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3.5 text-right">
                        <div className="flex justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => openLinkedCos(tx)}
                            className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-semibold whitespace-nowrap ${
                              permissions.canVerifyCosPayments &&
                              tx.paymentStatus === "Pending"
                                ? "bg-emerald-700 text-white hover:bg-emerald-800"
                                : "border border-slate-200 bg-white text-[#1a365d] hover:bg-slate-50"
                            }`}
                          >
                            <ShieldCheck className="h-3 w-3" />
                            {permissions.canVerifyCosPayments &&
                            tx.paymentStatus === "Pending"
                              ? "Verify"
                              : "Details"}
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleDownloadTxReceipt(tx)}
                            title="Download PDF Receipt"
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap"
                          >
                            <Receipt className="h-3 w-3 text-[#d4af37]" />
                            PDF
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="divide-y divide-slate-200 md:hidden">
              {paginated.map((tx) => (
                <div key={tx.id} className="p-4 space-y-2.5 text-xs">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="font-mono font-bold text-[#1a365d]">
                        {tx.receiptNumber} · {tx.cosNumber}
                      </div>
                      <div className="text-[11px] text-slate-600">
                        {tx.workerName || "Unassigned"} · {tx.paymentMethodName}
                      </div>
                    </div>
                    <StatusBadge label={tx.paymentStatus} />
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-slate-50 px-3 py-2 text-[11px] tabular-nums">
                    <div>
                      Payable: <strong>{formatCurrencyGbp(tx.totalPayableGbp)}</strong>
                      {tx.outstandingBalanceGbp > 0 && (
                        <span className="ml-2 text-amber-700">
                          (Bal {formatCurrencyGbp(tx.outstandingBalanceGbp)})
                        </span>
                      )}
                    </div>
                    <StatusBadge
                      label={`Proof: ${tx.proofStatus}`}
                      dot={false}
                      className="px-2 py-0 text-[10px]"
                    />
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => openLinkedCos(tx)}
                      className="inline-flex h-8 flex-1 items-center justify-center gap-1 rounded-lg bg-[#1a365d] px-3 text-xs font-semibold text-white"
                    >
                      <ShieldCheck className="h-3.5 w-3.5 text-[#d4af37]" />
                      {permissions.canVerifyCosPayments &&
                      tx.paymentStatus === "Pending"
                        ? "Verify / Review"
                        : "View Payment"}
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDownloadTxReceipt(tx)}
                      className="inline-flex h-8 items-center justify-center gap-1 rounded-lg border border-slate-300 px-3 text-xs font-semibold text-slate-700"
                    >
                      <Receipt className="h-3.5 w-3.5 text-[#d4af37]" />
                      PDF
                    </button>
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
    </div>
  );
}
