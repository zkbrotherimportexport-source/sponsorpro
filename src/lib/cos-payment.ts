import type {
  ConfigurableFeeItem,
  ConfigurablePaymentMethod,
  CosAllocation,
  CosFeeLineItem,
  CosFeeTier,
  CosPaymentConfigSettings,
  CosPaymentStatus,
  CosPaymentTransaction,
  CosSponsorSize,
  CosType,
  ProofVerificationStatus,
} from "@/types";

export const COS_FEE_GBM_GBP = 525;
export const COS_FEE_TEMP_GBP = 55;
export const ISC_RATE_SMALL_GBP = 364;
export const ISC_RATE_LARGE_GBP = 1320;
export const COS_PRIORITY_FEE_GBP = 350;

export const COS_PAYMENT_STATUSES: CosPaymentStatus[] = [
  "Pending",
  "Paid",
  "Failed",
  "Refunded",
];

export const PROOF_VERIFICATION_STATUSES: ProofVerificationStatus[] = [
  "Not Submitted",
  "Pending Review",
  "Verified",
  "Rejected",
];

export const COS_PAYMENT_METHODS: string[] = [
  "Bank Transfer",
  "Card Payment",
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

export const DEFAULT_COS_FEE_GBP = 1035;

export const DEFAULT_CONFIGURABLE_FEE_ITEMS: ConfigurableFeeItem[] = [
  {
    id: "fee-cos-base",
    code: "COS-BASE",
    name: "Standard CoS Fee",
    description:
      "Default Certificate of Sponsorship fee (admin-configurable).",
    category: "Base CoS Fee",
    amountGbp: DEFAULT_COS_FEE_GBP,
    appliesToCosType: "All",
    perYear: false,
    optional: false,
    active: true,
    sortOrder: 1,
  },
  {
    id: "fee-annual-levy",
    code: "SPONSOR-LEVY",
    name: "Annual Sponsorship Compliance Levy",
    description:
      "Optional per-year compliance levy (disabled by default; enable in settings if required).",
    category: "Per-Year Surcharge",
    amountGbp: 350,
    appliesToCosType: "All",
    perYear: true,
    optional: false,
    active: false,
    sortOrder: 2,
  },
  {
    id: "fee-priority-handling",
    code: "PRIORITY-OPT",
    name: "Priority Processing Service",
    description:
      "Optional expedited sponsorship assessment and allocation handling.",
    category: "Optional Service",
    amountGbp: 300,
    appliesToCosType: "All",
    perYear: false,
    optional: true,
    active: true,
    sortOrder: 3,
  },
];

export const DEFAULT_CONFIGURABLE_PAYMENT_METHODS: ConfigurablePaymentMethod[] = [
  {
    id: "pm-bank-transfer",
    name: "Bank Transfer",
    methodType: "Bank Transfer",
    instructions:
      "Transfer total payable to the nominated sponsor compliance bank account quoting the payment reference, then set the status to Paid or Unpaid (Pending) using the status dropdown.",
    accountDetails:
      "Account Name: Sponsor Compliance Client Account · Sort Code: 20-00-00 · Account No: 12345678",
    referencePrefix: "BACS",
    requiresProof: false,
    active: true,
  },
  {
    id: "pm-card-payment",
    name: "Card Payment",
    methodType: "Card Payment",
    instructions:
      "Complete payment using an approved corporate or debit/credit card via the finance desk or official portal, enter the authorisation reference, then update the payment status dropdown.",
    accountDetails:
      "Finance Desk Card Settlement · Enter last 4 card digits & transaction receipt reference",
    referencePrefix: "CARD",
    requiresProof: false,
    active: true,
  },
  {
    id: "pm-sponsor-account",
    name: "Sponsor Credit Account",
    methodType: "Portal / Account",
    instructions:
      "Settle against the pre-funded sponsor credit ledger and select Paid or Unpaid (Pending) directly in the status dropdown.",
    accountDetails: "Internal Sponsor Finance Ledger · Cost Centre Approval",
    referencePrefix: "ACCT",
    requiresProof: false,
    active: true,
  },
];

export const DEFAULT_COS_PAYMENT_CONFIG: CosPaymentConfigSettings = {
  currency: "GBP",
  requireAdminVerificationForPaid: true,
  receiptIssuerNote:
    "CoS payment status defaults to £1,035 Paid and can be adjusted manually in the audit ledger.",
  feeItems: DEFAULT_CONFIGURABLE_FEE_ITEMS,
  paymentMethods: DEFAULT_CONFIGURABLE_PAYMENT_METHODS,
  default1035Migrated: true,
  updatedAt: "2026-01-01T00:00:00.000Z",
};

export function formatPaymentStatusLabel(
  status?: CosPaymentStatus | string | null
): string {
  switch (status) {
    case "Pending":
      return "Unpaid (Pending)";
    case "Failed":
      return "Failed";
    case "Refunded":
      return "Refunded";
    case "Paid":
    default:
      return "Paid";
  }
}

export interface DynamicCosFeeInput {
  cosType: CosType;
  durationYears?: number;
  selectedOptionalFeeIds?: string[];
  amountPaidGbp?: number;
  paymentStatus?: CosPaymentStatus;
}

export interface DynamicCosFeeResult {
  lineItems: CosFeeLineItem[];
  totalPayableGbp: number;
  amountPaidGbp: number;
  outstandingBalanceGbp: number;
  mandatoryTotalGbp: number;
  optionalTotalGbp: number;
}

export function isLegacySeed600FeeConfig(
  feeItems?: ConfigurableFeeItem[] | null
): boolean {
  if (!Array.isArray(feeItems) || feeItems.length === 0) return true;
  const base = feeItems.find((f) => f.id === "fee-cos-base");
  const levy = feeItems.find((f) => f.id === "fee-annual-levy");
  return Boolean(
    base &&
      Number(base.amountGbp) === 250 &&
      base.active !== false &&
      levy &&
      Number(levy.amountGbp) === 350 &&
      levy.active !== false
  );
}

export function normalizeCosPaymentConfig(
  raw?: Partial<CosPaymentConfigSettings> | null
): CosPaymentConfigSettings {
  const shouldUpgradeSeed600 =
    !raw?.default1035Migrated && isLegacySeed600FeeConfig(raw?.feeItems);

  const feeItems = Array.isArray(raw?.feeItems)
    ? raw.feeItems.map((item, idx) => {
        const upgradeBase = shouldUpgradeSeed600 && item.id === "fee-cos-base";
        const upgradeLevy = shouldUpgradeSeed600 && item.id === "fee-annual-levy";
        return {
          id: String(item.id || `fee-${idx + 1}`),
          code: String(item.code || `FEE-${idx + 1}`).toUpperCase(),
          name: upgradeBase ? "Standard CoS Fee" : String(item.name || "CoS Fee"),
          description: String(item.description || ""),
          category: item.category || "Base CoS Fee",
          amountGbp: upgradeBase
            ? DEFAULT_COS_FEE_GBP
            : Math.max(0, Number(item.amountGbp) || 0),
          appliesToCosType: item.appliesToCosType || "All",
          perYear: upgradeBase ? false : Boolean(item.perYear),
          optional: Boolean(item.optional),
          active: upgradeLevy ? false : item.active !== false,
          sortOrder: Number.isFinite(Number(item.sortOrder))
            ? Number(item.sortOrder)
            : idx + 1,
        };
      })
    : DEFAULT_CONFIGURABLE_FEE_ITEMS;

  const paymentMethods = Array.isArray(raw?.paymentMethods)
    ? raw.paymentMethods.map((m, idx) => ({
        id: String(m.id || `pm-${idx + 1}`),
        name: String(m.name || "Payment Method"),
        methodType: m.methodType || "Other",
        instructions: String(m.instructions || ""),
        accountDetails: String(m.accountDetails || ""),
        referencePrefix: String(m.referencePrefix || "PAY").toUpperCase(),
        requiresProof: Boolean(m.requiresProof),
        active: m.active !== false,
      }))
    : DEFAULT_CONFIGURABLE_PAYMENT_METHODS;

  return {
    currency: "GBP",
    requireAdminVerificationForPaid:
      raw?.requireAdminVerificationForPaid !== false,
    receiptIssuerNote:
      typeof raw?.receiptIssuerNote === "string" && raw.receiptIssuerNote.trim()
        ? raw.receiptIssuerNote.trim()
        : DEFAULT_COS_PAYMENT_CONFIG.receiptIssuerNote,
    feeItems: [...feeItems].sort((a, b) => a.sortOrder - b.sortOrder),
    paymentMethods,
    default1035Migrated: true,
    updatedAt: raw?.updatedAt || DEFAULT_COS_PAYMENT_CONFIG.updatedAt,
  };
}

export function calculateDynamicCosFees(
  configInput: Partial<CosPaymentConfigSettings> | null | undefined,
  input: DynamicCosFeeInput
): DynamicCosFeeResult {
  const config = normalizeCosPaymentConfig(configInput);
  const rawYears = Number(input.durationYears ?? 1);
  const clampedYears = Number.isFinite(rawYears)
    ? Math.max(1, Math.min(5, Math.round(rawYears)))
    : 1;
  const selectedSet = new Set(input.selectedOptionalFeeIds || []);

  const lineItems: CosFeeLineItem[] = [];
  let mandatoryTotalGbp = 0;
  let optionalTotalGbp = 0;

  for (const fee of config.feeItems) {
    if (!fee.active) continue;
    if (fee.appliesToCosType !== "All" && fee.appliesToCosType !== input.cosType) {
      continue;
    }
    if (fee.optional && !selectedSet.has(fee.id)) {
      continue;
    }

    const quantity = fee.perYear ? clampedYears : 1;
    const unitAmountGbp = Math.max(0, Math.round(Number(fee.amountGbp) * 100) / 100);
    const totalGbp = Math.round(unitAmountGbp * quantity * 100) / 100;

    lineItems.push({
      feeId: fee.id,
      name: fee.name,
      category: fee.category,
      unitAmountGbp,
      quantity,
      totalGbp,
      perYear: fee.perYear,
      optional: fee.optional,
    });

    if (fee.optional) optionalTotalGbp += totalGbp;
    else mandatoryTotalGbp += totalGbp;
  }

  const totalPayableGbp =
    Math.round((mandatoryTotalGbp + optionalTotalGbp) * 100) / 100;

  const effectiveStatus: CosPaymentStatus = input.paymentStatus || "Paid";

  const amountPaidGbp =
    effectiveStatus === "Paid"
      ? typeof input.amountPaidGbp === "number" && Number.isFinite(input.amountPaidGbp)
        ? Math.max(0, Math.round(input.amountPaidGbp * 100) / 100)
        : totalPayableGbp
      : effectiveStatus === "Refunded"
        ? 0
        : Math.max(0, Math.round((Number(input.amountPaidGbp) || 0) * 100) / 100);

  const outstandingBalanceGbp = computeOutstandingBalance(
    totalPayableGbp,
    amountPaidGbp,
    effectiveStatus
  );

  return {
    lineItems,
    totalPayableGbp,
    amountPaidGbp,
    outstandingBalanceGbp,
    mandatoryTotalGbp: Math.round(mandatoryTotalGbp * 100) / 100,
    optionalTotalGbp: Math.round(optionalTotalGbp * 100) / 100,
  };
}

export function computeOutstandingBalance(
  totalPayableGbp: number,
  amountPaidGbp: number,
  paymentStatus: CosPaymentStatus
): number {
  const total = Math.max(0, Number(totalPayableGbp) || 0);
  const paid = Math.max(0, Number(amountPaidGbp) || 0);
  if (paymentStatus === "Paid" && paid >= total) {
    return 0;
  }
  if (paymentStatus === "Paid" && paid === 0) {
    // Paid record without partial tracking has zero outstanding balance
    return 0;
  }
  if (paymentStatus === "Refunded") {
    return total;
  }
  return Math.max(0, Math.round((total - Math.min(total, paid)) * 100) / 100);
}

export function validatePaymentVerificationGate(params: {
  targetStatus: CosPaymentStatus;
  canVerifyPayments: boolean;
  verificationConfirmed: boolean;
  requiresProof: boolean;
  hasProof: boolean;
  rejectionReason?: string;
}): { ok: boolean; error?: string } {
  if (params.targetStatus === "Paid") {
    if (!params.canVerifyPayments) {
      return {
        ok: false,
        error:
          "Only an Administrator can verify payment confirmation and mark a payment as Paid.",
      };
    }
    if (!params.verificationConfirmed) {
      return {
        ok: false,
        error:
          "Verified payment confirmation is required before marking this payment as Paid.",
      };
    }
    if (params.requiresProof && !params.hasProof) {
      return {
        ok: false,
        error:
          "This payment method requires a payment receipt or proof of payment before approval.",
      };
    }
  }

  if (params.targetStatus === "Failed") {
    if (!params.canVerifyPayments) {
      return {
        ok: false,
        error: "Only an Administrator can reject proof or mark a payment as Failed.",
      };
    }
    if (!params.rejectionReason || params.rejectionReason.trim().length < 3) {
      return {
        ok: false,
        error: "Provide a clear rejection or failure reason (at least 3 characters).",
      };
    }
  }

  if (params.targetStatus === "Refunded" && !params.canVerifyPayments) {
    return {
      ok: false,
      error: "Only an Administrator can issue or record a payment refund.",
    };
  }

  if (params.targetStatus === "Pending" && !params.canVerifyPayments) {
    return {
      ok: false,
      error: "Only an Administrator can change verified payment status back to Pending.",
    };
  }

  return { ok: true };
}

export function sanitizePaymentStatus(raw?: string): CosPaymentStatus {
  if (raw === "Paid" || raw === "Failed" || raw === "Refunded" || raw === "Pending") {
    return raw;
  }
  if (raw === "Waived") return "Paid";
  return "Paid";
}

export function normalizeLegacyCosPaymentRecord<T extends Partial<CosAllocation>>(
  cos: T
): T {
  if (cos.default1035PaidMigrated) {
    return cos;
  }
  // Pre-migration records that defaulted to Pending or £600 default to £1,035 Paid
  if (cos.paymentStatus === "Failed" || cos.paymentStatus === "Refunded") {
    return cos;
  }
  const hasExplicitCustomAmount =
    typeof cos.paymentAmountGbp === "number" &&
    Number.isFinite(cos.paymentAmountGbp) &&
    cos.paymentAmountGbp > 0 &&
    cos.paymentAmountGbp !== 600;

  const targetTotal = hasExplicitCustomAmount
    ? cos.paymentAmountGbp!
    : DEFAULT_COS_FEE_GBP;

  return {
    ...cos,
    paymentStatus: "Paid",
    proofStatus: "Verified",
    paymentAmountGbp: targetTotal,
    amountPaidGbp: targetTotal,
    outstandingBalanceGbp: 0,
    cosFeeGbp: hasExplicitCustomAmount ? cos.cosFeeGbp ?? targetTotal : DEFAULT_COS_FEE_GBP,
    iscFeeGbp: hasExplicitCustomAmount ? cos.iscFeeGbp ?? 0 : 0,
    priorityFeeGbp: hasExplicitCustomAmount ? cos.priorityFeeGbp ?? 0 : 0,
    feeLineItems: [
      {
        feeId: "fee-cos-base",
        name: "Standard CoS Fee",
        category: "Base CoS Fee",
        unitAmountGbp: targetTotal,
        quantity: 1,
        totalGbp: targetTotal,
        perYear: false,
        optional: false,
      },
    ],
  };
}

export function normalizeLegacyCosTxRecord<T extends Partial<CosPaymentTransaction>>(
  tx: T
): T {
  if (tx.default1035PaidMigrated) {
    return tx;
  }
  if (tx.paymentStatus === "Failed" || tx.paymentStatus === "Refunded") {
    return tx;
  }
  const hasExplicitCustomAmount =
    typeof tx.totalPayableGbp === "number" &&
    Number.isFinite(tx.totalPayableGbp) &&
    tx.totalPayableGbp > 0 &&
    tx.totalPayableGbp !== 600;

  const targetTotal = hasExplicitCustomAmount
    ? tx.totalPayableGbp!
    : DEFAULT_COS_FEE_GBP;

  return {
    ...tx,
    paymentStatus: "Paid",
    proofStatus: "Verified",
    verificationConfirmed: true,
    totalPayableGbp: targetTotal,
    amountPaidGbp: targetTotal,
    outstandingBalanceGbp: 0,
    feeLineItems:
      Array.isArray(tx.feeLineItems) && tx.feeLineItems.length > 0 && hasExplicitCustomAmount
        ? tx.feeLineItems
        : [
            {
              feeId: "fee-cos-base",
              name: "Standard CoS Fee",
              category: "Base CoS Fee",
              unitAmountGbp: targetTotal,
              quantity: 1,
              totalGbp: targetTotal,
              perYear: false,
              optional: false,
            },
          ],
  };
}

// Legacy static fee calculator kept for backwards compatibility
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
  proofStatus: ProofVerificationStatus;
  feeTier: CosFeeTier;
  sponsorSize: CosSponsorSize;
  iscDurationYears: number;
  iscExempt: boolean;
  priorityService: boolean;
  cosFeeGbp: number;
  iscFeeGbp: number;
  priorityFeeGbp: number;
  totalAmountGbp: number;
  amountPaidGbp: number;
  outstandingBalanceGbp: number;
  feeLineItems: CosFeeLineItem[];
  selectedFeeIds: string[];
  paymentMethodId: string;
  paymentMethod: string;
  paymentReference: string;
  receiptNumber: string;
  payerName: string;
  cardLast4: string;
  paymentNotes: string;
  proofUrl: string;
  proofFileName: string;
  verificationNote: string;
  rejectionReason: string;
  verifiedByName: string;
  verifiedAt: string;
  paidAt: string;
  paidByName: string;
}

export function resolveCosPayment(
  cos?: Partial<CosAllocation> | null,
  config?: Partial<CosPaymentConfigSettings> | null
): ResolvedCosPayment {
  const paymentStatus = sanitizePaymentStatus(cos?.paymentStatus);
  const hasStoredLineItems =
    Array.isArray(cos?.feeLineItems) && cos!.feeLineItems.length > 0;
  const hasStoredAmounts =
    typeof cos?.paymentAmountGbp === "number" &&
    Number.isFinite(cos.paymentAmountGbp) &&
    cos.paymentAmountGbp >= 0;

  const feeTier: CosFeeTier = cos?.feeTier || "Custom";
  const sponsorSize: CosSponsorSize = cos?.sponsorSize || "Small / Charitable";
  const iscExempt =
    typeof cos?.iscExempt === "boolean" ? cos.iscExempt : false;
  const iscDurationYears =
    typeof cos?.iscDurationYears === "number" && Number.isFinite(cos.iscDurationYears)
      ? Math.max(1, Math.min(5, Math.round(cos.iscDurationYears)))
      : 1;
  const priorityService = Boolean(cos?.priorityService);

  let feeLineItems: CosFeeLineItem[] = hasStoredLineItems
    ? cos!.feeLineItems!
    : [];
  let totalAmountGbp = 0;

  if (hasStoredAmounts) {
    totalAmountGbp = Math.max(0, Number(cos!.paymentAmountGbp));
    if (!hasStoredLineItems) {
      feeLineItems = [
        {
          feeId: "legacy-cos-fee",
          name: "CoS Issuance & Compliance Fee",
          category: "Base CoS Fee",
          unitAmountGbp: totalAmountGbp,
          quantity: 1,
          totalGbp: totalAmountGbp,
          perYear: false,
          optional: false,
        },
      ];
    }
  } else {
    const dyn = calculateDynamicCosFees(config, {
      cosType: cos?.cosType || "Defined",
      durationYears: iscDurationYears,
      selectedOptionalFeeIds: cos?.selectedFeeIds || [],
      paymentStatus,
    });
    feeLineItems = dyn.lineItems;
    totalAmountGbp = dyn.totalPayableGbp;
  }

  const cosFeeGbp =
    typeof cos?.cosFeeGbp === "number" && Number.isFinite(cos.cosFeeGbp)
      ? Math.max(0, cos.cosFeeGbp)
      : feeLineItems[0]?.totalGbp ?? totalAmountGbp;
  const iscFeeGbp =
    typeof cos?.iscFeeGbp === "number" && Number.isFinite(cos.iscFeeGbp)
      ? Math.max(0, cos.iscFeeGbp)
      : 0;
  const priorityFeeGbp =
    typeof cos?.priorityFeeGbp === "number" && Number.isFinite(cos.priorityFeeGbp)
      ? Math.max(0, cos.priorityFeeGbp)
      : 0;

  const amountPaidGbp =
    paymentStatus === "Paid"
      ? typeof cos?.amountPaidGbp === "number" && Number.isFinite(cos.amountPaidGbp)
        ? Math.max(0, cos.amountPaidGbp)
        : totalAmountGbp
      : paymentStatus === "Refunded"
        ? 0
        : Math.max(0, Number(cos?.amountPaidGbp) || 0);

  const outstandingBalanceGbp =
    typeof cos?.outstandingBalanceGbp === "number" &&
    Number.isFinite(cos.outstandingBalanceGbp)
      ? Math.max(0, cos.outstandingBalanceGbp)
      : computeOutstandingBalance(totalAmountGbp, amountPaidGbp, paymentStatus);

  const proofUrl = cos?.proofUrl || "";
  const proofStatus: ProofVerificationStatus =
    cos?.proofStatus ||
    (paymentStatus === "Paid"
      ? "Verified"
      : paymentStatus === "Failed"
        ? "Rejected"
        : proofUrl
          ? "Pending Review"
          : "Not Submitted");

  return {
    paymentStatus,
    proofStatus,
    feeTier,
    sponsorSize,
    iscDurationYears,
    iscExempt,
    priorityService,
    cosFeeGbp,
    iscFeeGbp,
    priorityFeeGbp,
    totalAmountGbp,
    amountPaidGbp,
    outstandingBalanceGbp,
    feeLineItems,
    selectedFeeIds: cos?.selectedFeeIds || [],
    paymentMethodId: cos?.paymentMethodId || "",
    paymentMethod: cos?.paymentMethod || "",
    paymentReference: cos?.paymentReference || "",
    receiptNumber: cos?.receiptNumber || "",
    payerName: cos?.payerName || "",
    cardLast4: cos?.cardLast4 || "",
    paymentNotes: cos?.paymentNotes || "",
    proofUrl,
    proofFileName: cos?.proofFileName || "",
    verificationNote: cos?.verificationNote || "",
    rejectionReason: cos?.rejectionReason || "",
    verifiedByName: cos?.verifiedByName || "",
    verifiedAt: cos?.verifiedAt || "",
    paidAt: cos?.paidAt || "",
    paidByName: cos?.paidByName || "",
  };
}

export function generateCosPaymentReference(
  cosNumber: string,
  suffixSeed?: number,
  prefix = "PAY"
): string {
  const cleanPrefix = (prefix || "PAY")
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "")
    .slice(0, 6);
  const cleanCos = (cosNumber || "COS")
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "")
    .slice(0, 10);
  const rand =
    typeof suffixSeed === "number"
      ? String(Math.abs(Math.floor(suffixSeed)) % 10000).padStart(4, "0")
      : String(Math.floor(1000 + Math.random() * 9000));
  return `${cleanPrefix || "PAY"}-${cleanCos || "COS"}-${rand}`;
}

export function generateReceiptNumber(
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
      ? String(Math.abs(Math.floor(suffixSeed)) % 100000).padStart(5, "0")
      : String(Math.floor(10000 + Math.random() * 90000));
  return `RCPT-${cleanCos || "COS"}-${rand}`;
}

export function sanitizeCardLast4(raw: string): string {
  const digits = (raw || "").replace(/\D/g, "");
  return digits.slice(-4);
}

export interface CosPaymentSummary {
  paidCount: number;
  pendingCount: number;
  failedCount: number;
  refundedCount: number;
  pendingVerificationCount: number;
  totalPaidGbp: number;
  totalPendingGbp: number;
  totalOutstandingGbp: number;
  totalRefundedGbp: number;
}

export function summarizeCosPayments(
  allocations: CosAllocation[],
  config?: Partial<CosPaymentConfigSettings> | null
): CosPaymentSummary {
  const summary: CosPaymentSummary = {
    paidCount: 0,
    pendingCount: 0,
    failedCount: 0,
    refundedCount: 0,
    pendingVerificationCount: 0,
    totalPaidGbp: 0,
    totalPendingGbp: 0,
    totalOutstandingGbp: 0,
    totalRefundedGbp: 0,
  };

  for (const item of allocations) {
    const resolved = resolveCosPayment(item, config);
    const inactive = item.status === "Withdrawn" || item.status === "Expired";

    if (resolved.proofStatus === "Pending Review") {
      summary.pendingVerificationCount += 1;
    }

    if (resolved.paymentStatus === "Paid") {
      summary.paidCount += 1;
      summary.totalPaidGbp += resolved.amountPaidGbp || resolved.totalAmountGbp;
    } else if (resolved.paymentStatus === "Refunded") {
      summary.refundedCount += 1;
      summary.totalRefundedGbp += resolved.totalAmountGbp;
    } else if (resolved.paymentStatus === "Failed") {
      summary.failedCount += 1;
      if (!inactive) {
        summary.totalPendingGbp += resolved.outstandingBalanceGbp;
        summary.totalOutstandingGbp += resolved.outstandingBalanceGbp;
      }
    } else {
      if (!inactive) {
        summary.pendingCount += 1;
        summary.totalPendingGbp += resolved.outstandingBalanceGbp;
        summary.totalOutstandingGbp += resolved.outstandingBalanceGbp;
      }
    }
  }

  return summary;
}

export function summarizeCosTransactions(
  transactions: CosPaymentTransaction[]
): CosPaymentSummary {
  const summary: CosPaymentSummary = {
    paidCount: 0,
    pendingCount: 0,
    failedCount: 0,
    refundedCount: 0,
    pendingVerificationCount: 0,
    totalPaidGbp: 0,
    totalPendingGbp: 0,
    totalOutstandingGbp: 0,
    totalRefundedGbp: 0,
  };

  for (const tx of transactions) {
    if (tx.proofStatus === "Pending Review" && tx.paymentStatus === "Pending") {
      summary.pendingVerificationCount += 1;
    }
    switch (tx.paymentStatus) {
      case "Paid":
        summary.paidCount += 1;
        summary.totalPaidGbp += tx.amountPaidGbp || tx.totalPayableGbp;
        break;
      case "Failed":
        summary.failedCount += 1;
        summary.totalOutstandingGbp += tx.outstandingBalanceGbp;
        break;
      case "Refunded":
        summary.refundedCount += 1;
        summary.totalRefundedGbp += tx.totalPayableGbp;
        break;
      case "Pending":
      default:
        summary.pendingCount += 1;
        summary.totalPendingGbp += tx.outstandingBalanceGbp;
        summary.totalOutstandingGbp += tx.outstandingBalanceGbp;
        break;
    }
  }

  return summary;
}
