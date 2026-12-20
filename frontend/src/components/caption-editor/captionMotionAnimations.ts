import type { MotionDirection, MotionLayoutId } from "./captionMotionLayouts";

/**
 * Per-word entrance animation of the motion layouts (editor preview side).
 *
 * Contract shared with the exporter: backend app/services/motion_entrance.py.
 * Keep ENTRANCES / resolveMotionEntrance in sync with it
 * (captionMotionAnimations_test.mjs and tests/test_motion_entrance.py pin the same values).
 *
 * dx / dy are the START offset as a fraction of the word's placed height
 * (positive = right / down). scale is the start scale multiplier and rotation is added to the
 * final rotation at the start. Rotation uses the same sign space as MotionPlacement.rotation.
 */
export type MotionEntranceSpec = {
  dx: number;
  dy: number;
  scale: number;
  rotation: number;
  fadeMs: number;
  durationMs: number;
};

export type MotionEntranceFrame = {
  opacity: number;
  offsetX: number;
  offsetY: number;
  scaleMultiplier: number;
  rotationOffset: number;
};

const MIN_ENTRANCE_MS = 40;
/** ASS `\t` acceleration used for scale / rotation in the export (progress ** 0.5 = ease-out). */
const SCALE_ACCEL = 0.5;

const spec = (
  partial: Partial<MotionEntranceSpec> & Pick<MotionEntranceSpec, "fadeMs" | "durationMs">
): MotionEntranceSpec => ({ dx: 0, dy: 0, scale: 1, rotation: 0, ...partial });

const ENTRANCES: Partial<Record<MotionLayoutId, MotionEntranceSpec>> = {
  line: spec({ dy: 0.35, fadeMs: 140, durationMs: 200 }),
  "zig-zag": spec({ dx: 1.2, fadeMs: 120, durationMs: 220 }),
  steps: spec({ dx: -0.8, dy: -0.8, fadeMs: 120, durationMs: 220 }),
  stack: spec({ dy: -1.1, fadeMs: 120, durationMs: 200 }),
  scatter: spec({ scale: 0.5, rotation: 12, fadeMs: 120, durationMs: 220 }),
  wave: spec({ dy: 0.9, fadeMs: 120, durationMs: 240 }),
  arc: spec({ dy: 0.4, scale: 0.6, fadeMs: 120, durationMs: 220 }),
  tilted: spec({ dx: -0.9, dy: 0.6, fadeMs: 120, durationMs: 220 }),
  pyramid: spec({ scale: 0.3, fadeMs: 100, durationMs: 200 }),
  "big-small": spec({ scale: 0.4, fadeMs: 80, durationMs: 180 }),
  edges: spec({ dy: 1.6, fadeMs: 120, durationMs: 240 }),
  cascade: spec({ dx: -0.9, dy: -0.9, fadeMs: 120, durationMs: 220 }),
  circle: spec({ scale: 0.4, rotation: -35, fadeMs: 120, durationMs: 260 }),
};

/** Entrance of word `index` (of `count`) in a chunk, or null when the layout has none. */
export function resolveMotionEntrance(
  layoutId: MotionLayoutId | null | undefined,
  index: number,
  count: number,
  direction: MotionDirection
): MotionEntranceSpec | null {
  const base = layoutId ? ENTRANCES[layoutId] : undefined;
  if (!base) return null;

  let { dx, dy, rotation } = base;
  if (layoutId === "zig-zag") {
    dx = index % 2 === 0 ? base.dx : -base.dx;
  } else if (layoutId === "scatter") {
    rotation = index % 2 === 0 ? base.rotation : -base.rotation;
  } else if (layoutId === "edges") {
    // Same split as edgesPlacements: the first ceil(count / 2) words sit on the top edge.
    dy = index < Math.ceil(count / 2) ? -base.dy : base.dy;
  }
  if (direction === "rtl") {
    // `0 - x` instead of `-x` so a zero never becomes -0.
    dx = 0 - dx;
    rotation = 0 - rotation;
  }
  return { ...base, dx, dy, rotation };
}

/** Clamp to the word's own window, exactly like the exporter, so preview and export match. */
export function motionEntranceTiming(
  entrance: MotionEntranceSpec,
  wordSpanMs: number
): { fadeMs: number; durationMs: number } {
  const span = Math.max(MIN_ENTRANCE_MS, Math.floor(wordSpanMs));
  return {
    fadeMs: Math.min(entrance.fadeMs, span),
    durationMs: Math.max(MIN_ENTRANCE_MS, Math.min(entrance.durationMs, span)),
  };
}

const clamp01 = (value: number): number => Math.min(1, Math.max(0, value));

/**
 * State of one word `elapsedMs` after it started being spoken.
 * `placedHeightPx` is the word's placed height in the same pixel space as its placement.
 * Before the word starts the caller must not render it at all (opacity 0 here is a safety net).
 */
export function motionEntranceFrame(
  entrance: MotionEntranceSpec | null,
  elapsedMs: number,
  wordSpanMs: number,
  placedHeightPx: number
): MotionEntranceFrame {
  const settled: MotionEntranceFrame = {
    opacity: 1,
    offsetX: 0,
    offsetY: 0,
    scaleMultiplier: 1,
    rotationOffset: 0,
  };
  if (!entrance) return settled;
  if (elapsedMs < 0) return { ...settled, opacity: 0 };

  const timing = motionEntranceTiming(entrance, wordSpanMs);
  const linear = clamp01(elapsedMs / timing.durationMs);
  const eased = Math.pow(linear, SCALE_ACCEL);
  const remaining = 1 - linear;
  return {
    opacity: timing.fadeMs > 0 ? clamp01(elapsedMs / timing.fadeMs) : 1,
    // `+ 0` normalises -0 so a settled word is exactly at its placement.
    offsetX: entrance.dx * placedHeightPx * remaining + 0,
    offsetY: entrance.dy * placedHeightPx * remaining + 0,
    scaleMultiplier: entrance.scale + (1 - entrance.scale) * eased,
    rotationOffset: entrance.rotation * (1 - eased),
  };
}

/**
 * Words of a chunk that are on screen at `timeSec`: they appear when spoken and stay until the
 * chunk ends (same rule as the exporter).
 */
export function visibleMotionWordCount(
  words: readonly { start: number }[],
  timeSec: number
): number {
  let count = 0;
  for (const word of words) {
    if (word.start <= timeSec + 0.0005) count += 1;
    else break;
  }
  return count;
}

const KEYFRAME_SAMPLES = 12;
const playedElements = new WeakSet<Element>();

export type PlayMotionEntranceOptions = {
  /** False when the word merely became visible (seek / paused): it is drawn settled. */
  play: boolean;
  entrance: MotionEntranceSpec;
  wordSpanMs: number;
  /** Placed height of the word in the same pixel space as its placement. */
  placedHeightPx: number;
  /** The word's final CSS rotation / scale (the values in its inline `transform`). */
  rotationDeg: number;
  scale: number;
};

/**
 * Plays the entrance once on a freshly mounted preview word (Web Animations API).
 *
 * Safe to call from a React callback ref on every render: an element is only ever animated the
 * first time it is seen. Keyframes are sampled from `motionEntranceFrame`, so the preview follows
 * the same curves as the exporter (linear travel, ease-out scale / rotation, linear fade).
 * After the animation the inline `transform` / `opacity` apply again, so dragging is unaffected.
 */
export function playMotionEntrance(element: HTMLElement, options: PlayMotionEntranceOptions): void {
  if (playedElements.has(element)) return;
  playedElements.add(element);
  if (!options.play || typeof element.animate !== "function") return;

  const { entrance, wordSpanMs, placedHeightPx, rotationDeg, scale } = options;
  const timing = motionEntranceTiming(entrance, wordSpanMs);
  const keyframes = Array.from({ length: KEYFRAME_SAMPLES + 1 }, (_, step) => {
    const frame = motionEntranceFrame(
      entrance,
      (timing.durationMs * step) / KEYFRAME_SAMPLES,
      wordSpanMs,
      placedHeightPx
    );
    return {
      offset: step / KEYFRAME_SAMPLES,
      transform:
        `translate(-50%, -50%) translate(${frame.offsetX}px, ${frame.offsetY}px) ` +
        `rotate(${rotationDeg + frame.rotationOffset}deg) scale(${scale * frame.scaleMultiplier})`,
    };
  });
  element.animate(keyframes, { duration: timing.durationMs, easing: "linear", fill: "backwards" });
  if (timing.fadeMs > 0) {
    element.animate([{ opacity: 0 }, { opacity: 1 }], {
      duration: timing.fadeMs,
      easing: "linear",
      fill: "backwards",
    });
  }
}