"use client";

import { useEffect, useMemo, useState } from "react";
import {
  CheckCircle2,
  CreditCard,
  Download,
  Info,
  Receipt,
  RefreshCw,
} from "lucide-react";
import { useAuth } from "@/context/AuthContext";
import { useData } from "@/context/DataContext";
import { Modal } from "@/components/ui/Modal";
import { StatusBadge } from "@/components/ui/Badge";
import {
  calculateDynamicCosFees,
  computeOutstandingBalance,
  formatPaymentStatusLabel,
  generateCosPaymentReference,
  normalizeCosPaymentConfig,
  resolveCosPayment,
  sanitizeCardLast4,
} from "@/lib/cos-payment";
import { exportReportToPdf } from "@/lib/exports/pdf";
import { verifyCosPaymentTransaction } from "@/lib/firebase/firestore-service";
import {
  formatCurrencyGbp,
  formatDateTime,
  getFriendlyErrorMessage,
} from "@/lib/utils";
import type {
  CosAllocation,
  CosPaymentStatus,
  CosPaymentTransaction,
} from "@/types";

interface CosPaymentModalProps {
  open: boolean;
  cos: CosAllocation | null;
  onClose: () => void;
  onSuccess: (message: string) => void;
}

export function CosPaymentModal({
  open,
  cos,
  onClose,
  onSuccess,
}: CosPaymentModalProps) {
  const { actor, permissionError } = useAuth();
  const { cosPaymentConfig, cosTransactions, orgSettings, syncError } = useData();

  const normalizedConfig = useMemo(
    () => normalizeCosPaymentConfig(cosPaymentConfig),
    [cosPaymentConfig]
  );

  const activeMethods = useMemo(
    () => normalizedConfig.paymentMethods.filter((m) => m.active),
    [normalizedConfig]
  );

  const optionalFeeItems = useMemo(
    () =>
      normalizedConfig.feeItems.filter(
        (f) =>
          f.active &&
          f.optional &&
          (!cos || f.appliesToCosType === "All" || f.appliesToCosType === cos.cosType)
      ),
    [normalizedConfig, cos]
  );

  const [durationYears, setDurationYears] = useState<number>(1);
  const [selectedFeeIds, setSelectedFeeIds] = useState<string[]>([]);
  const [paymentStatus, setPaymentStatus] = useState<CosPaymentStatus>("Pending");
  const [paymentMethodId, setPaymentMethodId] = useState<string>("");
  const [paymentReference, setPaymentReference] = useState<string>("");
  const [payerName, setPayerName] = useState<string>("");
  const [cardLast4, setCardLast4] = useState<string>("");
  const [paymentNote, setPaymentNote] = useState<string>("");
  const [rejectionReason, setRejectionReason] = useState<string>("");
  const [issueOnPayment, setIssueOnPayment] = useState<boolean>(true);

  const [saving, setSaving] = useState<boolean>(false);
  const [downloadingReceipt, setDownloadingReceipt] = useState<boolean>(false);
  const [formErr, setFormErr] = useState<string | null>(null);

  useEffect(() => {
    if (!cos || !open) return;
    const resolved = resolveCosPayment(cos, normalizedConfig);
    setFormErr(null);

    const matchedMethod =
      activeMethods.find((m) => m.id === resolved.paymentMethodId) ||
      activeMethods.find((m) => m.name === resolved.paymentMethod) ||
      activeMethods[0];

    setDurationYears(resolved.iscDurationYears || 1);
    setSelectedFeeIds(resolved.selectedFeeIds || []);
    setPaymentStatus(resolved.paymentStatus);
    setPaymentMethodId(matchedMethod?.id || "");
    setPaymentReference(
      resolved.paymentReference ||
        generateCosPaymentReference(
          cos.cosNumber,
          undefined,
          matchedMethod?.referencePrefix || "PAY"
        )
    );
    setPayerName(resolved.payerName || actor?.name || "");
    setCardLast4(resolved.cardLast4 || "");
    setPaymentNote(resolved.verificationNote || resolved.paymentNotes || "");
    setRejectionReason(resolved.rejectionReason || "");
    setIssueOnPayment(cos.status === "Draft" || cos.status === "Available");
  }, [cos, open, actor?.name, normalizedConfig, activeMethods]);

  const selectedMethod = useMemo(
    () => activeMethods.find((m) => m.id === paymentMethodId) || activeMethods[0] || null,
    [activeMethods, paymentMethodId]
  );

  const resolvedCurrent = useMemo(
    () => (cos ? resolveCosPayment(cos, normalizedConfig) : null),
    [cos, normalizedConfig]
  );

  const feeCalculation = useMemo(() => {
    if (!cos) {
      return calculateDynamicCosFees(normalizedConfig, {
        cosType: "Defined",
        durationYears: 1,
        selectedOptionalFeeIds: [],
      });
    }
    return calculateDynamicCosFees(normalizedConfig, {
      cosType: cos.cosType,
      durationYears,
      selectedOptionalFeeIds: selectedFeeIds,
      amountPaidGbp:
        paymentStatus === "Paid" ? undefined : resolvedCurrent?.amountPaidGbp || 0,
      paymentStatus,
    });
  }, [cos, normalizedConfig, durationYears, selectedFeeIds, paymentStatus, resolvedCurrent]);

  const cosHistory = useMemo<CosPaymentTransaction[]>(() => {
    if (!cos) return [];
    return cosTransactions.filter(
      (t) => t.cosId === cos.id || t.cosNumber === cos.cosNumber
    );
  }, [cos, cosTransactions]);

  const latestTx = cosHistory[0] || null;

  if (!cos || !resolvedCurrent) return null;

  const isCardMethod = selectedMethod?.methodType === "Card Payment";
  const previewAmountPaid =
    paymentStatus === "Paid" ? feeCalculation.totalPayableGbp : 0;
  const previewOutstanding = computeOutstandingBalance(
    feeCalculation.totalPayableGbp,
    previewAmountPaid,
    paymentStatus
  );

  const toggleOptionalFee = (feeId: string) => {
    setSelectedFeeIds((prev) =>
      prev.includes(feeId) ? prev.filter((x) => x !== feeId) : [...prev, feeId]
    );
  };

  const handleMethodChange = (nextId: string) => {
    setPaymentMethodId(nextId);
    const nextMethod = activeMethods.find((m) => m.id === nextId);
    if (nextMethod && (!paymentReference || /^(BACS|CARD|ACCT|PAY)-/.test(paymentReference))) {
      setPaymentReference(
        generateCosPaymentReference(cos.cosNumber, undefined, nextMethod.referencePrefix)
      );
    }
  };

  const handleSaveStatus = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormErr(null);

    if (!actor) {
      setFormErr(
        permissionError ||
          syncError ||
          "Account sync is required before updating CoS payment status."
      );
      return;
    }

    if (paymentStatus === "Failed" && rejectionReason.trim().length < 3) {
      setFormErr("Provide a short reason (at least 3 characters) when marking a payment Failed.");
      return;
    }

    setSaving(true);
    try {
      const result = await verifyCosPaymentTransaction(
        {
          cosId: cos.id,
          cosNumber: cos.cosNumber,
          transactionId: latestTx?.id || cos.latestTransactionId,
          decision: paymentStatus,
          verificationConfirmed: paymentStatus === "Paid",
          verificationNote: paymentNote.trim(),
          rejectionReason:
            paymentStatus === "Failed" ? rejectionReason.trim() : "",
          requiresProof: false,
          issueOnPayment,
          paymentMethodId: selectedMethod?.id || resolvedCurrent.paymentMethodId,
          paymentMethodName: selectedMethod?.name || resolvedCurrent.paymentMethod,
          paymentReference:
            paymentReference.trim() ||
            generateCosPaymentReference(
              cos.cosNumber,
              undefined,
              selectedMethod?.referencePrefix || "PAY"
            ),
          payerName: payerName.trim() || actor.name,
          cardLast4: isCardMethod ? sanitizeCardLast4(cardLast4) : "",
          feeLineItems: feeCalculation.lineItems,
          selectedFeeIds,
          durationYears,
          totalPayableGbp: feeCalculation.totalPayableGbp,
        },
        actor
      );
      const statusMsg =
        result.nextCosStatus && result.nextCosStatus !== cos.status
          ? ` CoS status updated to ${result.nextCosStatus}.`
          : "";
      onSuccess(
        `CoS ${cos.cosNumber} marked ${formatPaymentStatusLabel(paymentStatus)} (Receipt ${result.receiptNumber}).${statusMsg}`
      );
      onClose();
    } catch (err) {
      setFormErr(getFriendlyErrorMessage(err, "Failed to update CoS payment status."));
    } finally {
      setSaving(false);
    }
  };

  const handleDownloadReceipt = async () => {
    setFormErr(null);
    if (!actor) {
      setFormErr(
        permissionError || syncError || "Account sync is required before exporting receipts."
      );
      return;
    }
    setDownloadingReceipt(true);
    try {
      const receiptNum =
        latestTx?.receiptNumber ||
        resolvedCurrent.receiptNumber ||
        `RCPT-${cos.cosNumber}`;

      const rows: (string | number)[][] = feeCalculation.lineItems.map((item) => [
        item.name,
        `${item.category}${item.perYear ? ` (${item.quantity} yr)` : ""}${item.optional ? " · Optional" : ""}`,
        formatCurrencyGbp(item.unitAmountGbp),
        item.quantity,
        formatCurrencyGbp(item.totalGbp),
      ]);

      rows.push([
        "Settlement Summary",
        `${selectedMethod?.name || resolvedCurrent.paymentMethod || "Manual"} · Ref: ${paymentReference || resolvedCurrent.paymentReference || "Pending"}`,
        "—",
        "—",
        formatCurrencyGbp(feeCalculation.totalPayableGbp),
      ]);

      if (resolvedCurrent.verifiedByName) {
        rows.push([
          "Recorded By",
          `${resolvedCurrent.verifiedByName}${resolvedCurrent.verifiedAt ? ` (${formatDateTime(resolvedCurrent.verifiedAt)})` : ""}`,
          "—",
          "—",
          formatPaymentStatusLabel(paymentStatus),
        ]);
      }

      await exportReportToPdf({
        title: `CoS Payment Receipt · ${receiptNum}`,
        subtitle: `${orgSettings.companyName} (Licence ${orgSettings.sponsorLicenceNumber}) · CoS ${cos.cosNumber} · ${cos.workerName || "Unassigned"} · ${normalizedConfig.receiptIssuerNote}`,
        generatedBy: `${actor.name} (${actor.role})`,
        summaryCards: [
          { label: "Receipt #", value: receiptNum },
          { label: "Payment Status", value: formatPaymentStatusLabel(paymentStatus) },
          {
            label: "Total Payable",
            value: formatCurrencyGbp(feeCalculation.totalPayableGbp),
          },
          {
            label: "Amount Paid",
            value: formatCurrencyGbp(previewAmountPaid),
          },
          {
            label: "Outstanding",
            value: formatCurrencyGbp(previewOutstanding),
          },
        ],
        columns: ["Fee Item", "Details", "Unit (GBP)", "Qty", "Subtotal (GBP)"],
        rows,
        fileName: `cos-receipt-${cos.cosNumber}-${receiptNum}.pdf`,
      });
    } catch (err) {
      setFormErr(getFriendlyErrorMessage(err, "Failed to generate PDF receipt."));
    } finally {
      setDownloadingReceipt(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="xl"
      title={`CoS Fee & Payment · ${cos.cosNumber}`}
      subtitle="Select payment status manually (Paid or Unpaid / Pending), review fee breakdown, and download receipt"
    >
      <div className="space-y-4">
        {formErr && (
          <div className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-800">
            {formErr}
          </div>
        )}

        {/* CoS Overview & Balance Header */}
        <div className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-slate-50 p-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono text-sm font-bold text-[#1a365d]">
                {cos.cosNumber}
              </span>
              <StatusBadge
                label={cos.cosType}
                tone={cos.cosType === "Defined" ? "navy" : "gold"}
                dot={false}
              />
              <StatusBadge label={cos.status} />
              <StatusBadge label={formatPaymentStatusLabel(paymentStatus)} />
            </div>
            <div className="mt-1 text-xs text-slate-600">
              {cos.workerName || "Unassigned Worker"} · {cos.jobTitle} (SOC {cos.socCode}) ·{" "}
              {cos.branch}
            </div>
          </div>

          <div className="grid grid-cols-3 gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 text-center text-[11px] tabular-nums shrink-0">
            <div>
              <div className="text-slate-400">Payable</div>
              <div className="font-bold text-[#1a365d]">
                {formatCurrencyGbp(feeCalculation.totalPayableGbp)}
              </div>
            </div>
            <div className="border-x border-slate-100 px-2">
              <div className="text-slate-400">Paid</div>
              <div className="font-bold text-emerald-700">
                {formatCurrencyGbp(previewAmountPaid)}
              </div>
            </div>
            <div>
              <div className="text-slate-400">Balance</div>
              <div
                className={`font-bold ${
                  previewOutstanding > 0 ? "text-amber-700" : "text-slate-700"
                }`}
              >
                {formatCurrencyGbp(previewOutstanding)}
              </div>
            </div>
          </div>
        </div>

        {/* Section 1: Dynamic Admin-Configured Fee Breakdown */}
        <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-xs font-bold uppercase tracking-wider text-[#1a365d]">
                Applicable CoS Fee Breakdown
              </h3>
              <p className="text-[11px] text-slate-500">
                Calculated from configured fee rules ({cos.cosType} CoS).
              </p>
            </div>
            <div className="flex items-center gap-2">
              <label className="text-[11px] font-medium text-slate-600">
                Duration:
              </label>
              <select
                value={durationYears}
                onChange={(e) => setDurationYears(Number(e.target.value))}
                className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold"
              >
                {[1, 2, 3, 4, 5].map((y) => (
                  <option key={y} value={y}>
                    {y} {y === 1 ? "Year" : "Years"}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {optionalFeeItems.length > 0 && (
            <div className="flex flex-wrap gap-3 rounded-lg border border-slate-100 bg-slate-50 px-3 py-2 text-xs">
              <span className="font-semibold text-slate-600">Optional Add-ons:</span>
              {optionalFeeItems.map((fee) => (
                <label
                  key={fee.id}
                  className="inline-flex cursor-pointer items-center gap-1.5 text-slate-700"
                >
                  <input
                    type="checkbox"
                    checked={selectedFeeIds.includes(fee.id)}
                    onChange={() => toggleOptionalFee(fee.id)}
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

          <div className="overflow-x-auto rounded-lg border border-slate-200">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 text-[11px] uppercase tracking-wider text-slate-500">
                <tr>
                  <th className="px-3 py-2">Fee Item</th>
                  <th className="px-3 py-2">Category</th>
                  <th className="px-3 py-2 text-right">Unit</th>
                  <th className="px-3 py-2 text-right">Qty</th>
                  <th className="px-3 py-2 text-right">Subtotal</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 tabular-nums">
                {feeCalculation.lineItems.length === 0 ? (
                  <tr>
                    <td
                      colSpan={5}
                      className="px-3 py-3 text-center text-slate-500"
                    >
                      No active fee items configured for {cos.cosType} CoS.
                    </td>
                  </tr>
                ) : (
                  feeCalculation.lineItems.map((item) => (
                    <tr key={item.feeId}>
                      <td className="px-3 py-2 font-medium text-slate-800">
                        {item.name}
                      </td>
                      <td className="px-3 py-2 text-slate-500">{item.category}</td>
                      <td className="px-3 py-2 text-right text-slate-700">
                        {formatCurrencyGbp(item.unitAmountGbp)}
                      </td>
                      <td className="px-3 py-2 text-right text-slate-700">
                        {item.quantity}
                      </td>
                      <td className="px-3 py-2 text-right font-semibold text-slate-900">
                        {formatCurrencyGbp(item.totalGbp)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
              <tfoot className="border-t border-slate-200 bg-slate-50/80 text-xs font-bold tabular-nums">
                <tr>
                  <td colSpan={4} className="px-3 py-2.5 text-right text-slate-700">
                    Total Payable
                  </td>
                  <td className="px-3 py-2.5 text-right text-[#1a365d]">
                    {formatCurrencyGbp(feeCalculation.totalPayableGbp)}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        </div>

        {/* Section 2: Manual Payment Status Dropdown & Details */}
        <form
          onSubmit={handleSaveStatus}
          className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-3.5"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[#1a365d]">
              <CreditCard className="h-4 w-4 text-[#d4af37]" />
              Manual Payment Status &amp; Settlement
            </div>
            {resolvedCurrent.verifiedByName && (
              <span className="text-[11px] text-slate-500">
                Last updated by <strong>{resolvedCurrent.verifiedByName}</strong>
                {resolvedCurrent.verifiedAt
                  ? ` · ${formatDateTime(resolvedCurrent.verifiedAt)}`
                  : ""}
              </span>
            )}
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-700">
                Payment Status *
              </label>
              <select
                value={paymentStatus}
                onChange={(e) =>
                  setPaymentStatus(e.target.value as CosPaymentStatus)
                }
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-[#1a365d]"
              >
                <option value="Pending">Unpaid (Pending)</option>
                <option value="Paid">Paid</option>
                <option value="Failed">Failed</option>
                <option value="Refunded">Refunded</option>
              </select>
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">
                Payment Method
              </label>
              <select
                value={paymentMethodId}
                onChange={(e) => handleMethodChange(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium"
              >
                {activeMethods.length === 0 && (
                  <option value="">Manual Settlement</option>
                )}
                {activeMethods.map((m) => (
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
                        cos.cosNumber,
                        undefined,
                        selectedMethod?.referencePrefix || "PAY"
                      )
                    )
                  }
                  title="Generate Payment Reference"
                  className="inline-flex shrink-0 items-center rounded-lg border border-slate-300 bg-white px-2.5 text-slate-600 hover:bg-slate-100"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          </div>

          {selectedMethod && (
            <div className="rounded-xl border border-[#1a365d]/20 bg-white p-3 text-xs space-y-1.5">
              <div className="inline-flex items-center gap-1.5 font-semibold text-[#1a365d]">
                <Info className="h-3.5 w-3.5 text-[#d4af37]" />
                {selectedMethod.name} Details
              </div>
              {selectedMethod.instructions && (
                <p className="text-slate-600 leading-relaxed">
                  {selectedMethod.instructions}
                </p>
              )}
              {selectedMethod.accountDetails && (
                <div className="rounded-lg bg-slate-50 px-2.5 py-1.5 font-mono text-[11px] text-slate-800">
                  {selectedMethod.accountDetails}
                </div>
              )}
            </div>
          )}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">
                Payer / Authorising Contact
              </label>
              <input
                value={payerName}
                onChange={(e) => setPayerName(e.target.value)}
                placeholder="Payer full name or finance team"
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
              />
            </div>

            {isCardMethod ? (
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">
                  Card Last 4 Digits (Optional)
                </label>
                <input
                  value={cardLast4}
                  maxLength={4}
                  inputMode="numeric"
                  onChange={(e) => setCardLast4(sanitizeCardLast4(e.target.value))}
                  placeholder="e.g. 4242"
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-xs tabular-nums"
                />
              </div>
            ) : (
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">
                  Payment / Finance Note (Optional)
                </label>
                <input
                  value={paymentNote}
                  onChange={(e) => setPaymentNote(e.target.value)}
                  placeholder="Bank settlement date or finance note"
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
                />
              </div>
            )}
          </div>

          {isCardMethod && (
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">
                Payment / Finance Note (Optional)
              </label>
              <input
                value={paymentNote}
                onChange={(e) => setPaymentNote(e.target.value)}
                placeholder="Optional card receipt reference or finance note"
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
              />
            </div>
          )}

          {paymentStatus === "Failed" && (
            <div>
              <label className="mb-1 block text-xs font-medium text-rose-800">
                Failure / Cancellation Reason *
              </label>
              <input
                value={rejectionReason}
                onChange={(e) => setRejectionReason(e.target.value)}
                placeholder="e.g. Transfer cancelled or amount mismatch"
                className="w-full rounded-lg border border-rose-300 bg-white px-3 py-2 text-xs"
              />
            </div>
          )}

          {(cos.status === "Draft" || cos.status === "Available") &&
            paymentStatus === "Paid" && (
              <label className="flex cursor-pointer items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-medium text-emerald-900">
                <input
                  type="checkbox"
                  checked={issueOnPayment}
                  onChange={(e) => setIssueOnPayment(e.target.checked)}
                  className="h-4 w-4 rounded border-emerald-400 text-emerald-700"
                />
                <span>
                  {cos.workerId
                    ? `Issue CoS immediately when Paid (updates status from ${cos.status} to Assigned)`
                    : "Mark Draft CoS as Available immediately when Paid"}
                </span>
              </label>
            )}

          <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#1a365d] px-4 py-2 text-xs font-semibold text-white hover:bg-[#13294b] disabled:opacity-60"
            >
              <CheckCircle2 className="h-3.5 w-3.5 text-[#d4af37]" />
              {saving ? "Saving..." : `Save Status (${formatPaymentStatusLabel(paymentStatus)})`}
            </button>
          </div>
        </form>

        {/* Section 3: Transaction History for this CoS */}
        <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-2.5">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-600">
              CoS Payment Transaction History ({cosHistory.length})
            </h3>
            {resolvedCurrent.receiptNumber && (
              <span className="font-mono text-[11px] font-semibold text-[#1a365d]">
                Receipt: {resolvedCurrent.receiptNumber}
              </span>
            )}
          </div>

          {cosHistory.length === 0 ? (
            <p className="text-xs text-slate-500">
              {resolvedCurrent.paymentReference
                ? `Current record: ${resolvedCurrent.paymentMethod || "Manual"} · Ref ${resolvedCurrent.paymentReference} · ${formatPaymentStatusLabel(resolvedCurrent.paymentStatus)} (${formatCurrencyGbp(resolvedCurrent.totalAmountGbp)})`
                : "No payment transactions logged for this CoS yet."}
            </p>
          ) : (
            <div className="space-y-2 max-h-48 overflow-y-auto pr-1">
              {cosHistory.map((tx) => (
                <div
                  key={tx.id}
                  className="flex flex-col justify-between gap-2 rounded-lg border border-slate-100 bg-slate-50 px-3 py-2 text-xs sm:flex-row sm:items-center"
                >
                  <div className="space-y-0.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-mono font-semibold text-[#1a365d]">
                        {tx.receiptNumber}
                      </span>
                      <StatusBadge
                        label={formatPaymentStatusLabel(tx.paymentStatus)}
                        dot={false}
                        className="px-2 py-0 text-[10px]"
                      />
                      <span className="font-semibold text-slate-900 tabular-nums">
                        {formatCurrencyGbp(tx.totalPayableGbp)}
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-500">
                      {tx.paymentMethodName} · Ref {tx.paymentReference} · Recorded by{" "}
                      {tx.verifiedByName || tx.submittedByName} ({formatDateTime(tx.updatedAt || tx.submittedAt)})
                    </div>
                    {tx.rejectionReason && (
                      <div className="text-[11px] text-rose-700">
                        Reason: {tx.rejectionReason}
                      </div>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Footer Actions */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 pt-3">
          <button
            type="button"
            onClick={() => void handleDownloadReceipt()}
            disabled={downloadingReceipt}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-[#1a365d] hover:bg-slate-50 disabled:opacity-60 whitespace-nowrap"
          >
            <Download className="h-3.5 w-3.5 text-[#d4af37]" />
            {downloadingReceipt ? "Generating Receipt..." : "Download Receipt PDF"}
          </button>

          <button
            type="button"
            onClick={onClose}
            className="inline-flex items-center gap-1.5 rounded-xl bg-[#1a365d] px-4 py-2 text-xs font-semibold text-white hover:bg-[#13294b]"
          >
            <Receipt className="h-3.5 w-3.5 text-[#d4af37]" />
            Close
          </button>
        </div>
      </div>
    </Modal>
  );
}
