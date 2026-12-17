import type {
  CosAllocation,
  CosFeeTier,
  CosPaymentMethod,
  CosPaymentStatus,
  CosSponsorSize,
} from "@/types";

export const COS_FEE_GBM_GBP = 525;
export const COS_FEE_TEMP_GBP = 55;
export const ISC_RATE_SMALL_GBP = 364;
export const ISC_RATE_LARGE_GBP = 1320;
export const COS_PRIORITY_FEE_GBP = 350;

export const COS_PAYMENT_STATUSES: CosPaymentStatus[] = [
  "Pending",
  "Paid",
  "Waived",
  "Refunded",
];

export const COS_PAYMENT_METHODS: CosPaymentMethod[] = [
  "GOV.UK Pay (Card)",
  "Corporate Card",
  "BACS / Bank Transfer",
  "Sponsor Credit Account",
];

export const COS_SPONSOR_SIZES: CosSponsorSize[] = [
  "Small / Charitable",
  "Medium / Large",
];

export const COS_FEE_TIERS: CosFeeTier[] = [
  "Worker / GBM (£525)",
  "Temporary / Seasonal (£55)",
  "Custom",
];

export interface CosFeeBreakdownInput {
  feeTier?: CosFeeTier;
  customCosFeeGbp?: number;
  sponsorSize?: CosSponsorSize;
  durationYears?: number;
  iscExempt?: boolean;
  priorityService?: boolean;
}

export interface CosFeeBreakdown {
  feeTier: CosFeeTier;
  cosFeeGbp: number;
  sponsorSize: CosSponsorSize;
  iscAnnualRateGbp: number;
  iscDurationYears: number;
  iscExempt: boolean;
  iscFeeGbp: number;
  priorityService: boolean;
  priorityFeeGbp: number;
  totalAmountGbp: number;
}

export function calculateCosFeeBreakdown(
  input: CosFeeBreakdownInput
): CosFeeBreakdown {
  const feeTier: CosFeeTier = input.feeTier || "Worker / GBM (£525)";
  const sponsorSize: CosSponsorSize = input.sponsorSize || "Small / Charitable";
  const iscExempt = Boolean(input.iscExempt);
  const priorityService = Boolean(input.priorityService);

  let cosFeeGbp = COS_FEE_GBM_GBP;
  if (feeTier === "Temporary / Seasonal (£55)") {
    cosFeeGbp = COS_FEE_TEMP_GBP;
  } else if (feeTier === "Custom") {
    const rawCustom = Number(input.customCosFeeGbp ?? 0);
    cosFeeGbp = Number.isFinite(rawCustom) && rawCustom >= 0 ? Math.round(rawCustom) : 0;
  }

  const rawYears = Number(input.durationYears ?? 1);
  const clampedYears = Number.isFinite(rawYears)
    ? Math.max(0, Math.min(5, Math.round(rawYears)))
    : 1;
  const iscDurationYears = iscExempt ? 0 : clampedYears;
  const iscAnnualRateGbp = iscExempt
    ? 0
    : sponsorSize === "Medium / Large"
      ? ISC_RATE_LARGE_GBP
      : ISC_RATE_SMALL_GBP;
  const iscFeeGbp = iscExempt ? 0 : iscAnnualRateGbp * iscDurationYears;
  const priorityFeeGbp = priorityService ? COS_PRIORITY_FEE_GBP : 0;
  const totalAmountGbp = cosFeeGbp + iscFeeGbp + priorityFeeGbp;

  return {
    feeTier,
    cosFeeGbp,
    sponsorSize,
    iscAnnualRateGbp,
    iscDurationYears,
    iscExempt,
    iscFeeGbp,
    priorityService,
    priorityFeeGbp,
    totalAmountGbp,
  };
}

export interface ResolvedCosPayment {
  paymentStatus: CosPaymentStatus;
  feeTier: CosFeeTier;
  sponsorSize: CosSponsorSize;
  iscDurationYears: number;
  iscExempt: boolean;
  priorityService: boolean;
  cosFeeGbp: number;
  iscFeeGbp: number;
  priorityFeeGbp: number;
  totalAmountGbp: number;
  paymentMethod: CosPaymentMethod | "";
  paymentReference: string;
  payerName: string;
  cardLast4: string;
  paymentNotes: string;
  paidAt: string;
  paidByName: string;
}

export function resolveCosPayment(
  cos?: Partial<CosAllocation> | null
): ResolvedCosPayment {
  const hasStoredAmounts =
    typeof cos?.paymentAmountGbp === "number" &&
    Number.isFinite(cos.paymentAmountGbp) &&
    cos.paymentAmountGbp >= 0;

  const feeTier: CosFeeTier = cos?.feeTier || "Worker / GBM (£525)";
  const sponsorSize: CosSponsorSize = cos?.sponsorSize || "Small / Charitable";
  const iscExempt =
    typeof cos?.iscExempt === "boolean" ? cos.iscExempt : !hasStoredAmounts;
  const iscDurationYears =
    typeof cos?.iscDurationYears === "number" && Number.isFinite(cos.iscDurationYears)
      ? Math.max(0, Math.min(5, Math.round(cos.iscDurationYears)))
      : iscExempt
        ? 0
        : 1;
  const priorityService = Boolean(cos?.priorityService);

  const cosFeeGbp =
    typeof cos?.cosFeeGbp === "number" && Number.isFinite(cos.cosFeeGbp)
      ? Math.max(0, cos.cosFeeGbp)
      : COS_FEE_GBM_GBP;
  const iscFeeGbp =
    typeof cos?.iscFeeGbp === "number" && Number.isFinite(cos.iscFeeGbp)
      ? Math.max(0, cos.iscFeeGbp)
      : 0;
  const priorityFeeGbp =
    typeof cos?.priorityFeeGbp === "number" && Number.isFinite(cos.priorityFeeGbp)
      ? Math.max(0, cos.priorityFeeGbp)
      : 0;
  const totalAmountGbp = hasStoredAmounts
    ? Number(cos!.paymentAmountGbp)
    : cosFeeGbp + iscFeeGbp + priorityFeeGbp;

  return {
    paymentStatus: cos?.paymentStatus || "Pending",
    feeTier,
    sponsorSize,
    iscDurationYears,
    iscExempt,
    priorityService,
    cosFeeGbp,
    iscFeeGbp,
    priorityFeeGbp,
    totalAmountGbp,
    paymentMethod: cos?.paymentMethod || "",
    paymentReference: cos?.paymentReference || "",
    payerName: cos?.payerName || "",
    cardLast4: cos?.cardLast4 || "",
    paymentNotes: cos?.paymentNotes || "",
    paidAt: cos?.paidAt || "",
    paidByName: cos?.paidByName || "",
  };
}

export function generateCosPaymentReference(
  cosNumber: string,
  suffixSeed?: number
): string {
  const cleanCos = (cosNumber || "COS")
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "")
    .slice(0, 10);
  const rand =
    typeof suffixSeed === "number"
      ? String(Math.abs(Math.floor(suffixSeed)) % 10000).padStart(4, "0")
      : String(Math.floor(1000 + Math.random() * 9000));
  return `UKVI-PAY-${cleanCos || "COS"}-${rand}`;
}

export function sanitizeCardLast4(raw: string): string {
  const digits = (raw || "").replace(/\D/g, "");
  return digits.slice(-4);
}

export interface CosPaymentSummary {
  paidCount: number;
  pendingCount: number;
  waivedCount: number;
  refundedCount: number;
  totalPaidGbp: number;
  totalPendingGbp: number;
}

export function summarizeCosPayments(
  allocations: CosAllocation[]
): CosPaymentSummary {
  const summary: CosPaymentSummary = {
    paidCount: 0,
    pendingCount: 0,
    waivedCount: 0,
    refundedCount: 0,
    totalPaidGbp: 0,
    totalPendingGbp: 0,
  };

  for (const item of allocations) {
    if (item.status === "Withdrawn" || item.status === "Expired") {
      // Withdrawn / Expired CoS still count if paid or refunded, but shouldn't inflate Pending liabilities
      const resolved = resolveCosPayment(item);
      if (resolved.paymentStatus === "Paid") {
        summary.paidCount += 1;
        summary.totalPaidGbp += resolved.totalAmountGbp;
      } else if (resolved.paymentStatus === "Waived") {
        summary.waivedCount += 1;
      } else if (resolved.paymentStatus === "Refunded") {
        summary.refundedCount += 1;
      }
      continue;
    }

    const resolved = resolveCosPayment(item);
    switch (resolved.paymentStatus) {
      case "Paid":
        summary.paidCount += 1;
        summary.totalPaidGbp += resolved.totalAmountGbp;
        break;
      case "Waived":
        summary.waivedCount += 1;
        break;
      case "Refunded":
        summary.refundedCount += 1;
        break;
      case "Pending":
      default:
        summary.pendingCount += 1;
        summary.totalPendingGbp += resolved.totalAmountGbp;
        break;
    }
  }

  return summary;
}
