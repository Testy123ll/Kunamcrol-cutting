import type { BoardSource, UnitType } from "@/types/database";
import type { PlannedBoard } from "@/lib/planner";

export type OfflineSyncStatus = "not_synced" | "syncing" | "synced" | "needs_review";

export interface OfflineCuttingJobRecord {
  clientOfflineId: string;
  tempRef: string;
  customerId: string;
  customerName: string;
  customerPhone: string;
  boardName: string;
  boardColour: string;
  thickness: string;
  boardSource: BoardSource;
  boardNote: string;
  unit: UnitType;
  boardLengthMm: number;
  boardWidthMm: number;
  kerfMm: number;
  edgeTapeMm?: number;
  trimMm: number;
  grainDirection?: "none" | "along_length" | "along_width";
  edgeBandingNote?: string;
  boardsSupplied: number | null;
  boardsNeeded: number;
  totalPieces: number;
  totalCuts: number;
  wastePct: number;
  totalKobo: number;
  pieces: Array<{
    piece_letter: string;
    label: string;
    length_mm: number;
    width_mm: number;
    quantity: number;
    unit_price_kobo: number;
    tape_top?: boolean;
    tape_bottom?: boolean;
    tape_left?: boolean;
    tape_right?: boolean;
    grain_direction?: "none" | "along_length" | "along_width";
  }>;
  boards: PlannedBoard[];
  planJson: Record<string, unknown>;
  syncStatus: OfflineSyncStatus;
  errorMessage?: string;
  syncedQuoteNumber?: string;
  createdAt: string;
}

const DB_NAME = "kunamcrol-cutting-offline";
const DB_VERSION = 1;
const STORE_JOBS = "offline_jobs";

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_JOBS)) {
        db.createObjectStore(STORE_JOBS, { keyPath: "clientOfflineId" });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export function generateTempOfflineRef(clientOfflineId: string): string {
  return `OFF-${clientOfflineId.slice(0, 6).toUpperCase()}`;
}

export async function listOfflineJobs(): Promise<OfflineCuttingJobRecord[]> {
  if (typeof indexedDB === "undefined") return [];
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_JOBS, "readonly");
    const req = tx.objectStore(STORE_JOBS).getAll();
    req.onsuccess = () => {
      const items = (req.result as OfflineCuttingJobRecord[]) ?? [];
      items.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      resolve(items);
    };
    req.onerror = () => reject(req.error);
  });
}

export async function saveOfflineJob(rec: OfflineCuttingJobRecord): Promise<void> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_JOBS, "readwrite");
    tx.objectStore(STORE_JOBS).put(rec);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function updateOfflineJobStatus(
  clientOfflineId: string,
  patch: Partial<OfflineCuttingJobRecord>
): Promise<void> {
  const all = await listOfflineJobs();
  const target = all.find((j) => j.clientOfflineId === clientOfflineId);
  if (!target) return;
  await saveOfflineJob({ ...target, ...patch });
}
