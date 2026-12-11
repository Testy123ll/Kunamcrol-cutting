import { useState } from "react";
import { formatFromMm } from "@/lib/format";
import type { JobDetail } from "@/types/database";
import type { PrintPaperSize } from "./ReceiptDocument";

const PAPER_CLASSES: Record<PrintPaperSize, string> = {
  a4: "max-w-[780px] p-6 print-paper-a4",
  "80mm": "max-w-[320px] p-3 text-xs print-paper-80mm",
  "58mm": "max-w-[240px] p-2.5 text-[11px] print-paper-58mm",
};

export function PartLabelsDocument({
  job,
  paperSize,
}: {
  job: JobDetail;
  paperSize: PrintPaperSize;
}) {
  const [perPiece, setPerPiece] = useState(true);
  const docRef = job.receipt_number ?? job.quote_number;
  const isThermal = paperSize !== "a4";

  const labels = perPiece
    ? job.pieces.flatMap((p) =>
        Array.from({ length: p.quantity }, (_, idx) => ({
          key: `${p.id}-${idx}`,
          piece: p,
          pieceCode: `${p.piece_letter}${idx + 1}`,
          indexText: `${idx + 1} / ${p.quantity}`,
        }))
      )
    : job.pieces.map((p) => ({
        key: p.id,
        piece: p,
        pieceCode: p.piece_letter,
        indexText: `Qty ${p.quantity}`,
      }));

  return (
    <div
      id="kunamcrol-part-labels-doc"
      className={`print-only-area mx-auto w-full space-y-4 rounded-xl border border-[#DFE3EA] bg-white text-[#151922] ${PAPER_CLASSES[paperSize]}`}
    >
      <div className="no-print flex flex-wrap items-center justify-between gap-2 border-b border-[#DFE3EA] pb-3">
        <div>
          <div className="text-sm font-bold text-[#151922]">
            Printable Part Labels ({labels.length} sticker{labels.length === 1 ? "" : "s"})
          </div>
          <div className="text-xs text-[#5A6475]">
            Stick onto cut pieces for edge banding and assembly.
          </div>
        </div>
        <button
          type="button"
          onClick={() => setPerPiece((v) => !v)}
          className="rounded-lg border border-[#DFE3EA] bg-[#FAFBFD] px-3 py-1.5 text-xs font-semibold text-[#0F62FE] cursor-pointer"
        >
          {perPiece ? "Switch to 1 Label per Size Row" : "Switch to 1 Label per Piece"}
        </button>
      </div>

      <div
        className={
          isThermal
            ? "space-y-2.5"
            : "grid grid-cols-2 gap-3 sm:grid-cols-3"
        }
      >
        {labels.map(({ key, piece: p, pieceCode, indexText }) => {
          const tapeSides = [
            p.tape_top && "Top",
            p.tape_bottom && "Bottom",
            p.tape_left && "Left",
            p.tape_right && "Right",
          ]
            .filter(Boolean)
            .join(", ");

          return (
            <div
              key={key}
              className="break-inside-avoid rounded-lg border border-dashed border-[#94A3B8] p-2.5 text-xs"
            >
              <div className="flex items-center justify-between gap-1 border-b border-[#E2E8F0] pb-1">
                <span className="font-mono-tabular font-bold text-[#0F62FE]">{docRef}</span>
                <span className="font-mono-tabular text-[11px] font-semibold text-[#5A6475]">
                  {indexText}
                </span>
              </div>
              <div className="mt-1.5 flex items-baseline justify-between gap-1">
                <span className="text-sm font-bold text-[#151922]">
                  {pieceCode}
                  {p.label ? ` • ${p.label}` : ""}
                </span>
              </div>
              <div className="font-mono-tabular text-sm font-bold text-[#151922]">
                {formatFromMm(p.length_mm, job.unit)} × {formatFromMm(p.width_mm, job.unit)} {job.unit}
              </div>
              <div className="mt-1 text-[11px] text-[#5A6475]">
                {job.customer_name}
              </div>
              <div className="text-[11px] text-[#5A6475]">
                {job.board_name} ({job.board_colour})
              </div>
              {tapeSides ? (
                <div className="mt-1 rounded bg-[#EDF4FF] px-1.5 py-0.5 text-[10px] font-semibold text-[#0F62FE]">
                  Tape: {tapeSides}
                </div>
              ) : null}
              {p.grain_direction && p.grain_direction !== "none" ? (
                <div className="mt-0.5 text-[10px] font-semibold text-[#92400E]">
                  Grain: {p.grain_direction === "along_length" ? "→ Length" : "↓ Width"}
                </div>
              ) : null}
            </div>
          );
        })}
      </div>
    </div>
  );
}
