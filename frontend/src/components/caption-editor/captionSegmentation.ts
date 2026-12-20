export type CaptionSegmentationWord = {
  id: string;
  text: string;
  start: number;
  end: number;
  lineBreakBefore?: boolean;
  lineBreakAfter?: boolean;
};

const MIN_PREFERRED_CHUNK_WORDS = 3;
const MAX_CAPTION_WORDS = 7;

const PHRASE_ENDINGS = new Set([
  "hai",
  "hain",
  "ho",
  "tha",
  "thi",
  "the",
  "hoga",
  "hogi",
  "honge",
  "mein",
  "me",
  "pe",
  "par",
  "ko",
  "tak",
  "liye",
  "is",
  "are",
  "was",
  "were",
  "has",
  "have",
  "had",
  "be",
  "been",
]);

const endsSentence = (word: string): boolean =>
  /[.!?\u061F\u3002\uFF01\uFF1F\u2026]["'\u2019\u201D\u00BB)]*$/u.test(word);

const endsPhrase = (word: string): boolean =>
  PHRASE_ENDINGS.has(word.trim().toLowerCase().replace(/[.,!?;:\u2026]+$/u, ""));

const hasExplicitBreak = <T extends CaptionSegmentationWord>(
  words: readonly T[],
  boundary: number
): boolean => words[boundary - 1].lineBreakAfter === true || words[boundary].lineBreakBefore === true;

const isSafeBoundary = <T extends CaptionSegmentationWord>(
  words: readonly T[],
  boundary: number
): boolean => words[boundary - 1].end <= words[boundary].start + 0.001;

/**
 * Break long utterances at sentence/explicit boundaries, then at readable
 * phrase boundaries. Word records are returned intact so their IDs, timing,
 * styles, and order remain unchanged.
 */
export function segmentCaptionWords<T extends CaptionSegmentationWord>(
  words: readonly T[],
  maxWords = MAX_CAPTION_WORDS
): T[][] {
  const limit = Math.max(1, Math.floor(maxWords) || MAX_CAPTION_WORDS);
  if (words.length <= 1) return words.length ? [[...words]] : [];

  const hasSentenceBoundary = words
    .slice(0, -1)
    .some((word) => endsSentence(word.text));
  if (words.length <= limit && !hasSentenceBoundary) return [[...words]];

  const chunks: T[][] = [];
  let start = 0;

  while (start < words.length) {
    const maxEnd = Math.min(start + limit, words.length);
    let forcedEnd: number | null = null;

    for (let boundary = start + 1; boundary < maxEnd; boundary += 1) {
      if (
        (endsSentence(words[boundary - 1].text) || hasExplicitBreak(words, boundary)) &&
        isSafeBoundary(words, boundary)
      ) {
        forcedEnd = boundary;
        break;
      }
    }

    if (forcedEnd !== null) {
      chunks.push(words.slice(start, forcedEnd));
      start = forcedEnd;
      continue;
    }

    if (maxEnd === words.length) {
      chunks.push(words.slice(start));
      break;
    }

    const minEnd = Math.min(start + MIN_PREFERRED_CHUNK_WORDS, maxEnd);
    const balancedMaxEnd = Math.max(minEnd, words.length - MIN_PREFERRED_CHUNK_WORDS);
    const preferredEnd = Math.min(maxEnd, balancedMaxEnd);
    let chosenEnd: number | null = null;

    for (let boundary = preferredEnd; boundary >= minEnd; boundary -= 1) {
      if (endsPhrase(words[boundary - 1].text) && isSafeBoundary(words, boundary)) {
        chosenEnd = boundary;
        break;
      }
    }

    if (chosenEnd === null) {
      for (let boundary = preferredEnd; boundary > start; boundary -= 1) {
        if (isSafeBoundary(words, boundary)) {
          chosenEnd = boundary;
          break;
        }
      }
    }

    if (chosenEnd === null) {
      chunks.push(words.slice(start));
      break;
    }

    chunks.push(words.slice(start, chosenEnd));
    start = chosenEnd;
  }

  return chunks;
}
