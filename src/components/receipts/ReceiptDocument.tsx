import { calculateEdgeBandingMeters, formatFromMm, formatLagosDateTime, formatNairaFromKobo } from "@/lib/format";
import type { AppSettings, JobDetail } from "@/types/database";

export type PrintPaperSize = "a4" | "80mm" | "58mm";

const PAPER_CLASSES: Record<PrintPaperSize, string> = {
  a4: "max-w-[680px] p-6 print-paper-a4",
  "80mm": "max-w-[320px] p-3 text-xs print-paper-80mm",
  "58mm": "max-w-[240px] p-2.5 text-[11px] print-paper-58mm",
};

export function ReceiptDocument({
  job,
  settings,
  paperSize,
  copyLabel = "CUSTOMER COPY",
}: {
  job: JobDetail;
  settings: AppSettings;
  paperSize: PrintPaperSize;
  copyLabel?: string;
}) {
  const isQuote = !job.receipt_number;
  const confirmedPayments = job.payments.filter((p) => p.status === "confirmed");
  const bandingMeters = calculateEdgeBandingMeters(
    job.pieces.map((p) => ({
      lengthMm: p.length_mm,
      widthMm: p.width_mm,
      quantity: p.quantity,
      tapeTop: p.tape_top,
      tapeBottom: p.tape_bottom,
      tapeLeft: p.tape_left,
      tapeRight: p.tape_right,
    }))
  );

  return (
    <div
      id="kunamcrol-receipt-doc"
      className={`print-only-area mx-auto w-full rounded-xl border border-[#DFE3EA] bg-white text-[#151922] ${PAPER_CLASSES[paperSize]}`}
    >
      <div className="border-b border-dashed border-[#CBD5E1] pb-3 text-center">
        <div className="text-[10px] font-bold uppercase tracking-wider text-[#0F62FE]">
          {copyLabel}
        </div>
        <div className="mt-1 text-base font-bold">{settings.company_name}</div>
        {settings.company_address ? (
          <div className="text-[11px] text-[#5A6475]">{settings.company_address}</div>
        ) : null}
        {settings.company_phone ? (
          <div className="text-[11px] text-[#5A6475]">{settings.company_phone}</div>
        ) : null}
      </div>

      <div className="mt-3 space-y-1 border-b border-dashed border-[#CBD5E1] pb-3 font-mono-tabular text-xs">
        <div className="font-bold">
          {isQuote
            ? `QUOTE: ${job.quote_number}`
            : `CUTTING RECEIPT: ${job.receipt_number}`}
        </div>
        <div>Date: {formatLagosDateTime(job.created_at)}</div>
        <div>
          Customer: {job.customer_name}
          {job.customer_phone ? ` (${job.customer_phone})` : ""}
        </div>
        <div>
          Board: {job.board_name} — {job.board_colour}
          {job.thickness ? ` (${job.thickness})` : ""}
        </div>
        {job.edge_banding_note || bandingMeters > 0 ? (
          <div>
            Edge Banding: {bandingMeters > 0 ? `${bandingMeters} m` : ""}
            {job.edge_banding_note ? ` (${job.edge_banding_note})` : ""}
          </div>
        ) : null}
        {job.grain_direction && job.grain_direction !== "none" ? (
          <div>
            Grain:{" "}
            {job.grain_direction === "along_length" ? "Along Length" : "Along Width"}
          </div>
        ) : null}
        <div>Staff: {job.created_by_name}</div>
      </div>

      <div className="mt-3 space-y-2 border-b border-dashed border-[#CBD5E1] pb-3 font-mono-tabular text-xs">
        {job.price_per_board_kobo != null ? (
          <div className="flex items-start justify-between gap-2 border-b border-[#E2E8F0] pb-2">
            <div>
              <div className="font-semibold">
                Boards: {job.boards_needed} × {formatNairaFromKobo(job.price_per_board_kobo)}
              </div>
              <div className="text-[11px] text-[#5A6475]">
                {job.board_name} — {job.board_colour} ({job.total_pieces} pcs)
              </div>
            </div>
            <div className="font-semibold">
              {formatNairaFromKobo(job.boards_needed * job.price_per_board_kobo)}
            </div>
          </div>
        ) : null}
        {job.pieces.map((p) => (
          <div key={p.id} className="flex items-start justify-between gap-2">
            <div>
              <div className="font-semibold">
                {p.piece_letter}
                {p.label ? ` (${p.label})` : ""}:{" "}
                {formatFromMm(p.length_mm, job.unit)} ×{" "}
                {formatFromMm(p.width_mm, job.unit)} {job.unit}
              </div>
              <div className="text-[11px] text-[#5A6475]">
                {job.price_per_board_kobo != null
                  ? `Qty: ${p.quantity}`
                  : `${p.quantity} × ${formatNairaFromKobo(p.unit_price_kobo)}`}
                {p.tape_top || p.tape_bottom || p.tape_left || p.tape_right
                  ? ` • Tape: ${[
                      p.tape_top && "Top",
                      p.tape_bottom && "Bottom",
                      p.tape_left && "Left",
                      p.tape_right && "Right",
                    ]
                      .filter(Boolean)
                      .join(", ")}`
                  : ""}
              </div>
            </div>
            {job.price_per_board_kobo == null ? (
              <div className="font-semibold">{formatNairaFromKobo(p.line_total_kobo)}</div>
            ) : null}
          </div>
        ))}
        {job.cutting_charge_kobo > 0 ? (
          <div className="flex justify-between">
            <span>Cutting Charge</span>
            <span className="font-semibold">
              {formatNairaFromKobo(job.cutting_charge_kobo)}
            </span>
          </div>
        ) : null}
        {(job.extra_charge_kobo ?? 0) > 0 ? (
          <div className="flex justify-between gap-2">
            <span>
              Extra Charge
              {job.extra_charge_note ? ` (${job.extra_charge_note})` : ""}
            </span>
            <span className="font-semibold">
              {formatNairaFromKobo(job.extra_charge_kobo ?? 0)}
            </span>
          </div>
        ) : null}
      </div>

      <div className="mt-3 space-y-1 font-mono-tabular text-xs">
        <div className="flex justify-between text-sm font-bold">
          <span>TOTAL</span>
          <span>{formatNairaFromKobo(job.total_kobo)}</span>
        </div>
        <div className="flex justify-between text-[#166534]">
          <span>AMOUNT PAID</span>
          <span>{formatNairaFromKobo(job.confirmed_paid_kobo)}</span>
        </div>
        <div className="flex justify-between border-t border-[#DFE3EA] pt-1 font-bold text-[#991B1B]">
          <span>BALANCE</span>
          <span>{formatNairaFromKobo(job.balance_kobo)}</span>
        </div>
      </div>

      {confirmedPayments.length > 0 ? (
        <div className="mt-2.5 border-t border-dashed border-[#CBD5E1] pt-2 font-mono-tabular text-[11px] text-[#5A6475]">
          {confirmedPayments.map((py) => (
            <div key={py.id} className="flex justify-between">
              <span>
                {py.method.toUpperCase()}
                {py.reference ? ` (${py.reference})` : ""}
              </span>
              <span>{formatNairaFromKobo(py.amount_kobo)}</span>
            </div>
          ))}
        </div>
      ) : null}

      <div className="mt-3 border-t border-[#DFE3EA] pt-2 text-center text-[10px] text-[#5A6475]">
        {settings.receipt_footer}
      </div>
    </div>
  );
}
