"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { planCuts } = require("./planner.js");

function assertValidBoardGeometry(plan, kerfMm) {
  const seenUids = new Set();

  for (const board of plan.boards) {
    const trim = board.trimMm;
    for (let i = 0; i < board.placements.length; i++) {
      const a = board.placements[i];
      assert.ok(!seenUids.has(a.uid), `Duplicate piece uid ${a.uid}`);
      seenUids.add(a.uid);

      // Inside usable board bounds
      assert.ok(a.x >= trim, `Piece ${a.uid} x=${a.x} < trim=${trim}`);
      assert.ok(a.y >= trim, `Piece ${a.uid} y=${a.y} < trim=${trim}`);
      assert.ok(
        a.x + a.width <= board.widthMm - trim,
        `Piece ${a.uid} exceeds board width`
      );
      assert.ok(
        a.y + a.height <= board.heightMm - trim,
        `Piece ${a.uid} exceeds board height`
      );

      // Pairwise non-overlap + kerf respect
      for (let j = i + 1; j < board.placements.length; j++) {
        const b = board.placements[j];
        const separatedX =
          a.x + a.width + kerfMm <= b.x || b.x + b.width + kerfMm <= a.x;
        const separatedY =
          a.y + a.height + kerfMm <= b.y || b.y + b.height + kerfMm <= a.y;
        assert.ok(
          separatedX || separatedY,
          `Pieces ${a.uid} and ${b.uid} overlap or violate ${kerfMm}mm kerf on board ${board.boardIndex}`
        );
      }
    }
  }

  assert.equal(seenUids.size, plan.totalPieces, "All pieces placed exactly once");
}

test("Prompt 2 benchmark: 12x 400x400 + 13x 300x300 on 2440x1220 with 3mm kerf => 2 boards", () => {
  const plan = planCuts({
    boardLengthMm: 2440,
    boardWidthMm: 1220,
    kerfMm: 3,
    trimMm: 0,
    pieces: [
      { label: "Square 400", lengthMm: 400, widthMm: 400, quantity: 12 },
      { label: "Square 300", lengthMm: 300, widthMm: 300, quantity: 13 },
    ],
  });

  assert.equal(plan.boardsNeeded, 2);
  assert.equal(plan.totalPieces, 25);
  assert.ok(plan.totalCuts > 0);
  assert.match(plan.disclaimer, /good plan found by trying many layouts/i);
  assertValidBoardGeometry(plan, 3);
});

test("Rejects zero, negative, and non-whole sizes", () => {
  assert.throws(
    () =>
      planCuts({
        pieces: [{ label: "Bad Zero", lengthMm: 0, widthMm: 300, quantity: 1 }],
      }),
    /whole number greater than zero/i
  );

  assert.throws(
    () =>
      planCuts({
        pieces: [{ label: "Bad Neg", lengthMm: -100, widthMm: 300, quantity: 1 }],
      }),
    /whole number greater than zero/i
  );

  assert.throws(
    () =>
      planCuts({
        pieces: [{ label: "Bad Decimal", lengthMm: 400.5, widthMm: 300, quantity: 1 }],
      }),
    /whole number greater than zero/i
  );
});

test("Rejects piece larger than board and names the piece", () => {
  assert.throws(
    () =>
      planCuts({
        boardLengthMm: 2440,
        boardWidthMm: 1220,
        pieces: [{ label: "Door Leaf", lengthMm: 2500, widthMm: 800, quantity: 1 }],
      }),
    /Door Leaf/
  );
});

test("Allows 90-degree rotation when piece only fits rotated", () => {
  const plan = planCuts({
    boardLengthMm: 2440,
    boardWidthMm: 1220,
    kerfMm: 3,
    pieces: [{ label: "Tall Strip", lengthMm: 500, widthMm: 2000, quantity: 1 }],
  });

  assert.equal(plan.boardsNeeded, 1);
  assert.equal(plan.boards[0].placements[0].rotated, true);
  assert.equal(plan.boards[0].placements[0].width, 2000);
  assert.equal(plan.boards[0].placements[0].height, 500);
  assertValidBoardGeometry(plan, 3);
});

test("Respects edge trim and reports shortfall + unfitted pieces when boardsSupplied is low", () => {
  const plan = planCuts({
    boardLengthMm: 2440,
    boardWidthMm: 1220,
    kerfMm: 3,
    trimMm: 10,
    boardsSupplied: 1,
    pieces: [
      { label: "Panel A", lengthMm: 1200, widthMm: 600, quantity: 6 },
    ],
  });

  assert.equal(plan.boardsNeeded, 2);
  assert.equal(plan.boardsSupplied, 1);
  assert.equal(plan.shortfallBoards, 1);
  assert.ok(plan.unfittedPieces.length > 0);
  assertValidBoardGeometry(plan, 3);
});

test("Handles 200 pieces quickly with valid geometry", () => {
  const t0 = Date.now();
  const plan = planCuts({
    boardLengthMm: 2440,
    boardWidthMm: 1220,
    kerfMm: 3,
    pieces: [
      { label: "Drawer Side", lengthMm: 450, widthMm: 180, quantity: 80 },
      { label: "Shelf", lengthMm: 600, widthMm: 350, quantity: 60 },
      { label: "Back Strip", lengthMm: 300, widthMm: 250, quantity: 60 },
    ],
  });
  const elapsedMs = Date.now() - t0;

  assert.equal(plan.totalPieces, 200);
  assertValidBoardGeometry(plan, 3);
  assert.ok(elapsedMs < 2000, `Expected <2000ms for 200 pieces, got ${elapsedMs}ms`);
});
