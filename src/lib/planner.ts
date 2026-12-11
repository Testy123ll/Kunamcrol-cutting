// Guillotine (edge-to-edge) cutting planner.
// All sizes are whole millimetres. Pieces may always be rotated 90 degrees.

export type GrainDirection = "none" | "along_length" | "along_width";
export type OptimizeGoal = "fewest_boards" | "least_waste" | "fewest_cuts";
export type LayoutStyle = "save_material" | "neat_rows";

export interface PlannerPieceInput {
  l: number;
  w: number;
  qty: number;
  label?: string;
  grain?: GrainDirection;
}

export interface StockBoardInput {
  id?: string;
  label?: string;
  boardL: number;
  boardW: number;
  qty: number | null; // null = unlimited
  isOffcut?: boolean;
  offcutId?: string;
}

export interface SavedOffcutRecord {
  id: string;
  board_name: string;
  board_colour: string;
  thickness: string;
  length_mm: number;
  width_mm: number;
  quantity: number;
  is_used?: boolean;
}

export interface PlannerOptions {
  boardL: number;
  boardW: number;
  kerf?: number;
  trim?: number;
  minOffcutMm?: number;
  goal?: OptimizeGoal;
  layoutStyle?: LayoutStyle;
  timeLimitMs?: number;
  stockBoards?: StockBoardInput[];
  pieces: PlannerPieceInput[];
}

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface PlacedPiece extends Rect {
  row: number;
  unitNum?: number;
  pieceCode?: string;
}

export interface CutLine {
  dir: "V" | "H";
  pos: number;
  region: Rect;
}

export interface CutGroup {
  dir: "V" | "H";
  pos: number;
  spanMm: number;
  count: number;
  cutNumbers: number[];
  sampleRegion: Rect;
}

export interface PlannedBoard {
  boardL: number;
  boardW: number;
  UL: number;
  UW: number;
  isOffcut?: boolean;
  offcutId?: string;
  isShortfall?: boolean;
  pieces: PlacedPiece[];
  cuts: CutLine[];
  groupedCuts: CutGroup[];
  leftovers: Rect[];
  offcuts: Rect[];
}

export type PlanResult =
  | { ok: false; errors: string[] }
  | {
      ok: true;
      boards: PlannedBoard[];
      boardL: number;
      boardW: number;
      kerf: number;
      trim: number;
      goal: OptimizeGoal;
      layoutStyle: LayoutStyle;
      saveMaterialBoardsNeeded?: number;
      UL: number;
      UW: number;
      strategy: string;
      totalPieces: number;
      boardsNeeded: number;
      wastePct: number;
      totalCuts: number;
      minBoardsByArea: number;
      usedOffcutIds: string[];
      shortfallBoards: number;
      timedOut: boolean;
    };

interface InternalItem {
  row: number;
  n: number;
  l: number;
  w: number;
  origL: number;
  origW: number;
  grain: GrainDirection;
}

interface InternalBoard {
  boardL: number;
  boardW: number;
  UL: number;
  UW: number;
  isOffcut: boolean;
  offcutId?: string;
  isShortfall: boolean;
  free: Rect[];
  pieces: PlacedPiece[];
  cuts: CutLine[];
}

type SortKey = "area" | "long" | "short" | "length" | "width" | "perimeter" | "diff";
type FitRule = "baf" | "bssf" | "blsf";
type SplitRule = "V" | "H" | "SLAS" | "LLAS";

const SORTS: Record<SortKey, (a: InternalItem, b: InternalItem) => number> = {
  area: (a, b) => b.l * b.w - a.l * a.w,
  long: (a, b) => b.l - a.l || b.w - a.w,
  short: (a, b) => b.w - a.w || b.l - a.l,
  length: (a, b) => b.l - a.l || b.w - a.w,
  width: (a, b) => b.w - a.w || b.l - a.l,
  perimeter: (a, b) => 2 * (b.l + b.w) - 2 * (a.l + a.w) || b.l * b.w - a.l * a.w,
  diff: (a, b) => Math.abs(b.l - b.w) - Math.abs(a.l - a.w) || b.l * b.w - a.l * a.w,
};

const FITS: FitRule[] = ["baf", "bssf", "blsf"];
const SPLITS: SplitRule[] = ["V", "H", "SLAS", "LLAS"];
export const MAX_PIECES = 2000;

function indexToLetter(i: number): string {
  return String.fromCharCode(65 + (i % 26)) + (i >= 26 ? Math.floor(i / 26) : "");
}

function score(rule: FitRule, r: Rect, pw: number, ph: number): [number, number] {
  const dw = r.w - pw;
  const dh = r.h - ph;
  if (rule === "baf") return [r.w * r.h - pw * ph, Math.min(dw, dh)];
  if (rule === "bssf") return [Math.min(dw, dh), Math.max(dw, dh)];
  return [Math.max(dw, dh), Math.min(dw, dh)];
}

const less = (a: [number, number], b: [number, number]) =>
  a[0] !== b[0] ? a[0] < b[0] : a[1] < b[1];

function place(
  board: InternalBoard,
  ri: number,
  it: InternalItem,
  o: number,
  k: number,
  split: SplitRule
) {
  const r = board.free.splice(ri, 1)[0];
  const pw = it.grain === "none" ? (o ? it.w : it.l) : o ? it.origW : it.origL;
  const ph = it.grain === "none" ? (o ? it.l : it.w) : o ? it.origL : it.origW;
  const letter = indexToLetter(it.row);
  board.pieces.push({
    x: r.x,
    y: r.y,
    w: pw,
    h: ph,
    row: it.row,
    unitNum: it.n + 1,
    pieceCode: `${letter}${it.n + 1}`,
  });
  const rw = r.w - pw;
  const rh = r.h - ph;
  let sp: "V" | "H" | SplitRule = split;
  if (sp === "SLAS") sp = rw <= rh ? "H" : "V";
  else if (sp === "LLAS") sp = rw <= rh ? "V" : "H";
  const add = (x: number, y: number, w: number, h: number) => {
    if (w > 0 && h > 0) board.free.push({ x, y, w, h });
  };
  if (sp === "V") {
    if (rw > 0) {
      board.cuts.push({ dir: "V", pos: r.x + pw, region: { x: r.x, y: r.y, w: r.w, h: r.h } });
      add(r.x + pw + k, r.y, rw - k, r.h);
    }
    if (rh > 0) {
      board.cuts.push({ dir: "H", pos: r.y + ph, region: { x: r.x, y: r.y, w: pw, h: r.h } });
      add(r.x, r.y + ph + k, pw, rh - k);
    }
  } else {
    if (rh > 0) {
      board.cuts.push({ dir: "H", pos: r.y + ph, region: { x: r.x, y: r.y, w: r.w, h: r.h } });
      add(r.x, r.y + ph + k, r.w, rh - k);
    }
    if (rw > 0) {
      board.cuts.push({ dir: "V", pos: r.x + pw, region: { x: r.x, y: r.y, w: r.w, h: ph } });
      add(r.x + pw + k, r.y, rw - k, ph);
    }
  }
}

function itemFitsDims(it: InternalItem, UL: number, UW: number): boolean {
  if (it.grain === "along_length") return it.origL <= UL && it.origW <= UW;
  if (it.grain === "along_width") return it.origW <= UL && it.origL <= UW;
  return (it.l <= UL && it.w <= UW) || (it.w <= UL && it.l <= UW);
}

interface StockSlot {
  boardL: number;
  boardW: number;
  UL: number;
  UW: number;
  remaining: number | null; // null = unlimited
  isOffcut: boolean;
  offcutId?: string;
}

function pack(
  items: InternalItem[],
  stockSlots: StockSlot[],
  trim: number,
  k: number,
  sortKey: SortKey,
  fit: FitRule,
  split: SplitRule,
  preferSmallestFitting: boolean
): InternalBoard[] {
  const sorted = items.slice().sort((a, b) => SORTS[sortKey](a, b) || a.row - b.row || a.n - b.n);
  const boards: InternalBoard[] = [];
  const slots = stockSlots.map((s) => ({ ...s }));

  const best1 = (r: Rect, it: InternalItem) => {
    let bo: { o: number; s: [number, number] } | null = null;
    const orientations =
      it.grain === "along_length" ? [0] : it.grain === "along_width" ? [1] : [0, 1];
    for (const o of orientations) {
      if (it.grain === "none" && o && it.l === it.w) continue;
      const pw = it.grain === "none" ? (o ? it.w : it.l) : o ? it.origW : it.origL;
      const ph = it.grain === "none" ? (o ? it.l : it.w) : o ? it.origL : it.origW;
      if (pw > r.w || ph > r.h) continue;
      const s = score(fit, r, pw, ph);
      if (!bo || less(s, bo.s)) bo = { o, s };
    }
    return bo;
  };

  for (let idx = 0; idx < sorted.length; idx++) {
    const it = sorted[idx];
    let best: { b: number; i: number; o: number; s: [number, number] } | null = null;
    for (let b = 0; b < boards.length; b++) {
      const fr = boards[b].free;
      for (let i = 0; i < fr.length; i++) {
        const c = best1(fr[i], it);
        if (c && (!best || less(c.s, best.s))) best = { b, i, o: c.o, s: c.s };
      }
    }

    if (!best) {
      // Pick next stock slot:
      // 1) Any available offcut that fits this item (smallest fitting offcut first)
      // 2) Available full boards: if preferSmallestFitting, pick smallest slot that fits all remaining unplaced items if possible, else largest fitting slot.
      const remainingItems = sorted.slice(idx);
      const remainingArea = remainingItems.reduce((sum, x) => sum + x.l * x.w, 0);

      let chosenSlot: StockSlot | null = null;
      const offcutCandidates = slots
        .filter((s) => s.isOffcut && (s.remaining === null || s.remaining > 0) && itemFitsDims(it, s.UL, s.UW))
        .sort((a, b) => a.UL * a.UW - b.UL * b.UW);

      if (offcutCandidates.length > 0) {
        chosenSlot = offcutCandidates[0];
      } else {
        const fullCandidates = slots.filter(
          (s) => !s.isOffcut && (s.remaining === null || s.remaining > 0) && itemFitsDims(it, s.UL, s.UW)
        );
        if (fullCandidates.length > 0) {
          if (preferSmallestFitting) {
            const fitsAllRest = fullCandidates
              .filter(
                (s) =>
                  s.UL * s.UW >= remainingArea &&
                  remainingItems.every((ri) => itemFitsDims(ri, s.UL, s.UW))
              )
              .sort((a, b) => a.UL * a.UW - b.UL * b.UW);
            chosenSlot =
              fitsAllRest[0] ??
              fullCandidates.sort((a, b) => b.UL * b.UW - a.UL * a.UW)[0];
          } else {
            chosenSlot = fullCandidates.sort((a, b) => b.UL * b.UW - a.UL * a.UW)[0];
          }
        }
      }

      let isShortfall = false;
      if (!chosenSlot) {
        // Customer's finite stock ran out: use largest stock definition as shortfall board
        const fallback = slots
          .filter((s) => itemFitsDims(it, s.UL, s.UW))
          .sort((a, b) => b.UL * b.UW - a.UL * a.UW)[0] ?? {
          boardL: stockSlots[0].boardL,
          boardW: stockSlots[0].boardW,
          UL: Math.max(stockSlots[0].boardL - 2 * trim, 1),
          UW: Math.max(stockSlots[0].boardW - 2 * trim, 1),
          remaining: null,
          isOffcut: false,
        };
        chosenSlot = fallback;
        isShortfall = true;
      } else if (chosenSlot.remaining !== null) {
        chosenSlot.remaining -= 1;
      }

      const nb: InternalBoard = {
        boardL: chosenSlot.boardL,
        boardW: chosenSlot.boardW,
        UL: chosenSlot.UL,
        UW: chosenSlot.UW,
        isOffcut: chosenSlot.isOffcut,
        offcutId: chosenSlot.offcutId,
        isShortfall,
        free: [{ x: 0, y: 0, w: chosenSlot.UL, h: chosenSlot.UW }],
        pieces: [],
        cuts: [],
      };
      boards.push(nb);
      const c = best1(nb.free[0], it)!;
      best = { b: boards.length - 1, i: 0, o: c.o, s: c.s };
    }
    place(boards[best.b], best.i, it, best.o, k, split);
  }
  return boards;
}

function packNeatRows(
  items: InternalItem[],
  stockSlots: StockSlot[],
  trim: number,
  k: number
): InternalBoard[] {
  const slots = stockSlots.map((s) => ({ ...s }));
  // Group by piece row (or size), big pieces first, small pieces grouped together at the end
  const sorted = items.slice().sort((a, b) => {
    const areaDiff = b.l * b.w - a.l * a.w;
    if (areaDiff !== 0) return areaDiff;
    if (b.l !== a.l) return b.l - a.l;
    return a.row - b.row;
  });

  interface NeatBoard {
    boardL: number;
    boardW: number;
    UL: number;
    UW: number;
    isOffcut: boolean;
    offcutId?: string;
    isShortfall: boolean;
    curY: number;
    shelfY: number;
    shelfH: number;
    shelfX: number;
    shelfRow: number;
    shelfStarted: boolean;
    pieces: PlacedPiece[];
    cuts: CutLine[];
    free: Rect[];
  }

  const boards: NeatBoard[] = [];

  const openBoard = (it: InternalItem): NeatBoard => {
    let chosenSlot: StockSlot | null = null;
    const offcutCandidates = slots
      .filter((s) => s.isOffcut && (s.remaining === null || s.remaining > 0) && itemFitsDims(it, s.UL, s.UW))
      .sort((a, b) => a.UL * a.UW - b.UL * b.UW);
    if (offcutCandidates.length > 0) {
      chosenSlot = offcutCandidates[0];
    } else {
      const fullCandidates = slots
        .filter((s) => !s.isOffcut && (s.remaining === null || s.remaining > 0) && itemFitsDims(it, s.UL, s.UW))
        .sort((a, b) => b.UL * b.UW - a.UL * a.UW);
      if (fullCandidates.length > 0) chosenSlot = fullCandidates[0];
    }

    let isShortfall = false;
    if (!chosenSlot) {
      chosenSlot = slots
        .filter((s) => itemFitsDims(it, s.UL, s.UW))
        .sort((a, b) => b.UL * b.UW - a.UL * a.UW)[0] ?? {
        boardL: stockSlots[0].boardL,
        boardW: stockSlots[0].boardW,
        UL: Math.max(stockSlots[0].boardL - 2 * trim, 1),
        UW: Math.max(stockSlots[0].boardW - 2 * trim, 1),
        remaining: null,
        isOffcut: false,
      };
      isShortfall = true;
    } else if (chosenSlot.remaining !== null) {
      chosenSlot.remaining -= 1;
    }

    const nb: NeatBoard = {
      boardL: chosenSlot.boardL,
      boardW: chosenSlot.boardW,
      UL: chosenSlot.UL,
      UW: chosenSlot.UW,
      isOffcut: Boolean(chosenSlot.isOffcut),
      offcutId: chosenSlot.offcutId,
      isShortfall,
      curY: 0,
      shelfY: 0,
      shelfH: 0,
      shelfX: 0,
      shelfRow: -1,
      shelfStarted: false,
      pieces: [],
      cuts: [],
      free: [],
    };
    boards.push(nb);
    return nb;
  };

  const closeShelf = (b: NeatBoard) => {
    if (!b.shelfStarted) return;
    if (b.UL - b.shelfX > 0) {
      b.free.push({ x: b.shelfX, y: b.shelfY, w: b.UL - b.shelfX, h: b.shelfH });
    }
    b.curY = b.shelfY + b.shelfH + k;
    b.shelfStarted = false;
  };

  const pickDims = (it: InternalItem, maxW: number, maxH: number): [number, number] | null => {
    const opts: [number, number][] =
      it.grain === "along_length"
        ? [[it.origL, it.origW]]
        : it.grain === "along_width"
          ? [[it.origW, it.origL]]
          : [
              [it.l, it.w],
              [it.w, it.l],
            ];
    // Prefer orientation that minimizes shelf height (keeps rows neat & fits more across)
    const fitting = opts.filter(([pw, ph]) => pw <= maxW && ph <= maxH);
    if (fitting.length === 0) return null;
    fitting.sort((a, b) => a[1] - b[1] || b[0] - a[0]);
    return fitting[0];
  };

  for (const it of sorted) {
    let placed = false;
    // Try current board's open shelf if same size/row
    for (const b of boards) {
      if (b.shelfStarted && b.shelfRow === it.row) {
        const dims = pickDims(it, b.UL - b.shelfX, b.shelfH);
        if (dims && dims[1] === b.shelfH) {
          const [pw, ph] = dims;
          const letter = indexToLetter(it.row);
          b.pieces.push({
            x: b.shelfX,
            y: b.shelfY,
            w: pw,
            h: ph,
            row: it.row,
            unitNum: it.n + 1,
            pieceCode: `${letter}${it.n + 1}`,
          });
          const remW = b.UL - (b.shelfX + pw);
          if (remW > 0) {
            b.cuts.push({
              dir: "V",
              pos: b.shelfX + pw,
              region: { x: b.shelfX, y: b.shelfY, w: b.UL - b.shelfX, h: b.shelfH },
            });
          }
          b.shelfX += pw + k;
          placed = true;
          break;
        }
      }
    }
    if (placed) continue;

    // Try opening a new shelf on an existing board
    for (const b of boards) {
      const nextY = b.shelfStarted ? b.shelfY + b.shelfH + k : b.curY;
      const remH = b.UW - nextY;
      if (remH <= 0) continue;
      const dims = pickDims(it, b.UL, remH);
      if (dims) {
        closeShelf(b);
        const [pw, ph] = dims;
        b.shelfY = b.curY;
        b.shelfH = ph;
        b.shelfX = 0;
        b.shelfRow = it.row;
        b.shelfStarted = true;
        // Horizontal cut separating this shelf from the remainder below
        if (b.UW - (b.shelfY + ph) > 0) {
          b.cuts.push({
            dir: "H",
            pos: b.shelfY + ph,
            region: { x: 0, y: b.shelfY, w: b.UL, h: b.UW - b.shelfY },
          });
        }
        const letter = indexToLetter(it.row);
        b.pieces.push({
          x: 0,
          y: b.shelfY,
          w: pw,
          h: ph,
          row: it.row,
          unitNum: it.n + 1,
          pieceCode: `${letter}${it.n + 1}`,
        });
        if (b.UL - pw > 0) {
          b.cuts.push({
            dir: "V",
            pos: pw,
            region: { x: 0, y: b.shelfY, w: b.UL, h: ph },
          });
        }
        b.shelfX = pw + k;
        placed = true;
        break;
      }
    }
    if (placed) continue;

    // Open a new board
    const nb = openBoard(it);
    const dims = pickDims(it, nb.UL, nb.UW)!;
    const [pw, ph] = dims;
    nb.shelfY = 0;
    nb.shelfH = ph;
    nb.shelfX = 0;
    nb.shelfRow = it.row;
    nb.shelfStarted = true;
    if (nb.UW - ph > 0) {
      nb.cuts.push({
        dir: "H",
        pos: ph,
        region: { x: 0, y: 0, w: nb.UL, h: nb.UW },
      });
    }
    const letter = indexToLetter(it.row);
    nb.pieces.push({
      x: 0,
      y: 0,
      w: pw,
      h: ph,
      row: it.row,
      unitNum: it.n + 1,
      pieceCode: `${letter}${it.n + 1}`,
    });
    if (nb.UL - pw > 0) {
      nb.cuts.push({
        dir: "V",
        pos: pw,
        region: { x: 0, y: 0, w: nb.UL, h: ph },
      });
    }
    nb.shelfX = pw + k;
  }

  return boards.map((b) => {
    closeShelf(b);
    if (b.UW - b.curY > 0) {
      b.free.push({ x: 0, y: b.curY, w: b.UL, h: b.UW - b.curY });
    }
    return {
      boardL: b.boardL,
      boardW: b.boardW,
      UL: b.UL,
      UW: b.UW,
      isOffcut: b.isOffcut,
      offcutId: b.offcutId,
      isShortfall: b.isShortfall,
      free: b.free,
      pieces: b.pieces,
      cuts: b.cuts,
    };
  });
}

export function groupIdenticalCuts(cuts: CutLine[]): CutGroup[] {
  const map = new Map<string, CutGroup>();
  cuts.forEach((c, idx) => {
    const spanMm = c.dir === "V" ? c.region.h : c.region.w;
    const key = `${c.dir}|${c.pos}|${spanMm}`;
    const existing = map.get(key);
    if (existing) {
      existing.count += 1;
      existing.cutNumbers.push(idx + 1);
    } else {
      map.set(key, {
        dir: c.dir,
        pos: c.pos,
        spanMm,
        count: 1,
        cutNumbers: [idx + 1],
        sampleRegion: c.region,
      });
    }
  });
  return Array.from(map.values()).sort((a, b) => {
    if (b.count !== a.count) return b.count - a.count;
    return a.cutNumbers[0] - b.cutNumbers[0];
  });
}

function cmp(a: number[], b: number[]): number {
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i] - b[i];
  return 0;
}

export function filterMatchingOffcuts(
  offcuts: SavedOffcutRecord[],
  boardName: string,
  boardColour: string,
  thickness: string
): SavedOffcutRecord[] {
  const norm = (s: string) => s.trim().toLowerCase();
  return offcuts.filter(
    (o) =>
      !o.is_used &&
      o.quantity > 0 &&
      norm(o.board_name) === norm(boardName) &&
      norm(o.board_colour) === norm(boardColour) &&
      norm(o.thickness) === norm(thickness)
  );
}

export function plan(opts: PlannerOptions): PlanResult {
  const t0 = typeof performance !== "undefined" ? performance.now() : Date.now();
  const timeLimitMs = opts.timeLimitMs ?? 2600;
  const goal: OptimizeGoal = opts.goal ?? "fewest_boards";
  const layoutStyle: LayoutStyle = opts.layoutStyle ?? "save_material";
  const errors: string[] = [];
  const pos = (n: number) => Number.isInteger(n) && n > 0;
  const { boardL, boardW } = opts;
  const kerf = opts.kerf === undefined ? 3 : opts.kerf;
  const trim = opts.trim === undefined ? 0 : opts.trim;
  const minOffcutMm = opts.minOffcutMm === undefined ? 100 : opts.minOffcutMm;

  const rawStock: StockBoardInput[] =
    opts.stockBoards && opts.stockBoards.length > 0
      ? opts.stockBoards
      : [{ boardL, boardW, qty: null }];

  for (let si = 0; si < rawStock.length; si++) {
    const sb = rawStock[si];
    if (!pos(sb.boardL) || !pos(sb.boardW)) {
      errors.push(`Board ${si + 1} length and width must be whole numbers above zero.`);
    }
  }
  if (!Number.isInteger(kerf) || kerf < 0) {
    errors.push("Saw cut width must be zero or more.");
  }
  if (!Number.isInteger(trim) || trim < 0) {
    errors.push("Trim must be zero or more.");
  }
  if (!Number.isInteger(minOffcutMm) || minOffcutMm < 0) {
    errors.push("Minimum usable offcut size must be zero or more.");
  }

  const pieces = opts.pieces || [];
  if (!pieces.length) errors.push("Add at least one piece.");

  const stockSlots: StockSlot[] = rawStock.map((sb) => ({
    boardL: sb.boardL,
    boardW: sb.boardW,
    UL: sb.boardL - 2 * trim,
    UW: sb.boardW - 2 * trim,
    remaining: sb.qty,
    isOffcut: Boolean(sb.isOffcut),
    offcutId: sb.offcutId,
  }));

  if (!errors.length && stockSlots.some((s) => s.UL <= 0 || s.UW <= 0)) {
    errors.push("Trim is larger than one of the boards.");
  }

  const maxBoardDim = stockSlots.reduce((m, s) => Math.max(m, s.boardL, s.boardW), 0);

  let total = 0;
  pieces.forEach((p, i) => {
    if (!pos(p.l) || !pos(p.w) || !pos(p.qty)) {
      errors.push(`Piece ${i + 1}: length, width and quantity must be whole numbers above zero.`);
      return;
    }
    total += p.qty;
    const grain = p.grain ?? "none";
    const rowName = p.label ? `${p.label} (Piece ${i + 1})` : `Piece ${i + 1}`;
    if (!errors.length) {
      const fitsAny = stockSlots.some((s) => {
        if (grain === "along_length") return p.l <= s.UL && p.w <= s.UW;
        if (grain === "along_width") return p.w <= s.UL && p.l <= s.UW;
        return (p.l <= s.UL && p.w <= s.UW) || (p.w <= s.UL && p.l <= s.UW);
      });
      if (!fitsAny) {
        errors.push(
          `${rowName} (${p.l} × ${p.w} mm) is larger than the board. The largest board in your list is ${maxBoardDim} mm.`
        );
      }
    }
  });
  if (total > MAX_PIECES) errors.push(`Too many pieces (the limit is ${MAX_PIECES}).`);
  if (errors.length) return { ok: false, errors };

  const items: InternalItem[] = [];
  pieces.forEach((p, row) => {
    const grain = p.grain ?? "none";
    for (let n = 0; n < p.qty; n++) {
      items.push({
        row,
        n,
        l: Math.max(p.l, p.w),
        w: Math.min(p.l, p.w),
        origL: p.l,
        origW: p.w,
        grain,
      });
    }
  });

  const used = items.reduce((a, it) => a + it.l * it.w, 0);
  const sortKeys: SortKey[] =
    items.length > 150
      ? ["area", "long", "perimeter"]
      : (Object.keys(SORTS) as SortKey[]);
  const fitModes: FitRule[] = items.length > 150 ? ["bssf", "baf"] : FITS;
  const splitModes: SplitRule[] = items.length > 150 ? ["SLAS", "LLAS"] : SPLITS;
  const multiSizeOptions = rawStock.length > 1 ? [true, false] : [false];

  let best: { key: number[]; boards: InternalBoard[]; strategy: string } | null = null;
  let idx = 0;
  let timedOut = false;

  outer: for (const preferSmall of multiSizeOptions) {
    for (const s of sortKeys) {
      for (const f of fitModes) {
        for (const sp of splitModes) {
          if (best) {
            const now = typeof performance !== "undefined" ? performance.now() : Date.now();
            if (now - t0 > timeLimitMs) {
              timedOut = true;
              break outer;
            }
          }
          const boards = pack(items, stockSlots, trim, kerf, s, f, sp, preferSmall);
          let maxFree = 0;
          let cuts = 0;
          let totalBoardArea = 0;
          let shortfallCnt = 0;
          boards.forEach((b) => {
            totalBoardArea += b.boardL * b.boardW;
            cuts += b.cuts.length;
            if (b.isShortfall) shortfallCnt += 1;
            b.free.forEach((r) => {
              maxFree = Math.max(maxFree, r.w * r.h);
            });
          });
          const wasteArea = totalBoardArea - used;
          const key =
            goal === "least_waste"
              ? [shortfallCnt, wasteArea, boards.length, cuts, idx++]
              : goal === "fewest_cuts"
                ? [shortfallCnt, cuts, boards.length, wasteArea, idx++]
                : [shortfallCnt, boards.length, wasteArea, cuts, -maxFree, idx++];

          if (!best || cmp(key, best.key) < 0) {
            best = { key, boards, strategy: `${s}/${f}/${sp}` };
          }
        }
      }
    }
  }

  const chosen = best!;
  const saveMaterialBoardsNeeded = chosen.boards.length;
  const finalBoards =
    layoutStyle === "neat_rows"
      ? packNeatRows(items, stockSlots, trim, kerf)
      : chosen.boards;
  const finalStrategy =
    layoutStyle === "neat_rows" ? "neat_rows" : chosen.strategy;

  const boards: PlannedBoard[] = finalBoards.map((b) => ({
    boardL: b.boardL,
    boardW: b.boardW,
    UL: b.UL,
    UW: b.UW,
    isOffcut: b.isOffcut,
    offcutId: b.offcutId,
    isShortfall: b.isShortfall,
    pieces: b.pieces,
    cuts: b.cuts,
    groupedCuts: groupIdenticalCuts(b.cuts),
    leftovers: b.free,
    offcuts: b.free.filter((r) => Math.min(r.w, r.h) >= minOffcutMm),
  }));

  const totalArea = boards.reduce((sum, b) => sum + b.boardL * b.boardW, 0);
  const usedOffcutIds = boards
    .filter((b) => b.isOffcut && b.offcutId)
    .map((b) => b.offcutId as string);
  const shortfallBoards = boards.filter((b) => b.isShortfall).length;

  const primaryL = boards[0]?.boardL ?? rawStock[0].boardL;
  const primaryW = boards[0]?.boardW ?? rawStock[0].boardW;
  const UL = primaryL - 2 * trim;
  const UW = primaryW - 2 * trim;

  return {
    ok: true,
    boards,
    boardL: primaryL,
    boardW: primaryW,
    kerf,
    trim,
    goal,
    layoutStyle,
    saveMaterialBoardsNeeded:
      layoutStyle === "neat_rows" ? saveMaterialBoardsNeeded : undefined,
    UL,
    UW,
    strategy: finalStrategy,
    totalPieces: items.length,
    boardsNeeded: boards.length,
    wastePct: Math.round((1 - used / totalArea) * 1000) / 10,
    totalCuts: boards.reduce((a, b) => a + b.cuts.length, 0),
    minBoardsByArea: Math.ceil(used / (UL * UW)),
    usedOffcutIds,
    shortfallBoards,
    timedOut,
  };
}

export function check(res: Extract<PlanResult, { ok: true }>, opts: PlannerOptions): string[] {
  const bad: string[] = [];
  const k = res.kerf;
  const want: Record<string, number> = {};
  opts.pieces.forEach((p, row) => {
    const key = `${row}:${Math.max(p.l, p.w)}x${Math.min(p.l, p.w)}`;
    want[key] = (want[key] || 0) + p.qty;
  });
  const got: Record<string, number> = {};

  res.boards.forEach((b, bi) => {
    const bUL = b.UL ?? res.UL;
    const bUW = b.UW ?? res.UW;
    b.pieces.forEach((p) => {
      const key = `${p.row}:${Math.max(p.w, p.h)}x${Math.min(p.w, p.h)}`;
      got[key] = (got[key] || 0) + 1;
      if (p.x < 0 || p.y < 0 || p.x + p.w > bUL || p.y + p.h > bUW) {
        bad.push(`board ${bi}: piece outside board`);
      }
    });
    for (let i = 0; i < b.pieces.length; i++) {
      for (let j = i + 1; j < b.pieces.length; j++) {
        const a = b.pieces[i];
        const c = b.pieces[j];
        const sepX = a.x + a.w + k <= c.x || c.x + c.w + k <= a.x;
        const sepY = a.y + a.h + k <= c.y || c.y + c.h + k <= a.y;
        if (!sepX && !sepY) {
          bad.push(`board ${bi}: pieces overlap or are closer than the saw cut`);
        }
      }
    }
    b.cuts.forEach((c) => {
      const w = Math.max(k, 0);
      b.pieces.forEach((p) => {
        if (c.dir === "V") {
          if (
            p.x < c.pos + w &&
            p.x + p.w > c.pos &&
            p.y < c.region.y + c.region.h &&
            p.y + p.h > c.region.y
          ) {
            bad.push(`board ${bi}: a cut runs through a piece`);
          }
        } else if (
          p.y < c.pos + w &&
          p.y + p.h > c.pos &&
          p.x < c.region.x + c.region.w &&
          p.x + p.w > c.region.x
        ) {
          bad.push(`board ${bi}: a cut runs through a piece`);
        }
      });
    });
    b.leftovers.forEach((r) =>
      b.pieces.forEach((p) => {
        if (r.x < p.x + p.w && r.x + r.w > p.x && r.y < p.y + p.h && r.y + r.h > p.y) {
          bad.push(`board ${bi}: leftover overlaps a piece`);
        }
      })
    );
  });

  Object.keys(want).forEach((key) => {
    if (want[key] !== got[key]) bad.push(`piece count wrong for ${key}`);
  });
  Object.keys(got).forEach((key) => {
    if (!want[key]) bad.push(`unexpected piece ${key}`);
  });
  return bad;
}

export interface BoardLayoutGroup<T> {
  signature: string;
  boardNumbers: number[];
  count: number;
  representative: T;
}

export function groupBoardsByLayout<
  T extends { placements?: PlacedPiece[]; pieces?: PlacedPiece[]; cuts: CutLine[] }
>(boards: T[]): BoardLayoutGroup<T>[] {
  const groups = new Map<string, BoardLayoutGroup<T>>();
  boards.forEach((b, idx) => {
    const items = (b.placements ?? b.pieces ?? []).map(
      (p) => `${p.row}:${p.x},${p.y},${p.w},${p.h}`
    );
    const cutsSig = b.cuts.map((c) => `${c.dir}:${c.pos}`).join("|");
    const sig = `${items.join(";")}#${cutsSig}`;
    const existing = groups.get(sig);
    if (existing) {
      existing.boardNumbers.push(idx + 1);
      existing.count += 1;
    } else {
      groups.set(sig, {
        signature: sig,
        boardNumbers: [idx + 1],
        count: 1,
        representative: b,
      });
    }
  });
  return Array.from(groups.values());
}
