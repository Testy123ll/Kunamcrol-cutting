import { useEffect, useMemo, useRef, useState } from "react";
import { ZoomIn, ZoomOut } from "lucide-react";
import { formatFromMm, pieceIndexToLetter } from "@/lib/format";
import type { CutLine, PlacedPiece, Rect } from "@/lib/planner";
import type { UnitType } from "@/types/database";
import {
  classifyPieceLabels,
  computeDiagramBounds,
  computeSmallPiecesBounds,
  findCutsForPiece,
  layoutCutBadges,
} from "./diagramLayout";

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
  minOffcutMm?: number;
  unit: UnitType;
  pieces: PlacedPiece[];
  cuts: CutLine[];
  leftovers: Rect[];
  pieceSpecs?: PieceTapeSpec[];
  pieceLabels?: (string | undefined)[];
  highlightedRow?: number | null;
  onSelectPiece?: (rowIndex: number, pieceCode?: string) => void;
  grainDirection?: "none" | "along_length" | "along_width";
}

export function pieceHue(i: number): string {
  const palette = [
    "#E9D5FF", // soft lavender
    "#FBCFE8", // soft rose
    "#BFDBFE", // soft sky
    "#FDE68A", // soft amber
    "#C7D2FE", // soft indigo
    "#FED7AA", // soft peach
  ];
  return palette[i % palette.length];
}

export function BoardDiagramSvg({
  boardIndex,
  boardL,
  boardW,
  trim,
  kerf,
  minOffcutMm = 100,
  unit,
  pieces,
  cuts,
  leftovers,
  pieceSpecs,
  pieceLabels,
  highlightedRow = null,
  onSelectPiece,
}: BoardDiagramSvgProps) {
  const [zoomPct, setZoomPct] = useState<number>(100);
  const [viewMode, setViewMode] = useState<"fit_pieces" | "whole_board" | "magnify_small">("fit_pieces");
  const [showCutNumbers, setShowCutNumbers] = useState<boolean>(false);
  const [selectedIdx, setSelectedIdx] = useState<number | null>(null);
  const [selectedCutNum, setSelectedCutNum] = useState<number | null>(null);
  const [containerWidth, setContainerWidth] = useState<number>(720);

  const scrollRef = useRef<HTMLDivElement | null>(null);
  const pinchRef = useRef<{ dist: number; startZoom: number } | null>(null);
  const dragRef = useRef<{
    active: boolean;
    startX: number;
    startY: number;
    scrollLeft: number;
    scrollTop: number;
  } | null>(null);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver((entries) => {
      const w = entries[0]?.contentRect.width;
      if (w && w > 100) setContainerWidth(Math.round(w));
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const UL = Math.max(boardL - 2 * trim, 1);
  const UW = Math.max(boardW - 2 * trim, 1);
  const patId = `hatch-${boardIndex}`;

  const bounds = useMemo(() => {
    if (viewMode === "magnify_small") {
      return computeSmallPiecesBounds(pieces, boardL, boardW, trim);
    }
    return computeDiagramBounds(pieces, boardL, boardW, trim, viewMode === "whole_board");
  }, [pieces, boardL, boardW, trim, viewMode]);

  const baseRenderW = Math.max(containerWidth, 320);
  const renderedWidthPx = Math.round(baseRenderW * (zoomPct / 100));

  const badges = useMemo(
    () => (showCutNumbers ? layoutCutBadges(cuts, trim, bounds.w, renderedWidthPx, 28) : []),
    [showCutNumbers, cuts, trim, bounds.w, renderedWidthPx]
  );

  const mmPerPx = bounds.w / Math.max(renderedWidthPx, 1);
  const badgeR = 9 * mmPerPx;
  const topMargin = showCutNumbers ? 28 * mmPerPx : 8 * mmPerPx;
  const leftMargin = showCutNumbers ? 32 * mmPerPx : 8 * mmPerPx;
  const rightMargin = 8 * mmPerPx;
  const bottomMargin = 8 * mmPerPx;

  const pieceCodes = useMemo(
    () => pieces.map((p) => p.pieceCode || pieceIndexToLetter(p.row)),
    [pieces]
  );
  const pieceDimLabels = useMemo(
    () => pieces.map((p) => `${formatFromMm(p.w, unit)}×${formatFromMm(p.h, unit)}`),
    [pieces, unit]
  );

  const { items: pieceRenderInfo, smallPieceIndices } = useMemo(
    () => classifyPieceLabels(pieces, pieceCodes, pieceDimLabels, bounds.w, renderedWidthPx),
    [pieces, pieceCodes, pieceDimLabels, bounds.w, renderedWidthPx]
  );

  const vbX = bounds.x - leftMargin;
  const vbY = bounds.y - topMargin;
  const vbW = bounds.w + leftMargin + rightMargin;
  const vbH = bounds.h + topMargin + bottomMargin;

  const selectedPiece = selectedIdx !== null ? pieces[selectedIdx] : null;
  const selectedSpec = selectedPiece ? pieceSpecs?.[selectedPiece.row] : undefined;
  const selectedPieceCuts = useMemo(
    () => (selectedPiece ? findCutsForPiece(selectedPiece, cuts, kerf) : []),
    [selectedPiece, cuts, kerf]
  );

  const zoomIn = () => setZoomPct((z) => Math.min(800, z * 2));
  const zoomOut = () => setZoomPct((z) => Math.max(100, Math.round(z / 2)));

  const handleTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    if (e.touches.length === 2) {
      const dx = e.touches[0].clientX - e.touches[1].clientX;
      const dy = e.touches[0].clientY - e.touches[1].clientY;
      pinchRef.current = { dist: Math.hypot(dx, dy), startZoom: zoomPct };
    }
  };

  const handleTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    if (e.touches.length === 2 && pinchRef.current && pinchRef.current.dist > 0) {
      const dx = e.touches[0].clientX - e.touches[1].clientX;
      const dy = e.touches[0].clientY - e.touches[1].clientY;
      const ratio = Math.hypot(dx, dy) / pinchRef.current.dist;
      const next = Math.round(Math.min(800, Math.max(100, pinchRef.current.startZoom * ratio)));
      setZoomPct(next);
    }
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === "touch") return;
    const el = scrollRef.current;
    if (!el) return;
    dragRef.current = {
      active: true,
      startX: e.clientX,
      startY: e.clientY,
      scrollLeft: el.scrollLeft,
      scrollTop: el.scrollTop,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragRef.current?.active || !scrollRef.current) return;
    scrollRef.current.scrollLeft = dragRef.current.scrollLeft - (e.clientX - dragRef.current.startX);
    scrollRef.current.scrollTop = dragRef.current.scrollTop - (e.clientY - dragRef.current.startY);
  };

  const handlePointerUp = () => {
    if (dragRef.current) dragRef.current.active = false;
  };

  const showTrueKerf = zoomPct >= 200;
  const thinCutStroke = Math.max(1 * mmPerPx, bounds.w / 900);

  // Small pieces table rows grouped by piece row + size
  const smallPiecesSummary = useMemo(() => {
    const map = new Map<
      string,
      { codes: string[]; name: string; sizeText: string; count: number; row: number }
    >();
    smallPieceIndices.forEach((idx) => {
      const p = pieces[idx];
      const code = pieceCodes[idx];
      const key = `${p.row}:${p.w}x${p.h}`;
      const existing = map.get(key);
      if (existing) {
        existing.codes.push(code);
        existing.count += 1;
      } else {
        map.set(key, {
          codes: [code],
          name: pieceLabels?.[p.row]?.trim() || `Piece ${pieceIndexToLetter(p.row)}`,
          sizeText: `${formatFromMm(p.w, unit)} × ${formatFromMm(p.h, unit)} ${unit}`,
          count: 1,
          row: p.row,
        });
      }
    });
    return Array.from(map.values());
  }, [smallPieceIndices, pieces, pieceCodes, pieceLabels, unit]);

  return (
    <div className="w-full space-y-2.5">
      {/* Toolbar matching reference layout */}
      <div className="no-print space-y-1.5">
        <div className="flex flex-wrap items-center gap-1.5 text-xs">
          <button
            type="button"
            onClick={zoomOut}
            aria-label="Zoom out"
            className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-[#DFE3EA] bg-white font-semibold text-[#151922] hover:bg-[#EDF4FF] cursor-pointer"
          >
            <ZoomOut className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={zoomIn}
            aria-label="Zoom in"
            className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-[#DFE3EA] bg-white font-semibold text-[#151922] hover:bg-[#EDF4FF] cursor-pointer"
          >
            <ZoomIn className="h-3.5 w-3.5" />
          </button>
          {[100, 200, 400, 800].map((pct) => (
            <button
              key={pct}
              type="button"
              onClick={() => setZoomPct(pct)}
              className={`h-8 rounded-md border px-2.5 font-mono-tabular font-semibold cursor-pointer ${
                zoomPct === pct
                  ? "border-[#0F62FE] bg-[#EDF4FF] text-[#0F62FE]"
                  : "border-[#DFE3EA] bg-white text-[#151922] hover:bg-[#F8FAFC]"
              }`}
            >
              {pct}%
            </button>
          ))}
          <button
            type="button"
            onClick={() => {
              setViewMode("magnify_small");
              setZoomPct(100);
            }}
            className={`h-8 rounded-md border px-2.5 font-semibold cursor-pointer ${
              viewMode === "magnify_small"
                ? "border-[#0F62FE] bg-[#EDF4FF] text-[#0F62FE]"
                : "border-[#DFE3EA] bg-white text-[#151922] hover:bg-[#F8FAFC]"
            }`}
          >
            Magnify small pieces
          </button>
          <button
            type="button"
            onClick={() => {
              setViewMode("fit_pieces");
              setZoomPct(100);
            }}
            className={`h-8 rounded-md border px-2.5 font-semibold cursor-pointer ${
              viewMode === "fit_pieces"
                ? "border-[#0F62FE] bg-[#EDF4FF] text-[#0F62FE]"
                : "border-[#DFE3EA] bg-white text-[#151922] hover:bg-[#F8FAFC]"
            }`}
          >
            Fit to pieces
          </button>
          <button
            type="button"
            onClick={() => {
              setViewMode("whole_board");
              setZoomPct(100);
            }}
            className={`h-8 rounded-md border px-2.5 font-semibold cursor-pointer ${
              viewMode === "whole_board"
                ? "border-[#0F62FE] bg-[#EDF4FF] text-[#0F62FE]"
                : "border-[#DFE3EA] bg-white text-[#151922] hover:bg-[#F8FAFC]"
            }`}
          >
            Show whole board
          </button>
        </div>

        <div>
          <button
            type="button"
            onClick={() => setShowCutNumbers((v) => !v)}
            className={`h-8 rounded-md border px-3 text-xs font-semibold cursor-pointer ${
              showCutNumbers
                ? "border-[#0F62FE] bg-[#EDF4FF] text-[#0F62FE]"
                : "border-[#DFE3EA] bg-white text-[#151922] hover:bg-[#F8FAFC]"
            }`}
          >
            Show cut numbers
          </button>
        </div>
      </div>

      {/* Main Diagram + Cutting Order side by side */}
      <div className="grid gap-3 lg:grid-cols-12">
        <div className="lg:col-span-8 space-y-2">
          <div
            ref={scrollRef}
            className="print-svg-container max-h-[75vh] w-full overflow-auto rounded-lg border border-[#DFE3EA] bg-[#FAFAFA] touch-pan-x touch-pan-y cursor-grab active:cursor-grabbing"
            onTouchStart={handleTouchStart}
            onTouchMove={handleTouchMove}
            onTouchEnd={() => {
              pinchRef.current = null;
            }}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerLeave={handlePointerUp}
          >
            <svg
              viewBox={`${vbX} ${vbY} ${vbW} ${vbH}`}
              style={
                zoomPct === 100
                  ? { width: "100%", height: "auto" }
                  : { width: `${renderedWidthPx}px`, minWidth: `${renderedWidthPx}px`, height: "auto" }
              }
              className="print-svg-element block select-none"
              role="img"
              aria-label={`Cutting diagram for board ${boardIndex}`}
              fontFamily="Inter, system-ui, sans-serif"
            >
              <defs>
                <pattern
                  id={patId}
                  width={Math.max(bounds.w / 60, 8)}
                  height={Math.max(bounds.w / 60, 8)}
                  patternUnits="userSpaceOnUse"
                  patternTransform="rotate(45)"
                >
                  <rect
                    width={Math.max(bounds.w / 60, 8)}
                    height={Math.max(bounds.w / 60, 8)}
                    fill="#e2e8f0"
                  />
                  <line
                    x1="0"
                    y1="0"
                    x2="0"
                    y2={Math.max(bounds.w / 60, 8)}
                    stroke="#cbd5e1"
                    strokeWidth={Math.max(bounds.w / 500, 1)}
                  />
                </pattern>
              </defs>

              {/* Full Board Outline & Waste Hatch Base */}
              <rect
                x="0"
                y="0"
                width={boardL}
                height={boardW}
                fill={`url(#${patId})`}
                stroke="#334155"
                strokeWidth={Math.max(1.2 * mmPerPx, 1.2)}
              />
              <rect x={trim} y={trim} width={UL} height={UW} fill={`url(#${patId})`} />

              {/* Leftovers: Reusable Offcuts (green) vs Waste (hatched) */}
              {leftovers.map((r, li) => {
                const isReusable = Math.min(r.w, r.h) >= minOffcutMm;
                if (!isReusable) return null;
                const offLbl = `Offcut ${formatFromMm(r.w, unit)}×${formatFromMm(r.h, unit)}`;
                const fs = Math.min((r.w * 0.85) / (offLbl.length * 0.56), r.h * 0.35, 12 * mmPerPx);
                const fits = fs >= 6.5 * mmPerPx && r.w >= offLbl.length * 5.2 * mmPerPx && r.h >= 16 * mmPerPx;
                return (
                  <g key={`oc-${li}`}>
                    <rect
                      x={trim + r.x}
                      y={trim + r.y}
                      width={r.w}
                      height={r.h}
                      fill="#BBF7D0"
                      stroke="#334155"
                      strokeWidth={thinCutStroke}
                    />
                    {fits ? (
                      <text
                        x={trim + r.x + r.w / 2}
                        y={trim + r.y + r.h / 2 + fs * 0.35}
                        fontSize={fs}
                        fontWeight="600"
                        textAnchor="middle"
                        fill="#14532D"
                      >
                        {offLbl}
                      </text>
                    ) : null}
                  </g>
                );
              })}

              {/* Placed Pieces — single-line "E1 · 2400×500" inside rectangle */}
              {pieces.map((p, idx) => {
                const x = trim + p.x;
                const y = trim + p.y;
                const info = pieceRenderInfo[idx];
                const code = info?.code ?? pieceCodes[idx];
                const dimLbl = pieceDimLabels[idx];
                const rowLabel = pieceLabels?.[p.row]?.trim();
                const spec = pieceSpecs?.[p.row];
                const bandW = Math.max(2.2 * mmPerPx, 2);
                const isSelected = selectedIdx === idx;
                const isRowHighlighted = highlightedRow !== null && highlightedRow === p.row;
                const active = isSelected || isRowHighlighted;

                const boxW = info?.rotated ? p.h : p.w;
                const boxH = info?.rotated ? p.w : p.h;
                const cx = x + p.w / 2;
                const cy = y + p.h / 2;

                const fullTxt = rowLabel ? `${code} · ${rowLabel} · ${dimLbl}` : `${code} · ${dimLbl}`;
                const displayTxt = info?.mode === "full" ? fullTxt : info?.mode === "code_only" ? code : "";
                const fs = displayTxt
                  ? Math.min(11.5 * mmPerPx, boxH * 0.55, (boxW * 0.88) / (displayTxt.length * 0.56))
                  : 0;

                return (
                  <g
                    key={`p-${idx}`}
                    onClick={() => {
                      const next = isSelected ? null : idx;
                      setSelectedIdx(next);
                      onSelectPiece?.(p.row, code);
                    }}
                    className="cursor-pointer"
                  >
                    <title>{`${code}${rowLabel ? ` (${rowLabel})` : ""}: ${dimLbl} ${unit}`}</title>
                    <rect
                      x={x}
                      y={y}
                      width={p.w}
                      height={p.h}
                      fill={active ? "#DBEAFE" : pieceHue(p.row)}
                      stroke={active ? "#0F62FE" : "#334155"}
                      strokeWidth={active ? Math.max(2.2 * mmPerPx, 2.2) : Math.max(0.9 * mmPerPx, 0.9)}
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

                    {displayTxt ? (
                      <text
                        x={cx}
                        y={cy + fs * 0.35}
                        transform={info?.rotated ? `rotate(-90 ${cx} ${cy})` : undefined}
                        fontSize={fs}
                        fontWeight="600"
                        textAnchor="middle"
                        fill="#1e293b"
                      >
                        {displayTxt}
                      </text>
                    ) : null}
                  </g>
                );
              })}

              {/* Cut Lines: only drawn when Show cut numbers is ON, or for the single selected cut */}
              {cuts.map((c, ci) => {
                const cutNum = ci + 1;
                const isCutActive = selectedCutNum === cutNum;
                if (!showCutNumbers && !isCutActive) return null;
                const strokeW = showTrueKerf ? Math.max(kerf, thinCutStroke) : thinCutStroke;
                const color = isCutActive ? "#0F62FE" : "#dc2626";
                return c.dir === "V" ? (
                  <line
                    key={`cut-${ci}`}
                    x1={trim + c.pos + (showTrueKerf ? kerf / 2 : 0)}
                    y1={trim + c.region.y}
                    x2={trim + c.pos + (showTrueKerf ? kerf / 2 : 0)}
                    y2={trim + c.region.y + c.region.h}
                    stroke={color}
                    strokeWidth={isCutActive ? strokeW * 2.5 : strokeW}
                    opacity={isCutActive ? 1 : 0.75}
                    className="cursor-pointer"
                    onClick={() => setSelectedCutNum(isCutActive ? null : cutNum)}
                  />
                ) : (
                  <line
                    key={`cut-${ci}`}
                    x1={trim + c.region.x}
                    y1={trim + c.pos + (showTrueKerf ? kerf / 2 : 0)}
                    x2={trim + c.region.x + c.region.w}
                    y2={trim + c.pos + (showTrueKerf ? kerf / 2 : 0)}
                    stroke={color}
                    strokeWidth={isCutActive ? strokeW * 2.5 : strokeW}
                    opacity={isCutActive ? 1 : 0.75}
                    className="cursor-pointer"
                    onClick={() => setSelectedCutNum(isCutActive ? null : cutNum)}
                  />
                );
              })}

              {/* External Cut Number Badges (only when Show cut numbers is ON) */}
              {showCutNumbers
                ? badges.map((b) => {
                    const isBadgeActive =
                      selectedCutNum !== null && b.cutNumbers.includes(selectedCutNum);
                    const badgeFill = isBadgeActive ? "#0F62FE" : "#dc2626";
                    const fs = Math.max(8 * mmPerPx, 5.5);
                    const pillW = Math.max(badgeR * 2, (b.label.length * 6.2 + 7) * mmPerPx);
                    const pillH = badgeR * 1.8;

                    if (b.dir === "V") {
                      const cx = trim + b.pos;
                      const cy = bounds.y - 14 * mmPerPx;
                      return (
                        <g
                          key={b.id}
                          className="cursor-pointer"
                          onClick={() =>
                            setSelectedCutNum(isBadgeActive ? null : b.cutNumbers[0])
                          }
                        >
                          <line
                            x1={cx}
                            y1={cy + pillH / 2}
                            x2={cx}
                            y2={bounds.y}
                            stroke={badgeFill}
                            strokeWidth={0.8 * mmPerPx}
                          />
                          <rect
                            x={cx - pillW / 2}
                            y={cy - pillH / 2}
                            width={pillW}
                            height={pillH}
                            rx={pillH / 2}
                            fill={badgeFill}
                          />
                          <text
                            x={cx}
                            y={cy + fs * 0.35}
                            fontSize={fs}
                            fontWeight="700"
                            textAnchor="middle"
                            fill="#ffffff"
                          >
                            {b.label}
                          </text>
                        </g>
                      );
                    }

                    const cy = trim + b.pos;
                    const cx = bounds.x - 16 * mmPerPx;
                    return (
                      <g
                        key={b.id}
                        className="cursor-pointer"
                        onClick={() =>
                          setSelectedCutNum(isBadgeActive ? null : b.cutNumbers[0])
                        }
                      >
                        <line
                          x1={cx + pillW / 2}
                          y1={cy}
                          x2={bounds.x}
                          y2={cy}
                          stroke={badgeFill}
                          strokeWidth={0.8 * mmPerPx}
                        />
                        <rect
                          x={cx - pillW / 2}
                          y={cy - pillH / 2}
                          width={pillW}
                          height={pillH}
                          rx={pillH / 2}
                          fill={badgeFill}
                        />
                        <text
                          x={cx}
                          y={cy + fs * 0.35}
                          fontSize={fs}
                          fontWeight="700"
                          textAnchor="middle"
                          fill="#ffffff"
                        >
                          {b.label}
                        </text>
                      </g>
                    );
                  })
                : null}
            </svg>
          </div>

          {/* Prompt & Legend matching reference */}
          <div className="space-y-1.5 text-xs text-[#5A6475]">
            <div className="rounded-lg border border-[#DFE3EA] bg-[#FAFBFD] px-3 py-2">
              Tap a piece to see its details. Tap a cut in the list to see it on the board.
            </div>
            <div className="flex flex-wrap items-center gap-4 px-1">
              <span className="inline-flex items-center gap-1.5">
                <span className="inline-block h-3 w-3 rounded-xs border border-[#334155] bg-[#E9D5FF]" />
                Piece
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="inline-block h-3 w-3 rounded-xs border border-[#334155] bg-[#BBF7D0]" />
                Reusable offcut ({minOffcutMm} {unit === "mm" ? "mm" : unit} or more each way)
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="inline-block h-3 w-3 rounded-xs border border-[#334155] bg-[#e2e8f0]" />
                Waste
              </span>
            </div>
          </div>
        </div>

        {/* Cutting Order List Beside the Diagram */}
        <div className="lg:col-span-4">
          <div className="max-h-[75vh] overflow-y-auto rounded-lg border border-[#DFE3EA] bg-white p-3">
            <div className="mb-2 flex items-center justify-between border-b border-[#F1F5F9] pb-1.5">
              <span className="text-xs font-bold text-[#151922]">Cutting order</span>
              {selectedCutNum !== null ? (
                <button
                  type="button"
                  onClick={() => setSelectedCutNum(null)}
                  className="text-[11px] font-semibold text-[#0F62FE] hover:underline cursor-pointer"
                >
                  Clear
                </button>
              ) : null}
            </div>
            <ol className="space-y-1.5 text-xs">
              {cuts.map((c, ci) => {
                const cutNum = ci + 1;
                const active = selectedCutNum === cutNum;
                const posStr = formatFromMm(trim + c.pos, unit);
                const spanMm = c.dir === "V" ? c.region.h : c.region.w;
                const fullSpan = c.dir === "V" ? UW : UL;
                const spanDesc =
                  Math.abs(spanMm - fullSpan) <= 2
                    ? "across the whole board"
                    : `across ${formatFromMm(spanMm, unit)} ${unit} of the board`;
                return (
                  <li key={cutNum}>
                    <button
                      type="button"
                      onClick={() => setSelectedCutNum(active ? null : cutNum)}
                      className={`w-full rounded-md border px-2.5 py-2 text-left transition-colors cursor-pointer ${
                        active
                          ? "border-[#0F62FE] bg-[#EDF4FF]"
                          : "border-[#F1F5F9] bg-[#FAFBFD] hover:bg-[#F1F5F9]"
                      }`}
                    >
                      <div className="text-[#151922]">
                        <strong className={active ? "text-[#0F62FE]" : ""}>
                          Cut {cutNum}
                        </strong>{" "}
                        · {c.dir === "V" ? "vertical" : "horizontal"}, {posStr} {unit}{" "}
                        {c.dir === "V" ? "from the left" : "from the top"}
                      </div>
                      <div className="text-[11px] text-[#5A6475]">{spanDesc}</div>
                    </button>
                  </li>
                );
              })}
            </ol>
          </div>
        </div>
      </div>

      {/* Selected Piece Inspector */}
      {selectedPiece ? (
        <div className="no-print flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#0F62FE]/30 bg-[#EDF4FF] px-3 py-2 text-xs text-[#151922]">
          <div className="space-y-0.5">
            <div>
              <strong>
                Piece {selectedPiece.pieceCode || pieceIndexToLetter(selectedPiece.row)}
                {pieceLabels?.[selectedPiece.row]?.trim()
                  ? ` (${pieceLabels[selectedPiece.row]?.trim()})`
                  : ""}
              </strong>
              :{" "}
              <span className="font-mono-tabular font-bold">
                {formatFromMm(selectedPiece.w, unit)} × {formatFromMm(selectedPiece.h, unit)} {unit}
              </span>
              {selectedPieceCuts.length > 0 ? (
                <span className="ml-2 text-[#5A6475]">
                  • Cuts: #{selectedPieceCuts.join(", #")}
                </span>
              ) : null}
            </div>
            {selectedSpec ? (
              <div className="text-[#0F62FE]">
                Tape:{" "}
                {[
                  selectedSpec.tape_top && "Top",
                  selectedSpec.tape_bottom && "Bottom",
                  selectedSpec.tape_left && "Left",
                  selectedSpec.tape_right && "Right",
                ]
                  .filter(Boolean)
                  .join(", ") || "None"}
              </div>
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

      {/* Small Pieces Table (when any pieces cannot fit full dimensions at current zoom) */}
      {smallPiecesSummary.length > 0 ? (
        <div className="rounded-lg border border-[#DFE3EA] bg-white p-3">
          <div className="mb-1.5 text-xs font-bold uppercase tracking-wide text-[#5A6475]">
            Small pieces ({smallPieceIndices.length} piece{smallPieceIndices.length === 1 ? "" : "s"} — tap &ldquo;Magnify small pieces&rdquo; or check sizes below)
          </div>
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-xs">
              <thead>
                <tr className="border-b border-[#DFE3EA] text-left text-[#5A6475]">
                  <th className="py-1 pr-2">Codes</th>
                  <th className="py-1 pr-2">Name</th>
                  <th className="py-1 pr-2">Size</th>
                  <th className="py-1">Qty</th>
                </tr>
              </thead>
              <tbody>
                {smallPiecesSummary.map((row, idx) => (
                  <tr key={idx} className="border-b border-[#F1F5F9]">
                    <td className="py-1 pr-2 font-mono-tabular font-bold text-[#0F62FE]">
                      {row.codes.join(", ")}
                    </td>
                    <td className="py-1 pr-2">{row.name}</td>
                    <td className="py-1 pr-2 font-mono-tabular">{row.sizeText}</td>
                    <td className="py-1 font-mono-tabular font-semibold">{row.count}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : null}
    </div>
  );
}
