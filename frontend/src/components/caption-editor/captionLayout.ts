/**
 * Caption layout contract - the single set of rules the editor preview and the exported
 * video (ASS/libass, backend/app/services/video_export_service.py) must both follow.
 *
 *  - Persisted/API positions remain percentages for backward compatibility. Each renderer
 *    converts them to pixels on the rotation-corrected displayed-video stage before drawing.
 *  - Font size, letter spacing and outline are authored in reference pixels of a
 *    1080-pixel-high frame and scaled by videoHeight / 1080.
 *  - (x, y) is the vertical centre of the whole caption block; horizontally it is the
 *    centre / left edge / right edge of the block for text-align center / left / right
 *    (ASS \an5 / \an4 / \an6).
 *  - Lines break at `wordsPerLine` or explicit persisted word split boundaries.
 *    Nothing wraps automatically.
 *  - A line box is `lineHeight * tallestWordPx` high (CSS unitless line-height), and the
 *    stacked line boxes are centred on the anchor.
 *
 * The backend mirrors these functions; `caption_layout_golden.json` holds the shared
 * expected values that both test suites assert.
 */

export const LAYOUT_REFERENCE_HEIGHT = 1080;

export type CaptionTextAlign = "left" | "center" | "right";
export type CaptionDirection = "ltr" | "rtl";
export type CaptionWordLayout =
  | "uniform"
  | "center-pop"
  | "first-pop"
  | "last-pop"
  | "alternate-color"
  | "staggered";

export function resolveCaptionDirection(
  captionLanguage: string | null,
  method: string | null
): CaptionDirection {
  if (captionLanguage === "urdu") return "rtl";
  if (captionLanguage === "english" || captionLanguage === "roman_urdu") return "ltr";
  return method === "direct" ? "rtl" : "ltr";
}

/** Factor that converts reference pixels to real pixels of a frame `frameHeight` high. */
export function layoutScale(frameHeight: number): number {
  return frameHeight / LAYOUT_REFERENCE_HEIGHT;
}

/** Authored CSS em-size in reference pixels -> CSS em-size on a video-pixel stage. */
export function referenceFontSizeToVideoPx(fontSize: number, videoHeight: number): number {
  return fontSize * layoutScale(videoHeight);
}

/** Half-open [start, end) index ranges of each line when `count` items break every `perLine`. */
export function lineSlices(count: number, perLine: number): Array<[number, number]> {
  const step = Math.max(1, Math.floor(perLine) || 1);
  const slices: Array<[number, number]> = [];
  for (let start = 0; start < count; start += step) {
    slices.push([start, Math.min(start + step, count)]);
  }
  return slices;
}

/** Lines-per-screen choices offered in the caption tools. */
export const LINES_PER_SCREEN_OPTIONS = [1, 2, 3] as const;
export type LinesPerScreen = (typeof LINES_PER_SCREEN_OPTIONS)[number];
export const DEFAULT_LINES_PER_SCREEN: LinesPerScreen = 2;

const clampLines = (lines: number): LinesPerScreen => {
  const whole = Math.floor(Number.isFinite(lines) ? lines : DEFAULT_LINES_PER_SCREEN);
  return Math.min(3, Math.max(1, whole)) as LinesPerScreen;
};

/** Words on each line when a screen of `wordsPerPage` words is split into `lines` lines. */
export function wordsPerLineForLines(wordsPerPage: number, lines: number): number {
  const page = Math.max(1, Math.floor(wordsPerPage) || 1);
  return Math.max(1, Math.ceil(page / clampLines(lines)));
}

/** How many lines a full screen really occupies when lines break every `wordsPerLine` words. */
export function linesOnScreen(wordsPerPage: number, wordsPerLine: number): number {
  const page = Math.max(1, Math.floor(wordsPerPage) || 1);
  const step = Math.max(1, Math.floor(wordsPerLine) || 1);
  return Math.ceil(page / step);
}

/** Whether a full screen of `wordsPerPage` words can be laid out on exactly `lines` lines. */
export function canFillLines(wordsPerPage: number, lines: number): boolean {
  const wanted = clampLines(lines);
  return linesOnScreen(wordsPerPage, wordsPerLineForLines(wordsPerPage, wanted)) === wanted;
}

/** Largest line count <= `requested` that a screen of `wordsPerPage` words can really fill. */
export function resolveLinesPerScreen(wordsPerPage: number, requested: number): LinesPerScreen {
  for (let lines = clampLines(requested); lines > 1; lines -= 1) {
    if (canFillLines(wordsPerPage, lines)) return lines as LinesPerScreen;
  }
  return 1;
}

/** Lines that best reproduce an older "words per line" value (saved styles, templates). */
export function linesForWordsPerLine(wordsPerPage: number, wordsPerLine: number): LinesPerScreen {
  return resolveLinesPerScreen(wordsPerPage, linesOnScreen(wordsPerPage, wordsPerLine));
}

export function chunkIntoLines<T>(
  items: readonly T[],
  perLine: number,
  breaksBefore?: (item: T, index: number) => boolean
): T[][] {
  if (!breaksBefore) {
    return lineSlices(items.length, perLine).map(([start, end]) => items.slice(start, end));
  }

  const step = Math.max(1, Math.floor(perLine) || 1);
  const lines: T[][] = [];
  let start = 0;
  while (start < items.length) {
    let end = start + 1;
    while (
      end < items.length &&
      end - start < step &&
      !breaksBefore(items[end], end)
    ) {
      end += 1;
    }
    lines.push(items.slice(start, end));
    start = end;
  }
  return lines;
}

type CaptionWordBreak = {
  lineBreakBefore?: boolean;
  lineBreakAfter?: boolean;
};

export function chunkCaptionWordsIntoLines<T extends CaptionWordBreak>(
  words: readonly T[],
  perLine: number,
  direction: CaptionDirection
): T[][] {
  const step = Math.max(1, Math.floor(perLine) || 1);
  const lines: T[][] = [];

  const explicitLines = (lineWords: readonly T[]) => {
    const result: T[][] = [];
    let line: T[] = [];
    for (let index = 0; index < lineWords.length; index += 1) {
      const word = lineWords[index];
      const previousWord = lineWords[index - 1];
      if (
        line.length > 0 &&
        (word.lineBreakBefore || previousWord?.lineBreakAfter)
      ) {
        result.push(line);
        line = [];
      }
      line.push(word);
      if (word.lineBreakAfter) {
        result.push(line);
        line = [];
      }
    }
    if (line.length > 0) result.push(line);
    return result;
  };

  for (let start = 0; start < words.length; start += step) {
    const naturalLine = words.slice(start, start + step);
    const isolatedWords = naturalLine.filter(
      (word) => word.lineBreakBefore && word.lineBreakAfter
    );

    if (isolatedWords.length > 0) {
      const isolatedIds = new Set(isolatedWords);
      const remainingWords = naturalLine.filter((word) => !isolatedIds.has(word));
      const remainingLines = explicitLines(remainingWords);

      if (direction === "rtl") {
        lines.push(...isolatedWords.map((word) => [word]));
        lines.push(...remainingLines);
      } else {
        lines.push(...remainingLines);
        lines.push(...isolatedWords.map((word) => [word]));
      }
      continue;
    }

    lines.push(...explicitLines(naturalLine));
  }

  return lines;
}

/** Per-word visual emphasis shared with the export's word-layout rules. */
export function wordLayoutStyle(
  layout: CaptionWordLayout,
  index: number,
  count: number,
  weight: number
): { scale: number; weight: number; emphasisColor: boolean } {
  if ((layout === "center-pop" && index === Math.floor(count / 2)) ||
      (layout === "first-pop" && index === 0) ||
      (layout === "last-pop" && index === count - 1)) {
    return { scale: 1.4, weight: 900, emphasisColor: true };
  }
  if (layout === "alternate-color" && index === Math.floor(count / 2)) {
    return { scale: 1.2, weight: 900, emphasisColor: false };
  }
  if (layout === "staggered") {
    return index % 2 === 0
      ? { scale: 1.2, weight: 900, emphasisColor: false }
      : { scale: 0.85, weight, emphasisColor: false };
  }
  return { scale: 1, weight, emphasisColor: false };
}

/** Wrap only between words and horizontally fit each resulting line. */
export function wrapAndFitText(
  text: string,
  maxWidth: number,
  measureText: (line: string) => number
): Array<{ text: string; scaleX: number }> {
  const words = text.split(/\s+/u).filter(Boolean);
  if (words.length === 0) return [];

  const lines: string[] = [];
  let current = "";
  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (current && measureText(candidate) > maxWidth) {
      lines.push(current);
      current = word;
    } else {
      current = candidate;
    }
  }
  if (current) lines.push(current);

  return lines.map((line) => {
    const width = measureText(line);
    return { text: line, scaleX: width > 0 ? Math.min(1, maxWidth / width) : 1 };
  });
}

/** Height of one line box: line-height times the tallest word on the line. */
export function linePitch(wordSizesPx: readonly number[], lineHeight: number): number {
  return lineHeight * Math.max(0, ...wordSizesPx);
}

/** Vertical centre of each line relative to the centre of the whole stacked block. */
export function lineCentres(pitches: readonly number[]): number[] {
  const total = pitches.reduce((sum, pitch) => sum + pitch, 0);
  let cursor = -total / 2;
  return pitches.map((pitch) => {
    const centre = cursor + pitch / 2;
    cursor += pitch;
    return centre;
  });
}

/** ASS alignment tag that anchors the block (vertical middle; left/centre/right edge). */
export function assAlignment(textAlign: CaptionTextAlign): 4 | 5 | 6 {
  return textAlign === "left" ? 4 : textAlign === "right" ? 6 : 5;
}

/** CSS transform that puts the anchor point of an absolutely positioned block where ASS does. */
export function anchorTransform(textAlign: CaptionTextAlign): string {
  if (textAlign === "left") return "translate(0, -50%)";
  if (textAlign === "right") return "translate(-100%, -50%)";
  return "translate(-50%, -50%)";
}

/** `align-items` value that lines up the rows of a column flex block like `text-align`. */
export function rowAlignment(textAlign: CaptionTextAlign): "flex-start" | "center" | "flex-end" {
  return textAlign === "left" ? "flex-start" : textAlign === "right" ? "flex-end" : "center";
}

export function clampPercent(value: number): number {
  return Math.max(0, Math.min(100, value));
}

/** Percent position inside a frame -> pixels inside that frame (what ASS `\pos` receives). */
export function percentToFramePx(
  xPercent: number,
  yPercent: number,
  frameWidth: number,
  frameHeight: number
): { x: number; y: number } {
  return {
    x: (clampPercent(xPercent) / 100) * frameWidth,
    y: (clampPercent(yPercent) / 100) * frameHeight,
  };
}

/** Pointer coordinates in the rendered frame -> pixel coordinates on the video stage. */
export function screenToVideoPx(
  clientX: number,
  clientY: number,
  frameRect: Pick<DOMRect, "left" | "top" | "width" | "height">,
  frameWidth: number,
  frameHeight: number
): { x: number; y: number } {
  if (
    frameRect.width <= 0 ||
    frameRect.height <= 0 ||
    frameWidth <= 0 ||
    frameHeight <= 0
  ) {
    throw new RangeError("Rendered and video frame dimensions must be positive.");
  }
  return {
    x: ((clientX - frameRect.left) / frameRect.width) * frameWidth,
    y: ((clientY - frameRect.top) / frameRect.height) * frameHeight,
  };
}

/**
 * Font the export draws RTL captions with when the chosen font has no Urdu letters
 * (backend `_urdu_safe_font_family`). The preview must measure words with the same font,
 * otherwise words overlap in the exported video. Return a bare family name because callers
 * embed it in a quoted canvas font shorthand.
 */
export const RTL_DEFAULT_FONT = "Noto Sans Arabic";
/** Packaged fonts that contain every Urdu letter. The other packaged fonts do not. */
const URDU_CAPTION_FONTS: ReadonlySet<string> = new Set([
  "Noto Sans Arabic",
  "Noto Nastaliq Urdu",
  "Gulzar",
  "IBM Plex Sans Arabic",
  "Harmattan",
  "Scheherazade New",
  "Lateef",
  "Lalezar",
  "Rakkas",
]);

/** Style-level font family exactly as the export will resolve it. */
export function resolveCaptionFontFamily(
  fontFamily: string,
  direction: CaptionDirection,
  isCustomFont = false
): string {
  if (direction === "rtl" && !isCustomFont && !URDU_CAPTION_FONTS.has(fontFamily)) {
    return RTL_DEFAULT_FONT;
  }
  return fontFamily;
}

/** Same rule for a font chosen for a single word: only Arabic-script words are swapped. */
export function resolveWordFontFamily(
  fontFamily: string,
  text: string,
  isCustomFont = false
): string {
  return resolveCaptionFontFamily(
    fontFamily,
    /\p{Script=Arabic}/u.test(text) ? "rtl" : "ltr",
    isCustomFont
  );
}

/** The exact family name the export swaps to (for contract tests). */
export function exportFontFamily(fontFamily: string, direction: CaptionDirection): string {
  return resolveCaptionFontFamily(fontFamily, direction);
}

export type TimedWordAnchor = {
  id: string;
  text: string;
  start?: number;
  end?: number;
};

export function chunkTimedWordsByPage<T extends Pick<TimedWordAnchor, "id">>(
  words: readonly T[],
  wordsPerPage: number
): T[][] {
  const pageSize = Math.max(1, Math.floor(wordsPerPage) || 1);
  const chunks: T[][] = [];
  for (let start = 0; start < words.length; start += pageSize) {
    chunks.push(words.slice(start, start + pageSize));
  }
  return chunks;
}

/** Match Urdu whitespace tokens to timed words by order; never invent a partial mapping. */
export function alignCaptionTokensToWords(
  text: string | null | undefined,
  words: readonly TimedWordAnchor[]
): Array<{ wordId: string; text: string }> | null {
  const tokens = text?.trim().split(/\s+/u).filter(Boolean) ?? [];
  if (tokens.length !== words.length) return null;
  return words.map((word, index) => ({ wordId: word.id, text: tokens[index] }));
}

/** Resolve an auto-detected Roman emphasis to a timed word without guessing across count mismatches. */
export function resolveAutoEmphasisAnchorWordId(
  emphasis: string | null | undefined,
  romanText: string | null | undefined,
  words: readonly TimedWordAnchor[]
): string | null {
  if (!emphasis || !romanText || words.length === 0) return null;
  const target = emphasis.normalize("NFKC").toLocaleLowerCase();
  const directMatch = words.find(
    (word) => word.text.normalize("NFKC").toLocaleLowerCase() === target
  );
  if (directMatch) return directMatch.id;

  const tokens = romanText.match(/[\p{L}\p{N}_]+/gu) ?? [];
  const emphasisIndex = tokens.findIndex(
    (token) => token.normalize("NFKC").toLocaleLowerCase() === target
  );
  return emphasisIndex >= 0 && tokens.length === words.length
    ? words[emphasisIndex]?.id ?? null
    : null;
}

export function resolveEmphasisEditAnchorWordId(
  existingAnchorWordId: string | null | undefined,
  emphasis: string | null | undefined,
  romanText: string | null | undefined,
  words: readonly TimedWordAnchor[]
): string | null {
  return existingAnchorWordId ?? resolveAutoEmphasisAnchorWordId(emphasis, romanText, words);
}

export function emphasisAnchorIsInChunk(
  anchorWordId: string | null | undefined,
  chunkWords: readonly Pick<TimedWordAnchor, "id" | "start" | "end">[],
  anchorTime?: number | null
): boolean {
  if (anchorWordId) return chunkWords.some((word) => word.id === anchorWordId);
  return (
    typeof anchorTime === "number" &&
    chunkWords.some(
      (word) =>
        typeof word.start === "number" &&
        typeof word.end === "number" &&
        word.start <= anchorTime &&
        anchorTime < word.end
    )
  );
}

export function emphasisFontFamily(text: string): "Anton" | "Noto Nastaliq Urdu" {
  return /\p{Script=Arabic}/u.test(text) ? "Noto Nastaliq Urdu" : "Anton";
}