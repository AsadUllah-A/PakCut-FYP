"use client";

import { Check, Monitor, Pause, Play, Smartphone, Upload, X } from "lucide-react";
import { createPortal } from "react-dom";
import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import ExportWaveform from "@/components/ExportWaveform";

export type ExportSettings = {
  quality: "original" | "480p" | "720p" | "1080p";
  frame_rate: "original" | "30" | "25" | "24";
  file_size: "best_quality" | "smaller_file";
};

export type ExportStage = "queued" | "preparing" | "rendering" | "saving";

type ExportVideoDialogProps = {
  disabled?: boolean;
  status: "idle" | "processing" | "done" | "error";
  stage: ExportStage;
  /** 0 to 100, reported by the server. */
  progress: number;
  secondsLeft: number | null;
  error?: string;
  exportedUrl?: string;
  /** Settings of the last export, so reopening the dialog shows them again. */
  initialSettings: ExportSettings | null;
  /** The editor's own preview (video and captions). It is shown here while exporting. */
  previewRef: RefObject<HTMLDivElement | null>;
  previewAspectRatio: number;
  isPlaying: boolean;
  currentTime: number;
  duration: number;
  onTogglePlay: () => void;
  onPausePreview: () => void;
  onDownload: () => void;
  onChangeSettings: () => void;
  onClose: () => void;
  onExport: (settings: ExportSettings) => void | Promise<void>;
};

const qualityOptions = [
  { value: "original", label: "Original", description: "Original, no crop", icon: Monitor },
  { value: "480p", label: "480p", description: "Good quality", icon: Smartphone },
  { value: "720p", label: "720p", description: "Clear quality", icon: Smartphone },
  { value: "1080p", label: "1080p", description: "Full HD", icon: Smartphone },
] as const;

const frameRateOptions = [
  { value: "original", label: "Original" },
  { value: "30", label: "30 fps" },
  { value: "25", label: "25 fps" },
  { value: "24", label: "24 fps" },
] as const;

const exportSteps = ["Preparing video", "Adding captions", "Saving video"];
const stepIndexByStage: Record<ExportStage, number> = {
  queued: 0,
  preparing: 0,
  rendering: 1,
  saving: 2,
};

const formatClock = (seconds: number) => {
  const total = Number.isFinite(seconds) ? Math.max(0, Math.floor(seconds)) : 0;
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
};

const formatTimeLeft = (seconds: number) =>
  seconds < 60
    ? `${Math.max(5, Math.ceil(seconds / 5) * 5)} sec left`
    : `${Math.ceil(seconds / 60)} min left`;

const describeSettings = (quality: ExportSettings["quality"], frameRate: ExportSettings["frame_rate"]) =>
  `${quality === "original" ? "Original quality" : quality}, ${
    frameRate === "original" ? "original frame rate" : `${frameRate} fps`
  }`;

/** Counts up to the newest value instead of jumping. */
function useCountUp(target: number): number {
  const [shown, setShown] = useState(target);
  useEffect(() => {
    if (shown === target) return;
    const timer = setTimeout(
      () => setShown(shown < target ? shown + 1 : target),
      Math.max(16, 900 / Math.max(1, target - shown))
    );
    return () => clearTimeout(timer);
  }, [shown, target]);
  return shown;
}

/**
 * Moves an element without stopping the video inside it. Browsers without moveBefore()
 * pause a moved video, so playback is started again there.
 */
function moveElement(node: HTMLElement, parent: HTMLElement) {
  const video = node.querySelector("video");
  const wasPlaying = Boolean(video && !video.paused);
  const target = parent as HTMLElement & {
    moveBefore?: (child: Node, before: Node | null) => void;
  };
  try {
    if (!target.moveBefore) throw new Error("moveBefore is not supported");
    target.moveBefore(node, null);
  } catch {
    parent.appendChild(node);
  }
  if (wasPlaying && video?.paused) video.play().catch(() => {});
}

/**
 * Shows the editor's preview inside the dialog. The real preview is borrowed and given back
 * when the dialog closes, so captions, fonts and motion are exactly those of the editor.
 */
function BorrowedPreview({ previewRef }: { previewRef: RefObject<HTMLDivElement | null> }) {
  const slotRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const node = previewRef.current;
    const slot = slotRef.current;
    const home = node?.parentElement;
    if (!node || !slot || !home) return;
    moveElement(node, slot);
    return () => moveElement(node, home);
  }, [previewRef]);
  // "inert" makes the preview view-only: captions cannot be dragged or selected here.
  return <div ref={slotRef} inert className="absolute inset-0 flex" />;
}

function PreviewPlayer({
  previewRef,
  aspectRatio,
  exportedUrl,
  failed,
  isPlaying,
  currentTime,
  duration,
  onTogglePlay,
  onPausePreview,
}: {
  previewRef: RefObject<HTMLDivElement | null>;
  aspectRatio: number;
  exportedUrl?: string;
  failed: boolean;
  isPlaying: boolean;
  currentTime: number;
  duration: number;
  onTogglePlay: () => void;
  onPausePreview: () => void;
}) {
  // After the export, the finished file replaces the editor preview once it can play.
  const exportedRef = useRef<HTMLVideoElement>(null);
  const [exportedReady, setExportedReady] = useState(false);
  const [exportedPlaying, setExportedPlaying] = useState(false);
  const [exportedTime, setExportedTime] = useState(0);
  const showExported = Boolean(exportedUrl) && exportedReady;
  const playing = showExported ? exportedPlaying : isPlaying;
  const time = showExported ? exportedTime : currentTime;

  const togglePlay = () => {
    const exported = exportedRef.current;
    if (!showExported || !exported) {
      onTogglePlay();
    } else if (exported.paused) {
      exported.play().catch(() => {});
    } else {
      exported.pause();
    }
  };

  const portrait = aspectRatio < 0.9;
  return (
    <div
      className={`relative shrink-0 self-center overflow-hidden rounded-xl bg-black shadow-[0_0_0_1px_#000,0_0_0_2px_#ffffff1f,0_10px_24px_#000a] ${
        failed ? "brightness-[.6] grayscale" : ""
      }`}
      style={{
        aspectRatio,
        width: portrait
          ? `min(38vw, ${Math.round(320 * aspectRatio)}px, calc(46dvh * ${aspectRatio}))`
          : "min(46vw, 250px)",
      }}
    >
      <BorrowedPreview previewRef={previewRef} />
      {exportedUrl && (
        <video
          ref={exportedRef}
          src={exportedUrl}
          autoPlay
          muted
          loop
          playsInline
          onCanPlay={() => {
            if (exportedReady) return;
            setExportedReady(true);
            onPausePreview();
          }}
          onError={() => setExportedReady(false)}
          onPlay={() => setExportedPlaying(true)}
          onPause={() => setExportedPlaying(false)}
          onTimeUpdate={(event) => setExportedTime(event.currentTarget.currentTime)}
          className={`absolute inset-0 z-40 h-full w-full bg-black object-contain ${
            showExported ? "" : "invisible"
          }`}
        />
      )}
      <button
        type="button"
        onClick={togglePlay}
        aria-label={playing ? "Pause preview" : "Play preview"}
        className="absolute inset-0 z-50 flex cursor-pointer items-end bg-gradient-to-t from-black/55 to-transparent to-25% p-2 text-white focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-green-400"
      >
        <span className="flex w-full items-center gap-1.5 text-[11px] font-semibold tabular-nums drop-shadow">
          {playing ? (
            <Pause aria-hidden="true" size={13} fill="currentColor" strokeWidth={0} />
          ) : (
            <Play aria-hidden="true" size={13} fill="currentColor" strokeWidth={0} />
          )}
          <span className="h-[3px] flex-1 overflow-hidden rounded-full bg-white/35">
            <span
              className="block h-full origin-left rounded-full bg-white"
              style={{ transform: `scaleX(${duration > 0 ? Math.min(1, time / duration) : 0})` }}
            />
          </span>
          {formatClock(time)}
        </span>
      </button>
    </div>
  );
}

/** The chosen options, shown again (locked) while the export runs. */
function LockedOptions({
  title,
  options,
  selected,
}: {
  title: string;
  options: ReadonlyArray<{ value: string; label: string }>;
  selected: string;
}) {
  return (
    <div className="flex items-center gap-2 sm:gap-3">
      <span className="w-[72px] shrink-0 text-xs text-gray-400 sm:w-[84px] sm:text-[13px]">{title}</span>
      <span className="grid flex-1 grid-cols-4 gap-1.5">
        {options.map(({ value, label }) => (
          <span
            key={value}
            aria-current={value === selected || undefined}
            className={`rounded-md py-1 text-center text-[11px] sm:text-xs ${
              value === selected
                ? "bg-green-500/20 font-semibold text-green-300 shadow-[inset_0_0_0_1px_#22c55e80]"
                : "bg-white/[.04] text-gray-500"
            }`}
          >
            {label}
          </span>
        ))}
      </span>
    </div>
  );
}

export default function ExportVideoDialog({
  disabled = false,
  status,
  stage,
  progress,
  secondsLeft,
  error,
  exportedUrl,
  initialSettings,
  previewRef,
  previewAspectRatio,
  isPlaying,
  currentTime,
  duration,
  onTogglePlay,
  onPausePreview,
  onDownload,
  onChangeSettings,
  onClose,
  onExport,
}: ExportVideoDialogProps) {
  const [quality, setQuality] = useState<ExportSettings["quality"]>(
    initialSettings?.quality ?? "original"
  );
  const [frameRate, setFrameRate] = useState<ExportSettings["frame_rate"]>(
    initialSettings?.frame_rate ?? "original"
  );
  const shownPercent = useCountUp(Math.min(99, Math.max(0, Math.round(progress))));
  const [portalTarget, setPortalTarget] = useState<HTMLElement | null>(null);
  const busy = status === "processing";

  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    setPortalTarget(document.body);
    return () => {
      document.body.style.overflow = previousOverflow;
    };
  }, []);

  if (!portalTarget) return null;

  const showSettings = status === "idle";
  const startExport = () => {
    void onExport({ quality, frame_rate: frameRate, file_size: "best_quality" });
  };
  const heading = {
    idle: { title: "Export video", subtitle: "Choose quality and settings" },
    processing: { title: "Exporting your video", subtitle: "Keep this page open until it finishes" },
    done: { title: "Your video is ready", subtitle: "The download has started" },
    error: { title: "Export stopped", subtitle: "Your captions are still in the editor" },
  }[status];
  const activeStep = stepIndexByStage[stage];

  return createPortal(
    <div
      className="fixed inset-0 z-[9999] isolate flex h-[100dvh] w-screen items-center justify-center overflow-hidden bg-black/70 p-3 backdrop-blur-md sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="export-video-title"
    >
      <section
        className="sk-panel relative max-h-[calc(100dvh-24px)] w-full max-w-[560px] overflow-y-auto overflow-x-hidden rounded-[22px] border border-green-500/80 px-3 py-7 shadow-[0_0_35px_#16a34a30,inset_0_1px_0_#ffffff20] sm:px-4 sm:py-8"
        style={{
          background:
            "radial-gradient(ellipse at 90% 0%, #10331e 0%, transparent 36%), linear-gradient(145deg, #101512, #0a0a0b 60%, #18191b)",
        }}
      >
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -right-20 -top-32 h-64 w-96 rotate-[-18deg] rounded-[50%] border-t-[22px] border-green-500/20"
        />
        <header className="relative mb-6 flex items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-2 sm:gap-4">
            <img src="/logo.png" alt="PakCut" className="h-9 w-auto shrink-0 object-contain sm:h-10" />
            <div>
              <h2 id="export-video-title" className="text-xl font-bold tracking-tight text-white sm:text-[28px]">
                {heading.title}
              </h2>
              <p className="mt-1 text-xs text-gray-300 sm:text-base">{heading.subtitle}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close export window"
            className="sk-btn h-9 w-9 shrink-0 rounded-xl text-gray-200"
          >
            <X aria-hidden="true" size={23} />
          </button>
        </header>

        {showSettings ? (
        <>
        <div className="relative space-y-6">
          <fieldset>
            <legend className="mb-3 flex items-center gap-2 text-base font-semibold text-white">
              <span className="h-4 w-1.5 rounded-full bg-green-500 shadow-[0_0_10px_#22c55e]" />
              Quality
            </legend>
            <div className="grid grid-cols-2 gap-2.5">
              {qualityOptions.map(({ value, label, description, icon: Icon }) => {
                const selected = quality === value;
                return (
                  <button
                    key={value}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => setQuality(value)}
                    disabled={busy || disabled}
                    style={
                      selected
                        ? {
                            background:
                              "linear-gradient(#8cf6a7, #45df67 50%, #16b943)",
                            boxShadow:
                              "inset 0 1px 0 #ffffffb0, inset 0 -2px 0 #0a5a2766, 0 2px 3px #000a, 0 0 16px #22c55e73",
                          }
                        : undefined
                    }
                    className={`sk-card flex min-h-[64px] items-center gap-2 px-2.5 py-1.5 text-left transition sm:gap-3 sm:px-4 ${
                      selected ? "sk-card-on" : ""
                    }`}
                  >
                    {selected ? (
                      <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-green-950 text-green-400 sm:h-8 sm:w-8">
                        <Check aria-hidden="true" size={18} strokeWidth={3} />
                      </span>
                    ) : (
                      <Icon aria-hidden="true" className="shrink-0 text-gray-400" size={22} />
                    )}
                    <span className="min-w-0">
                      <span className={`block text-sm font-bold sm:text-base ${selected ? "text-green-950" : "text-white"}`}>
                        {label}
                      </span>
                      <span className={`block text-xs leading-tight sm:text-sm ${selected ? "text-green-950/90" : "text-gray-300"}`}>
                        {description}
                      </span>
                    </span>
                  </button>
                );
              })}
            </div>
          </fieldset>

          <fieldset>
            <legend className="mb-3 flex items-center gap-2 text-base font-semibold text-white">
              <span className="h-4 w-1.5 rounded-full bg-green-500 shadow-[0_0_10px_#22c55e]" />
              Frame rate
            </legend>
            <div className="grid grid-cols-4 gap-2">
              {frameRateOptions.map(({ value, label }) => {
                const selected = frameRate === value;
                return (
                  <button
                    key={value}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => setFrameRate(value)}
                    disabled={busy || disabled}
                    className={`sk-btn min-h-[44px] px-1.5 text-xs sm:px-3 sm:text-sm ${
                      selected ? "sk-btn-on" : ""
                    }`}
                  >
                    {label}
                  </button>
                );
              })}
            </div>
          </fieldset>
        </div>

        <div className="relative mt-6">
          <button
            type="button"
            onClick={startExport}
            disabled={busy || disabled}
            className="sk-btn sk-btn-on min-h-[50px] w-full rounded-full px-6 text-lg font-bold sm:text-xl"
            style={{ color: "#fff", textShadow: "0 1px 2px #0009" }}
          >
            <Upload aria-hidden="true" size={25} strokeWidth={2.8} />
            Export Video
          </button>
          <p className="mt-3 text-center text-xs text-gray-300">
            Your current edited captions will be included in the exported video.
          </p>
        </div>
        </>
        ) : (
          <div className="relative">
            <div className="flex items-stretch gap-4 sm:gap-[22px]">
              <PreviewPlayer
                previewRef={previewRef}
                aspectRatio={previewAspectRatio}
                exportedUrl={status === "done" ? exportedUrl : undefined}
                failed={status === "error"}
                isPlaying={isPlaying}
                currentTime={currentTime}
                duration={duration}
                onTogglePlay={onTogglePlay}
                onPausePreview={onPausePreview}
              />

              {busy ? (
                <div className="flex min-w-0 flex-1 flex-col">
                  <div
                    role="progressbar"
                    aria-label="Export progress"
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={shownPercent}
                    className="sk-lcd flex w-full flex-wrap items-end gap-x-2 gap-y-1.5 px-3 py-3 sm:px-4"
                    style={{ borderRadius: 12, display: "flex" }}
                  >
                    <span className="relative text-[36px] leading-none sm:text-[52px]">
                      <span aria-hidden="true" className="absolute inset-0 opacity-[.09]">
                        88
                      </span>
                      {String(shownPercent).padStart(2, "0")}
                    </span>
                    <span className="text-xl font-bold leading-none sm:text-[26px]">%</span>
                    <span
                      className="ml-auto whitespace-normal text-right text-xs font-medium leading-snug text-gray-400 sm:text-[13.5px]"
                      style={{ textShadow: "none", fontFamily: "Inter, system-ui, sans-serif" }}
                    >
                      {secondsLeft !== null ? (
                        <>
                          About
                          <br />
                          {formatTimeLeft(secondsLeft)}
                        </>
                      ) : null}
                    </span>
                  </div>
                  <ol className="my-auto grid gap-4 py-4 pl-0.5 sm:gap-6" aria-live="polite">
                    {exportSteps.map((label, index) => {
                      const finished = index < activeStep;
                      const active = index === activeStep;
                      return (
                        <li
                          key={label}
                          className={`flex items-center gap-3 text-sm sm:text-base ${
                            active ? "font-semibold text-white" : finished ? "text-gray-300" : "text-gray-500"
                          }`}
                        >
                          {finished ? (
                            <span className="flex h-[22px] w-[22px] shrink-0 items-center justify-center rounded-full bg-gradient-to-b from-[#8cf6a7] to-[#16b943] text-green-950">
                              <Check aria-hidden="true" size={14} strokeWidth={3.5} />
                            </span>
                          ) : (
                            <span
                              aria-hidden="true"
                              className={`h-[22px] w-[22px] shrink-0 rounded-full border-2 ${
                                active
                                  ? "animate-spin border-green-500/25 border-t-green-400"
                                  : "border-[#3b4240]"
                              }`}
                            />
                          )}
                          {active && stage === "queued" ? "Waiting for another export" : label}
                        </li>
                      );
                    })}
                  </ol>
                </div>
              ) : status === "done" ? (
                <div className="flex min-w-0 flex-1 flex-col justify-center" role="status">
                  <svg viewBox="0 0 92 92" aria-hidden="true" className="export-pop h-[76px] w-[76px] overflow-visible sm:h-[92px] sm:w-[92px]">
                    <circle className="export-ring" cx="46" cy="46" r="38" fill="none" stroke="#22c55e" strokeWidth="2" />
                    <circle cx="46" cy="46" r="38" fill="#0c2a17" stroke="#22c55e" strokeWidth="3" />
                    <path className="export-tick" d="M29 47.5 41 59 64 34" pathLength={1} fill="none" stroke="#8cf6a7" strokeWidth="6.5" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                  <h3 className="mt-4 text-lg font-bold text-white sm:text-[22px]">Export complete</h3>
                  <p className="mt-1.5 text-sm leading-relaxed text-gray-300 sm:text-[15px]">
                    {describeSettings(quality, frameRate)}
                    <br />
                    {Math.round(duration)} seconds
                  </p>
                </div>
              ) : (
                <div className="flex min-w-0 flex-1 flex-col justify-center" role="alert">
                  <span className="flex h-[64px] w-[64px] items-center justify-center rounded-full border-2 border-red-500 bg-[#2a1212] text-4xl font-bold text-red-300 sm:h-[76px] sm:w-[76px]">
                    !
                  </span>
                  <h3 className="mt-4 text-lg font-bold leading-snug text-white sm:text-[21px]">
                    The video could not be exported
                  </h3>
                  <p className="mt-1.5 line-clamp-5 break-words text-sm leading-relaxed text-gray-300 sm:text-[15px]">
                    {error || "Please try again."}
                  </p>
                </div>
              )}
            </div>

            <div className="mt-5">
              <ExportWaveform
                percent={progress}
                state={status === "done" ? "done" : status === "error" ? "failed" : "running"}
              />
            </div>

            {busy ? (
              <div className="mt-4 grid gap-2">
                <LockedOptions title="Quality" options={qualityOptions} selected={quality} />
                <LockedOptions title="Frame rate" options={frameRateOptions} selected={frameRate} />
              </div>
            ) : (
              <div className="mt-5 flex gap-3">
                <button
                  type="button"
                  onClick={onChangeSettings}
                  className="sk-btn min-h-[50px] flex-1 px-3 text-sm font-bold sm:text-[17px]"
                  style={{ borderRadius: 999 }}
                >
                  Change settings
                </button>
                <button
                  type="button"
                  onClick={status === "done" ? onDownload : startExport}
                  disabled={disabled}
                  className="sk-btn sk-btn-on min-h-[50px] flex-1 px-3 text-sm font-bold sm:text-[17px]"
                  style={{ borderRadius: 999, color: "#fff", textShadow: "0 1px 2px #0009" }}
                >
                  {status === "done" ? "Download again" : "Try again"}
                </button>
              </div>
            )}
          </div>
        )}
      </section>
    </div>,
    portalTarget,
  );
}