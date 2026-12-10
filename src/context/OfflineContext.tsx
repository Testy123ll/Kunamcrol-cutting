import React, { createContext, useCallback, useContext, useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import {
  listOfflineJobs,
  saveOfflineJob,
  updateOfflineJobStatus,
  type OfflineCuttingJobRecord,
} from "@/lib/offlineDb";

interface OfflineContextValue {
  online: boolean;
  offlineJobs: OfflineCuttingJobRecord[];
  unsyncedCount: number;
  syncingNow: boolean;
  enqueueOfflineJob: (rec: OfflineCuttingJobRecord) => Promise<void>;
  syncNow: () => Promise<void>;
}

const OfflineContext = createContext<OfflineContextValue | null>(null);

export function OfflineProvider({ children }: { children: React.ReactNode }) {
  const [online, setOnline] = useState(
    typeof navigator !== "undefined" ? navigator.onLine : true
  );
  const [offlineJobs, setOfflineJobs] = useState<OfflineCuttingJobRecord[]>([]);
  const [syncingNow, setSyncingNow] = useState(false);

  const reloadOfflineJobs = useCallback(async () => {
    try {
      const rows = await listOfflineJobs();
      setOfflineJobs(rows);
    } catch {
      setOfflineJobs([]);
    }
  }, []);

  const syncNow = useCallback(async () => {
    if (!navigator.onLine || syncingNow) return;
    const rows = await listOfflineJobs();
    const pending = rows.filter(
      (r) => r.syncStatus === "not_synced" || r.syncStatus === "needs_review"
    );
    if (pending.length === 0) return;

    setSyncingNow(true);
    for (const item of pending) {
      await updateOfflineJobStatus(item.clientOfflineId, { syncStatus: "syncing" });
      await reloadOfflineJobs();

      const { data, error } = await supabase.rpc("create_cutting_job", {
        p_customer_id: item.customerId,
        p_board_name: item.boardName,
        p_board_colour: item.boardColour,
        p_thickness: item.thickness,
        p_board_source: item.boardSource,
        p_board_note: item.boardNote,
        p_unit: item.unit,
        p_board_length_mm: item.boardLengthMm,
        p_board_width_mm: item.boardWidthMm,
        p_kerf_mm: item.kerfMm,
        p_trim_mm: item.trimMm,
        p_boards_supplied: item.boardsSupplied,
        p_boards_needed: item.boardsNeeded,
        p_total_pieces: item.totalPieces,
        p_total_cuts: item.totalCuts,
        p_waste_pct: item.wastePct,
        p_pieces: item.pieces,
        p_boards: item.boards,
        p_plan_json: item.planJson,
        p_client_offline_id: item.clientOfflineId,
        p_edge_tape_mm: item.edgeTapeMm ?? 0,
        p_grain_direction: item.grainDirection ?? "none",
        p_edge_banding_note: item.edgeBandingNote ?? "",
      });

      if (error || !data?.job_id) {
        await updateOfflineJobStatus(item.clientOfflineId, {
          syncStatus: "needs_review",
          errorMessage: error?.message ?? "Sync failed",
        });
      } else {
        await updateOfflineJobStatus(item.clientOfflineId, {
          syncStatus: "synced",
          syncedQuoteNumber: data.quote_number as string,
          errorMessage: undefined,
        });
      }
    }
    setSyncingNow(false);
    await reloadOfflineJobs();
  }, [reloadOfflineJobs, syncingNow]);

  useEffect(() => {
    void reloadOfflineJobs();
    const onUp = () => {
      setOnline(true);
      void syncNow();
    };
    const onDown = () => setOnline(false);
    window.addEventListener("online", onUp);
    window.addEventListener("offline", onDown);
    return () => {
      window.removeEventListener("online", onUp);
      window.removeEventListener("offline", onDown);
    };
  }, [reloadOfflineJobs, syncNow]);

  const enqueueOfflineJob = async (rec: OfflineCuttingJobRecord) => {
    await saveOfflineJob(rec);
    await reloadOfflineJobs();
  };

  const unsyncedCount = offlineJobs.filter((j) => j.syncStatus !== "synced").length;

  return (
    <OfflineContext.Provider
      value={{ online, offlineJobs, unsyncedCount, syncingNow, enqueueOfflineJob, syncNow }}
    >
      {children}
    </OfflineContext.Provider>
  );
}

export function useOffline() {
  const ctx = useContext(OfflineContext);
  if (!ctx) throw new Error("useOffline must be used inside OfflineProvider");
  return ctx;
}
