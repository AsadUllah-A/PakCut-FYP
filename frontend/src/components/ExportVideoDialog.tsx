"use client";

import { Check, Monitor, Smartphone, Upload, X } from "lucide-react";
import { createPortal } from "react-dom";
import { useEffect, useState } from "react";

export type ExportSettings = {
  quality: "original" | "480p" | "720p" | "1080p";
  frame_rate: "original" | "30" | "25" | "24";
  file_size: "best_quality" | "smaller_file";
};

type ExportVideoDialogProps = {
  disabled?: boolean;
  status: "idle" | "processing" | "done" | "error";
  error?: string;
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

export default function ExportVideoDialog({
  disabled = false,
  status,
  error,
  onClose,
  onExport,
}: ExportVideoDialogProps) {
  const [quality, setQuality] = useState<ExportSettings["quality"]>("original");
  const [frameRate, setFrameRate] = useState<ExportSettings["frame_rate"]>("original");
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

  return createPortal(
    <div
      className="fixed inset-0 z-[9999] isolate flex h-[100dvh] w-screen items-center justify-center overflow-hidden bg-black/70 p-3 backdrop-blur-md sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="export-video-title"
    >
      <section
        className="sk-panel relative max-h-[calc(100dvh-24px)] w-full max-w-[560px] overflow-hidden rounded-[22px] border border-green-500/80 px-3 py-7 shadow-[0_0_35px_#16a34a30,inset_0_1px_0_#ffffff20] sm:px-4 sm:py-8"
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
                Export video
              </h2>
              <p className="mt-1 text-xs text-gray-300 sm:text-base">Choose quality and settings</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close export settings"
            className="sk-btn h-9 w-9 shrink-0 rounded-xl text-gray-200"
          >
            <X aria-hidden="true" size={23} />
          </button>
        </header>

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
            onClick={() => {
              void onExport({
                quality,
                frame_rate: frameRate,
                file_size: "best_quality",
              });
            }}
            disabled={busy || disabled}
            className="sk-btn sk-btn-on min-h-[50px] w-full rounded-full px-6 text-lg font-bold sm:text-xl"
            style={{ color: "#fff", textShadow: "0 1px 2px #0009" }}
          >
            {busy ? (
              <>
                <span className="h-5 w-5 animate-spin rounded-full border-2 border-green-950/30 border-t-green-950" />
                Exporting video…
              </>
            ) : (
              <>
                <Upload aria-hidden="true" size={25} strokeWidth={2.8} />
                Export Video
              </>
            )}
          </button>
          <p className="mt-3 text-center text-xs text-gray-300" aria-live="polite">
            {busy && "Rendering your edited video. This may take a few minutes."}
            {status === "done" && "Export complete. Your download has started."}
            {status === "error" && error}
            {status === "idle" && "Your current edited captions will be included in the exported video."}
          </p>
        </div>
      </section>
    </div>,
    portalTarget,
  );
}
