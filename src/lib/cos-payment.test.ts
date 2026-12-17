import test from "node:test";
import assert from "node:assert/strict";
import {
  calculateCosFeeBreakdown,
  COS_FEE_GBM_GBP,
  COS_FEE_TEMP_GBP,
  COS_PRIORITY_FEE_GBP,
  generateCosPaymentReference,
  ISC_RATE_LARGE_GBP,
  ISC_RATE_SMALL_GBP,
  resolveCosPayment,
  sanitizeCardLast4,
  summarizeCosPayments,
} from "./cos-payment";
import type { CosAllocation } from "@/types";

test("calculateCosFeeBreakdown calculates standard Small Sponsor 2-year CoS fees", () => {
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
});

test("calculateCosFeeBreakdown calculates Medium/Large Sponsor with Priority Service", () => {
  const res = calculateCosFeeBreakdown({
    feeTier: "Worker / GBM (£525)",
    sponsorSize: "Medium / Large",
    durationYears: 3,
    iscExempt: false,
    priorityService: true,
  });
  assert.equal(res.iscFeeGbp, ISC_RATE_LARGE_GBP * 3);
  assert.equal(res.priorityFeeGbp, COS_PRIORITY_FEE_GBP);
  assert.equal(res.totalAmountGbp, 525 + 3960 + 350);
});

test("calculateCosFeeBreakdown respects ISC exemption and Temporary tier", () => {
  const res = calculateCosFeeBreakdown({
    feeTier: "Temporary / Seasonal (£55)",
    sponsorSize: "Medium / Large",
    durationYears: 3,
    iscExempt: true,
    priorityService: false,
  });
  assert.equal(res.cosFeeGbp, COS_FEE_TEMP_GBP);
  assert.equal(res.iscDurationYears, 0);
  assert.equal(res.iscFeeGbp, 0);
  assert.equal(res.totalAmountGbp, COS_FEE_TEMP_GBP);
});

test("calculateCosFeeBreakdown clamps duration and handles Custom fees safely", () => {
  const res = calculateCosFeeBreakdown({
    feeTier: "Custom",
    customCosFeeGbp: 250,
    sponsorSize: "Small / Charitable",
    durationYears: 9,
    iscExempt: false,
  });
  assert.equal(res.cosFeeGbp, 250);
  assert.equal(res.iscDurationYears, 5);
  assert.equal(res.totalAmountGbp, 250 + ISC_RATE_SMALL_GBP * 5);
});

test("resolveCosPayment provides backwards-compatible defaults for legacy CoS docs", () => {
  const resolved = resolveCosPayment({
    id: "cos-1",
    cosNumber: "C5572D962",
    status: "Assigned",
  });
  assert.equal(resolved.paymentStatus, "Pending");
  assert.equal(resolved.cosFeeGbp, COS_FEE_GBM_GBP);
  assert.equal(resolved.iscFeeGbp, 0);
  assert.equal(resolved.totalAmountGbp, COS_FEE_GBM_GBP);
});

test("sanitizeCardLast4 strips non-digits and never retains full card numbers", () => {
  assert.equal(sanitizeCardLast4("4242-4242-4242-1234"), "1234");
  assert.equal(sanitizeCardLast4("89"), "89");
  assert.equal(sanitizeCardLast4("abc"), "");
});

test("generateCosPaymentReference produces clean uppercase UKVI reference", () => {
  assert.equal(generateCosPaymentReference(" c5572d962 ", 42), "UKVI-PAY-C5572D962-0042");
});

test("summarizeCosPayments aggregates Paid, Pending, Waived, and ignores Withdrawn pending balances", () => {
  const items = [
    {
      id: "1",
      cosNumber: "C10001",
      cosType: "Defined",
      status: "Assigned",
      paymentStatus: "Paid",
      paymentAmountGbp: 1253,
    },
    {
      id: "2",
      cosNumber: "C10002",
      cosType: "Undefined",
      status: "Available",
      paymentStatus: "Pending",
      paymentAmountGbp: 525,
    },
    {
      id: "3",
      cosNumber: "C10003",
      cosType: "Defined",
      status: "Withdrawn",
      paymentStatus: "Pending",
      paymentAmountGbp: 525,
    },
    {
      id: "4",
      cosNumber: "C10004",
      cosType: "Undefined",
      status: "Used",
      paymentStatus: "Waived",
      paymentAmountGbp: 0,
    },
  ] as CosAllocation[];

  const summary = summarizeCosPayments(items);
  assert.equal(summary.paidCount, 1);
  assert.equal(summary.totalPaidGbp, 1253);
  assert.equal(summary.pendingCount, 1);
  assert.equal(summary.totalPendingGbp, 525);
  assert.equal(summary.waivedCount, 1);
});
