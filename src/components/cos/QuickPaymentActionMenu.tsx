"use client";

import { useMemo, useState } from "react";
import { Receipt } from "lucide-react";
import { useAuth } from "@/context/AuthContext";
import { useData } from "@/context/DataContext";
import {
  formatPaymentStatusLabel,
  normalizeCosPaymentConfig,
  resolveCosPayment,
} from "@/lib/cos-payment";
import { verifyCosPaymentTransaction } from "@/lib/firebase/firestore-service";
import { getFriendlyErrorMessage } from "@/lib/utils";
import type { CosAllocation, CosPaymentStatus } from "@/types";

interface QuickPaymentActionMenuProps {
  cos: CosAllocation;
  transactionId?: string;
  onOpenModal: (cos: CosAllocation) => void;
  onToast: (type: "success" | "error", text: string) => void;
  fullWidthMobile?: boolean;
}

export function QuickPaymentActionMenu({
  cos,
  transactionId,
  onOpenModal,
  onToast,
  fullWidthMobile = false,
}: QuickPaymentActionMenuProps) {
  const { actor, permissionError } = useAuth();
  const { cosPaymentConfig, cosTransactions, syncError } = useData();

  const normalizedConfig = useMemo(
    () => normalizeCosPaymentConfig(cosPaymentConfig),
    [cosPaymentConfig]
  );

  const resolved = useMemo(
    () => resolveCosPayment(cos, normalizedConfig),
    [cos, normalizedConfig]
  );

  const matchedMethod = useMemo(
    () =>
      normalizedConfig.paymentMethods.find(
        (m) =>
          m.id === resolved.paymentMethodId || m.name === resolved.paymentMethod
      ) || normalizedConfig.paymentMethods[0],
    [normalizedConfig, resolved.paymentMethodId, resolved.paymentMethod]
  );

  const latestTx = useMemo(
    () =>
      cosTransactions.find(
        (t) =>
          (transactionId && t.id === transactionId) ||
          t.cosId === cos.id ||
          t.cosNumber === cos.cosNumber
      ) || null,
    [cosTransactions, transactionId, cos.id, cos.cosNumber]
  );

  const [submitting, setSubmitting] = useState(false);

  const handleStatusChange = async (nextStatus: CosPaymentStatus) => {
    if (nextStatus === resolved.paymentStatus) return;

    if (!actor) {
      onToast(
        "error",
        permissionError ||
          syncError ||
          "Account sync is required before updating payment status."
      );
      return;
    }

    setSubmitting(true);
    try {
      const res = await verifyCosPaymentTransaction(
        {
          cosId: cos.id,
          cosNumber: cos.cosNumber,
          transactionId: latestTx?.id || cos.latestTransactionId,
          decision: nextStatus,
          verificationConfirmed: nextStatus === "Paid",
          verificationNote:
            resolved.verificationNote ||
            `Manually set to ${formatPaymentStatusLabel(nextStatus)}`,
          rejectionReason:
            nextStatus === "Failed"
              ? resolved.rejectionReason || "Marked Failed manually"
              : "",
          requiresProof: false,
          issueOnPayment:
            nextStatus === "Paid" &&
            (cos.status === "Draft" || cos.status === "Available"),
          paymentMethodId: matchedMethod?.id || resolved.paymentMethodId,
          paymentMethodName: matchedMethod?.name || resolved.paymentMethod,
          paymentReference: resolved.paymentReference,
          payerName: resolved.payerName || actor.name,
          cardLast4: resolved.cardLast4,
          feeLineItems: resolved.feeLineItems,
          selectedFeeIds: resolved.selectedFeeIds,
          durationYears: resolved.iscDurationYears,
          totalPayableGbp: resolved.totalAmountGbp,
        },
        actor
      );
      onToast(
        "success",
        `CoS ${cos.cosNumber} payment status changed to ${formatPaymentStatusLabel(nextStatus)} (${res.receiptNumber}).`
      );
    } catch (err) {
      onToast(
        "error",
        getFriendlyErrorMessage(err, "Failed to update CoS payment status.")
      );
    } finally {
      setSubmitting(false);
    }
  };

  const selectToneClasses =
    resolved.paymentStatus === "Paid"
      ? "border-emerald-300 bg-emerald-50 text-emerald-900"
      : resolved.paymentStatus === "Failed"
        ? "border-rose-300 bg-rose-50 text-rose-900"
        : resolved.paymentStatus === "Refunded"
          ? "border-slate-300 bg-slate-100 text-slate-800"
          : "border-amber-300 bg-amber-50 text-amber-900";

  return (
    <div
      className={`inline-flex items-center gap-1 ${fullWidthMobile ? "w-full" : ""}`}
    >
      <select
        aria-label={`Payment status for CoS ${cos.cosNumber}`}
        value={resolved.paymentStatus}
        disabled={submitting}
        onChange={(e) =>
          void handleStatusChange(e.target.value as CosPaymentStatus)
        }
        className={`h-7 rounded-lg border px-1.5 text-[11px] font-semibold transition focus:border-[#1a365d] focus:outline-none disabled:opacity-60 ${
          fullWidthMobile ? "flex-1" : "max-w-[126px]"
        } ${selectToneClasses}`}
      >
        <option value="Pending">Unpaid (Pending)</option>
        <option value="Paid">Paid</option>
        <option value="Failed">Failed</option>
        <option value="Refunded">Refunded</option>
      </select>
      <button
        type="button"
        onClick={() => onOpenModal(cos)}
        title={`Fees & Receipt for CoS ${cos.cosNumber}`}
        aria-label={`Open fees and receipt for CoS ${cos.cosNumber}`}
        className={`inline-flex h-7 shrink-0 items-center justify-center gap-1 rounded-lg border border-slate-200 bg-white text-[11px] font-semibold text-[#1a365d] hover:bg-slate-50 ${
          fullWidthMobile ? "px-2.5" : "px-1.5 2xl:px-2"
        }`}
      >
        <Receipt className="h-3.5 w-3.5 text-[#d4af37]" />
        <span className={fullWidthMobile ? "inline" : "hidden 2xl:inline"}>Receipt</span>
      </button>
    </div>
  );
}
