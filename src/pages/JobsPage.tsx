import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { PlusCircle, Search } from "lucide-react";
import { useOffline } from "@/context/OfflineContext";
import { supabase } from "@/lib/supabase";
import { formatLagosDateTime, formatNairaFromKobo } from "@/lib/format";
import type { JobStatus, JobSummary } from "@/types/database";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Input } from "@/components/ui/Input";
import { StatusBadge, type BadgeTone } from "@/components/ui/StatusBadge";
import { EmptyState, ErrorState, LoadingState } from "@/components/ui/StateViews";

export function jobStatusBadge(status: JobStatus): { label: string; tone: BadgeTone } {
  switch (status) {
    case "quote":
      return { label: "Quote", tone: "accent" };
    case "part_paid":
      return { label: "Part Paid", tone: "warning" };
    case "paid":
      return { label: "Paid", tone: "success" };
    case "cutting":
      return { label: "Cutting", tone: "warning" };
    case "ready":
      return { label: "Ready", tone: "success" };
    case "collected":
      return { label: "Collected", tone: "neutral" };
    case "cancelled":
      return { label: "Cancelled", tone: "danger" };
  }
}

export function JobsPage() {
  const { offlineJobs } = useOffline();
  const [jobs, setJobs] = useState<JobSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("");

  const loadJobs = useCallback(async () => {
    setLoading(true);
    setError(null);
    const { data, error: rpcErr } = await supabase.rpc("list_jobs", {
      p_search: search,
      p_status: statusFilter,
    });
    if (rpcErr) setError(rpcErr.message);
    else setJobs((data as JobSummary[]) ?? []);
    setLoading(false);
  }, [search, statusFilter]);

  useEffect(() => {
    const t = setTimeout(() => void loadJobs(), 180);
    return () => clearTimeout(t);
  }, [loadJobs]);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-[#151922]">Cutting Jobs</h1>
          <p className="text-sm text-[#5A6475]">
            Quotes, cutting receipts, payments, and cutting sheets.
          </p>
        </div>
        <Link to="/jobs/new">
          <Button>
            <PlusCircle className="h-4 w-4" />
            New Cutting Job
          </Button>
        </Link>
      </div>

      <div className="grid gap-3 sm:grid-cols-3">
        <div className="relative sm:col-span-2">
          <Search className="pointer-events-none absolute left-3.5 top-4 h-4 w-4 text-[#8B95A5]" />
          <Input
            className="pl-10"
            placeholder="Search K-2026-00001, Q-2026-00001, customer, or phone..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        <select
          aria-label="Filter by status"
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="min-h-12 rounded-lg border border-[#DFE3EA] bg-white px-3 text-sm"
        >
          <option value="">All Statuses</option>
          <option value="quote">Quote</option>
          <option value="part_paid">Part Paid</option>
          <option value="paid">Paid</option>
          <option value="cutting">Cutting</option>
          <option value="ready">Ready</option>
          <option value="collected">Collected</option>
          <option value="cancelled">Cancelled</option>
        </select>
      </div>

      {offlineJobs.filter((o) => o.syncStatus !== "synced").length > 0 ? (
        <div className="space-y-2">
          <div className="text-xs font-bold uppercase text-[#92400E]">
            Offline Queue (Not Yet Synced)
          </div>
          {offlineJobs
            .filter((o) => o.syncStatus !== "synced")
            .map((o) => (
              <Card key={o.clientOfflineId} className="flex items-center justify-between border-[#FDE68A] bg-[#FFFBEB]">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-mono-tabular text-sm font-bold text-[#92400E]">
                      {o.tempRef}
                    </span>
                    <StatusBadge
                      label={
                        o.syncStatus === "syncing"
                          ? "Syncing"
                          : o.syncStatus === "needs_review"
                            ? "Needs review"
                            : "Not synced"
                      }
                      tone={o.syncStatus === "needs_review" ? "danger" : "warning"}
                    />
                  </div>
                  <div className="text-sm font-semibold">{o.customerName}</div>
                  <div className="text-xs text-[#5A6475]">
                    {o.boardName} ({o.boardColour}) • {o.boardsNeeded} board(s)
                  </div>
                </div>
                <div className="font-mono-tabular font-bold">
                  {formatNairaFromKobo(o.totalKobo)}
                </div>
              </Card>
            ))}
        </div>
      ) : null}

      {loading ? (
        <LoadingState message="Loading cutting jobs..." />
      ) : error ? (
        <ErrorState message={error} onRetry={() => void loadJobs()} />
      ) : jobs.length === 0 ? (
        <EmptyState
          title="No cutting jobs yet"
          description="Create a new cutting job to calculate cuts and generate a quote."
        />
      ) : (
        <div className="space-y-3">
          {jobs.map((j) => {
            const badge = jobStatusBadge(j.status);
            return (
              <Link key={j.id} to={`/jobs/${j.id}`} className="block">
                <Card className="flex flex-col justify-between gap-3 hover:border-[#0F62FE] sm:flex-row sm:items-center">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono-tabular text-sm font-bold text-[#0F62FE]">
                        {j.receipt_number ?? j.quote_number}
                      </span>
                      <StatusBadge label={badge.label} tone={badge.tone} />
                      {j.credit_approved ? (
                        <StatusBadge label="Credit Approved" tone="warning" />
                      ) : null}
                    </div>
                    <div className="font-semibold text-[#151922]">{j.customer_name}</div>
                    <div className="text-xs text-[#5A6475]">
                      {j.board_name} ({j.board_colour}) • {j.boards_needed} board(s) •{" "}
                      {formatLagosDateTime(j.created_at)}
                    </div>
                  </div>
                  <div className="text-left sm:text-right">
                    <div className="font-mono-tabular text-lg font-bold text-[#151922]">
                      {formatNairaFromKobo(j.total_kobo)}
                    </div>
                    <div className="font-mono-tabular text-xs text-[#5A6475]">
                      Paid: {formatNairaFromKobo(j.confirmed_paid_kobo)}
                    </div>
                  </div>
                </Card>
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
}
