import { describe, expect, it } from "vitest";
import {
  calculateBalanceKobo,
  calculateBoardPricingTotals,
  canApproveReversalOrCredit,
  canHandoverJob,
  canManageStaffOrSettings,
  validatePaymentSubmission,
  validateRefundRequest,
} from "@/lib/moneyRules";
import { generateTempOfflineRef } from "@/lib/offlineDb";

describe("KUNAMCROL Money, Reversal & Permission Rules (Prompt 3)", () => {
  it("blocks overpayment and computes part-payment & full-payment balances accurately", () => {
    const seen = new Set<string>();
    const part = validatePaymentSubmission({
      totalKobo: 1120000,
      confirmedPaidKobo: 0,
      amountKobo: 500000,
      method: "cash",
      seenInBank: false,
      idempotencyKey: "k-1",
      seenKeys: seen,
    });
    expect(part).toEqual({ ok: true, nextPaidKobo: 500000, nextStatus: "part_paid" });
    seen.add("k-1");

    const over = validatePaymentSubmission({
      totalKobo: 1120000,
      confirmedPaidKobo: 500000,
      amountKobo: 700000,
      method: "pos",
      seenInBank: false,
      idempotencyKey: "k-2",
      seenKeys: seen,
    });
    expect(over.ok).toBe(false);
    expect(calculateBalanceKobo(1120000, 500000)).toBe(620000);

    const full = validatePaymentSubmission({
      totalKobo: 1120000,
      confirmedPaidKobo: 500000,
      amountKobo: 620000,
      method: "pos",
      seenInBank: false,
      idempotencyKey: "k-3",
      seenKeys: seen,
    });
    expect(full).toEqual({ ok: true, nextPaidKobo: 1120000, nextStatus: "paid" });
    expect(calculateBalanceKobo(1120000, 1120000)).toBe(0);
  });

  it("blocks bank transfer unless Seen in the bank account is ticked", () => {
    const res = validatePaymentSubmission({
      totalKobo: 500000,
      confirmedPaidKobo: 0,
      amountKobo: 500000,
      method: "transfer",
      seenInBank: false,
      idempotencyKey: "t-1",
      seenKeys: new Set(),
    });
    expect(res.ok).toBe(false);
  });

  it("blocks double submission with the same idempotency key", () => {
    const seen = new Set(["dup-1"]);
    const res = validatePaymentSubmission({
      totalKobo: 500000,
      confirmedPaidKobo: 0,
      amountKobo: 250000,
      method: "cash",
      seenInBank: false,
      idempotencyKey: "dup-1",
      seenKeys: seen,
    });
    expect(res.ok).toBe(false);
  });

  it("requires Manager role and blocks self-approval on reversals & credit", () => {
    expect(canApproveReversalOrCredit("secretary", "u1", "u2")).toBe(false);
    expect(canApproveReversalOrCredit("manager", "u1", "u1")).toBe(false);
    expect(canApproveReversalOrCredit("manager", "u1", "u2")).toBe(true);
    expect(canManageStaffOrSettings("secretary")).toBe(false);
    expect(canManageStaffOrSettings("manager")).toBe(true);
  });

  it("blocks handover unless paid in full or Manager approved credit", () => {
    expect(canHandoverJob(500000, 1120000, false)).toBe(false);
    expect(canHandoverJob(500000, 1120000, true)).toBe(true);
    expect(canHandoverJob(1120000, 1120000, false)).toBe(true);
  });

  it("supports partial refunds and blocks refunding more than confirmed paid", () => {
    const first = validateRefundRequest({
      confirmedPaidKobo: 1120000,
      alreadyRefundedKobo: 0,
      amountKobo: 400000,
      reason: "Customer reduced order",
    });
    expect(first).toEqual({ ok: true, remainingRefundableKobo: 720000 });

    const second = validateRefundRequest({
      confirmedPaidKobo: 1120000,
      alreadyRefundedKobo: 400000,
      amountKobo: 800000,
      reason: "Duplicate refund attempt",
    });
    expect(second.ok).toBe(false);
  });

  it("generates deterministic temporary offline references", () => {
    const ref = generateTempOfflineRef("a1b2c3d4-0000-0000-0000-000000000000");
    expect(ref).toBe("OFF-A1B2C3");
  });

  it("computes per-board job totals accurately including extra charges", () => {
    const totals = calculateBoardPricingTotals(3, 500000, 15000, 200000);
    expect(totals.boardsTotalKobo).toBe(1500000);
    expect(totals.extraChargeKobo).toBe(200000);
    expect(totals.totalKobo).toBe(1715000);
  });
});
