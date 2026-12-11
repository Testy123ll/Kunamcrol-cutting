import { useEffect, useMemo, useRef, useState } from "react";
import { Eye, Maximize2, Move, ZoomIn, ZoomOut } from "lucide-react";
import { formatFromMm, pieceIndexToLetter } from "@/lib/format";
import type { CutLine, PlacedPiece, Rect } from "@/lib/planner";
import type { UnitType } from "@/types/database";
import {
  classifyPieceLabels,
  computeDiagramBounds,
  findCutsForPiece,
  findLargestOffcut,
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
  pieceLabels,
  highlightedRow = null,
  onSelectPiece,
}: BoardDiagramSvgProps) {
  const [zoomPct, setZoomPct] = useState<number>(100);
  const [fitMode, setFitMode] = useState<boolean>(true);
  const [showWholeBoard, setShowWholeBoard] = useState<boolean>(false);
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

  const bounds = useMemo(
    () => computeDiagramBounds(pieces, boardL, boardW, trim, showWholeBoard),
    [pieces, boardL, boardW, trim, showWholeBoard]
  );

  const baseRenderW = Math.max(containerWidth, 320);
  const renderedWidthPx = fitMode ? baseRenderW : Math.round(baseRenderW * (zoomPct / 100));

  const badges = useMemo(
    () => layoutCutBadges(cuts, trim, bounds.w, renderedWidthPx, 28),
    [cuts, trim, bounds.w, renderedWidthPx]
  );

  const maxVLane = badges.reduce((m, b) => (b.dir === "V" ? Math.max(m, b.lane) : m), 0);
  const maxHLane = badges.reduce((m, b) => (b.dir === "H" ? Math.max(m, b.lane) : m), 0);

  // Convert pixel margin sizes into SVG coordinate units so badges stay crisp & readable
  const mmPerPx = bounds.w / Math.max(renderedWidthPx, 1);
  const laneStepMm = 26 * mmPerPx;
  const badgeR = 10 * mmPerPx;
  const topMargin = (34 * mmPerPx) + maxVLane * laneStepMm;
  const leftMargin = (38 * mmPerPx) + maxHLane * laneStepMm;
  const rightMargin = 18 * mmPerPx;

  const pieceCodes = useMemo(
    () => pieces.map((p) => p.pieceCode || pieceIndexToLetter(p.row)),
    [pieces]
  );
  const pieceDimLabels = useMemo(
    () => pieces.map((p) => `${formatFromMm(p.w, unit)}×${formatFromMm(p.h, unit)}`),
    [pieces, unit]
  );

  const { items: pieceRenderInfo, smallPins } = useMemo(
    () =>
      classifyPieceLabels(
        pieces,
        pieceCodes,
        pieceDimLabels,
        bounds.w,
        bounds.h,
        bounds,
        trim,
        renderedWidthPx
      ),
    [pieces, pieceCodes, pieceDimLabels, bounds, trim, renderedWidthPx]
  );

  const maxPinY = smallPins.reduce((m, p) => Math.max(m, p.pinY), bounds.y + bounds.h);
  const bottomMargin =
    smallPins.length > 0
      ? Math.max(24 * mmPerPx, maxPinY - (bounds.y + bounds.h) + 18 * mmPerPx)
      : 20 * mmPerPx;

  const vbX = bounds.x - leftMargin;
  const vbY = bounds.y - topMargin;
  const vbW = bounds.w + leftMargin + rightMargin;
  const vbH = bounds.h + topMargin + bottomMargin;

  const mainOffcut = useMemo(() => findLargestOffcut(leftovers), [leftovers]);

  const selectedPiece = selectedIdx !== null ? pieces[selectedIdx] : null;
  const selectedSpec = selectedPiece ? pieceSpecs?.[selectedPiece.row] : undefined;
  const selectedPieceCuts = useMemo(
    () => (selectedPiece ? findCutsForPiece(selectedPiece, cuts, kerf) : []),
    [selectedPiece, cuts, kerf]
  );

  const zoomIn = () => {
    setFitMode(false);
    setZoomPct((z) => Math.min(400, z + 50));
  };
  const zoomOut = () => {
    setFitMode(false);
    setZoomPct((z) => Math.max(75, z - 25));
  };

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
      const next = Math.round(Math.min(400, Math.max(75, pinchRef.current.startZoom * ratio)));
      setFitMode(false);
      setZoomPct(next);
    }
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === "touch") return; // native touch pan + pinch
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

  // True saw cut width only when zoomed >= 200%; thin crisp line otherwise
  const showTrueKerf = !fitMode && zoomPct >= 200;
  const thinCutStroke = Math.max(1.2 * mmPerPx, bounds.w / 700);

  // Small pieces table rows grouped by piece row + size
  const smallPiecesSummary = useMemo(() => {
    const map = new Map<
      string,
      { codes: string[]; name: string; sizeText: string; count: number; row: number }
    >();
    smallPins.forEach((sp) => {
      const p = sp.piece;
      const key = `${p.row}:${p.w}x${p.h}`;
      const existing = map.get(key);
      if (existing) {
        existing.codes.push(sp.code);
        existing.count += 1;
      } else {
        map.set(key, {
          codes: [sp.code],
          name: pieceLabels?.[p.row]?.trim() || `Piece ${pieceIndexToLetter(p.row)}`,
          sizeText: `${formatFromMm(p.w, unit)} × ${formatFromMm(p.h, unit)} ${unit}`,
          count: 1,
          row: p.row,
        });
      }
    });
    return Array.from(map.values());
  }, [smallPins, pieceLabels, unit]);

  return (
    <div className="w-full space-y-3">
      {/* Zoom & View Toolbar */}
      <div className="no-print flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#DFE3EA] bg-[#FAFBFD] px-2.5 py-1.5 text-xs">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setShowWholeBoard((v) => !v)}
            className={`inline-flex h-8 items-center gap-1 rounded border px-2.5 font-semibold cursor-pointer ${
              showWholeBoard
                ? "border-[#0F62FE] bg-[#0F62FE] text-white"
                : "border-[#DFE3EA] bg-white text-[#151922] hover:bg-[#EDF4FF]"
            }`}
          >
            <Eye className="h-3.5 w-3.5" />
            {showWholeBoard ? "Zoom to pieces" : "Show whole board"}
          </button>
          <span className="hidden sm:inline-flex items-center gap-1 text-[#5A6475]">
            <Move className="h-3.5 w-3.5" /> Drag to pan • Tap piece or cut
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1">
          <button
            type="button"
            onClick={zoomOut}
            aria-label="Zoom out"
            className="inline-flex h-8 items-center rounded border border-[#DFE3EA] bg-white px-2 font-semibold text-[#151922] hover:bg-[#EDF4FF] cursor-pointer"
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
            className="inline-flex h-8 items-center rounded border border-[#DFE3EA] bg-white px-2 font-semibold text-[#151922] hover:bg-[#EDF4FF] cursor-pointer"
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

      {/* Main Diagram + Numbered Cut List side by side on desktop, stacked on phone */}
      <div className="grid gap-3 lg:grid-cols-12">
        <div className="lg:col-span-8">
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
                fitMode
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
                  width={Math.max(bounds.w / 40, 12)}
                  height={Math.max(bounds.w / 40, 12)}
                  patternUnits="userSpaceOnUse"
                  patternTransform="rotate(45)"
                >
                  <rect
                    width={Math.max(bounds.w / 40, 12)}
                    height={Math.max(bounds.w / 40, 12)}
                    fill="#f1f5f9"
                  />
                  <line
                    x1="0"
                    y1="0"
                    x2="0"
                    y2={Math.max(bounds.w / 40, 12)}
                    stroke="#cbd5e1"
                    strokeWidth={Math.max(bounds.w / 450, 1.5)}
                  />
                </pattern>
              </defs>

              {/* Full Board Outline & Usable Area */}
              <rect
                x="0"
                y="0"
                width={boardL}
                height={boardW}
                fill="#e8dcc8"
                stroke="#1f2430"
                strokeWidth={Math.max(1.5 * mmPerPx, 1.5)}
              />
              <rect x={trim} y={trim} width={UL} height={UW} fill="#ffffff" />

              {/* Unused Offcut Remainder as One Hatched Block */}
              {mainOffcut ? (
                <g>
                  <rect
                    x={trim + mainOffcut.x}
                    y={trim + mainOffcut.y}
                    width={mainOffcut.w}
                    height={mainOffcut.h}
                    fill={`url(#${patId})`}
                    stroke="#94a3b8"
                    strokeWidth={thinCutStroke}
                    strokeDasharray={`${6 * mmPerPx} ${4 * mmPerPx}`}
                  />
                  {(() => {
                    const offLbl = `Offcut ${formatFromMm(mainOffcut.w, unit)} × ${formatFromMm(mainOffcut.h, unit)}`;
                    // Compute visible intersection with bounds so label sits inside visible hatched area
                    const visX1 = Math.max(trim + mainOffcut.x, bounds.x);
                    const visY1 = Math.max(trim + mainOffcut.y, bounds.y);
                    const visX2 = Math.min(trim + mainOffcut.x + mainOffcut.w, bounds.x + bounds.w);
                    const visY2 = Math.min(trim + mainOffcut.y + mainOffcut.h, bounds.y + bounds.h);
                    const visW = visX2 - visX1;
                    const visH = visY2 - visY1;
                    const fs = Math.min((visW * 0.85) / (offLbl.length * 0.56), visH * 0.35, 13 * mmPerPx);
                    if (fs < 7 * mmPerPx || visW < 40 * mmPerPx || visH < 18 * mmPerPx) return null;
                    return (
                      <text
                        x={visX1 + visW / 2}
                        y={visY1 + visH / 2 + fs * 0.35}
                        fontSize={fs}
                        fontWeight="600"
                        textAnchor="middle"
                        fill="#475569"
                      >
                        {offLbl}
                      </text>
                    );
                  })()}
                </g>
              ) : null}

              {/* Placed Pieces */}
              {pieces.map((p, idx) => {
                const x = trim + p.x;
                const y = trim + p.y;
                const info = pieceRenderInfo[idx];
                const code = info?.code ?? pieceCodes[idx];
                const dimLbl = pieceDimLabels[idx];
                const rowLabel = pieceLabels?.[p.row]?.trim();
                const spec = pieceSpecs?.[p.row];
                const bandW = Math.max(2.5 * mmPerPx, 2.5);
                const isSelected = selectedIdx === idx;
                const isRowHighlighted = highlightedRow !== null && highlightedRow === p.row;
                const active = isSelected || isRowHighlighted;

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
                      stroke={active ? "#0F62FE" : "#1f2430"}
                      strokeWidth={active ? Math.max(2.4 * mmPerPx, 2.5) : Math.max(1 * mmPerPx, 1)}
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

                    {info?.mode === "full" ? (
                      <>
                        {(() => {
                          const codeFs = Math.min(12 * mmPerPx, p.h * 0.28, (p.w * 0.85) / (code.length * 0.6));
                          const dimFs = Math.min(11 * mmPerPx, p.h * 0.28, (p.w * 0.88) / (dimLbl.length * 0.58));
                          return (
                            <>
                              <text
                                x={x + p.w / 2}
                                y={y + p.h / 2 - dimFs * 0.35}
                                fontSize={codeFs}
                                fontWeight="700"
                                textAnchor="middle"
                                fill="#1e293b"
                              >
                                {rowLabel ? `${code} · ${rowLabel.slice(0, 10)}` : code}
                              </text>
                              <text
                                x={x + p.w / 2}
                                y={y + p.h / 2 + dimFs * 0.95}
                                fontSize={dimFs}
                                fontWeight="500"
                                textAnchor="middle"
                                fill="#334155"
                              >
                                {dimLbl}
                              </text>
                            </>
                          );
                        })()}
                      </>
                    ) : info?.mode === "code_only" ? (
                      <text
                        x={x + p.w / 2}
                        y={y + p.h / 2 + Math.min(10 * mmPerPx, p.h * 0.45) * 0.35}
                        fontSize={Math.min(10 * mmPerPx, p.h * 0.55, (p.w * 0.84) / (code.length * 0.62))}
                        fontWeight="700"
                        textAnchor="middle"
                        fill="#1e293b"
                      >
                        {code}
                      </text>
                    ) : null}
                  </g>
                );
              })}

              {/* Cut Lines (thin by default; true kerf width only at >= 200% zoom) */}
              {cuts.map((c, ci) => {
                const cutNum = ci + 1;
                const isCutActive = selectedCutNum === cutNum;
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
                    strokeWidth={isCutActive ? strokeW * 2 : strokeW}
                    opacity={isCutActive ? 1 : 0.85}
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
                    strokeWidth={isCutActive ? strokeW * 2 : strokeW}
                    opacity={isCutActive ? 1 : 0.85}
                    className="cursor-pointer"
                    onClick={() => setSelectedCutNum(isCutActive ? null : cutNum)}
                  />
                );
              })}

              {/* Cut Number Badges in Margins Outside Board Edge */}
              {badges.map((b) => {
                const isBadgeActive =
                  selectedCutNum !== null && b.cutNumbers.includes(selectedCutNum);
                const badgeFill = isBadgeActive ? "#0F62FE" : "#dc2626";
                const fs = Math.max(8.5 * mmPerPx, 6);
                const pillW = Math.max(badgeR * 2, (b.label.length * 6.5 + 8) * mmPerPx);
                const pillH = badgeR * 1.85;

                if (b.dir === "V") {
                  const cx = trim + b.pos;
                  const cy = bounds.y - 16 * mmPerPx - b.lane * laneStepMm;
                  const cutStartY = trim + b.cuts[0].region.y;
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
                        y2={cutStartY}
                        stroke={badgeFill}
                        strokeWidth={0.9 * mmPerPx}
                        strokeDasharray={`${3 * mmPerPx} ${2 * mmPerPx}`}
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
                const cx = bounds.x - 18 * mmPerPx - b.lane * laneStepMm;
                const cutStartX = trim + b.cuts[0].region.x;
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
                      x2={cutStartX}
                      y2={cy}
                      stroke={badgeFill}
                      strokeWidth={0.9 * mmPerPx}
                      strokeDasharray={`${3 * mmPerPx} ${2 * mmPerPx}`}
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
              })}

              {/* Small Piece Outside Pins with Leader Lines */}
              {smallPins.map((sp) => {
                const targetX = trim + sp.piece.x + sp.piece.w / 2;
                const targetY = trim + sp.piece.y + sp.piece.h / 2;
                const pinW = Math.max(20 * mmPerPx, (sp.pinLabel.length * 6.5 + 8) * mmPerPx);
                const pinH = 16 * mmPerPx;
                const fs = 8.5 * mmPerPx;
                const isSelected = selectedIdx === sp.pieceIndex;
                return (
                  <g
                    key={`pin-${sp.pieceIndex}`}
                    className="cursor-pointer"
                    onClick={() => {
                      setSelectedIdx(isSelected ? null : sp.pieceIndex);
                      onSelectPiece?.(sp.piece.row, sp.code);
                    }}
                  >
                    <line
                      x1={sp.pinX}
                      y1={sp.pinY - pinH / 2}
                      x2={targetX}
                      y2={targetY}
                      stroke="#0F62FE"
                      strokeWidth={0.9 * mmPerPx}
                    />
                    <circle cx={targetX} cy={targetY} r={2.2 * mmPerPx} fill="#0F62FE" />
                    <rect
                      x={sp.pinX - pinW / 2}
                      y={sp.pinY - pinH / 2}
                      width={pinW}
                      height={pinH}
                      rx={4 * mmPerPx}
                      fill={isSelected ? "#0F62FE" : "#1e293b"}
                    />
                    <text
                      x={sp.pinX}
                      y={sp.pinY + fs * 0.35}
                      fontSize={fs}
                      fontWeight="700"
                      textAnchor="middle"
                      fill="#ffffff"
                    >
                      {sp.pinLabel}
                    </text>
                  </g>
                );
              })}
            </svg>
          </div>
        </div>

        {/* Numbered Cut List Beside the Diagram */}
        <div className="lg:col-span-4">
          <div className="max-h-[75vh] overflow-y-auto rounded-lg border border-[#DFE3EA] bg-white p-3">
            <div className="mb-2 flex items-center justify-between">
              <span className="text-xs font-bold uppercase tracking-wide text-[#5A6475]">
                Cut List ({cuts.length} cuts)
              </span>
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
            <ol className="space-y-1 text-xs">
              {cuts.map((c, ci) => {
                const cutNum = ci + 1;
                const active = selectedCutNum === cutNum;
                const posStr = formatFromMm(trim + c.pos, unit);
                return (
                  <li key={cutNum}>
                    <button
                      type="button"
                      onClick={() => setSelectedCutNum(active ? null : cutNum)}
                      className={`flex w-full items-center justify-between rounded px-2 py-1.5 text-left transition-colors cursor-pointer ${
                        active
                          ? "bg-[#EDF4FF] font-semibold text-[#0F62FE]"
                          : "hover:bg-[#F8FAFC] text-[#151922]"
                      }`}
                    >
                      <span>
                        <span
                          className={`mr-1.5 inline-flex h-5 min-w-5 items-center justify-center rounded-full px-1 font-mono-tabular text-[11px] font-bold text-white ${
                            active ? "bg-[#0F62FE]" : "bg-[#dc2626]"
                          }`}
                        >
                          {cutNum}
                        </span>
                        {c.dir === "V" ? "Vertical cut" : "Horizontal cut"}
                      </span>
                      <span className="font-mono-tabular text-[#5A6475]">
                        @ {posStr} {unit}
                      </span>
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

      {/* Small Pieces Table (when any pieces have pins outside the board) */}
      {smallPiecesSummary.length > 0 ? (
        <div className="rounded-lg border border-[#DFE3EA] bg-white p-3">
          <div className="mb-1.5 text-xs font-bold uppercase tracking-wide text-[#5A6475]">
            Small pieces ({smallPins.length} pinned outside board)
          </div>
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-xs">
              <thead>
                <tr className="border-b border-[#DFE3EA] text-left text-[#5A6475]">
                  <th className="py-1 pr-2">Pin / Codes</th>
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
