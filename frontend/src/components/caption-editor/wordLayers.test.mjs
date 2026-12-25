import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { activeTextIndex, urduTimeline } from "./wordLayers.ts";

const golden = JSON.parse(
  readFileSync(
    new URL("../../../../backend/tests/fixtures/word_layers_golden.json", import.meta.url),
    "utf8"
  )
);

const assertTimeline = (actual, expected) => {
  assert.deepEqual(actual.map((item) => item.text), expected.map(([text]) => text));
  actual.forEach((item, index) => {
    assert.ok(Math.abs(item.start - expected[index][1]) < 1e-9);
    assert.ok(Math.abs(item.end - expected[index][2]) < 1e-9);
  });
};

for (const item of golden.cases) {
  test(`preview matches the export: ${item.name}`, () => {
    const caption = {
      start: item.start,
      end: item.end,
      urduText: item.urdu,
      words: item.word_starts.map((start) => ({ start })),
    };
    assertTimeline(urduTimeline(caption, item.words_per_page), item.pages);
  });
}

test("the visible line changes exactly at the next line's start", () => {
  const timeline = [
    { text: "a", start: 1, end: 2 },
    { text: "b", start: 2, end: 3 },
  ];
  assert.equal(activeTextIndex(timeline, 0.5), 0);
  assert.equal(activeTextIndex(timeline, 1.99), 0);
  assert.equal(activeTextIndex(timeline, 2), 1);
  assert.equal(activeTextIndex([], 1), -1);
});
