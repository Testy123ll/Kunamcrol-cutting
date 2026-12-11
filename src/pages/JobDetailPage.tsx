import React, { useCallback, useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { ArrowLeft, CheckCircle2, Edit3, Printer, Recycle, Share2, Trash2 } from "lucide-react";
import { useAuth } from "@/context/AuthContext";
import { supabase } from "@/lib/supabase";
import { formatLagosDateTime, formatNairaFromKobo, nairaToKobo } from "@/lib/format";
import { shareOrDownloadElementPdf } from "@/lib/receiptPdf";
import type { JobDetail, PaymentMethod } from "@/types/database";
import { CuttingSheetDocument } from "@/components/receipts/CuttingSheetDocument";
import { PartLabelsDocument } from "@/components/receipts/PartLabelsDocument";
import { ReceiptDocument, type PrintPaperSize } from "@/components/receipts/ReceiptDocument";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Input } from "@/components/ui/Input";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { ErrorState, LoadingState } from "@/components/ui/StateViews";
import { jobStatusBadge } from "./JobsPage";

export function JobDetailPage() {
  const { id } = useParams<{ id: string }>();
  const { staff, settings } = useAuth();

  const [job, setJob] = useState<JobDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [docView, setDocView] = useState<"receipt" | "sheet" | "labels" | "all">("receipt");
  const [paperSize, setPaperSize] = useState<PrintPaperSize>("a4");
  const [shareMsg, setShareMsg] = useState<string | null>(null);

  const [amountNaira, setAmountNaira] = useState("");
  const [method, setMethod] = useState<PaymentMethod>("cash");
  const [seenInBank, setSeenInBank] = useState(false);
  const [reference, setReference] = useState("");
  const [payBusy, setPayBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ type: "ok" | "err"; text: string } | null>(null);

  const [revPaymentId, setRevPaymentId] = useState<string | null>(null);
  const [revReason, setRevReason] = useState("");
  const [offcutBusy, setOffcutBusy] = useState(false);
  const [savedOffcuts, setSavedOffcuts] = useState<
    Array<{ id: string; length_mm: number; width_mm: number; board_name: string; board_colour: string; thickness: string }>
  >([]);

  const loadJob = useCallback(async () => {
    if (!id) return;
    setLoading(true);
    setError(null);
    const { data, error: rpcErr } = await supabase.rpc("get_job_detail", {
      p_job_id: id,
    });
    if (rpcErr || !data) setError(rpcErr?.message ?? "Failed to load job");
    else {
      setJob(data as JobDetail);
      const { data: offcutData } = await supabase
        .from("saved_offcuts")
        .select("id, length_mm, width_mm, board_name, board_colour, thickness")
        .eq("job_id", id)
        .eq("is_used", false);
      setSavedOffcuts((offcutData as typeof savedOffcuts) ?? []);
    }
    setLoading(false);
  }, [id]);

  useEffect(() => {
    void loadJob();
  }, [loadJob]);

  const handleRecordPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!job) return;
    setFeedback(null);
    const amountKobo = nairaToKobo(Number(amountNaira));
    if (amountKobo <= 0) {
      setFeedback({ type: "err", text: "Enter a payment amount greater than ₦0." });
      return;
    }
    if (method === "transfer" && !seenInBank) {
      setFeedback({
        type: "err",
        text: 'Tick "Seen in the bank account" before saving a bank transfer.',
      });
      return;
    }

    setPayBusy(true);
    const { data, error: rpcErr } = await supabase.rpc("record_and_confirm_payment", {
      p_job_id: job.id,
      p_amount_kobo: amountKobo,
      p_method: method,
      p_seen_in_bank: seenInBank,
      p_reference: reference.trim(),
      p_idempotency_key: crypto.randomUUID(),
    });
    setPayBusy(false);

    if (rpcErr) {
      setFeedback({ type: "err", text: rpcErr.message });
      return;
    }

    setAmountNaira("");
    setReference("");
    setSeenInBank(false);
    setFeedback({
      type: "ok",
      text: `Payment confirmed. Receipt ${data?.receipt_number ?? ""} updated.`,
    });
    await loadJob();
  };

  const handleRequestReversal = async (paymentId: string) => {
    if (revReason.trim().length < 3) {
      setFeedback({ type: "err", text: "Enter a reversal reason (min 3 characters)." });
      return;
    }
    const { error: rpcErr } = await supabase.rpc("request_payment_reversal", {
      p_payment_id: paymentId,
      p_reason: revReason.trim(),
    });
    if (rpcErr) {
      setFeedback({ type: "err", text: rpcErr.message });
      return;
    }
    setRevPaymentId(null);
    setRevReason("");
    setFeedback({ type: "ok", text: "Reversal requested for Manager approval." });
    await loadJob();
  };

  const handleReviewReversal = async (reversalId: string, approve: boolean) => {
    const { error: rpcErr } = await supabase.rpc("review_payment_reversal", {
      p_reversal_id: reversalId,
      p_approve: approve,
    });
    if (rpcErr) {
      setFeedback({ type: "err", text: rpcErr.message });
      return;
    }
    setFeedback({
      type: "ok",
      text: approve ? "Payment reversed." : "Reversal rejected.",
    });
    await loadJob();
  };

  const handleSaveOffcuts = async () => {
    if (!job) return;
    const minOffcut = settings?.min_offcut_mm ?? 200;
    const usable = job.boards.flatMap((b) =>
      b.leftovers
        .filter((l) => Math.min(l.w, l.h) >= minOffcut)
        .map((l) => ({
          length_mm: Math.round(Math.max(l.w, l.h)),
          width_mm: Math.round(Math.min(l.w, l.h)),
        }))
    );
    if (usable.length === 0) {
      setFeedback({ type: "err", text: `No usable offcuts (>= ${minOffcut} mm) left on this job.` });
      return;
    }
    setOffcutBusy(true);
    setFeedback(null);
    const { error: ocErr } = await supabase.rpc("save_job_offcuts", {
      p_job_id: job.id,
      p_offcuts: usable,
    });
    setOffcutBusy(false);
    if (ocErr) {
      setFeedback({ type: "err", text: ocErr.message });
    } else {
      setFeedback({ type: "ok", text: `Saved ${usable.length} reusable offcut(s) for future ${job.board_name} (${job.board_colour}) jobs.` });
      await loadJob();
    }
  };

  const handleDeleteOffcut = async (offcutId: string) => {
    setOffcutBusy(true);
    const { error: delErr } = await supabase.rpc("delete_saved_offcut", {
      p_offcut_id: offcutId,
    });
    setOffcutBusy(false);
    if (delErr) {
      setFeedback({ type: "err", text: delErr.message });
    } else {
      setFeedback({ type: "ok", text: "Saved offcut deleted (logged in audit log)." });
      await loadJob();
    }
  };

  const handleShare = async () => {
    if (!job) return;
    const elId =
      docView === "sheet"
        ? "kunamcrol-cutting-sheet-doc"
        : docView === "labels"
          ? "kunamcrol-part-labels-doc"
          : "kunamcrol-receipt-doc";
    const docNum = job.receipt_number ?? job.quote_number;
    const mode = await shareOrDownloadElementPdf(elId, `${docNum}.pdf`, `KUNAMCROL ${docNum}`);
    setShareMsg(mode === "shared" ? "PDF shared." : `Downloaded ${docNum}.pdf`);
  };

  if (loading) return <LoadingState message="Opening job..." />;
  if (error || !job) return <ErrorState message={error ?? "Not found"} onRetry={() => void loadJob()} />;

  const badge = jobStatusBadge(job.status);

  return (
    <div className="space-y-5">
      <div className="no-print flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Link to="/jobs">
            <Button variant="outline" size="sm">
              <ArrowLeft className="h-4 w-4" />
              Back
            </Button>
          </Link>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="font-mono-tabular text-lg font-bold text-[#151922]">
                {job.receipt_number ?? job.quote_number}
              </h1>
              <StatusBadge label={badge.label} tone={badge.tone} />
            </div>
            <div className="text-xs text-[#5A6475]">
              {job.customer_name} • {job.customer_phone}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {(job.status === "quote" || staff?.role === "manager") &&
          job.status !== "collected" &&
          job.status !== "cancelled" ? (
            <Link to={`/jobs/new?edit=${job.id}`}>
              <Button size="sm" variant="outline">
                <Edit3 className="h-4 w-4" />
                Edit Cut Plan
              </Button>
            </Link>
          ) : null}

          <div className="flex rounded-lg border border-[#DFE3EA] bg-white p-1">
            {(["receipt", "sheet", "labels", "all"] as const).map((v) => (
              <button
                key={v}
                type="button"
                onClick={() => setDocView(v)}
                className={`min-h-9 rounded-md px-3 text-xs font-semibold cursor-pointer ${
                  docView === v ? "bg-[#0F62FE] text-white" : "text-[#5A6475]"
                }`}
              >
                {v === "receipt"
                  ? "Cutting Receipt"
                  : v === "sheet"
                    ? "Cutting Sheet"
                    : v === "labels"
                      ? "Part Labels"
                      : "Print All"}
              </button>
            ))}
          </div>

          <div className="flex rounded-lg border border-[#DFE3EA] bg-white p-1">
            {(["a4", "80mm", "58mm"] as PrintPaperSize[]).map((sz) => (
              <button
                key={sz}
                type="button"
                onClick={() => setPaperSize(sz)}
                className={`min-h-9 rounded-md px-2.5 text-xs font-semibold uppercase cursor-pointer ${
                  paperSize === sz ? "bg-[#0F62FE] text-white" : "text-[#5A6475]"
                }`}
              >
                {sz}
              </button>
            ))}
          </div>

          <Button size="sm" onClick={() => window.print()}>
            <Printer className="h-4 w-4" />
            Print
          </Button>
          <Button size="sm" variant="outline" onClick={() => void handleShare()}>
            <Share2 className="h-4 w-4" />
            Download PDF
          </Button>
          <Button
            size="sm"
            variant="outline"
            disabled={offcutBusy}
            onClick={() => void handleSaveOffcuts()}
          >
            <Recycle className="h-4 w-4" />
            Save Offcuts
          </Button>
        </div>
      </div>

      {savedOffcuts.length > 0 ? (
        <div className="no-print flex flex-wrap items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-900">
          <span className="font-semibold">Saved offcuts from this job:</span>
          {savedOffcuts.map((oc) => (
            <span
              key={oc.id}
              className="inline-flex items-center gap-1.5 rounded-full border border-emerald-300 bg-white px-2.5 py-0.5 font-mono-tabular font-semibold"
            >
              {oc.length_mm} × {oc.width_mm} mm
              {staff?.role === "manager" ? (
                <button
                  type="button"
                  onClick={() => void handleDeleteOffcut(oc.id)}
                  title="Delete saved offcut (Manager only)"
                  className="text-red-600 hover:text-red-800 cursor-pointer"
                >
                  <Trash2 className="h-3 w-3" />
                </button>
              ) : null}
            </span>
          ))}
        </div>
      ) : null}

      {shareMsg ? (
        <p className="no-print text-center text-xs font-medium text-[#166534]">{shareMsg}</p>
      ) : null}

      {/* Payment Recording & Reversals */}
      <Card className="no-print space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-bold text-[#151922]">Payments</h2>
            <p className="text-xs text-[#5A6475]">
              Confirmed in one step. Recorded payments cannot be edited or deleted.
            </p>
          </div>
          <div className="font-mono-tabular text-right text-sm">
            <div>Total: <strong>{formatNairaFromKobo(job.total_kobo)}</strong></div>
            <div className="text-[#991B1B]">Balance: <strong>{formatNairaFromKobo(job.balance_kobo)}</strong></div>
          </div>
        </div>

        {feedback ? (
          <div className={`rounded-lg p-3 text-sm font-medium ${feedback.type === "ok" ? "bg-[#DCFCE7] text-[#166534]" : "bg-[#FEE2E2] text-[#991B1B]"}`}>
            {feedback.text}
          </div>
        ) : null}

        {job.balance_kobo > 0 && job.status !== "cancelled" ? (
          <form onSubmit={(e) => void handleRecordPayment(e)} className="space-y-3 rounded-lg bg-[#FAFBFD] p-3">
            <div className="grid gap-3 sm:grid-cols-3 sm:items-end">
              <Input
                label="Amount Paid (₦)"
                type="number"
                min="1"
                value={amountNaira}
                onChange={(e) => setAmountNaira(e.target.value)}
              />
              <div className="flex flex-col gap-1.5">
                <label className="text-xs font-medium text-[#5A6475]">Method</label>
                <select
                  value={method}
                  onChange={(e) => setMethod(e.target.value as PaymentMethod)}
                  className="min-h-12 rounded-lg border border-[#DFE3EA] bg-white px-3 text-sm"
                >
                  <option value="cash">Cash</option>
                  <option value="transfer">Bank Transfer</option>
                  <option value="pos">POS</option>
                </select>
              </div>
              <Input
                label="Reference (Optional)"
                value={reference}
                onChange={(e) => setReference(e.target.value)}
              />
            </div>

            {method === "transfer" ? (
              <label className="flex items-center gap-2 rounded-lg border border-[#FDE68A] bg-[#FFFBEB] p-3 text-xs font-semibold text-[#92400E] cursor-pointer">
                <input
                  type="checkbox"
                  checked={seenInBank}
                  onChange={(e) => setSeenInBank(e.target.checked)}
                />
                <span>Seen in the bank account</span>
              </label>
            ) : null}

            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                variant="secondary"
                onClick={() => setAmountNaira(String(Math.round(job.balance_kobo / 100)))}
              >
                Pay Full Balance ({formatNairaFromKobo(job.balance_kobo)})
              </Button>
              <Button type="submit" disabled={payBusy}>
                <CheckCircle2 className="h-4 w-4" />
                {payBusy ? "Saving..." : "Record & Confirm Payment"}
              </Button>
            </div>
          </form>
        ) : null}

        {job.payments.length > 0 ? (
          <div className="space-y-2">
            {job.payments.map((py) => (
              <div key={py.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#DFE3EA] p-2.5 text-xs">
                <div>
                  <strong className="font-mono-tabular">{formatNairaFromKobo(py.amount_kobo)}</strong>{" "}
                  • {py.method.toUpperCase()} {py.status === "reversed" ? "(REVERSED)" : ""}
                  <div className="text-[#5A6475]">{formatLagosDateTime(py.created_at)} • {py.recorded_by_name}</div>
                </div>
                {py.status === "confirmed" ? (
                  revPaymentId === py.id ? (
                    <div className="flex items-center gap-2">
                      <Input placeholder="Reversal reason" value={revReason} onChange={(e) => setRevReason(e.target.value)} className="min-h-9 text-xs" />
                      <Button size="sm" variant="destructive" onClick={() => void handleRequestReversal(py.id)}>Submit</Button>
                    </div>
                  ) : (
                    <Button size="sm" variant="outline" onClick={() => setRevPaymentId(py.id)}>Request Reversal</Button>
                  )
                ) : null}
              </div>
            ))}
          </div>
        ) : null}

        {job.reversals.filter((r) => r.status === "pending").length > 0 && staff?.role === "manager" ? (
          <div className="space-y-2 border-t border-[#DFE3EA] pt-3">
            <div className="text-xs font-bold uppercase text-[#92400E]">Pending Reversal Requests</div>
            {job.reversals
              .filter((r) => r.status === "pending")
              .map((r) => (
                <div key={r.id} className="flex items-center justify-between rounded-lg bg-[#FFFBEB] p-2.5 text-xs">
                  <span>Reason: {r.reason}</span>
                  {r.requested_by !== staff.id ? (
                    <div className="flex gap-2">
                      <Button size="sm" onClick={() => void handleReviewReversal(r.id, true)}>Approve</Button>
                      <Button size="sm" variant="outline" onClick={() => void handleReviewReversal(r.id, false)}>Reject</Button>
                    </div>
                  ) : (
                    <span className="text-[#991B1B]">Self-approval blocked</span>
                  )}
                </div>
              ))}
          </div>
        ) : null}
      </Card>

      {/* Printable Documents */}
      {(docView === "receipt" || docView === "all") ? (
        <div className="space-y-4">
          <ReceiptDocument job={job} settings={settings} paperSize={paperSize} copyLabel="CUSTOMER COPY" />
          {settings.print_office_copy ? (
            <ReceiptDocument job={job} settings={settings} paperSize={paperSize} copyLabel="OFFICE COPY" />
          ) : null}
        </div>
      ) : null}

      {(docView === "sheet" || docView === "all") ? (
        <CuttingSheetDocument job={job} paperSize={paperSize} />
      ) : null}

      {(docView === "labels" || docView === "all") ? (
        <PartLabelsDocument job={job} paperSize={paperSize} />
      ) : null}
    </div>
  );
}
