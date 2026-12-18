"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import {
  BarChart3,
  Download,
  ExternalLink,
  FileSpreadsheet,
  FileText,
  Printer,
} from "lucide-react";
import { useAuth } from "@/context/AuthContext";
import { useData } from "@/context/DataContext";
import { StatusBadge } from "@/components/ui/Badge";
import { Pagination } from "@/components/ui/Pagination";
import { SortHeader } from "@/components/ui/SortHeader";
import { ToastStack, type ToastMessage } from "@/components/ui/Toast";
import { exportReportToExcel } from "@/lib/exports/excel";
import { exportReportToPdf } from "@/lib/exports/pdf";
import { writeAuditLog } from "@/lib/firebase/firestore-service";
import { BRANCHES } from "@/lib/constants";
import {
  formatPaymentStatusLabel,
  normalizeCosPaymentConfig,
  resolveCosPayment,
  summarizeCosPayments,
  summarizeCosTransactions,
} from "@/lib/cos-payment";
import {
  formatCurrencyGbp,
  formatDate,
  formatDateTime,
  getDaysUntilExpiry,
  getFriendlyErrorMessage,
} from "@/lib/utils";
import type { CosPaymentTransaction } from "@/types";

type ReportType = "workers" | "cos" | "payments" | "applications" | "documents" | "audit";

export function ReportsView() {
  const { actor, permissionError } = useAuth();
  const {
    workers,
    cosAllocations,
    cosTransactions,
    cosPaymentConfig,
    applications,
    documents,
    auditLogs,
    quotaSettings,
    syncError,
    globalSearch,
  } = useData();

  const normalizedPaymentConfig = useMemo(
    () => normalizeCosPaymentConfig(cosPaymentConfig),
    [cosPaymentConfig]
  );

  const [reportType, setReportType] = useState<ReportType>("workers");
  const [branchFilter, setBranchFilter] = useState("All");
  const [localSearch, setLocalSearch] = useState("");
  const [sortField, setSortField] = useState("col0");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("asc");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [exporting, setExporting] = useState<"pdf" | "excel" | null>(null);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  const pushToast = (type: "success" | "error", text: string) => {
    const id = Date.now() + Math.random();
    setToasts((p) => [...p, { id, type, text }]);
    setTimeout(() => setToasts((p) => p.filter((t) => t.id !== id)), 4500);
  };

  const reportPayload = useMemo(() => {
    const q = (localSearch || globalSearch).trim().toLowerCase();

    if (reportType === "workers") {
      const matched = workers.filter((w) => {
        if (branchFilter !== "All" && w.branch !== branchFilter) return false;
        if (q) {
          const hay = `${w.fullName} ${w.employeeCode} ${w.cosNumber} ${w.visaType} ${w.branch}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      });
      const rows = matched.map((w) => {
        const d = getDaysUntilExpiry(w.visaExpiry);
        return {
          cells: [
            w.employeeCode,
            w.fullName,
            w.nationality,
            w.visaType,
            w.cosNumber || "—",
            w.branch,
            formatDate(w.visaExpiry),
            d === null ? "—" : d < 0 ? `Expired (${Math.abs(d)}d)` : `${d}d`,
            w.rightToWorkVerified ? "Verified" : "Pending",
            w.visaStatus,
          ],
          href: `/workers?focus=${w.id}`,
          actionLabel: "View Worker",
        };
      });

      return {
        title: "Worker Compliance & Visa Expiry Report",
        subtitle: `Comprehensive snapshot of sponsored workforce (${rows.length} records)`,
        columns: [
          "Code",
          "Worker Name",
          "Nationality",
          "Visa Route",
          "CoS #",
          "Branch",
          "Visa Expiry",
          "Days Left",
          "RTW",
          "Status",
        ],
        rows,
        summaryCards: [
          { label: "Total Workers", value: String(workers.length) },
          {
            label: "Expiring ≤90d",
            value: String(
              workers.filter((w) => {
                const d = getDaysUntilExpiry(w.visaExpiry);
                return d !== null && d <= 90;
              }).length
            ),
          },
          {
            label: "RTW Verified",
            value: String(workers.filter((w) => w.rightToWorkVerified).length),
          },
          {
            label: "Total CoS Fees (GBP)",
            value: formatCurrencyGbp(
              workers.reduce((s, w) => s + (w.salaryGbp || 0), 0)
            ),
          },
        ],
      };
    }

    if (reportType === "cos") {
      const paymentSummary = summarizeCosPayments(cosAllocations, normalizedPaymentConfig);
      const rows = cosAllocations
        .filter((c) => {
          if (branchFilter !== "All" && c.branch !== branchFilter) return false;
          if (q) {
            const hay = `${c.cosNumber} ${c.workerName} ${c.jobTitle} ${c.cosType} ${c.paymentReference || ""}`.toLowerCase();
            if (!hay.includes(q)) return false;
          }
          return true;
        })
        .map((c) => {
          const pay = resolveCosPayment(c, normalizedPaymentConfig);
          return {
            cells: [
              c.cosNumber,
              c.cosType,
              c.workerName || "Unassigned",
              `${c.jobTitle} (${c.socCode})`,
              c.branch,
              formatCurrencyGbp(c.salaryGbp),
              formatCurrencyGbp(pay.totalAmountGbp),
              formatCurrencyGbp(pay.outstandingBalanceGbp),
              pay.paymentStatus === "Pending"
                ? "Unpaid (Pending)"
                : pay.paymentStatus,
              formatDate(c.issueDate),
              formatDate(c.expiryDate),
              c.status,
            ],
            href: "/cos",
            actionLabel: "Open CoS",
          };
        });

      return {
        title: "Certificate of Sponsorship (CoS) Allocation & Payment Report",
        subtitle: `Allocation year ${quotaSettings.allocationYear} · Paid ${formatCurrencyGbp(paymentSummary.totalPaidGbp)} · Outstanding ${formatCurrencyGbp(paymentSummary.totalOutstandingGbp)}`,
        columns: [
          "CoS #",
          "Type",
          "Worker",
          "Job Role (SOC)",
          "Branch",
          "CoS Fees",
          "Fee Total",
          "Balance",
          "Payment",
          "Issued",
          "Expiry",
          "Status",
        ],
        rows,
        summaryCards: [
          { label: "Total CoS", value: String(cosAllocations.length) },
          {
            label: "Defined Used",
            value: `${cosAllocations.filter((c) => c.cosType === "Defined" && ["Assigned", "Used"].includes(c.status)).length}/${quotaSettings.definedQuotaTotal}`,
          },
          {
            label: "Fees Paid (GBP)",
            value: formatCurrencyGbp(paymentSummary.totalPaidGbp),
          },
          {
            label: "Outstanding (GBP)",
            value: formatCurrencyGbp(paymentSummary.totalOutstandingGbp),
          },
        ],
      };
    }

    if (reportType === "payments") {
      const representedCosIds = new Set(cosTransactions.map((t) => t.cosId));
      const fallbackEntries: CosPaymentTransaction[] = [];
      for (const c of cosAllocations) {
        if (representedCosIds.has(c.id)) continue;
        const pay = resolveCosPayment(c, normalizedPaymentConfig);
        if (
          !pay.paymentReference &&
          !pay.proofUrl &&
          pay.paymentStatus === "Pending" &&
          pay.totalAmountGbp === 0
        ) {
          continue;
        }
        fallbackEntries.push({
          id: `cos-rep-${c.id}`,
          cosId: c.id,
          cosNumber: c.cosNumber,
          workerId: c.workerId,
          workerName: c.workerName,
          receiptNumber: pay.receiptNumber || `RCPT-${c.cosNumber}`,
          paymentReference:
            pay.paymentReference ||
            (pay.paymentStatus === "Pending"
              ? "PENDING-REF"
              : `REF-${c.cosNumber}`),
          paymentMethodId: pay.paymentMethodId || "",
          paymentMethodName: pay.paymentMethod || "Bank Transfer",
          paymentStatus: pay.paymentStatus,
          proofStatus: pay.proofStatus,
          proofUrl: pay.proofUrl,
          proofFileName: pay.proofFileName,
          feeLineItems: pay.feeLineItems,
          totalPayableGbp: pay.totalAmountGbp,
          amountPaidGbp: pay.amountPaidGbp,
          outstandingBalanceGbp: pay.outstandingBalanceGbp,
          payerName: pay.payerName || c.assignedBy || "Compliance Officer",
          cardLast4: pay.cardLast4,
          submissionNote: pay.paymentNotes,
          verificationNote: pay.verificationNote,
          rejectionReason: pay.rejectionReason,
          verificationConfirmed: pay.paymentStatus === "Paid",
          submittedBy: c.createdBy || "",
          submittedByName: pay.payerName || c.assignedBy || "System",
          submittedAt: pay.paidAt || c.updatedAt || c.createdAt,
          verifiedByName: pay.verifiedByName,
          verifiedAt: pay.verifiedAt,
          updatedAt: c.updatedAt || c.createdAt,
        });
      }

      const allTx = [...cosTransactions, ...fallbackEntries].filter((tx) => {
        if (!q) return true;
        const hay = `${tx.receiptNumber} ${tx.cosNumber} ${tx.workerName || ""} ${tx.paymentReference} ${tx.paymentMethodName} ${tx.paymentStatus}`.toLowerCase();
        return hay.includes(q);
      });

      const txSummary = summarizeCosTransactions(allTx);
      const rows = allTx.map((tx) => ({
        cells: [
          tx.receiptNumber,
          tx.cosNumber,
          tx.workerName || "Unassigned",
          tx.paymentMethodName,
          tx.paymentReference,
          formatCurrencyGbp(tx.totalPayableGbp),
          formatCurrencyGbp(tx.amountPaidGbp),
          formatCurrencyGbp(tx.outstandingBalanceGbp),
          tx.payerName || "Compliance Officer",
          tx.verifiedByName || "Pending",
          formatDateTime(tx.submittedAt),
          formatPaymentStatusLabel(tx.paymentStatus),
        ],
        href: "/cos",
        actionLabel: "Update / View",
      }));

      return {
        title: "CoS Fee & Payment Status Ledger",
        subtitle: `Manual payment transactions, receipts & outstanding balances (${rows.length} records)`,
        columns: [
          "Receipt #",
          "CoS #",
          "Worker",
          "Method",
          "Payment Ref",
          "Payable",
          "Paid",
          "Balance",
          "Recorded By",
          "Updated By",
          "Date",
          "Status",
        ],
        rows,
        summaryCards: [
          { label: "Total Paid", value: formatCurrencyGbp(txSummary.totalPaidGbp) },
          {
            label: "Outstanding",
            value: formatCurrencyGbp(txSummary.totalOutstandingGbp),
          },
          {
            label: "Unpaid / Pending",
            value: String(txSummary.pendingCount),
          },
          {
            label: "Failed / Refunded",
            value: String(txSummary.failedCount + txSummary.refundedCount),
          },
        ],
      };
    }

    if (reportType === "applications") {
      const rows = applications
        .filter((a) => {
          if (q) {
            const hay = `${a.referenceNumber} ${a.workerName} ${a.visaRoute} ${a.status}`.toLowerCase();
            if (!hay.includes(q)) return false;
          }
          return true;
        })
        .map((a) => ({
          cells: [
            a.referenceNumber,
            a.workerName,
            a.applicationType,
            a.visaRoute,
            a.cosNumber || "—",
            a.priority,
            formatDate(a.targetDate),
            a.assignedOfficer,
            a.status,
          ],
          href: "/applications",
          actionLabel: "Open Case",
        }));

      return {
        title: "UKVI Visa Applications Pipeline Report",
        subtitle: `Application status, SLA targets, and officer assignments (${rows.length} cases)`,
        columns: [
          "Ref #",
          "Worker",
          "Application Type",
          "Route",
          "CoS #",
          "Priority",
          "Target Date",
          "Officer",
          "Stage",
        ],
        rows,
        summaryCards: [
          { label: "Total Cases", value: String(applications.length) },
          {
            label: "At UKVI",
            value: String(applications.filter((a) => a.status === "Submitted to UKVI").length),
          },
          {
            label: "Approved",
            value: String(applications.filter((a) => a.status === "Approved").length),
          },
          {
            label: "Draft / Review",
            value: String(
              applications.filter((a) =>
                ["Draft", "Document Review", "CoS Assigned"].includes(a.status)
              ).length
            ),
          },
        ],
      };
    }

    if (reportType === "documents") {
      const rows = documents
        .filter((d) => {
          if (q) {
            const hay = `${d.workerName} ${d.docType} ${d.fileName}`.toLowerCase();
            if (!hay.includes(q)) return false;
          }
          return true;
        })
        .map((d) => ({
          cells: [
            d.workerName,
            d.docType,
            d.fileName,
            d.format.toUpperCase(),
            d.expiryDate ? formatDate(d.expiryDate) : "No Expiry",
            d.uploadedByName,
            formatDateTime(d.uploadedAt),
            d.verified ? "Verified" : "Pending",
          ],
          href: d.workerId ? `/workers?focus=${d.workerId}` : "/workers",
          actionLabel: "Open Vault",
        }));

      return {
        title: "Document Vault Compliance Report",
        subtitle: `Worker compliance document vault records (${rows.length} files)`,
        columns: [
          "Worker",
          "Category",
          "File Name",
          "Format",
          "Doc Expiry",
          "Uploaded By",
          "Uploaded At",
          "Verification",
        ],
        rows,
        summaryCards: [
          { label: "Total Files", value: String(documents.length) },
          {
            label: "Verified",
            value: String(documents.filter((d) => d.verified).length),
          },
          {
            label: "Unverified",
            value: String(documents.filter((d) => !d.verified).length),
          },
          {
            label: "Workers Covered",
            value: String(new Set(documents.map((d) => d.workerId)).size),
          },
        ],
      };
    }

    // audit
    const rows = auditLogs
      .filter((l) => {
        if (q) {
          const hay = `${l.actorName} ${l.action} ${l.entityName} ${l.details}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .map((l) => ({
        cells: [
          formatDateTime(l.createdAt),
          l.actorName,
          l.actorRole,
          l.action,
          l.entityType,
          l.entityName,
          l.details,
        ],
        href: "/settings?tab=audit",
        actionLabel: "Manage Logs",
      }));

    return {
      title: "System Security & Audit Trail Report",
      subtitle: `Immutable compliance activity history (${rows.length} events)`,
      columns: [
        "Timestamp",
        "Actor",
        "Role",
        "Action",
        "Entity Type",
        "Entity",
        "Details",
      ],
      rows,
      summaryCards: [
        { label: "Audit Events", value: String(auditLogs.length) },
        {
          label: "Alerts Sent",
          value: String(auditLogs.filter((l) => l.action === "DISPATCH_ALERT").length),
        },
        {
          label: "Approvals",
          value: String(auditLogs.filter((l) => l.action === "APPROVE").length),
        },
        {
          label: "Exports",
          value: String(auditLogs.filter((l) => l.action === "EXPORT").length),
        },
      ],
    };
  }, [
    reportType,
    branchFilter,
    localSearch,
    globalSearch,
    workers,
    cosAllocations,
    cosTransactions,
    normalizedPaymentConfig,
    applications,
    documents,
    auditLogs,
    quotaSettings,
  ]);

  const sortedRows = useMemo(() => {
    const colIdx = Number(sortField.replace("col", "")) || 0;
    const dir = sortDir === "asc" ? 1 : -1;
    return [...reportPayload.rows].sort(
      (a, b) =>
        String(a.cells[colIdx] ?? "").localeCompare(String(b.cells[colIdx] ?? "")) * dir
    );
  }, [reportPayload.rows, sortField, sortDir]);

  const sortedCellRows = useMemo(
    () => sortedRows.map((r) => r.cells),
    [sortedRows]
  );

  const paginatedRows = useMemo(() => {
    const start = (page - 1) * pageSize;
    return sortedRows.slice(start, start + pageSize);
  }, [sortedRows, page, pageSize]);

  const handleSort = (field: string) => {
    if (sortField === field) setSortDir((d) => (d === "asc" ? "desc" : "asc"));
    else {
      setSortField(field);
      setSortDir("asc");
    }
    setPage(1);
  };

  const handleExportPdf = async () => {
    if (!actor) {
      pushToast(
        "error",
        permissionError || syncError || "Account sync is required before exporting reports."
      );
      return;
    }
    setExporting("pdf");
    try {
      await exportReportToPdf({
        title: reportPayload.title,
        subtitle: reportPayload.subtitle,
        generatedBy: `${actor.name} (${actor.role})`,
        summaryCards: reportPayload.summaryCards,
        columns: reportPayload.columns,
        rows: sortedCellRows,
        fileName: `sponsorpro-${reportType}-report-${new Date().toISOString().slice(0, 10)}.pdf`,
      });
      await writeAuditLog(actor, {
        action: "EXPORT",
        entityType: "Report",
        entityId: reportType,
        entityName: reportPayload.title,
        details: `Exported PDF report (${sortedCellRows.length} rows)`,
      });
      pushToast("success", "Branded PDF compliance report downloaded.");
    } catch (err) {
      pushToast("error", getFriendlyErrorMessage(err, "PDF export failed."));
    } finally {
      setExporting(null);
    }
  };

  const handleExportExcel = async () => {
    if (!actor) {
      pushToast(
        "error",
        permissionError || syncError || "Account sync is required before exporting reports."
      );
      return;
    }
    setExporting("excel");
    try {
      await exportReportToExcel({
        title: reportPayload.title,
        generatedBy: `${actor.name} (${actor.role})`,
        fileName: `sponsorpro-${reportType}-report-${new Date().toISOString().slice(0, 10)}.xlsx`,
        sheets: [
          {
            sheetName: reportType.toUpperCase(),
            columns: reportPayload.columns,
            rows: sortedCellRows,
          },
          {
            sheetName: "Summary Metrics",
            columns: ["Metric", "Value"],
            rows: reportPayload.summaryCards.map((c) => [c.label, c.value]),
          },
        ],
      });
      await writeAuditLog(actor, {
        action: "EXPORT",
        entityType: "Report",
        entityId: reportType,
        entityName: reportPayload.title,
        details: `Exported Excel workbook (${sortedCellRows.length} rows)`,
      });
      pushToast("success", "Formatted Excel (.xlsx) workbook downloaded.");
    } catch (err) {
      pushToast("error", getFriendlyErrorMessage(err, "Excel export failed."));
    } finally {
      setExporting(null);
    }
  };

  const handleExportCsv = async () => {
    if (!actor) {
      pushToast(
        "error",
        permissionError || syncError || "Account sync is required before exporting reports."
      );
      return;
    }
    const escape = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`;
    const csv = [
      reportPayload.columns.map(escape).join(","),
      ...sortedCellRows.map((row) => row.map(escape).join(",")),
    ].join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `sponsorpro-${reportType}-report-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    await writeAuditLog(actor, {
      action: "EXPORT",
      entityType: "Report",
      entityId: reportType,
      entityName: reportPayload.title,
      details: `Exported CSV report (${sortedCellRows.length} rows)`,
    }).catch(() => {});
    pushToast("success", "CSV compliance report downloaded.");
  };

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col gap-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-xs sm:p-5 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <h1 className="text-xl font-bold tracking-tight text-[#1a365d] sm:text-2xl">
            Compliance Reports &amp; Exports
          </h1>
          <p className="mt-1 text-xs text-slate-500 sm:text-sm">
            Generate UKVI audit-ready reports with instant PDF and multi-sheet Excel
            (.xlsx) exports.
          </p>
        </div>

        <div className="grid w-full grid-cols-2 gap-2.5 sm:flex sm:w-auto sm:flex-wrap sm:items-center sm:gap-2 shrink-0 no-print">
          <button
            type="button"
            onClick={() => void handleExportPdf()}
            disabled={exporting !== null}
            className="inline-flex h-10 items-center justify-center gap-1.5 rounded-xl bg-[#1a365d] px-3.5 text-xs font-semibold text-white shadow-xs transition hover:bg-[#13294b] disabled:opacity-60 whitespace-nowrap"
          >
            <FileText className="h-4 w-4 shrink-0 text-[#d4af37]" />
            {exporting === "pdf" ? "Generating..." : "Export PDF"}
          </button>
          <button
            type="button"
            onClick={() => void handleExportExcel()}
            disabled={exporting !== null}
            className="inline-flex h-10 items-center justify-center gap-1.5 rounded-xl bg-emerald-700 px-3.5 text-xs font-semibold text-white shadow-xs transition hover:bg-emerald-800 disabled:opacity-60 whitespace-nowrap"
          >
            <FileSpreadsheet className="h-4 w-4 shrink-0" />
            {exporting === "excel" ? "Building..." : "Export Excel"}
          </button>
          <button
            type="button"
            onClick={() => void handleExportCsv()}
            className="inline-flex h-10 items-center justify-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 whitespace-nowrap"
          >
            <Download className="h-4 w-4 shrink-0 text-[#1a365d]" />
            CSV
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex h-10 items-center justify-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 whitespace-nowrap"
          >
            <Printer className="h-4 w-4 shrink-0" />
            Print
          </button>
        </div>
      </div>

      {/* Report Tabs */}
      <div className="rounded-2xl border border-slate-200 bg-white p-1.5 shadow-xs no-print">
        <div className="grid grid-cols-2 gap-1.5 sm:flex sm:flex-wrap sm:items-center">
          {(
            [
              ["workers", "Workers & Visa Expiry", false],
              ["cos", "CoS Quota & Allocations", false],
              ["payments", "CoS Payment Ledger", false],
              ["applications", "Applications Pipeline", false],
              ["documents", "Document Vault", false],
              ["audit", "Security Audit Logs", false],
            ] as const
          ).map(([id, label, spanMobile]) => (
            <button
              key={id}
              type="button"
              onClick={() => {
                setReportType(id);
                setPage(1);
                setSortField("col0");
              }}
              className={`inline-flex h-9 items-center justify-center rounded-xl px-2.5 text-xs font-semibold transition whitespace-nowrap sm:px-3.5 ${
                spanMobile ? "col-span-2 sm:col-span-1" : ""
              } ${
                reportType === id
                  ? "bg-[#1a365d] text-white shadow-xs"
                  : "bg-slate-50 text-slate-600 hover:bg-slate-100 hover:text-slate-900 sm:bg-transparent"
              }`}
            >
              <span className="truncate">{label}</span>
            </button>
          ))}
        </div>
      </div>

      {/* Summary Cards */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {reportPayload.summaryCards.map((c) => (
          <div key={c.label} className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
            <div className="text-[11px] font-medium uppercase tracking-wider text-slate-500">
              {c.label}
            </div>
            <div className="mt-1 text-2xl font-bold text-[#1a365d] tabular-nums">
              {c.value}
            </div>
          </div>
        ))}
      </div>

      {/* Filter Bar */}
      <div className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-xs sm:flex-row sm:items-center no-print">
        <div className="relative flex-1">
          <Download className="hidden" />
          <input
            type="search"
            value={localSearch}
            onChange={(e) => {
              setLocalSearch(e.target.value);
              setPage(1);
            }}
            placeholder="Filter report rows..."
            className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2 text-xs focus:border-[#1a365d] focus:bg-white focus:outline-none"
          />
        </div>
        {(reportType === "workers" || reportType === "cos") && (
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
        )}
      </div>

      {/* Report Table */}
      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
        {paginatedRows.length === 0 ? (
          <div className="p-12 text-center">
            <BarChart3 className="mx-auto h-10 w-10 text-slate-300" />
            <p className="mt-2 text-sm font-semibold text-slate-800">
              No records in this report view
            </p>
          </div>
        ) : (
          <>
            <div className="hidden overflow-x-auto md:block">
              <table className="w-full border-collapse text-left text-xs">
                <thead className="border-b border-slate-200 bg-slate-50/90">
                  <tr>
                    {reportPayload.columns.map((col, idx) => (
                      <th key={col} className="px-4 py-3 whitespace-nowrap">
                        <SortHeader
                          label={col}
                          field={`col${idx}`}
                          sortField={sortField}
                          sortDir={sortDir}
                          onSort={handleSort}
                        />
                      </th>
                    ))}
                    <th className="px-4 py-3 text-right text-[11px] font-semibold uppercase tracking-wider text-slate-500 no-print">
                      Record
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {paginatedRows.map((item, rIdx) => (
                    <tr key={rIdx} className="hover:bg-slate-50/80">
                      {item.cells.map((cell, cIdx) => {
                        const isLast = cIdx === item.cells.length - 1;
                        return (
                          <td key={cIdx} className="px-4 py-3 whitespace-nowrap">
                            {isLast && reportType !== "audit" ? (
                              <StatusBadge label={String(cell)} />
                            ) : (
                              <span className={cIdx === 0 ? "font-semibold text-slate-900" : "text-slate-700"}>
                                {String(cell)}
                              </span>
                            )}
                          </td>
                        );
                      })}
                      <td className="px-4 py-3 text-right whitespace-nowrap no-print">
                        <Link
                          href={item.href}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-[#1a365d] hover:bg-slate-50"
                        >
                          <ExternalLink className="h-3 w-3 text-[#d4af37]" />
                          {item.actionLabel}
                        </Link>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="divide-y divide-slate-200 md:hidden">
              {paginatedRows.map((item, rIdx) => (
                <div key={rIdx} className="p-4 space-y-2 text-xs">
                  <div className="flex items-start justify-between gap-2">
                    <span className="font-semibold text-slate-900">
                      {String(item.cells[1] ?? item.cells[0])}
                    </span>
                    <StatusBadge label={String(item.cells[item.cells.length - 1])} />
                  </div>
                  <div className="grid grid-cols-2 gap-x-3 gap-y-1 text-[11px] text-slate-600">
                    {reportPayload.columns.slice(0, -1).map((col, i) => (
                      <div key={col} className="truncate">
                        <span className="text-slate-400">{col}: </span>
                        <span className="font-medium text-slate-700">{String(item.cells[i] ?? "—")}</span>
                      </div>
                    ))}
                  </div>
                  <div className="pt-1 no-print">
                    <Link
                      href={item.href}
                      className="inline-flex h-8 w-full items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 text-xs font-semibold text-[#1a365d] hover:bg-slate-100"
                    >
                      <ExternalLink className="h-3.5 w-3.5 text-[#d4af37]" />
                      {item.actionLabel}
                    </Link>
                  </div>
                </div>
              ))}
            </div>
          </>
        )}
        <Pagination
          page={page}
          pageSize={pageSize}
          totalItems={sortedRows.length}
          onPageChange={setPage}
          onPageSizeChange={setPageSize}
        />
      </div>

      <ToastStack
        toasts={toasts}
        onDismiss={(id) => setToasts((p) => p.filter((t) => t.id !== id))}
      />
    </div>
  );
}
