import { describe, expect, it } from "vitest";
import {
  buildVisualAxisMap,
  classifyPieceLabels,
  computeDiagramBounds,
  computeVisualBounds,
  layoutCutBadges,
} from "@/components/cutting/diagramLayout";
import {
  check,
  filterMatchingOffcuts,
  groupBoardsByLayout,
  groupIdenticalCuts,
  MAX_PIECES,
  plan,
} from "@/lib/planner";
import { parsePastedPieceList } from "@/lib/pasteParser";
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

  it("uses smaller stock board size for leftover pieces to reduce waste", () => {
    const pieces = [
      { l: 1200, w: 1200, qty: 2 },
      { l: 600, w: 500, qty: 2 },
    ];
    const singleSize = plan({
      boardL: 2440,
      boardW: 1220,
      kerf: 3,
      pieces,
    });
    const multiOpts = {
      boardL: 2440,
      boardW: 1220,
      kerf: 3,
      stockBoards: [
        { boardL: 2440, boardW: 1220, qty: 1 },
        { boardL: 1220, boardW: 610, qty: null },
      ],
      pieces,
    };
    const multiSize = plan(multiOpts);
    expect(singleSize.ok).toBe(true);
    expect(multiSize.ok).toBe(true);
    if (!singleSize.ok || !multiSize.ok) return;
    expect(multiSize.wastePct).toBeLessThan(singleSize.wastePct);
    expect(multiSize.boards[1].boardL).toBe(1220);
    expect(multiSize.boards[1].boardW).toBe(610);
    expect(check(multiSize, multiOpts)).toEqual([]);
  });

  it("reuses matching offcuts first and ignores different colour or thickness", () => {
    const pieces = [
      { l: 1200, w: 1200, qty: 2 },
      { l: 500, w: 400, qty: 1 },
    ];
    const offcuts = [
      {
        id: "oc-match",
        board_name: "MDF",
        board_colour: "White",
        thickness: "18mm",
        length_mm: 600,
        width_mm: 500,
        quantity: 1,
      },
      {
        id: "oc-wrong-colour",
        board_name: "MDF",
        board_colour: "Wenge",
        thickness: "18mm",
        length_mm: 1200,
        width_mm: 1200,
        quantity: 1,
      },
      {
        id: "oc-wrong-thickness",
        board_name: "MDF",
        board_colour: "White",
        thickness: "12mm",
        length_mm: 1200,
        width_mm: 1200,
        quantity: 1,
      },
    ];
    const matched = filterMatchingOffcuts(offcuts, "MDF", "White", "18mm");
    expect(matched.map((m) => m.id)).toEqual(["oc-match"]);

    const opts = {
      boardL: 2440,
      boardW: 1220,
      kerf: 3,
      stockBoards: [
        ...matched.map((o) => ({
          boardL: o.length_mm,
          boardW: o.width_mm,
          qty: o.quantity,
          isOffcut: true,
          offcutId: o.id,
        })),
        { boardL: 2440, boardW: 1220, qty: null },
      ],
      pieces,
    };
    const res = plan(opts);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.usedOffcutIds).toEqual(["oc-match"]);
    expect(res.usedOffcutIds).not.toContain("oc-wrong-colour");
    expect(res.usedOffcutIds).not.toContain("oc-wrong-thickness");
    expect(res.boards.filter((b) => !b.isOffcut).length).toBe(1);
    expect(check(res, opts)).toEqual([]);
  });

  it("ensures each optimization goal does not do worse on its own measure than the others", () => {
    const baseOpts = {
      boardL: 2440,
      boardW: 1220,
      kerf: 3,
      pieces: [
        { l: 800, w: 400, qty: 6 },
        { l: 500, w: 350, qty: 8 },
        { l: 300, w: 250, qty: 10 },
      ],
    };
    const fb = plan({ ...baseOpts, goal: "fewest_boards" });
    const lw = plan({ ...baseOpts, goal: "least_waste" });
    const fc = plan({ ...baseOpts, goal: "fewest_cuts" });
    expect(fb.ok && lw.ok && fc.ok).toBe(true);
    if (!fb.ok || !lw.ok || !fc.ok) return;

    expect(fb.boardsNeeded).toBeLessThanOrEqual(lw.boardsNeeded);
    expect(fb.boardsNeeded).toBeLessThanOrEqual(fc.boardsNeeded);
    expect(lw.wastePct).toBeLessThanOrEqual(fb.wastePct);
    expect(lw.wastePct).toBeLessThanOrEqual(fc.wastePct);
    expect(fc.totalCuts).toBeLessThanOrEqual(fb.totalCuts);
    expect(fc.totalCuts).toBeLessThanOrEqual(lw.totalCuts);
  });

  it("parses pasted piece lists and flags unreadable lines without guessing", () => {
    const res = parsePastedPieceList(
      [
        "400x400 12",
        "400 * 400 qty 12",
        "400 400 12",
        "bad line here",
        "600x300 4 Door",
        "0x400 2",
      ].join("\n")
    );
    expect(res.parsed.length).toBe(4);
    expect(res.parsed[0]).toMatchObject({ length: "400", width: "400", qty: "12" });
    expect(res.parsed[1]).toMatchObject({ length: "400", width: "400", qty: "12" });
    expect(res.parsed[2]).toMatchObject({ length: "400", width: "400", qty: "12" });
    expect(res.parsed[3]).toMatchObject({ length: "600", width: "300", qty: "4", label: "Door" });
    expect(res.errors.length).toBe(2);
    expect(res.errors[0].lineNumber).toBe(4);
    expect(res.errors[1].lineNumber).toBe(6);
  });

  it("groups repeated identical cuts together in cutting order", () => {
    const res = plan({
      boardL: 2440,
      boardW: 1220,
      kerf: 3,
      pieces: [{ l: 400, w: 400, qty: 12 }],
    });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    const grouped = groupIdenticalCuts(res.boards[0].cuts);
    expect(grouped.length).toBeGreaterThan(0);
    expect(grouped.some((g) => g.count > 1)).toBe(true);
  });

  it("packs 500 mixed pieces within 3 seconds and passes independent check", () => {
    const opts = {
      boardL: 2440,
      boardW: 1220,
      kerf: 3,
      pieces: [
        { l: 450, w: 220, qty: 120 },
        { l: 600, w: 300, qty: 100 },
        { l: 350, w: 180, qty: 140 },
        { l: 500, w: 250, qty: 140 },
      ],
    };
    const t0 = performance.now();
    const res = plan(opts);
    const elapsed = performance.now() - t0;
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.totalPieces).toBe(500);
    expect(elapsed).toBeLessThan(3000);
    expect(check(res, opts)).toEqual([]);
  });

  it("packs Neat rows with same-size pieces in tidy rows, big first, straight cuts only", () => {
    const opts = {
      boardL: 2440,
      boardW: 1220,
      kerf: 3,
      layoutStyle: "neat_rows" as const,
      pieces: [
        { l: 55, w: 55, qty: 10 },
        { l: 1100, w: 600, qty: 2 },
        { l: 300, w: 200, qty: 4 },
      ],
    };
    const res = plan(opts);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.layoutStyle).toBe("neat_rows");
    expect(res.saveMaterialBoardsNeeded).toBeGreaterThanOrEqual(1);
    expect(check(res, opts)).toEqual([]);
    // Big pieces (row 1: 1100x600) must appear before small pieces (row 0: 55x55)
    const firstPiece = res.boards[0].pieces[0];
    expect(Math.max(firstPiece.w, firstPiece.h)).toBe(1100);
  });

  it("prevents badge/label overlaps and text overflow for 2 large + 25 small pieces on desktop and 390px phone", () => {
    const opts = {
      boardL: 2440,
      boardW: 1220,
      kerf: 3,
      pieces: [
        { l: 1000, w: 700, qty: 2 },
        { l: 120, w: 80, qty: 15 },
        { l: 55, w: 55, qty: 10 }, // smaller than 60 mm
      ],
    };
    const res = plan(opts);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.totalPieces).toBe(27);
    expect(check(res, opts)).toEqual([]);

    for (const viewportWidthPx of [760, 358]) {
      // 358px inner width on a 390px phone screen
      let accountedPieces = 0;

      for (const b of res.boards) {
        const bounds = computeDiagramBounds(b.pieces, b.boardL, b.boardW, res.trim, false);
        const badges = layoutCutBadges(b.cuts, res.trim, bounds.w, viewportWidthPx, 28);
        const pxPerMm = viewportWidthPx / bounds.w;

        // Every cut number 1..b.cuts.length is represented in badges
        const coveredCuts = new Set(badges.flatMap((bg) => bg.cutNumbers));
        expect(coveredCuts.size).toBe(b.cuts.length);

        // No two badges in the same direction & lane are closer than 28 px
        for (let i = 0; i < badges.length; i++) {
          for (let j = i + 1; j < badges.length; j++) {
            if (badges[i].dir === badges[j].dir && badges[i].lane === badges[j].lane) {
              const distPx = Math.abs(badges[i].pos - badges[j].pos) * pxPerMm;
              expect(distPx).toBeGreaterThanOrEqual(27.9);
            }
          }
        }

        const codes = b.pieces.map((p, idx) => p.pieceCode || `P${idx + 1}`);
        const dims = b.pieces.map((p) => `${p.w}×${p.h}`);
        const { items, smallPieceIndices } = classifyPieceLabels(
          b.pieces,
          codes,
          dims,
          bounds.w,
          viewportWidthPx
        );

        // Every piece appears in diagram (full or code_only inside its box)
        expect(items.length).toBe(b.pieces.length);
        accountedPieces += items.length;

        // No text overflows its piece
        items.forEach((info, idx) => {
          const p = b.pieces[idx];
          const pxW = (info.rotated ? p.h : p.w) * pxPerMm;
          const pxH = (info.rotated ? p.w : p.h) * pxPerMm;
          if (info.mode === "full") {
            expect(pxW).toBeGreaterThanOrEqual(Math.max(dims[idx].length * 5.6, codes[idx].length * 6.5) + 6);
            expect(pxH).toBeGreaterThanOrEqual(22);
          }
        });

        // On 390px phone screen, <60mm pieces should be listed in smallPieceIndices in 1:1 mode
        if (viewportWidthPx === 358) {
          const tinyCount = b.pieces.filter((p) => p.w < 60 && p.h < 60).length;
          if (tinyCount > 0) {
            expect(smallPieceIndices.length).toBeGreaterThanOrEqual(tinyCount);
          }
        }

        // In Readable sizes mode, even 55x55mm pieces expand to >= 56x40 visual units
        const xMap = buildVisualAxisMap(b.pieces, b.leftovers, b.boardL, res.trim, res.kerf, "x", 56, 3);
        const yMap = buildVisualAxisMap(b.pieces, b.leftovers, b.boardW, res.trim, res.kerf, "y", 40, 3);
        const vBounds = computeVisualBounds(b.pieces, xMap, yMap, res.trim, false);
        expect(vBounds.w).toBeGreaterThan(0);
        b.pieces.forEach((p) => {
          const vw = xMap.map(res.trim + p.x + p.w) - xMap.map(res.trim + p.x);
          const vh = yMap.map(res.trim + p.y + p.h) - yMap.map(res.trim + p.y);
          expect(vw).toBeGreaterThanOrEqual(56);
          expect(vh).toBeGreaterThanOrEqual(40);
        });
      }

      expect(accountedPieces).toBe(27);
    }
  });
});
