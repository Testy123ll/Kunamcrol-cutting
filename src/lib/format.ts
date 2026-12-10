import type { UnitType } from "@/types/database";

export const UNIT_FACTORS: Record<UnitType, number> = {
  mm: 1,
  cm: 10,
  in: 25.4,
  ft: 304.8,
};

export function toWholeMm(value: number, unit: UnitType): number {
  if (!Number.isFinite(value)) return NaN;
  return Math.round(value * UNIT_FACTORS[unit]);
}

export function formatFromMm(mm: number, unit: UnitType): string {
  const num = Math.round((mm / UNIT_FACTORS[unit]) * 100) / 100;
  return String(num);
}

export function nairaToKobo(naira: number): number {
  if (!Number.isFinite(naira) || naira < 0) return 0;
  return Math.round(naira) * 100;
}

export function formatNairaFromKobo(kobo: number): string {
  const naira = Math.round(kobo / 100);
  return `₦${naira.toLocaleString("en-NG")}`;
}

export function formatLagosDateTime(iso: string): string {
  try {
    return new Intl.DateTimeFormat("en-NG", {
      timeZone: "Africa/Lagos",
      year: "numeric",
      month: "short",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

export function pieceIndexToLetter(i: number): string {
  return String.fromCharCode(65 + (i % 26)) + (i >= 26 ? Math.floor(i / 26) : "");
}

export function calculateEdgeBandingMeters(
  pieces: Array<{
    lengthMm: number;
    widthMm: number;
    quantity: number;
    tapeTop?: boolean;
    tapeBottom?: boolean;
    tapeLeft?: boolean;
    tapeRight?: boolean;
  }>
): number {
  let totalMm = 0;
  for (const p of pieces) {
    if (!Number.isFinite(p.lengthMm) || !Number.isFinite(p.widthMm) || !Number.isFinite(p.quantity)) {
      continue;
    }
    const lenSides = (p.tapeTop ? 1 : 0) + (p.tapeBottom ? 1 : 0);
    const widSides = (p.tapeLeft ? 1 : 0) + (p.tapeRight ? 1 : 0);
    totalMm += (lenSides * p.lengthMm + widSides * p.widthMm) * p.quantity;
  }
  return Math.round((totalMm / 1000) * 100) / 100;
}
