/**
 * Timing rules of the Word Layers template: one Urdu line stays on screen while the matching
 * Roman Urdu words change behind it.
 *
 * The export applies the same rules in backend/app/services/word_layers_layout.py. Keep both
 * in sync with backend/tests/fixtures/word_layers_golden.json.
 */

export type TimedText = { text: string; start: number; end: number };

type TimedCaption = {
  start: number;
  end: number;
  romanText?: string | null;
  urduText?: string | null;
  words: ReadonlyArray<{ start: number }>;
};

const splitWords = (text: string | null | undefined) =>
  (text ?? "").split(/\s+/u).filter(Boolean);

const textLength = (text: string) => Array.from(text).length;

/** Punctuation around a word is not drawn in the oversized layer: "karo!" -> "karo". */
export function romanKeywords(romanText: string | null | undefined): string[] {
  return splitWords(romanText)
    .map((token) => token.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, ""))
    .filter(Boolean);
}

/** Real word timestamps when the counts match, otherwise time shared by word length. */
function tokenStarts(tokens: string[], caption: TimedCaption): number[] {
  const { start, end } = caption;
  if (tokens.length === caption.words.length) {
    const starts = caption.words.map((word) => word.start).sort((a, b) => a - b);
    return starts.map((value, index) =>
      index === 0 ? start : Math.min(Math.max(value, start), end)
    );
  }
  const total = tokens.reduce((sum, token) => sum + textLength(token), 0);
  let used = 0;
  return tokens.map((token) => {
    const value = start + ((end - start) * used) / total;
    used += textLength(token);
    return value;
  });
}

const untilNext = (texts: string[], starts: number[], end: number): TimedText[] =>
  texts.map((text, index) => ({
    text,
    start: starts[index],
    end: starts[index + 1] ?? end,
  }));

/** Roman words, each visible until the next one replaces it. */
export function keywordTimeline(caption: TimedCaption): TimedText[] {
  const tokens = romanKeywords(caption.romanText);
  return untilNext(tokens, tokenStarts(tokens, caption), caption.end);
}

/** Urdu lines of at most `wordsPerPage` words, without gaps between them. */
export function urduTimeline(caption: TimedCaption, wordsPerPage: number): TimedText[] {
  const tokens = splitWords(caption.urduText);
  const starts = tokenStarts(tokens, caption);
  const size = Math.max(1, Math.floor(wordsPerPage) || 1);
  const texts: string[] = [];
  const pageStarts: number[] = [];
  for (let offset = 0; offset < tokens.length; offset += size) {
    texts.push(tokens.slice(offset, offset + size).join(" "));
    pageStarts.push(starts[offset]);
  }
  return untilNext(texts, pageStarts, caption.end);
}

/** Index of the entry visible at `time`, or -1 when the timeline is empty. */
export function activeTextIndex(timeline: readonly TimedText[], time: number): number {
  for (let index = timeline.length - 1; index > 0; index -= 1) {
    if (time >= timeline[index].start) return index;
  }
  return timeline.length > 0 ? 0 : -1;
}

/** Whether Roman and Urdu words can both use the real spoken timestamps. */
export function hasExactWordTiming(caption: TimedCaption): boolean {
  const count = caption.words.length;
  return (
    romanKeywords(caption.romanText).length === count &&
    splitWords(caption.urduText).length === count
  );
}
