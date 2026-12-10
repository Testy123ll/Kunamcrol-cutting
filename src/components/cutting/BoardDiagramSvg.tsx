import { useState } from "react";
import { Maximize2, ZoomIn, ZoomOut } from "lucide-react";
import { formatFromMm, pieceIndexToLetter } from "@/lib/format";
import type { CutLine, PlacedPiece, Rect } from "@/lib/planner";
import type { UnitType } from "@/types/database";

interface PieceTapeSpec {
  tape_top?: boolean;
  tape_bottom?: boolean;
  tape_left?: boolean;
  tape_right?: boolean;
}

interface BoardDiagramSvgProps {
  boardIndex: number;
  boardL: number;
  boardW: number;
  trim: number;
  kerf: number;
  unit: UnitType;
  pieces: PlacedPiece[];
  cuts: CutLine[];
  leftovers: Rect[];
  pieceSpecs?: PieceTapeSpec[];
  grainDirection?: "none" | "along_length" | "along_width";
}

export function pieceHue(i: number): string {
  return `hsl(${(i * 67 + 20) % 360} 70% 86%)`;
}

export function BoardDiagramSvg({
  boardIndex,
  boardL,
  boardW,
  trim,
  kerf,
  unit,
  pieces,
  cuts,
  leftovers,
  pieceSpecs,
  grainDirection = "none",
}: BoardDiagramSvgProps) {
  const [zoomPct, setZoomPct] = useState<number>(100);
  const [fitMode, setFitMode] = useState<boolean>(false);
  const [selectedIdx, setSelectedIdx] = useState<number | null>(null);

  const UL = Math.max(boardL - 2 * trim, 1);
  const UW = Math.max(boardW - 2 * trim, 1);
  const m = Math.round(boardL / 18);
  const rr = Math.round(boardL / 90);
  const fs0 = boardL / 38;
  const kw = Math.max(kerf, boardL / 600);
  const patId = `hatch-${boardIndex}`;

  const selectedPiece = selectedIdx !== null ? pieces[selectedIdx] : null;
  const selectedSpec = selectedPiece ? pieceSpecs?.[selectedPiece.row] : undefined;

  const zoomIn = () => {
    setFitMode(false);
    setZoomPct((z) => Math.min(400, z + 50));
  };
  const zoomOut = () => {
    setFitMode(false);
    setZoomPct((z) => Math.max(75, z - 25));
  };

  const svgWidthPx = Math.round(760 * (zoomPct / 100));

  return (
    <div className="space-y-2">
      {/* Zoom Toolbar (hidden when printing) */}
      <div className="no-print flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#DFE3EA] bg-[#FAFBFD] px-2.5 py-1.5 text-xs">
        <span className="font-medium text-[#5A6475]">
          Tap any piece to inspect • Drag/scroll to pan
        </span>
        <div className="flex flex-wrap items-center gap-1">
          <button
            type="button"
            onClick={zoomOut}
            aria-label="Zoom out"
            className="inline-flex h-8 items-center gap-1 rounded border border-[#DFE3EA] bg-white px-2 font-semibold text-[#151922] hover:bg-[#EDF4FF] cursor-pointer"
          >
            <ZoomOut className="h-3.5 w-3.5" />
          </button>
          {[100, 150, 200, 300].map((pct) => (
            <button
              key={pct}
              type="button"
              onClick={() => {
                setFitMode(false);
                setZoomPct(pct);
              }}
              className={`h-8 rounded border px-2 font-mono-tabular font-semibold cursor-pointer ${
                !fitMode && zoomPct === pct
                  ? "border-[#0F62FE] bg-[#0F62FE] text-white"
                  : "border-[#DFE3EA] bg-white text-[#5A6475] hover:bg-[#EDF4FF]"
              }`}
            >
              {pct}%
            </button>
          ))}
          <button
            type="button"
            onClick={zoomIn}
            aria-label="Zoom in"
            className="inline-flex h-8 items-center gap-1 rounded border border-[#DFE3EA] bg-white px-2 font-semibold text-[#151922] hover:bg-[#EDF4FF] cursor-pointer"
          >
            <ZoomIn className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setFitMode((f) => !f)}
            className={`inline-flex h-8 items-center gap-1 rounded border px-2 font-semibold cursor-pointer ${
              fitMode
                ? "border-[#0F62FE] bg-[#EDF4FF] text-[#0F62FE]"
                : "border-[#DFE3EA] bg-white text-[#5A6475]"
            }`}
          >
            <Maximize2 className="h-3 w-3" />
            Fit
          </button>
        </div>
      </div>

      {/* Scrollable & Zoomable Diagram Canvas */}
      <div className="print-svg-container max-h-[70vh] overflow-auto rounded-lg border border-[#DFE3EA] bg-[#FAFAFA]">
        <svg
          viewBox={`${-m} ${-m} ${boardL + 2 * m} ${boardW + 2 * m}`}
          style={
            fitMode
              ? { width: "100%", height: "auto" }
              : { width: `${svgWidthPx}px`, minWidth: `${svgWidthPx}px`, height: "auto" }
          }
          className="print-svg-element block"
          role="img"
          aria-label={`Cutting diagram for board ${boardIndex}`}
          fontFamily="Inter, system-ui, sans-serif"
        >
          <defs>
            <pattern
              id={patId}
              width={boardL / 60}
              height={boardL / 60}
              patternUnits="userSpaceOnUse"
              patternTransform="rotate(45)"
            >
              <rect width={boardL / 60} height={boardL / 60} fill="#f1f3f6" />
              <line
                x1="0"
                y1="0"
                x2="0"
                y2={boardL / 60}
                stroke="#c9ced8"
                strokeWidth={boardL / 700}
              />
            </pattern>
          </defs>

          <rect
            x="0"
            y="0"
            width={boardL}
            height={boardW}
            fill="#e8dcc8"
            stroke="#1f2430"
            strokeWidth={boardL / 500}
          />
          <rect x={trim} y={trim} width={UL} height={UW} fill="#ffffff" />

          {leftovers.map((r, idx) => {
            const lbl = `${formatFromMm(r.w, unit)}×${formatFromMm(r.h, unit)}`;
            const fs = Math.min((r.w * 0.9) / (lbl.length * 0.58), r.h * 0.42, fs0 * 0.85);
            return (
              <g key={`l-${idx}`}>
                <rect
                  x={trim + r.x}
                  y={trim + r.y}
                  width={r.w}
                  height={r.h}
                  fill={`url(#${patId})`}
                  stroke="#9aa1b0"
                  strokeWidth={boardL / 900}
                  strokeDasharray={`${boardL / 150} ${boardL / 200}`}
                />
                {fs >= boardL / 140 && Math.min(r.w, r.h) >= 80 ? (
                  <text
                    x={trim + r.x + r.w / 2}
                    y={trim + r.y + r.h / 2 + fs * 0.35}
                    fontSize={fs}
                    textAnchor="middle"
                    fill="#6b7280"
                  >
                    {lbl}
                  </text>
                ) : null}
              </g>
            );
          })}

          {pieces.map((p, idx) => {
            const x = trim + p.x;
            const y = trim + p.y;
            const lbl = `${formatFromMm(p.w, unit)}×${formatFromMm(p.h, unit)}`;
            const fs = Math.min((p.w * 0.92) / (lbl.length * 0.56), p.h * 0.44, fs0);
            const letter = pieceIndexToLetter(p.row);
            const spec = pieceSpecs?.[p.row];
            const bandW = Math.max(boardL / 280, 4);
            const isSelected = selectedIdx === idx;
            return (
              <g
                key={`p-${idx}`}
                onClick={() => setSelectedIdx(isSelected ? null : idx)}
                className="cursor-pointer"
              >
                <title>{`${letter}: ${lbl} ${unit}`}</title>
                <rect
                  x={x}
                  y={y}
                  width={p.w}
                  height={p.h}
                  fill={pieceHue(p.row)}
                  stroke={isSelected ? "#0F62FE" : "#1f2430"}
                  strokeWidth={isSelected ? boardL / 280 : boardL / 700}
                />
                {spec?.tape_top ? (
                  <line x1={x} y1={y + bandW / 2} x2={x + p.w} y2={y + bandW / 2} stroke="#0F62FE" strokeWidth={bandW} />
                ) : null}
                {spec?.tape_bottom ? (
                  <line x1={x} y1={y + p.h - bandW / 2} x2={x + p.w} y2={y + p.h - bandW / 2} stroke="#0F62FE" strokeWidth={bandW} />
                ) : null}
                {spec?.tape_left ? (
                  <line x1={x + bandW / 2} y1={y} x2={x + bandW / 2} y2={y + p.h} stroke="#0F62FE" strokeWidth={bandW} />
                ) : null}
                {spec?.tape_right ? (
                  <line x1={x + p.w - bandW / 2} y1={y} x2={x + p.w - bandW / 2} y2={y + p.h} stroke="#0F62FE" strokeWidth={bandW} />
                ) : null}
                {fs >= boardL / 180 ? (
                  <>
                    <text
                      x={x + p.w / 2}
                      y={y + p.h / 2 + fs * 0.35}
                      fontSize={fs}
                      textAnchor="middle"
                      fill="#1f2430"
                    >
                      {lbl}
                    </text>
                    {p.h > fs * 2.4 ? (
                      <text
                        x={x + fs * 0.35}
                        y={y + fs * 0.95}
                        fontSize={fs * 0.85}
                        fontWeight="700"
                        fill="#1f2430"
                      >
                        {letter}
                      </text>
                    ) : null}
                  </>
                ) : (
                  <text
                    x={x + p.w / 2}
                    y={y + p.h / 2 + Math.min(p.w, p.h) * 0.2}
                    fontSize={Math.max(Math.min(p.w, p.h) * 0.55, boardL / 140)}
                    fontWeight="700"
                    textAnchor="middle"
                    fill="#1f2430"
                  >
                    {letter}
                  </text>
                )}
              </g>
            );
          })}

          {cuts.map((c, ci) =>
            c.dir === "V" ? (
              <g key={`c-${ci}`}>
                <rect
                  x={trim + c.pos}
                  y={trim + c.region.y}
                  width={kw}
                  height={c.region.h}
                  fill="#dc2626"
                  opacity="0.85"
                />
                <circle
                  cx={trim + c.pos + kw / 2}
                  cy={trim + c.region.y + rr * 1.1}
                  r={rr}
                  fill="#dc2626"
                />
                <text
                  x={trim + c.pos + kw / 2}
                  y={trim + c.region.y + rr * 1.1 + rr * 0.38}
                  fontSize={rr * 1.05}
                  textAnchor="middle"
                  fill="#ffffff"
                  fontWeight="700"
                >
                  {ci + 1}
                </text>
              </g>
            ) : (
              <g key={`c-${ci}`}>
                <rect
                  x={trim + c.region.x}
                  y={trim + c.pos}
                  width={c.region.w}
                  height={kw}
                  fill="#dc2626"
                  opacity="0.85"
                />
                <circle
                  cx={trim + c.region.x + rr * 1.1}
                  cy={trim + c.pos + kw / 2}
                  r={rr}
                  fill="#dc2626"
                />
                <text
                  x={trim + c.region.x + rr * 1.1}
                  y={trim + c.pos + kw / 2 + rr * 0.38}
                  fontSize={rr * 1.05}
                  textAnchor="middle"
                  fill="#ffffff"
                  fontWeight="700"
                >
                  {ci + 1}
                </text>
              </g>
            )
          )}

          <text x={boardL / 2} y={-m * 0.3} fontSize={m * 0.55} textAnchor="middle" fill="#1f2430">
            {formatFromMm(boardL, unit)} {unit}
            {grainDirection === "along_length" ? " → Grain" : ""}
          </text>
          <text
            transform={`translate(${-m * 0.3},${boardW / 2}) rotate(-90)`}
            fontSize={m * 0.55}
            textAnchor="middle"
            fill="#1f2430"
          >
            {formatFromMm(boardW, unit)} {unit}
            {grainDirection === "along_width" ? " → Grain" : ""}
          </text>
        </svg>
      </div>

      {selectedPiece ? (
        <div className="no-print flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#0F62FE]/30 bg-[#EDF4FF] px-3 py-2 text-xs text-[#151922]">
          <div>
            <strong>Piece {pieceIndexToLetter(selectedPiece.row)}</strong>:{" "}
            <span className="font-mono-tabular font-bold">
              {formatFromMm(selectedPiece.w, unit)} × {formatFromMm(selectedPiece.h, unit)} {unit}
            </span>
            {selectedSpec ? (
              <span className="ml-2 text-[#0F62FE]">
                • Tape:{" "}
                {[
                  selectedSpec.tape_top && "Top",
                  selectedSpec.tape_bottom && "Bottom",
                  selectedSpec.tape_left && "Left",
                  selectedSpec.tape_right && "Right",
                ]
                  .filter(Boolean)
                  .join(", ") || "None"}
              </span>
            ) : null}
          </div>
          <button
            type="button"
            onClick={() => setSelectedIdx(null)}
            className="font-semibold text-[#0F62FE] hover:underline cursor-pointer"
          >
            Close
          </button>
        </div>
      ) : null}
    </div>
  );
}
