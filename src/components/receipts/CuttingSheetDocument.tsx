import { useMemo, useState } from "react";
import { calculateEdgeBandingMeters, formatFromMm, pieceIndexToLetter } from "@/lib/format";
import { groupBoardsByLayout, groupIdenticalCuts, plan } from "@/lib/planner";
import type { JobDetail } from "@/types/database";
import { BoardDiagramSvg } from "@/components/cutting/BoardDiagramSvg";
import type { PrintPaperSize } from "./ReceiptDocument";

const PAPER_CLASSES: Record<PrintPaperSize, string> = {
  a4: "max-w-[1060px] p-6 print-paper-a4",
  "80mm": "max-w-[320px] p-3 text-xs print-paper-80mm",
  "58mm": "max-w-[240px] p-2.5 text-[11px] print-paper-58mm",
};

/**
 * Operator Cutting Sheet — deliberately shows NO prices or money amounts.
 */
function formatTapeSides(p: {
  tape_top?: boolean;
  tape_bottom?: boolean;
  tape_left?: boolean;
  tape_right?: boolean;
}): string {
  const sides: string[] = [];
  if (p.tape_top) sides.push("Top");
  if (p.tape_bottom) sides.push("Bottom");
  if (p.tape_left) sides.push("Left");
  if (p.tape_right) sides.push("Right");
  return sides.length > 0 ? sides.join(", ") : "None";
}

export function CuttingSheetDocument({
  job,
  paperSize,
}: {
  job: JobDetail;
  paperSize: PrintPaperSize;
}) {
  const [groupIdentical, setGroupIdentical] = useState(true);
  const resolvedBoards = useMemo(() => {
    const hasEmptyPlacements = job.boards.some((b) => !b.placements || b.placements.length === 0);
    if (!hasEmptyPlacements || job.pieces.length === 0) return job.boards;
    const tapeDeductMm = Math.max(0, job.edge_tape_mm ?? 0);
    const recomputed = plan({
      boardL: job.board_length_mm,
      boardW: job.board_width_mm,
      kerf: job.kerf_mm,
      trim: job.trim_mm,
      minOffcutMm: job.min_offcut_mm ?? 100,
      pieces: job.pieces.map((p) => {
        const deductL = (p.tape_left ? tapeDeductMm : 0) + (p.tape_right ? tapeDeductMm : 0);
        const deductW = (p.tape_top ? tapeDeductMm : 0) + (p.tape_bottom ? tapeDeductMm : 0);
        return {
          l: Math.max(1, p.length_mm - deductL),
          w: Math.max(1, p.width_mm - deductW),
          qty: p.quantity,
          grain: p.grain_direction ?? job.grain_direction ?? "none",
          label: p.label || undefined,
        };
      }),
    });
    if (!recomputed.ok) return job.boards;
    return recomputed.boards.map((rb, idx) => ({
      board_index: idx + 1,
      boardL: rb.boardL,
      boardW: rb.boardW,
      placements: rb.pieces,
      cuts: rb.cuts,
      leftovers: rb.leftovers,
      offcuts: rb.offcuts,
    }));
  }, [job]);

  const layoutGroups = groupBoardsByLayout(resolvedBoards);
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
      id="kunamcrol-cutting-sheet-doc"
      className={`print-only-area mx-auto w-full space-y-4 rounded-xl border border-[#DFE3EA] bg-white text-[#151922] ${PAPER_CLASSES[paperSize]}`}
    >
      <div className="border-b border-dashed border-[#CBD5E1] pb-2">
        <div className="text-xs font-bold uppercase tracking-wider text-[#0F62FE]">
          KUNAMCROL MULTIBIZ ENTERPRISES — CUTTING SHEET (OPERATOR COPY)
        </div>
        <div className="mt-1 font-mono-tabular text-xs">
          <div>
            Job: <strong>{job.receipt_number ?? job.quote_number}</strong> • Boards:{" "}
            {job.boards_needed} ({formatFromMm(job.board_length_mm, job.unit)} ×{" "}
            {formatFromMm(job.board_width_mm, job.unit)} {job.unit})
          </div>
          <div className="mt-1 rounded-md border border-[#CBD5E1] bg-[#F8FAFC] px-2.5 py-1.5 font-sans text-xs">
            <span className="font-bold">Customer:</span> {job.customer_name}
            {job.customer_phone ? (
              <>
                {" "}&nbsp;•&nbsp; <span className="font-bold">Phone:</span>{" "}
                <span className="font-mono-tabular font-semibold">{job.customer_phone}</span>
              </>
            ) : null}
          </div>
          <div>
            Board: {job.board_name} — {job.board_colour}
            {job.thickness ? ` (${job.thickness})` : ""}
          </div>
          <div>
            Saw cut: {formatFromMm(job.kerf_mm, job.unit)} {job.unit}
            {(job.edge_tape_mm ?? 0) > 0
              ? ` • Tape deduct: ${formatFromMm(job.edge_tape_mm ?? 0, job.unit)} ${job.unit}`
              : ""}
            {bandingMeters > 0 ? ` • Total edge banding: ${bandingMeters} m` : ""}
            {job.edge_banding_note ? ` (${job.edge_banding_note})` : ""}
          </div>
          <div>
            Grain direction:{" "}
            {job.grain_direction === "along_length"
              ? "Along Length (Locked)"
              : job.grain_direction === "along_width"
                ? "Along Width (Locked)"
                : "No grain (Pieces may rotate 90°)"}
          </div>
        </div>
      </div>

      <div>
        <div className="mb-1 text-xs font-bold uppercase text-[#5A6475]">
          All Dimensions Being Cut ({job.total_pieces} piece{job.total_pieces === 1 ? "" : "s"})
        </div>
        <table className="w-full border-collapse text-xs">
          <thead>
            <tr className="border-b border-[#DFE3EA] text-left text-[#5A6475]">
              <th className="py-1 pr-2">Code</th>
              <th className="py-1 pr-2">Name</th>
              <th className="py-1 pr-2">Size ({job.unit})</th>
              <th className="py-1 pr-2">Qty</th>
              <th className="py-1">Edge Tape</th>
            </tr>
          </thead>
          <tbody>
            {job.pieces.map((p) => (
              <tr key={p.id} className="border-b border-[#F1F5F9]">
                <td className="py-1 pr-2 font-bold">{p.piece_letter}</td>
                <td className="py-1 pr-2">{p.label || "—"}</td>
                <td className="py-1 pr-2 font-mono-tabular font-semibold">
                  {formatFromMm(p.length_mm, job.unit)} ×{" "}
                  {formatFromMm(p.width_mm, job.unit)} {job.unit}
                </td>
                <td className="py-1 pr-2 font-mono-tabular font-semibold">{p.quantity}</td>
                <td className="py-1 text-[#5A6475]">{formatTapeSides(p)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="no-print flex items-center justify-between gap-2">
        <span className="text-xs text-[#5A6475]">
          {layoutGroups.length < resolvedBoards.length
            ? `${resolvedBoards.length} boards grouped into ${layoutGroups.length} unique cut layout(s).`
            : `${resolvedBoards.length} unique board layout(s).`}
        </span>
        {layoutGroups.length < resolvedBoards.length ? (
          <button
            type="button"
            onClick={() => setGroupIdentical((v) => !v)}
            className="rounded-lg border border-[#DFE3EA] bg-[#FAFBFD] px-2.5 py-1 text-xs font-semibold text-[#0F62FE] cursor-pointer"
          >
            {groupIdentical ? "Expand All Boards" : "Group Identical Layouts"}
          </button>
        ) : null}
      </div>

      {(groupIdentical
        ? layoutGroups.map((g) => ({
            board: g.representative,
            title:
              g.count > 1
                ? `Boards ${g.boardNumbers.join(", ")} (×${g.count} identical layouts)`
                : `Board ${g.boardNumbers[0]} of ${job.boards_needed}`,
          }))
        : resolvedBoards.map((b) => ({
            board: b,
            title: `Board ${b.board_index} of ${job.boards_needed}`,
          }))
      ).map(({ board: b, title }) => {
        const counts: Record<number, number> = {};
        b.placements.forEach((p) => {
          counts[p.row] = (counts[p.row] ?? 0) + 1;
        });
        const bL = (b as { boardL?: number }).boardL ?? job.board_length_mm;
        const bW = (b as { boardW?: number }).boardW ?? job.board_width_mm;
        const bUL = Math.max(bL - 2 * job.trim_mm, 1);
        const bUW = Math.max(bW - 2 * job.trim_mm, 1);
        const groupedCuts = groupIdenticalCuts(b.cuts);

        return (
          <div
            key={b.board_index}
            className="page-break-after space-y-2 border-t border-[#DFE3EA] pt-3"
          >
            <div className="text-sm font-bold">
              {title} — {formatFromMm(bL, job.unit)} × {formatFromMm(bW, job.unit)} {job.unit}
            </div>
            <div className="text-xs text-[#5A6475]">
              On this board:{" "}
              {Object.keys(counts)
                .map((r) => `${counts[Number(r)]} × ${pieceIndexToLetter(Number(r))}`)
                .join(", ")}
            </div>

            <BoardDiagramSvg
              boardIndex={b.board_index}
              boardL={bL}
              boardW={bW}
              trim={job.trim_mm}
              kerf={job.kerf_mm}
              unit={job.unit}
              pieces={b.placements}
              cuts={b.cuts}
              leftovers={b.leftovers}
              pieceSpecs={job.pieces}
              pieceLabels={job.pieces.map((p) => p.label ?? undefined)}
              grainDirection={job.grain_direction ?? "none"}
            />

            {groupedCuts.length > 0 ? (
              <div className="text-xs text-[#5A6475]">
                <strong>Cutting Order:</strong>{" "}
                {groupedCuts
                  .map((g) => {
                    const pos = formatFromMm(job.trim_mm + g.pos, job.unit);
                    const label = `${g.dir === "V" ? "V" : "H"} @ ${pos}${job.unit}`;
                    return g.count > 1 ? `${label} (Repeat ×${g.count})` : label;
                  })
                  .join(" → ")}
              </div>
            ) : null}

            <div className="hidden print:block">
              <div className="text-xs font-bold uppercase text-[#5A6475]">
                Cutting Order
              </div>
              <ol className="mt-1 list-decimal space-y-0.5 pl-5 text-xs">
                {groupedCuts.map((g, gi) => {
                  const whole =
                    g.sampleRegion.x === 0 &&
                    g.sampleRegion.y === 0 &&
                    g.sampleRegion.w === bUL &&
                    g.sampleRegion.h === bUW;
                  const area = whole
                    ? "whole board"
                    : `area left ${formatFromMm(job.trim_mm + g.sampleRegion.x, job.unit)}–${formatFromMm(job.trim_mm + g.sampleRegion.x + g.sampleRegion.w, job.unit)}, top ${formatFromMm(job.trim_mm + g.sampleRegion.y, job.unit)}–${formatFromMm(job.trim_mm + g.sampleRegion.y + g.sampleRegion.h, job.unit)}`;
                  const firstCut = g.cutNumbers[0] ?? gi + 1;
                  const lastCut = g.cutNumbers[g.cutNumbers.length - 1] ?? firstCut;
                  return (
                    <li key={gi}>
                      <strong>
                        Cut {g.cutNumbers.length > 1 ? `${firstCut}–${lastCut}` : firstCut}:
                      </strong>{" "}
                      {g.dir === "V"
                        ? `vertical line ${formatFromMm(job.trim_mm + g.pos, job.unit)} ${job.unit} from left edge, across ${area}.`
                        : `horizontal line ${formatFromMm(job.trim_mm + g.pos, job.unit)} ${job.unit} from top edge, across ${area}.`}
                      {g.count > 1 ? (
                        <span className="ml-1.5 inline-block rounded bg-[#EDF4FF] px-1.5 py-0.5 font-mono-tabular text-[10px] font-bold text-[#0F62FE]">
                          Repeat ×{g.count}
                        </span>
                      ) : null}
                    </li>
                  );
                })}
              </ol>
            </div>
          </div>
        );
      })}
    </div>
  );
}
