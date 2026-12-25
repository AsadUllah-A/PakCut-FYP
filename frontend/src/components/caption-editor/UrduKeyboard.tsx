"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ButtonHTMLAttributes,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
} from "react";
import {
  COMMA_KEY,
  KEYBOARD_BASE_WIDTH,
  KEYBOARD_MIN_WIDTH,
  LETTER_ROWS,
  MARK_ROWS,
  SYMBOL_ROWS,
  URDU_INPUT_ATTRIBUTE,
  URDU_KEYBOARD_ATTRIBUTE,
  maxKeyboardWidth,
  placeKeyboard,
  urduForPhysicalKey,
  type KeyboardPlacement,
  type UrduKey,
} from "./urduKeyboardLayout";

type TextField = HTMLInputElement | HTMLTextAreaElement;
type Layer = "letters" | "symbols" | "marks";
type Settings = KeyboardPlacement & { pcTyping: boolean };

const STORAGE_KEY = "urdu-keyboard:v1";
const SIZE_STEP = 90;
const DEFAULT_SETTINGS: Settings = { width: 820, x: null, y: null, pcTyping: true };

function loadSettings(): Settings {
  try {
    const saved: unknown = JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? "null");
    if (typeof saved !== "object" || saved === null) return DEFAULT_SETTINGS;
    const { width, x, y, pcTyping } = saved as Partial<Settings>;
    return {
      width: Number.isFinite(width) ? (width as number) : DEFAULT_SETTINGS.width,
      x: Number.isFinite(x) ? (x as number) : null,
      y: Number.isFinite(y) ? (y as number) : null,
      pcTyping: typeof pcTyping === "boolean" ? pcTyping : true,
    };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

const readViewport = () => ({ width: window.innerWidth, height: window.innerHeight });

/** The caption text box that has the cursor, if the keyboard may write into it. */
function focusedField(): TextField | null {
  const element = document.activeElement;
  return (element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement) &&
    element.hasAttribute(URDU_INPUT_ATTRIBUTE)
    ? element
    : null;
}

/**
 * Runs an edit through the browser, so React's onChange, maxLength and Undo all behave as if
 * the user had typed. `setRangeText` is the fallback for browsers without execCommand.
 */
function insertText(field: TextField, text: string) {
  if (document.execCommand("insertText", false, text)) return;
  const start = field.selectionStart ?? field.value.length;
  const end = field.selectionEnd ?? start;
  if (field.maxLength >= 0 && field.value.length - (end - start) + text.length > field.maxLength) {
    return;
  }
  field.setRangeText(text, start, end, "end");
  field.dispatchEvent(new Event("input", { bubbles: true }));
}

function deleteBackward(field: TextField) {
  if (document.execCommand("delete")) return;
  const end = field.selectionEnd ?? 0;
  const start = field.selectionStart === end ? Math.max(0, end - 1) : field.selectionStart ?? 0;
  if (start === end) return;
  field.setRangeText("", start, end, "end");
  field.dispatchEvent(new Event("input", { bubbles: true }));
}

type Snapshot = { field: TextField; value: string; caret: number };
const UNDO_LIMIT = 200;

/** Browsers undo a whole run of typing at once, so every key keeps its own step here. */
function remember(history: Snapshot[], field: TextField) {
  if (history.length > 0 && history[history.length - 1].field !== field) history.length = 0;
  history.push({ field, value: field.value, caret: field.selectionEnd ?? field.value.length });
  if (history.length > UNDO_LIMIT) history.shift();
}

function restoreLast(history: Snapshot[], field: TextField) {
  const last = history.pop();
  if (!last || last.field !== field) return;
  if (last.value !== field.value) {
    field.setSelectionRange(0, field.value.length);
    if (last.value) insertText(field, last.value);
    else deleteBackward(field);
  }
  field.setSelectionRange(last.caret, last.caret);
}

function moveCaret(field: TextField, side: "left" | "right") {
  const rtl = getComputedStyle(field).direction === "rtl";
  const forward = (side === "left") === rtl;
  const caret = (forward ? field.selectionEnd : field.selectionStart) ?? 0;
  const next = Math.min(field.value.length, Math.max(0, caret + (forward ? 1 : -1)));
  field.setSelectionRange(next, next);
}

export function KeyboardIcon({ size = 15 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <rect x="2.5" y="6" width="19" height="12" rx="2.5" />
      <path d="M6.5 10h.01M10 10h.01M14 10h.01M17.5 10h.01M8 14h8" />
    </svg>
  );
}

/** Size relative to the keyboard width: every key grows and shrinks with the window. */
const scaled = (px: number) => `calc(${px}px * var(--kb))`;

function ActionKey({
  grow,
  className = "",
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { grow: number }) {
  return (
    <button
      type="button"
      tabIndex={-1}
      {...props}
      className={`sk-btn min-w-0 whitespace-nowrap ${className}`}
      style={{ height: scaled(36), flex: `${grow} 1 0`, fontSize: `max(10px, ${scaled(13)})` }}
    />
  );
}

/**
 * Floating on-screen Urdu keyboard. It writes into the caption text box that has the cursor
 * and never takes the focus away from it. Drag the title bar to move it, use the slider or
 * the corner to resize it; both are remembered in this browser.
 */
export default function UrduKeyboard({ onClose }: { onClose: () => void }) {
  // Rendered only after a click, so the browser APIs are always available here.
  const [settings, setSettings] = useState<Settings>(loadSettings);
  const [viewport, setViewport] = useState(readViewport);
  const [layer, setLayer] = useState<Layer>("letters");
  const [hasField, setHasField] = useState(() => focusedField() !== null);
  const repeatTimer = useRef<number | null>(null);
  const history = useRef<Snapshot[]>([]);

  const placed = placeKeyboard(settings, viewport);
  const maxWidth = maxKeyboardWidth(viewport);
  const minWidth = Math.min(KEYBOARD_MIN_WIDTH, maxWidth);
  const sizePercent =
    maxWidth > minWidth ? ((placed.width - minWidth) / (maxWidth - minWidth)) * 100 : 100;

  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
    } catch {
      // Storage full or blocked: size and position last until the page is closed.
    }
  }, [settings]);

  useEffect(() => {
    const onResize = () => setViewport(readViewport());
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  useEffect(() => {
    const onFocusIn = () => setHasField(focusedField() !== null);
    // After focusout the next element is not focused yet.
    const onFocusOut = () => window.setTimeout(onFocusIn, 0);
    document.addEventListener("focusin", onFocusIn);
    document.addEventListener("focusout", onFocusOut);
    return () => {
      document.removeEventListener("focusin", onFocusIn);
      document.removeEventListener("focusout", onFocusOut);
    };
  }, []);

  useEffect(() => {
    if (!settings.pcTyping) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.metaKey || event.altKey || event.isComposing) return;
      const field = focusedField();
      const text = field && urduForPhysicalKey(event.key, event.shiftKey);
      if (!field || !text) return;
      event.preventDefault();
      remember(history.current, field);
      insertText(field, text);
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [settings.pcTyping]);

  const stopRepeat = useCallback(() => {
    if (repeatTimer.current !== null) window.clearTimeout(repeatTimer.current);
    repeatTimer.current = null;
  }, []);
  useEffect(() => stopRepeat, [stopRepeat]);

  const withField = (action: (field: TextField) => void) => {
    const field = focusedField();
    setHasField(field !== null);
    if (field) action(field);
  };

  const typeText = (text: string) =>
    withField((field) => {
      remember(history.current, field);
      insertText(field, text);
    });

  const undoLastKey = (field: TextField) => restoreLast(history.current, field);

  const deleteOne = () =>
    withField((field) => {
      if (!field.value) return;
      remember(history.current, field);
      deleteBackward(field);
    });

  const startDelete = (event: ReactPointerEvent) => {
    if (event.button !== 0) return;
    stopRepeat();
    deleteOne();
    const repeat = () => {
      deleteOne();
      repeatTimer.current = window.setTimeout(repeat, 55);
    };
    repeatTimer.current = window.setTimeout(repeat, 420);
  };

  const finish = () => {
    const field = focusedField();
    // "Add words" is a form; the other boxes save when they lose the focus.
    if (field?.form) field.form.requestSubmit();
    else field?.blur();
    onClose();
  };

  /** Follows the pointer until it is released. `move` gets the distance from the start. */
  const trackPointer = (event: ReactPointerEvent, move: (dx: number, dy: number) => void) => {
    if (event.button !== 0) return;
    const { clientX, clientY, pointerId } = event;
    const onMove = (next: PointerEvent) => {
      if (next.pointerId === pointerId) move(next.clientX - clientX, next.clientY - clientY);
    };
    const onEnd = (next: PointerEvent) => {
      if (next.pointerId !== pointerId) return;
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onEnd);
      window.removeEventListener("pointercancel", onEnd);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onEnd);
    window.addEventListener("pointercancel", onEnd);
  };

  const startMove = (event: ReactPointerEvent) => {
    if ((event.target as Element).closest("button, [role=slider]")) return;
    const { x, y } = placed;
    trackPointer(event, (dx, dy) => {
      const next = placeKeyboard({ width: placed.width, x: x + dx, y: y + dy }, viewport);
      setSettings((current) => ({ ...current, x: next.x, y: next.y }));
    });
  };

  const startCornerResize = (event: ReactPointerEvent) => {
    event.stopPropagation();
    const { x, y, width } = placed;
    trackPointer(event, (dx) => {
      setSettings((current) => ({
        ...current,
        x,
        y,
        width: Math.min(maxWidth, Math.max(minWidth, width + dx)),
      }));
    });
  };

  /** Resizes around the middle of the bottom edge, so the keys stay under the pointer's area. */
  const resizeTo = (width: number) =>
    setSettings((current) => {
      const before = placeKeyboard(current, viewport);
      const nextWidth = Math.min(maxWidth, Math.max(minWidth, width));
      const after = placeKeyboard({ width: nextWidth, x: null, y: null }, viewport);
      return {
        ...current,
        width: nextWidth,
        x: current.x === null ? null : before.x + (before.width - after.width) / 2,
        y: current.y === null ? null : before.y + before.height - after.height,
      };
    });

  const startSlider = (event: ReactPointerEvent<HTMLDivElement>) => {
    const track = event.currentTarget.getBoundingClientRect();
    // The keyboard is centred on resize, so the track moves; measure against its first place.
    const at = (clientX: number) =>
      resizeTo(minWidth + ((clientX - track.left) / track.width) * (maxWidth - minWidth));
    const startX = event.clientX;
    at(startX);
    trackPointer(event, (dx) => at(startX + dx));
  };

  const keyStyle: CSSProperties = { height: scaled(36), flex: "1 1 0" };

  const renderKey = (key: UrduKey, small = false) => (
    <button
      key={key.text}
      type="button"
      tabIndex={-1}
      aria-label={key.text}
      onClick={() => typeText(key.text)}
      className="sk-key relative flex min-w-0 items-center justify-center"
      style={small ? { ...keyStyle, height: scaled(31) } : keyStyle}
    >
      <span
        style={{
          fontFamily: '"Noto Sans Arabic", sans-serif',
          fontWeight: 400,
          fontSize: scaled(key.label ? 19 : small ? 17 : 20),
          lineHeight: 1,
        }}
      >
        {key.label ?? key.text}
      </span>
      {key.latin && (
        <span
          aria-hidden="true"
          className="absolute text-gray-400"
          style={{ right: scaled(6), top: scaled(3), fontSize: `max(8px, ${scaled(9.5)})`, lineHeight: 1 }}
        >
          {key.latin}
        </span>
      )}
    </button>
  );

  const layerButton = (target: Exclude<Layer, "letters">, label: string, name: string) => (
    <ActionKey
      grow={1.4}
      aria-label={layer === target ? "Letters" : name}
      onClick={() => setLayer(layer === target ? "letters" : target)}
    >
      {layer === target ? "ا ب پ" : label}
    </ActionKey>
  );

  const rows = layer === "letters" ? LETTER_ROWS : layer === "symbols" ? SYMBOL_ROWS : MARK_ROWS;
  const rowStyle: CSSProperties = { display: "flex", gap: scaled(5), marginTop: scaled(6) };

  return (
    <div
      {...{ [URDU_KEYBOARD_ATTRIBUTE]: "" }}
      role="group"
      aria-label="Urdu keyboard"
      className="sk-panel fixed z-[120] touch-none"
      style={
        {
          left: placed.x,
          top: placed.y,
          width: placed.width,
          padding: "8px 12px 12px",
          boxShadow: "0 18px 50px #000c, 0 0 0 1px #ffffff1f",
          "--kb": placed.width / KEYBOARD_BASE_WIDTH,
        } as CSSProperties
      }
      // Keeps the cursor in the caption box: a click here must not move the focus.
      onMouseDown={(event) => event.preventDefault()}
      onClick={(event) => event.stopPropagation()}
    >
      <div
        className="flex h-[26px] cursor-move items-center gap-2"
        onPointerDown={startMove}
      >
        <span className="flex text-green-400">
          <KeyboardIcon />
        </span>
        <span className="whitespace-nowrap text-[13px] font-bold text-white">Urdu keyboard</span>
        {!hasField && (
          <span role="status" className="min-w-0 truncate text-[11px] text-amber-200">
            Double-click a caption word to edit it
          </span>
        )}
        <span className="flex-1" />
        <button
          type="button"
          tabIndex={-1}
          aria-label="Smaller keyboard"
          onClick={() => resizeTo(placed.width - SIZE_STEP)}
          className="sk-btn h-[22px] w-6 shrink-0 text-xs"
        >
          −
        </button>
        <div
          role="slider"
          aria-label="Keyboard size"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(sizePercent)}
          onPointerDown={startSlider}
          className="relative h-[18px] w-20 shrink-0 cursor-pointer"
        >
          <span className="absolute inset-x-0 top-[6px] h-[6px] overflow-hidden rounded bg-black/70">
            <span className="block h-full bg-green-500" style={{ width: `${sizePercent}%` }} />
          </span>
          <span
            className="absolute top-[1px] h-4 w-2.5 -translate-x-1/2 rounded-[3px] bg-gray-200"
            style={{ left: `${sizePercent}%` }}
          />
        </div>
        <button
          type="button"
          tabIndex={-1}
          aria-label="Bigger keyboard"
          onClick={() => resizeTo(placed.width + SIZE_STEP)}
          className="sk-btn h-[22px] w-6 shrink-0 text-xs"
        >
          +
        </button>
        <button
          type="button"
          tabIndex={-1}
          aria-pressed={settings.pcTyping}
          title="Type Urdu with your PC keyboard: a = ا, Shift+T = ٹ"
          onClick={() => setSettings((current) => ({ ...current, pcTyping: !current.pcTyping }))}
          className={`sk-btn h-[22px] shrink-0 px-2 text-[11px] ${settings.pcTyping ? "sk-btn-on" : ""}`}
        >
          PC keys
        </button>
        <button
          type="button"
          tabIndex={-1}
          aria-label="Close Urdu keyboard"
          onClick={onClose}
          className="sk-btn h-[22px] w-7 shrink-0 text-xs"
        >
          ✕
        </button>
      </div>

      <div dir="ltr">
        <div style={{ ...rowStyle, marginTop: 6 }}>{rows[0].map((key) => renderKey(key, true))}</div>
        <div style={rowStyle}>
          {rows[1].map((key) => renderKey(key))}
          <ActionKey
            grow={1.5}
            aria-label="Backspace"
            onPointerDown={startDelete}
            onPointerUp={stopRepeat}
            onPointerLeave={stopRepeat}
            onPointerCancel={stopRepeat}
          >
            ⌫
          </ActionKey>
        </div>
        <div style={rowStyle}>
          {rows[2].map((key) => renderKey(key))}
          <ActionKey grow={1.3} onClick={() => withField(undoLastKey)}>
            Undo
          </ActionKey>
        </div>
        <div style={rowStyle}>
          {layerButton("symbols", "۱۲۳", "Numbers and symbols")}
          {rows[3].map((key) => renderKey(key))}
          {layerButton("marks", "زیر زبر", "Zer, zabar and other marks")}
        </div>
        <div style={rowStyle}>
          <ActionKey
            grow={0.8}
            aria-label="Move cursor left"
            onClick={() => withField((field) => moveCaret(field, "left"))}
          >
            ←
          </ActionKey>
          <ActionKey
            grow={0.8}
            aria-label="Move cursor right"
            onClick={() => withField((field) => moveCaret(field, "right"))}
          >
            →
          </ActionKey>
          <ActionKey grow={6} onClick={() => typeText(" ")}>
            Space
          </ActionKey>
          {renderKey(COMMA_KEY)}
          <ActionKey grow={2} onClick={finish} className="sk-btn-on">
            Done
          </ActionKey>
        </div>
      </div>

      <div
        aria-hidden="true"
        title="Drag to resize"
        onPointerDown={startCornerResize}
        className="absolute bottom-0 right-0 h-4 w-4 cursor-nwse-resize"
        style={{
          background:
            "linear-gradient(135deg, transparent 50%, #9aa0a6 50% 57%, transparent 57% 68%, #9aa0a6 68% 75%, transparent 75%)",
          borderBottomRightRadius: 8,
        }}
      />
    </div>
  );
}
