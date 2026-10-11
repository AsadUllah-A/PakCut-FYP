"use client";

import { Suspense, useState, useRef, useEffect, useMemo } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { apiFetch, ApiError } from "@/lib/api/client";

// Word-level precise timing type
type WordItem = {
  id: string;
  text: string;
  start: number;
  end: number;
};

type CaptionItem = {
  id: string;
  text: string;
  start: number;
  end: number;
  words: WordItem[]; // Word-level timestamps
};

type CaptionJobResponse = {
  job_id: string;
  video_id: string;
  status: "queued" | "processing" | "completed" | "failed";
  method: string;
  model_name: string;
  device: string;
  compute_type: string;
  attempts: number;
  progress: number;
  created_at: string;
  updated_at: string;
  started_at: string | null;
  completed_at: string | null;
  captions: Array<{
    id?: string | number;
    start: number;
    end: number;
    text: string;
    words?: Array<{ start: number; end: number; word: string }>;
  }>;
  error: string | null;
};

const toFiniteNumber = (value: unknown, fallback = 0) => {
  const numericValue = Number(value);
  return Number.isFinite(numericValue) ? numericValue : fallback;
};

/**
 * Normalizes backend caption segments.
 * If backend delivers explicit word timestamps, it uses them.
 * If word timestamps are missing, it falls back to equal time interpolation per word.
 */
const normalizeCaptionSegments = (
  segments: Array<{
    id?: string | number | null;
    start?: unknown;
    end?: unknown;
    text?: unknown;
    words?: Array<{ start?: unknown; end?: unknown; word?: unknown }>;
  }> = []
): CaptionItem[] => {
  return segments
    .map((segment, index) => {
      const start = toFiniteNumber(segment.start);
      const end = toFiniteNumber(segment.end);
      const text = typeof segment.text === "string" ? segment.text.trim() : "";

      if (!text || !Number.isFinite(start) || !Number.isFinite(end) || end <= start) {
        return null;
      }

      const candidateId =
        segment.id !== undefined && segment.id !== null && String(segment.id).trim() !== ""
          ? String(segment.id)
          : `segment-${index + 1}`;

      const rawWords = text.split(/\s+/).filter(Boolean);

      let parsedWords: WordItem[] = [];

      // Check if backend provided word-level timestamps
      if (Array.isArray(segment.words) && segment.words.length > 0) {
        parsedWords = segment.words
          .map((w, wIdx) => {
            const wStart = toFiniteNumber(w.start, start);
            const wEnd = toFiniteNumber(w.end, end);
            const wordText = typeof w.word === "string" ? w.word.trim() : "";
            if (!wordText) return null;
            return {
              id: `${candidateId}-w-${wIdx}`,
              text: wordText,
              start: wStart,
              end: wEnd,
            };
          })
          .filter((w): w is WordItem => w !== null);
      }

      // Fallback: Estimate word timestamps if backend didn't supply them
      if (parsedWords.length === 0 && rawWords.length > 0) {
        const totalDuration = end - start;
        const durationPerWord = totalDuration / rawWords.length;

        parsedWords = rawWords.map((word, wIdx) => {
          const wStart = start + wIdx * durationPerWord;
          const wEnd = wStart + durationPerWord;
          return {
            id: `${candidateId}-w-${wIdx}`,
            text: word,
            start: wStart,
            end: wEnd,
          };
        });
      }

      return {
        id: candidateId,
        text,
        start,
        end,
        words: parsedWords,
      };
    })
    .filter((segment): segment is CaptionItem => segment !== null);
};

function CaptionEditorContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const videoId = searchParams.get("videoId");

  // Video and Time State
  const videoRef = useRef<HTMLVideoElement>(null);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isMuted, setIsMuted] = useState(false);
  const [videoSrc, setVideoSrc] = useState<string | null>(null);
  const [videoError, setVideoError] = useState<string | null>(null);
  const [captionError, setCaptionError] = useState<string | null>(null);
  const [isLoadingCaptions, setIsLoadingCaptions] = useState(Boolean(videoId));
  const [jobStatus, setJobStatus] = useState<CaptionJobResponse | null>(null);
  const [isRetrying, setIsRetrying] = useState(false);
  const [retryRequest, setRetryRequest] = useState(0);

  // --- UI STATES ---
  const [activeRightTab, setActiveRightTab] = useState("Transitions");
  const [showCaptionTools, setShowCaptionTools] = useState(false);
  const [contextMenu, setContextMenu] = useState<{ visible: boolean; x: number; y: number; word: string } | null>(null);

  // --- SETTINGS STATES ---
  const [wordsPerPage, setWordsPerPage] = useState(6);
  const [maxLines, setMaxLines] = useState(3);
  const [fontFamily, setFontFamily] = useState("sans-serif");
  const [fontWeight, setFontWeight] = useState(700);
  const [textSize, setTextSize] = useState(38);
  const [letterSpacing, setLetterSpacing] = useState(0);
  const [lineHeight, setLineHeight] = useState(1.1);
  const [textAlign, setTextAlign] = useState<"left" | "center" | "right">("center");
  const [textCase, setTextCase] = useState("none");
  const [primaryColor, setPrimaryColor] = useState("#FFFFFF");
  const [emphasisColor, setEmphasisColor] = useState("#22c55e");
  const [activeTransition, setActiveTransition] = useState("Fade");
  const [captions, setCaptions] = useState<CaptionItem[]>([]);
  const captionMethod = searchParams.get("lang") === "english" ? "direct" : "transliterate";

  const retryCaptionGeneration = async () => {
    if (!videoId || isRetrying) return;

    setIsRetrying(true);
    setCaptionError(null);
    setIsLoadingCaptions(true);
    try {
      await apiFetch<CaptionJobResponse>(`/api/videos/${videoId}/captions`, {
        method: "POST",
        body: JSON.stringify({ method: captionMethod }),
      });
      setRetryRequest((request) => request + 1);
    } catch (error) {
      setIsLoadingCaptions(false);
      setCaptionError(
        error instanceof ApiError ? error.message : "Unable to retry caption generation."
      );
    } finally {
      setIsRetrying(false);
    }
  };

  useEffect(() => {
    if (!videoId) {
      setCaptionError("No video ID was provided for this caption editor session.");
      setIsLoadingCaptions(false);
      setVideoSrc(null);
      return;
    }

    let isCancelled = false;
    let pollTimer: ReturnType<typeof setInterval> | null = null;

    const stopPolling = () => {
      if (pollTimer) {
        clearInterval(pollTimer);
        pollTimer = null;
      }
    };

    const loadPlaybackVideo = async () => {
      try {
        const data = await apiFetch<{ video_id: string; video_url: string }>(`/api/videos/${videoId}/playback-url`);
        if (isCancelled) return;
        if (!data?.video_url) {
          throw new Error("Playback URL was not returned by the backend.");
        }
        setVideoSrc(data.video_url);
        setVideoError(null);
      } catch (error) {
        if (isCancelled) return;
        setVideoError("The uploaded video could not be loaded for this caption session.");
        setVideoSrc(null);
      }
    };

    const refreshJobStatus = async () => {
      try {
        const data = await apiFetch<CaptionJobResponse>(`/api/videos/${videoId}/captions`);
        if (isCancelled) return;

        setJobStatus(data);
        setCaptions(normalizeCaptionSegments(data.captions));
        setCaptionError(null);

        if (data.status === "completed") {
          stopPolling();
          setIsLoadingCaptions(false);
          return;
        }

        if (data.status === "failed") {
          stopPolling();
          setIsLoadingCaptions(false);
          setCaptionError(data.error || "Caption generation failed. Please try again.");
          return;
        }

        if (data.status === "queued" || data.status === "processing") {
          setIsLoadingCaptions(true);
          stopPolling();
          pollTimer = setInterval(() => {
            void refreshJobStatus();
          }, 3000);
          return;
        }
      } catch (error) {
        if (isCancelled) return;

        if (error instanceof ApiError && error.status === 404) {
          setJobStatus(null);
          setCaptions([]);
          setIsLoadingCaptions(false);
          setCaptionError("No captions generated yet for this video.");
          stopPolling();
          return;
        }

        setIsLoadingCaptions(false);
        setCaptionError("Unable to load caption status for this video.");
        stopPolling();
      }
    };

    void loadPlaybackVideo();
    void refreshJobStatus();

    return () => {
      isCancelled = true;
      stopPolling();
    };
  }, [videoId, retryRequest]);

  const handleVideoError = () => {
    setVideoError("The uploaded video could not be loaded.");
    setVideoSrc(null);
  };

  const handleTimeUpdate = () => {
    if (videoRef.current) {
      setCurrentTime(videoRef.current.currentTime);
    }
  };

  const handleLoadedMetadata = () => {
    if (videoRef.current) {
      setDuration(videoRef.current.duration);
    }
  };

  const jumpToTime = (time: number) => {
    if (videoRef.current) {
      videoRef.current.currentTime = time;
      setCurrentTime(time);
      videoRef.current.play().catch(() => {});
      setIsPlaying(true);
    }
  };

  const handleSeek = (e: React.ChangeEvent<HTMLInputElement>) => {
    const targetTime = Number(e.target.value);
    if (videoRef.current) {
      videoRef.current.currentTime = targetTime;
      setCurrentTime(targetTime);
    }
  };

  const toggleMute = () => {
    if (videoRef.current) {
      const nextMuted = !isMuted;
      videoRef.current.muted = nextMuted;
      setIsMuted(nextMuted);
    }
  };

  // --- PRODUCTION WORD-BY-WORD TIMING LOGIC ---
  const activeCaption = useMemo(() => {
    return captions.find((c) => currentTime >= c.start && currentTime <= c.end);
  }, [captions, currentTime]);

  const currentDisplayState = useMemo(() => {
    if (!activeCaption || activeCaption.words.length === 0) return null;

    // Exact word matching using timestamps
    let activeWordIndex = activeCaption.words.findIndex(
      (w) => currentTime >= w.start && currentTime <= w.end
    );

    // If current time is in a small gap between words, lock to nearest preceding word
    if (activeWordIndex === -1) {
      for (let i = activeCaption.words.length - 1; i >= 0; i--) {
        if (currentTime >= activeCaption.words[i].start) {
          activeWordIndex = i;
          break;
        }
      }
    }

    if (activeWordIndex === -1) activeWordIndex = 0;

    // Page/Chunking calculation
    const chunkIndex = Math.floor(activeWordIndex / wordsPerPage);
    const startIndex = chunkIndex * wordsPerPage;
    const visibleWords = activeCaption.words.slice(startIndex, startIndex + wordsPerPage);
    const activeWordIdInChunk = activeCaption.words[activeWordIndex]?.id;

    return {
      visibleWords,
      activeWordIdInChunk,
      chunkIndex,
    };
  }, [activeCaption, currentTime, wordsPerPage]);

  const handleWordClick = (e: React.MouseEvent, word: string) => {
    e.preventDefault();
    setContextMenu({
      visible: true,
      x: e.clientX,
      y: e.clientY,
      word: word,
    });
  };

  const closeContextMenu = () => {
    if (contextMenu) setContextMenu(null);
  };

  return (
    <div
      className="fixed inset-0 z-[100] flex flex-col h-screen bg-[#0e0e0f] text-gray-200 font-sans text-sm overflow-hidden select-none"
      onClick={closeContextMenu}
    >
      {/* 1. TOP HEADER */}
      <header className="h-[60px] border-b border-[#222] bg-[#141415] flex items-center justify-between px-4 shrink-0 z-20">
        <div className="flex items-center gap-3">
          <button
            onClick={() => router.push("/dashboard")}
            className="flex items-center gap-2 px-3 py-1.5 bg-[#1f1f20] hover:bg-neutral-900 border border-[#333] hover:border-green-500/50 rounded-md transition-all text-xs font-medium text-gray-300 hover:text-green-500"
          >
            <span>&larr;</span> Back
          </button>
          <div className="relative group">
            <button className="w-7 h-7 flex items-center justify-center bg-[#1f1f20] hover:bg-neutral-900 border border-[#333] hover:border-green-500/50 rounded-full transition-all font-serif italic text-gray-400 hover:text-green-500">
              i
            </button>
            <div className="absolute top-full left-0 mt-2 hidden group-hover:block bg-[#141415] text-gray-300 text-xs p-3 rounded-lg shadow-xl w-64 z-50 border border-green-500/30">
              Yahan se aap apne video ke captions edit kar sakte hain. Right panel se styling customize karein!
            </div>
          </div>
        </div>

        <div className="flex items-center gap-4">
          <div className="flex items-center gap-2 px-3 py-1.5 bg-green-500/10 border border-green-500/30 rounded-full text-green-500 text-xs font-medium">
            <span className="w-1.5 h-1.5 rounded-full bg-green-500 animate-pulse"></span> Transcription ready
          </div>
          <button className="px-4 py-1.5 bg-green-500 hover:bg-green-400 text-black font-semibold text-xs rounded-md transition-colors">
            Export Video
          </button>
        </div>
      </header>

      {/* 2. MAIN WORKSPACE */}
      <div className="flex-1 flex overflow-hidden">
        {/* --- LEFT SIDEBAR: Captions List --- */}
        <div className="w-[320px] bg-[#141415] border-r border-[#222] flex flex-col relative shrink-0">
          <div className="h-12 border-b border-[#222] flex items-center justify-between px-4 shrink-0">
            <span className="text-xs font-bold tracking-wider text-gray-400">CAPTIONS ({captions.length})</span>
            {isLoadingCaptions && (
              <span className="text-[10px] uppercase tracking-[0.2em] text-yellow-400">Generating…</span>
            )}
            <div className="flex items-center gap-3">
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  setShowCaptionTools(!showCaptionTools);
                }}
                className={`text-xs px-2 py-1 rounded flex items-center gap-1.5 border transition-colors ${
                  showCaptionTools
                    ? "bg-green-500/10 text-green-400 border-green-500/30"
                    : "text-gray-400 border-transparent hover:bg-[#222]"
                }`}
              >
                <span>&lt;/&gt;</span> Tools
              </button>
              <span className="text-xs text-gray-500 font-mono">
                {Math.floor(currentTime / 60)
                  .toString()
                  .padStart(2, "0")}
                :{(currentTime % 60).toFixed(2).padStart(5, "0")}
              </span>
            </div>
          </div>

          <div className="flex-1 overflow-y-auto relative custom-scrollbar">
            {captionError && !isLoadingCaptions && (
              <div className="m-4 rounded border border-red-500/40 bg-red-500/10 p-3 text-xs text-red-200">
                <p>{captionError}</p>
                {jobStatus?.status === "failed" && (
                  <button
                    type="button"
                    onClick={() => void retryCaptionGeneration()}
                    disabled={isRetrying}
                    className="mt-3 rounded border border-red-300/40 px-3 py-1.5 font-semibold text-red-100 hover:bg-red-300/10 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {isRetrying ? "Retrying..." : "Retry"}
                  </button>
                )}
              </div>
            )}

            {!captionError && isLoadingCaptions && captions.length === 0 && (
              <div className="m-4 rounded border border-yellow-500/40 bg-yellow-500/10 p-3 text-xs text-yellow-200">
                <div className="flex items-center justify-between gap-3">
                  <span>{jobStatus?.status === "queued" ? "Caption job is queued…" : "Generating captions…"}</span>
                  <span className="font-mono font-semibold">
                    {Math.max(0, Math.min(100, jobStatus?.progress ?? 0))}%
                  </span>
                </div>
                <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-yellow-950/60">
                  <div
                    className="h-full rounded-full bg-yellow-400 transition-[width] duration-500"
                    style={{ width: `${Math.max(0, Math.min(100, jobStatus?.progress ?? 0))}%` }}
                  />
                </div>
              </div>
            )}

            {showCaptionTools && (
              <div className="absolute inset-0 bg-[#141415] z-10 flex flex-col" onClick={(e) => e.stopPropagation()}>
                <div className="p-4 border-b border-[#222] flex justify-between items-start">
                  <div>
                    <h3 className="font-semibold text-white">Caption tools</h3>
                    <p className="text-xs text-gray-400 mt-1">Layout & display settings</p>
                  </div>
                  <button onClick={() => setShowCaptionTools(false)} className="text-gray-400 hover:text-white p-1">
                    ✕
                  </button>
                </div>

                <div className="p-4">
                  <h4 className="text-xs font-bold text-gray-500 tracking-wider mb-2">DISPLAY</h4>
                  <div className="mb-5">
                    <label className="text-xs text-gray-300 mb-2 block">Words per screen</label>
                    <div className="flex gap-2">
                      {[3, 4, 6, 8, 10].map((num) => (
                        <button
                          key={num}
                          onClick={() => setWordsPerPage(num)}
                          className={`flex-1 py-1.5 rounded text-xs border ${
                            wordsPerPage === num
                              ? "bg-[#2a2a2b] border-[#555] text-white"
                              : "bg-[#1a1a1a] border-[#333] text-gray-400 hover:border-[#444]"
                          }`}
                        >
                          {num}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            )}

            <div className="flex flex-col">
              {captions.map((cap, index) => {
                const isActive = currentTime >= cap.start && currentTime <= cap.end;
                return (
                  <div
                    key={cap.id}
                    onClick={() => jumpToTime(cap.start)}
                    className={`border-b border-[#222] p-4 flex gap-3 cursor-pointer transition-colors group ${
                      isActive
                        ? "bg-[#1a1a1b] border-l-4 border-l-green-500"
                        : "hover:bg-[#1a1a1b] border-l-4 border-l-transparent"
                    }`}
                  >
                    <span className="text-[10px] text-gray-500 mt-1 w-3 text-right">{index + 1}</span>
                    <div className="flex-1 flex flex-wrap gap-x-2 gap-y-1.5">
                      {cap.words.map((wItem) => {
                        const isWordActive = currentTime >= wItem.start && currentTime <= wItem.end;
                        return (
                          <span
                            key={wItem.id}
                            onClick={(e) => {
                              e.stopPropagation();
                              jumpToTime(wItem.start);
                            }}
                            onContextMenu={(e) => handleWordClick(e, wItem.text)}
                            className={`px-1 py-0.5 rounded cursor-pointer transition-all ${
                              isWordActive
                                ? "bg-green-500/20 text-green-400 font-semibold"
                                : isActive
                                ? "text-white"
                                : "text-gray-400"
                            } hover:bg-[#2a2a2b] hover:text-white`}
                          >
                            {wItem.text}
                          </span>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        {/* --- CENTER AREA: Video Preview --- */}
        <div className="flex-1 bg-[#0a0a0a] flex flex-col items-center justify-center p-4 relative overflow-hidden">
          <div className="relative aspect-video w-full max-w-[850px] max-h-[85vh] bg-black rounded-lg overflow-hidden border border-[#222] shadow-2xl flex flex-col justify-center items-center">
            {videoSrc ? (
              <video
                ref={videoRef}
                src={videoSrc}
                className="absolute inset-0 w-full h-full object-cover opacity-80"
                onTimeUpdate={handleTimeUpdate}
                onLoadedMetadata={handleLoadedMetadata}
                onPlay={() => setIsPlaying(true)}
                onPause={() => setIsPlaying(false)}
                onError={handleVideoError}
              />
            ) : (
              <div className="absolute inset-0 flex items-center justify-center bg-black/70 text-sm text-gray-300 z-10">
                {videoError ? "Video unavailable" : "Loading uploaded video..."}
              </div>
            )}

            {/* LIVE PRECISE TIMED CAPTION OVERLAY */}
            <div className="absolute bottom-[20%] w-[90%] px-4 z-10 flex flex-col items-center pointer-events-none">
              {currentDisplayState && (
                <div
                  key={currentDisplayState.chunkIndex}
                  className="transition-all duration-150 drop-shadow-2xl flex flex-wrap justify-center gap-x-3"
                  style={{
                    fontFamily: fontFamily,
                    fontSize: `${textSize}px`,
                    fontWeight: fontWeight,
                    letterSpacing: `${letterSpacing}px`,
                    lineHeight: lineHeight,
                    textAlign: textAlign,
                    textTransform: textCase as any,
                  }}
                >
                  {currentDisplayState.visibleWords.map((wItem) => {
                    const isWordActive = wItem.id === currentDisplayState.activeWordIdInChunk;
                    return (
                      <span
                        key={wItem.id}
                        style={{
                          color: isWordActive ? emphasisColor : primaryColor,
                          transform: isWordActive ? "scale(1.12)" : "scale(1)",
                          transition: "all 0.1s cubic-bezier(0.175, 0.885, 0.32, 1.275)",
                          display: "inline-block",
                          textShadow: isWordActive ? `0 0 12px ${emphasisColor}80` : "none",
                        }}
                      >
                        {wItem.text}
                      </span>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Video Controls Overlay */}
            <div className="absolute bottom-3 left-4 right-4 flex items-center gap-3 text-white text-xs z-20 bg-black/60 px-4 py-2.5 rounded-lg backdrop-blur-md border border-neutral-800">
              {/* Play/Pause Button */}
              <button
                type="button"
                className="hover:text-green-500 transition-colors shrink-0"
                onClick={() => {
                  if (videoRef.current) {
                    isPlaying ? videoRef.current.pause() : videoRef.current.play().catch(() => {});
                  }
                }}
              >
                {isPlaying ? (
                  <svg className="w-5 h-5 fill-current" viewBox="0 0 24 24">
                    <path d="M6 19h4V5H6v14zm8-14v14h4V5h-4z" />
                  </svg>
                ) : (
                  <svg className="w-5 h-5 fill-current" viewBox="0 0 24 24">
                    <path d="M8 5v14l11-7z" />
                  </svg>
                )}
              </button>

              {/* Time Display */}
              <span className="font-mono text-[11px] tracking-wider shrink-0 text-gray-300">
                {Math.floor(currentTime / 60)
                  .toString()
                  .padStart(2, "0")}
                :{(currentTime % 60).toFixed(0).padStart(2, "0")} /{" "}
                {Math.floor(duration / 60)
                  .toString()
                  .padStart(2, "0")}
                :{(duration % 60).toFixed(0).padStart(2, "0")}
              </span>

              {/* Interactive Video Seekbar */}
              <input
                type="range"
                min={0}
                max={duration || 100}
                step={0.1}
                value={currentTime}
                onChange={handleSeek}
                className="flex-1 accent-green-500 h-1 bg-[#333] rounded-lg appearance-none cursor-pointer"
              />

              {/* Mute/Unmute Icon Button on Right */}
              <button
                type="button"
                onClick={toggleMute}
                className="hover:text-green-500 transition-colors shrink-0 ml-1 p-1 rounded hover:bg-white/10"
                title={isMuted ? "Unmute" : "Mute"}
              >
                {isMuted ? (
                  <svg className="w-5 h-5 fill-current text-red-400" viewBox="0 0 24 24">
                    <path d="M16.5 12c0-1.77-1.02-3.29-2.5-4.03v2.21l2.45 2.45c.03-.2.05-.41.05-.63zm2.5 0c0 .94-.2 1.82-.54 2.64l1.51 1.51C20.63 14.91 21 13.5 21 12c0-4.28-2.99-7.86-7-8.77v2.06c2.89.86 5 3.54 5 6.71zM4.27 3L3 4.27 7.73 9H3v6h4l5 5v-6.73l4.25 4.25c-.67.52-1.42.93-2.25 1.18v2.06c1.38-.31 2.63-.95 3.69-1.81L19.73 21 21 19.73 4.27 3zM12 4L9.91 6.09 12 8.18V4z" />
                  </svg>
                ) : (
                  <svg className="w-5 h-5 fill-current" viewBox="0 0 24 24">
                    <path d="M3 9v6h4l5 5V4L7 9H3zm13.5 3c0-1.77-1.02-3.29-2.5-4.03v8.05c1.48-.73 2.5-2.25 2.5-4.02zM14 3.23v2.06c2.89.86 5 3.54 5 6.71s-2.11 5.85-5 6.71v2.06c4.01-.91 7-4.49 7-8.77s-2.99-7.86-7-8.77z" />
                  </svg>
                )}
              </button>
            </div>

            <div className="absolute bottom-0 left-0 right-0 h-1 bg-white/20 z-10">
              <div
                className="h-full bg-green-500"
                style={{
                  width: `${
                    videoRef.current && videoRef.current.duration
                      ? (currentTime / videoRef.current.duration) * 100
                      : 0
                  }%`,
                }}
              ></div>
            </div>
          </div>
        </div>

        {/* --- RIGHT SIDEBAR: Settings --- */}
        <div className="w-[320px] bg-[#141415] border-l border-[#222] flex flex-col shrink-0">
          <div className="flex border-b border-[#222] pt-2 px-2 shrink-0">
            {["Text", "Transitions"].map((tab) => (
              <button
                key={tab}
                onClick={() => setActiveRightTab(tab)}
                className={`flex-1 pb-3 text-xs font-medium text-center border-b-2 transition-colors ${
                  activeRightTab === tab ? "border-green-500 text-white" : "border-transparent text-gray-500 hover:text-gray-300"
                }`}
              >
                {tab}
              </button>
            ))}
          </div>

          <div className="flex-1 overflow-y-auto custom-scrollbar p-5 space-y-6">
            {activeRightTab === "Text" && (
              <>
                <div>
                  <label className="text-xs text-gray-400 block mb-1">Font</label>
                  <select
                    value={fontFamily}
                    onChange={(e) => setFontFamily(e.target.value)}
                    className="w-full bg-[#1a1a1b] border border-[#333] rounded px-3 py-2 text-xs text-white focus:outline-none"
                  >
                    <option value="sans-serif">Sans Serif</option>
                    <option value="serif">Serif</option>
                    <option value="monospace">Monospace</option>
                  </select>
                </div>

                <div className="space-y-4">
                  <div className="flex items-center gap-4">
                    <label className="text-xs text-gray-400 w-24">Size</label>
                    <input
                      type="range"
                      min={16}
                      max={72}
                      value={textSize}
                      onChange={(e) => setTextSize(Number(e.target.value))}
                      className="flex-1 accent-green-500 h-1 bg-[#333] rounded-lg appearance-none cursor-pointer"
                    />
                    <span className="text-xs text-right w-6 text-gray-300">{textSize}</span>
                  </div>
                </div>

                <div className="space-y-3 pt-4 border-t border-[#222]">
                  <div className="flex items-center justify-between">
                    <label className="text-xs text-gray-400">Primary Color</label>
                    <input
                      type="color"
                      value={primaryColor}
                      onChange={(e) => setPrimaryColor(e.target.value)}
                      className="w-8 h-8 rounded border-none cursor-pointer bg-transparent"
                    />
                  </div>
                  <div className="flex items-center justify-between">
                    <label className="text-xs text-gray-400">Highlight Color</label>
                    <input
                      type="color"
                      value={emphasisColor}
                      onChange={(e) => setEmphasisColor(e.target.value)}
                      className="w-8 h-8 rounded border-none cursor-pointer bg-transparent"
                    />
                  </div>
                </div>
              </>
            )}
          </div>
        </div>
      </div>

      {/* 3. BOTTOM TIMELINE */}
      <div className="h-[140px] bg-[#111] border-t border-[#222] flex flex-col shrink-0">
        <div className="flex-1 overflow-x-auto relative bg-[#0a0a0a] px-4 pt-6 pb-2 custom-scrollbar">
          <div className="mt-2 flex gap-1 w-[1800px] relative items-center h-12 bg-[#1a1a1a] rounded">
            <div
              className="absolute top-0 bottom-0 w-[2px] bg-green-500 z-20 pointer-events-none shadow-[0_0_10px_#22c55e]"
              style={{
                left: `${
                  videoRef.current && videoRef.current.duration
                    ? (currentTime / videoRef.current.duration) * 100
                    : 0
                }%`,
              }}
            >
              <div className="w-3 h-3 bg-green-500 rounded-full absolute -top-1.5 -left-[5px]"></div>
            </div>

            {captions.map((cap) => {
              const maxDur = videoRef.current?.duration || 35;
              const leftPos = (cap.start / maxDur) * 100;
              const width = ((cap.end - cap.start) / maxDur) * 100;
              return (
                <div
                  key={cap.id}
                  onClick={() => jumpToTime(cap.start)}
                  className="absolute h-full bg-[#1b2b1a] hover:bg-[#22c55e]/20 border border-green-500/40 rounded-sm flex items-center px-2 cursor-pointer overflow-hidden"
                  style={{ left: `${leftPos}%`, width: `${width}%` }}
                >
                  <span className="text-[10px] text-white truncate w-full z-10 font-mono">
                    {cap.text}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}

export default function CaptionEditPage() {
  return (
    <Suspense fallback={<div className="flex h-screen items-center justify-center bg-[#0e0e0f] text-gray-300">Loading caption editor…</div>}>
      <CaptionEditorContent />
    </Suspense>
  );
}