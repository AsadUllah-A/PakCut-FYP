import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { activeTextIndex, hasExactWordTiming, keywordTimeline, urduTimeline } from "./wordLayers.ts";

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
      romanText: item.roman,
      urduText: item.urdu,
      words: item.word_starts.map((start) => ({ start })),
    };
    assertTimeline(keywordTimeline(caption), item.keywords);
    assertTimeline(urduTimeline(caption, item.words_per_page), item.pages);
  });
}

test("the visible word changes exactly at the next word's start", () => {
  const timeline = [
    { text: "a", start: 1, end: 2 },
    { text: "b", start: 2, end: 3 },
  ];
  assert.equal(activeTextIndex(timeline, 0.5), 0);
  assert.equal(activeTextIndex(timeline, 1.99), 0);
  assert.equal(activeTextIndex(timeline, 2), 1);
  assert.equal(activeTextIndex([], 1), -1);
});

test("exact timing needs equal Roman, Urdu and spoken word counts", () => {
  const caption = { start: 0, end: 2, words: [{ start: 0 }, { start: 1 }] };
  assert.equal(hasExactWordTiming({ ...caption, romanText: "a b", urduText: "ا ب" }), true);
  assert.equal(hasExactWordTiming({ ...caption, romanText: "a b c", urduText: "ا ب" }), false);
});
