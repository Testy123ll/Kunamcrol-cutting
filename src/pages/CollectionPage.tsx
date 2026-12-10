import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { CheckCircle2, Lock, Scissors, WifiOff } from "lucide-react";
import { useOffline } from "@/context/OfflineContext";
import { supabase } from "@/lib/supabase";
import { formatNairaFromKobo } from "@/lib/format";
import { canHandoverJob } from "@/lib/moneyRules";
import type { JobStatus, JobSummary } from "@/types/database";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { EmptyState, ErrorState, LoadingState } from "@/components/ui/StateViews";
import { jobStatusBadge } from "./JobsPage";

export function CollectionPage() {
  const { online } = useOffline();
  const [jobs, setJobs] = useState<JobSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: "ok" | "err"; text: string } | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    const { data, error: rpcErr } = await supabase.rpc("list_jobs", {
      p_search: "",
      p_status: "",
    });
    if (rpcErr) {
      setError(rpcErr.message);
    } else {
      const all = (data as JobSummary[]) ?? [];
      setJobs(
        all.filter((j) =>
          ["part_paid", "paid", "cutting", "ready"].includes(j.status)
        )
      );
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const updateStage = async (jobId: string, nextStatus: JobStatus) => {
    if (!online) {
      setFeedback({ type: "err", text: "Internet connection required to update job stage or hand over." });
      return;
    }
    setFeedback(null);
    setBusyId(jobId);
    const { error: rpcErr } = await supabase.rpc("update_job_stage", {
      p_job_id: jobId,
      p_next_status: nextStatus,
    });
    setBusyId(null);
    if (rpcErr) {
      setFeedback({ type: "err", text: rpcErr.message });
      return;
    }
    setFeedback({ type: "ok", text: `Job marked as ${nextStatus}.` });
    await load();
  };

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-bold text-[#151922]">Cutting &amp; Collection</h1>
        <p className="text-sm text-[#5A6475]">
          Mark jobs Cutting, Ready, or Collected. Handover is blocked until paid in full or Manager approves credit.
        </p>
      </div>

      {!online ? (
        <div className="flex items-center gap-2 rounded-lg bg-[#FFFBEB] p-3 text-xs font-medium text-[#92400E]">
          <WifiOff className="h-4 w-4 shrink-0" />
          <span>Offline: handover and stage updates require an internet connection.</span>
        </div>
      ) : null}

      {feedback ? (
        <div className={`rounded-lg p-3 text-sm font-medium ${feedback.type === "ok" ? "bg-[#DCFCE7] text-[#166534]" : "bg-[#FEE2E2] text-[#991B1B]"}`}>
          {feedback.text}
        </div>
      ) : null}

      {loading ? (
        <LoadingState message="Loading active cutting jobs..." />
      ) : error ? (
        <ErrorState message={error} onRetry={() => void load()} />
      ) : jobs.length === 0 ? (
        <EmptyState
          title="No jobs in cutting or collection"
          description="Paid and part-paid jobs will appear here for the workshop."
        />
      ) : (
        <div className="space-y-3">
          {jobs.map((j) => {
            const badge = jobStatusBadge(j.status);
            const canCollect = canHandoverJob(j.confirmed_paid_kobo, j.total_kobo, j.credit_approved);
            const balance = Math.max(j.total_kobo - j.confirmed_paid_kobo, 0);

            return (
              <Card key={j.id} className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <Link
                        to={`/jobs/${j.id}`}
                        className="font-mono-tabular text-sm font-bold text-[#0F62FE] hover:underline"
                      >
                        {j.receipt_number ?? j.quote_number}
                      </Link>
                      <StatusBadge label={badge.label} tone={badge.tone} />
                      {j.credit_approved ? (
                        <StatusBadge label="Credit Approved" tone="warning" />
                      ) : null}
                    </div>
                    <div className="font-semibold text-[#151922]">{j.customer_name}</div>
                    <div className="text-xs text-[#5A6475]">
                      {j.board_name} ({j.board_colour}) • {j.boards_needed} board(s)
                    </div>
                  </div>
                  <div className="font-mono-tabular text-right text-xs">
                    <div>Total: <strong>{formatNairaFromKobo(j.total_kobo)}</strong></div>
                    <div className={balance === 0 ? "text-[#166534]" : "text-[#991B1B]"}>
                      Balance: <strong>{formatNairaFromKobo(balance)}</strong>
                    </div>
                  </div>
                </div>

                {!canCollect ? (
                  <div className="flex items-center gap-2 rounded-lg bg-[#FEF2F2] p-2.5 text-xs font-medium text-[#991B1B]">
                    <Lock className="h-3.5 w-3.5 shrink-0" />
                    <span>
                      Handover blocked until balance ({formatNairaFromKobo(balance)}) is paid or Manager approves credit.
                    </span>
                  </div>
                ) : null}

                <div className="flex flex-wrap gap-2">
                  <Link to={`/jobs/${j.id}`}>
                    <Button size="sm" variant="outline">
                      Open Cutting Sheet
                    </Button>
                  </Link>
                  {j.status !== "cutting" && j.status !== "ready" ? (
                    <Button
                      size="sm"
                      variant="secondary"
                      disabled={!online || busyId === j.id}
                      onClick={() => void updateStage(j.id, "cutting")}
                    >
                      <Scissors className="h-4 w-4" />
                      Mark Cutting
                    </Button>
                  ) : null}
                  {j.status !== "ready" ? (
                    <Button
                      size="sm"
                      variant="secondary"
                      disabled={!online || busyId === j.id}
                      onClick={() => void updateStage(j.id, "ready")}
                    >
                      Mark Ready
                    </Button>
                  ) : null}
                  <Button
                    size="sm"
                    disabled={!online || !canCollect || busyId === j.id}
                    onClick={() => void updateStage(j.id, "collected")}
                  >
                    <CheckCircle2 className="h-4 w-4" />
                    Mark Collected
                  </Button>
                </div>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
