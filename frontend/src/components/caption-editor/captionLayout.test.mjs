import assert from "node:assert/strict";
import test from "node:test";
import {
  alignCaptionTokensToWords,
  chunkTimedWordsByPage,
  emphasisAnchorIsInChunk,
  emphasisFontFamily,
  percentToFramePx,
  referenceFontSizeToVideoPx,
  resolveCaptionDirection,
  resolveCaptionFontFamily,
  exportFontFamily,
  resolveAutoEmphasisAnchorWordId,
  resolveEmphasisEditAnchorWordId,
  screenToVideoPx,
  wrapAndFitText,
} from "./captionLayout.ts";

test("caption percentages resolve to display-frame pixels for portrait and landscape", () => {
  assert.deepEqual(percentToFramePx(50, 80, 1080, 1920), { x: 540, y: 1536 });
  assert.deepEqual(percentToFramePx(25.5, 10, 1920, 1080), { x: 489.6, y: 108 });
});

test("drag coordinates map from the rendered frame back to video pixels", () => {
  assert.deepEqual(
    screenToVideoPx(260, 170, { left: 100, top: 50, width: 320, height: 180 }, 1920, 1080),
    { x: 960, y: 720 }
  );
});

test("reference em sizes scale by displayed video height", () => {
  assert.equal(referenceFontSizeToVideoPx(38, 1920), 38 * (1920 / 1080));
  assert.equal(referenceFontSizeToVideoPx(38, 720), 38 * (720 / 1080));
});

test("caption direction follows the selected caption language", () => {
  assert.equal(resolveCaptionDirection("english", "direct"), "ltr");
  assert.equal(resolveCaptionDirection("roman_urdu", "transliterate"), "ltr");
  assert.equal(resolveCaptionDirection("urdu", "direct"), "rtl");
  assert.equal(resolveCaptionDirection(null, "direct"), "rtl");
  assert.equal(resolveCaptionDirection(null, "transliterate"), "ltr");
});

test("RTL preview uses a bare export-matching font family for canvas measurement", () => {
  const previewFont = resolveCaptionFontFamily("Arial Black", "rtl");
  assert.equal(previewFont, "Noto Sans Arabic");
  assert.equal(previewFont, exportFontFamily("Arial Black", "rtl"));
  assert.equal(resolveCaptionFontFamily("Arial Black", "ltr"), "Arial Black");
});

test("caption fitting wraps at whitespace and never splits an overlong word", () => {
  const fitted = wrapAndFitText("IPHONE CAMERA", 80, (line) => line.length * 20);
  assert.deepEqual(fitted, [
    { text: "IPHONE", scaleX: 2 / 3 },
    { text: "CAMERA", scaleX: 2 / 3 },
  ]);
});

test("Noun Pop chunks use timed word ids and keep emphasis on its anchor chunk", () => {
  const words = Array.from({ length: 8 }, (_, index) => ({
    id: `word-${index + 1}`,
    text: `word${index + 1}`,
    start: index,
    end: index + 1,
  }));
  const chunks = chunkTimedWordsByPage(words, 3);

  assert.deepEqual(chunks.map((chunk) => chunk.map((word) => word.id)), [
    ["word-1", "word-2", "word-3"],
    ["word-4", "word-5", "word-6"],
    ["word-7", "word-8"],
  ]);
  assert.equal(emphasisAnchorIsInChunk("word-5", chunks[0]), false);
  assert.equal(emphasisAnchorIsInChunk("word-5", chunks[1]), true);
  assert.equal(emphasisAnchorIsInChunk(null, chunks[1], 4.5), true);
});

test("Urdu alignment is exact-count only and custom emphasis is not transcript-filtered", () => {
  const words = [
    { id: "w1", text: "IPHONE", start: 0, end: 0.5 },
    { id: "w2", text: "camera", start: 0.5, end: 1 },
  ];

  assert.deepEqual(alignCaptionTokensToWords("آئی فون", words), [
    { wordId: "w1", text: "آئی" },
    { wordId: "w2", text: "فون" },
  ]);
  assert.equal(alignCaptionTokensToWords("آئی فون کیمرہ", words), null);
  assert.equal(resolveAutoEmphasisAnchorWordId("camera", "IPHONE camera", words), "w2");
  assert.equal(resolveAutoEmphasisAnchorWordId("typed", "IPHONE camera", words), null);
  assert.equal(resolveEmphasisEditAnchorWordId("w2", "typed", "IPHONE camera", words), "w2");
  assert.equal(resolveEmphasisEditAnchorWordId("w2", null, "IPHONE camera", words), "w2");
  assert.equal(emphasisAnchorIsInChunk("w1", [words[0]]), true);
  assert.equal(emphasisFontFamily("IPHONE"), "Anton");
  assert.equal(emphasisFontFamily("آئی فون"), "Noto Nastaliq Urdu");
});
