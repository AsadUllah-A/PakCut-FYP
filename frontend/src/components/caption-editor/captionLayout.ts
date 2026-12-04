/**
 * Caption layout contract - the single set of rules the editor preview and the exported
 * video (ASS/libass, backend/app/services/video_export_service.py) must both follow.
 *
 *  - Positions are percentages (0-100) of the *displayed video frame* (not of the
 *    letterboxed preview container, not of CSS pixels, not of the source resolution).
 *  - Font size, letter spacing and outline are authored in "reference pixels" of a
 *    1080-pixel-high frame and scaled by frameHeight / 1080.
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

/** Factor that converts reference pixels to real pixels of a frame `frameHeight` high. */
export function layoutScale(frameHeight: number): number {
  return frameHeight / LAYOUT_REFERENCE_HEIGHT;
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

/**
 * Font the export draws RTL captions with when the user left the default sans-serif.
 * (backend `_render_style`: RTL + sans-serif/Arial -> Noto Sans Arabic). The app must load
 * this font for the preview to match; otherwise the browser falls back to `sans-serif`.
 */
export const RTL_DEFAULT_FONT = "Noto Sans Arabic";
const RTL_SWAPPED_FONTS: ReadonlySet<string> = new Set(["sans-serif", "Arial", "Arial Bold"]);

/** Style-level font family exactly as the export will resolve it. */
export function resolveCaptionFontFamily(fontFamily: string, direction: CaptionDirection): string {
  if (direction === "rtl" && RTL_SWAPPED_FONTS.has(fontFamily)) {
    return `"${RTL_DEFAULT_FONT}", sans-serif`;
  }
  return fontFamily;
}

/** The exact family name the export swaps to (for contract tests). */
export function exportFontFamily(fontFamily: string, direction: CaptionDirection): string {
  return direction === "rtl" && RTL_SWAPPED_FONTS.has(fontFamily) ? RTL_DEFAULT_FONT : fontFamily;
}