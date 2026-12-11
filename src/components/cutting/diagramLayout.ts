import type { CutLine, PlacedPiece, Rect } from "@/lib/planner";

export interface CutBadgeItem {
  id: string;
  dir: "V" | "H";
  pos: number;
  label: string; // e.g. "1" or "5–8"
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
}

/**
 * Computes the tight bounding box around all placed pieces (plus trim offset),
 * or the full board when showWholeBoard is true.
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
  const x = Math.max(0, minX - Math.max(30, boardL * 0.015));
  const y = Math.max(0, minY - Math.max(30, boardW * 0.015));
  const rightPad = Math.min(boardL - maxX, Math.max(100, (maxX - minX) * 0.1));
  const bottomPad = Math.min(boardW - maxY, Math.max(100, (maxY - minY) * 0.1));
  const w = Math.max(100, Math.min(boardL - x, maxX - x + rightPad));
  const h = Math.max(100, Math.min(boardW - y, maxY - y + bottomPad));
  return { x, y, w, h };
}

/**
 * Groups/merges cut badges that are at the same position or closer than
 * minPxSpacing (28px) into a single clean range badge (e.g. "5–8") on 1 tidy row,
 * so badges never overlap and never crowd the diagram.
 */
export function layoutCutBadges(
  cuts: CutLine[],
  trim: number,
  viewBoxW: number,
  renderedWidthPx: number,
  minPxSpacing = 28
): CutBadgeItem[] {
  const pxPerMm = renderedWidthPx / Math.max(viewBoxW, 1);
  const minMmSpacing = minPxSpacing / Math.max(pxPerMm, 0.05);

  const clusterByDir = (dir: "V" | "H"): CutBadgeItem[] => {
    const list = cuts
      .map((c, idx) => ({ cut: c, cutNum: idx + 1 }))
      .filter((item) => item.cut.dir === dir)
      .sort((a, b) => a.cut.pos - b.cut.pos);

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
      if (last && item.cut.pos - lastAnchor < minMmSpacing) {
        last.positions.push(item.cut.pos);
        last.cutNumbers.push(item.cutNum);
        last.cuts.push(item.cut);
      } else {
        clusters.push({
          positions: [item.cut.pos],
          cutNumbers: [item.cutNum],
          cuts: [item.cut],
        });
      }
    }

    // Ensure no two adjacent cluster centers are closer than minMmSpacing
    const mergedClusters: typeof clusters = [];
    for (const cl of clusters) {
      const prev = mergedClusters[mergedClusters.length - 1];
      if (prev) {
        const prevCenter =
          prev.positions.reduce((s, p) => s + p, 0) / prev.positions.length;
        const curCenter =
          cl.positions.reduce((s, p) => s + p, 0) / cl.positions.length;
        if (curCenter - prevCenter < minMmSpacing) {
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
      const isContiguous =
        sortedNums.length > 1 && last - first === sortedNums.length - 1;
      const label =
        sortedNums.length === 1
          ? String(first)
          : isContiguous
            ? `${first}–${last}`
            : sortedNums.length <= 2
              ? sortedNums.join(",")
              : `${first}–${last}`;
      const avgPos =
        cl.positions.reduce((s, p) => s + p, 0) / cl.positions.length;
      return {
        id: `${dir}-${Math.round(avgPos)}-${first}`,
        dir,
        pos: avgPos + trim * 0, // pos in board coords; trim added at render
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
 * Classifies every piece so its label stays INSIDE its rectangle on the board:
 * - "full": code + dimensions fit inside piece (auto-rotated 90° if tall/narrow)
 * - "code_only": only letter+number (e.g. A1) fits inside piece; full dimensions go in Small pieces table
 */
export function classifyPieceLabels(
  pieces: PlacedPiece[],
  codes: string[],
  dimLabels: string[],
  viewBoxW: number,
  renderedWidthPx: number
): {
  items: PieceRenderInfo[];
  smallPieceIndices: number[];
} {
  const pxPerMm = renderedWidthPx / Math.max(viewBoxW, 1);
  const smallPieceIndices: number[] = [];

  const items: PieceRenderInfo[] = pieces.map((p, idx) => {
    const code = codes[idx] ?? `P${idx + 1}`;
    const dimLbl = dimLabels[idx] ?? `${p.w}×${p.h}`;
    const pxW = p.w * pxPerMm;
    const pxH = p.h * pxPerMm;

    // Try horizontal orientation first
    const neededFullW = Math.max(dimLbl.length * 6.2, code.length * 7) + 6;
    const neededFullH = 26;
    if (pxW >= neededFullW && pxH >= neededFullH) {
      return { pieceIndex: idx, code, mode: "full", rotated: false };
    }

    // Try rotated 90 degrees for tall narrow pieces
    if (pxH >= neededFullW && pxW >= neededFullH) {
      return { pieceIndex: idx, code, mode: "full", rotated: true };
    }

    // Otherwise show only code (A1) inside the piece, and list full dimensions in Small pieces table
    smallPieceIndices.push(idx);
    const rotated = pxH > pxW * 1.25;
    return { pieceIndex: idx, code, mode: "code_only", rotated };
  });

  return { items, smallPieceIndices };
}

/**
 * Finds the single largest unused leftover rectangle to draw as the main Offcut block.
 */
export function findLargestOffcut(leftovers: Rect[]): Rect | null {
  if (leftovers.length === 0) return null;
  return leftovers.reduce((best, cur) =>
    cur.w * cur.h > best.w * best.h ? cur : best
  );
}

/**
 * Returns 1-based cut numbers that border a given piece.
 */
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
