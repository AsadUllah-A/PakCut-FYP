import assert from "node:assert/strict";
import test from "node:test";
import {
  clampMotionWordToSafeArea,
  computeMotionLayout,
  MOTION_LAYOUTS,
} from "./captionMotionLayouts.ts";

const IMPLEMENTED_LAYOUTS = [
  "line",
  "zig-zag",
  "steps",
  "stack",
  "scatter",
  "wave",
  "arc",
  "tilted",
  "pyramid",
  "big-small",
  "edges",
  "cascade",
  "circle",
];
const FRAMES = [
  { width: 1080, height: 1920 },
  { width: 1920, height: 1080 },
];

function makeWords(count, direction) {
  return Array.from({ length: count }, (_, index) => {
    const textWidth = 34 + ((index * 19) % 70);
    const isUrdu = direction === "rtl";
    return {
      id: `${direction}-${index}`,
      width: isUrdu ? textWidth * 1.15 : textWidth,
      height: isUrdu ? 56 : 44,
      fontSize: 38,
      visualScale: index === Math.floor(count / 2) ? 1.4 : 1,
    };
  });
}

function bounds(placement, word) {
  const width = word.width * word.visualScale * placement.scale;
  const height = word.height * word.visualScale * placement.scale;
  const radians = (placement.rotation * Math.PI) / 180;
  const rotatedWidth =
    Math.abs(width * Math.cos(radians)) + Math.abs(height * Math.sin(radians));
  const rotatedHeight =
    Math.abs(width * Math.sin(radians)) + Math.abs(height * Math.cos(radians));
  return {
    left: placement.x - rotatedWidth / 2,
    right: placement.x + rotatedWidth / 2,
    top: placement.y - rotatedHeight / 2,
    bottom: placement.y + rotatedHeight / 2,
  };
}

function assertSafeAndNonOverlapping(result, words, frame) {
  const insetX = frame.width * 0.05;
  const insetY = frame.height * 0.05;
  const byId = new Map(words.map((word) => [word.id, word]));
  assert.equal(result.placements.length, words.length);
  assert.deepEqual(
    new Set(result.placements.map((placement) => placement.wordId)).size,
    words.length
  );
  const boxes = result.placements.map((placement) => {
    const box = bounds(placement, byId.get(placement.wordId));
    assert.ok(box.left >= insetX - 0.01);
    assert.ok(box.right <= frame.width - insetX + 0.01);
    assert.ok(box.top >= insetY - 0.01);
    assert.ok(box.bottom <= frame.height - insetY + 0.01);
    return box;
  });

  for (let first = 0; first < boxes.length; first += 1) {
    for (let second = first + 1; second < boxes.length; second += 1) {
      const a = boxes[first];
      const b = boxes[second];
      assert.ok(
        a.right <= b.left + 0.01 ||
          b.right <= a.left + 0.01 ||
          a.bottom <= b.top + 0.01 ||
          b.bottom <= a.top + 0.01,
        `words ${first} and ${second} overlap`
      );
    }
  }
}

test("registry enables the 13 layouts and keeps Around person reserved for phase 2", () => {
  assert.deepEqual(MOTION_LAYOUTS.map((layout) => layout.label), [
    "Line",
    "Zig-zag",
    "Steps",
    "Stack",
    "Scatter",
    "Wave",
    "Arc",
    "Tilted",
    "Pyramid",
    "Big & small",
    "Edges",
    "Cascade",
    "Circle",
    "Around person",
  ]);
  assert.deepEqual(
    MOTION_LAYOUTS.filter((layout) => layout.enabled).map((layout) => layout.id),
    IMPLEMENTED_LAYOUTS
  );
  assert.equal(MOTION_LAYOUTS.find((layout) => layout.id === "around-person")?.enabled, false);
});

test("all phase 1 layouts are deterministic, inside safe bounds, and non-overlapping for 1-10 words", () => {
  for (const layout of IMPLEMENTED_LAYOUTS) {
    for (const frame of FRAMES) {
      for (const direction of ["ltr", "rtl"]) {
        for (let count = 1; count <= 10; count += 1) {
          const words = makeWords(count, direction);
          const options = {
            ...frame,
            frameWidth: frame.width,
            frameHeight: frame.height,
            direction,
            align: "center",
            wordsPerLine: 3,
            seed: 2413,
          };
          const first = computeMotionLayout(layout, words, options);
          const second = computeMotionLayout(layout, words, options);
          assert.deepEqual(second, first);
          assert.equal(
            first.usedStackedFallback,
            false,
            `${layout} fell back for ${frame.width}x${frame.height} ${direction} with ${count} words`
          );
          assertSafeAndNonOverlapping(first, words, frame);
        }
      }
    }
  }
});

test("RTL Line reverses visual x order within each row without changing timed IDs", () => {
  const words = makeWords(4, "rtl");
  const result = computeMotionLayout("line", words, {
    frameWidth: 1080,
    frameHeight: 1920,
    direction: "rtl",
    align: "center",
    wordsPerLine: 4,
    seed: 1,
  });
  const x = new Map(result.placements.map((item) => [item.wordId, item.x]));
  assert.ok(x.get("rtl-0") > x.get("rtl-1"));
  assert.ok(x.get("rtl-1") > x.get("rtl-2"));
  assert.ok(x.get("rtl-2") > x.get("rtl-3"));
});

test("Line respects explicit line boundaries produced by timed word edits", () => {
  const words = makeWords(4, "ltr").map((word, index) => ({
    ...word,
    lineIndex: index < 2 ? 0 : 1,
  }));
  const result = computeMotionLayout("line", words, {
    frameWidth: 1080,
    frameHeight: 1920,
    direction: "ltr",
    align: "center",
    wordsPerLine: 4,
    seed: 1,
  });
  const y = new Map(result.placements.map((item) => [item.wordId, item.y]));
  assert.equal(y.get("ltr-0"), y.get("ltr-1"));
  assert.equal(y.get("ltr-2"), y.get("ltr-3"));
  assert.notEqual(y.get("ltr-1"), y.get("ltr-2"));
});

test("line spacing follows the caption line-height setting", () => {
  const words = makeWords(4, "ltr");
  const baseOptions = {
    frameWidth: 1080,
    frameHeight: 1920,
    direction: "ltr",
    align: "center",
    wordsPerLine: 2,
    seed: 1,
  };
  const compact = computeMotionLayout("line", words, {
    ...baseOptions,
    lineHeight: 1.1,
  });
  const loose = computeMotionLayout("line", words, {
    ...baseOptions,
    lineHeight: 1.8,
  });
  const compactY = new Map(compact.placements.map((item) => [item.wordId, item.y]));
  const looseY = new Map(loose.placements.map((item) => [item.wordId, item.y]));
  assert.ok(
    Math.abs(looseY.get("ltr-2") - looseY.get("ltr-0")) >
      Math.abs(compactY.get("ltr-2") - compactY.get("ltr-0"))
  );
});

test("Scatter is repeatable for a seed and changes when the seed changes", () => {
  const words = makeWords(8, "rtl");
  const options = {
    frameWidth: 1080,
    frameHeight: 1920,
    direction: "rtl",
    align: "center",
    wordsPerLine: 3,
    seed: 351,
  };
  const first = computeMotionLayout("scatter", words, options);
  const repeat = computeMotionLayout("scatter", words, options);
  const differentSeed = computeMotionLayout("scatter", words, {
    ...options,
    seed: 352,
  });
  assert.deepEqual(repeat, first);
  assert.notDeepEqual(differentSeed.placements, first.placements);
});

test("the solver reports stacked fallbacks instead of hiding them", () => {
  const result = computeMotionLayout("circle", makeWords(10, "ltr"), {
    frameWidth: 1080,
    frameHeight: 1920,
    direction: "ltr",
    align: "center",
    wordsPerLine: 3,
    seed: 1,
  });
  assert.equal(typeof result.usedStackedFallback, "boolean");
  assert.ok(result.minimumReadableFontPx >= 16);
});

test("word dragging clamps the entire measured word to the safe area", () => {
  const word = {
    id: "dragged",
    width: 100,
    height: 50,
    fontSize: 38,
    visualScale: 1,
  };
  const result = clampMotionWordToSafeArea(
    { wordId: word.id, x: 500, y: 400, rotation: 0, scale: 1 },
    word,
    1000,
    800,
    { x: 0, y: 0 }
  );
  assert.deepEqual(result, { x: 100, y: 65 });
});
