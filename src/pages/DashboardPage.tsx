import { useCallback, useEffect, useState } from "react";
import { Download } from "lucide-react";
import { useAuth } from "@/context/AuthContext";
import { supabase } from "@/lib/supabase";
import { formatLagosDateTime, formatNairaFromKobo } from "@/lib/format";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Input } from "@/components/ui/Input";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { ErrorState, LoadingState } from "@/components/ui/StateViews";

interface DashboardData {
  total_received_kobo: number;
  totals_by_method: { cash: number; transfer: number; pos: number };
  payments: Array<{
    id: string;
    receipt_number: string;
    customer_name: string;
    amount_kobo: number;
    method: string;
    seen_in_bank: boolean;
    recorded_by_name: string;
    created_at: string;
  }>;
  jobs_by_status: Record<string, number>;
  ready_count: number;
  total_debts_kobo: number;
  total_refunds_kobo: number;
  busiest_boards: Array<{ size: string; jobs: number }>;
}

interface AuditRow {
  id: string;
  action: string;
  entity_type: string;
  details: Record<string, unknown>;
  created_at: string;
}

export function DashboardPage() {
  const { staff } = useAuth();
  const todayStr = new Date().toISOString().slice(0, 10);
  const [dateFrom, setDateFrom] = useState(todayStr);
  const [dateTo, setDateTo] = useState(todayStr);
  const [data, setData] = useState<DashboardData | null>(null);
  const [audit, setAudit] = useState<AuditRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    const [dRes, aRes] = await Promise.all([
      supabase.rpc("get_manager_dashboard", {
        p_date_from: dateFrom,
        p_date_to: dateTo,
      }),
      supabase
        .from("audit_log")
        .select("*")
        .order("created_at", { ascending: false })
        .limit(40),
    ]);
    if (dRes.error) setError(dRes.error.message);
    else setData(dRes.data as DashboardData);
    if (!aRes.error) setAudit((aRes.data as AuditRow[]) ?? []);
    setLoading(false);
  }, [dateFrom, dateTo]);

  useEffect(() => {
    if (staff?.role === "manager") void load();
  }, [load, staff?.role]);

  if (staff?.role !== "manager") {
    return <ErrorState message="Forbidden: only Manager can view the Manager Dashboard." />;
  }

  const exportCsv = () => {
    if (!data) return;
    const rows = [
      ["Time", "Receipt", "Customer", "Method", "Seen in Bank", "Amount (Naira)", "Staff"],
      ...data.payments.map((p) => [
        p.created_at,
        p.receipt_number,
        p.customer_name,
        p.method,
        p.seen_in_bank ? "Yes" : "No",
        String(Math.round(p.amount_kobo / 100)),
        p.recorded_by_name,
      ]),
    ];
    const csv = rows.map((r) => r.map((c) => `"${c.replace(/"/g, '""')}"`).join(",")).join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `kunamcrol-payments-${dateFrom}-to-${dateTo}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-[#151922]">Manager Dashboard &amp; Bank Reconciliation</h1>
          <p className="text-sm text-[#5A6475]">
            Every payment recorded, totals by method, debts, refunds, and immutable audit log.
          </p>
        </div>
        <div className="flex flex-wrap items-end gap-2">
          <Input label="From" type="date" value={dateFrom} onChange={(e) => setDateFrom(e.target.value)} />
          <Input label="To" type="date" value={dateTo} onChange={(e) => setDateTo(e.target.value)} />
          <Button variant="outline" onClick={exportCsv} disabled={!data}>
            <Download className="h-4 w-4" />
            Export CSV
          </Button>
        </div>
      </div>

      {loading ? (
        <LoadingState message="Loading Manager Dashboard..." />
      ) : error || !data ? (
        <ErrorState message={error ?? "Failed to load dashboard"} onRetry={() => void load()} />
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Card><div className="text-xs text-[#5A6475]">Money Received</div><div className="font-mono-tabular text-xl font-bold text-[#166534]">{formatNairaFromKobo(data.total_received_kobo)}</div></Card>
            <Card><div className="text-xs text-[#5A6475]">Ready for Collection</div><div className="font-mono-tabular text-xl font-bold">{data.ready_count}</div></Card>
            <Card><div className="text-xs text-[#5A6475]">Customer Debts</div><div className="font-mono-tabular text-xl font-bold text-[#991B1B]">{formatNairaFromKobo(data.total_debts_kobo)}</div></Card>
            <Card><div className="text-xs text-[#5A6475]">Refunds Paid</div><div className="font-mono-tabular text-xl font-bold">{formatNairaFromKobo(data.total_refunds_kobo)}</div></Card>
          </div>

          <Card className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-base font-bold text-[#151922]">Payments by Method</h2>
              <div className="flex flex-wrap gap-3 font-mono-tabular text-xs font-semibold">
                <span>Cash: {formatNairaFromKobo(data.totals_by_method.cash)}</span>
                <span>Transfer: {formatNairaFromKobo(data.totals_by_method.transfer)}</span>
                <span>POS: {formatNairaFromKobo(data.totals_by_method.pos)}</span>
              </div>
            </div>
            {data.payments.length === 0 ? (
              <p className="text-sm text-[#5A6475]">No payments recorded in this date range.</p>
            ) : (
              <div className="space-y-1.5">
                {data.payments.map((p) => (
                  <div key={p.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#DFE3EA] px-3 py-2 text-xs">
                    <div>
                      <strong className="font-mono-tabular text-[#0F62FE]">{p.receipt_number}</strong> • {p.customer_name} •{" "}
                      <StatusBadge label={p.method.toUpperCase()} tone="neutral" />
                      {p.method === "transfer" && p.seen_in_bank ? (
                        <span className="ml-1.5 text-[#166534]">Seen in bank ✓</span>
                      ) : null}
                    </div>
                    <div className="font-mono-tabular font-bold">
                      {formatNairaFromKobo(p.amount_kobo)} • {p.recorded_by_name}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </Card>

          <div className="grid gap-4 sm:grid-cols-2">
            <Card className="space-y-2">
              <h2 className="text-base font-bold text-[#151922]">Busiest Board Sizes</h2>
              {data.busiest_boards.length === 0 ? (
                <p className="text-xs text-[#5A6475]">No jobs yet.</p>
              ) : (
                data.busiest_boards.map((b, i) => (
                  <div key={i} className="flex justify-between text-xs">
                    <span className="font-mono-tabular">{b.size}</span>
                    <strong>{b.jobs} job(s)</strong>
                  </div>
                ))
              )}
            </Card>

            <Card className="space-y-2">
              <h2 className="text-base font-bold text-[#151922]">Audit Log (Recent 40)</h2>
              <div className="max-h-60 space-y-1.5 overflow-y-auto text-xs">
                {audit.map((a) => (
                  <div key={a.id} className="rounded bg-[#FAFBFD] p-2">
                    <div className="font-semibold text-[#151922]">{a.action}</div>
                    <div className="text-[#5A6475]">{formatLagosDateTime(a.created_at)}</div>
                  </div>
                ))}
              </div>
            </Card>
          </div>
        </>
      )}
    </div>
  );
}
