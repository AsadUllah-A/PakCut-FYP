"use client";

import { Suspense, useState, useRef, useEffect } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { apiFetch, ApiError } from "@/lib/api/client";

type CaptionItem = {
  id: string;
  text: string;
  start: number;
  end: number;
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
  captions: Array<{ start: number; end: number; text: string }>;
  error: string | null;
};

const toFiniteNumber = (value: unknown, fallback = 0) => {
  const numericValue = Number(value);
  return Number.isFinite(numericValue) ? numericValue : fallback;
};

const normalizeCaptionSegments = (
  segments: Array<{ id?: string | number | null; start?: unknown; end?: unknown; text?: unknown }> = [],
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

      return {
        id: candidateId,
        text,
        start,
        end,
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
  const [isPlaying, setIsPlaying] = useState(false);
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

  // --- SETTINGS STATES (WORKING LIVE ON VIDEO) ---
  const [wordsPerPage, setWordsPerPage] = useState(6);
  const [maxLines, setMaxLines] = useState(3);
  const [activeTypographyTab, setActiveTypographyTab] = useState("Normal");
  const [fontFamily, setFontFamily] = useState("sans-serif");
  const [fontWeight, setFontWeight] = useState(700);
  const [textSize, setTextSize] = useState(38);
  const [letterSpacing, setLetterSpacing] = useState(0);
  const [lineHeight, setLineHeight] = useState(1.1);
  const [textAlign, setTextAlign] = useState<"left" | "center" | "right">("center");
  const [textCase, setTextCase] = useState("none"); // none, uppercase, lowercase
  const [primaryColor, setPrimaryColor] = useState("#FFFFFF");
  const [emphasisColor, setEmphasisColor] = useState("#22c55e"); // PakCut green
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
        error instanceof ApiError
          ? error.message
          : "Unable to retry caption generation.",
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
          }, 4000);
          return;
        }
      } catch (error) {
        if (isCancelled) return;

        if (error instanceof ApiError && error.status === 404) {
          setJobStatus(null);
          setCaptions([]);
          setIsLoadingCaptions(false);
          setCaptionError("No captions generated yet for this video. Generate them from the upload flow first.");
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

  // Handle Video Error
  const handleVideoError = () => {
    setVideoError("The uploaded video could not be loaded. Please verify the file is available and try again.");
    setVideoSrc(null);
  };

  // Handle Video Time Update
  const handleTimeUpdate = () => {
    if (videoRef.current) {
      setCurrentTime(videoRef.current.currentTime);
    }
  };

  // Jump to specific caption
  const jumpToTime = (time: number) => {
    if (videoRef.current) {
      videoRef.current.currentTime = time;
      videoRef.current.play().catch(() => {});
      setIsPlaying(true);
    }
  };

  // Find Active Caption for Overlay
  const activeCaption = captions.find((c) => currentTime >= c.start && currentTime <= c.end);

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
    <div className="fixed inset-0 z-[100] flex flex-col h-screen bg-[#0e0e0f] text-gray-200 font-sans text-sm overflow-hidden select-none" onClick={closeContextMenu}>
      
      {/* 1. TOP HEADER */}
      <header className="h-[60px] border-b border-[#222] bg-[#141415] flex items-center justify-between px-4 shrink-0 z-20">
        <div className="flex items-center gap-3">
          <button 
            onClick={() => router.push("/dashboard")} 
            className="flex items-center gap-2 px-3 py-1.5 bg-[#1f1f20] hover:bg-neutral-900 border border-[#333] hover:border-green-500/50 rounded-md transition-all text-xs font-medium text-gray-300 hover:text-green-500"
          >
            <span>&larr;</span> Back
          </button>
          
          {/* Info Tooltip Icon */}
          <div className="relative group">
            <button className="w-7 h-7 flex items-center justify-center bg-[#1f1f20] hover:bg-neutral-900 border border-[#333] hover:border-green-500/50 rounded-full transition-all font-serif italic text-gray-400 hover:text-green-500">
              i
            </button>
            <div className="absolute top-full left-0 mt-2 hidden group-hover:block bg-[#141415] text-gray-300 text-xs p-3 rounded-lg shadow-xl w-64 z-50 border border-green-500/30">
              Yahan se aap apne video ke captions edit kar sakte hain. Right panel se font, color aur transitions change karein jo direct video par apply hongi!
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
          <button className="w-8 h-8 flex items-center justify-center bg-[#1f1f20] hover:bg-[#2a2a2b] border border-[#333] rounded-md">
            <span className="text-gray-400 tracking-widest leading-none mb-1">...</span>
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
                onClick={(e) => { e.stopPropagation(); setShowCaptionTools(!showCaptionTools); }}
                className={`text-xs px-2 py-1 rounded flex items-center gap-1.5 border transition-colors ${showCaptionTools ? 'bg-green-500/10 text-green-400 border-green-500/30' : 'text-gray-400 border-transparent hover:bg-[#222]'}`}
              >
                <span>&lt;/&gt;</span> Tools
              </button>
              <span className="text-xs text-gray-500 font-mono">
                {Math.floor(currentTime / 60).toString().padStart(2, '0')}:{(currentTime % 60).toFixed(3).padStart(6, '0')}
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
                  <span>
                    {jobStatus?.status === "queued"
                      ? "Caption job is queued…"
                      : "Generating captions…"}
                  </span>
                  <span className="font-mono font-semibold">
                    {Math.max(0, Math.min(100, jobStatus?.progress ?? 0))}%
                  </span>
                </div>
                <div
                  className="mt-3 h-1.5 overflow-hidden rounded-full bg-yellow-950/60"
                  role="progressbar"
                  aria-label="Caption generation progress"
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={Math.max(0, Math.min(100, jobStatus?.progress ?? 0))}
                >
                  <div
                    className="h-full rounded-full bg-yellow-400 transition-[width] duration-500"
                    style={{
                      width: `${Math.max(0, Math.min(100, jobStatus?.progress ?? 0))}%`,
                    }}
                  />
                </div>
              </div>
            )}

            {showCaptionTools && (
              <div className="absolute inset-0 bg-[#141415] z-10 flex flex-col" onClick={(e) => e.stopPropagation()}>
                <div className="p-4 border-b border-[#222] flex justify-between items-start">
                  <div>
                    <h3 className="font-semibold text-white">Caption tools</h3>
                    <p className="text-xs text-gray-400 mt-1">Layout & text cleanup</p>
                  </div>
                  <button onClick={() => setShowCaptionTools(false)} className="text-gray-400 hover:text-white p-1">✕</button>
                </div>
                
                <div className="p-4">
                  <h4 className="text-xs font-bold text-gray-500 tracking-wider mb-2">DISPLAY</h4>
                  <p className="text-[11px] text-gray-400 leading-relaxed mb-4">
                    Controls how many words appear per screen and how many lines they stack into.
                  </p>
                  
                  <div className="mb-5">
                    <label className="text-xs text-gray-300 mb-2 block">Words per page</label>
                    <div className="flex gap-2">
                      {[4, 6, 8, 10, 12].map(num => (
                        <button 
                          key={num} 
                          onClick={() => setWordsPerPage(num)}
                          className={`flex-1 py-1.5 rounded text-xs border ${wordsPerPage === num ? 'bg-[#2a2a2b] border-[#555] text-white' : 'bg-[#1a1a1a] border-[#333] text-gray-400 hover:border-[#444]'}`}
                        >
                          {num}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <label className="text-xs text-gray-300 mb-2 block">Max lines</label>
                    <div className="flex gap-2">
                      {[1, 2, 3].map(num => (
                        <button 
                          key={num}
                          onClick={() => setMaxLines(num)}
                          className={`flex-1 py-2 rounded flex flex-col items-center gap-1 border transition-colors ${maxLines === num ? 'bg-green-500/5 border-green-500/50 text-green-400' : 'bg-[#1a1a1a] border-[#333] text-gray-400 hover:border-[#444]'}`}
                        >
                          <span className="font-semibold text-sm">{num}</span>
                          <span className="text-[10px]">line{num > 1 ? 's' : ''}</span>
                        </button>
                      ))}
                    </div>
                    <div className="mt-3 flex justify-center gap-1 opacity-50">
                      {[...Array(6)].map((_, i) => (
                        <div key={i} className={`w-3 h-1.5 rounded-sm ${i < maxLines * 2 ? 'bg-green-500' : 'bg-gray-600'}`}></div>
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
                    className={`border-b border-[#222] p-4 flex gap-3 cursor-pointer transition-colors group ${isActive ? 'bg-[#1a1a1b] border-l-4 border-l-green-500' : 'hover:bg-[#1a1a1b] border-l-4 border-l-transparent'}`}
                  >
                    <span className="text-[10px] text-gray-500 mt-1 w-3 text-right">{index + 1}</span>
                    <div className="flex-1 flex flex-wrap gap-x-2 gap-y-2">
                      {cap.text.split(" ").map((word, i) => (
                        <span 
                          key={i} 
                          onClick={(e) => handleWordClick(e, word)}
                          className={`px-1.5 py-0.5 rounded cursor-pointer transition-colors ${isActive ? 'text-white font-medium' : 'text-gray-300'} hover:bg-[#2a2a2b] hover:text-white`}
                        >
                          {word}
                        </span>
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        {/* --- CENTER AREA: Video Preview (16:9 LANDSCAPE WIDE) --- */}
        <div className="flex-1 bg-[#0a0a0a] flex flex-col items-center justify-center p-4 relative overflow-hidden">
          <div className="relative aspect-video w-full max-w-[850px] max-h-[85vh] bg-black rounded-lg overflow-hidden border border-[#222] shadow-2xl flex flex-col justify-center items-center">
            
            {videoSrc ? (
              <video 
                ref={videoRef}
                src={videoSrc}
                className="absolute inset-0 w-full h-full object-cover opacity-80"
                onTimeUpdate={handleTimeUpdate}
                onPlay={() => setIsPlaying(true)}
                onPause={() => setIsPlaying(false)}
                onError={handleVideoError}
                loop
              />
            ) : (
              <div className="absolute inset-0 flex items-center justify-center bg-black/70 text-sm text-gray-300 z-10">
                {videoError ? "Video unavailable" : "Loading uploaded video..."}
              </div>
            )}
            
            <div className="absolute inset-0 bg-gradient-to-b from-green-950/20 to-black/80 -z-10"></div>
            
            {/* Move Words Badge */}
            <div className="absolute top-4 left-4 bg-black/60 border border-white/10 px-3 py-1 rounded-md text-[11px] text-gray-300">
              Move words
            </div>

            {/* LIVE CAPTION OVERLAY */}
            <div className="absolute top-[50%] -translate-y-1/2 w-[90%] px-4 z-10 flex flex-col items-center">
              {activeCaption && (
                <div 
                  className="transition-all duration-300 drop-shadow-2xl"
                  style={{
                    fontFamily: fontFamily,
                    fontSize: `${textSize}px`,
                    fontWeight: fontWeight,
                    letterSpacing: `${letterSpacing}px`,
                    lineHeight: lineHeight,
                    textAlign: textAlign,
                    textTransform: textCase as any,
                    color: primaryColor,
                    animation: activeTransition === 'Fade' ? 'fadeIn 0.3s ease-in' : activeTransition === 'Zoom' ? 'zoomIn 0.3s ease-out' : 'none'
                  }}
                >
                  {activeCaption.text.split(" ").map((w, i) => (
                    <span key={i} style={{ color: i % 3 === 0 ? emphasisColor : primaryColor }}>
                      {w}{" "}
                    </span>
                  ))}
                </div>
              )}
            </div>

            {/* Warning when fallback is active */}
            {videoError && (
              <div className="absolute top-12 text-[10px] text-green-500 bg-black/40 px-2.5 py-0.5 rounded backdrop-blur-sm z-30">
                Fallback: Custom online media source activated.
              </div>
            )}

            {/* Video Controls Overlay */}
            <div className="absolute bottom-4 left-4 right-4 flex items-center gap-3 text-white text-xs z-20 bg-black/50 px-3 py-2 rounded-lg backdrop-blur-md border border-neutral-800">
               <button onClick={() => {
                 if (videoRef.current) {
                   isPlaying ? videoRef.current.pause() : videoRef.current.play().catch(() => {});
                 }
               }}>
                 {isPlaying ? (
                   <svg className="w-5 h-5 fill-current" viewBox="0 0 24 24"><path d="M6 19h4V5H6v14zm8-14v14h4V5h-4z"/></svg>
                 ) : (
                   <svg className="w-5 h-5 fill-current" viewBox="0 0 24 24"><path d="M8 5v14l11-7z"/></svg>
                 )}
               </button>
               <span className="font-mono tracking-wider">
                 {Math.floor(currentTime / 60).toString().padStart(2, '0')}:{(currentTime % 60).toFixed(2).padStart(5, '0')}
                 {videoRef.current ? ` / ${Math.floor(videoRef.current.duration || 0 / 60).toString().padStart(2, '0')}:${((videoRef.current.duration || 0) % 60).toFixed(2).padStart(5, '0')}` : ""}
               </span>
            </div>
            
            <div className="absolute bottom-0 left-0 right-0 h-1 bg-white/20 z-10">
               <div className="h-full bg-green-500" style={{ width: `${videoRef.current && videoRef.current.duration ? (currentTime / videoRef.current.duration) * 100 : 0}%` }}></div>
            </div>
          </div>
        </div>

        {/* --- RIGHT SIDEBAR: Settings --- */}
        <div className="w-[320px] bg-[#141415] border-l border-[#222] flex flex-col shrink-0">
          <div className="flex border-b border-[#222] pt-2 px-2 shrink-0">
            {["Text", "Templates", "Transitions"].map(tab => (
              <button 
                key={tab} onClick={() => setActiveRightTab(tab)}
                className={`flex-1 pb-3 text-xs font-medium text-center border-b-2 transition-colors ${activeRightTab === tab ? 'border-green-500 text-white' : 'border-transparent text-gray-500 hover:text-gray-300'}`}
              >
                {tab}
              </button>
            ))}
          </div>

          <div className="flex-1 overflow-y-auto custom-scrollbar p-5 space-y-6">
            
            {/* TEXT TAB */}
            {activeRightTab === "Text" && (
              <>
                <div>
                  <label className="text-xs text-gray-400 block mb-1">Font</label>
                  <select 
                    value={fontFamily} onChange={(e) => setFontFamily(e.target.value)}
                    className="w-full bg-[#1a1a1b] border border-[#333] rounded px-3 py-2 text-xs text-white focus:outline-none focus:border-gray-500"
                  >
                    <option value="sans-serif">Sans Serif</option>
                    <option value="serif">Serif</option>
                    <option value="monospace">Monospace</option>
                    <option value="'Courier New', Courier, monospace">Courier</option>
                  </select>
                </div>
                
                {/* Sliders */}
                <div className="space-y-4 mt-4">
                  {[
                    { label: "Size", val: textSize, setVal: setTextSize, min: 10, max: 80 },
                    { label: "Letter Spacing", val: letterSpacing, setVal: setLetterSpacing, min: -5, max: 10 },
                    { label: "Line Height", val: lineHeight, setVal: setLineHeight, min: 0.5, max: 2, step: 0.1 }
                  ].map((slider, i) => (
                    <div key={i} className="flex items-center gap-4">
                      <label className="text-xs text-gray-400 w-24">{slider.label}</label>
                      <input 
                        type="range" min={slider.min} max={slider.max} step={slider.step || 1}
                        value={slider.val} onChange={(e) => slider.setVal(Number(e.target.value))}
                        className="flex-1 accent-green-500 h-1 bg-[#333] rounded-lg appearance-none cursor-pointer"
                      />
                      <span className="text-xs text-right w-6 text-gray-300">{slider.val}</span>
                    </div>
                  ))}
                </div>

                <h4 className="text-[10px] font-bold text-gray-500 tracking-wider uppercase pt-4 border-t border-[#222]">Styles</h4>
                
                {/* Case */}
                <div className="flex items-center justify-between">
                  <label className="text-xs text-gray-400">Case</label>
                  <div className="flex gap-2">
                    {[{id: "none", label: "Aa"}, {id: "uppercase", label: "AA"}, {id: "lowercase", label: "aa"}].map(c => (
                      <button key={c.id} onClick={() => setTextCase(c.id)} className={`w-8 h-8 rounded border flex items-center justify-center text-xs font-serif ${textCase === c.id ? 'bg-[#333] border-green-500 text-green-500' : 'bg-[#1a1a1b] border-[#333] text-gray-400 hover:border-[#444]'}`}>
                        {c.label}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Colors */}
                <h4 className="text-[10px] font-bold text-gray-500 tracking-wider uppercase pt-4 border-t border-[#222]">Colors</h4>
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <label className="text-xs text-gray-400">Primary Color</label>
                    <input type="color" value={primaryColor} onChange={(e) => setPrimaryColor(e.target.value)} className="w-8 h-8 rounded border-none cursor-pointer bg-transparent" />
                  </div>
                  <div className="flex items-center justify-between">
                    <label className="text-xs text-gray-400">Emphasis Color</label>
                    <input type="color" value={emphasisColor} onChange={(e) => setEmphasisColor(e.target.value)} className="w-8 h-8 rounded border-none cursor-pointer bg-transparent" />
                  </div>
                </div>
              </>
            )}

            {/* TRANSITIONS TAB */}
            {activeRightTab === "Transitions" && (
              <>
                <div className="flex justify-center mb-4">
                  <span className="text-xs text-gray-500">Fonts</span>
                </div>
                
                <h4 className="text-[10px] font-bold text-gray-500 tracking-wider mb-3 uppercase">Enter Animation</h4>
                <div className="grid grid-cols-3 gap-2">
                  {[
                    { id: "None", icon: "—" }, { id: "Cut", icon: "■" }, { id: "Fade", icon: "↘" },
                    { id: "Pop", icon: "◎" }, { id: "Zoom", icon: "↗" }, { id: "Focus", icon: "◑" },
                    { id: "Scale", icon: "□" }, { id: "Slide L/R", icon: "↔" }, { id: "Slide U/D", icon: "↕" }
                  ].map(anim => (
                    <button 
                      key={anim.id}
                      onClick={() => setActiveTransition(anim.id)}
                      className={`flex flex-col items-center justify-center py-4 rounded-xl border transition-all ${activeTransition === anim.id ? 'bg-green-500/10 border-green-500 text-green-500' : 'bg-[#1a1a1b] border-[#333] text-gray-400 hover:border-[#555]'}`}
                    >
                      <span className="text-lg mb-1">{anim.icon}</span>
                      <span className="text-[10px]">{anim.id}</span>
                    </button>
                  ))}
                </div>

                <h4 className="text-[10px] font-bold text-gray-500 tracking-wider uppercase pt-6 border-t border-[#222] mt-6">Speed</h4>
                <div className="space-y-4 mt-3">
                  <div className="flex justify-between items-center">
                    <label className="text-xs text-gray-400">Dynamic</label>
                    <div className="w-8 h-4 bg-green-500 rounded-full relative cursor-pointer">
                      <div className="w-3 h-3 bg-white rounded-full absolute right-0.5 top-0.5"></div>
                    </div>
                  </div>
                  <div className="flex justify-between items-center">
                    <label className="text-xs text-gray-400">Duration</label>
                    <input type="text" value="90" readOnly className="w-16 bg-[#1a1a1b] border border-[#333] text-xs text-center text-gray-300 py-1.5 rounded" />
                  </div>
                </div>
              </>
            )}

            {/* TEMPLATES TAB */}
            {activeRightTab === "Templates" && (
              <>
                <div className="flex justify-between items-center mb-4">
                  <h4 className="text-xs font-bold text-gray-400 tracking-wider uppercase">My Presets</h4>
                  <button className="text-[10px] px-2 py-1 border border-green-500/40 text-green-500 rounded hover:bg-green-500/10 transition">Save current</button>
                </div>
                <p className="text-[11px] text-gray-500 mb-6 leading-relaxed">
                  Style a template the way you like it, then save it here to reuse on your next video. Presets keep the fonts, colours, transitions and grouping not the captions.
                </p>
                
                <div className="border border-green-500/50 rounded-xl bg-gradient-to-br from-[#1b2b1a] to-[#0a1209] p-1 overflow-hidden relative cursor-pointer group shadow-[0_0_15px_rgba(34,197,94,0.1)]">
                  <div className="absolute top-2 left-2 flex items-center gap-1.5 z-10 bg-black/60 px-2 py-0.5 rounded-md backdrop-blur-sm">
                    <span className="text-[11px] font-semibold text-white">Bayaan</span>
                    <span className="text-[8px] bg-green-500 text-black font-bold px-1 rounded-sm uppercase">New</span>
                  </div>
                  <img src="https://images.unsplash.com/photo-1494790108377-be9c29b29330?auto=format&fit=crop&w=300&q=80" alt="Template Preview" className="w-full h-32 object-cover rounded-lg opacity-80 group-hover:opacity-100 transition-opacity" />
                  <div className="absolute bottom-2 left-0 w-full text-center z-10">
                    <span className="text-4xl font-black text-green-500 drop-shadow-[0_2px_2px_rgba(0,0,0,0.8)] tracking-tighter italic">Bayaan.</span>
                  </div>
                </div>
              </>
            )}

          </div>
        </div>
      </div>

      {/* 3. BOTTOM TIMELINE */}
      <div className="h-[180px] bg-[#111] border-t border-[#222] flex flex-col shrink-0">
        <div className="flex justify-between items-center px-4 py-2 border-b border-[#222]">
          <div className="flex items-center gap-6">
            <button className="text-xs font-semibold px-3 py-1.5 hover:bg-[#222] rounded flex items-center gap-1.5 transition">
              <span>+</span> Caption
            </button>
            {activeCaption && (
              <div className="flex gap-4 text-[10px] text-gray-500 font-mono tracking-wider">
                <span>CAPTION {activeCaption.id}</span>
                <span>Start <strong className="text-gray-300">{activeCaption.start.toFixed(2)}</strong></span>
                <span>End <strong className="text-gray-300">{activeCaption.end.toFixed(2)}</strong></span>
                <span>Dur <strong className="text-gray-300">{(activeCaption.end - activeCaption.start).toFixed(2)}</strong> s</span>
              </div>
            )}
          </div>
        </div>

        <div className="flex-1 overflow-x-auto relative bg-[#0a0a0a] px-4 pt-6 pb-2 custom-scrollbar">
           {/* Time Ruler */}
           <div className="flex gap-[4.5rem] text-[10px] text-gray-600 font-mono absolute top-2 w-max">
             {[...Array(20)].map((_, i) => <span key={i}>00:{i.toString().padStart(2, '0')}</span>)}
           </div>

           {/* Caption Blocks Track */}
           <div className="mt-4 flex gap-1 w-[1800px] relative items-center h-10 bg-[#1a1a1a] rounded">
             
             {/* Dynamic Playhead Marker */}
             <div 
                className="absolute top-0 bottom-0 w-[1px] bg-green-500 z-20 pointer-events-none shadow-[0_0_10px_#22c55e]" 
                style={{ left: `${(currentTime / 35) * 100}%` }}
             >
               <div className="w-3 h-3 bg-green-500 rounded-full absolute -top-1.5 -left-[5px]"></div>
             </div>

             {/* Blocks rendered based on time */}
             {captions.map((cap) => {
                const leftPos = (cap.start / 35) * 100;
                const width = ((cap.end - cap.start) / 35) * 100;
                return (
                  <div 
                    key={cap.id} 
                    onClick={() => jumpToTime(cap.start)}
                    className="absolute h-full bg-[#1b2b1a] hover:bg-[#22c55e]/20 border border-green-500/40 rounded-sm flex items-end px-2 pb-1 cursor-pointer"
                    style={{ left: `${leftPos}%`, width: `${width}%` }}
                  >
                    <span className="text-[9px] text-white truncate w-full z-10 leading-none drop-shadow-md">
                      {cap.text}
                    </span>
                  </div>
                );
             })}
           </div>
        </div>
      </div>

      {/* --- FLOATING CONTEXT MENU --- */}
      {contextMenu && (
        <div 
          className="absolute z-50 bg-[#1a1a1b] border border-[#333] shadow-2xl rounded-lg py-2 w-48 text-sm"
          style={{ top: contextMenu.y, left: contextMenu.x }}
          onClick={(e) => e.stopPropagation()}
        >
          <button className="w-full text-left px-4 py-2 hover:bg-[#222] hover:text-green-500 flex items-start gap-3">
            <span className="text-gray-400 mt-0.5">⚡</span>
            <div>
              <div className="text-white font-medium hover:text-green-500">Emphasize</div>
              <div className="text-[10px] text-gray-500">Make this word stand out</div>
            </div>
          </button>
          <button className="w-full text-left px-4 py-2 hover:bg-[#222] hover:text-green-500 flex items-start gap-3">
            <span className="text-gray-400 mt-0.5">☼</span>
            <div>
              <div className="text-white font-medium hover:text-green-500">Spotlight</div>
              <div className="text-[10px] text-gray-500">Feature for maximum impact</div>
            </div>
          </button>
          <button className="w-full text-left px-4 py-2 hover:bg-[#222] hover:text-green-500 flex items-start gap-3 border-t border-[#333] mt-1 pt-2">
            <span className="text-gray-400 mt-0.5">A</span>
            <div>
              <div className="text-white font-medium hover:text-green-500">Style</div>
              <div className="text-[10px] text-gray-500 font-normal">Font, color, size & weight</div>
            </div>
          </button>
          <button className="w-full text-left px-4 py-2 hover:bg-[#222] hover:text-green-500 flex items-start gap-3 border-t border-[#333] mt-1 pt-2">
            <span className="text-gray-400 mt-0.5">✎</span>
            <div>
              <div className="text-white font-medium hover:text-green-500">Edit</div>
              <div className="text-[10px] text-gray-500">Modify the text</div>
            </div>
          </button>
          <button className="w-full text-left px-4 py-2 hover:bg-[#222] hover:text-green-500 flex items-start gap-3">
            <span className="text-gray-400 mt-0.5">⌕</span>
            <div>
              <div className="text-white font-medium hover:text-green-500">Search & Replace</div>
              <div className="text-[10px] text-gray-500">Replace all occurrences</div>
            </div>
          </button>
        </div>
      )}
      
      <style dangerouslySetInnerHTML={{__html: `
        .custom-scrollbar::-webkit-scrollbar { width: 6px; height: 6px; }
        .custom-scrollbar::-webkit-scrollbar-track { background: transparent; }
        .custom-scrollbar::-webkit-scrollbar-thumb { background: #333; border-radius: 10px; }
        .custom-scrollbar::-webkit-scrollbar-thumb:hover { background: #555; }
      `}} />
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