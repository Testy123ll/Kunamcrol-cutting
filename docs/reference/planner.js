/**
 * KUNAMCROL MULTIBIZ ENTERPRISES — 2D Guillotine Cutting Planner
 * Straight, edge-to-edge cuts only. Pieces may always rotate 90 degrees.
 * All dimensions are whole millimetres.
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory();
  } else {
    root.KunamcrolPlanner = factory();
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  const DEFAULT_BOARD_LENGTH_MM = 2440;
  const DEFAULT_BOARD_WIDTH_MM = 1220;
  const DEFAULT_KERF_MM = 3;
  const DEFAULT_TRIM_MM = 0;
  const DEFAULT_MIN_REUSABLE_OFFCUT_MM = 150;

  function indexToLetter(idx) {
    let n = idx;
    let out = "";
    do {
      out = String.fromCharCode(65 + (n % 26)) + out;
      n = Math.floor(n / 26) - 1;
    } while (n >= 0);
    return out;
  }

  function assertWholePositive(val, fieldName) {
    if (typeof val !== "number" || !Number.isFinite(val) || !Number.isInteger(val) || val <= 0) {
      throw new Error(`${fieldName} must be a whole number greater than zero.`);
    }
  }

  function assertWholeNonNegative(val, fieldName) {
    if (typeof val !== "number" || !Number.isFinite(val) || !Number.isInteger(val) || val < 0) {
      throw new Error(`${fieldName} must be a whole number zero or greater.`);
    }
  }

  /**
   * Validate inputs and expand piece rows into individual unit items.
   */
  function normalizeInput(input) {
    const boardLengthMm = input.boardLengthMm ?? DEFAULT_BOARD_LENGTH_MM;
    const boardWidthMm = input.boardWidthMm ?? DEFAULT_BOARD_WIDTH_MM;
    const kerfMm = input.kerfMm ?? DEFAULT_KERF_MM;
    const trimMm = input.trimMm ?? DEFAULT_TRIM_MM;
    const minOffcutMm = input.minOffcutMm ?? DEFAULT_MIN_REUSABLE_OFFCUT_MM;
    const boardsSupplied =
      input.boardsSupplied === undefined || input.boardsSupplied === null || input.boardsSupplied === ""
        ? null
        : Number(input.boardsSupplied);

    assertWholePositive(boardLengthMm, "Board length (mm)");
    assertWholePositive(boardWidthMm, "Board width (mm)");
    assertWholeNonNegative(kerfMm, "Saw cut width (mm)");
    assertWholeNonNegative(trimMm, "Edge trim (mm)");

    if (boardsSupplied !== null) {
      assertWholeNonNegative(boardsSupplied, "Boards supplied");
    }

    const usableW = boardLengthMm - 2 * trimMm;
    const usableH = boardWidthMm - 2 * trimMm;
    if (usableW <= 0 || usableH <= 0) {
      throw new Error("Edge trim is too large for the board dimensions.");
    }

    if (!Array.isArray(input.pieces) || input.pieces.length === 0) {
      throw new Error("At least one piece row is required.");
    }

    const expanded = [];
    const pieceGroups = [];

    input.pieces.forEach((row, rowIdx) => {
      const letter = row.letter || indexToLetter(rowIdx);
      const label = row.label || `Piece ${letter}`;
      const lengthMm = Number(row.lengthMm);
      const widthMm = Number(row.widthMm);
      const quantity = Number(row.quantity);

      assertWholePositive(lengthMm, `${label} length (mm)`);
      assertWholePositive(widthMm, `${label} width (mm)`);
      assertWholePositive(quantity, `${label} quantity`);

      const fitsNormal = lengthMm <= usableW && widthMm <= usableH;
      const fitsRotated = widthMm <= usableW && lengthMm <= usableH;
      if (!fitsNormal && !fitsRotated) {
        throw new Error(
          `${label} (${lengthMm} x ${widthMm} mm) is larger than the usable board (${usableW} x ${usableH} mm).`
        );
      }

      pieceGroups.push({
        rowIndex: rowIdx,
        letter,
        label,
        lengthMm,
        widthMm,
        quantity,
      });

      for (let q = 0; q < quantity; q++) {
        expanded.push({
          uid: `${letter}-${q + 1}`,
          rowIndex: rowIdx,
          letter,
          label,
          origW: lengthMm,
          origH: widthMm,
          area: lengthMm * widthMm,
          maxSide: Math.max(lengthMm, widthMm),
          minSide: Math.min(lengthMm, widthMm),
          perimeter: 2 * (lengthMm + widthMm),
        });
      }
    });

    return {
      boardLengthMm,
      boardWidthMm,
      usableW,
      usableH,
      kerfMm,
      trimMm,
      minOffcutMm,
      boardsSupplied,
      pieceGroups,
      expanded,
    };
  }

  /**
   * Score how well (pw, ph) fits into free rect (rw, rh). Lower is better.
   */
  function scorePlacement(rw, rh, pw, ph, fitMode) {
    const leftoverW = rw - pw;
    const leftoverH = rh - ph;
    const shortSide = Math.min(leftoverW, leftoverH);
    const longSide = Math.max(leftoverW, leftoverH);
    const wasteArea = rw * rh - pw * ph;

    if (fitMode === "bssf") {
      return [shortSide, longSide, wasteArea];
    }
    if (fitMode === "blsf") {
      return [longSide, shortSide, wasteArea];
    }
    // "baf" (Best Area Fit)
    return [wasteArea, shortSide, longSide];
  }

  function isBetterScore(a, b) {
    if (!b) return true;
    for (let i = 0; i < a.length; i++) {
      if (a[i] !== b[i]) return a[i] < b[i];
    }
    return false;
  }

  /**
   * Choose whether to cut vertically first or horizontally first when splitting a free rect.
   */
  function chooseSplit(rect, pw, ph, kerfMm, splitRule) {
    const remW = rect.w - pw;
    const remH = rect.h - ph;

    // Option V: Vertical cut at x = rect.x + pw (full height rect.h), then Horizontal cut on left strip
    const vRightW = remW - kerfMm;
    const vBottomH = remH - kerfMm;

    // Option H: Horizontal cut at y = rect.y + ph (full width rect.w), then Vertical cut on top strip
    const hBottomH = remH - kerfMm;
    const hRightW = remW - kerfMm;

    let useVerticalFirst = true;
    if (splitRule === "verticalFirst") {
      useVerticalFirst = true;
    } else if (splitRule === "horizontalFirst") {
      useVerticalFirst = false;
    } else if (splitRule === "shorterAxis") {
      useVerticalFirst = rect.w <= rect.h;
    } else if (splitRule === "longerAxis") {
      useVerticalFirst = rect.w >= rect.h;
    } else {
      // maxRemainderArea: keep the largest contiguous leftover rectangle
      const vMax = Math.max(
        vRightW > 0 ? vRightW * rect.h : 0,
        vBottomH > 0 ? pw * vBottomH : 0
      );
      const hMax = Math.max(
        hBottomH > 0 ? rect.w * hBottomH : 0,
        hRightW > 0 ? hRightW * ph : 0
      );
      useVerticalFirst = vMax >= hMax;
    }

    const subRects = [];
    const cuts = [];

    if (useVerticalFirst) {
      if (remW > 0) {
        cuts.push({
          orientation: "vertical",
          positionMm: rect.x + pw,
          fromMm: rect.y,
          toMm: rect.y + rect.h,
        });
      }
      if (remH > 0) {
        cuts.push({
          orientation: "horizontal",
          positionMm: rect.y + ph,
          fromMm: rect.x,
          toMm: rect.x + pw,
        });
      }
      if (vRightW > 0) {
        subRects.push({
          x: rect.x + pw + kerfMm,
          y: rect.y,
          w: vRightW,
          h: rect.h,
        });
      }
      if (vBottomH > 0) {
        subRects.push({
          x: rect.x,
          y: rect.y + ph + kerfMm,
          w: pw,
          h: vBottomH,
        });
      }
    } else {
      if (remH > 0) {
        cuts.push({
          orientation: "horizontal",
          positionMm: rect.y + ph,
          fromMm: rect.x,
          toMm: rect.x + rect.w,
        });
      }
      if (remW > 0) {
        cuts.push({
          orientation: "vertical",
          positionMm: rect.x + pw,
          fromMm: rect.y,
          toMm: rect.y + ph,
        });
      }
      if (hBottomH > 0) {
        subRects.push({
          x: rect.x,
          y: rect.y + ph + kerfMm,
          w: rect.w,
          h: hBottomH,
        });
      }
      if (hRightW > 0) {
        subRects.push({
          x: rect.x + pw + kerfMm,
          y: rect.y,
          w: hRightW,
          h: ph,
        });
      }
    }

    return { subRects, cuts };
  }

  function createEmptyBoard(boardIndex, cfg) {
    const trimCuts = [];
    if (cfg.trimMm > 0) {
      trimCuts.push(
        {
          orientation: "vertical",
          positionMm: cfg.trimMm,
          fromMm: 0,
          toMm: cfg.boardWidthMm,
          isTrim: true,
        },
        {
          orientation: "vertical",
          positionMm: cfg.boardLengthMm - cfg.trimMm,
          fromMm: 0,
          toMm: cfg.boardWidthMm,
          isTrim: true,
        },
        {
          orientation: "horizontal",
          positionMm: cfg.trimMm,
          fromMm: cfg.trimMm,
          toMm: cfg.boardLengthMm - cfg.trimMm,
          isTrim: true,
        },
        {
          orientation: "horizontal",
          positionMm: cfg.boardWidthMm - cfg.trimMm,
          fromMm: cfg.trimMm,
          toMm: cfg.boardLengthMm - cfg.trimMm,
          isTrim: true,
        }
      );
    }

    return {
      boardIndex,
      widthMm: cfg.boardLengthMm,
      heightMm: cfg.boardWidthMm,
      usableWidthMm: cfg.usableW,
      usableHeightMm: cfg.usableH,
      trimMm: cfg.trimMm,
      freeRects: [
        {
          x: cfg.trimMm,
          y: cfg.trimMm,
          w: cfg.usableW,
          h: cfg.usableH,
        },
      ],
      placements: [],
      rawCuts: trimCuts,
    };
  }

  function runStrategy(cfg, sortFn, fitMode, splitRule) {
    const items = cfg.expanded.slice().sort(sortFn);
    const boards = [createEmptyBoard(1, cfg)];

    for (const item of items) {
      let bestBoardIdx = -1;
      let bestRectIdx = -1;
      let bestPw = 0;
      let bestPh = 0;
      let bestRotated = false;
      let bestScore = null;

      // Try existing boards first (First-Fit / Best-Fit across open boards)
      for (let bIdx = 0; bIdx < boards.length; bIdx++) {
        const board = boards[bIdx];
        for (let rIdx = 0; rIdx < board.freeRects.length; rIdx++) {
          const rect = board.freeRects[rIdx];

          // Normal orientation
          if (item.origW <= rect.w && item.origH <= rect.h) {
            const sc = scorePlacement(rect.w, rect.h, item.origW, item.origH, fitMode);
            if (isBetterScore(sc, bestScore)) {
              bestScore = sc;
              bestBoardIdx = bIdx;
              bestRectIdx = rIdx;
              bestPw = item.origW;
              bestPh = item.origH;
              bestRotated = false;
            }
          }

          // Rotated 90 degrees
          if (item.origW !== item.origH && item.origH <= rect.w && item.origW <= rect.h) {
            const sc = scorePlacement(rect.w, rect.h, item.origH, item.origW, fitMode);
            if (isBetterScore(sc, bestScore)) {
              bestScore = sc;
              bestBoardIdx = bIdx;
              bestRectIdx = rIdx;
              bestPw = item.origH;
              bestPh = item.origW;
              bestRotated = true;
            }
          }
        }
      }

      if (bestBoardIdx === -1) {
        const newBoard = createEmptyBoard(boards.length + 1, cfg);
        boards.push(newBoard);
        bestBoardIdx = boards.length - 1;
        bestRectIdx = 0;
        const rect = newBoard.freeRects[0];
        if (item.origW <= rect.w && item.origH <= rect.h) {
          bestPw = item.origW;
          bestPh = item.origH;
          bestRotated = false;
        } else {
          bestPw = item.origH;
          bestPh = item.origW;
          bestRotated = true;
        }
      }

      const targetBoard = boards[bestBoardIdx];
      const chosenRect = targetBoard.freeRects.splice(bestRectIdx, 1)[0];

      targetBoard.placements.push({
        uid: item.uid,
        letter: item.letter,
        label: item.label,
        x: chosenRect.x,
        y: chosenRect.y,
        width: bestPw,
        height: bestPh,
        rotated: bestRotated,
        origWidth: item.origW,
        origHeight: item.origH,
      });

      const { subRects, cuts } = chooseSplit(chosenRect, bestPw, bestPh, cfg.kerfMm, splitRule);
      for (const sr of subRects) {
        targetBoard.freeRects.push(sr);
      }
      for (const c of cuts) {
        targetBoard.rawCuts.push(c);
      }
    }

    // Finalize boards
    const totalBoardArea = cfg.boardLengthMm * cfg.boardWidthMm;
    let totalUsedArea = 0;
    let totalCuts = 0;

    const finalizedBoards = boards.map((b) => {
      const usedAreaMm2 = b.placements.reduce((s, p) => s + p.width * p.height, 0);
      totalUsedArea += usedAreaMm2;
      const wastePercent = Number(
        (((totalBoardArea - usedAreaMm2) / totalBoardArea) * 100).toFixed(1)
      );

      const cuts = b.rawCuts.map((c, idx) => ({
        cutNumber: idx + 1,
        orientation: c.orientation,
        positionMm: c.positionMm,
        fromMm: c.fromMm,
        toMm: c.toMm,
        isTrim: Boolean(c.isTrim),
        description: c.isTrim
          ? `Trim ${c.orientation === "vertical" ? "rip" : "cross"} at ${c.positionMm} mm`
          : c.orientation === "vertical"
            ? `Cut vertical at X = ${c.positionMm} mm (from Y = ${c.fromMm} to ${c.toMm} mm)`
            : `Cut horizontal at Y = ${c.positionMm} mm (from X = ${c.fromMm} to ${c.toMm} mm)`,
      }));

      totalCuts += cuts.length;

      const leftovers = b.freeRects
        .filter((r) => r.w > 0 && r.h > 0)
        .map((r) => ({
          x: r.x,
          y: r.y,
          width: r.w,
          height: r.h,
          areaMm2: r.w * r.h,
          reusable: r.w >= cfg.minOffcutMm && r.h >= cfg.minOffcutMm,
        }))
        .sort((a, b2) => b2.areaMm2 - a.areaMm2);

      return {
        boardIndex: b.boardIndex,
        widthMm: b.widthMm,
        heightMm: b.heightMm,
        usableWidthMm: b.usableWidthMm,
        usableHeightMm: b.usableHeightMm,
        trimMm: b.trimMm,
        placements: b.placements,
        cuts,
        leftovers,
        usedAreaMm2,
        totalAreaMm2: totalBoardArea,
        wastePercent,
      };
    });

    const overallTotalArea = finalizedBoards.length * totalBoardArea;
    const overallWastePercent = Number(
      (((overallTotalArea - totalUsedArea) / overallTotalArea) * 100).toFixed(1)
    );

    const lastBoardWaste =
      finalizedBoards[finalizedBoards.length - 1]?.wastePercent ?? 100;

    return {
      boards: finalizedBoards,
      boardsNeeded: finalizedBoards.length,
      totalPieces: cfg.expanded.length,
      totalCuts,
      overallWastePercent,
      lastBoardWaste,
    };
  }

  function planCuts(input) {
    const cfg = normalizeInput(input);

    const sorters = [
      (a, b) => b.area - a.area || b.maxSide - a.maxSide,
      (a, b) => b.maxSide - a.maxSide || b.area - a.area,
      (a, b) => b.perimeter - a.perimeter || b.area - a.area,
      (a, b) => b.origW - a.origW || b.origH - a.origH,
      (a, b) => b.origH - a.origH || b.origW - a.origW,
    ];
    const fitModes = ["bssf", "baf", "blsf"];
    const splitRules = ["maxRemainderArea", "shorterAxis", "longerAxis", "verticalFirst", "horizontalFirst"];

    let bestPlan = null;

    for (const sortFn of sorters) {
      for (const fitMode of fitModes) {
        for (const splitRule of splitRules) {
          const candidate = runStrategy(cfg, sortFn, fitMode, splitRule);
          if (
            !bestPlan ||
            candidate.boardsNeeded < bestPlan.boardsNeeded ||
            (candidate.boardsNeeded === bestPlan.boardsNeeded &&
              (candidate.totalCuts < bestPlan.totalCuts ||
                (candidate.totalCuts === bestPlan.totalCuts &&
                  candidate.lastBoardWaste > bestPlan.lastBoardWaste)))
          ) {
            bestPlan = candidate;
          }
        }
      }
    }

    const reusableOffcuts = [];
    bestPlan.boards.forEach((board) => {
      board.leftovers.forEach((off) => {
        if (off.reusable) {
          reusableOffcuts.push({
            boardIndex: board.boardIndex,
            width: off.width,
            height: off.height,
            areaMm2: off.areaMm2,
          });
        }
      });
    });
    reusableOffcuts.sort((a, b) => b.areaMm2 - a.areaMm2);

    let shortfallBoards = 0;
    let unfittedPieces = [];
    if (cfg.boardsSupplied !== null && bestPlan.boardsNeeded > cfg.boardsSupplied) {
      shortfallBoards = bestPlan.boardsNeeded - cfg.boardsSupplied;
      const counts = new Map();
      bestPlan.boards.slice(cfg.boardsSupplied).forEach((b) => {
        b.placements.forEach((p) => {
          const key = `${p.letter}|${p.origWidth}x${p.origHeight}`;
          const existing = counts.get(key) || {
            letter: p.letter,
            label: p.label,
            lengthMm: p.origWidth,
            widthMm: p.origHeight,
            quantity: 0,
          };
          existing.quantity += 1;
          counts.set(key, existing);
        });
      });
      unfittedPieces = Array.from(counts.values());
    }

    return {
      boardLengthMm: cfg.boardLengthMm,
      boardWidthMm: cfg.boardWidthMm,
      kerfMm: cfg.kerfMm,
      trimMm: cfg.trimMm,
      boardsNeeded: bestPlan.boardsNeeded,
      boardsSupplied: cfg.boardsSupplied,
      shortfallBoards,
      unfittedPieces,
      totalPieces: bestPlan.totalPieces,
      totalCuts: bestPlan.totalCuts,
      wastePercent: bestPlan.overallWastePercent,
      pieceGroups: cfg.pieceGroups,
      boards: bestPlan.boards,
      reusableOffcuts,
      disclaimer:
        "This layout is a good plan found by trying many layouts, not a proven best one.",
    };
  }

  return {
    DEFAULT_BOARD_LENGTH_MM,
    DEFAULT_BOARD_WIDTH_MM,
    DEFAULT_KERF_MM,
    DEFAULT_TRIM_MM,
    planCuts,
  };
});
