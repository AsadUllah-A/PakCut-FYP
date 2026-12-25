/** Layout and text helpers of the on-screen Urdu keyboard (UrduKeyboard.tsx). */

/** Text boxes the keyboard may write into carry this attribute. */
export const URDU_INPUT_ATTRIBUTE = "data-urdu-input";
/** Marks the keyboard window, so popovers do not treat its clicks as "outside". */
export const URDU_KEYBOARD_ATTRIBUTE = "data-urdu-keyboard";

export type UrduKey = {
  /** Text inserted into the caption. */
  text: string;
  /** Character of the physical keyboard that types it; capitals need Shift. */
  latin?: string;
  /** Shown on the key instead of `text`, e.g. a mark on a dotted circle. */
  label?: string;
};

const keys = (pairs: string): UrduKey[] =>
  pairs.split(" ").map((pair) => {
    const [text, latin] = Array.from(pair);
    return { text, latin };
  });

/** Phonetic layout. Letters that need Shift on a PC have their own row on screen. */
export const LETTER_ROWS: UrduKey[][] = [
  keys("آA ٹT ڈD ڑR ںN ھH خK غG ثC صS ضJ ظV ذZ ژX ئU ؤW"),
  keys("قq وw عe رr تt ےy ءu یi ہo پp"),
  keys("اa سs دd فf گg حh جj کk لl"),
  keys("زz شx چc طv بb نn مm ؟? ۔."),
];

export const COMMA_KEY: UrduKey = { text: "،", latin: "," };

export const SYMBOL_ROWS: UrduKey[][] = [
  Array.from("۱۲۳۴۵۶۷۸۹۰").map((text) => ({ text })),
  Array.from("1234567890").map((text) => ({ text })),
  Array.from("؛:!\"'()-").map((text) => ({ text })),
  Array.from("/%٪&@#*…").map((text) => ({ text })),
];

const mark = (text: string): UrduKey => ({ text, label: `◌${text}` });

export const MARK_ROWS: UrduKey[][] = [
  ["َ", "ِ", "ُ", "ّ", "ْ"].map(mark), // zabar, zer, pesh, tashdeed, jazm
  ["ً", "ٍ", "ٌ", "ٰ", "ٔ"].map(mark), // do zabar, do zer, do pesh, khari zabar, hamza
  Array.from("ۂۃأإٱىۓ").map((text) => ({ text })),
  Array.from("ﷺؐؑؒؓ").map((text) => (text === "ﷺ" ? { text } : mark(text))),
];

const PHYSICAL_KEYS = new Map(
  [...LETTER_ROWS.flat(), COMMA_KEY, { text: "؛", latin: ";" }].flatMap(({ latin, text }) =>
    latin ? [[latin, text] as const] : []
  )
);

/**
 * Urdu character for a physical key press, or null when the key keeps its normal meaning.
 * Shift is read separately because Caps Lock must not switch letters.
 */
export function urduForPhysicalKey(key: string, shift: boolean): string | null {
  if (/^[a-z]$/i.test(key)) {
    const letter = key.toLowerCase();
    return (
      (shift ? PHYSICAL_KEYS.get(letter.toUpperCase()) : undefined) ??
      PHYSICAL_KEYS.get(letter) ??
      null
    );
  }
  return PHYSICAL_KEYS.get(key) ?? null;
}

export const KEYBOARD_BASE_WIDTH = 980;
export const KEYBOARD_MIN_WIDTH = 560;
const KEYBOARD_MAX_WIDTH = 1500;
const HEADER_HEIGHT = 52;
/** Height of the five key rows at the base width. */
const ROWS_HEIGHT = 222;
const SCREEN_MARGIN = 8;

export type KeyboardPlacement = { width: number; x: number | null; y: number | null };
type Viewport = { width: number; height: number };

export const keyboardHeight = (width: number) =>
  HEADER_HEIGHT + (ROWS_HEIGHT * width) / KEYBOARD_BASE_WIDTH;

export function maxKeyboardWidth(viewport: Viewport): number {
  const byHeight =
    ((viewport.height - 2 * SCREEN_MARGIN - HEADER_HEIGHT) / ROWS_HEIGHT) * KEYBOARD_BASE_WIDTH;
  return Math.max(
    280,
    Math.min(KEYBOARD_MAX_WIDTH, viewport.width - 2 * SCREEN_MARGIN, byHeight)
  );
}

/** Keeps the whole keyboard on screen. Without a position it sits at the bottom centre. */
export function placeKeyboard(placement: KeyboardPlacement, viewport: Viewport) {
  const maxWidth = maxKeyboardWidth(viewport);
  const width = Math.min(maxWidth, Math.max(Math.min(KEYBOARD_MIN_WIDTH, maxWidth), placement.width));
  const height = keyboardHeight(width);
  const maxX = Math.max(SCREEN_MARGIN, viewport.width - width - SCREEN_MARGIN);
  const maxY = Math.max(SCREEN_MARGIN, viewport.height - height - SCREEN_MARGIN);
  const clamp = (value: number, max: number) => Math.min(max, Math.max(SCREEN_MARGIN, value));
  return {
    width,
    height,
    x: clamp(placement.x ?? (viewport.width - width) / 2, maxX),
    y: clamp(placement.y ?? maxY, maxY),
  };
}
