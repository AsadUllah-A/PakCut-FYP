"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { KeyboardEvent as ReactKeyboardEvent, PointerEvent as ReactPointerEvent } from "react";
import type { AutosaveStatus } from "./useCaptionSegmentAutosave";
import {
  computeAllBounds,
  formatRulerLabel,
  formatTimecode,
  getRulerStep,
  isTooShortToSee,
  minCaptionDuration,
  moveCaption,
  parseTimecode,
  resizeCaptionEnd,
  resizeCaptionStart,
  snapMoveDelta,
  snapTime,
  type ClampReason,
  type TimedCaption,
  type TimingBounds,
  type TimingResult,
} from "./captionTiming";

const DRAG_THRESHOLD_PX = 3;
const SNAP_PX = 8;
const NUDGE_FINE_SECONDS = 0.05;
const NUDGE_COARSE_SECONDS = 0.5;
const MIN_TRACK_WIDTH_PX = 1000;
const BASE_PX_PER_SECOND = 20;
const FALLBACK_TIMELINE_SECONDS = 60;
const NOTICE_MS = 3500;

type DragMode = "move" | "resize-start" | "resize-end";

type DragState<T> = {
  id: string;
  mode: DragMode;
  pointerId: number;
  originX: number;
  origin: T;
  bounds: TimingBounds;
  secondsPerPixel: number;
  moved: boolean;
};

type Draft<T> = { id: string; caption: T; clampedBy: ClampReason | null };

const CLAMP_MESSAGES: Record<ClampReason, string> = {
  previous: "Stopped at the end of the previous caption.",
  next: "Stopped at the start of the next caption.",
  "media-start": "Captions cannot start before 0:00.",
  "media-end": "Captions cannot extend past the end of the video.",
  "min-duration": "A caption must stay at least a few frames long.",
};

export type CaptionTimelineProps<T extends TimedCaption> = {
  captions: T[];
  duration: number;
  currentTime: number;
  zoom: number;
  onZoomChange: (zoom: number) => void;
  selectedCaptionId: string | null;
  onSelectCaption: (id: string | null) => void;
  /** Select + seek + play from the caption start (click on a caption). */
  onJumpToCaption: (id: string) => void;
  /** Move the playhead without playing. */
  onSeek: (time: number) => void;
  /** Called with the fully re-timed caption (words included) after an edit. */
  onTimingChange: (updated: T) => void;
  /** Returns a message when the caption could not be added. */
  onAddCaption: () => string | null;
  /** Lengthens every caption that is too short to see. Returns a message if some remain. */
  onFixShortCaptions: () => string | null;
  onDeleteCaption: (id: string) => void;
  onResetCaptions: () => void;
  canReset: boolean;
  direction: "ltr" | "rtl";
  saveStatus: AutosaveStatus;
  saveError: string | null;
  onRetrySave: () => void;
  onReload: () => void;
};

export default function CaptionTimeline<T extends TimedCaption>({
  captions,
  duration,
  currentTime,
  zoom,
  onZoomChange,
  selectedCaptionId,
  onSelectCaption,
  onJumpToCaption,
  onSeek,
  onTimingChange,
  onAddCaption,
  onFixShortCaptions,
  onDeleteCaption,
  onResetCaptions,
  canReset,
  direction,
  saveStatus,
  saveError,
  onRetrySave,
  onReload,
}: CaptionTimelineProps<T>) {
  const trackRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<DragState<T> | null>(null);
  const draftRef = useRef<Draft<T> | null>(null);
  const scrubPointerRef = useRef<number | null>(null);
  const noticeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [draft, setDraft] = useState<Draft<T> | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const timelineSeconds =
    duration > 0
      ? duration
      : Math.max(FALLBACK_TIMELINE_SECONDS, ...captions.map((caption) => caption.end));
  const trackWidth = Math.max(MIN_TRACK_WIDTH_PX, timelineSeconds * BASE_PX_PER_SECOND) * zoom;
  const pxPerSecond = trackWidth / timelineSeconds;

  const boundsById = useMemo(() => computeAllBounds(captions, duration), [captions, duration]);

  const rulerTicks = useMemo(() => {
    const step = getRulerStep(pxPerSecond);
    const ticks: number[] = [];
    for (let time = 0; time <= timelineSeconds + 1e-6; time += step) {
      ticks.push(Number(time.toFixed(3)));
    }
    return ticks;
  }, [pxPerSecond, timelineSeconds]);

  const showNotice = (message: string) => {
    setNotice(message);
    if (noticeTimerRef.current) clearTimeout(noticeTimerRef.current);
    noticeTimerRef.current = setTimeout(() => setNotice(null), NOTICE_MS);
  };

  useEffect(
    () => () => {
      if (noticeTimerRef.current) clearTimeout(noticeTimerRef.current);
    },
    []
  );

  // Escape cancels a drag in progress.
  const isDragging = draft !== null;
  useEffect(() => {
    if (!isDragging) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        dragRef.current = null;
        draftRef.current = null;
        setDraft(null);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isDragging]);

  const displayCaptions = useMemo(
    () => captions.map((caption) => (draft && draft.id === caption.id ? draft.caption : caption)),
    [captions, draft]
  );
  const selected = displayCaptions.find((caption) => caption.id === selectedCaptionId) ?? null;
  const selectedOriginal = captions.find((caption) => caption.id === selectedCaptionId) ?? null;

  // -------------------------------------------------------------------------
  // Committing an edit
  // -------------------------------------------------------------------------
  const commitCaption = (
    updated: T,
    original: T,
    clampedBy: ClampReason | null,
    mode: DragMode
  ) => {
    const changed = updated.start !== original.start || updated.end !== original.end;
    if (clampedBy) showNotice(CLAMP_MESSAGES[clampedBy]);
    if (!changed) return;
    onTimingChange(updated);
    // Show the frame at the edited edge so the result can be checked at once.
    onSeek(mode === "resize-end" ? Math.max(updated.start, updated.end - 0.05) : updated.start);
  };

  const applyOperation = (caption: T, mode: DragMode, deltaSeconds: number): TimingResult<T> | null => {
    const bounds = boundsById.get(caption.id);
    if (!bounds) return null;
    if (mode === "move") return moveCaption(caption, deltaSeconds, bounds);
    if (mode === "resize-start") return resizeCaptionStart(caption, caption.start + deltaSeconds, bounds);
    return resizeCaptionEnd(caption, caption.end + deltaSeconds, bounds);
  };

  const nudge = (caption: T, mode: DragMode, deltaSeconds: number) => {
    const result = applyOperation(caption, mode, deltaSeconds);
    if (result) commitCaption(result.caption, caption, result.clampedBy, mode);
  };

  const handleNudgeKey = (event: ReactKeyboardEvent<HTMLElement>, caption: T, mode: DragMode) => {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return false;
    event.preventDefault();
    event.stopPropagation();
    const step = event.shiftKey ? NUDGE_COARSE_SECONDS : NUDGE_FINE_SECONDS;
    nudge(caption, mode, event.key === "ArrowLeft" ? -step : step);
    return true;
  };

  const commitStartField = (value: number) => {
    if (!selectedOriginal) return;
    const bounds = boundsById.get(selectedOriginal.id);
    if (!bounds) return;
    const result = resizeCaptionStart(selectedOriginal, value, bounds);
    commitCaption(result.caption, selectedOriginal, result.clampedBy, "resize-start");
  };

  const commitEndField = (value: number) => {
    if (!selectedOriginal) return;
    const bounds = boundsById.get(selectedOriginal.id);
    if (!bounds) return;
    const result = resizeCaptionEnd(selectedOriginal, value, bounds);
    commitCaption(result.caption, selectedOriginal, result.clampedBy, "resize-end");
  };

  // -------------------------------------------------------------------------
  // Pointer dragging (move / trim)
  // -------------------------------------------------------------------------
  const beginDrag = (event: ReactPointerEvent<HTMLElement>, caption: T, mode: DragMode) => {
    if (event.button !== 0) return;
    event.stopPropagation();
    const track = trackRef.current;
    const bounds = boundsById.get(caption.id);
    if (!track || !bounds) return;
    const width = track.getBoundingClientRect().width;
    if (width <= 0) return;

    event.currentTarget.setPointerCapture(event.pointerId);
    dragRef.current = {
      id: caption.id,
      mode,
      pointerId: event.pointerId,
      originX: event.clientX,
      origin: caption,
      bounds,
      secondsPerPixel: timelineSeconds / width,
      moved: false,
    };
    onSelectCaption(caption.id);
  };

  const updateDrag = (event: ReactPointerEvent<HTMLElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;

    const deltaX = event.clientX - drag.originX;
    if (!drag.moved && Math.abs(deltaX) < DRAG_THRESHOLD_PX) return;
    drag.moved = true;

    const delta = deltaX * drag.secondsPerPixel;
    // Hold Alt to disable snapping to the playhead.
    const snapThreshold = event.altKey ? 0 : SNAP_PX * drag.secondsPerPixel;
    const snapTargets = [currentTime];

    let result: TimingResult<T>;
    if (drag.mode === "move") {
      result = moveCaption(
        drag.origin,
        snapMoveDelta(drag.origin, delta, snapTargets, snapThreshold),
        drag.bounds
      );
    } else if (drag.mode === "resize-start") {
      result = resizeCaptionStart(
        drag.origin,
        snapTime(drag.origin.start + delta, snapTargets, snapThreshold),
        drag.bounds
      );
    } else {
      result = resizeCaptionEnd(
        drag.origin,
        snapTime(drag.origin.end + delta, snapTargets, snapThreshold),
        drag.bounds
      );
    }

    const next: Draft<T> = { id: drag.id, caption: result.caption, clampedBy: result.clampedBy };
    draftRef.current = next;
    setDraft(next);
  };

  const finishDrag = (event: ReactPointerEvent<HTMLElement>, cancelled = false) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    dragRef.current = null;
    try {
      event.currentTarget.releasePointerCapture(event.pointerId);
    } catch {
      /* the pointer was already released */
    }
    const finalDraft = draftRef.current;
    draftRef.current = null;
    setDraft(null);
    if (cancelled) return;

    if (!drag.moved) {
      // A plain click on the caption body selects it and jumps to its start.
      if (drag.mode === "move") onJumpToCaption(drag.id);
      return;
    }
    if (finalDraft) commitCaption(finalDraft.caption, drag.origin, finalDraft.clampedBy, drag.mode);
  };

  const dragHandlers = (caption: T, mode: DragMode) => ({
    onPointerDown: (event: ReactPointerEvent<HTMLElement>) => beginDrag(event, caption, mode),
    onPointerMove: updateDrag,
    onPointerUp: (event: ReactPointerEvent<HTMLElement>) => finishDrag(event),
    onPointerCancel: (event: ReactPointerEvent<HTMLElement>) => finishDrag(event, true),
  });

  // -------------------------------------------------------------------------
  // Scrubbing the playhead on the ruler / empty track
  // -------------------------------------------------------------------------
  const timeFromClientX = (clientX: number): number => {
    const rect = trackRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0) return 0;
    const time = ((clientX - rect.left) / rect.width) * timelineSeconds;
    return Math.min(Math.max(time, 0), duration > 0 ? duration : timelineSeconds);
  };

  const scrubHandlers = {
    onPointerDown: (event: ReactPointerEvent<HTMLElement>) => {
      if (event.button !== 0) return;
      event.currentTarget.setPointerCapture(event.pointerId);
      scrubPointerRef.current = event.pointerId;
      onSeek(timeFromClientX(event.clientX));
    },
    onPointerMove: (event: ReactPointerEvent<HTMLElement>) => {
      if (scrubPointerRef.current === event.pointerId) onSeek(timeFromClientX(event.clientX));
    },
    onPointerUp: (event: ReactPointerEvent<HTMLElement>) => {
      if (scrubPointerRef.current !== event.pointerId) return;
      scrubPointerRef.current = null;
      try {
        event.currentTarget.releasePointerCapture(event.pointerId);
      } catch {
        /* already released */
      }
    },
    onPointerCancel: () => {
      scrubPointerRef.current = null;
    },
  };

  const shortCaptionCount = useMemo(
    () => captions.filter(isTooShortToSee).length,
    [captions]
  );

  const handleFixShort = () => {
    const message = onFixShortCaptions();
    if (message) showNotice(message);
  };

  const handleAdd = () => {
    const message = onAddCaption();
    if (message) showNotice(message);
  };

  // -------------------------------------------------------------------------
  // Render
  // -------------------------------------------------------------------------
  return (
    <div className="sk-panel h-[148px] flex flex-col gap-1.5 p-2 shrink-0">
      <div className="flex h-7 shrink-0 justify-between items-center gap-4 px-1">
        <div className="flex items-center gap-4 min-w-0">
          <button
            type="button"
            onClick={handleAdd}
            className="sk-btn h-7 px-3.5 text-[13px] shrink-0"
          >
            <span className="text-green-400">+</span> Caption
          </button>

          {selected ? (
            <div className="sk-label flex items-center gap-3 text-[11px]">
              <span className="text-green-400 font-bold uppercase truncate max-w-[80px]">
                {selected.id}
              </span>
              <TimeField label="Start" value={selected.start} onCommit={commitStartField} />
              <TimeField label="End" value={selected.end} onCommit={commitEndField} />
              <span className="flex items-center gap-1.5">
                Dur
                <span className="sk-lcd px-1.5 py-1.5 text-[10px]">
                  {(selected.end - selected.start).toFixed(2)}
                </span>
              </span>
              <button
                type="button"
                onClick={() => onDeleteCaption(selected.id)}
                className="sk-btn sk-btn-danger h-6 w-7"
                title="Delete Caption"
                aria-label="Delete caption"
              >
                ✕
              </button>
            </div>
          ) : (
            <span className="sk-label text-[11.5px] truncate">
              Drag a caption to move it · drag its edges to trim · hold Alt to turn snapping off
            </span>
          )}
        </div>

        <div className="flex items-center gap-3 shrink-0">
          {notice && (
            <span role="status" className="text-[10px] text-amber-400">
              {notice}
            </span>
          )}
          {!notice && shortCaptionCount > 0 && (
            <span className="flex items-center gap-1.5 text-[11px] text-amber-400">
              {shortCaptionCount === 1
                ? "1 caption is too short to see"
                : `${shortCaptionCount} captions are too short to see`}
              <button
                type="button"
                onClick={handleFixShort}
                className="font-semibold underline hover:text-amber-200"
              >
                Fix
              </button>
            </span>
          )}
          <SaveIndicator
            status={saveStatus}
            error={saveError}
            onRetry={onRetrySave}
            onReload={onReload}
          />
          <button
            type="button"
            onClick={onResetCaptions}
            disabled={!canReset}
            title="Discard all caption edits and restore the original transcription"
            className="sk-btn h-[26px] px-3 text-xs"
          >
            Reset
          </button>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => onZoomChange(Math.max(0.5, zoom - 0.2))}
              className="sk-btn w-7 h-[26px]"
              aria-label="Zoom out"
            >
              -
            </button>
            <span className="sk-lcd px-2 py-1.5 text-center text-[10px]">{Math.round(zoom * 100)}%</span>
            <button
              type="button"
              onClick={() => onZoomChange(Math.min(3, zoom + 0.2))}
              className="sk-btn w-7 h-[26px]"
              aria-label="Zoom in"
            >
              +
            </button>
          </div>
        </div>
      </div>

      <div className="sk-well sk-scroll flex-1 min-h-0 overflow-x-auto overflow-y-hidden relative px-3 pt-1.5">
        <div ref={trackRef} className="relative" style={{ width: `${trackWidth}px` }}>
          {/* Ruler: click or drag to move the playhead */}
          <div
            className="relative h-5 cursor-pointer touch-none"
            aria-label="Timeline ruler"
            {...scrubHandlers}
          >
            {rulerTicks.map((time) => (
              <span
                key={time}
                className="absolute top-0 sk-tick text-[10.5px] leading-3 pointer-events-none select-none border-l border-white/20 pl-1 h-full"
                style={{ left: `${time * pxPerSecond}px` }}
              >
                {formatRulerLabel(time)}
              </span>
            ))}
          </div>

          {/* Caption track */}
          <div
            className="sk-lane relative h-[58px] touch-none"
            {...scrubHandlers}
          >
            {displayCaptions.map((caption, index) => {
              const isSelected = selectedCaptionId === caption.id;
              const isBeingDragged = draft?.id === caption.id;
              const bounds = boundsById.get(caption.id);
              const minDuration = minCaptionDuration(caption);
              const left = caption.start * pxPerSecond;
              const width = Math.max(6, (caption.end - caption.start) * pxPerSecond);

              return (
                <div
                  key={caption.id}
                  role="button"
                  tabIndex={0}
                  aria-pressed={isSelected}
                  aria-label={`Caption ${index + 1}: ${caption.text}. ${formatTimecode(
                    caption.start
                  )} to ${formatTimecode(caption.end)} seconds. Arrow keys move it.`}
                  title={`${formatTimecode(caption.start)}s → ${formatTimecode(caption.end)}s`}
                  className={`sk-clip absolute top-[3px] h-[52px] flex items-center overflow-hidden touch-none select-none ${
                    isBeingDragged ? "cursor-grabbing z-30" : "cursor-grab"
                  } ${
                    isSelected ? "sk-clip-on" : ""
                  }`}
                  style={{ left: `${left}px`, width: `${width}px` }}
                  {...dragHandlers(caption, "move")}
                  onKeyDown={(event) => {
                    if (handleNudgeKey(event, caption, "move")) return;
                    if (event.key === "Enter" || event.key === " ") {
                      event.preventDefault();
                      onJumpToCaption(caption.id);
                    }
                  }}
                >
                  <span
                    className="px-3.5 text-xs leading-loose font-semibold truncate w-full pointer-events-none"
                    dir={direction}
                    style={{ direction }}
                  >
                    {caption.text}
                  </span>

                  {/* Trim handles */}
                  <div
                    role="slider"
                    tabIndex={0}
                    aria-label="Caption start"
                    aria-valuemin={bounds?.lower ?? 0}
                    aria-valuemax={caption.end - minDuration}
                    aria-valuenow={caption.start}
                    aria-valuetext={`${formatTimecode(caption.start)} seconds`}
                    className="sk-grip absolute left-[3px] top-[3px] bottom-[3px] w-[9px] max-w-[40%] cursor-ew-resize touch-none z-10"
                    {...dragHandlers(caption, "resize-start")}
                    onKeyDown={(event) => void handleNudgeKey(event, caption, "resize-start")}
                  />
                  <div
                    role="slider"
                    tabIndex={0}
                    aria-label="Caption end"
                    aria-valuemin={caption.start + minDuration}
                    aria-valuemax={
                      bounds && Number.isFinite(bounds.upper) ? bounds.upper : timelineSeconds
                    }
                    aria-valuenow={caption.end}
                    aria-valuetext={`${formatTimecode(caption.end)} seconds`}
                    className="sk-grip absolute right-[3px] top-[3px] bottom-[3px] w-[9px] max-w-[40%] cursor-ew-resize touch-none z-10"
                    {...dragHandlers(caption, "resize-end")}
                    onKeyDown={(event) => void handleNudgeKey(event, caption, "resize-end")}
                  />
                </div>
              );
            })}
          </div>

          {/* Playhead */}
          <div
            className="sk-needle absolute top-0 bottom-0 z-40 pointer-events-none"
            style={{ left: `${currentTime * pxPerSecond}px` }}
          >
            <div className="sk-needle-cap absolute -top-1 -left-[6px]" />
          </div>
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Start / End numeric field: edit freely, commit on Enter or blur.
// ---------------------------------------------------------------------------
function TimeField({
  label,
  value,
  onCommit,
}: {
  label: string;
  value: number;
  onCommit: (seconds: number) => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const [invalid, setInvalid] = useState(false);

  const commit = () => {
    if (draft === null) return;
    const parsed = parseTimecode(draft);
    setDraft(null);
    if (parsed === null) {
      setInvalid(true);
      return;
    }
    setInvalid(false);
    if (Math.abs(parsed - value) > 0.0005) onCommit(parsed);
  };

  return (
    <label className="flex items-center gap-1.5">
      <span>{label}</span>
      <input
        type="text"
        inputMode="decimal"
        aria-label={`${label} time in seconds`}
        aria-invalid={invalid}
        value={draft ?? formatTimecode(value)}
        onFocus={(event) => {
          setInvalid(false);
          event.currentTarget.select();
        }}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={commit}
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            event.currentTarget.blur();
          } else if (event.key === "Escape") {
            setDraft(null);
            event.currentTarget.blur();
          } else if (event.key === "ArrowUp" || event.key === "ArrowDown") {
            event.preventDefault();
            const step = event.shiftKey ? NUDGE_COARSE_SECONDS : NUDGE_FINE_SECONDS;
            setDraft(null);
            onCommit(value + (event.key === "ArrowUp" ? step : -step));
          }
        }}
        className="caption-time-input sk-lcd w-16 px-1 py-1.5 text-center text-[10px]"
      />
    </label>
  );
}

function SaveIndicator({
  status,
  error,
  onRetry,
  onReload,
}: {
  status: AutosaveStatus;
  error: string | null;
  onRetry: () => void;
  onReload: () => void;
}) {
  if (status === "idle") return null;
  if (status === "pending" || status === "saving") return <span className="text-xs text-gray-300">Saving…</span>;
  if (status === "saved") return (
      <span className="flex items-center gap-1.5 text-xs font-semibold text-green-300">
        <span className="sk-led" /> Saved
      </span>
    );

  const isConflict = status === "conflict";
  return (
    <span className="text-[10px] text-red-400 flex items-center gap-1.5" title={error ?? undefined}>
      <span className="max-w-[260px] truncate">
        {isConflict ? "Captions changed elsewhere" : `Not saved yet: ${error ?? "no answer from server"}`}
      </span>
      <button
        type="button"
        onClick={isConflict ? onReload : onRetry}
        className="underline hover:text-red-300"
      >
        {isConflict ? "Reload" : "Retry"}
      </button>
    </span>
  );
}