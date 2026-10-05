
"use client";

import {
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type DragEvent,
  type KeyboardEvent,
} from "react";
import {
  MAX_VIDEO_SIZE_LABEL,
  SUPPORTED_FORMATS_LABEL,
  VIDEO_INPUT_ACCEPT,
  formatFileSize,
  validateVideoFile,
} from "@/lib/video_upload";

type VideoUploaderProps = {
  /** Called with the validated file, or null when the selection is removed. */
  onFileChange?: (file: File | null) => void;
};

export default function VideoUploader({
  onFileChange,
}: VideoUploaderProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const latestRequest = useRef(0);

  const [file, setFile] = useState<File | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [isValidating, setIsValidating] = useState(false);
  const [videoUrl, setVideoUrl] = useState<string | null>(null);

  // Create/revoke the local preview URL.
  useEffect(() => {
    if (!file) {
      setVideoUrl(null);
      return;
    }

    const url = URL.createObjectURL(file);
    setVideoUrl(url);

    return () => {
      URL.revokeObjectURL(url);
    };
  }, [file]);

  const handleFiles = async (files: File[]) => {
    if (files.length === 0) return;

    const requestId = ++latestRequest.current;
    setError(null);

    if (files.length > 1) {
      setIsValidating(false);
      setError("Upload one video at a time.");
      return;
    }

    setIsValidating(true);

    const result = await validateVideoFile(files[0]);

    // A newer selection or a removal happened while validating.
    if (requestId !== latestRequest.current) return;

    setIsValidating(false);

    if (!result.ok) {
      setError(result.error);
      return;
    }

    setFile(result.file);
    onFileChange?.(result.file);
  };

  const openFileDialog = () => {
    inputRef.current?.click();
  };

  const handleInputChange = (e: ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);

    // Allow selecting the same file again after removing it.
    e.target.value = "";

    void handleFiles(files);
  };

  const handleDragOver = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(true);
  };

  const handleDragLeave = (e: DragEvent<HTMLDivElement>) => {
    if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
      setIsDragging(false);
    }
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);

    void handleFiles(Array.from(e.dataTransfer.files));
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      openFileDialog();
    }
  };

  const handleRemove = () => {
    latestRequest.current += 1;

    setIsValidating(false);
    setFile(null);
    setVideoUrl(null);
    setError(null);

    onFileChange?.(null);
  };

  return (
    <div>
      <input
        ref={inputRef}
        type="file"
        accept={VIDEO_INPUT_ACCEPT}
        onChange={handleInputChange}
        className="hidden"
        tabIndex={-1}
        aria-hidden="true"
      />

      {file && videoUrl ? (
        /* Video Preview */
        <div className="relative overflow-hidden rounded-2xl border border-neutral-800 bg-neutral-950">
          <div className="relative aspect-video w-full bg-black">
            <video
              src={videoUrl}
              controls
              preload="metadata"
              className="h-full w-full object-contain"
            />

            {/* Remove / Cross Button */}
            <button
              type="button"
              onClick={handleRemove}
              aria-label="Remove video"
              className="absolute right-3 top-3 z-10 flex h-9 w-9 items-center justify-center rounded-full border border-white/10 bg-black/70 text-gray-300 backdrop-blur-sm transition-all hover:border-red-500/50 hover:bg-red-500/20 hover:text-red-400 focus:outline-none focus-visible:ring-2 focus-visible:ring-green-500/40"
            >
              <svg
                className="h-5 w-5"
                fill="none"
                stroke="currentColor"
                viewBox="0 0 24 24"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M6 18L18 6M6 6l12 12"
                />
              </svg>
            </button>
          </div>

          {/* Video Information */}
          <div className="flex items-center justify-between gap-4 border-t border-neutral-800 bg-neutral-950 px-4 py-3">
            <div className="min-w-0 flex-1">
              <p
                className="truncate text-sm font-medium text-white"
                title={file.name}
              >
                {file.name}
              </p>

              <p className="mt-1 text-xs text-gray-500">
                {formatFileSize(file.size)}
              </p>
            </div>

            <button
              type="button"
              onClick={openFileDialog}
              className="shrink-0 rounded-lg border border-neutral-800 px-3 py-1.5 text-sm text-gray-400 transition-colors hover:border-green-500/50 hover:text-green-400 focus:outline-none focus-visible:ring-2 focus-visible:ring-green-500/40"
            >
              Change video
            </button>
          </div>
        </div>
      ) : (
        /* Upload Area */
        <div
          role="button"
          tabIndex={0}
          aria-label="Upload a video. Drop a file here or press Enter to browse."
          aria-busy={isValidating}
          onClick={openFileDialog}
          onKeyDown={handleKeyDown}
          onDragOver={handleDragOver}
          onDragLeave={handleDragLeave}
          onDrop={handleDrop}
          className={`border border-dashed rounded-2xl p-16 flex flex-col items-center justify-center transition-all duration-300 cursor-pointer group focus:outline-none focus-visible:border-green-500 focus-visible:ring-2 focus-visible:ring-green-500/40 ${
            isDragging
              ? "border-green-500 bg-neutral-900/80"
              : "border-neutral-700 bg-neutral-900/30 hover:bg-neutral-900/80 hover:border-green-500/50"
          }`}
        >
          <div
            className={`mb-4 transition-all duration-300 group-hover:text-green-500 group-hover:scale-110 ${
              isDragging ? "text-green-500 scale-110" : "text-gray-500"
            }`}
          >
            <svg
              className="w-12 h-12"
              fill="currentColor"
              viewBox="0 0 24 24"
            >
              <path d="M4 4h16a2 2 0 012 2v12a2 2 0 01-2 2H4a2 2 0 01-2-2V6a2 2 0 012-2zm0 2v12h16V6H4zm2 2h3v2H6V8zm0 4h3v2H6v-2zm0 4h3v2H6v-2zm5-8h7v2h-7V8zm0 4h7v2h-7v-2zm0 4h7v2h-7v-2z" />
            </svg>
          </div>

          <h3 className="text-xl font-semibold text-white mb-1">
            {isValidating
              ? "Checking your video…"
              : isDragging
                ? "Drop to upload"
                : "Drop your video here"}
          </h3>

          <p className="text-gray-400 text-sm mb-4">
            or click to browse
          </p>

          <p className="text-gray-500 text-xs">
            Supports {SUPPORTED_FORMATS_LABEL} · Up to{" "}
            {MAX_VIDEO_SIZE_LABEL}
          </p>
        </div>
      )}

      {error && (
        <p role="alert" className="mt-4 text-sm text-red-400">
          {error}
        </p>
      )}
    </div>
  );
}
