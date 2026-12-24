/** Which caption languages an uploaded TTF/OTF font can draw, read from its character map. */

// Keep in sync with backend/app/services/font_metrics.py: _URDU_REQUIRED_LETTERS.
const URDU_LETTERS = "\u0627\u0628\u062a\u062c\u062f\u0631\u0633\u0639\u0641\u0644\u0645\u0646\u0648\u067e\u0679\u0686\u0688\u0691\u0698\u06a9\u06af\u06ba\u06be\u06c1\u0626\u06cc\u06d2";
const ENGLISH_LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";

export type FontCoverage = { urdu: boolean; english: boolean };

type GlyphLookup = (codePoint: number) => boolean;

/** Segment mapping to delta values (format 4): the usual table for common characters. */
function readFormat4(view: DataView, start: number): GlyphLookup {
  const segments = view.getUint16(start + 6) / 2;
  const ends = start + 14;
  const starts = ends + segments * 2 + 2;
  const deltas = starts + segments * 2;
  const offsets = deltas + segments * 2;
  return (codePoint) => {
    for (let index = 0; index < segments; index += 1) {
      if (codePoint > view.getUint16(ends + index * 2)) continue;
      const first = view.getUint16(starts + index * 2);
      if (codePoint < first) return false;
      const delta = view.getUint16(deltas + index * 2);
      const offset = view.getUint16(offsets + index * 2);
      if (offset === 0) return ((codePoint + delta) & 0xffff) !== 0;
      const glyph = view.getUint16(offsets + index * 2 + offset + (codePoint - first) * 2);
      return glyph !== 0 && ((glyph + delta) & 0xffff) !== 0;
    }
    return false;
  };
}

/** Segmented coverage (format 12): used by fonts with a very large character set. */
function readFormat12(view: DataView, start: number): GlyphLookup {
  const groups = view.getUint32(start + 12);
  return (codePoint) => {
    for (let index = 0; index < groups; index += 1) {
      const group = start + 16 + index * 12;
      const first = view.getUint32(group);
      if (codePoint >= first && codePoint <= view.getUint32(group + 4)) {
        return view.getUint32(group + 8) + codePoint - first !== 0;
      }
    }
    return false;
  };
}

/** Returns null when the file cannot be read; the server still validates every upload. */
export function readFontCoverage(buffer: ArrayBuffer): FontCoverage | null {
  try {
    const view = new DataView(buffer);
    const lookups: GlyphLookup[] = [];
    const tableCount = view.getUint16(4);
    for (let table = 0; table < tableCount; table += 1) {
      const record = 12 + table * 16;
      if (view.getUint32(record) !== 0x636d6170) continue; // "cmap"
      const cmap = view.getUint32(record + 8);
      const subtableCount = view.getUint16(cmap + 2);
      for (let index = 0; index < subtableCount; index += 1) {
        const entry = cmap + 4 + index * 8;
        const platform = view.getUint16(entry);
        const encoding = view.getUint16(entry + 2);
        const isUnicode = platform === 0 || (platform === 3 && (encoding === 1 || encoding === 10));
        if (!isUnicode) continue;
        const subtable = cmap + view.getUint32(entry + 4);
        const format = view.getUint16(subtable);
        if (format === 4) lookups.push(readFormat4(view, subtable));
        if (format === 12) lookups.push(readFormat12(view, subtable));
      }
    }
    if (lookups.length === 0) return null;
    const hasAll = (letters: string) =>
      Array.from(letters).every((letter) =>
        lookups.some((lookup) => lookup(letter.codePointAt(0) as number))
      );
    return { urdu: hasAll(URDU_LETTERS), english: hasAll(ENGLISH_LETTERS) };
  } catch {
    return null;
  }
}

/** Message for a font that cannot draw the captions, or null when it can be used. */
export function fontCoverageError(
  coverage: FontCoverage | null | undefined,
  direction: "ltr" | "rtl"
): string | null {
  if (!coverage) return null;
  if (direction === "rtl" && !coverage.urdu) {
    return "This font does not have all Urdu letters. Please choose an Urdu font.";
  }
  if (direction === "ltr" && !coverage.english) {
    return "This font does not have all English letters. Please choose an English font.";
  }
  return null;
}