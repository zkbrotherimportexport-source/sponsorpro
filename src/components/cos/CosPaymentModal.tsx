"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  CreditCard,
  Download,
  ExternalLink,
  FileCheck2,
  Info,
  Lock,
  Receipt,
  RefreshCw,
  ShieldCheck,
  Upload,
  XCircle,
} from "lucide-react";
import { useAuth } from "@/context/AuthContext";
import { useData } from "@/context/DataContext";
import { Modal } from "@/components/ui/Modal";
import { StatusBadge } from "@/components/ui/Badge";
import {
  calculateDynamicCosFees,
  computeOutstandingBalance,
  generateCosPaymentReference,
  normalizeCosPaymentConfig,
  resolveCosPayment,
  sanitizeCardLast4,
} from "@/lib/cos-payment";
import { uploadToCloudinary, validateDocumentFile } from "@/lib/cloudinary/client";
import { exportReportToPdf } from "@/lib/exports/pdf";
import {
  submitCosPaymentSubmission,
  verifyCosPaymentTransaction,
} from "@/lib/firebase/firestore-service";
import {
  cosPaymentSubmissionSchema,
  cosVerificationDecisionSchema,
} from "@/lib/schemas";
import {
  formatCurrencyGbp,
  formatDateTime,
  getFriendlyErrorMessage,
} from "@/lib/utils";
import type { CosAllocation, CosPaymentTransaction } from "@/types";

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
  const { actor, permissions, permissionError, getIdToken } = useAuth();
  const {
    cosPaymentConfig,
    cosTransactions,
    integrationSettings,
    orgSettings,
    syncError,
  } = useData();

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

  // Submission & fee form state
  const [durationYears, setDurationYears] = useState<number>(1);
  const [selectedFeeIds, setSelectedFeeIds] = useState<string[]>([]);
  const [paymentMethodId, setPaymentMethodId] = useState<string>("");
  const [paymentReference, setPaymentReference] = useState<string>("");
  const [payerName, setPayerName] = useState<string>("");
  const [cardLast4, setCardLast4] = useState<string>("");
  const [submissionNote, setSubmissionNote] = useState<string>("");

  // Proof of payment state
  const [proofUrl, setProofUrl] = useState<string>("");
  const [proofFileName, setProofFileName] = useState<string>("");
  const [proofPublicId, setProofPublicId] = useState<string>("");
  const [uploadingProof, setUploadingProof] = useState<boolean>(false);
  const [uploadProgress, setUploadProgress] = useState<number>(0);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Admin verification state
  const [verificationConfirmed, setVerificationConfirmed] = useState<boolean>(false);
  const [verificationNote, setVerificationNote] = useState<string>("");
  const [rejectionReason, setRejectionReason] = useState<string>("");
  const [issueOnPayment, setIssueOnPayment] = useState<boolean>(true);

  const [saving, setSaving] = useState<boolean>(false);
  const [verifying, setVerifying] = useState<boolean>(false);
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
    setSubmissionNote(resolved.paymentNotes || "");
    setProofUrl(resolved.proofUrl || "");
    setProofFileName(resolved.proofFileName || "");
    setProofPublicId(cos.proofPublicId || "");
    setVerificationConfirmed(false);
    setVerificationNote(resolved.verificationNote || "");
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
      amountPaidGbp: resolvedCurrent?.amountPaidGbp || 0,
      paymentStatus: resolvedCurrent?.paymentStatus || "Pending",
    });
  }, [cos, normalizedConfig, durationYears, selectedFeeIds, resolvedCurrent]);

  const cosHistory = useMemo<CosPaymentTransaction[]>(() => {
    if (!cos) return [];
    return cosTransactions.filter(
      (t) => t.cosId === cos.id || t.cosNumber === cos.cosNumber
    );
  }, [cos, cosTransactions]);

  const latestTx = cosHistory[0] || null;

  if (!cos || !resolvedCurrent) return null;

  const isCardMethod = selectedMethod?.methodType === "Card Payment";
  const effectiveOutstanding =
    resolvedCurrent.paymentStatus === "Paid" &&
    resolvedCurrent.totalAmountGbp === feeCalculation.totalPayableGbp
      ? resolvedCurrent.outstandingBalanceGbp
      : computeOutstandingBalance(
          feeCalculation.totalPayableGbp,
          resolvedCurrent.paymentStatus === "Paid"
            ? resolvedCurrent.amountPaidGbp
            : 0,
          resolvedCurrent.paymentStatus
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

  const handleProofFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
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
        "File upload storage is not configured yet in Settings → System Config. You can paste a verified receipt HTTPS link below instead."
      );
      e.target.value = "";
      return;
    }

    setUploadingProof(true);
    setUploadProgress(15);
    try {
      const token = await getIdToken();
      const uploaded = await uploadToCloudinary({
        file,
        cloudName: integrationSettings.cloudinaryCloudName,
        uploadPreset: integrationSettings.cloudinaryUploadPreset,
        folder: `${integrationSettings.cloudinaryFolder || "sponsorpro/documents"}/cos-proofs`,
        authToken: token ?? undefined,
        onProgress: (pct) => setUploadProgress(pct),
      });
      setProofUrl(uploaded.secureUrl);
      setProofFileName(file.name);
      setProofPublicId(uploaded.publicId);
    } catch (err) {
      setFormErr(getFriendlyErrorMessage(err, "Failed to upload payment proof."));
    } finally {
      setUploadingProof(false);
      setUploadProgress(0);
      e.target.value = "";
    }
  };

  const handleSubmitPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormErr(null);

    if (!actor) {
      setFormErr(
        permissionError ||
          syncError ||
          "Account sync is required before submitting payment details."
      );
      return;
    }
    if (!selectedMethod) {
      setFormErr("No active payment method is configured. Ask an Administrator to configure payment methods in Settings.");
      return;
    }
    if (selectedMethod.requiresProof && !proofUrl.trim()) {
      setFormErr(
        `${selectedMethod.name} requires uploading a payment receipt or providing a verified proof URL before submission.`
      );
      return;
    }

    const parsed = cosPaymentSubmissionSchema.safeParse({
      paymentMethodId: selectedMethod.id,
      paymentMethodName: selectedMethod.name,
      paymentReference,
      payerName,
      cardLast4: isCardMethod ? sanitizeCardLast4(cardLast4) : "",
      proofUrl: proofUrl.trim(),
      proofFileName: proofFileName.trim() || (proofUrl.trim() ? "payment-receipt" : ""),
      submissionNote,
    });

    if (!parsed.success) {
      setFormErr(parsed.error.issues[0]?.message || "Check payment submission fields.");
      return;
    }

    setSaving(true);
    try {
      const res = await submitCosPaymentSubmission(
        {
          cosId: cos.id,
          cosNumber: cos.cosNumber,
          workerId: cos.workerId,
          workerName: cos.workerName,
          paymentMethodId: parsed.data.paymentMethodId,
          paymentMethodName: parsed.data.paymentMethodName,
          paymentReference: parsed.data.paymentReference,
          payerName: parsed.data.payerName,
          cardLast4: parsed.data.cardLast4,
          proofUrl: parsed.data.proofUrl,
          proofFileName: parsed.data.proofFileName,
          proofPublicId,
          feeLineItems: feeCalculation.lineItems,
          selectedFeeIds,
          durationYears,
          totalPayableGbp: feeCalculation.totalPayableGbp,
          submissionNote: parsed.data.submissionNote,
        },
        actor
      );
      onSuccess(
        `Payment submission ${res.receiptNumber} recorded as Pending (${proofUrl.trim() ? "Proof Pending Review" : "Awaiting Verification"}).`
      );
      onClose();
    } catch (err) {
      setFormErr(getFriendlyErrorMessage(err, "Failed to submit payment details."));
    } finally {
      setSaving(false);
    }
  };

  const handleAdminDecision = async (
    decision: "Paid" | "Failed" | "Refunded"
  ) => {
    setFormErr(null);
    if (!actor) {
      setFormErr(
        permissionError ||
          syncError ||
          "Account sync is required before verifying payments."
      );
      return;
    }
    if (!permissions.canVerifyCosPayments) {
      setFormErr("Only an Administrator can verify payment proofs or mark payments Paid, Failed, or Refunded.");
      return;
    }

    const parsed = cosVerificationDecisionSchema.safeParse({
      decision,
      verificationConfirmed,
      verificationNote,
      rejectionReason,
      issueOnPayment,
    });

    if (!parsed.success) {
      setFormErr(parsed.error.issues[0]?.message || "Check verification details.");
      return;
    }

    setVerifying(true);
    try {
      const result = await verifyCosPaymentTransaction(
        {
          cosId: cos.id,
          cosNumber: cos.cosNumber,
          transactionId: latestTx?.id || cos.latestTransactionId,
          decision: parsed.data.decision,
          verificationConfirmed: parsed.data.verificationConfirmed,
          verificationNote: parsed.data.verificationNote,
          rejectionReason: parsed.data.rejectionReason,
          requiresProof: Boolean(selectedMethod?.requiresProof),
          issueOnPayment,
          paymentMethodId: selectedMethod?.id || resolvedCurrent.paymentMethodId,
          paymentMethodName: selectedMethod?.name || resolvedCurrent.paymentMethod,
          paymentReference: paymentReference || resolvedCurrent.paymentReference,
          payerName: payerName || resolvedCurrent.payerName,
          cardLast4: isCardMethod ? sanitizeCardLast4(cardLast4) : "",
          proofUrl: proofUrl.trim() || resolvedCurrent.proofUrl,
          proofFileName: proofFileName.trim() || resolvedCurrent.proofFileName,
          proofPublicId,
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
        `CoS ${cos.cosNumber} marked ${decision} (Receipt ${result.receiptNumber}).${statusMsg}`
      );
      onClose();
    } catch (err) {
      setFormErr(getFriendlyErrorMessage(err, "Failed to save verification decision."));
    } finally {
      setVerifying(false);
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
      const activeItems =
        resolvedCurrent.feeLineItems.length > 0 &&
        resolvedCurrent.paymentStatus === "Paid"
          ? resolvedCurrent.feeLineItems
          : feeCalculation.lineItems;

      const receiptNum =
        latestTx?.receiptNumber ||
        resolvedCurrent.receiptNumber ||
        `RCPT-${cos.cosNumber}`;

      const rows: (string | number)[][] = activeItems.map((item) => [
        item.name,
        `${item.category}${item.perYear ? ` (${item.quantity} yr)` : ""}${item.optional ? " · Optional" : ""}`,
        formatCurrencyGbp(item.unitAmountGbp),
        item.quantity,
        formatCurrencyGbp(item.totalGbp),
      ]);

      rows.push([
        "Settlement Summary",
        `${selectedMethod?.name || resolvedCurrent.paymentMethod || "Manual"} · Ref: ${paymentReference || resolvedCurrent.paymentReference || "Pending"} · Verification: ${resolvedCurrent.proofStatus}`,
        "—",
        "—",
        formatCurrencyGbp(feeCalculation.totalPayableGbp),
      ]);

      if (resolvedCurrent.verifiedByName) {
        rows.push([
          "Verified By",
          `${resolvedCurrent.verifiedByName}${resolvedCurrent.verifiedAt ? ` (${formatDateTime(resolvedCurrent.verifiedAt)})` : ""}`,
          "—",
          "—",
          resolvedCurrent.paymentStatus,
        ]);
      }

      await exportReportToPdf({
        title: `CoS Payment Receipt · ${receiptNum}`,
        subtitle: `${orgSettings.companyName} (Licence ${orgSettings.sponsorLicenceNumber}) · CoS ${cos.cosNumber} · ${cos.workerName || "Unassigned"} · ${normalizedConfig.receiptIssuerNote}`,
        generatedBy: `${actor.name} (${actor.role})`,
        summaryCards: [
          { label: "Receipt #", value: receiptNum },
          { label: "Payment Status", value: resolvedCurrent.paymentStatus },
          {
            label: "Total Payable",
            value: formatCurrencyGbp(feeCalculation.totalPayableGbp),
          },
          {
            label: "Amount Paid",
            value: formatCurrencyGbp(resolvedCurrent.amountPaidGbp),
          },
          {
            label: "Outstanding",
            value: formatCurrencyGbp(effectiveOutstanding),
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
      title={`CoS Fee & Payment Verification · ${cos.cosNumber}`}
      subtitle="Review admin-configured fees, follow payment instructions, upload proof, and track verification status"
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
              <StatusBadge label={resolvedCurrent.paymentStatus} />
              <StatusBadge
                label={`Proof: ${resolvedCurrent.proofStatus}`}
                tone={
                  resolvedCurrent.proofStatus === "Verified"
                    ? "emerald"
                    : resolvedCurrent.proofStatus === "Rejected"
                      ? "rose"
                      : resolvedCurrent.proofStatus === "Pending Review"
                        ? "amber"
                        : "slate"
                }
                dot={false}
              />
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
                {formatCurrencyGbp(resolvedCurrent.amountPaidGbp)}
              </div>
            </div>
            <div>
              <div className="text-slate-400">Balance</div>
              <div
                className={`font-bold ${
                  effectiveOutstanding > 0 ? "text-amber-700" : "text-slate-700"
                }`}
              >
                {formatCurrencyGbp(effectiveOutstanding)}
              </div>
            </div>
          </div>
        </div>

        {/* Rejection Notice */}
        {resolvedCurrent.paymentStatus === "Failed" &&
          resolvedCurrent.rejectionReason && (
            <div className="flex items-start gap-2.5 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-900">
              <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
              <div>
                <span className="font-semibold">Previous Payment Proof Rejected: </span>
                {resolvedCurrent.rejectionReason}
              </div>
            </div>
          )}

        {/* Section 1: Dynamic Admin-Configured Fee Breakdown */}
        <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-xs font-bold uppercase tracking-wider text-[#1a365d]">
                Applicable CoS Fee Breakdown
              </h3>
              <p className="text-[11px] text-slate-500">
                Calculated dynamically from Admin-configured fee rules ({cos.cosType} CoS).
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

        {/* Section 2: Payment Method, Instructions & Proof Upload Form */}
        <form
          onSubmit={handleSubmitPayment}
          className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-3.5"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[#1a365d]">
              <CreditCard className="h-4 w-4 text-[#d4af37]" />
              Payment Method &amp; Proof Submission
            </div>
            <span className="text-[11px] font-medium text-slate-500">
              Manual confirmation only · Submitting places payment in Pending Review
            </span>
          </div>

          {/* Method Selection & Instructions */}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">
                Payment Method *
              </label>
              <select
                value={paymentMethodId}
                onChange={(e) => handleMethodChange(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-medium"
              >
                {activeMethods.length === 0 && (
                  <option value="">No active methods configured</option>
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
                Payment Reference *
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
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 font-semibold text-[#1a365d]">
                  <Info className="h-3.5 w-3.5 text-[#d4af37]" />
                  {selectedMethod.name} Instructions
                </span>
                <span
                  className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                    selectedMethod.requiresProof
                      ? "bg-amber-50 text-amber-800 border border-amber-200"
                      : "bg-slate-100 text-slate-600"
                  }`}
                >
                  {selectedMethod.requiresProof
                    ? "Receipt / Proof Required"
                    : "Proof Optional"}
                </span>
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
                Payer / Authorising Contact *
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
                  Submission Note
                </label>
                <input
                  value={submissionNote}
                  onChange={(e) => setSubmissionNote(e.target.value)}
                  placeholder="Bank remittance date or internal invoice #"
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
                />
              </div>
            )}
          </div>

          {isCardMethod && (
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">
                Submission Note
              </label>
              <input
                value={submissionNote}
                onChange={(e) => setSubmissionNote(e.target.value)}
                placeholder="Optional card receipt reference or finance note"
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
              />
            </div>
          )}

          {/* Proof of Payment Upload / Receipt Link */}
          <div className="rounded-xl border border-dashed border-slate-300 bg-white p-3.5 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs font-semibold text-slate-800">
                Payment Receipt / Proof of Payment{" "}
                {selectedMethod?.requiresProof ? (
                  <span className="text-rose-600">*</span>
                ) : (
                  <span className="font-normal text-slate-400">(Optional)</span>
                )}
              </div>
              <div className="flex items-center gap-2">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".pdf,.jpg,.jpeg,.png,.webp,.doc,.docx"
                  onChange={handleProofFileChange}
                  className="hidden"
                />
                <button
                  type="button"
                  disabled={uploadingProof}
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-[#1a365d] hover:bg-slate-100 disabled:opacity-60"
                >
                  <Upload className="h-3.5 w-3.5 text-[#d4af37]" />
                  {uploadingProof
                    ? `Uploading ${uploadProgress}%...`
                    : "Upload Receipt File"}
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <input
                type="url"
                value={proofUrl}
                onChange={(e) => setProofUrl(e.target.value)}
                placeholder="Or paste verified receipt link (https://...)"
                className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
              />
              <input
                value={proofFileName}
                onChange={(e) => setProofFileName(e.target.value)}
                placeholder="Receipt label (e.g. bank-remittance.pdf)"
                className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
              />
            </div>

            {proofUrl.trim() && (
              <div className="flex items-center justify-between gap-2 rounded-lg bg-emerald-50 px-3 py-1.5 text-xs text-emerald-900">
                <div className="flex items-center gap-1.5 truncate">
                  <FileCheck2 className="h-3.5 w-3.5 shrink-0 text-emerald-600" />
                  <span className="truncate font-medium">
                    {proofFileName || "Attached Payment Proof"}
                  </span>
                </div>
                <a
                  href={proofUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex shrink-0 items-center gap-1 font-semibold text-[#1a365d] hover:underline"
                >
                  Open Proof <ExternalLink className="h-3 w-3" />
                </a>
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <span className="text-[11px] text-slate-500">
              Submitting records a Pending transaction and notifies Admins for verification.
            </span>
            <button
              type="submit"
              disabled={saving || uploadingProof}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#1a365d] px-4 py-2 text-xs font-semibold text-white hover:bg-[#13294b] disabled:opacity-60"
            >
              <Upload className="h-3.5 w-3.5 text-[#d4af37]" />
              {saving
                ? "Submitting..."
                : "Submit Payment & Proof for Verification"}
            </button>
          </div>
        </form>

        {/* Section 3: Admin Verification & Settlement Gate */}
        <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[#1a365d]">
              <ShieldCheck className="h-4 w-4 text-emerald-700" />
              Admin Payment Verification &amp; Approval
            </div>
            {resolvedCurrent.verifiedByName && (
              <span className="text-[11px] text-slate-500">
                Last reviewed by <strong>{resolvedCurrent.verifiedByName}</strong>
                {resolvedCurrent.verifiedAt
                  ? ` · ${formatDateTime(resolvedCurrent.verifiedAt)}`
                  : ""}
              </span>
            )}
          </div>

          {!permissions.canVerifyCosPayments ? (
            <div className="flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs text-slate-600">
              <Lock className="h-4 w-4 shrink-0 text-slate-400" />
              <span>
                Only an Administrator can verify submitted proofs and mark a payment as Paid, Failed, or Refunded.
              </span>
            </div>
          ) : (
            <div className="space-y-3">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">
                    Admin Verification Note
                  </label>
                  <input
                    value={verificationNote}
                    onChange={(e) => setVerificationNote(e.target.value)}
                    placeholder="Bank statement matched / receipt ref verified..."
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">
                    Rejection / Failure Reason (required if rejecting)
                  </label>
                  <input
                    value={rejectionReason}
                    onChange={(e) => setRejectionReason(e.target.value)}
                    placeholder="e.g. Receipt amount mismatch or unreadable proof"
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
                  />
                </div>
              </div>

              <div className="space-y-2 rounded-xl border border-emerald-200 bg-emerald-50/70 p-3 text-xs">
                <label className="flex cursor-pointer items-start gap-2 font-semibold text-emerald-950">
                  <input
                    type="checkbox"
                    checked={verificationConfirmed}
                    onChange={(e) => setVerificationConfirmed(e.target.checked)}
                    className="mt-0.5 h-4 w-4 rounded border-emerald-400 text-emerald-700"
                  />
                  <span>
                    I confirm that payment funds and/or proof of payment for{" "}
                    {formatCurrencyGbp(feeCalculation.totalPayableGbp)} have been independently verified.
                  </span>
                </label>

                {(cos.status === "Draft" || cos.status === "Available") && (
                  <label className="flex cursor-pointer items-center gap-2 text-emerald-900">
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
              </div>

              {selectedMethod?.requiresProof && !proofUrl.trim() && (
                <div className="flex items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-[11px] text-amber-900">
                  <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-600" />
                  <span>
                    {selectedMethod.name} requires a payment proof before approving as Paid.
                  </span>
                </div>
              )}

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={
                    verifying ||
                    !verificationConfirmed ||
                    Boolean(selectedMethod?.requiresProof && !proofUrl.trim())
                  }
                  onClick={() => void handleAdminDecision("Paid")}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-50"
                >
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  {verifying ? "Processing..." : "Verify & Mark Paid"}
                </button>
                <button
                  type="button"
                  disabled={verifying || rejectionReason.trim().length < 3}
                  onClick={() => void handleAdminDecision("Failed")}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-rose-700 disabled:opacity-50"
                >
                  <XCircle className="h-3.5 w-3.5" />
                  Reject Proof (Mark Failed)
                </button>
                <button
                  type="button"
                  disabled={verifying}
                  onClick={() => void handleAdminDecision("Refunded")}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                >
                  Mark Refunded
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Section 4: Transaction History for this CoS */}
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
                ? `Current record: ${resolvedCurrent.paymentMethod || "Manual"} · Ref ${resolvedCurrent.paymentReference} · ${resolvedCurrent.paymentStatus} (${formatCurrencyGbp(resolvedCurrent.totalAmountGbp)})`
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
                        label={tx.paymentStatus}
                        dot={false}
                        className="px-2 py-0 text-[10px]"
                      />
                      <StatusBadge
                        label={tx.proofStatus}
                        dot={false}
                        className="px-2 py-0 text-[10px]"
                      />
                      <span className="font-semibold text-slate-900 tabular-nums">
                        {formatCurrencyGbp(tx.totalPayableGbp)}
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-500">
                      {tx.paymentMethodName} · Ref {tx.paymentReference} · Submitted by{" "}
                      {tx.submittedByName} ({formatDateTime(tx.submittedAt)})
                    </div>
                    {tx.rejectionReason && (
                      <div className="text-[11px] text-rose-700">
                        Reason: {tx.rejectionReason}
                      </div>
                    )}
                  </div>
                  {tx.proofUrl && (
                    <a
                      href={tx.proofUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-[#1a365d] hover:bg-slate-100"
                    >
                      Proof <ExternalLink className="h-3 w-3" />
                    </a>
                  )}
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
