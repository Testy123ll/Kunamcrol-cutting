import React, { useCallback, useEffect, useState } from "react";
import { WifiOff } from "lucide-react";
import { useAuth } from "@/context/AuthContext";
import { useOffline } from "@/context/OfflineContext";
import { supabase } from "@/lib/supabase";
import { formatLagosDateTime, formatNairaFromKobo, nairaToKobo } from "@/lib/format";
import type { JobSummary } from "@/types/database";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Input } from "@/components/ui/Input";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { EmptyState, ErrorState, LoadingState } from "@/components/ui/StateViews";

interface RefundRow {
  id: string;
  job_id: string;
  refund_number: string;
  amount_kobo: number;
  reason: string;
  status: "pending" | "approved" | "rejected" | "paid";
  requested_by: string;
  created_at: string;
}

export function RefundsPage() {
  const { staff } = useAuth();
  const { online } = useOffline();
  const isManager = staff?.role === "manager";

  const [refunds, setRefunds] = useState<RefundRow[]>([]);
  const [jobs, setJobs] = useState<JobSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: "ok" | "err"; text: string } | null>(null);

  const [selectedJobId, setSelectedJobId] = useState("");
  const [amountNaira, setAmountNaira] = useState("");
  const [reason, setReason] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    const [rRes, jRes] = await Promise.all([
      supabase.from("refunds").select("*").order("created_at", { ascending: false }),
      supabase.rpc("list_jobs", { p_search: "", p_status: "" }),
    ]);
    if (rRes.error || jRes.error) {
      setError(rRes.error?.message ?? jRes.error?.message ?? "Failed to load refunds");
    } else {
      setRefunds((rRes.data as RefundRow[]) ?? []);
      const refundable = ((jRes.data as JobSummary[]) ?? []).filter(
        (j) => j.confirmed_paid_kobo > 0 && j.status !== "cancelled"
      );
      setJobs(refundable);
      setSelectedJobId((prev) => prev || refundable[0]?.id || "");
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const handleRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!online) {
      setFeedback({ type: "err", text: "Internet connection required for refunds." });
      return;
    }
    setFeedback(null);
    const kobo = nairaToKobo(Number(amountNaira));
    if (!selectedJobId || kobo <= 0 || reason.trim().length < 3) {
      setFeedback({ type: "err", text: "Select a receipt, valid amount, and reason (min 3 chars)." });
      return;
    }
    setSubmitting(true);
    const { data, error: rpcErr } = await supabase.rpc("request_refund_or_cancel", {
      p_job_id: selectedJobId,
      p_amount_kobo: kobo,
      p_reason: reason.trim(),
    });
    setSubmitting(false);
    if (rpcErr) {
      setFeedback({ type: "err", text: rpcErr.message });
      return;
    }
    setAmountNaira("");
    setReason("");
    setFeedback({
      type: "ok",
      text: `Refund note ${data?.refund_number ?? ""} submitted for Manager approval.`,
    });
    await load();
  };

  const handleReview = async (refundId: string, approve: boolean) => {
    const { error: rpcErr } = await supabase.rpc("review_refund", {
      p_refund_id: refundId,
      p_approve: approve,
    });
    if (rpcErr) {
      setFeedback({ type: "err", text: rpcErr.message });
      return;
    }
    setFeedback({ type: "ok", text: approve ? "Refund approved." : "Refund rejected." });
    await load();
  };

  const handlePayout = async (refundId: string) => {
    const { error: rpcErr } = await supabase.rpc("payout_refund", {
      p_refund_id: refundId,
    });
    if (rpcErr) {
      setFeedback({ type: "err", text: rpcErr.message });
      return;
    }
    setFeedback({ type: "ok", text: "Refund marked as paid out." });
    await load();
  };

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-bold text-[#151922]">Refunds &amp; Cancellations</h1>
        <p className="text-sm text-[#5A6475]">
          Request with a reason, Manager approves (no self-approval), then Secretary/Accountant pays out.
        </p>
      </div>

      {!online ? (
        <div className="flex items-center gap-2 rounded-lg bg-[#FFFBEB] p-3 text-xs font-medium text-[#92400E]">
          <WifiOff className="h-4 w-4 shrink-0" />
          <span>Offline: refund requests and payouts require internet.</span>
        </div>
      ) : null}

      {feedback ? (
        <div className={`rounded-lg p-3 text-sm font-medium ${feedback.type === "ok" ? "bg-[#DCFCE7] text-[#166534]" : "bg-[#FEE2E2] text-[#991B1B]"}`}>
          {feedback.text}
        </div>
      ) : null}

      <Card className="space-y-3">
        <h2 className="text-base font-bold text-[#151922]">Request Refund</h2>
        <form onSubmit={(e) => void handleRequest(e)} className="grid gap-3 sm:grid-cols-3 sm:items-end">
          <div className="flex flex-col gap-1.5">
            <label className="text-xs font-medium text-[#5A6475]">Receipt</label>
            <select
              value={selectedJobId}
              onChange={(e) => setSelectedJobId(e.target.value)}
              className="min-h-12 rounded-lg border border-[#DFE3EA] bg-white px-3 text-sm"
            >
              {jobs.length === 0 ? (
                <option value="">No paid receipts</option>
              ) : (
                jobs.map((j) => (
                  <option key={j.id} value={j.id}>
                    {j.receipt_number ?? j.quote_number} • {j.customer_name} (Paid{" "}
                    {formatNairaFromKobo(j.confirmed_paid_kobo)})
                  </option>
                ))
              )}
            </select>
          </div>
          <Input
            label="Refund Amount (₦)"
            type="number"
            min="1"
            value={amountNaira}
            onChange={(e) => setAmountNaira(e.target.value)}
          />
          <Input
            label="Reason *"
            placeholder="Reason for refund"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
          />
          <Button type="submit" disabled={!online || submitting || jobs.length === 0}>
            {submitting ? "Submitting..." : "Submit Refund Request"}
          </Button>
        </form>
      </Card>

      {loading ? (
        <LoadingState message="Loading refund notes..." />
      ) : error ? (
        <ErrorState message={error} onRetry={() => void load()} />
      ) : refunds.length === 0 ? (
        <EmptyState
          title="No refund requests yet"
          description="Refund notes linked to receipts will appear here."
        />
      ) : (
        <div className="space-y-2.5">
          {refunds.map((r) => (
            <Card key={r.id} className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="flex items-center gap-2">
                  <span className="font-mono-tabular text-sm font-bold text-[#0F62FE]">
                    {r.refund_number}
                  </span>
                  <StatusBadge
                    label={r.status}
                    tone={
                      r.status === "paid"
                        ? "success"
                        : r.status === "approved"
                          ? "accent"
                          : r.status === "rejected"
                            ? "danger"
                            : "warning"
                    }
                  />
                </div>
                <div className="font-mono-tabular text-base font-bold text-[#151922]">
                  {formatNairaFromKobo(r.amount_kobo)}
                </div>
                <div className="text-xs text-[#5A6475]">
                  {r.reason} • {formatLagosDateTime(r.created_at)}
                </div>
              </div>

              <div className="flex flex-wrap gap-2">
                {r.status === "pending" && isManager && r.requested_by !== staff?.id ? (
                  <>
                    <Button size="sm" onClick={() => void handleReview(r.id, true)}>
                      Approve
                    </Button>
                    <Button size="sm" variant="outline" onClick={() => void handleReview(r.id, false)}>
                      Reject
                    </Button>
                  </>
                ) : null}
                {r.status === "approved" ? (
                  <Button size="sm" onClick={() => void handlePayout(r.id)}>
                    Mark Paid Out
                  </Button>
                ) : null}
              </div>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
