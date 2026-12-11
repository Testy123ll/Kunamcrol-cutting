import type { CutLine, PlacedPiece, Rect } from "@/lib/planner";

export interface CutBadgeItem {
  id: string;
  dir: "V" | "H";
  pos: number; // visual coordinate
  label: string;
  cutNumbers: number[];
  lane: number;
  cuts: CutLine[];
}

export type PieceLabelMode = "full" | "code_only";

export interface PieceRenderInfo {
  pieceIndex: number;
  code: string;
  mode: PieceLabelMode;
  rotated: boolean;
  vx: number;
  vy: number;
  vw: number;
  vh: number;
}

export interface AxisMap {
  coords: number[];
  visual: number[];
  totalVisual: number;
  map: (mm: number) => number;
}

/**
 * Builds a monotonic piecewise-linear mapping from real mm coordinates to
 * visual SVG coordinates so every piece interval is guaranteed at least
 * `minPiecePx` visually, while kerf gaps stay thin (`kerfPx`) and large
 * pieces scale smoothly without crushing small pieces.
 */
export function buildVisualAxisMap(
  pieces: PlacedPiece[],
  leftovers: Rect[],
  boardSizeMm: number,
  trim: number,
  kerf: number,
  axis: "x" | "y",
  minPiecePx: number,
  kerfPx = 3
): AxisMap {
  const pts = new Set<number>([0, boardSizeMm]);
  if (trim > 0) {
    pts.add(trim);
    pts.add(boardSizeMm - trim);
  }
  for (const p of pieces) {
    const start = trim + (axis === "x" ? p.x : p.y);
    const size = axis === "x" ? p.w : p.h;
    pts.add(start);
    pts.add(start + size);
  }
  for (const r of leftovers) {
    const start = trim + (axis === "x" ? r.x : r.y);
    const size = axis === "x" ? r.w : r.h;
    pts.add(start);
    pts.add(start + size);
  }

  const coords = Array.from(pts).sort((a, b) => a - b);
  const visual: number[] = [0];

  for (let i = 0; i < coords.length - 1; i++) {
    const a = coords[i];
    const b = coords[i + 1];
    const dMm = b - a;
    if (dMm <= 0) {
      visual.push(visual[i]);
      continue;
    }

    // Check if any piece spans this interval
    const spannedByPiece = pieces.some((p) => {
      const ps = trim + (axis === "x" ? p.x : p.y);
      const pe = ps + (axis === "x" ? p.w : p.h);
      return ps <= a + 0.01 && pe >= b - 0.01;
    });

    let dVis: number;
    if (!spannedByPiece && dMm <= Math.max(kerf + 1, 5)) {
      // Saw-cut kerf gap
      dVis = kerfPx;
    } else if (spannedByPiece) {
      // Piece interval: guarantee at least minPiecePx, plus smooth sqrt growth for larger pieces
      dVis = Math.max(minPiecePx, Math.round(minPiecePx * 0.6 + Math.sqrt(dMm) * 6.5));
    } else {
      // Unused leftover / trim interval: keep compact so offcuts don't crush pieces
      dVis = Math.max(24, Math.round(Math.min(130, 18 + Math.sqrt(dMm) * 2.5)));
    }
    visual.push(visual[i] + dVis);
  }

  const totalVisual = visual[visual.length - 1] || 100;

  const map = (mm: number): number => {
    if (mm <= coords[0]) return visual[0];
    if (mm >= coords[coords.length - 1]) return totalVisual;
    // Binary/linear search (coords is small)
    for (let i = 0; i < coords.length - 1; i++) {
      if (mm >= coords[i] && mm <= coords[i + 1]) {
        const span = coords[i + 1] - coords[i];
        if (span <= 0) return visual[i];
        const t = (mm - coords[i]) / span;
        return visual[i] + t * (visual[i + 1] - visual[i]);
      }
    }
    return totalVisual;
  };

  return { coords, visual, totalVisual, map };
}

/**
 * Computes tight visual bounds around all placed pieces, or whole board.
 */
export function computeVisualBounds(
  pieces: PlacedPiece[],
  xMap: AxisMap,
  yMap: AxisMap,
  trim: number,
  showWholeBoard: boolean
): { x: number; y: number; w: number; h: number } {
  if (showWholeBoard || pieces.length === 0) {
    return { x: 0, y: 0, w: xMap.totalVisual, h: yMap.totalVisual };
  }
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const p of pieces) {
    minX = Math.min(minX, xMap.map(trim + p.x));
    minY = Math.min(minY, yMap.map(trim + p.y));
    maxX = Math.max(maxX, xMap.map(trim + p.x + p.w));
    maxY = Math.max(maxY, yMap.map(trim + p.y + p.h));
  }
  const x = Math.max(0, minX - 6);
  const y = Math.max(0, minY - 6);
  const rightPad = Math.min(xMap.totalVisual - maxX, 48);
  const bottomPad = Math.min(yMap.totalVisual - maxY, 48);
  return {
    x,
    y,
    w: Math.max(80, Math.min(xMap.totalVisual - x, maxX - x + rightPad)),
    h: Math.max(60, Math.min(yMap.totalVisual - y, maxY - y + bottomPad)),
  };
}

/**
 * Legacy helper kept for compatibility with tests & true-scale mode.
 */
export function computeDiagramBounds(
  pieces: PlacedPiece[],
  boardL: number,
  boardW: number,
  trim: number,
  showWholeBoard: boolean
): { x: number; y: number; w: number; h: number } {
  if (showWholeBoard || pieces.length === 0) {
    return { x: 0, y: 0, w: boardL, h: boardW };
  }
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const p of pieces) {
    minX = Math.min(minX, trim + p.x);
    minY = Math.min(minY, trim + p.y);
    maxX = Math.max(maxX, trim + p.x + p.w);
    maxY = Math.max(maxY, trim + p.y + p.h);
  }
  const x = Math.max(0, minX - Math.max(20, boardL * 0.01));
  const y = Math.max(0, minY - Math.max(20, boardW * 0.01));
  const rightPad = Math.min(boardL - maxX, Math.max(80, (maxX - minX) * 0.08));
  const bottomPad = Math.min(boardW - maxY, Math.max(80, (maxY - minY) * 0.08));
  return {
    x,
    y,
    w: Math.max(100, Math.min(boardL - x, maxX - x + rightPad)),
    h: Math.max(100, Math.min(boardW - y, maxY - y + bottomPad)),
  };
}

/**
 * Clusters cut badges closer than minPxSpacing (28px) into 1 tidy row.
 */
export function layoutCutBadges(
  cuts: CutLine[],
  trim: number,
  viewBoxW: number,
  renderedWidthPx: number,
  minPxSpacing = 28,
  xMapper?: (mm: number) => number,
  yMapper?: (mm: number) => number
): CutBadgeItem[] {
  const pxPerUnit = renderedWidthPx / Math.max(viewBoxW, 1);
  const minUnitSpacing = minPxSpacing / Math.max(pxPerUnit, 0.05);

  const clusterByDir = (dir: "V" | "H"): CutBadgeItem[] => {
    const mapCoord = (mm: number) =>
      dir === "V"
        ? xMapper
          ? xMapper(trim + mm)
          : trim + mm
        : yMapper
          ? yMapper(trim + mm)
          : trim + mm;

    const list = cuts
      .map((c, idx) => ({ cut: c, cutNum: idx + 1, vPos: mapCoord(c.pos) }))
      .filter((item) => item.cut.dir === dir)
      .sort((a, b) => a.vPos - b.vPos);

    const clusters: Array<{
      positions: number[];
      cutNumbers: number[];
      cuts: CutLine[];
    }> = [];

    for (const item of list) {
      const last = clusters[clusters.length - 1];
      const lastAnchor = last
        ? last.positions.reduce((s, p) => s + p, 0) / last.positions.length
        : -Infinity;
      if (last && item.vPos - lastAnchor < minUnitSpacing) {
        last.positions.push(item.vPos);
        last.cutNumbers.push(item.cutNum);
        last.cuts.push(item.cut);
      } else {
        clusters.push({
          positions: [item.vPos],
          cutNumbers: [item.cutNum],
          cuts: [item.cut],
        });
      }
    }

    const mergedClusters: typeof clusters = [];
    for (const cl of clusters) {
      const prev = mergedClusters[mergedClusters.length - 1];
      if (prev) {
        const prevCenter =
          prev.positions.reduce((s, p) => s + p, 0) / prev.positions.length;
        const curCenter =
          cl.positions.reduce((s, p) => s + p, 0) / cl.positions.length;
        if (curCenter - prevCenter < minUnitSpacing) {
          prev.positions.push(...cl.positions);
          prev.cutNumbers.push(...cl.cutNumbers);
          prev.cuts.push(...cl.cuts);
          continue;
        }
      }
      mergedClusters.push(cl);
    }

    return mergedClusters.map((cl) => {
      const sortedNums = cl.cutNumbers.slice().sort((a, b) => a - b);
      const first = sortedNums[0];
      const last = sortedNums[sortedNums.length - 1];
      const label = sortedNums.length === 1 ? String(first) : `${first}–${last}`;
      const avgPos =
        cl.positions.reduce((s, p) => s + p, 0) / cl.positions.length;
      return {
        id: `${dir}-${Math.round(avgPos)}-${first}`,
        dir,
        pos: avgPos,
        label,
        cutNumbers: sortedNums,
        lane: 0,
        cuts: cl.cuts,
      };
    });
  };

  return [...clusterByDir("V"), ...clusterByDir("H")];
}

/**
 * Classifies every piece label inside its visual rectangle so text never overflows.
 */
export function classifyPieceLabels(
  pieces: PlacedPiece[],
  codes: string[],
  dimLabels: string[],
  viewBoxW: number,
  renderedWidthPx: number,
  visualRects?: Array<{ vx: number; vy: number; vw: number; vh: number }>
): {
  items: PieceRenderInfo[];
  smallPieceIndices: number[];
} {
  const pxPerUnit = renderedWidthPx / Math.max(viewBoxW, 1);
  const smallPieceIndices: number[] = [];

  const items: PieceRenderInfo[] = pieces.map((p, idx) => {
    const code = codes[idx] ?? `P${idx + 1}`;
    const dimLbl = dimLabels[idx] ?? `${p.w}×${p.h}`;
    const vr = visualRects?.[idx];
    const vx = vr ? vr.vx : p.x;
    const vy = vr ? vr.vy : p.y;
    const vw = vr ? vr.vw : p.w;
    const vh = vr ? vr.vh : p.h;

    const pxW = vw * pxPerUnit;
    const pxH = vh * pxPerUnit;

    const neededFullW = Math.max(dimLbl.length * 5.6, code.length * 6.5) + 6;
    const neededFullH = 22;
    if (pxW >= neededFullW && pxH >= neededFullH) {
      return { pieceIndex: idx, code, mode: "full", rotated: false, vx, vy, vw, vh };
    }
    if (pxH >= neededFullW && pxW >= neededFullH) {
      return { pieceIndex: idx, code, mode: "full", rotated: true, vx, vy, vw, vh };
    }

    smallPieceIndices.push(idx);
    const rotated = pxH > pxW * 1.25;
    return { pieceIndex: idx, code, mode: "code_only", rotated, vx, vy, vw, vh };
  });

  return { items, smallPieceIndices };
}

export function findLargestOffcut(leftovers: Rect[]): Rect | null {
  if (leftovers.length === 0) return null;
  return leftovers.reduce((best, cur) =>
    cur.w * cur.h > best.w * best.h ? cur : best
  );
}

export function findCutsForPiece(
  piece: PlacedPiece,
  cuts: CutLine[],
  kerf: number
): number[] {
  const res: number[] = [];
  cuts.forEach((c, idx) => {
    const tol = Math.max(kerf, 1) + 1;
    if (c.dir === "V") {
      const overlapsY =
        piece.y < c.region.y + c.region.h && piece.y + piece.h > c.region.y;
      if (
        overlapsY &&
        (Math.abs(c.pos - (piece.x + piece.w)) <= tol ||
          Math.abs(c.pos + kerf - piece.x) <= tol)
      ) {
        res.push(idx + 1);
      }
    } else {
      const overlapsX =
        piece.x < c.region.x + c.region.w && piece.x + piece.w > c.region.x;
      if (
        overlapsX &&
        (Math.abs(c.pos - (piece.y + piece.h)) <= tol ||
          Math.abs(c.pos + kerf - piece.y) <= tol)
      ) {
        res.push(idx + 1);
      }
    }
  });
  return res;
}
