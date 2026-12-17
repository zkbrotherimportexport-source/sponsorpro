"use client";

import { useEffect, useMemo, useState } from "react";
import {
  CheckCircle2,
  CreditCard,
  Download,
  Lock,
  Receipt,
  RefreshCw,
} from "lucide-react";
import { useAuth } from "@/context/AuthContext";
import { useData } from "@/context/DataContext";
import { Modal } from "@/components/ui/Modal";
import { StatusBadge } from "@/components/ui/Badge";
import {
  calculateCosFeeBreakdown,
  COS_FEE_GBM_GBP,
  COS_FEE_TIERS,
  COS_PAYMENT_METHODS,
  COS_PAYMENT_STATUSES,
  COS_PRIORITY_FEE_GBP,
  COS_SPONSOR_SIZES,
  generateCosPaymentReference,
  resolveCosPayment,
  sanitizeCardLast4,
} from "@/lib/cos-payment";
import { exportReportToPdf } from "@/lib/exports/pdf";
import { recordCosPayment } from "@/lib/firebase/firestore-service";
import { cosPaymentSchema } from "@/lib/schemas";
import { formatCurrencyGbp, formatDateTime, getFriendlyErrorMessage } from "@/lib/utils";
import type {
  CosAllocation,
  CosFeeTier,
  CosPaymentMethod,
  CosPaymentStatus,
  CosSponsorSize,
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
  const { actor, permissions, permissionError } = useAuth();
  const { orgSettings, syncError } = useData();

  const [paymentStatus, setPaymentStatus] = useState<CosPaymentStatus>("Paid");
  const [feeTier, setFeeTier] = useState<CosFeeTier>("Worker / GBM (£525)");
  const [customCosFeeGbp, setCustomCosFeeGbp] = useState<string>(String(COS_FEE_GBM_GBP));
  const [sponsorSize, setSponsorSize] = useState<CosSponsorSize>("Small / Charitable");
  const [iscDurationYears, setIscDurationYears] = useState<number>(1);
  const [iscExempt, setIscExempt] = useState<boolean>(false);
  const [priorityService, setPriorityService] = useState<boolean>(false);
  const [paymentMethod, setPaymentMethod] = useState<CosPaymentMethod | "">("GOV.UK Pay (Card)");
  const [paymentReference, setPaymentReference] = useState<string>("");
  const [payerName, setPayerName] = useState<string>("");
  const [cardLast4, setCardLast4] = useState<string>("");
  const [paymentNotes, setPaymentNotes] = useState<string>("");
  const [issueOnPayment, setIssueOnPayment] = useState<boolean>(true);
  const [editingPaidRecord, setEditingPaidRecord] = useState<boolean>(false);

  const [saving, setSaving] = useState(false);
  const [downloadingReceipt, setDownloadingReceipt] = useState(false);
  const [formErr, setFormErr] = useState<string | null>(null);

  useEffect(() => {
    if (!cos || !open) return;
    const resolved = resolveCosPayment(cos);
    setFormErr(null);
    setFeeTier(resolved.feeTier);
    setCustomCosFeeGbp(String(resolved.cosFeeGbp));
    setSponsorSize(resolved.sponsorSize);
    setIscDurationYears(resolved.iscDurationYears || 1);
    setIscExempt(resolved.iscExempt);
    setPriorityService(resolved.priorityService);
    setPaymentMethod(resolved.paymentMethod || "GOV.UK Pay (Card)");
    setPaymentReference(
      resolved.paymentReference || generateCosPaymentReference(cos.cosNumber)
    );
    setPayerName(resolved.payerName || actor?.name || "");
    setCardLast4(resolved.cardLast4 || "");
    setPaymentNotes(resolved.paymentNotes || "");
    setIssueOnPayment(cos.status === "Draft" || cos.status === "Available");

    if (resolved.paymentStatus === "Paid" || resolved.paymentStatus === "Waived") {
      setPaymentStatus(resolved.paymentStatus);
      setEditingPaidRecord(false);
    } else {
      setPaymentStatus("Paid");
      setEditingPaidRecord(true);
    }
  }, [cos, open, actor?.name]);

  const breakdown = useMemo(
    () =>
      calculateCosFeeBreakdown({
        feeTier,
        customCosFeeGbp: Number(customCosFeeGbp),
        sponsorSize,
        durationYears: iscDurationYears,
        iscExempt,
        priorityService,
      }),
    [feeTier, customCosFeeGbp, sponsorSize, iscDurationYears, iscExempt, priorityService]
  );

  if (!cos) return null;

  const resolvedCurrent = resolveCosPayment(cos);
  const showReceiptView =
    !permissions.canManageCos ||
    (!editingPaidRecord &&
      (resolvedCurrent.paymentStatus === "Paid" ||
        resolvedCurrent.paymentStatus === "Waived"));

  const isCardMethod =
    paymentMethod === "GOV.UK Pay (Card)" || paymentMethod === "Corporate Card";

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormErr(null);
    if (!actor) {
      setFormErr(
        permissionError || syncError || "Account sync is required before recording payment."
      );
      return;
    }
    if (!permissions.canManageCos) {
      setFormErr("Only Managers or Administrators can process or update CoS payments.");
      return;
    }

    const parsed = cosPaymentSchema.safeParse({
      paymentStatus,
      feeTier,
      sponsorSize,
      iscDurationYears: breakdown.iscDurationYears,
      iscExempt: breakdown.iscExempt,
      priorityService: breakdown.priorityService,
      cosFeeGbp: breakdown.cosFeeGbp,
      iscFeeGbp: breakdown.iscFeeGbp,
      priorityFeeGbp: breakdown.priorityFeeGbp,
      paymentAmountGbp:
        paymentStatus === "Waived" ? 0 : breakdown.totalAmountGbp,
      paymentMethod: paymentStatus === "Waived" ? "" : paymentMethod,
      paymentReference:
        paymentStatus === "Waived"
          ? paymentReference || `WAIVED-${cos.cosNumber}`
          : paymentReference,
      payerName,
      cardLast4: isCardMethod ? sanitizeCardLast4(cardLast4) : "",
      paymentNotes,
    });

    if (!parsed.success) {
      setFormErr(parsed.error.issues[0]?.message || "Check payment fields.");
      return;
    }

    setSaving(true);
    try {
      const result = await recordCosPayment(
        cos.id,
        parsed.data,
        { issueOnPayment },
        actor
      );
      const statusMsg =
        result.nextStatus !== cos.status
          ? ` and CoS status updated to ${result.nextStatus}`
          : "";
      onSuccess(
        `Payment ${parsed.data.paymentStatus} (${formatCurrencyGbp(parsed.data.paymentAmountGbp)}) recorded for ${cos.cosNumber}${statusMsg}.`
      );
      onClose();
    } catch (err) {
      setFormErr(getFriendlyErrorMessage(err, "Failed to record CoS payment."));
    } finally {
      setSaving(false);
    }
  };

  const handleDownloadReceipt = async () => {
    setFormErr(null);
    if (!actor) {
      setFormErr(
        permissionError || syncError || "Account sync is required before exporting receipt."
      );
      return;
    }
    setDownloadingReceipt(true);
    try {
      const summary = showReceiptView ? resolvedCurrent : {
        ...resolvedCurrent,
        ...breakdown,
        paymentStatus,
        paymentMethod,
        paymentReference,
        payerName,
        cardLast4,
      };
      await exportReportToPdf({
        title: `CoS Payment Receipt · ${cos.cosNumber}`,
        subtitle: `Sponsor Licence ${orgSettings.sponsorLicenceNumber} · ${cos.workerName || "Unassigned Worker"} (${cos.jobTitle})`,
        generatedBy: `${actor.name} (${actor.role})`,
        summaryCards: [
          { label: "CoS Reference", value: cos.cosNumber },
          { label: "Payment Status", value: summary.paymentStatus },
          { label: "Total Fee", value: formatCurrencyGbp(summary.totalAmountGbp) },
          { label: "Payment Ref", value: summary.paymentReference || "Pending" },
        ],
        columns: ["Fee Item", "Details", "Amount (GBP)"],
        rows: [
          [
            "Certificate of Sponsorship Fee",
            `${summary.feeTier} · ${cos.cosType} CoS`,
            formatCurrencyGbp(summary.cosFeeGbp),
          ],
          [
            "Immigration Skills Charge (ISC)",
            summary.iscExempt
              ? "Exempt / Zero-rated"
              : `${summary.sponsorSize} · ${summary.iscDurationYears} yr(s)`,
            formatCurrencyGbp(summary.iscFeeGbp),
          ],
          [
            "Priority Allocation Service",
            summary.priorityService ? "Priority processing selected" : "Standard service",
            formatCurrencyGbp(summary.priorityFeeGbp),
          ],
          [
            "Settlement Details",
            `${summary.paymentMethod || "N/A"}${summary.cardLast4 ? ` (···· ${summary.cardLast4})` : ""}${summary.paidAt ? ` · Paid ${formatDateTime(summary.paidAt)}` : ""}`,
            formatCurrencyGbp(summary.totalAmountGbp),
          ],
        ],
        fileName: `cos-payment-receipt-${cos.cosNumber}.pdf`,
      });
    } catch (err) {
      setFormErr(getFriendlyErrorMessage(err, "Failed to download receipt PDF."));
    } finally {
      setDownloadingReceipt(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="lg"
      title={
        showReceiptView
          ? `CoS Fee Breakdown & Receipt · ${cos.cosNumber}`
          : `CoS Issuance Payment · ${cos.cosNumber}`
      }
      subtitle="Calculate UKVI CoS & Immigration Skills Charge (ISC) fees, record settlement, and issue CoS"
    >
      <div className="space-y-4">
        {formErr && (
          <div className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-800">
            {formErr}
          </div>
        )}

        {/* CoS Record Summary Header */}
        <div className="flex flex-col gap-2 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono text-sm font-bold text-[#1a365d]">
                {cos.cosNumber}
              </span>
              <span className="text-xs text-slate-400">·</span>
              <span className="text-xs font-semibold text-slate-800">
                {cos.cosType} CoS
              </span>
              <span className="text-xs text-slate-400">·</span>
              <span className="text-xs text-slate-600">
                {cos.workerName || "Unassigned"}
              </span>
            </div>
            <div className="mt-0.5 text-[11px] text-slate-500">
              {cos.jobTitle} (SOC {cos.socCode}) · {cos.branch}
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <StatusBadge label={cos.status} />
            <StatusBadge label={resolvedCurrent.paymentStatus} />
          </div>
        </div>

        {showReceiptView ? (
          <div className="space-y-4">
            <div className="rounded-xl border border-slate-200 bg-white divide-y divide-slate-100">
              <div className="flex items-center justify-between px-4 py-3">
                <div className="flex items-center gap-2">
                  {resolvedCurrent.paymentStatus === "Paid" ? (
                    <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                  ) : (
                    <Receipt className="h-4 w-4 text-[#1a365d]" />
                  )}
                  <span className="text-xs font-semibold text-slate-900">
                    UKVI CoS Fee &amp; Payment Summary
                  </span>
                </div>
                <span className="text-base font-bold text-[#1a365d] tabular-nums">
                  {formatCurrencyGbp(resolvedCurrent.totalAmountGbp)}
                </span>
              </div>

              <div className="grid grid-cols-1 gap-3 px-4 py-3 text-xs sm:grid-cols-2">
                <div className="flex items-start justify-between gap-3 sm:block">
                  <span className="text-slate-500 shrink-0">CoS Assignment Fee</span>
                  <div className="text-right font-semibold text-slate-800 tabular-nums sm:text-left">
                    {formatCurrencyGbp(resolvedCurrent.cosFeeGbp)}{" "}
                    <span className="font-normal text-slate-500">
                      ({resolvedCurrent.feeTier})
                    </span>
                  </div>
                </div>
                <div className="flex items-start justify-between gap-3 sm:block">
                  <span className="text-slate-500 shrink-0">Immigration Skills Charge</span>
                  <div className="text-right font-semibold text-slate-800 tabular-nums sm:text-left">
                    {resolvedCurrent.iscExempt
                      ? "£0 (ISC Exempt)"
                      : `${formatCurrencyGbp(resolvedCurrent.iscFeeGbp)} (${resolvedCurrent.sponsorSize} · ${resolvedCurrent.iscDurationYears} yr)`}
                  </div>
                </div>
                <div className="flex items-start justify-between gap-3 sm:block">
                  <span className="text-slate-500 shrink-0">Priority Allocation Fee</span>
                  <div className="text-right font-semibold text-slate-800 tabular-nums sm:text-left">
                    {formatCurrencyGbp(resolvedCurrent.priorityFeeGbp)}
                  </div>
                </div>
                <div className="flex items-start justify-between gap-3 sm:block">
                  <span className="text-slate-500 shrink-0">Payment Method</span>
                  <div className="text-right font-semibold text-slate-800 sm:text-left">
                    {resolvedCurrent.paymentMethod || "Not specified"}
                    {resolvedCurrent.cardLast4
                      ? ` ···· ${resolvedCurrent.cardLast4}`
                      : ""}
                  </div>
                </div>
                <div className="flex items-start justify-between gap-3 sm:block">
                  <span className="text-slate-500 shrink-0">UKVI Payment Reference</span>
                  <div className="text-right font-mono font-semibold text-[#1a365d] sm:text-left">
                    {resolvedCurrent.paymentReference || "—"}
                  </div>
                </div>
                <div className="flex items-start justify-between gap-3 sm:block">
                  <span className="text-slate-500 shrink-0">Recorded By / Date</span>
                  <div className="text-right font-medium text-slate-800 tabular-nums sm:text-left">
                    {resolvedCurrent.paidByName || "Compliance Officer"}
                    {resolvedCurrent.paidAt
                      ? ` · ${formatDateTime(resolvedCurrent.paidAt)}`
                      : ""}
                  </div>
                </div>
              </div>

              {resolvedCurrent.paymentNotes && (
                <div className="px-4 py-2.5 text-xs text-slate-600">
                  <span className="font-medium text-slate-700">Notes: </span>
                  {resolvedCurrent.paymentNotes}
                </div>
              )}
            </div>

            {!permissions.canManageCos && (
              <div className="flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs text-slate-600">
                <Lock className="h-4 w-4 shrink-0 text-slate-400" />
                <span>
                  Read-only view. Only Administrators or Managers can submit or modify CoS payments.
                </span>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 pt-3">
              <button
                type="button"
                onClick={() => void handleDownloadReceipt()}
                disabled={downloadingReceipt}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-[#1a365d] hover:bg-slate-50 disabled:opacity-60 whitespace-nowrap"
              >
                <Download className="h-3.5 w-3.5 text-[#d4af37]" />
                {downloadingReceipt ? "Generating PDF..." : "Download Receipt PDF"}
              </button>
              <div className="flex items-center gap-2">
                {permissions.canManageCos && (
                  <button
                    type="button"
                    onClick={() => setEditingPaidRecord(true)}
                    className="rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap"
                  >
                    Edit Payment / Refund
                  </button>
                )}
                <button
                  type="button"
                  onClick={onClose}
                  className="rounded-xl bg-[#1a365d] px-4 py-2 text-xs font-semibold text-white hover:bg-[#13294b] whitespace-nowrap"
                >
                  Close
                </button>
              </div>
            </div>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4">
            {/* Fee Breakdown Builder */}
            <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-800">
                  UKVI CoS Fee &amp; Immigration Skills Charge (ISC) Calculator
                </span>
                <span className="text-sm font-bold text-[#1a365d] tabular-nums">
                  Total: {formatCurrencyGbp(paymentStatus === "Waived" ? 0 : breakdown.totalAmountGbp)}
                </span>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">
                    CoS Fee Tier
                  </label>
                  <select
                    value={feeTier}
                    onChange={(e) => setFeeTier(e.target.value as CosFeeTier)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
                  >
                    {COS_FEE_TIERS.map((tier) => (
                      <option key={tier} value={tier}>
                        {tier}
                      </option>
                    ))}
                  </select>
                </div>

                {feeTier === "Custom" ? (
                  <div>
                    <label className="mb-1 block text-xs font-medium text-slate-700">
                      Custom CoS Fee (£)
                    </label>
                    <input
                      type="number"
                      min={0}
                      value={customCosFeeGbp}
                      onChange={(e) => setCustomCosFeeGbp(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs tabular-nums"
                    />
                  </div>
                ) : (
                  <div>
                    <label className="mb-1 block text-xs font-medium text-slate-700">
                      Sponsor Size (ISC Rate)
                    </label>
                    <select
                      value={sponsorSize}
                      onChange={(e) => setSponsorSize(e.target.value as CosSponsorSize)}
                      disabled={iscExempt}
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs disabled:bg-slate-100"
                    >
                      {COS_SPONSOR_SIZES.map((sz) => (
                        <option key={sz} value={sz}>
                          {sz} ({sz === "Medium / Large" ? "£1,320/yr" : "£364/yr"})
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                {feeTier === "Custom" && (
                  <div>
                    <label className="mb-1 block text-xs font-medium text-slate-700">
                      Sponsor Size (ISC Rate)
                    </label>
                    <select
                      value={sponsorSize}
                      onChange={(e) => setSponsorSize(e.target.value as CosSponsorSize)}
                      disabled={iscExempt}
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs disabled:bg-slate-100"
                    >
                      {COS_SPONSOR_SIZES.map((sz) => (
                        <option key={sz} value={sz}>
                          {sz} ({sz === "Medium / Large" ? "£1,320/yr" : "£364/yr"})
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">
                    Sponsorship Duration (Years)
                  </label>
                  <select
                    value={iscDurationYears}
                    onChange={(e) => setIscDurationYears(Number(e.target.value))}
                    disabled={iscExempt}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs disabled:bg-slate-100"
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
                    Payment Action / Status
                  </label>
                  <select
                    value={paymentStatus}
                    onChange={(e) => setPaymentStatus(e.target.value as CosPaymentStatus)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold"
                  >
                    {COS_PAYMENT_STATUSES.map((st) => (
                      <option key={st} value={st}>
                        {st === "Paid"
                          ? "Paid (Confirm Settlement)"
                          : st === "Waived"
                            ? "Waived / Fee Exempt"
                            : st}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="flex flex-wrap gap-4 pt-1 text-xs">
                <label className="inline-flex cursor-pointer items-center gap-2 text-slate-700">
                  <input
                    type="checkbox"
                    checked={iscExempt}
                    onChange={(e) => setIscExempt(e.target.checked)}
                    className="h-4 w-4 rounded border-slate-300 text-[#1a365d]"
                  />
                  ISC Exempt Route / SOC (No Immigration Skills Charge)
                </label>
                <label className="inline-flex cursor-pointer items-center gap-2 text-slate-700">
                  <input
                    type="checkbox"
                    checked={priorityService}
                    onChange={(e) => setPriorityService(e.target.checked)}
                    className="h-4 w-4 rounded border-slate-300 text-[#1a365d]"
                  />
                  Priority CoS Service (+{formatCurrencyGbp(COS_PRIORITY_FEE_GBP)})
                </label>
              </div>

              {/* Breakdown Strip */}
              <div className="grid grid-cols-3 gap-2 border-t border-slate-100 pt-2.5 text-[11px] text-slate-600 tabular-nums">
                <div>
                  CoS Fee:{" "}
                  <strong className="text-slate-900">
                    {formatCurrencyGbp(breakdown.cosFeeGbp)}
                  </strong>
                </div>
                <div>
                  ISC Charge:{" "}
                  <strong className="text-slate-900">
                    {formatCurrencyGbp(breakdown.iscFeeGbp)}
                  </strong>
                </div>
                <div>
                  Priority:{" "}
                  <strong className="text-slate-900">
                    {formatCurrencyGbp(breakdown.priorityFeeGbp)}
                  </strong>
                </div>
              </div>
            </div>

            {/* Payment Method & Settlement Details */}
            {paymentStatus !== "Waived" && (
              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-3">
                <div className="flex items-center gap-2 text-xs font-semibold text-slate-800">
                  <CreditCard className="h-4 w-4 text-[#1a365d]" />
                  Payment Method &amp; Reference
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-xs font-medium text-slate-700">
                      Payment Method {paymentStatus === "Paid" ? "*" : ""}
                    </label>
                    <select
                      value={paymentMethod}
                      onChange={(e) =>
                        setPaymentMethod(e.target.value as CosPaymentMethod)
                      }
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
                    >
                      <option value="">— Select Payment Method —</option>
                      {COS_PAYMENT_METHODS.map((m) => (
                        <option key={m} value={m}>
                          {m}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="mb-1 block text-xs font-medium text-slate-700">
                      UKVI Payment Reference {paymentStatus === "Paid" ? "*" : ""}
                    </label>
                    <div className="flex gap-1.5">
                      <input
                        value={paymentReference}
                        onChange={(e) => setPaymentReference(e.target.value)}
                        placeholder="UKVI-PAY-..."
                        className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-xs uppercase"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          setPaymentReference(
                            generateCosPaymentReference(cos.cosNumber)
                          )
                        }
                        title="Generate Payment Reference"
                        className="inline-flex shrink-0 items-center rounded-lg border border-slate-300 bg-white px-2.5 text-slate-600 hover:bg-slate-100"
                      >
                        <RefreshCw className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>

                  <div>
                    <label className="mb-1 block text-xs font-medium text-slate-700">
                      Authorising Officer / Payer Name
                    </label>
                    <input
                      value={payerName}
                      onChange={(e) => setPayerName(e.target.value)}
                      placeholder="Officer or finance contact"
                      className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
                    />
                  </div>

                  {isCardMethod && (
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
                  )}
                </div>

                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">
                    Finance / UKVI Receipt Notes
                  </label>
                  <input
                    value={paymentNotes}
                    onChange={(e) => setPaymentNotes(e.target.value)}
                    placeholder="Optional invoice number or GOV.UK Pay transaction note"
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
                  />
                </div>
              </div>
            )}

            {(cos.status === "Draft" || cos.status === "Available") &&
              paymentStatus === "Paid" && (
                <label className="flex cursor-pointer items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50/70 px-3.5 py-2.5 text-xs font-medium text-emerald-900">
                  <input
                    type="checkbox"
                    checked={issueOnPayment}
                    onChange={(e) => setIssueOnPayment(e.target.checked)}
                    className="h-4 w-4 rounded border-emerald-400 text-emerald-700"
                  />
                  <span>
                    {cos.workerId
                      ? `Issue CoS immediately upon payment (updates status from ${cos.status} to Assigned)`
                      : `Mark Draft CoS as Available immediately upon payment`}
                  </span>
                </label>
              )}

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 pt-4">
              {resolvedCurrent.paymentStatus === "Paid" ||
              resolvedCurrent.paymentStatus === "Waived" ? (
                <button
                  type="button"
                  onClick={() => setEditingPaidRecord(false)}
                  className="text-xs font-semibold text-slate-600 hover:underline whitespace-nowrap"
                >
                  Back to Receipt
                </button>
              ) : (
                <span className="text-[11px] text-slate-500">
                  Saved securely to sponsorship ledger &amp; audit trail
                </span>
              )}

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="rounded-xl border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[#1a365d] px-4 py-2 text-xs font-semibold text-white hover:bg-[#13294b] disabled:opacity-60 whitespace-nowrap"
                >
                  <CreditCard className="h-3.5 w-3.5 text-[#d4af37]" />
                  {saving
                    ? "Processing..."
                    : paymentStatus === "Paid"
                      ? `Pay & Confirm (${formatCurrencyGbp(breakdown.totalAmountGbp)})`
                      : "Save Payment Details"}
                </button>
              </div>
            </div>
          </form>
        )}
      </div>
    </Modal>
  );
}
