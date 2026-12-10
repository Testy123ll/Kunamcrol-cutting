// Guillotine (edge-to-edge) cutting planner ported from docs/reference/cutting-planner-prototype.html.
// All sizes are whole millimetres. Behaviour is preserved verbatim.

export type GrainDirection = "none" | "along_length" | "along_width";

export interface PlannerPieceInput {
  l: number;
  w: number;
  qty: number;
  grain?: GrainDirection;
}

export interface PlannerOptions {
  boardL: number;
  boardW: number;
  kerf?: number;
  trim?: number;
  minOffcutMm?: number;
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
}

export interface CutLine {
  dir: "V" | "H";
  pos: number;
  region: Rect;
}

export interface PlannedBoard {
  pieces: PlacedPiece[];
  cuts: CutLine[];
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
      UL: number;
      UW: number;
      strategy: string;
      totalPieces: number;
      boardsNeeded: number;
      wastePct: number;
      totalCuts: number;
      minBoardsByArea: number;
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
  board.pieces.push({ x: r.x, y: r.y, w: pw, h: ph, row: it.row });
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

function pack(
  items: InternalItem[],
  UL: number,
  UW: number,
  k: number,
  sortKey: SortKey,
  fit: FitRule,
  split: SplitRule
): InternalBoard[] {
  const sorted = items.slice().sort((a, b) => SORTS[sortKey](a, b) || a.row - b.row || a.n - b.n);
  const boards: InternalBoard[] = [];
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

  for (const it of sorted) {
    let best: { b: number; i: number; o: number; s: [number, number] } | null = null;
    for (let b = 0; b < boards.length; b++) {
      const fr = boards[b].free;
      for (let i = 0; i < fr.length; i++) {
        const c = best1(fr[i], it);
        if (c && (!best || less(c.s, best.s))) best = { b, i, o: c.o, s: c.s };
      }
    }
    if (!best) {
      const nb: InternalBoard = { free: [{ x: 0, y: 0, w: UL, h: UW }], pieces: [], cuts: [] };
      boards.push(nb);
      const c = best1(nb.free[0], it)!;
      best = { b: boards.length - 1, i: 0, o: c.o, s: c.s };
    }
    place(boards[best.b], best.i, it, best.o, k, split);
  }
  return boards;
}

function cmp(a: number[], b: number[]): number {
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i] - b[i];
  return 0;
}

export function plan(opts: PlannerOptions): PlanResult {
  const errors: string[] = [];
  const pos = (n: number) => Number.isInteger(n) && n > 0;
  const { boardL, boardW } = opts;
  const kerf = opts.kerf === undefined ? 3 : opts.kerf;
  const trim = opts.trim === undefined ? 0 : opts.trim;
  const minOffcutMm = opts.minOffcutMm === undefined ? 100 : opts.minOffcutMm;

  if (!pos(boardL) || !pos(boardW)) {
    errors.push("Board length and width must be whole numbers above zero.");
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
  const UL = boardL - 2 * trim;
  const UW = boardW - 2 * trim;
  if (!errors.length && (UL <= 0 || UW <= 0)) errors.push("Trim is larger than the board.");

  let total = 0;
  pieces.forEach((p, i) => {
    if (!pos(p.l) || !pos(p.w) || !pos(p.qty)) {
      errors.push(`Piece ${i + 1}: length, width and quantity must be whole numbers above zero.`);
      return;
    }
    total += p.qty;
    const grain = p.grain ?? "none";
    if (!errors.length) {
      if (grain === "along_length" && !(p.l <= UL && p.w <= UW)) {
        errors.push(`Piece ${i + 1} (${p.l} × ${p.w} mm) cannot fit along board length with grain locked.`);
      } else if (grain === "along_width" && !(p.w <= UL && p.l <= UW)) {
        errors.push(`Piece ${i + 1} (${p.l} × ${p.w} mm) cannot fit along board width with grain locked.`);
      } else if (grain === "none" && !((p.l <= UL && p.w <= UW) || (p.w <= UL && p.l <= UW))) {
        errors.push(`Piece ${i + 1} (${p.l} × ${p.w} mm) is larger than the board.`);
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

  let best: { key: number[]; boards: InternalBoard[]; strategy: string } | null = null;
  let idx = 0;
  for (const s of Object.keys(SORTS) as SortKey[]) {
    for (const f of FITS) {
      for (const sp of SPLITS) {
        const boards = pack(items, UL, UW, kerf, s, f, sp);
        let maxFree = 0;
        let cuts = 0;
        boards.forEach((b) => {
          cuts += b.cuts.length;
          b.free.forEach((r) => {
            maxFree = Math.max(maxFree, r.w * r.h);
          });
        });
        const key = [boards.length, -maxFree, cuts, idx++];
        if (!best || cmp(key, best.key) < 0) {
          best = { key, boards, strategy: `${s}/${f}/${sp}` };
        }
      }
    }
  }

  const chosen = best!;
  const boards: PlannedBoard[] = chosen.boards.map((b) => ({
    pieces: b.pieces,
    cuts: b.cuts,
    leftovers: b.free,
    offcuts: b.free.filter((r) => Math.min(r.w, r.h) >= minOffcutMm),
  }));
  const used = items.reduce((a, it) => a + it.l * it.w, 0);
  const totalArea = boards.length * boardL * boardW;

  return {
    ok: true,
    boards,
    boardL,
    boardW,
    kerf,
    trim,
    UL,
    UW,
    strategy: chosen.strategy,
    totalPieces: items.length,
    boardsNeeded: boards.length,
    wastePct: Math.round((1 - used / totalArea) * 1000) / 10,
    totalCuts: boards.reduce((a, b) => a + b.cuts.length, 0),
    minBoardsByArea: Math.ceil(used / (UL * UW)),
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
    b.pieces.forEach((p) => {
      const key = `${p.row}:${Math.max(p.w, p.h)}x${Math.min(p.w, p.h)}`;
      got[key] = (got[key] || 0) + 1;
      if (p.x < 0 || p.y < 0 || p.x + p.w > res.UL || p.y + p.h > res.UW) {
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
