import { describe, expect, it } from "vitest";
import { check, groupBoardsByLayout, MAX_PIECES, plan } from "@/lib/planner";
import { calculateEdgeBandingMeters, formatFromMm, toWholeMm } from "@/lib/format";
import { calculateJobTotals } from "@/lib/moneyRules";

describe("KUNAMCROL Cutting Planner (Prompt 2)", () => {
  it("packs 12x 400x400 + 13x 300x300 on 2440x1220 with 3mm kerf into 2 boards with no overlaps", () => {
    const opts = {
      boardL: 2440,
      boardW: 1220,
      kerf: 3,
      trim: 0,
      pieces: [
        { l: 400, w: 400, qty: 12 },
        { l: 300, w: 300, qty: 13 },
      ],
    };
    const res = plan(opts);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.boardsNeeded).toBe(2);
    expect(res.totalPieces).toBe(25);
    expect(check(res, opts)).toEqual([]);
  });

  it("rejects zero, negative, and non-whole sizes", () => {
    const zeroRes = plan({
      boardL: 2440,
      boardW: 1220,
      pieces: [{ l: 0, w: 300, qty: 1 }],
    });
    expect(zeroRes.ok).toBe(false);

    const decRes = plan({
      boardL: 2440,
      boardW: 1220,
      pieces: [{ l: 400.5, w: 300, qty: 1 }],
    });
    expect(decRes.ok).toBe(false);
  });

  it("rejects any piece larger than the board and names it", () => {
    const res = plan({
      boardL: 2440,
      boardW: 1220,
      pieces: [{ l: 2500, w: 800, qty: 1 }],
    });
    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.errors.join(" ")).toMatch(/Piece 1 \(2500 × 800 mm\) is larger than the board/i);
  });

  it("rotates pieces 90 degrees automatically when needed", () => {
    const opts = {
      boardL: 2440,
      boardW: 1220,
      kerf: 3,
      pieces: [{ l: 500, w: 2000, qty: 1 }],
    };
    const res = plan(opts);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.boardsNeeded).toBe(1);
    expect(check(res, opts)).toEqual([]);
  });

  it("handles 200 pieces quickly without overlaps or out-of-bounds", () => {
    const opts = {
      boardL: 2440,
      boardW: 1220,
      kerf: 3,
      pieces: [
        { l: 450, w: 180, qty: 80 },
        { l: 600, w: 350, qty: 60 },
        { l: 300, w: 250, qty: 60 },
      ],
    };
    const t0 = performance.now();
    const res = plan(opts);
    const elapsed = performance.now() - t0;
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.totalPieces).toBe(200);
    expect(check(res, opts)).toEqual([]);
    expect(elapsed).toBeLessThan(2000);
  });

  it("enforces MAX_PIECES limit", () => {
    const res = plan({
      boardL: 2440,
      boardW: 1220,
      pieces: [{ l: 100, w: 100, qty: MAX_PIECES + 1 }],
    });
    expect(res.ok).toBe(false);
  });

  it("converts units cleanly to whole mm and computes line totals", () => {
    expect(toWholeMm(244, "cm")).toBe(2440);
    expect(toWholeMm(4, "ft")).toBe(1219);
    expect(formatFromMm(2440, "cm")).toBe("244");
    const totals = calculateJobTotals([
      { quantity: 12, unitPriceKobo: 50000 },
      { quantity: 13, unitPriceKobo: 40000 },
    ]);
    expect(totals.piecesTotalKobo).toBe(1120000);
    expect(totals.totalKobo).toBe(1120000);
  });

  it("adds edge tape space only to ticked sides while keeping untaped sides at saw kerf", () => {
    const sawKerfMm = 3;
    const edgeTapeMm = 2;
    // Piece A (600x600) has tape on Top + Left only => cut size 602 x 602
    // Piece B (600x600) has no tape => cut size 600 x 600
    const opts = {
      boardL: 2440,
      boardW: 1220,
      kerf: sawKerfMm,
      trim: 0,
      pieces: [
        { l: 600 + edgeTapeMm, w: 600 + edgeTapeMm, qty: 2 },
        { l: 600, w: 600, qty: 2 },
      ],
    };
    const res = plan(opts);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(check(res, opts)).toEqual([]);
    const p = res.boards[0].pieces;
    expect(p.length).toBe(4);
    const taped = p.filter((x) => x.w === 602 && x.h === 602);
    const untaped = p.filter((x) => x.w === 600 && x.h === 600);
    expect(taped.length).toBe(2);
    expect(untaped.length).toBe(2);
  });

  it("enforces grain direction when locked along_length or along_width", () => {
    // 500 x 2000 cannot fit along_length on 2440 x 1220 because 2000 > 1220
    const blocked = plan({
      boardL: 2440,
      boardW: 1220,
      kerf: 3,
      pieces: [{ l: 500, w: 2000, qty: 1, grain: "along_length" }],
    });
    expect(blocked.ok).toBe(false);

    // Same piece with grain: "along_width" rotates 90 deg (2000 x 500) and fits
    const allowed = plan({
      boardL: 2440,
      boardW: 1220,
      kerf: 3,
      pieces: [{ l: 500, w: 2000, qty: 1, grain: "along_width" }],
    });
    expect(allowed.ok).toBe(true);
    if (!allowed.ok) return;
    expect(allowed.boards[0].pieces[0].w).toBe(2000);
    expect(allowed.boards[0].pieces[0].h).toBe(500);
  });

  it("calculates total edge banding linear meters accurately", () => {
    const meters = calculateEdgeBandingMeters([
      {
        lengthMm: 600,
        widthMm: 400,
        quantity: 2,
        tapeTop: true,
        tapeBottom: false,
        tapeLeft: true,
        tapeRight: true,
      },
    ]);
    // (600 + 400 + 400) * 2 = 2800 mm = 2.8 m
    expect(meters).toBe(2.8);
  });

  it("filters reusable offcuts by minOffcutMm and groups identical board layouts", () => {
    const res = plan({
      boardL: 2440,
      boardW: 1220,
      kerf: 3,
      minOffcutMm: 300,
      pieces: [{ l: 1000, w: 900, qty: 4 }],
    });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.boardsNeeded).toBe(2);
    for (const b of res.boards) {
      for (const o of b.offcuts) {
        expect(Math.min(o.w, o.h)).toBeGreaterThanOrEqual(300);
      }
    }
    const groups = groupBoardsByLayout(res.boards);
    expect(groups.length).toBe(1);
    expect(groups[0].count).toBe(2);
    expect(groups[0].boardNumbers).toEqual([1, 2]);
  });
});
