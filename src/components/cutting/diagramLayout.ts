import type { CutLine, PlacedPiece, Rect } from "@/lib/planner";

export interface CutBadgeItem {
  id: string;
  dir: "V" | "H";
  pos: number;
  label: string; // e.g. "1" or "6–12"
  cutNumbers: number[];
  lane: number; // 0, 1, 2... for >= 28px separation
  cuts: CutLine[];
}

export interface SmallPiecePin {
  pieceIndex: number;
  code: string;
  piece: PlacedPiece;
  pinLabel: string;
  pinX: number;
  pinY: number;
}

export type PieceLabelMode = "full" | "code_only" | "pin_outside";

export interface PieceRenderInfo {
  pieceIndex: number;
  code: string;
  mode: PieceLabelMode;
  pin?: SmallPiecePin;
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
  // Include board top-left edge if close, and a strip of the offcut area so it's visible
  const x = Math.max(0, minX - Math.max(40, boardL * 0.02));
  const y = Math.max(0, minY - Math.max(40, boardW * 0.02));
  const rightPad = Math.min(boardL - maxX, Math.max(120, (maxX - minX) * 0.12));
  const bottomPad = Math.min(boardW - maxY, Math.max(120, (maxY - minY) * 0.12));
  const w = Math.max(100, Math.min(boardL - x, maxX - x + rightPad));
  const h = Math.max(100, Math.min(boardW - y, maxY - y + bottomPad));
  return { x, y, w, h };
}

/**
 * Merges identical-position cuts (e.g. "6–12") and staggers any badges that
 * would be closer than minPxSpacing (28px) into extra margin lanes.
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

  // Merge cuts with the same direction and position (within 1mm)
  const merged: Array<{
    dir: "V" | "H";
    pos: number;
    cutNumbers: number[];
    cuts: CutLine[];
  }> = [];

  cuts.forEach((c, idx) => {
    const cutNum = idx + 1;
    const found = merged.find(
      (m) => m.dir === c.dir && Math.abs(m.pos - c.pos) <= 1
    );
    if (found) {
      found.cutNumbers.push(cutNum);
      found.cuts.push(c);
    } else {
      merged.push({
        dir: c.dir,
        pos: c.pos,
        cutNumbers: [cutNum],
        cuts: [c],
      });
    }
  });

  const assignLanes = (items: typeof merged): CutBadgeItem[] => {
    const sorted = items.slice().sort((a, b) => a.pos - b.pos);
    const laneLastPos: number[] = [];
    return sorted.map((item) => {
      const coord = trim + item.pos;
      let lane = 0;
      while (
        lane < laneLastPos.length &&
        coord - laneLastPos[lane] < minMmSpacing
      ) {
        lane++;
      }
      laneLastPos[lane] = coord;
      const first = item.cutNumbers[0];
      const last = item.cutNumbers[item.cutNumbers.length - 1];
      const label =
        item.cutNumbers.length > 1 ? `${first}–${last}` : String(first);
      return {
        id: `${item.dir}-${item.pos}-${first}`,
        dir: item.dir,
        pos: item.pos,
        label,
        cutNumbers: item.cutNumbers,
        lane,
        cuts: item.cuts,
      };
    });
  };

  const vBadges = assignLanes(merged.filter((m) => m.dir === "V"));
  const hBadges = assignLanes(merged.filter((m) => m.dir === "H"));
  return [...vBadges, ...hBadges];
}

/**
 * Classifies every piece as:
 * - "full": dimensions + code fit inside piece without overflow
 * - "code_only": only letter+number (e.g. A1) fits inside piece
 * - "pin_outside": even code does not fit; assigns a non-overlapping pin outside the board
 */
export function classifyPieceLabels(
  pieces: PlacedPiece[],
  codes: string[],
  dimLabels: string[],
  viewBoxW: number,
  viewBoxH: number,
  bounds: { x: number; y: number; w: number; h: number },
  trim: number,
  renderedWidthPx: number
): {
  items: PieceRenderInfo[];
  smallPins: SmallPiecePin[];
} {
  const pxPerMm = renderedWidthPx / Math.max(viewBoxW, 1);
  const smallPins: SmallPiecePin[] = [];
  const items: PieceRenderInfo[] = [];

  // Place pins along the bottom margin (below bounds.y + bounds.h) with >= 28px spacing
  const minPinGapMm = 30 / Math.max(pxPerMm, 0.05);
  const pinRowHeightMm = 28 / Math.max(pxPerMm, 0.05);
  const pinLaneLastX: number[] = [];

  pieces.forEach((p, idx) => {
    const code = codes[idx] ?? `P${idx + 1}`;
    const dimLbl = dimLabels[idx] ?? `${p.w}×${p.h}`;
    const pxW = p.w * pxPerMm;
    const pxH = p.h * pxPerMm;

    // Check if full label (code + dimensions) fits comfortably inside the piece
    const neededFullW = Math.max(dimLbl.length * 6.5, code.length * 7.5) + 8;
    const neededFullH = 28;
    if (pxW >= neededFullW && pxH >= neededFullH) {
      items.push({ pieceIndex: idx, code, mode: "full" });
      return;
    }

    // Check if code-only fits comfortably inside the piece
    const neededCodeW = code.length * 7 + 6;
    const neededCodeH = 14;
    if (pxW >= neededCodeW && pxH >= neededCodeH) {
      items.push({ pieceIndex: idx, code, mode: "code_only" });
      return;
    }

    // Too small: put a pin outside the bottom edge of the visible area
    const targetX = trim + p.x + p.w / 2;
    let lane = 0;
    while (
      lane < pinLaneLastX.length &&
      targetX - pinLaneLastX[lane] < minPinGapMm
    ) {
      lane++;
    }
    const pinX = Math.max(
      bounds.x + 12 / Math.max(pxPerMm, 0.05),
      Math.min(bounds.x + viewBoxW - 12 / Math.max(pxPerMm, 0.05), targetX)
    );
    pinLaneLastX[lane] = pinX;
    const pinY = bounds.y + bounds.h + pinRowHeightMm * (0.75 + lane);

    const pin: SmallPiecePin = {
      pieceIndex: idx,
      code,
      piece: p,
      pinLabel: code,
      pinX,
      pinY,
    };
    smallPins.push(pin);
    items.push({ pieceIndex: idx, code, mode: "pin_outside", pin });
  });

  // Sort smallPins by x so leader lines stay tidy
  void viewBoxH;
  return { items, smallPins };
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
