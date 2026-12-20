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
          className="mb-2 text-[10px] font-bold uppercase tracking-wider text-gray-400"
        >
          Layout
        </h4>
        <div className="grid grid-cols-3 gap-1.5">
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
                className={`relative flex min-h-[64px] flex-col items-center justify-center gap-1 rounded-xl border px-1.5 py-2 transition-colors ${
                  selected
                    ? "border-amber-300 bg-amber-400 text-black"
                    : enabled
                      ? "border-[#2e2e30] bg-[#1a1a1b] text-gray-200 hover:border-[#555]"
                      : "cursor-not-allowed border-[#272729] bg-[#171718] text-gray-600"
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
                      fill={selected ? "#151515" : enabled ? "#e5e7eb" : "#52525b"}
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
        className="w-full rounded-lg border border-[#3b3b3e] px-3 py-2 text-xs font-medium text-gray-200 transition hover:bg-[#242426] disabled:cursor-not-allowed disabled:opacity-40"
      >
        Reset positions
      </button>
    </div>
  );
}
