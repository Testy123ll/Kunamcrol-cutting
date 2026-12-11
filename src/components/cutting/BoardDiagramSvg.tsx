import { useEffect, useMemo, useRef, useState } from "react";
import { Eye, Maximize2, Move, Ruler, ZoomIn, ZoomOut } from "lucide-react";
import { formatFromMm, pieceIndexToLetter } from "@/lib/format";
import type { CutLine, PlacedPiece, Rect } from "@/lib/planner";
import type { UnitType } from "@/types/database";
import {
  buildVisualAxisMap,
  classifyPieceLabels,
  computeDiagramBounds,
  computeVisualBounds,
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
  const [trueScale, setTrueScale] = useState<boolean>(false);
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

  // Build visual axis maps (Readable sizes mode expands small pieces so ALL sizes are big & legible)
  const xMap = useMemo(
    () =>
      trueScale
        ? {
            coords: [0, boardL],
            visual: [0, boardL],
            totalVisual: boardL,
            map: (mm: number) => mm,
          }
        : buildVisualAxisMap(pieces, leftovers, boardL, trim, kerf, "x", 56, 3),
    [trueScale, pieces, leftovers, boardL, trim, kerf]
  );

  const yMap = useMemo(
    () =>
      trueScale
        ? {
            coords: [0, boardW],
            visual: [0, boardW],
            totalVisual: boardW,
            map: (mm: number) => mm,
          }
        : buildVisualAxisMap(pieces, leftovers, boardW, trim, kerf, "y", 40, 3),
    [trueScale, pieces, leftovers, boardW, trim, kerf]
  );

  const bounds = useMemo(
    () =>
      trueScale
        ? computeDiagramBounds(pieces, boardL, boardW, trim, showWholeBoard)
        : computeVisualBounds(pieces, xMap, yMap, trim, showWholeBoard),
    [trueScale, pieces, boardL, boardW, trim, showWholeBoard, xMap, yMap]
  );

  const baseRenderW = Math.max(containerWidth, 320);
  const naturalW = trueScale ? baseRenderW : Math.max(baseRenderW, Math.round(bounds.w));
  const renderedWidthPx = fitMode ? baseRenderW : Math.round(naturalW * (zoomPct / 100));

  const badges = useMemo(
    () =>
      layoutCutBadges(
        cuts,
        trim,
        bounds.w,
        renderedWidthPx,
        28,
        xMap.map,
        yMap.map
      ),
    [cuts, trim, bounds.w, renderedWidthPx, xMap, yMap]
  );

  const unitPerPx = bounds.w / Math.max(renderedWidthPx, 1);
  const badgeR = 10 * unitPerPx;
  const topMargin = 30 * unitPerPx;
  const leftMargin = 34 * unitPerPx;
  const rightMargin = 14 * unitPerPx;
  const bottomMargin = 14 * unitPerPx;

  const pieceCodes = useMemo(
    () => pieces.map((p) => p.pieceCode || pieceIndexToLetter(p.row)),
    [pieces]
  );
  const pieceDimLabels = useMemo(
    () => pieces.map((p) => `${formatFromMm(p.w, unit)}×${formatFromMm(p.h, unit)}`),
    [pieces, unit]
  );

  const visualPieceRects = useMemo(
    () =>
      pieces.map((p) => {
        const vx = xMap.map(trim + p.x);
        const vy = yMap.map(trim + p.y);
        const vw = Math.max(1, xMap.map(trim + p.x + p.w) - vx);
        const vh = Math.max(1, yMap.map(trim + p.y + p.h) - vy);
        return { vx, vy, vw, vh };
      }),
    [pieces, xMap, yMap, trim]
  );

  const { items: pieceRenderInfo, smallPieceIndices } = useMemo(
    () =>
      classifyPieceLabels(
        pieces,
        pieceCodes,
        pieceDimLabels,
        bounds.w,
        renderedWidthPx,
        visualPieceRects
      ),
    [pieces, pieceCodes, pieceDimLabels, bounds.w, renderedWidthPx, visualPieceRects]
  );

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

  const showTrueKerf = trueScale && !fitMode && zoomPct >= 200;
  const thinCutStroke = Math.max(1.8 * unitPerPx, bounds.w / 550);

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

  const vBoardX = xMap.map(0);
  const vBoardY = yMap.map(0);
  const vBoardW = xMap.map(boardL) - vBoardX;
  const vBoardH = yMap.map(boardW) - vBoardY;

  const vUsableX = xMap.map(trim);
  const vUsableY = yMap.map(trim);
  const vUsableW = xMap.map(trim + UL) - vUsableX;
  const vUsableH = yMap.map(trim + UW) - vUsableY;

  return (
    <div className="w-full space-y-3">
      {/* Zoom & View Toolbar */}
      <div className="no-print flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#DFE3EA] bg-[#FAFBFD] px-2.5 py-1.5 text-xs">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setTrueScale((v) => !v)}
            className={`inline-flex h-8 items-center gap-1 rounded border px-2.5 font-semibold cursor-pointer ${
              !trueScale
                ? "border-[#0F62FE] bg-[#EDF4FF] text-[#0F62FE]"
                : "border-[#DFE3EA] bg-white text-[#151922] hover:bg-[#EDF4FF]"
            }`}
          >
            <Ruler className="h-3.5 w-3.5" />
            {trueScale ? "True scale (1:1)" : "Readable sizes"}
          </button>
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
          <span className="hidden xl:inline-flex items-center gap-1 text-[#5A6475]">
            <Move className="h-3.5 w-3.5" /> Drag to pan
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

      {/* Main Diagram + Numbered Cut List side by side on desktop, stacked on phone & print */}
      <div className="grid gap-3 lg:grid-cols-12 print:block">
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
              preserveAspectRatio="xMidYMid meet"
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
                  width={Math.max(bounds.w / 40, 10)}
                  height={Math.max(bounds.w / 40, 10)}
                  patternUnits="userSpaceOnUse"
                  patternTransform="rotate(45)"
                >
                  <rect
                    width={Math.max(bounds.w / 40, 10)}
                    height={Math.max(bounds.w / 40, 10)}
                    fill="#f1f5f9"
                  />
                  <line
                    x1="0"
                    y1="0"
                    x2="0"
                    y2={Math.max(bounds.w / 40, 10)}
                    stroke="#cbd5e1"
                    strokeWidth={Math.max(bounds.w / 450, 1.2)}
                  />
                </pattern>
              </defs>

              {/* Full Board Outline & Usable Area */}
              <rect
                x={vBoardX}
                y={vBoardY}
                width={vBoardW}
                height={vBoardH}
                fill="#e8dcc8"
                stroke="#1f2430"
                strokeWidth={Math.max(1.5 * unitPerPx, 1.2)}
              />
              <rect x={vUsableX} y={vUsableY} width={vUsableW} height={vUsableH} fill="#ffffff" />

              {/* Unused Offcut Remainder as One Hatched Block */}
              {mainOffcut ? (
                <g>
                  {(() => {
                    const ox = xMap.map(trim + mainOffcut.x);
                    const oy = yMap.map(trim + mainOffcut.y);
                    const ow = Math.max(1, xMap.map(trim + mainOffcut.x + mainOffcut.w) - ox);
                    const oh = Math.max(1, yMap.map(trim + mainOffcut.y + mainOffcut.h) - oy);
                    const offLbl = `Offcut ${formatFromMm(mainOffcut.w, unit)} × ${formatFromMm(mainOffcut.h, unit)}`;
                    const visX1 = Math.max(ox, bounds.x);
                    const visY1 = Math.max(oy, bounds.y);
                    const visX2 = Math.min(ox + ow, bounds.x + bounds.w);
                    const visY2 = Math.min(oy + oh, bounds.y + bounds.h);
                    const visW = visX2 - visX1;
                    const visH = visY2 - visY1;
                    const fs = Math.min((visW * 0.85) / (offLbl.length * 0.56), visH * 0.35, 13 * unitPerPx);
                    return (
                      <>
                        <rect
                          x={ox}
                          y={oy}
                          width={ow}
                          height={oh}
                          fill={`url(#${patId})`}
                          stroke="#94a3b8"
                          strokeWidth={thinCutStroke * 0.7}
                          strokeDasharray={`${5 * unitPerPx} ${3 * unitPerPx}`}
                        />
                        {fs >= 7 * unitPerPx && visW >= 40 * unitPerPx && visH >= 18 * unitPerPx ? (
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
                        ) : null}
                      </>
                    );
                  })()}
                </g>
              ) : null}

              {/* Placed Pieces — ALL labels strictly INSIDE the piece rectangle */}
              {pieces.map((p, idx) => {
                const info = pieceRenderInfo[idx];
                const { vx: x, vy: y, vw, vh } = info;
                const code = info.code;
                const dimLbl = pieceDimLabels[idx];
                const rowLabel = pieceLabels?.[p.row]?.trim();
                const spec = pieceSpecs?.[p.row];
                const bandInset = Math.min(Math.max(4 * unitPerPx, 3), vw * 0.15, vh * 0.15);
                const bandStroke = Math.max(1.5 * unitPerPx, 1.3);
                const bandDash = `${4 * unitPerPx} ${2.5 * unitPerPx}`;
                const isSelected = selectedIdx === idx;
                const isRowHighlighted = highlightedRow !== null && highlightedRow === p.row;
                const active = isSelected || isRowHighlighted;

                const boxW = info.rotated ? vh : vw;
                const boxH = info.rotated ? vw : vh;
                const cx = x + vw / 2;
                const cy = y + vh / 2;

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
                      width={vw}
                      height={vh}
                      fill={active ? "#DBEAFE" : pieceHue(p.row)}
                      stroke={active ? "#0F62FE" : "#1f2430"}
                      strokeWidth={active ? Math.max(2.4 * unitPerPx, 2.2) : Math.max(1 * unitPerPx, 0.9)}
                    />
                    {spec?.tape_top ? (
                      <line
                        x1={x + bandInset * 0.5}
                        y1={y + bandInset}
                        x2={x + vw - bandInset * 0.5}
                        y2={y + bandInset}
                        stroke="#111827"
                        strokeWidth={bandStroke}
                        strokeDasharray={bandDash}
                      />
                    ) : null}
                    {spec?.tape_bottom ? (
                      <line
                        x1={x + bandInset * 0.5}
                        y1={y + vh - bandInset}
                        x2={x + vw - bandInset * 0.5}
                        y2={y + vh - bandInset}
                        stroke="#111827"
                        strokeWidth={bandStroke}
                        strokeDasharray={bandDash}
                      />
                    ) : null}
                    {spec?.tape_left ? (
                      <line
                        x1={x + bandInset}
                        y1={y + bandInset * 0.5}
                        x2={x + bandInset}
                        y2={y + vh - bandInset * 0.5}
                        stroke="#111827"
                        strokeWidth={bandStroke}
                        strokeDasharray={bandDash}
                      />
                    ) : null}
                    {spec?.tape_right ? (
                      <line
                        x1={x + vw - bandInset}
                        y1={y + bandInset * 0.5}
                        x2={x + vw - bandInset}
                        y2={y + vh - bandInset * 0.5}
                        stroke="#111827"
                        strokeWidth={bandStroke}
                        strokeDasharray={bandDash}
                      />
                    ) : null}

                    {info.mode === "full" ? (
                      <g transform={info.rotated ? `rotate(-90 ${cx} ${cy})` : undefined}>
                        {(() => {
                          const titleTxt = rowLabel ? `${code} · ${rowLabel.slice(0, 10)}` : code;
                          const codeFs = Math.min(12 * unitPerPx, boxH * 0.3, (boxW * 0.86) / (titleTxt.length * 0.6));
                          const dimFs = Math.min(11 * unitPerPx, boxH * 0.3, (boxW * 0.88) / (dimLbl.length * 0.58));
                          return (
                            <>
                              <text
                                x={cx}
                                y={cy - dimFs * 0.3}
                                fontSize={codeFs}
                                fontWeight="700"
                                textAnchor="middle"
                                fill="#1e293b"
                              >
                                {titleTxt}
                              </text>
                              <text
                                x={cx}
                                y={cy + dimFs * 0.95}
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
                      </g>
                    ) : (
                      <text
                        x={cx}
                        y={cy + Math.min(10 * unitPerPx, boxH * 0.5, (boxW * 0.84) / (code.length * 0.65)) * 0.35}
                        transform={info.rotated ? `rotate(-90 ${cx} ${cy})` : undefined}
                        fontSize={Math.min(10 * unitPerPx, boxH * 0.52, (boxW * 0.84) / (code.length * 0.65))}
                        fontWeight="700"
                        textAnchor="middle"
                        fill="#1e293b"
                      >
                        {code}
                      </text>
                    )}
                  </g>
                );
              })}

              {/* Crisp Visible Cut Lines */}
              {cuts.map((c, ci) => {
                const cutNum = ci + 1;
                const isCutActive = selectedCutNum === cutNum;
                const color = isCutActive ? "#0F62FE" : "#dc2626";
                if (c.dir === "V") {
                  const cx =
                    (xMap.map(trim + c.pos) + xMap.map(trim + c.pos + kerf)) / 2;
                  const cy1 = yMap.map(trim + c.region.y);
                  const cy2 = yMap.map(trim + c.region.y + c.region.h);
                  const strokeW = showTrueKerf ? Math.max(kerf, thinCutStroke) : thinCutStroke;
                  return (
                    <line
                      key={`cut-${ci}`}
                      x1={cx}
                      y1={cy1}
                      x2={cx}
                      y2={cy2}
                      stroke={color}
                      strokeWidth={isCutActive ? strokeW * 2 : strokeW}
                      opacity={isCutActive ? 1 : 0.92}
                      className="cursor-pointer"
                      onClick={() => setSelectedCutNum(isCutActive ? null : cutNum)}
                    />
                  );
                }
                const cy =
                  (yMap.map(trim + c.pos) + yMap.map(trim + c.pos + kerf)) / 2;
                const cx1 = xMap.map(trim + c.region.x);
                const cx2 = xMap.map(trim + c.region.x + c.region.w);
                const strokeW = showTrueKerf ? Math.max(kerf, thinCutStroke) : thinCutStroke;
                return (
                  <line
                    key={`cut-${ci}`}
                    x1={cx1}
                    y1={cy}
                    x2={cx2}
                    y2={cy}
                    stroke={color}
                    strokeWidth={isCutActive ? strokeW * 2 : strokeW}
                    opacity={isCutActive ? 1 : 0.92}
                    className="cursor-pointer"
                    onClick={() => setSelectedCutNum(isCutActive ? null : cutNum)}
                  />
                );
              })}

              {/* Cut Number Badges in 1 Clean Margin Row — tick stops at board edge */}
              {badges.map((b) => {
                const isBadgeActive =
                  selectedCutNum !== null && b.cutNumbers.includes(selectedCutNum);
                const badgeFill = isBadgeActive ? "#0F62FE" : "#dc2626";
                const fs = Math.max(8.5 * unitPerPx, 6);
                const pillW = Math.max(badgeR * 2, (b.label.length * 6.5 + 8) * unitPerPx);
                const pillH = badgeR * 1.85;

                if (b.dir === "V") {
                  const cx = b.pos;
                  const cy = bounds.y - 15 * unitPerPx;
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
                        strokeWidth={0.9 * unitPerPx}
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

                const cy = b.pos;
                const cx = bounds.x - 17 * unitPerPx;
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
                      strokeWidth={0.9 * unitPerPx}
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
            </svg>
          </div>
        </div>

        {/* Numbered Cut List Beside the Diagram */}
        <div className="lg:col-span-4 print:hidden">
          <div className="print-cut-list max-h-[75vh] overflow-y-auto rounded-lg border border-[#DFE3EA] bg-white p-3">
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

      {/* Small Pieces Table (if any piece shows code-only) */}
      {smallPiecesSummary.length > 0 ? (
        <div className="rounded-lg border border-[#DFE3EA] bg-white p-3">
          <div className="mb-1.5 text-xs font-bold uppercase tracking-wide text-[#5A6475]">
            Small pieces ({smallPieceIndices.length} piece{smallPieceIndices.length === 1 ? "" : "s"})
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
