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
