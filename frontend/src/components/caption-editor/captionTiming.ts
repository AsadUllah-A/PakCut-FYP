/**
 * Pure timing logic for the caption timeline.
 *
 * Everything here is framework-free and side-effect-free so it can be unit
 * tested and shared between the timeline drag handlers, the numeric Start/End
 * fields and keyboard nudging.
 *
 * Invariants every function preserves:
 *  1. caption.start < caption.end (at least the minimum duration)
 *  2. every word lies inside [caption.start, caption.end]
 *  3. captions never overlap their neighbours (the editor shows one caption at
 *     a time, so overlap would make the preview and export ambiguous)
 *  4. times are rounded to milliseconds
 */

export const MIN_CAPTION_DURATION = 0.1;
export const MIN_WORD_DURATION = 0.02;
const EPSILON = 0.0005;

export type TimedWord = {
  id: string;
  text: string;
  start: number;
  end: number;
  lineBreakBefore?: boolean;
  lineBreakAfter?: boolean;
  style?: {
    fontFamily?: string;
    fontWeight?: number;
    textSize?: number;
    color?: string;
    fontAssetId?: string;
  };
};
export type TimedCaption = {
  id: string;
  text: string;
  start: number;
  end: number;
  words: TimedWord[];
};

export type LowerReason = "previous" | "media-start";
export type UpperReason = "next" | "media-end";
export type ClampReason = LowerReason | UpperReason | "min-duration";

/** The free range a caption may occupy without touching its neighbours. */
export type TimingBounds = {
  lower: number;
  upper: number;
  lowerReason: LowerReason;
  upperReason: UpperReason;
};

export type TimingResult<T> = { caption: T; clampedBy: ClampReason | null };
export type CaptionSplitResult<T> =
  | { ok: true; captions: T[]; createdCaption: T }
  | { ok: false; error: string };

export const roundTime = (value: number): number => Math.round(value * 1000) / 1000;

/** Round DOWN to a millisecond, so a bound never ends up past the media duration. */
const floorTime = (value: number): number => Math.floor(value * 1000 + 1e-6) / 1000;

const clamp = (value: number, lower: number, upper: number): number =>
  Math.min(Math.max(value, lower), upper);

export function sortCaptions<T extends TimedCaption>(captions: readonly T[]): T[] {
  return [...captions].sort((a, b) => a.start - b.start || a.end - b.end);
}

/** Split a caption immediately before a selected word without changing word timings. */
export function splitCaptionAtWord<T extends TimedCaption>(
  captions: readonly T[],
  captionId: string,
  wordId: string,
  newCaptionId: string
): CaptionSplitResult<T> {
  const caption = captions.find((item) => item.id === captionId);
  if (!caption) return { ok: false, error: "The selected caption no longer exists." };
  if (!newCaptionId || captions.some((item) => item.id === newCaptionId)) {
    return { ok: false, error: "A unique caption ID could not be created." };
  }

  const splitIndex = caption.words.findIndex((word) => word.id === wordId);
  if (splitIndex < 0) return { ok: false, error: "The selected word no longer exists." };
  if (splitIndex === 0) {
    return {
      ok: false,
      error: "To split near the beginning, select the second word or a later word.",
    };
  }

  const splitWord = caption.words[splitIndex];
  const beforeWords = caption.words.slice(0, splitIndex);
  const afterWords = caption.words.slice(splitIndex);
  const splitTime = splitWord.start;

  if (
    !Number.isFinite(splitTime) ||
    splitTime <= caption.start ||
    splitTime >= caption.end ||
    splitTime - caption.start < MIN_CAPTION_DURATION ||
    caption.end - splitTime < MIN_CAPTION_DURATION
  ) {
    return {
      ok: false,
      error: "This split would create a caption shorter than the minimum duration.",
    };
  }
  if (
    beforeWords.some((word) => word.end > splitTime) ||
    afterWords.some((word) => word.start < splitTime || word.end > caption.end)
  ) {
    return {
      ok: false,
      error: "The word timings overlap the split point, so the caption cannot be split safely.",
    };
  }

  const originalCaption = {
    ...caption,
    end: splitTime,
    text: beforeWords.map((word) => word.text).join(" "),
    words: beforeWords,
  };
  const createdCaption = {
    ...caption,
    id: newCaptionId,
    start: splitTime,
    text: afterWords.map((word) => word.text).join(" "),
    words: afterWords,
  };
  const nextCaptions = captions.flatMap((item) =>
    item.id === captionId ? [originalCaption, createdCaption] : [item]
  );

  return {
    ok: true,
    captions: sortCaptions(nextCaptions),
    createdCaption,
  };
}

/**
 * Free range for every caption, computed in one pass.
 *
 * The range is always widened to include the caption's current extent, so a
 * caption that already overlaps its neighbour (possible in raw ASR output) is
 * never forced to jump when the user merely selects or nudges it.
 */
export function computeAllBounds<T extends TimedCaption>(
  captions: readonly T[],
  mediaDuration: number
): Map<string, TimingBounds> {
  const sorted = sortCaptions(captions);
  const bounds = new Map<string, TimingBounds>();
  const hasMedia = Number.isFinite(mediaDuration) && mediaDuration > 0;
  const mediaEnd = hasMedia ? floorTime(mediaDuration) : Infinity;

  sorted.forEach((caption, index) => {
    const previous = sorted[index - 1];
    const next = sorted[index + 1];
    const lowerCandidate = previous ? previous.end : 0;
    const upperCandidate = next ? next.start : mediaEnd;

    bounds.set(caption.id, {
      lower: Math.min(lowerCandidate, caption.start),
      upper: Math.max(upperCandidate, caption.end),
      lowerReason: previous ? "previous" : "media-start",
      upperReason: next ? "next" : "media-end",
    });
  });

  return bounds;
}

/** Shortest allowed duration: never shorter than the caption already is. */
export function minCaptionDuration(caption: TimedCaption): number {
  const wanted = Math.max(MIN_CAPTION_DURATION, caption.words.length * MIN_WORD_DURATION);
  return Math.min(wanted, caption.end - caption.start);
}

function wordExtent(words: readonly TimedWord[]): { first: number; last: number } {
  let first = Infinity;
  let last = -Infinity;
  for (const word of words) {
    if (word.start < first) first = word.start;
    if (word.end > last) last = word.end;
  }
  return { first, last };
}

/** Spread words evenly over [a, b]. */
function distributeWords<W extends TimedWord>(words: readonly W[], a: number, b: number): W[] {
  const step = (b - a) / words.length;
  return words.map((word, index) => ({
    ...word,
    start: roundTime(a + index * step),
    end: index === words.length - 1 ? roundTime(b) : roundTime(a + (index + 1) * step),
  }));
}

/**
 * Map the words' own extent onto [a, b]. Falls back to an even spread when
 * proportional scaling would squash a word below the minimum duration.
 */
export function retimeWords<W extends TimedWord>(words: readonly W[], a: number, b: number): W[] {
  if (words.length === 0) return [];
  const { first, last } = wordExtent(words);
  const span = last - first;
  const target = b - a;
  const minWord = Math.min(MIN_WORD_DURATION, target / words.length);

  if (span > EPSILON) {
    const ratio = target / span;
    const scaled = words.map((word) => ({
      ...word,
      start: roundTime(a + (word.start - first) * ratio),
      end: roundTime(a + (word.end - first) * ratio),
    }));
    if (scaled.every((word) => word.end > word.start && word.end - word.start >= minWord - 0.0011)) {
      return scaled;
    }
  }
  return distributeWords(words, a, b);
}

/**
 * Set the caption window. Words are left untouched when they still fit (pure
 * padding change = lossless). When the new window would cut into the spoken
 * words, only then are the words re-timed so that they stay inside it.
 */
function applyWindow<T extends TimedCaption>(caption: T, startInput: number, endInput: number): T {
  const start = roundTime(startInput);
  const end = roundTime(endInput);

  if (caption.words.length === 0) return { ...caption, start, end };

  const { first, last } = wordExtent(caption.words);
  if (first >= start - EPSILON && last <= end + EPSILON) {
    return { ...caption, start, end };
  }

  let a = Math.max(first, start);
  let b = Math.min(last, end);
  if (b - a < caption.words.length * MIN_WORD_DURATION) {
    a = start;
    b = end;
  }
  return { ...caption, start, end, words: retimeWords(caption.words, a, b) as T["words"] };
}

/** Shift the whole caption (window + words) by delta seconds. */
export function moveCaption<T extends TimedCaption>(
  caption: T,
  deltaSeconds: number,
  bounds: TimingBounds
): TimingResult<T> {
  const length = caption.end - caption.start;
  const minStart = bounds.lower;
  const maxStart = bounds.upper - length;
  const desired = caption.start + deltaSeconds;

  let start = desired;
  let clampedBy: ClampReason | null = null;
  if (desired < minStart - EPSILON) {
    start = minStart;
    clampedBy = bounds.lowerReason;
  } else if (desired > maxStart + EPSILON) {
    start = maxStart;
    clampedBy = bounds.upperReason;
  }

  const applied = start - caption.start;
  if (Math.abs(applied) < 1e-9) return { caption, clampedBy };

  const shift = (time: number) => roundTime(time + applied);
  return {
    caption: {
      ...caption,
      start: shift(caption.start),
      end: shift(caption.end),
      words: caption.words.map((word) => ({
        ...word,
        start: shift(word.start),
        end: shift(word.end),
      })) as T["words"],
    },
    clampedBy,
  };
}

/** Trim / extend the left edge. */
export function resizeCaptionStart<T extends TimedCaption>(
  caption: T,
  requestedStart: number,
  bounds: TimingBounds
): TimingResult<T> {
  const maxStart = caption.end - minCaptionDuration(caption);
  let start = requestedStart;
  let clampedBy: ClampReason | null = null;

  if (start < bounds.lower) {
    start = bounds.lower;
    clampedBy = bounds.lowerReason;
  }
  if (start > maxStart) {
    start = maxStart;
    clampedBy = "min-duration";
  }

  start = roundTime(start);
  if (Math.abs(start - caption.start) < 1e-9) return { caption, clampedBy };
  return { caption: applyWindow(caption, start, caption.end), clampedBy };
}

/** Trim / extend the right edge. */
export function resizeCaptionEnd<T extends TimedCaption>(
  caption: T,
  requestedEnd: number,
  bounds: TimingBounds
): TimingResult<T> {
  const minEnd = caption.start + minCaptionDuration(caption);
  let end = requestedEnd;
  let clampedBy: ClampReason | null = null;

  if (end > bounds.upper) {
    end = bounds.upper;
    clampedBy = bounds.upperReason;
  }
  if (end < minEnd) {
    end = minEnd;
    clampedBy = "min-duration";
  }

  end = roundTime(end);
  if (Math.abs(end - caption.end) < 1e-9) return { caption, clampedBy };
  return { caption: applyWindow(caption, caption.start, end), clampedBy };
}

/** Snap a time to the nearest target within threshold seconds (0 disables). */
export function snapTime(value: number, targets: readonly number[], threshold: number): number {
  if (threshold <= 0) return value;
  let best = value;
  let bestDistance = threshold;
  for (const target of targets) {
    const distance = Math.abs(target - value);
    if (distance <= bestDistance) {
      best = target;
      bestDistance = distance;
    }
  }
  return best;
}

/** Adjust a move delta so that either edge of the caption lands on a snap target. */
export function snapMoveDelta(
  caption: TimedCaption,
  delta: number,
  targets: readonly number[],
  threshold: number
): number {
  if (threshold <= 0) return delta;
  let best = delta;
  let bestDistance = threshold;
  for (const target of targets) {
    for (const edge of [caption.start, caption.end]) {
      const candidate = target - edge;
      const distance = Math.abs(candidate - delta);
      if (distance <= bestDistance) {
        best = candidate;
        bestDistance = distance;
      }
    }
  }
  return best;
}

/** Find a gap for a new caption at/after `atTime`; null when there is no room. */
export function findFreeSlot(
  captions: readonly TimedCaption[],
  atTime: number,
  mediaDuration: number,
  desiredDuration = 2
): { start: number; end: number } | null {
  const sorted = sortCaptions(captions);
  let start = Math.max(0, atTime);

  for (const caption of sorted) {
    if (start >= caption.start - EPSILON && start < caption.end - EPSILON) start = caption.end;
  }

  const next = sorted.find((caption) => caption.start >= start - EPSILON);
  const limit = Math.min(
    next ? next.start : Infinity,
    Number.isFinite(mediaDuration) && mediaDuration > 0 ? floorTime(mediaDuration) : Infinity
  );
  const end = Math.min(start + desiredDuration, limit);

  if (end - start < MIN_CAPTION_DURATION - EPSILON) return null;
  return { start: roundTime(start), end: roundTime(end) };
}

// ---------------------------------------------------------------------------
// Persistence snapshot (what is sent to PUT /captions/timeline)
// ---------------------------------------------------------------------------

export type CaptionSegmentSnapshot = {
  id: string;
  start: number;
  end: number;
  text: string;
  words: Array<{
    id: string;
    word: string;
    start: number;
    end: number;
    line_break_before: boolean;
    line_break_after: boolean;
    font_family?: string;
    font_weight?: number;
    text_size?: number;
    color?: string;
    font_asset_id?: string;
  }>;
};

/**
 * Canonical, sorted, millisecond-rounded copy of the timeline. Captions with
 * blank text are not persisted (they cannot be displayed or exported), and
 * words are clamped into their caption so the server never sees a stray value.
 */
export function buildSegmentSnapshot(captions: readonly TimedCaption[]): CaptionSegmentSnapshot[] {
  return sortCaptions(captions)
    .filter((caption) => caption.text.trim().length > 0)
    .map((caption) => {
      const start = roundTime(caption.start);
      const end = roundTime(caption.end);
      const words: CaptionSegmentSnapshot["words"] = [];
      for (const word of caption.words) {
        const text = word.text.trim();
        const wordStart = clamp(roundTime(word.start), start, end);
        const wordEnd = clamp(roundTime(word.end), start, end);
        if (text && wordEnd > wordStart) {
          words.push({
            id: word.id,
            word: text,
            start: wordStart,
            end: wordEnd,
            line_break_before: word.lineBreakBefore ?? false,
            line_break_after: word.lineBreakAfter ?? false,
            ...(word.style?.fontFamily ? { font_family: word.style.fontFamily } : {}),
            ...(word.style?.fontWeight !== undefined ? { font_weight: word.style.fontWeight } : {}),
            ...(word.style?.textSize !== undefined ? { text_size: word.style.textSize } : {}),
            ...(word.style?.color ? { color: word.style.color } : {}),
            ...(word.style?.fontAssetId ? { font_asset_id: word.style.fontAssetId } : {}),
          });
        }
      }
      return { id: caption.id, start, end, text: caption.text.trim(), words };
    });
}

export const snapshotSignature = (snapshot: readonly CaptionSegmentSnapshot[]): string =>
  JSON.stringify(snapshot);

// ---------------------------------------------------------------------------
// Time formatting / parsing
// ---------------------------------------------------------------------------

export const formatTimecode = (seconds: number): string => Math.max(0, seconds).toFixed(2);

/** Accepts "6.8", "6,8", ".5", "1:05.5" and "0:01:05". Returns null when invalid. */
export function parseTimecode(input: string): number | null {
  const text = input.trim().replace(",", ".");
  if (!text) return null;
  const parts = text.split(":");
  if (parts.length > 3) return null;

  let total = 0;
  for (const part of parts) {
    if (!/^(\d+\.?\d*|\.\d+)$/.test(part)) return null;
    total = total * 60 + Number(part);
  }
  return Number.isFinite(total) ? total : null;
}

export function formatRulerLabel(seconds: number): string {
  const whole = Math.round(seconds);
  const minutes = Math.floor(whole / 60);
  const rest = whole % 60;
  return `${minutes.toString().padStart(2, "0")}:${rest.toString().padStart(2, "0")}`;
}

/** Ruler tick spacing (seconds) so that labels are at least ~64px apart. */
export function getRulerStep(pxPerSecond: number): number {
  const steps = [1, 2, 5, 10, 15, 30, 60, 120, 300, 600];
  return steps.find((step) => step * pxPerSecond >= 64) ?? steps[steps.length - 1];
}