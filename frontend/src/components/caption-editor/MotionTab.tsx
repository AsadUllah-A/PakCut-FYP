"use client";

import {
  DEFAULT_MOTION_LAYOUT,
  MOTION_LAYOUTS,
  type MotionLayoutId,
} from "./captionMotionLayouts";

type MotionTabProps = {
  activeLayout: MotionLayoutId;
  setActiveLayout: (layout: MotionLayoutId) => void;
  onResetPositions: () => void;
  hasManualPositions: boolean;
  usedStackedFallback: boolean;
  fallbackWordCount: number;
  layoutError: string | null;
};

export default function MotionTab({
  activeLayout,
  setActiveLayout,
  onResetPositions,
  hasManualPositions,
  usedStackedFallback,
  fallbackWordCount,
  layoutError,
}: MotionTabProps) {
  return (
    <div className="space-y-4">
      <div>
        <h3 className="text-sm font-semibold text-white">Layout &amp; motion</h3>
        <p className="mt-1 text-[11px] leading-relaxed text-gray-400">
          Where the words go and how they move. Works with any style.
        </p>
      </div>

      <section aria-labelledby="motion-layout-heading">
        <h4
          id="motion-layout-heading"
          className="sk-label mb-2 text-xs font-bold uppercase"
        >
          Layout
        </h4>
        <div className="sk-well grid grid-cols-3 gap-x-2 gap-y-2.5 p-2.5 pb-4">
          {MOTION_LAYOUTS.map((layout) => {
            const selected = activeLayout === layout.id;
            const enabled = layout.enabled || layout.id === DEFAULT_MOTION_LAYOUT;
            return (
              <button
                key={layout.id}
                type="button"
                disabled={!enabled}
                title={
                  enabled
                    ? layout.label
                    : layout.id === "around-person"
                      ? "Phase 2: person detection is not available yet."
                      : "Available after the first motion-layout review."
                }
                aria-pressed={selected}
                onClick={() => setActiveLayout(layout.id)}
                className={`sk-pad relative flex min-h-[58px] flex-col items-center justify-center gap-0.5 px-1 py-1.5 ${
                  selected ? "sk-pad-on" : ""
                }`}
              >
                <svg
                  aria-hidden="true"
                  className="h-6 w-9"
                  viewBox="0 0 40 36"
                  fill="none"
                >
                  {layout.marks.map((mark, index) => (
                    <rect
                      key={`${layout.id}-${index}`}
                      x={mark.x * 8 + 1}
                      y={mark.y * 8 + 1}
                      width={mark.width * 8}
                      height="4"
                      rx="2"
                      fill={selected ? "#04220f" : "#e6e8ea"}
                    />
                  ))}
                </svg>
                <span className="text-[10px] font-semibold leading-tight">
                  {layout.label}
                </span>
                {!enabled && (
                  <span className="sr-only">
                    {layout.id === "around-person"
                      ? "Phase 2, unavailable"
                      : "Coming after phase 1 review"}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </section>

      {usedStackedFallback && (
        <p
          role="status"
          className="rounded border border-amber-500/30 bg-amber-500/10 px-2.5 py-2 text-[11px] leading-relaxed text-amber-200"
        >
          Stacked fallback is active for this chunk to keep {fallbackWordCount} words inside
          the safe area at the minimum readable size.
        </p>
      )}
      {layoutError && (
        <p
          role="alert"
          className="rounded border border-red-500/30 bg-red-500/10 px-2.5 py-2 text-[11px] leading-relaxed text-red-200"
        >
          {layoutError}
        </p>
      )}

      <button
        type="button"
        onClick={onResetPositions}
        disabled={!hasManualPositions}
        className="sk-btn w-full px-3 py-2 text-xs"
      >
        Reset positions
      </button>
    </div>
  );
}