import type { JobStatus, PaymentMethod, StaffRole } from "@/types/database";

export interface PricedPieceRow {
  quantity: number;
  unitPriceKobo: number;
}

export function calculateJobTotals(
  pieces: PricedPieceRow[],
  cuttingChargeKobo = 0
): { piecesTotalKobo: number; totalKobo: number } {
  for (const row of pieces) {
    if (!Number.isInteger(row.quantity) || row.quantity <= 0) {
      throw new Error("Piece quantity must be a whole number above zero.");
    }
    if (!Number.isInteger(row.unitPriceKobo) || row.unitPriceKobo < 0) {
      throw new Error("Every size row must have a non-negative price.");
    }
  }
  const piecesTotalKobo = pieces.reduce(
    (sum, row) => sum + row.quantity * row.unitPriceKobo,
    0
  );
  return {
    piecesTotalKobo,
    totalKobo: piecesTotalKobo + Math.max(0, cuttingChargeKobo),
  };
}

export function calculateBoardPricingTotals(
  boardsNeeded: number,
  pricePerBoardKobo: number,
  cuttingChargeKobo = 0,
  extraChargeKobo = 0
): { boardsTotalKobo: number; extraChargeKobo: number; totalKobo: number } {
  if (!Number.isInteger(boardsNeeded) || boardsNeeded < 0) {
    throw new Error("Boards needed must be zero or more.");
  }
  if (!Number.isInteger(pricePerBoardKobo) || pricePerBoardKobo < 0) {
    throw new Error("Price per board must be a non-negative whole Naira amount.");
  }
  if (!Number.isInteger(extraChargeKobo) || extraChargeKobo < 0) {
    throw new Error("Extra charge must be a non-negative whole Naira amount.");
  }
  const boardsTotalKobo = boardsNeeded * pricePerBoardKobo;
  const safeExtra = Math.max(0, extraChargeKobo);
  return {
    boardsTotalKobo,
    extraChargeKobo: safeExtra,
    totalKobo: boardsTotalKobo + Math.max(0, cuttingChargeKobo) + safeExtra,
  };
}

export function calculateBalanceKobo(
  totalKobo: number,
  confirmedPaidKobo: number,
  refundedKobo = 0
): number {
  return Math.max(totalKobo - confirmedPaidKobo + refundedKobo, 0);
}

export function validatePaymentSubmission(params: {
  totalKobo: number;
  confirmedPaidKobo: number;
  amountKobo: number;
  method: PaymentMethod;
  seenInBank: boolean;
  idempotencyKey: string;
  seenKeys: Set<string>;
}): { ok: true; nextPaidKobo: number; nextStatus: JobStatus } | { ok: false; error: string } {
  if (!Number.isInteger(params.amountKobo) || params.amountKobo <= 0) {
    return { ok: false, error: "Payment amount must be greater than zero." };
  }
  if (params.seenKeys.has(params.idempotencyKey)) {
    return { ok: false, error: "Duplicate submission blocked." };
  }
  if (params.method === "transfer" && !params.seenInBank) {
    return {
      ok: false,
      error: 'Bank transfer requires ticking "Seen in the bank account" first.',
    };
  }
  const nextPaidKobo = params.confirmedPaidKobo + params.amountKobo;
  if (nextPaidKobo > params.totalKobo) {
    return {
      ok: false,
      error: `Overpayment blocked: remaining balance is ${params.totalKobo - params.confirmedPaidKobo} kobo.`,
    };
  }
  return {
    ok: true,
    nextPaidKobo,
    nextStatus: nextPaidKobo >= params.totalKobo ? "paid" : "part_paid",
  };
}

export function canApproveReversalOrCredit(
  actorRole: StaffRole,
  actorId: string,
  requestedById: string
): boolean {
  return actorRole === "manager" && actorId !== requestedById;
}

export function canManageStaffOrSettings(actorRole: StaffRole): boolean {
  return actorRole === "manager";
}

export function canHandoverJob(
  confirmedPaidKobo: number,
  totalKobo: number,
  creditApproved: boolean
): boolean {
  return confirmedPaidKobo >= totalKobo || creditApproved;
}

export function validateRefundRequest(params: {
  confirmedPaidKobo: number;
  alreadyRefundedKobo: number;
  amountKobo: number;
  reason: string;
}): { ok: true; remainingRefundableKobo: number } | { ok: false; error: string } {
  if (params.reason.trim().length < 3) {
    return { ok: false, error: "Reason (min 3 characters) is required." };
  }
  if (!Number.isInteger(params.amountKobo) || params.amountKobo <= 0) {
    return { ok: false, error: "Refund amount must be greater than zero." };
  }
  const maxRefundable = Math.max(
    params.confirmedPaidKobo - params.alreadyRefundedKobo,
    0
  );
  if (params.amountKobo > maxRefundable) {
    return {
      ok: false,
      error: `Refund exceeds confirmed paid amount (max refundable: ${maxRefundable} kobo).`,
    };
  }
  return {
    ok: true,
    remainingRefundableKobo: maxRefundable - params.amountKobo,
  };
}
