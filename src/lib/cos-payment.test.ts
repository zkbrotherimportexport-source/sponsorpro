import test from "node:test";
import assert from "node:assert/strict";
import {
  calculateCosFeeBreakdown,
  calculateDynamicCosFees,
  computeOutstandingBalance,
  COS_FEE_GBM_GBP,
  COS_FEE_TEMP_GBP,
  COS_PRIORITY_FEE_GBP,
  DEFAULT_COS_FEE_GBP,
  DEFAULT_CONFIGURABLE_PAYMENT_METHODS,
  DEFAULT_COS_PAYMENT_CONFIG,
  formatPaymentStatusLabel,
  generateCosPaymentReference,
  generateReceiptNumber,
  ISC_RATE_LARGE_GBP,
  ISC_RATE_SMALL_GBP,
  isLegacySeed600FeeConfig,
  normalizeCosPaymentConfig,
  normalizeLegacyCosPaymentRecord,
  normalizeLegacyCosTxRecord,
  resolveCosPayment,
  sanitizeCardLast4,
  summarizeCosPayments,
  summarizeCosTransactions,
  validatePaymentVerificationGate,
} from "./cos-payment";
import type {
  CosAllocation,
  CosPaymentConfigSettings,
  CosPaymentTransaction,
} from "@/types";

test("calculateDynamicCosFees computes fees strictly from admin configuration", () => {
  const customConfig: CosPaymentConfigSettings = {
    ...DEFAULT_COS_PAYMENT_CONFIG,
    feeItems: [
      {
        id: "f1",
        code: "DEF-BASE",
        name: "Defined CoS Base Fee",
        description: "",
        category: "Base CoS Fee",
        amountGbp: 410,
        appliesToCosType: "Defined",
        perYear: false,
        optional: false,
        active: true,
        sortOrder: 1,
      },
      {
        id: "f2",
        code: "UNDEF-BASE",
        name: "Undefined CoS Base Fee",
        description: "",
        category: "Base CoS Fee",
        amountGbp: 199,
        appliesToCosType: "Undefined",
        perYear: false,
        optional: false,
        active: true,
        sortOrder: 2,
      },
      {
        id: "f3",
        code: "YR-SURCHARGE",
        name: "Per-Year Compliance Surcharge",
        description: "",
        category: "Per-Year Surcharge",
        amountGbp: 150,
        appliesToCosType: "All",
        perYear: true,
        optional: false,
        active: true,
        sortOrder: 3,
      },
      {
        id: "f4",
        code: "EXPEDITE",
        name: "Expedited Desk Review",
        description: "",
        category: "Optional Service",
        amountGbp: 120,
        appliesToCosType: "All",
        perYear: false,
        optional: true,
        active: true,
        sortOrder: 4,
      },
      {
        id: "f5",
        code: "INACTIVE-FEE",
        name: "Disabled Fee",
        description: "",
        category: "Admin / Processing",
        amountGbp: 999,
        appliesToCosType: "All",
        perYear: false,
        optional: false,
        active: false,
        sortOrder: 5,
      },
    ],
  };

  const defined3Yr = calculateDynamicCosFees(customConfig, {
    cosType: "Defined",
    durationYears: 3,
    selectedOptionalFeeIds: ["f4"],
    paymentStatus: "Pending",
  });
  // f1 (410) + f3 (150 * 3 = 450) + f4 (120) = 980; f2 skipped (Undefined), f5 skipped (inactive)
  assert.equal(defined3Yr.totalPayableGbp, 980);
  assert.equal(defined3Yr.outstandingBalanceGbp, 980);
  assert.equal(defined3Yr.lineItems.length, 3);

  const undefined2Yr = calculateDynamicCosFees(customConfig, {
    cosType: "Undefined",
    durationYears: 2,
    selectedOptionalFeeIds: [],
    amountPaidGbp: 100,
    paymentStatus: "Pending",
  });
  // f2 (199) + f3 (150 * 2 = 300) = 499; paid 100 => outstanding 399
  assert.equal(undefined2Yr.totalPayableGbp, 499);
  assert.equal(undefined2Yr.outstandingBalanceGbp, 399);
});

test("validatePaymentVerificationGate enforces verified admin confirmation before Paid or Failed", () => {
  const nonAdminPaid = validatePaymentVerificationGate({
    targetStatus: "Paid",
    canVerifyPayments: false,
    verificationConfirmed: true,
    requiresProof: true,
    hasProof: true,
  });
  assert.equal(nonAdminPaid.ok, false);

  const unconfirmedPaid = validatePaymentVerificationGate({
    targetStatus: "Paid",
    canVerifyPayments: true,
    verificationConfirmed: false,
    requiresProof: false,
    hasProof: false,
  });
  assert.equal(unconfirmedPaid.ok, false);

  const missingProofPaid = validatePaymentVerificationGate({
    targetStatus: "Paid",
    canVerifyPayments: true,
    verificationConfirmed: true,
    requiresProof: true,
    hasProof: false,
  });
  assert.equal(missingProofPaid.ok, false);

  const approvedPaid = validatePaymentVerificationGate({
    targetStatus: "Paid",
    canVerifyPayments: true,
    verificationConfirmed: true,
    requiresProof: true,
    hasProof: true,
  });
  assert.equal(approvedPaid.ok, true);

  const rejectWithoutReason = validatePaymentVerificationGate({
    targetStatus: "Failed",
    canVerifyPayments: true,
    verificationConfirmed: false,
    requiresProof: true,
    hasProof: true,
    rejectionReason: " ",
  });
  assert.equal(rejectWithoutReason.ok, false);

  const rejectWithReason = validatePaymentVerificationGate({
    targetStatus: "Failed",
    canVerifyPayments: true,
    verificationConfirmed: false,
    requiresProof: true,
    hasProof: true,
    rejectionReason: "Bank transfer reference mismatch",
  });
  assert.equal(rejectWithReason.ok, true);

  const nonAdminPending = validatePaymentVerificationGate({
    targetStatus: "Pending",
    canVerifyPayments: false,
    verificationConfirmed: false,
    requiresProof: false,
    hasProof: false,
  });
  assert.equal(nonAdminPending.ok, false);

  const adminPending = validatePaymentVerificationGate({
    targetStatus: "Pending",
    canVerifyPayments: true,
    verificationConfirmed: false,
    requiresProof: false,
    hasProof: false,
  });
  assert.equal(adminPending.ok, true);
});

test("computeOutstandingBalance handles Pending, Paid, Failed, and Refunded states", () => {
  assert.equal(computeOutstandingBalance(600, 0, "Pending"), 600);
  assert.equal(computeOutstandingBalance(600, 200, "Pending"), 400);
  assert.equal(computeOutstandingBalance(600, 600, "Paid"), 0);
  assert.equal(computeOutstandingBalance(600, 0, "Failed"), 600);
  assert.equal(computeOutstandingBalance(600, 0, "Refunded"), 600);
});

test("calculateCosFeeBreakdown legacy helper remains compatible", () => {
  const res = calculateCosFeeBreakdown({
    feeTier: "Worker / GBM (£525)",
    sponsorSize: "Small / Charitable",
    durationYears: 2,
    iscExempt: false,
    priorityService: false,
  });
  assert.equal(res.cosFeeGbp, COS_FEE_GBM_GBP);
  assert.equal(res.iscAnnualRateGbp, ISC_RATE_SMALL_GBP);
  assert.equal(res.iscFeeGbp, ISC_RATE_SMALL_GBP * 2);
  assert.equal(res.priorityFeeGbp, 0);
  assert.equal(res.totalAmountGbp, 525 + 728);

  const temp = calculateCosFeeBreakdown({
    feeTier: "Temporary / Seasonal (£55)",
    sponsorSize: "Medium / Large",
    durationYears: 3,
    iscExempt: true,
    priorityService: true,
  });
  assert.equal(temp.cosFeeGbp, COS_FEE_TEMP_GBP);
  assert.equal(temp.iscFeeGbp, 0);
  assert.equal(temp.priorityFeeGbp, COS_PRIORITY_FEE_GBP);
  assert.equal(ISC_RATE_LARGE_GBP > 0, true);
});

test("resolveCosPayment defaults to £1,035 Paid and respects explicit Pending", () => {
  const resolved = resolveCosPayment({
    id: "cos-1",
    cosNumber: "C5572D962",
    cosType: "Defined",
    status: "Assigned",
  });
  assert.equal(resolved.paymentStatus, "Paid");
  assert.equal(resolved.totalAmountGbp, DEFAULT_COS_FEE_GBP);
  assert.equal(resolved.amountPaidGbp, DEFAULT_COS_FEE_GBP);
  assert.equal(resolved.outstandingBalanceGbp, 0);
  assert.equal(resolved.proofStatus, "Verified");

  const explicitPending = resolveCosPayment({
    id: "cos-2",
    cosNumber: "C5572D999",
    cosType: "Undefined",
    status: "Available",
    paymentStatus: "Pending",
    default1035PaidMigrated: true,
  });
  assert.equal(explicitPending.paymentStatus, "Pending");
  assert.equal(explicitPending.totalAmountGbp, 1035);
  assert.equal(explicitPending.outstandingBalanceGbp, 1035);
});

test("sanitizeCardLast4, generateCosPaymentReference, and generateReceiptNumber format cleanly", () => {
  assert.equal(sanitizeCardLast4("4242-4242-4242-1234"), "1234");
  assert.equal(
    generateCosPaymentReference(" c5572d962 ", 42, "BACS"),
    "BACS-C5572D962-0042"
  );
  assert.equal(
    generateReceiptNumber(" c5572d962 ", 7),
    "RCPT-C5572D962-00007"
  );
});

test("summarizeCosPayments and summarizeCosTransactions track Pending, Paid, Failed, Refunded", () => {
  const items = [
    {
      id: "1",
      cosNumber: "C10001",
      cosType: "Defined",
      status: "Assigned",
      paymentStatus: "Paid",
      paymentAmountGbp: 900,
      amountPaidGbp: 900,
      proofStatus: "Verified",
    },
    {
      id: "2",
      cosNumber: "C10002",
      cosType: "Undefined",
      status: "Available",
      paymentStatus: "Pending",
      paymentAmountGbp: 600,
      proofStatus: "Pending Review",
    },
    {
      id: "3",
      cosNumber: "C10003",
      cosType: "Defined",
      status: "Available",
      paymentStatus: "Failed",
      paymentAmountGbp: 500,
      proofStatus: "Rejected",
    },
    {
      id: "4",
      cosNumber: "C10004",
      cosType: "Undefined",
      status: "Withdrawn",
      paymentStatus: "Refunded",
      paymentAmountGbp: 250,
    },
  ] as CosAllocation[];

  const summary = summarizeCosPayments(items);
  assert.equal(summary.paidCount, 1);
  assert.equal(summary.totalPaidGbp, 900);
  assert.equal(summary.pendingCount, 1);
  assert.equal(summary.failedCount, 1);
  assert.equal(summary.refundedCount, 1);
  assert.equal(summary.totalRefundedGbp, 250);
  assert.equal(summary.pendingVerificationCount, 1);
  assert.equal(summary.totalOutstandingGbp, 1100);

  const txSummary = summarizeCosTransactions([
    {
      id: "tx-1",
      cosId: "1",
      cosNumber: "C10001",
      receiptNumber: "RCPT-1",
      paymentReference: "PAY-1",
      paymentMethodId: "pm-bank-transfer",
      paymentMethodName: "Bank Transfer",
      paymentStatus: "Pending",
      proofStatus: "Pending Review",
      proofUrl: "https://example.com/proof.pdf",
      proofFileName: "proof.pdf",
      feeLineItems: [],
      totalPayableGbp: 600,
      amountPaidGbp: 0,
      outstandingBalanceGbp: 600,
      payerName: "Officer",
      submissionNote: "",
      verificationNote: "",
      verificationConfirmed: false,
      submittedBy: "u1",
      submittedByName: "Staff",
      submittedAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-01T00:00:00.000Z",
    },
  ] as CosPaymentTransaction[]);
  assert.equal(txSummary.pendingVerificationCount, 1);
  assert.equal(txSummary.totalOutstandingGbp, 600);
});

test("DEFAULT_CONFIGURABLE_PAYMENT_METHODS do not force proof uploads and formatPaymentStatusLabel defaults to Paid", () => {
  assert.equal(DEFAULT_CONFIGURABLE_PAYMENT_METHODS.length > 0, true);
  for (const method of DEFAULT_CONFIGURABLE_PAYMENT_METHODS) {
    assert.equal(method.requiresProof, false);
  }

  assert.equal(formatPaymentStatusLabel("Pending"), "Unpaid (Pending)");
  assert.equal(formatPaymentStatusLabel(undefined), "Paid");
  assert.equal(formatPaymentStatusLabel("Paid"), "Paid");
  assert.equal(formatPaymentStatusLabel("Failed"), "Failed");
  assert.equal(formatPaymentStatusLabel("Refunded"), "Refunded");
});

test("legacy Pending/£600 records and seed fee configs migrate to £1,035 Paid without overriding explicit Pending", () => {
  const legacyPendingCos = normalizeLegacyCosPaymentRecord({
    id: "c-old",
    cosNumber: "C5572D962",
    paymentStatus: "Pending",
    paymentAmountGbp: 600,
    amountPaidGbp: 0,
    outstandingBalanceGbp: 600,
  });
  assert.equal(legacyPendingCos.paymentStatus, "Paid");
  assert.equal(legacyPendingCos.paymentAmountGbp, 1035);
  assert.equal(legacyPendingCos.amountPaidGbp, 1035);
  assert.equal(legacyPendingCos.outstandingBalanceGbp, 0);

  const explicitPendingCos = normalizeLegacyCosPaymentRecord({
    id: "c-manual-pending",
    cosNumber: "C5572D963",
    paymentStatus: "Pending",
    paymentAmountGbp: 1035,
    amountPaidGbp: 0,
    outstandingBalanceGbp: 1035,
    default1035PaidMigrated: true,
  });
  assert.equal(explicitPendingCos.paymentStatus, "Pending");
  assert.equal(explicitPendingCos.outstandingBalanceGbp, 1035);

  const legacyTx = normalizeLegacyCosTxRecord({
    id: "tx-old",
    paymentStatus: "Pending",
    totalPayableGbp: 600,
    amountPaidGbp: 0,
    outstandingBalanceGbp: 600,
  });
  assert.equal(legacyTx.paymentStatus, "Paid");
  assert.equal(legacyTx.totalPayableGbp, 1035);
  assert.equal(legacyTx.amountPaidGbp, 1035);
  assert.equal(legacyTx.outstandingBalanceGbp, 0);

  const oldSeedCfg = normalizeCosPaymentConfig({
    feeItems: [
      {
        id: "fee-cos-base",
        code: "COS-BASE",
        name: "CoS Application & Assignment Fee",
        description: "",
        category: "Base CoS Fee",
        amountGbp: 250,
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
        description: "",
        category: "Per-Year Surcharge",
        amountGbp: 350,
        appliesToCosType: "All",
        perYear: true,
        optional: false,
        active: true,
        sortOrder: 2,
      },
    ],
  });
  assert.equal(isLegacySeed600FeeConfig(oldSeedCfg.feeItems), false);
  const feeTotal = calculateDynamicCosFees(oldSeedCfg, {
    cosType: "Defined",
    durationYears: 2,
  });
  assert.equal(feeTotal.totalPayableGbp, 1035);
  assert.equal(feeTotal.amountPaidGbp, 1035);
  assert.equal(feeTotal.outstandingBalanceGbp, 0);
});
