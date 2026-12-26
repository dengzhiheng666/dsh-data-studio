import test from "node:test";
import assert from "node:assert/strict";

import layout, {
  CANVAS_DEFAULTS,
  COLUMN_CHOICES,
  MAX_ROWS,
  MIN_ROWS,
  FREE_STEP,
  MIN_FREE,
  normalizeCanvas,
  normalizeTile,
  defaultSize,
  overlaps,
  collides,
  findFreeSlot,
  compact,
  pushDown,
  settle,
  autoArrange,
  scaleTile,
  canvasRows,
  canvasHeight,
  toPixels,
  placementParts,
  placementStyle,
} from "../src/shared/layout.js";

test("normalizes canvas bounds and invalid values like the KFW engine", () => {
  assert.deepEqual(COLUMN_CHOICES, [12, 16, 24]);
  assert.equal(MAX_ROWS, 60);
  assert.equal(MIN_ROWS, 6);
  assert.equal(FREE_STEP, 0.05);
  assert.equal(MIN_FREE, 0.5);
  assert.equal(CANVAS_DEFAULTS.cols, 12);
  assert.equal(CANVAS_DEFAULTS.rowHeight, 70);

  const canvas = normalizeCanvas({
    cols: 99,
    rowHeight: 10,
    gap: 99,
    pad: -5,
    mode: "wat",
    compact: 0,
    background: "unknown",
    radius: 99,
    fixedWidth: 99999,
  });
  assert.equal(canvas.cols, 12);
  assert.equal(canvas.rowHeight, 40);
  assert.equal(canvas.gap, 28);
  assert.equal(canvas.pad, 0);
  assert.equal(canvas.mode, "grid");
  assert.equal(canvas.compact, true);
  assert.equal(canvas.background, "grid");
  assert.equal(canvas.radius, 20);
  assert.equal(canvas.fixedWidth, 2400);
  assert.equal(normalizeCanvas({ cols: 24 }).cols, 24);
  assert.equal(normalizeCanvas({ mode: "free" }).mode, "free");
});

test("normalizes tiles in grid and freeform modes without mutating input", () => {
  const canvas = normalizeCanvas({ cols: 12 });
  assert.deepEqual(defaultSize("kpi", 12), { w: 3, h: 2 });
  assert.deepEqual(defaultSize("chart", 24), { w: 12, h: 4 });
  assert.deepEqual(defaultSize("pivot", 12), { w: 12, h: 4 });
  assert.deepEqual(defaultSize("text", 12), { w: 12, h: 2 });

  const raw = { id: "a", x: -3, y: -1, w: 99, h: 99, custom: "keep" };
  const tile = normalizeTile(raw, canvas, "chart");
  assert.deepEqual([tile.x, tile.y, tile.w, tile.h], [0, 0, 12, 60]);
  assert.equal(tile.custom, "keep");
  assert.equal(raw.w, 99, "normalizeTile must not mutate its input");

  // Width is clamped first, then x, so a 6-column card at x=11 moves left
  // rather than shrinking.
  const shifted = normalizeTile({ x: 11, w: 6 }, canvas, "chart");
  assert.deepEqual([shifted.x, shifted.w], [6, 6]);

  const free = normalizeCanvas({ mode: "free" });
  const freeTile = normalizeTile({ x: 2.13, y: 1.26, w: 3.31, h: 2.22 }, free, "chart");
  assert.deepEqual([freeTile.x, freeTile.y, freeTile.w, freeTile.h], [2.15, 1.25, 3.3, 2.2]);
});

test("compaction, push-down, settle and freeform keep KFW semantics", () => {
  const overlap = [
    { id: "a", x: 0, y: 0, w: 6, h: 4 },
    { id: "b", x: 3, y: 2, w: 6, h: 4 },
  ];
  const original = JSON.stringify(overlap);
  const compacted = compact(overlap, 12);
  assert.equal(collides(compacted.filter((tile) => tile.id !== "b"), compacted.find((tile) => tile.id === "b")), false);
  assert.equal(compacted.find((tile) => tile.id === "b").y, 4);
  assert.equal(JSON.stringify(overlap), original, "compact must not mutate inputs");

  const pushed = pushDown(overlap, "b", 12);
  assert.deepEqual(
    [pushed.find((tile) => tile.id === "b").y, pushed.find((tile) => tile.id === "a").y],
    [2, 6]
  );
  assert.equal(pushed.find((tile) => tile.id === "a").x, 0);

  const canvas = normalizeCanvas({});
  const settled = settle(overlap, "b", canvas);
  assert.equal(collides(settled.filter((tile) => tile.id !== "a"), settled.find((tile) => tile.id === "a")), false);
  assert.equal(settled.find((tile) => tile.id === "b").y, 4);

  const loose = normalizeCanvas({ compact: false });
  const pushedBySettle = settle(overlap, "b", loose);
  assert.equal(pushedBySettle.find((tile) => tile.id === "b").y, 2);
  assert.ok(pushedBySettle.find((tile) => tile.id === "a").y >= 6);

  const free = normalizeCanvas({ mode: "free" });
  const freeTiles = settle(
    [
      { id: "a", x: 0, y: 0, w: 4, h: 3 },
      { id: "b", x: 2, y: 1, w: 4, h: 3 },
    ],
    "b",
    free
  );
  assert.deepEqual([freeTiles[0].y, freeTiles[1].y], [0, 1], "freeform allows overlap");
  assert.equal(collides(freeTiles, freeTiles[0], "x"), true);
  assert.equal(overlaps(freeTiles[0], { x: 4, y: 0, w: 4, h: 3 }), false);
});

test("auto arrangement, free slots, scaling and canvas rows match the reference", () => {
  const arranged = autoArrange(
    [
      { id: "a", x: 0, y: 0, w: 6, h: 3 },
      { id: "b", x: 0, y: 0, w: 6, h: 5 },
      { id: "c", x: 0, y: 0, w: 4, h: 2 },
    ],
    12
  );
  assert.deepEqual(arranged.map((tile) => [tile.x, tile.y]), [[0, 0], [6, 0], [0, 5]]);

  const slot = findFreeSlot([{ id: "a", x: 0, y: 0, w: 12, h: 4 }], 3, 2, 12);
  assert.deepEqual(slot, { x: 0, y: 4, w: 3, h: 2 });

  const scaled = scaleTile({ id: "a", x: 3, y: 1, w: 6, h: 4 }, 12, 24, "grid");
  assert.deepEqual([scaled.x, scaled.w], [6, 12]);

  assert.equal(canvasRows([{ x: 0, y: 2, w: 3, h: 2 }]), 6);
  assert.equal(canvasRows([{ x: 0, y: 10, w: 3, h: 2 }]), 12);
  assert.equal(canvasHeight([{ x: 0, y: 0, w: 12, h: 8 }], normalizeCanvas({})), 630);
});

test("pixel and CSS placement are deterministic and shared by exports", () => {
  const canvas = normalizeCanvas({});
  const tile = { x: 1, y: 2, w: 4, h: 3 };
  assert.deepEqual(placementParts(tile, canvas), {
    left: "calc(8.3333% + 0.833px)",
    top: "160px",
    width: "calc(33.3333% - 6.667px)",
    height: "230px",
  });
  assert.equal(
    placementStyle(tile, canvas),
    "left:calc(8.3333% + 0.833px);top:160px;width:calc(33.3333% - 6.667px);height:230px;"
  );

  const rect = toPixels(tile, canvas, 1000);
  assert.ok(Math.abs(rect.left - 84.1667) < 0.01);
  assert.ok(Math.abs(rect.width - 326.6667) < 0.01);
  assert.equal(rect.top, 160);
  assert.equal(rect.height, 230);

  const free = normalizeCanvas({ mode: "free", rowHeight: 64, gap: 8, cols: 16 });
  const freeParts = placementParts({ x: 1.5, y: 0.5, w: 3.25, h: 1.5 }, free);
  assert.ok(freeParts.left.startsWith("calc(9.375%"));
  assert.equal(freeParts.top, "36px");
  assert.equal(freeParts.height, "100px");
});

test("default export mirrors the named layout API", () => {
  assert.equal(layout.normalizeCanvas, normalizeCanvas);
  assert.equal(layout.normalizeTile, normalizeTile);
  assert.equal(layout.settle, settle);
  assert.equal(layout.autoArrange, autoArrange);
  assert.equal(layout.toPixels, toPixels);
});
