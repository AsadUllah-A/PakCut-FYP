"use client";

import { Fragment, Suspense, useState, useRef, useEffect, useMemo, useCallback } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { apiFetch, ApiError } from "@/lib/api/client";
import CustomFontUpload, { FontAsset } from "@/components/caption-editor/CustomFontUpload";
import { GOOGLE_FONT_OPTIONS } from "@/components/caption-editor/googleFonts";
import TemplatesTab, { TemplateStyle } from "@/components/caption-editor/TemplatesTab";
import TransitionsTab, { TRANSITION_CONFIGS, TransitionType } from "@/components/caption-editor/TransitionsTab";
import CaptionTimeline from "@/components/caption-editor/CaptionTimeline";
import { buildSegmentSnapshot, findFreeSlot, roundTime } from "@/components/caption-editor/captionTiming";
import { useCaptionSegmentAutosave } from "@/components/caption-editor/useCaptionSegmentAutosave";
import {
  anchorTransform,
  chunkIntoLines,
  clampPercent,
  layoutScale,
  resolveCaptionFontFamily,
  rowAlignment,
} from "@/components/caption-editor/captionLayout";

type WordStyle = {
  fontFamily?: string;
  fontWeight?: number;
  textSize?: number;
  color?: string;
};

type WordItem = {
  id: string;
  text: string;
  start: number;
  end: number;
  position?: Position;
  style?: WordStyle;
};

type Position = { x: number; y: number };
type SavedPosition = Position & { id: string; scope: "group" | "word" };

type CaptionItem = {
  id: string;
  text: string;
  start: number;
  end: number;
  words: WordItem[];
  position?: Position;
};

type CaptionJobResponse = {
  job_id: string;
  video_id: string;
  status: "queued" | "processing" | "completed" | "failed" | "cancelled";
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
    words?: Array<{ id?: string; start: number; end: number; word: string }>;
  }>;
  /** 0 = original AI transcript, >=1 = the user's saved edits (version for optimistic locking). */
  captions_version?: number;
  captions_edited?: boolean;
  error: string | null;
};

const toFiniteNumber = (value: unknown, fallback = 0) => {
  const numericValue = Number(value);
  return Number.isFinite(numericValue) ? numericValue : fallback;
};

const normalizeCaptionSegments = (
  segments: Array<{
    id?: string | number | null;
    start?: unknown;
    end?: unknown;
    text?: unknown;
    words?: Array<{ id?: unknown; start?: unknown; end?: unknown; word?: unknown }>;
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

      const hasApiWords = Array.isArray(segment.words) && segment.words.length > 0;
      if (hasApiWords) {
        parsedWords = (segment.words ?? [])
          .map((w, wIdx) => {
            const wStart = Number(w.start);
            const wEnd = Number(w.end);
            const wordText = typeof w.word === "string" ? w.word.trim() : "";
            if (
              !wordText ||
              !Number.isFinite(wStart) ||
              !Number.isFinite(wEnd) ||
              wEnd <= wStart ||
              wStart < start - 0.001 ||
              wEnd > end + 0.001
            ) {
              return null;
            }
            return {
              id:
                typeof w.id === "string" && w.id.trim() !== ""
                  ? w.id
                  : `${candidateId}-w-${wIdx}`,
              text: wordText,
              start: wStart,
              end: wEnd,
            };
          })
          .filter((w): w is WordItem => w !== null);
      }

      if (!hasApiWords && rawWords.length > 0) {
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

const formatTime = (timeInSeconds: number) => {
  const mins = Math.floor(timeInSeconds / 60);
  const secs = Math.floor(timeInSeconds % 60);
  return `${mins.toString().padStart(2, "0")}:${secs.toString().padStart(2, "0")}`;
};

function CaptionEditorContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const videoId = searchParams.get("videoId");

  // Video and Time State
  const videoRef = useRef<HTMLVideoElement>(null);
  const previewContainerRef = useRef<HTMLDivElement>(null);
  const groupOverlayRef = useRef<HTMLDivElement>(null);
  const wordOverlayRef = useRef<HTMLDivElement>(null);
  const frameRef = useRef<HTMLDivElement>(null);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isMuted, setIsMuted] = useState(false);
  const [videoSrc, setVideoSrc] = useState<string | null>(null);
  const [videoError, setVideoError] = useState<string | null>(null);

  // Data State
  const [captions, setCaptions] = useState<CaptionItem[]>([]);
  const [captionError, setCaptionError] = useState<string | null>(null);
  const [isLoadingCaptions, setIsLoadingCaptions] = useState(Boolean(videoId));
  const [jobStatus, setJobStatus] = useState<CaptionJobResponse | null>(null);
  const [retryRequest, setRetryRequest] = useState(0);
  const captionDirection: "ltr" | "rtl" =
    jobStatus?.method === "direct" ? "rtl" : "ltr";

  // Editor State
  const [selectedCaptionId, setSelectedCaptionId] = useState<string | null>(null);
  const [exportState, setExportState] = useState<{
    status: "idle" | "processing" | "done" | "error";
    progress: number;
    url?: string;
    error?: string;
  }>({ status: "idle", progress: 0 });
  const [timelineZoom, setTimelineZoom] = useState(1);
  const [captionPosition, setCaptionPosition] = useState({ x: 50, y: 80 });
  const [isDraggingCaption, setIsDraggingCaption] = useState(false);
  const [positionMode, setPositionMode] = useState<"group" | "word">("group");
  const [selectedWordId, setSelectedWordId] = useState<string | null>(null);
  // Displayed video frame: `videoFrame` in viewport coordinates (drag maths, font scale) and
  // `frameOffset` relative to the preview container's padding box (overlay placement).
  const [videoFrame, setVideoFrame] = useState<DOMRect | null>(null);
  const [frameOffset, setFrameOffset] = useState({ left: 0, top: 0 });
  const editVersionRef = useRef(0);
  const savedPositionsRef = useRef<Map<string, SavedPosition>>(new Map());
  const [editsLoaded, setEditsLoaded] = useState(false);
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const saveChainRef = useRef(Promise.resolve());

  // Persistence of the edited caption timeline (timing / text / add / delete).
  const segmentSnapshot = useMemo(() => buildSegmentSnapshot(captions), [captions]);
  const segmentsSyncEnabled = jobStatus?.status === "completed";
  const {
    status: segmentSaveStatus,
    errorMessage: segmentSaveError,
    markSynced: markSegmentsSynced,
    retry: retrySegmentSave,
  } = useCaptionSegmentAutosave({
    videoId,
    jobId: jobStatus?.job_id ?? null,
    enabled: segmentsSyncEnabled,
    snapshot: segmentSnapshot,
  });

  // UI / Styling States
  const [activeRightTab, setActiveRightTab] = useState<"Text" | "Templates" | "Transitions">("Text");
  const [showCaptionTools, setShowCaptionTools] = useState(false);
  const [showHelp, setShowHelp] = useState(false);
  const [showMoreMenu, setShowMoreMenu] = useState(false);

  const [wordsPerPage, setWordsPerPage] = useState(6);
  const [wordsPerLine, setWordsPerLine] = useState(3);
  const [wordLayout, setWordLayout] = useState<NonNullable<TemplateStyle["wordLayout"]>>("uniform");
  const [fontFamily, setFontFamily] = useState("sans-serif");
  const [selectedFont, setSelectedFont] = useState<FontAsset | null>(null);
  const [selectedFontId, setSelectedFontId] = useState<string | null>(null);
  const [fontWeight, setFontWeight] = useState(700);
  const [textSize, setTextSize] = useState(38);
  const [letterSpacing, setLetterSpacing] = useState(0);
  const [lineHeight, setLineHeight] = useState(1.1);
  const [textAlign, setTextAlign] = useState<"left" | "center" | "right">("center");
  const [textCase, setTextCase] = useState("none");
  const [primaryColor, setPrimaryColor] = useState("#FFFFFF");
  const [emphasisColor, setEmphasisColor] = useState("#22c55e");
  const [backgroundColor, setBackgroundColor] = useState("#000000");
  const [backgroundOpacity, setBackgroundOpacity] = useState(0);
  const [outlineColor, setOutlineColor] = useState("#000000");
  const [outlineWidth, setOutlineWidth] = useState(2);
  const [shadowColor, setShadowColor] = useState("#000000");
  const [shadowBlur, setShadowBlur] = useState(5);
  const [borderRadius, setBorderRadius] = useState(6);
  const [textShadow, setTextShadow] = useState(false);
  const [activeTransition, setActiveTransition] = useState("Fade");

  const applyServerCaptions = useCallback(
    (data: CaptionJobResponse) => {
      const normalized = normalizeCaptionSegments(data.captions);
      const next = normalized.map((caption) => ({
        ...caption,
        position: savedPositionsRef.current.get(caption.id) ?? caption.position,
        words: caption.words.map((word) => ({
          ...word,
          position: savedPositionsRef.current.get(word.id) ?? word.position,
        })),
      }));
      if (data.status === "completed") {
        // Tell the autosave what the server holds so loading is never mistaken for an edit.
        markSegmentsSynced(buildSegmentSnapshot(next), data.captions_version ?? 0);
      }
      setCaptions(next);
    },
    [markSegmentsSynced]
  );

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
      if (pollTimer) clearInterval(pollTimer);
    };

    const loadPlaybackVideo = async () => {
      try {
        const data = await apiFetch<{ video_id: string; video_url: string }>(
          `/api/videos/${videoId}/playback-url`
        );
        if (isCancelled) return;
        if (!data?.video_url) throw new Error("Playback URL was not returned by the backend.");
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
        applyServerCaptions(data);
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
        if (data.status === "cancelled") {
          stopPolling();
          setIsLoadingCaptions(false);
          setCaptionError("Caption generation was cancelled.");
          return;
        }
        if (data.status === "queued" || data.status === "processing") {
          setIsLoadingCaptions(true);
          stopPolling();
          pollTimer = setInterval(() => void refreshJobStatus(), 3000);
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
  }, [videoId, retryRequest, applyServerCaptions]);

  useEffect(() => {
    if (!videoId) return;
    let cancelled = false;
    setEditsLoaded(false);
    void apiFetch<{
      positions: SavedPosition[];
      custom_font_id: string | null;
      style: Partial<TemplateStyle>;
      version: number;
    }>(
      `/api/videos/${videoId}/caption-edits`
    )
      .then((data) => {
        if (cancelled) return;
        const positions = new Map(data.positions.map((item) => [item.id, item]));
        savedPositionsRef.current = positions;
        setCaptions((items) =>
          items.map((caption) => ({
            ...caption,
            position: positions.get(caption.id) ?? caption.position,
            words: caption.words.map((word) => ({
              ...word,
              position: positions.get(word.id) ?? word.position,
            })),
          }))
        );
        editVersionRef.current = data.version;
        setSelectedFontId(data.custom_font_id);
        const savedStyle = data.style || {};
        if (savedStyle.fontFamily) setFontFamily(savedStyle.fontFamily);
        if (savedStyle.fontWeight !== undefined) setFontWeight(savedStyle.fontWeight);
        if (savedStyle.textSize !== undefined) setTextSize(savedStyle.textSize);
        if (savedStyle.letterSpacing !== undefined) setLetterSpacing(savedStyle.letterSpacing);
        if (savedStyle.lineHeight !== undefined) setLineHeight(savedStyle.lineHeight);
        if (savedStyle.textAlign) setTextAlign(savedStyle.textAlign);
        if (savedStyle.textCase) setTextCase(savedStyle.textCase);
        if (savedStyle.primaryColor) setPrimaryColor(savedStyle.primaryColor);
        if (savedStyle.emphasisColor) setEmphasisColor(savedStyle.emphasisColor);
        if (savedStyle.backgroundColor) setBackgroundColor(savedStyle.backgroundColor);
        if (savedStyle.backgroundOpacity !== undefined) setBackgroundOpacity(savedStyle.backgroundOpacity);
        if (savedStyle.outlineColor) setOutlineColor(savedStyle.outlineColor);
        if (savedStyle.outlineWidth !== undefined) setOutlineWidth(savedStyle.outlineWidth);
        if (savedStyle.shadowColor) setShadowColor(savedStyle.shadowColor);
        if (savedStyle.shadowBlur !== undefined) setShadowBlur(savedStyle.shadowBlur);
        if (savedStyle.borderRadius !== undefined) setBorderRadius(savedStyle.borderRadius);
        if (savedStyle.textShadow !== undefined) setTextShadow(savedStyle.textShadow);
        if (savedStyle.wordsPerLine !== undefined) setWordsPerLine(savedStyle.wordsPerLine);
        if (savedStyle.wordsPerPage !== undefined) setWordsPerPage(savedStyle.wordsPerPage);
        if (savedStyle.wordLayout) setWordLayout(savedStyle.wordLayout);
        if (savedStyle.activeTransition) setActiveTransition(savedStyle.activeTransition);
        if (savedStyle.positionY !== undefined) {
          setCaptionPosition((position) => ({ ...position, y: clampPercent(savedStyle.positionY as number) }));
        }
        setEditsLoaded(true);
      })
      .catch(() => {
        if (!cancelled) setCaptionError("Saved caption positions could not be loaded.");
      });
    return () => {
      cancelled = true;
    };
  }, [videoId]);

  useEffect(() => {
    if (!videoId || !editsLoaded || captions.length === 0) return;
    if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    saveTimerRef.current = setTimeout(() => {
      const positions: SavedPosition[] = [];
      captions.forEach((caption) => {
        if (caption.position) positions.push({ id: caption.id, scope: "group", ...caption.position });
        caption.words.forEach((word) => {
          if (word.position) positions.push({ id: word.id, scope: "word", ...word.position });
        });
      });
      const style: Partial<TemplateStyle> = {
        fontFamily,
        fontWeight,
        textSize,
        letterSpacing,
        lineHeight,
        textAlign,
        textCase: textCase as TemplateStyle["textCase"],
        primaryColor,
        emphasisColor,
        backgroundColor,
        backgroundOpacity,
        outlineColor,
        outlineWidth,
        shadowColor,
        shadowBlur,
        borderRadius,
        textShadow,
        wordsPerLine,
        wordsPerPage,
        wordLayout,
        activeTransition,
        positionY: captionPosition.y,
      };
      saveChainRef.current = saveChainRef.current
        .then(() =>
          apiFetch<{ version: number }>(`/api/videos/${videoId}/caption-edits`, {
            method: "PUT",
            body: JSON.stringify({
              positions,
              custom_font_id: selectedFont?.id ?? null,
              style,
              version: editVersionRef.current,
            }),
          })
        )
        .then((data) => {
          editVersionRef.current = data.version;
        })
        .catch((error) => {
          setCaptionError(
            error instanceof ApiError && error.status === 409
              ? "Caption positions changed elsewhere. Reload this editor before continuing."
              : "Caption positions could not be saved."
          );
        });
    }, 350);
    return () => {
      if (saveTimerRef.current) clearTimeout(saveTimerRef.current);
    };
  }, [
    activeTransition,
    backgroundColor,
    backgroundOpacity,
    borderRadius,
    captionPosition.y,
    captions,
    editsLoaded,
    emphasisColor,
    fontFamily,
    fontWeight,
    letterSpacing,
    lineHeight,
    outlineColor,
    outlineWidth,
    primaryColor,
    selectedFont,
    shadowBlur,
    shadowColor,
    textAlign,
    textCase,
    textSize,
    textShadow,
    videoId,
    wordLayout,
    wordsPerLine,
    wordsPerPage,
  ]);

  const handleVideoError = () => {
    setVideoError("The uploaded video could not be loaded.");
    setVideoSrc(null);
  };

  const handleTimeUpdate = () => {
    if (videoRef.current) setCurrentTime(videoRef.current.currentTime);
  };

  const handleLoadedMetadata = () => {
    if (videoRef.current) {
      setDuration(videoRef.current.duration);
      updateVideoFrame();
    }
  };

  const updateVideoFrame = () => {
    const video = videoRef.current;
    const container = previewContainerRef.current;
    if (!video || !container || !video.videoWidth || !video.videoHeight) return;
    // The <video> fills the container's padding box (clientWidth/Height, i.e. without its border),
    // and object-contain letterboxes the picture inside it.
    const availableWidth = container.clientWidth;
    const availableHeight = container.clientHeight;
    if (!availableWidth || !availableHeight) return;
    const scale = Math.min(availableWidth / video.videoWidth, availableHeight / video.videoHeight);
    const width = video.videoWidth * scale;
    const height = video.videoHeight * scale;
    const offsetLeft = (availableWidth - width) / 2;
    const offsetTop = (availableHeight - height) / 2;
    const bounds = container.getBoundingClientRect();
    setFrameOffset({ left: offsetLeft, top: offsetTop });
    setVideoFrame(
      new DOMRect(
        bounds.left + container.clientLeft + offsetLeft,
        bounds.top + container.clientTop + offsetTop,
        width,
        height
      )
    );
  };

  useEffect(() => {
    updateVideoFrame();
    const observer = new ResizeObserver(updateVideoFrame);
    if (previewContainerRef.current) observer.observe(previewContainerRef.current);
    window.addEventListener("resize", updateVideoFrame);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", updateVideoFrame);
    };
  }, [videoSrc, duration]);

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

  const togglePlay = () => {
    if (videoRef.current) {
      if (isPlaying) {
        videoRef.current.pause();
      } else {
        videoRef.current.play().catch(() => {});
      }
    }
  };

  const toggleMute = () => {
    if (videoRef.current) {
      const nextMuted = !isMuted;
      videoRef.current.muted = nextMuted;
      setIsMuted(nextMuted);
    }
  };

  const handleUpdateCaption = (id: string, updates: Partial<CaptionItem>) => {
    setCaptions((prev) => prev.map((c) => (c.id === id ? { ...c, ...updates } : c)));
  };

  /** Move the playhead without starting playback (timeline scrubbing / after an edit). */
  const seekToTime = (time: number) => {
    if (videoRef.current) videoRef.current.currentTime = time;
    setCurrentTime(time);
  };

  /** Receives the fully re-timed caption (window + words) from the timeline. */
  const handleTimingChange = useCallback((updated: CaptionItem) => {
    setCaptions((prev) => prev.map((caption) => (caption.id === updated.id ? updated : caption)));
  }, []);

  const handleDeleteCaption = (id: string) => {
    setCaptions((prev) => prev.filter((c) => c.id !== id));
    if (selectedCaptionId === id) setSelectedCaptionId(null);
  };

  const createCaptionId = () =>
    `custom-${
      typeof crypto !== "undefined" && "randomUUID" in crypto
        ? crypto.randomUUID()
        : `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`
    }`;

  /** Adds a caption in a free gap at the playhead. Returns a message when there is no room. */
  const handleAddCaption = (): string | null => {
    const slot = findFreeSlot(captions, currentTime, duration);
    if (!slot) return "No free space at the playhead. Move it to a gap between captions.";
    const id = createCaptionId();
    const newCap: CaptionItem = {
      id,
      text: "New Caption",
      start: slot.start,
      end: slot.end,
      words: [{ id: `${id}-w-0`, text: "New Caption", start: slot.start, end: slot.end }],
    };
    setCaptions((prev) => [...prev, newCap].sort((a, b) => a.start - b.start));
    setSelectedCaptionId(id);
    return null;
  };

  const handleCaptionTextChange = (id: string, newText: string) => {
    const caption = captions.find((c) => c.id === id);
    if (!caption) return;
    const rawWords = newText.split(/\s+/).filter(Boolean);

    // Keep existing word ids (so saved word positions stay attached) but never
    // hand out the same id twice: ids are unique keys for positions and React.
    const usedIds = new Set<string>();
    let nextSuffix = caption.words.length;
    const allocateWordId = (preferred?: string): string => {
      if (preferred && !usedIds.has(preferred)) {
        usedIds.add(preferred);
        return preferred;
      }
      let candidate = `${caption.id}-w-${nextSuffix++}`;
      while (usedIds.has(candidate) || caption.words.some((w) => w.id === candidate)) {
        candidate = `${caption.id}-w-${nextSuffix++}`;
      }
      usedIds.add(candidate);
      return candidate;
    };

    const totalDuration = caption.end - caption.start;
    const durationPerWord = rawWords.length > 0 ? totalDuration / rawWords.length : totalDuration;

    const newWords: WordItem[] = rawWords.map((word, wIdx) => ({
      id: allocateWordId(caption.words[wIdx]?.id),
      text: word,
      start: roundTime(caption.start + wIdx * durationPerWord),
      end:
        wIdx === rawWords.length - 1
          ? caption.end
          : roundTime(caption.start + (wIdx + 1) * durationPerWord),
      position: caption.words[wIdx]?.position,
      style: caption.words[wIdx]?.style,
    }));
    handleUpdateCaption(id, { text: newText, words: newWords });
  };

  /** Discard every caption edit and go back to the original transcription. */
  const handleResetCaptions = async () => {
    if (!videoId) return;
    const confirmed = window.confirm(
      "Reset all caption timing and text to the original transcription? Your caption edits will be lost."
    );
    if (!confirmed) return;
    try {
      const data = await apiFetch<CaptionJobResponse>(`/api/videos/${videoId}/captions/timeline`, {
        method: "DELETE",
      });
      setJobStatus(data);
      applyServerCaptions(data);
      setSelectedCaptionId(null);
      setCaptionError(null);
    } catch (error) {
      setCaptionError(
        error instanceof ApiError ? error.message : "Captions could not be reset. Please try again."
      );
    }
  };

  const activeCaption = useMemo(() => {
    return captions.find((c) => currentTime >= c.start && currentTime <= c.end);
  }, [captions, currentTime]);

  const currentDisplayState = useMemo(() => {
    if (!activeCaption || activeCaption.words.length === 0) return null;
    let activeWordIndex = activeCaption.words.findIndex(
      (w) => currentTime >= w.start && currentTime <= w.end
    );
    if (activeWordIndex === -1) {
      for (let i = activeCaption.words.length - 1; i >= 0; i--) {
        if (currentTime >= activeCaption.words[i].start) {
          activeWordIndex = i;
          break;
        }
      }
    }
    if (activeWordIndex === -1) activeWordIndex = 0;
    const chunkIndex = Math.floor(activeWordIndex / wordsPerPage);
    const startIndex = chunkIndex * wordsPerPage;
    const visibleWords = activeCaption.words.slice(startIndex, startIndex + wordsPerPage);
    const activeWordIdInChunk = activeCaption.words[activeWordIndex]?.id;

    return { visibleWords, activeWordIdInChunk, chunkIndex, captionId: activeCaption.id };
  }, [activeCaption, currentTime, wordsPerPage]);

  const selectedVisibleWord = useMemo(() => {
    if (positionMode !== "word" || !selectedWordId || !currentDisplayState) return null;
    return currentDisplayState.visibleWords.find((word) => word.id === selectedWordId) || null;
  }, [positionMode, selectedWordId, currentDisplayState]);

  useEffect(() => {
    if (positionMode === "word" && selectedWordId) {
      if (!selectedVisibleWord) {
        setSelectedWordId(null);
      }
    }
  }, [positionMode, selectedWordId, selectedVisibleWord]);

  const handleUpdateSelectedWordStyle = (updates: Partial<WordStyle>) => {
    if (positionMode !== "word" || !selectedWordId || !activeCaption) return;

    setCaptions((prev) =>
      prev.map((caption) => {
        if (caption.id !== activeCaption.id) return caption;
        return {
          ...caption,
          words: caption.words.map((w) =>
            w.id === selectedWordId ? { ...w, style: { ...w.style, ...updates } } : w
          ),
        };
      })
    );
  };

  const handleDragStart = (e: React.MouseEvent, wordId?: string) => {
    e.stopPropagation();
    if (wordId) {
      setSelectedWordId(wordId);
      setCaptions((prev) =>
        prev.map((caption) => {
          if (!activeCaption || caption.id !== activeCaption.id) return caption;
          const targetWord = caption.words.find((w) => w.id === wordId);
          if (targetWord && !targetWord.position) {
            const defaultPos = caption.position ?? captionPosition;
            return {
              ...caption,
              words: caption.words.map((w) => (w.id === wordId ? { ...w, position: defaultPos } : w)),
            };
          }
          return caption;
        })
      );
    }
    setIsDraggingCaption(true);
  };

  const handleDragMove = (e: React.MouseEvent) => {
    if (!isDraggingCaption || !videoFrame || !activeCaption) return;
    // Measure the frame element itself so the stored percentage is exactly what the overlay shows.
    const rect = frameRef.current?.getBoundingClientRect() ?? videoFrame;
    if (!rect.width || !rect.height) return;

    const rawX = ((e.clientX - rect.left) / rect.width) * 100;
    const rawY = ((e.clientY - rect.top) / rect.height) * 100;

    const x = clampPercent(Number(rawX.toFixed(2)));
    const y = clampPercent(Number(rawY.toFixed(2)));

    setCaptions((items) =>
      items.map((caption) => {
        if (caption.id !== activeCaption.id) return caption;
        if (positionMode === "word" && selectedWordId) {
          return {
            ...caption,
            words: caption.words.map((word) =>
              word.id === selectedWordId ? { ...word, position: { x, y } } : word
            ),
          };
        }
        return { ...caption, position: { x, y } };
      })
    );
  };

  const handleDragEnd = () => {
    setIsDraggingCaption(false);
  };

  const handleCustomFontSelect = useCallback((font: FontAsset | null) => {
    setSelectedFont(font);
    setSelectedFontId(font?.id ?? null);
    if (font) setFontFamily(font.family_name);
  }, []);

  const handleFontFamilyChange = (value: string) => {
    if (positionMode === "word" && selectedWordId) {
      handleUpdateSelectedWordStyle({ fontFamily: value });
      return;
    }
    handleCustomFontSelect(null);
    setFontFamily(value);
  };

  const handleExport = async () => {
    if (!videoId || captions.length === 0) {
      setExportState({ status: "error", progress: 0, error: "Add or load captions before exporting." });
      return;
    }

    setExportState({ status: "processing", progress: 0 });
    try {
      const activeVideoWidth = videoRef.current?.videoWidth || 1080;
      const activeVideoHeight = videoRef.current?.videoHeight || 1920;

      const exportResult = await apiFetch<{ export_url: string; file_name: string }>(
        `/api/videos/${videoId}/export`,
        {
          method: "POST",
          body: JSON.stringify({
            video_meta: {
              width: activeVideoWidth,
              height: activeVideoHeight,
            },
            captions: captions.map((caption) => ({
              start: caption.start,
              end: caption.end,
              text: caption.text,
              position_x: caption.position?.x ?? captionPosition.x,
              position_y: caption.position?.y ?? captionPosition.y,
              words: caption.words.map((word) => ({
                word: word.text,
                start: word.start,
                end: word.end,
                position_x: word.position?.x,
                position_y: word.position?.y,
                font_family: word.style?.fontFamily,
                font_weight: word.style?.fontWeight,
                text_size: word.style?.textSize,
                color: word.style?.color,
              })),
            })),
            style: {
              caption_direction: captionDirection,
              font_family: fontFamily,
              font_weight: fontWeight,
              text_size: textSize,
              letter_spacing: letterSpacing,
              line_height: lineHeight,
              text_align: textAlign,
              text_case: textCase,
              primary_color: primaryColor,
              custom_font_id: selectedFontId,
              emphasis_color: emphasisColor,
              words_per_line: wordsPerLine,
              words_per_page: wordsPerPage,
              word_layout: wordLayout,
              background_color: backgroundColor,
              background_opacity: backgroundOpacity,
              outline_color: outlineColor,
              outline_width: outlineWidth,
              shadow_color: shadowColor,
              shadow_blur: shadowBlur,
              border_radius: borderRadius,
              text_shadow: textShadow,
              caption_position_x: captionPosition.x,
              caption_position_y: captionPosition.y,
              active_transition: activeTransition,
            },
          }),
        }
      );
      if (!exportResult.export_url) {
        throw new Error("The backend did not return a captioned video.");
      }
      const link = document.createElement("a");
      link.href = exportResult.export_url;
      link.download = exportResult.file_name || `pakcut-captioned-${videoId}.mp4`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      setExportState({ status: "done", progress: 100, url: exportResult.export_url });
    } catch (error) {
      setExportState({
        status: "error",
        progress: 0,
        error: error instanceof ApiError ? error.message : "Captioned video export failed.",
      });
    }
  };

  const applyTemplateStyle = (style: Partial<TemplateStyle>) => {
    if (style.fontFamily && !selectedFont) setFontFamily(style.fontFamily);
    if (style.fontWeight) setFontWeight(style.fontWeight);
    if (style.textSize) setTextSize(style.textSize);
    if (style.letterSpacing !== undefined) setLetterSpacing(style.letterSpacing);
    if (style.lineHeight !== undefined) setLineHeight(style.lineHeight);
    if (style.textAlign) setTextAlign(style.textAlign);
    if (style.textCase) setTextCase(style.textCase);
    if (style.primaryColor) setPrimaryColor(style.primaryColor);
    if (style.emphasisColor) setEmphasisColor(style.emphasisColor);
    if (style.backgroundColor) setBackgroundColor(style.backgroundColor);
    if (style.backgroundOpacity !== undefined) setBackgroundOpacity(style.backgroundOpacity);
    if (style.outlineColor) setOutlineColor(style.outlineColor);
    if (style.outlineWidth !== undefined) setOutlineWidth(style.outlineWidth);
    if (style.shadowColor) setShadowColor(style.shadowColor);
    if (style.shadowBlur !== undefined) setShadowBlur(style.shadowBlur);
    if (style.borderRadius !== undefined) setBorderRadius(style.borderRadius);
    if (style.textShadow !== undefined) setTextShadow(style.textShadow);
    if (style.wordsPerLine !== undefined) setWordsPerLine(style.wordsPerLine);
    if (style.wordLayout) setWordLayout(style.wordLayout);
    if (style.positionY !== undefined) {
      setCaptionPosition((position) => ({ ...position, y: style.positionY as number }));
    }
    if (style.activeTransition) setActiveTransition(style.activeTransition);
  };

  const effectiveFontFamily = selectedFont?.family_name || fontFamily;

  const groupDisplayPosition = activeCaption?.position ?? captionPosition;
  const captionAnchorTransform = anchorTransform(textAlign);
  const captionRowAlignment = rowAlignment(textAlign);

  // Reference pixels (1080-high frame) -> pixels of the displayed frame; same rule as the export.
  const frameScale = videoFrame ? layoutScale(videoFrame.height) : 1;
  const previewFontSize = textSize * frameScale;
  const previewLetterSpacing = letterSpacing * frameScale;
  // Same family the export draws with (RTL + default sans-serif -> Noto Sans Arabic).
  const previewFontFamily = resolveCaptionFontFamily(effectiveFontFamily, captionDirection);
  const resolveWordFont = (word: WordItem) => ({
    fontFamily: word.style?.fontFamily || previewFontFamily,
    fontWeight: word.style?.fontWeight || fontWeight,
    fontSize: word.style?.textSize ? word.style.textSize * frameScale : previewFontSize,
  });

  return (
    <div
      className="fixed inset-0 z-[100] flex flex-col h-screen bg-[#0e0e0f] text-gray-200 font-sans text-sm overflow-hidden select-none"
      onClick={() => {
        setShowMoreMenu(false);
        setShowHelp(false);
      }}
      onMouseMove={handleDragMove}
      onMouseUp={handleDragEnd}
      onMouseLeave={handleDragEnd}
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
            <button
              onClick={(e) => {
                e.stopPropagation();
                setShowHelp(!showHelp);
              }}
              className="w-7 h-7 flex items-center justify-center bg-[#1f1f20] hover:bg-neutral-900 border border-[#333] hover:border-green-500/50 rounded-full transition-all font-serif italic text-gray-400 hover:text-green-500"
            >
              i
            </button>
            {showHelp && (
              <div className="absolute top-full left-0 mt-2 bg-[#141415] text-gray-300 text-xs p-3 rounded-lg shadow-xl w-64 z-50 border border-green-500/30">
                Edit your captions here. Customize their appearance using the right panel, or drag the text directly in the preview to reposition it.
              </div>
            )}
          </div>
        </div>

        <div className="flex items-center gap-4">
          <div className="flex items-center gap-2 px-3 py-1.5 bg-green-500/10 border border-green-500/30 rounded-full text-green-500 text-xs font-medium">
            <span className="w-1.5 h-1.5 rounded-full bg-green-500 animate-pulse"></span>
            {exportState.status === "processing"
              ? `Exporting ${exportState.progress}%`
              : exportState.status === "error"
              ? exportState.error
              : "Transcription ready"}
          </div>
          <button
            onClick={handleExport}
            disabled={exportState.status === "processing"}
            className="px-4 py-1.5 bg-green-500 hover:bg-green-400 text-black font-semibold text-xs rounded-md transition-colors disabled:opacity-50"
          >
            {exportState.status === "done" ? "Download Video" : "Export Video"}
          </button>
          <div className="relative">
            <button
              onClick={(e) => {
                e.stopPropagation();
                setShowMoreMenu(!showMoreMenu);
              }}
              className="w-8 h-8 flex items-center justify-center bg-[#1f1f20] hover:bg-[#2a2a2b] border border-[#333] rounded-md"
            >
              <span className="text-gray-400 tracking-widest leading-none mb-1">...</span>
            </button>
            {showMoreMenu && (
              <div className="absolute top-full right-0 mt-2 bg-[#141415] border border-[#333] rounded-md shadow-xl py-1 w-32 z-50 text-xs">
                <button className="w-full text-left px-4 py-2 hover:bg-[#222] text-gray-300">Settings</button>
                <button className="w-full text-left px-4 py-2 hover:bg-[#222] text-gray-300">Shortcuts</button>
              </div>
            )}
          </div>
        </div>
      </header>

      {/* 2. MAIN WORKSPACE */}
      <div className="flex-1 flex overflow-hidden">
        {/* --- LEFT SIDEBAR: Captions Panel --- */}
        <div className="w-[320px] bg-[#141415] border-r border-[#222] flex flex-col relative shrink-0">
          <div className="h-12 border-b border-[#222] flex items-center justify-between px-4 shrink-0">
            <span className="text-xs font-bold tracking-wider text-gray-400">CAPTIONS ({captions.length})</span>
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

          <div className="flex-1 overflow-y-auto relative custom-scrollbar pb-10">
            {showCaptionTools && (
              <div className="absolute inset-0 bg-[#141415] z-10 flex flex-col" onClick={(e) => e.stopPropagation()}>
                <div className="p-4 border-b border-[#222] flex justify-between items-start">
                  <div>
                    <h3 className="font-semibold text-white">Caption tools</h3>
                  </div>
                  <button onClick={() => setShowCaptionTools(false)} className="text-gray-400 hover:text-white p-1">
                    ✕
                  </button>
                </div>
                <div className="p-4">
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
            )}

            <div className="flex flex-col">
              {captions.map((cap, index) => {
                const isActive = currentTime >= cap.start && currentTime <= cap.end;
                const isSelected = selectedCaptionId === cap.id;
                return (
                  <div
                    key={cap.id}
                    onClick={() => {
                      jumpToTime(cap.start);
                      setSelectedCaptionId(cap.id);
                    }}
                    className={`border-b border-[#222] p-4 flex gap-3 cursor-pointer transition-colors group ${
                      isSelected
                        ? "bg-[#1a1a1b] border-r-4 border-r-green-500"
                        : isActive
                        ? "bg-[#141415] border-r-4 border-r-green-500/50"
                        : "hover:bg-[#1a1a1b] border-r-4 border-r-transparent"
                    }`}
                  >
                    <span className="text-[10px] text-gray-500 mt-1 w-3 text-right">{index + 1}</span>
                    <div className="flex-1 text-right">
                      {isSelected ? (
                        <textarea
                          dir={captionDirection}
                          value={cap.text}
                          onChange={(e) => handleCaptionTextChange(cap.id, e.target.value)}
                          className="w-full bg-[#222] text-white text-xs p-2 rounded focus:outline-none focus:ring-1 focus:ring-green-500 min-h-[60px] text-right"
                          style={{ direction: captionDirection, unicodeBidi: "plaintext" }}
                        />
                      ) : (
                        <div
                          className="flex flex-wrap gap-x-2 gap-y-1.5 justify-start"
                          dir={captionDirection}
                          style={{ direction: captionDirection, unicodeBidi: "isolate" }}
                        >
                          {cap.words.map((wItem) => {
                            const isWordActive = currentTime >= wItem.start && currentTime <= wItem.end;
                            return (
                              <span
                                key={wItem.id}
                                dir="auto"
                                className={`px-1 py-0.5 rounded transition-all ${
                                  isWordActive ? "bg-green-500/20 text-green-400 font-semibold" : "text-gray-300"
                                }`}
                                style={{ unicodeBidi: "isolate" }}
                              >
                                {wItem.text}
                              </span>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        {/* --- CENTER AREA: Video Preview & Video Controls --- */}
        <div className="flex-1 bg-[#0a0a0a] flex flex-col items-center justify-center p-2 relative overflow-hidden">
          <div
            ref={previewContainerRef}
            className="relative w-full max-w-[850px] h-[calc(100vh-170px)] bg-black rounded-lg overflow-hidden border border-[#222] shadow-2xl flex items-center justify-center"
          >
            {videoSrc ? (
              <video
                ref={videoRef}
                crossOrigin="anonymous"
                src={videoSrc}
                className="w-full h-full object-contain"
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

            {/* Mode Toggle Badge */}
            <div className="absolute top-4 left-1/2 -translate-x-1/2 bg-black/60 border border-white/10 px-3 py-1 rounded-full text-[10px] text-gray-300 pointer-events-none z-20">
              Drag text to move ({positionMode === "group" ? "Group Mode" : "Word Mode"})
            </div>
            <div className="absolute top-4 right-4 z-20 flex rounded-md border border-white/10 bg-black/70 p-1 text-[10px]">
              <button
                type="button"
                onClick={() => setPositionMode("group")}
                className={`rounded px-2 py-1 ${
                  positionMode === "group" ? "bg-green-500 text-black font-semibold" : "text-gray-300"
                }`}
              >
                Group
              </button>
              <button
                type="button"
                onClick={() => setPositionMode("word")}
                className={`rounded px-2 py-1 ${
                  positionMode === "word" ? "bg-green-500 text-black font-semibold" : "text-gray-300"
                }`}
              >
                Word
              </button>
            </div>

            {/* CAPTION OVERLAYS
                Everything below is positioned in percent of the *displayed video frame* and clipped to it,
                exactly like the export: the anchor is the vertical centre of the block (centre / left / right
                edge for the chosen alignment), lines break every `wordsPerLine` words and never wrap on their own.
                The rules are shared with the backend through captionLayout.ts. */}
            {videoFrame && (
              <div
                ref={frameRef}
                className="absolute overflow-hidden pointer-events-none"
                style={{
                  left: `${frameOffset.left}px`,
                  top: `${frameOffset.top}px`,
                  width: `${videoFrame.width}px`,
                  height: `${videoFrame.height}px`,
                }}
              >
                {/* MAIN CAPTION GROUP OVERLAY */}
                <div
                  ref={groupOverlayRef}
                  dir={captionDirection}
                  className="absolute z-10 cursor-move select-none pointer-events-auto before:absolute before:-inset-2 before:content-['']"
                  style={{
                    left: `${groupDisplayPosition.x}%`,
                    top: `${groupDisplayPosition.y}%`,
                    width: "max-content",
                    transform: captionAnchorTransform,
                    direction: captionDirection,
                    unicodeBidi: "isolate",
                  }}
                  onMouseDown={(event) => {
                    if (positionMode === "group") handleDragStart(event);
                  }}
                >
                  {currentDisplayState && (
                    <div
                      key={`${currentDisplayState.captionId}-${currentDisplayState.chunkIndex}-${activeTransition}`}
                      dir={captionDirection}
                      className={`transition-all drop-shadow-2xl ${
                        TRANSITION_CONFIGS[activeTransition as TransitionType]?.cssClass || ""
                      }`}
                      style={{
                        display: "flex",
                        flexDirection: "column",
                        alignItems: captionRowAlignment,
                        fontFamily: previewFontFamily,
                        fontSize: `${previewFontSize}px`,
                        fontWeight: fontWeight,
                        letterSpacing: `${previewLetterSpacing}px`,
                        lineHeight: lineHeight,
                        textAlign: textAlign,
                        textTransform: textCase as any,
                        direction: captionDirection,
                        unicodeBidi: "isolate",
                      }}
                    >
                      {chunkIntoLines(currentDisplayState.visibleWords, wordsPerLine).map((row, rowIndex) => {
                        // A row's line box is lineHeight x its tallest word, like the export's line pitch.
                        const rowFontSize = Math.max(...row.map((word) => resolveWordFont(word).fontSize));
                        return (
                          <div
                            key={`${currentDisplayState.chunkIndex}-${rowIndex}`}
                            style={{ whiteSpace: "nowrap", fontSize: `${rowFontSize}px` }}
                          >
                            {row.map((wItem, index) => {
                              const isWordActive = wItem.id === currentDisplayState.activeWordIdInChunk;
                              const isCustomMovedWord = Boolean(wItem.position);
                              const isSelectedAndInWordMode = positionMode === "word" && wItem.id === selectedWordId;

                              const font = resolveWordFont(wItem);
                              const wColor = wItem.style?.color || (isWordActive ? emphasisColor : primaryColor);
                              // A real space (not a CSS gap) sized like the preceding word, as in the ASS text.
                              const previousFont = index > 0 ? resolveWordFont(row[index - 1]) : null;
                              const spacer = previousFont ? (
                                <span
                                  aria-hidden="true"
                                  style={{
                                    whiteSpace: "pre",
                                    fontFamily: previousFont.fontFamily,
                                    fontWeight: previousFont.fontWeight,
                                    fontSize: `${previousFont.fontSize}px`,
                                  }}
                                >
                                  {" "}
                                </span>
                              ) : null;

                              if (isCustomMovedWord && !isSelectedAndInWordMode) {
                                return (
                                  <Fragment key={wItem.id}>
                                    {spacer}
                                    <span
                                      dir="auto"
                                      className="invisible pointer-events-none"
                                      style={{
                                        display: "inline-block",
                                        unicodeBidi: "isolate",
                                        fontFamily: font.fontFamily,
                                        fontWeight: font.fontWeight,
                                        fontSize: `${font.fontSize}px`,
                                      }}
                                    >
                                      {wItem.text}
                                    </span>
                                  </Fragment>
                                );
                              }

                              return (
                                <Fragment key={wItem.id}>
                                  {spacer}
                                  <span
                                    dir="auto"
                                    className={isSelectedAndInWordMode ? "invisible pointer-events-none" : undefined}
                                    onClick={(event) => {
                                      event.stopPropagation();
                                      setSelectedWordId(wItem.id);
                                    }}
                                    onMouseDown={(event) => {
                                      if (positionMode === "word") handleDragStart(event, wItem.id);
                                    }}
                                    style={{
                                      fontFamily: font.fontFamily,
                                      fontWeight: font.fontWeight,
                                      fontSize: `${font.fontSize}px`,
                                      color: wColor,
                                      unicodeBidi: "isolate",
                                      transform: isWordActive ? "scale(1.08)" : "scale(1)",
                                      transition: "all 0.1s cubic-bezier(0.175, 0.885, 0.32, 1.275)",
                                      display: "inline-block",
                                      textShadow: isWordActive ? `0 0 12px ${wColor}80` : "none",
                                    }}
                                  >
                                    {wItem.text}
                                  </span>
                                </Fragment>
                              );
                            })}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* RENDER ALL INDIVIDUALLY MOVED WORDS IN WORD MODE */}
                {currentDisplayState?.visibleWords.map((wItem) => {
                  if (!wItem.position) return null;
                  const isSelectedAndActive = positionMode === "word" && wItem.id === selectedWordId;
                  const isWordActive = wItem.id === currentDisplayState.activeWordIdInChunk;

                  const font = resolveWordFont(wItem);
                  const wColor = wItem.style?.color || (isWordActive ? emphasisColor : primaryColor);

                  return (
                    <div
                      key={`custom-${wItem.id}`}
                      ref={isSelectedAndActive ? wordOverlayRef : undefined}
                      dir="auto"
                      className="absolute z-30 cursor-move select-none pointer-events-auto before:absolute before:-inset-2 before:content-['']"
                      style={{
                        left: `${wItem.position.x}%`,
                        top: `${wItem.position.y}%`,
                        width: "max-content",
                        whiteSpace: "nowrap",
                        transform: captionAnchorTransform,
                        fontFamily: font.fontFamily,
                        fontWeight: font.fontWeight,
                        fontSize: `${font.fontSize}px`,
                        letterSpacing: `${previewLetterSpacing}px`,
                        lineHeight,
                        color: wColor,
                        textShadow: isWordActive ? `0 0 12px ${wColor}80` : "none",
                        direction: captionDirection,
                        unicodeBidi: "isolate",
                      }}
                      onMouseDown={(event) => {
                        if (positionMode === "word") handleDragStart(event, wItem.id);
                      }}
                      onClick={(event) => {
                        event.stopPropagation();
                        setSelectedWordId(wItem.id);
                      }}
                    >
                      {wItem.text}
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* COMPACT & THIN VIDEO CONTROLLER */}
          <div className="mt-1 flex items-center gap-2 bg-[#141415]/90 backdrop-blur-sm border border-[#222] px-2.5 py-0.5 rounded-full z-20 shadow-md max-w-[850px] w-full h-7">
            <button
              onClick={togglePlay}
              className="w-5 h-5 flex items-center justify-center bg-[#1f1f20] hover:bg-[#2c2c2e] border border-[#333] rounded-full text-white transition-colors shrink-0"
              title={isPlaying ? "Pause" : "Play"}
            >
              {isPlaying ? (
                <svg className="w-2 h-2 fill-current" viewBox="0 0 24 24">
                  <path d="M6 19h4V5H6v14zm8-14v14h4V5h-4z" />
                </svg>
              ) : (
                <svg className="w-2 h-2 fill-current ml-0.5" viewBox="0 0 24 24">
                  <path d="M8 5v14l11-7z" />
                </svg>
              )}
            </button>

            <span className="text-[9px] font-mono text-gray-400 shrink-0 select-none">
              {formatTime(currentTime)} / {formatTime(duration)}
            </span>

            <input
              type="range"
              min={0}
              max={duration || 100}
              step={0.1}
              value={currentTime}
              onChange={handleSeek}
              className="flex-1 accent-green-500 h-0.5 bg-[#252527] rounded-lg appearance-none cursor-pointer"
            />

            <button
              onClick={toggleMute}
              className="w-5 h-5 flex items-center justify-center bg-[#1f1f20] hover:bg-[#2c2c2e] border border-[#333] rounded-full text-gray-300 hover:text-white transition-colors shrink-0"
              title={isMuted ? "Unmute" : "Mute"}
            >
              {isMuted ? (
                <svg className="w-2.5 h-2.5 fill-current text-red-400" viewBox="0 0 24 24">
                  <path d="M16.5 12c0-1.77-1.02-3.29-2.5-4.03v2.21l2.45 2.45c.03-.2.05-.41.05-.63zm2.5 0c0 .94-.2 1.82-.54 2.64l1.51 1.51C20.63 14.91 21 13.5 21 12c0-4.28-2.99-7.86-7-8.77v2.06c2.89.86 5 3.54 5 6.71zM4.27 3L3 4.27 7.73 9H3v6h4l5 5v-6.73l4.25 4.25c-.67.52-1.42.93-2.25 1.18v2.06c1.38-.31 2.63-.95 3.69-1.81L19.73 21 21 19.73l-9-9L4.27 3zM12 4L9.91 6.09 12 8.18V4z" />
                </svg>
              ) : (
                <svg className="w-2.5 h-2.5 fill-current" viewBox="0 0 24 24">
                  <path d="M3 9v6h4l5 5V4L7 9H3zm13.5 3c0-1.77-1.02-3.29-2.5-4.03v8.05c1.48-.73 2.5-2.25 2.5-4.02zM14 3.23v2.06c2.89.86 5 3.54 5 6.71s-2.11 5.85-5 6.71v2.06c4.01-.91 7-4.49 7-8.77s-2.99-7.86-7-8.77z" />
                </svg>
              )}
            </button>
          </div>
        </div>

        {/* --- RIGHT SIDEBAR: Settings --- */}
        <div className="w-[320px] bg-[#141415] border-l border-[#222] flex flex-col shrink-0">
          <div className="flex border-b border-[#222] pt-2 px-2 shrink-0">
            {(["Text", "Templates", "Transitions"] as const).map((tab) => (
              <button
                key={tab}
                onClick={() => setActiveRightTab(tab)}
                className={`flex-1 pb-3 text-xs font-medium text-center border-b-2 transition-colors ${
                  activeRightTab === tab
                    ? "border-green-500 text-white"
                    : "border-transparent text-gray-500 hover:text-gray-300"
                }`}
              >
                {tab}
              </button>
            ))}
          </div>

          <div className="flex-1 overflow-y-auto custom-scrollbar p-5 space-y-6">
            {activeRightTab === "Text" && (
              <>
                <CustomFontUpload
                  selectedFontId={selectedFontId}
                  onSelect={handleCustomFontSelect}
                />

                <div>
                  <label className="text-xs text-gray-400 block mb-1">Font Family</label>
                  <select
                    value={
                      positionMode === "word" && selectedVisibleWord?.style?.fontFamily
                        ? selectedVisibleWord.style.fontFamily
                        : fontFamily
                    }
                    onChange={(e) => {
                      handleFontFamilyChange(e.target.value);
                    }}
                    className="w-full bg-[#1a1a1b] border border-[#333] rounded px-3 py-2 text-xs text-white focus:outline-none"
                  >
                    <option value="sans-serif">Sans Serif</option>
                    <option value="serif">Serif</option>
                    <option value="monospace">Monospace</option>
                    <option value="'Courier New', Courier, monospace">Courier</option>
                    <option value="Anton">Anton</option>
                    {GOOGLE_FONT_OPTIONS.map((font) => (
                      <option key={font.family} value={font.family}>
                        {font.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="text-xs text-gray-400 block mb-1">Font Weight</label>
                  <select
                    value={
                      positionMode === "word" && selectedVisibleWord?.style?.fontWeight
                        ? selectedVisibleWord.style.fontWeight
                        : fontWeight
                    }
                    onChange={(e) => {
                      const val = Number(e.target.value);
                      if (positionMode === "word" && selectedWordId) {
                        handleUpdateSelectedWordStyle({ fontWeight: val });
                      } else {
                        setFontWeight(val);
                      }
                    }}
                    className="w-full bg-[#1a1a1b] border border-[#333] rounded px-3 py-2 text-xs text-white focus:outline-none"
                  >
                    <option value={400}>Normal (400)</option>
                    <option value={600}>Semi-Bold (600)</option>
                    <option value={700}>Bold (700)</option>
                    <option value={900}>Black (900)</option>
                  </select>
                </div>

                <div className="space-y-4">
                  <div className="flex items-center gap-4">
                    <label className="text-xs text-gray-400 w-16">Size</label>
                    <input
                      type="range"
                      min={10}
                      max={300}
                      step={1}
                      value={
                        positionMode === "word" && selectedVisibleWord?.style?.textSize !== undefined
                          ? selectedVisibleWord.style.textSize
                          : textSize
                      }
                      onChange={(e) => {
                        const val = Number(e.target.value);
                        if (positionMode === "word" && selectedWordId) {
                          handleUpdateSelectedWordStyle({ textSize: val });
                        } else {
                          setTextSize(val);
                        }
                      }}
                      className="flex-1 accent-green-500 h-1 bg-[#333] rounded-lg appearance-none cursor-pointer"
                    />
                    <span className="text-xs text-right w-6 text-gray-300">
                      {positionMode === "word" && selectedVisibleWord?.style?.textSize !== undefined
                        ? selectedVisibleWord.style.textSize
                        : textSize}
                    </span>
                  </div>

                  <div className="flex items-center gap-4">
                    <label className="text-xs text-gray-400 w-16">Spacing</label>
                    <input
                      type="range"
                      min={-5}
                      max={10}
                      step={1}
                      value={letterSpacing}
                      onChange={(e) => setLetterSpacing(Number(e.target.value))}
                      className="flex-1 accent-green-500 h-1 bg-[#333] rounded-lg appearance-none cursor-pointer"
                    />
                    <span className="text-xs text-right w-6 text-gray-300">{letterSpacing}</span>
                  </div>

                  <div className="flex items-center gap-4">
                    <label className="text-xs text-gray-400 w-16">Line H</label>
                    <input
                      type="range"
                      min={0.5}
                      max={2}
                      step={0.1}
                      value={lineHeight}
                      onChange={(e) => setLineHeight(Number(e.target.value))}
                      className="flex-1 accent-green-500 h-1 bg-[#333] rounded-lg appearance-none cursor-pointer"
                    />
                    <span className="text-xs text-right w-6 text-gray-300">{lineHeight}</span>
                  </div>
                </div>

                <div className="space-y-3 pt-4 border-t border-[#222]">
                  <div className="flex items-center justify-between">
                    <label className="text-xs text-gray-400">Alignment</label>
                    <div className="flex gap-1">
                      {(["left", "center", "right"] as const).map((a) => (
                        <button
                          key={a}
                          onClick={() => setTextAlign(a)}
                          className={`px-2 py-1 rounded text-xs border ${
                            textAlign === a
                              ? "bg-green-500 text-black border-green-500"
                              : "bg-[#1a1a1b] border-[#333] text-gray-400"
                          }`}
                        >
                          {a.charAt(0).toUpperCase()}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="flex items-center justify-between">
                    <label className="text-xs text-gray-400">Case</label>
                    <div className="flex gap-1">
                      {[
                        { id: "none", l: "Aa" },
                        { id: "uppercase", l: "AA" },
                        { id: "lowercase", l: "aa" },
                      ].map((c) => (
                        <button
                          key={c.id}
                          onClick={() => setTextCase(c.id)}
                          className={`px-2 py-1 rounded text-xs border ${
                            textCase === c.id
                              ? "bg-green-500 text-black border-green-500"
                              : "bg-[#1a1a1b] border-[#333] text-gray-400"
                          }`}
                        >
                          {c.l}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                <div className="space-y-3 pt-4 border-t border-[#222]">
                  <div className="flex items-center justify-between">
                    <label className="text-xs text-gray-400">
                      {positionMode === "word" && selectedWordId ? "Word Custom Color" : "Primary Color"}
                    </label>
                    <input
                      type="color"
                      value={
                        positionMode === "word" && selectedVisibleWord?.style?.color
                          ? selectedVisibleWord.style.color
                          : primaryColor
                      }
                      onChange={(e) => {
                        if (positionMode === "word" && selectedWordId) {
                          handleUpdateSelectedWordStyle({ color: e.target.value });
                        } else {
                          setPrimaryColor(e.target.value);
                        }
                      }}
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

            {/* TEMPLATES TAB INTEGRATED COMPONENT */}
            {activeRightTab === "Templates" && (
              <TemplatesTab onApplyStyle={applyTemplateStyle} />
            )}

            {/* TRANSITIONS TAB INTEGRATED COMPONENT */}
            {activeRightTab === "Transitions" && (
              <TransitionsTab
                activeTransition={activeTransition}
                setActiveTransition={setActiveTransition}
              />
            )}
          </div>
        </div>
      </div>

      {/* 3. BOTTOM TIMELINE */}
      <CaptionTimeline
        captions={captions}
        duration={duration}
        currentTime={currentTime}
        zoom={timelineZoom}
        onZoomChange={setTimelineZoom}
        selectedCaptionId={selectedCaptionId}
        onSelectCaption={setSelectedCaptionId}
        onJumpToCaption={(id) => {
          const target = captions.find((caption) => caption.id === id);
          setSelectedCaptionId(id);
          if (target) jumpToTime(target.start);
        }}
        onSeek={seekToTime}
        onTimingChange={handleTimingChange}
        onAddCaption={handleAddCaption}
        onDeleteCaption={handleDeleteCaption}
        onResetCaptions={() => void handleResetCaptions()}
        canReset={
          segmentsSyncEnabled && segmentSaveStatus !== "saving" && segmentSaveStatus !== "pending"
        }
        direction={captionDirection}
        saveStatus={segmentSaveStatus}
        saveError={segmentSaveError}
        onRetrySave={retrySegmentSave}
        onReload={() => setRetryRequest((count) => count + 1)}
      />

      <style
        dangerouslySetInnerHTML={{
          __html: `
        .custom-scrollbar::-webkit-scrollbar { width: 6px; height: 6px; }
        .custom-scrollbar::-webkit-scrollbar-track { background: transparent; }
        .custom-scrollbar::-webkit-scrollbar-thumb { background: #333; border-radius: 10px; }
        .custom-scrollbar::-webkit-scrollbar-thumb:hover { background: #555; }
      `,
        }}
      />
    </div>
  );
}

export default function CaptionEditPage() {
  return (
    <Suspense
      fallback={
        <div className="flex h-screen items-center justify-center bg-[#0e0e0f] text-gray-300">
          Loading caption editor…
        </div>
      }
    >
      <CaptionEditorContent />
    </Suspense>
  );
}