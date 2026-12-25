"use client";
import "@/components/caption-editor/caption-editor-skin.css";
import CaptionSidebar from "@/components/caption-editor/CaptionSidebar";
import ExportVideoDialog, {
  type ExportSettings,
  type ExportStage,
} from "@/components/ExportVideoDialog";
import { Suspense, useState, useRef, useEffect, useMemo, useCallback } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { apiFetch, ApiError } from "@/lib/api/client";
import CustomFontUpload, { FontAsset } from "@/components/caption-editor/CustomFontUpload";
import { getCaptionFontOptions } from "@/components/caption-editor/googleFonts";
import TemplatesTab, { TemplateStyle } from "@/components/caption-editor/TemplatesTab";
import { silverChromeTextStyle } from "@/components/caption-editor/captionTextEffects";
import TransitionsTab, { TRANSITION_CONFIGS, TransitionType } from "@/components/caption-editor/TransitionsTab";
import MotionTab from "@/components/caption-editor/MotionTab";
import WordLayersPreview from "@/components/caption-editor/WordLayersPreview";
import { hasExactWordTiming, keywordTimeline, urduTimeline } from "@/components/caption-editor/wordLayers";
import CaptionTimeline from "@/components/caption-editor/CaptionTimeline";
import {
  buildSegmentSnapshot,
  findNewCaptionSlot,
  fitId,
  lengthenShortCaptions,
  insertWordsAtCaptionGap,
  mergeCaptionWithNext,
  replaceWordTextWithWords,
  roundTime,
  splitCaptionAtWord,
} from "@/components/caption-editor/captionTiming";
import { segmentCaptionWords } from "@/components/caption-editor/captionSegmentation";
import { useCaptionSegmentAutosave } from "@/components/caption-editor/useCaptionSegmentAutosave";
import {
  DEFAULT_LINES_PER_SCREEN,
  type LinesPerScreen,
  chunkCaptionWordsIntoLines,
  chunkTimedWordsByPage,
  clampPercent,
  linesForWordsPerLine,
  resolveLinesPerScreen,
  wordsPerLineForLines,
  layoutScale,
  percentToFramePx,
  referenceFontSizeToVideoPx,
  resolveCaptionFontFamily,
  resolveWordFontFamily,
  resolveCaptionDirection,
  alignCaptionTokensToWords,
  emphasisAnchorIsInChunk,
  emphasisFontFamily,
  resolveAutoEmphasisAnchorWordId,
  resolveEmphasisEditAnchorWordId,
  screenToVideoPx,
  wordLayoutStyle,
  wrapAndFitText,
} from "@/components/caption-editor/captionLayout";
import {
  clampMotionAnchorToSafeArea,
  clampMotionWordToSafeArea,
  computeMotionLayout,
  DEFAULT_MOTION_LAYOUT,
  getMotionLayout,
  motionLayoutUsesLines,
  DEFAULT_MOTION_PARAMETERS,
  deterministicMotionSeed,
  type MotionLayoutId,
  type MotionPlacement,
  type MotionLayoutResult,
  type MotionWordMetrics,
} from "@/components/caption-editor/captionMotionLayouts";
import {
  playMotionEntrance,
  resolveMotionEntrance,
} from "@/components/caption-editor/captionMotionAnimations";
import captionTemplateConfig from "../../../../shared/caption_templates.json";

const NOUN_POP_TEMPLATE = captionTemplateConfig.noun_pop;
const WORD_LAYERS_TEMPLATE = captionTemplateConfig.word_layers;

/** Templates that draw Roman Urdu and Urdu together and therefore need enriched captions. */
const ENRICHED_TEMPLATES: Record<string, { name: string; x: number; y: number }> = {
  noun_pop: {
    name: "Noun Pop",
    x: NOUN_POP_TEMPLATE.urdu_position_x_percent,
    y: NOUN_POP_TEMPLATE.urdu_position_y_percent,
  },
  word_layers: {
    name: "Word Layers",
    x: WORD_LAYERS_TEMPLATE.urdu_position_x_percent,
    y: WORD_LAYERS_TEMPLATE.urdu_position_y_percent,
  },
};

type WordStyle = {
  fontFamily?: string;
  fontWeight?: number;
  textSize?: number;
  color?: string;
  fontAssetId?: string;
};

type WordItem = {
  id: string;
  text: string;
  start: number;
  end: number;
  position?: Position;
  style?: WordStyle;
  lineBreakBefore?: boolean;
  lineBreakAfter?: boolean;
};

const EMPTY_WORD_ITEMS: WordItem[] = [];

type Position = { x: number; y: number };
type SavedPosition = Position & { id: string; scope: "group" | "word" | "noun" | "emphasis" };

type CaptionItem = {
  id: string;
  text: string;
  romanText?: string | null;
  urduText?: string | null;
  emphasis?: string | null;
  enrichedFrom?: string | null;
  emphasisSource?: "auto" | "user" | null;
  emphasisRemoved?: boolean;
  emphasisAnchorWordId?: string | null;
  emphasisAnchorTime?: number | null;
  start: number;
  end: number;
  words: WordItem[];
  position?: Position;
  nounPosition?: Position;
  emphasisPosition?: Position;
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
    roman_text?: string | null;
    urdu_text?: string | null;
    emphasis?: string | null;
    enriched_from?: string | null;
    emphasis_source?: "auto" | "user" | null;
    emphasis_removed?: boolean;
    emphasis_anchor_word_id?: string | null;
    emphasis_anchor_time?: number | null;
    words?: Array<{
      id?: string;
      start: number;
      end: number;
      word: string;
      line_break_before?: boolean;
      line_break_after?: boolean;
      font_family?: string | null;
      font_weight?: number | null;
      text_size?: number | null;
      color?: string | null;
      font_asset_id?: string | null;
    }>;
  }>;
  /** 0 = original AI transcript, >=1 = the user's saved edits (version for optimistic locking). */
  captions_version?: number;
  captions_edited?: boolean;
  error: string | null;
};

type CaptionTemplateStatus = {
  video_id: string;
  template_id: string | null;
  job_id: string | null;
  status: "queued" | "processing" | "completed" | "failed";
  attempts: number;
  error: string | null;
  updated_at: string | null;
};

type CaptionEditStyle = Partial<TemplateStyle> & {
  linesPerScreen?: number;
  motionLayout?: MotionLayoutId;
  motionSeed?: number;
  motionLayoutParameters?: typeof DEFAULT_MOTION_PARAMETERS;
};

type MotionPreviewState = {
  result: MotionLayoutResult | null;
  metrics: MotionWordMetrics[];
  error: string | null;
};

type WordVisualOptions = {
  isNounPop: boolean;
  videoHeight: number | null;
  fontFamily: string;
  fontWeight: number;
  previewFontSize: number;
  frameScale: number;
  nounPopFontFamily: string;
  nounPopFontSizeRatio: number;
  nounPopDefaultSize: number;
  nounPopScale: number;
  nounPopUrduFontSize: number;
  wordLayout: NonNullable<TemplateStyle["wordLayout"]>;
  primaryColor: string;
  emphasisColor: string;
};

function resolveCaptionWordVisual(
  word: WordItem,
  wordIndex: number,
  wordCount: number,
  isActive: boolean,
  options: WordVisualOptions
) {
  const font = {
    fontFamily:
      (word.style?.fontFamily &&
        resolveWordFontFamily(
          word.style.fontFamily,
          word.text,
          Boolean(word.style.fontAssetId)
        )) ||
      (options.isNounPop ? options.nounPopFontFamily : options.fontFamily),
    fontWeight: word.style?.fontWeight || options.fontWeight,
    fontSize:
      options.isNounPop && options.videoHeight
        ? options.videoHeight *
          options.nounPopFontSizeRatio *
          (word.style?.textSize
            ? word.style.textSize / options.nounPopDefaultSize
            : options.nounPopScale)
        : word.style?.textSize
          ? word.style.textSize * options.frameScale
          : options.isNounPop
            ? options.nounPopUrduFontSize
            : options.previewFontSize,
  };
  const emphasis = wordLayoutStyle(
    options.wordLayout,
    wordIndex,
    wordCount,
    font.fontWeight
  );
  let color = word.style?.color;
  if (!color) {
    if (options.wordLayout === "alternate-color" && wordIndex % 2 === 1) {
      color = options.emphasisColor;
    } else if (options.wordLayout === "staggered" && wordIndex % 2 === 0) {
      color = options.emphasisColor;
    } else {
      color = options.isNounPop
        ? options.primaryColor
        : isActive
          ? options.emphasisColor
          : options.primaryColor;
    }
  }
  if (emphasis.emphasisColor && !word.style?.color) {
    color = options.emphasisColor;
  }
  return {
    ...font,
    fontWeight: emphasis.weight,
    scale: emphasis.scale,
    color,
  };
}

const savedPositionKey = (scope: SavedPosition["scope"], id: string) => `${scope}:${id}`;
const previewTransitionClass = (transition: string) =>
  transition === "Word Pop"
    ? "animate-word-pop"
    : TRANSITION_CONFIGS[transition as TransitionType]?.cssClass || "";

const toFiniteNumber = (value: unknown, fallback = 0) => {
  const numericValue = Number(value);
  return Number.isFinite(numericValue) ? numericValue : fallback;
};

const PACKAGED_CAPTION_FONTS = new Set([
  "Abril Fatface",
  "Anton",
  "Archivo",
  "Barlow",
  "Bebas Neue",
  "DM Sans",
  "Dancing Script",
  "Fira Sans",
  "Inter",
  "Lato",
  "Lobster",
  "Merriweather",
  "Montserrat",
  "Noto Nastaliq Urdu",
  "Noto Sans Arabic",
  "Nunito",
  "Open Sans",
  "Oswald",
  "Pacifico",
  "Playfair Display",
  "Poppins",
  "Raleway",
  "Roboto",
  "Rubik",
  "Source Sans 3",
  "Ubuntu",
  "Work Sans",
  // Urdu fonts
  "Gulzar",
  "IBM Plex Sans Arabic",
  "Harmattan",
  "Scheherazade New",
  "Lateef",
  "Lalezar",
  "Rakkas",
]);

// Padding of the caption background box in em of the caption size. Keep in sync with the
// export (backend video_export_service.py: BOX_PADDING_EM).
const BOX_PADDING_EM = 0.09;

const captionBoxColor = (hex: string, opacityPercent: number): string => {
  const clean = hex.replace("#", "");
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) return "transparent";
  const value = parseInt(clean, 16);
  const alpha = Math.min(Math.max(opacityPercent, 0), 100) / 100;
  return `rgba(${(value >> 16) & 255}, ${(value >> 8) & 255}, ${value & 255}, ${alpha})`;
};

const SYSTEM_CAPTION_FONTS = new Set([
  "Arial",
  "Arial Bold",
  "Arial Black",
  "Courier New",
  "Georgia",
  "Impact",
  "Times New Roman",
  "sans-serif",
  "serif",
  "monospace",
]);

const primaryFontFaceName = (family: string) =>
  family.split(",")[0].trim().replace(/^['"]|['"]$/g, "");

const normalizeCaptionSegments = (
  segments: Array<{
    id?: string | number | null;
    start?: unknown;
    end?: unknown;
    text?: unknown;
    roman_text?: unknown;
    urdu_text?: unknown;
    emphasis?: unknown;
    enriched_from?: unknown;
    emphasis_source?: unknown;
    emphasis_removed?: unknown;
    emphasis_anchor_word_id?: unknown;
    emphasis_anchor_time?: unknown;
    words?: Array<{
      id?: unknown;
      start?: unknown;
      end?: unknown;
      word?: unknown;
      line_break_before?: unknown;
      line_break_after?: unknown;
      font_family?: unknown;
      font_weight?: unknown;
      text_size?: unknown;
      color?: unknown;
      font_asset_id?: unknown;
    }>;
  }> = []
): CaptionItem[] => {
  return segments
    .map((segment, index): CaptionItem | null => {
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
            const style: WordStyle = {
              ...(typeof w.font_family === "string" ? { fontFamily: w.font_family } : {}),
              ...(typeof w.font_weight === "number" ? { fontWeight: w.font_weight } : {}),
              ...(typeof w.text_size === "number" ? { textSize: w.text_size } : {}),
              ...(typeof w.color === "string" ? { color: w.color } : {}),
              ...(typeof w.font_asset_id === "string"
                ? { fontAssetId: w.font_asset_id }
                : {}),
            };
            return {
              id:
                typeof w.id === "string" && w.id.trim() !== ""
                  ? w.id
                  : `${candidateId}-w-${wIdx}`,
              text: wordText,
              start: wStart,
              end: wEnd,
              ...(typeof w.line_break_before === "boolean"
                ? { lineBreakBefore: w.line_break_before }
                : {}),
              ...(typeof w.line_break_after === "boolean"
                ? { lineBreakAfter: w.line_break_after }
                : {}),
              ...(Object.keys(style).length > 0 ? { style } : {}),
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

      const emphasisRemoved = segment.emphasis_removed === true;
      const emphasisSource =
        segment.emphasis_source === "auto" || segment.emphasis_source === "user"
          ? segment.emphasis_source
          : typeof segment.emphasis === "string" && !emphasisRemoved
            ? "auto"
            : null;
      const savedAnchorWordId =
        typeof segment.emphasis_anchor_word_id === "string"
          ? segment.emphasis_anchor_word_id
          : null;
      const emphasisAnchorWordId =
        savedAnchorWordId ??
        (emphasisSource === "auto"
          ? resolveAutoEmphasisAnchorWordId(
              typeof segment.emphasis === "string" ? segment.emphasis : null,
              typeof segment.roman_text === "string" ? segment.roman_text : null,
              parsedWords
            )
          : null);
      const emphasisAnchorWord = parsedWords.find(
        (word) => word.id === emphasisAnchorWordId
      );

      return {
        id: candidateId,
        text,
        ...(typeof segment.roman_text === "string" || segment.roman_text === null
          ? { romanText: segment.roman_text }
          : {}),
        ...(typeof segment.urdu_text === "string" || segment.urdu_text === null
          ? { urduText: segment.urdu_text }
          : {}),
        ...(typeof segment.emphasis === "string" || segment.emphasis === null
          ? { emphasis: segment.emphasis }
          : {}),
        ...(typeof segment.enriched_from === "string" || segment.enriched_from === null
          ? { enrichedFrom: segment.enriched_from }
          : {}),
        emphasisSource,
        emphasisRemoved,
        emphasisAnchorWordId,
        emphasisAnchorTime:
          typeof segment.emphasis_anchor_time === "number"
            ? segment.emphasis_anchor_time
            : emphasisAnchorWord?.start ?? null,
        start,
        end,
        words: parsedWords,
      };
    })
    .filter((segment): segment is CaptionItem => segment !== null);
};

const segmentCaptions = (captions: readonly CaptionItem[]): CaptionItem[] => {
  const usedIds = new Set(captions.map((caption) => caption.id));

  return captions.flatMap((caption) => {
    const chunks = segmentCaptionWords(caption.words);
    if (chunks.length <= 1) return [caption];

    const alignedUrdu = alignCaptionTokensToWords(
      caption.enrichedFrom === caption.text ? caption.urduText : null,
      caption.words
    );
    const romanTokens = caption.romanText?.trim().split(/\s+/u).filter(Boolean) ?? [];
    const romanAligned =
      caption.enrichedFrom === caption.text &&
      romanTokens.length === caption.words.length;
    const anchorWordId =
      caption.emphasisAnchorWordId ??
      resolveAutoEmphasisAnchorWordId(
        caption.emphasis,
        caption.romanText,
        caption.words
      );
    const anchorWord = caption.words.find((word) => word.id === anchorWordId);
    const anchorTime = caption.emphasisAnchorTime ?? anchorWord?.start ?? null;

    return chunks.map((words, index) => {
      const firstWord = words[0];
      let id = caption.id;
      if (index > 0) {
        const baseId = fitId(`auto-${caption.id}-${firstWord.id}`);
        id = baseId;
        let suffix = 2;
        while (usedIds.has(id)) {
          id = `${baseId}-${suffix}`;
          suffix += 1;
        }
        usedIds.add(id);
      }

      const start = index === 0 ? caption.start : firstWord.start;
      const end =
        index === chunks.length - 1 ? caption.end : chunks[index + 1][0].start;
      const text = words.map((word) => word.text).join(" ");
      const hasEmphasisAnchor = emphasisAnchorIsInChunk(
        anchorWordId,
        words,
        anchorTime
      );
      const firstAlignedTokenIndex = caption.words.findIndex(
        (word) => word.id === firstWord.id
      );
      return {
        ...caption,
        id,
        text,
        romanText: romanAligned
          ? romanTokens.slice(firstAlignedTokenIndex, firstAlignedTokenIndex + words.length).join(" ")
          : null,
        urduText: alignedUrdu
          ? alignedUrdu
              .slice(firstAlignedTokenIndex, firstAlignedTokenIndex + words.length)
              .map((token) => token.text)
              .join(" ")
          : null,
        enrichedFrom: alignedUrdu ? text : null,
        emphasis: hasEmphasisAnchor ? caption.emphasis : null,
        emphasisSource: hasEmphasisAnchor ? caption.emphasisSource : null,
        emphasisRemoved: hasEmphasisAnchor ? caption.emphasisRemoved : false,
        emphasisAnchorWordId: hasEmphasisAnchor ? anchorWordId : null,
        emphasisAnchorTime: hasEmphasisAnchor ? anchorTime : null,
        start,
        end,
        words,
      };
    });
  });
};

const createWordIds = (captions: readonly CaptionItem[], count: number): string[] => {
  const usedIds = new Set(captions.flatMap((caption) => caption.words.map((word) => word.id)));
  return Array.from({ length: Math.max(0, count) }, () => {
    let id: string;
    do {
      id = `custom-word-${
        typeof crypto !== "undefined" && "randomUUID" in crypto
          ? crypto.randomUUID()
          : `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`
      }`;
    } while (usedIds.has(id));
    usedIds.add(id);
    return id;
  });
};

const formatTime = (timeInSeconds: number) => {
  const mins = Math.floor(timeInSeconds / 60);
  const secs = Math.floor(timeInSeconds % 60);
  return `${mins.toString().padStart(2, "0")}:${secs.toString().padStart(2, "0")}`;
};

/** Filled part of a fader (read by .sk-range in caption-editor-skin.css). */
const faderFill = (value: number, min: number, max: number) =>
  ({
    "--v": `${max > min ? Math.min(100, Math.max(0, ((value - min) / (max - min)) * 100)) : 0}%`,
  }) as React.CSSProperties;

function CaptionEditorContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const videoId = searchParams.get("videoId");

  // Video and Time State
  const videoRef = useRef<HTMLVideoElement>(null);
  const previewContainerRef = useRef<HTMLDivElement>(null);
  const frameRef = useRef<HTMLDivElement>(null);
  // Fullscreen target: wraps the preview AND the controller, so captions stay visible.
  const previewAreaRef = useRef<HTMLDivElement>(null);
  const controlsTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [showFullscreenControls, setShowFullscreenControls] = useState(true);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isMuted, setIsMuted] = useState(false);
  const [videoSrc, setVideoSrc] = useState<string | null>(null);
  const [videoError, setVideoError] = useState<string | null>(null);
  const [customFontsReady, setCustomFontsReady] = useState(true);
  const [customFontLoadError, setCustomFontLoadError] = useState<string | null>(null);
  const [loadedPreviewFontKey, setLoadedPreviewFontKey] = useState<string | null>(null);
  const [previewFontFailure, setPreviewFontFailure] = useState<{
    key: string;
    message: string;
  } | null>(null);

  // Data State
  const [captions, setCaptions] = useState<CaptionItem[]>([]);
  const [captionError, setCaptionError] = useState<string | null>(null);
  const [isLoadingCaptions, setIsLoadingCaptions] = useState(Boolean(videoId));
  const [jobStatus, setJobStatus] = useState<CaptionJobResponse | null>(null);
  const [retryRequest, setRetryRequest] = useState(0);
  const [templateStatus, setTemplateStatus] = useState<CaptionTemplateStatus | null>(null);
  const [templateError, setTemplateError] = useState<string | null>(null);
  const [templateBusy, setTemplateBusy] = useState(false);
  const selectedTemplateId = templateStatus?.template_id ?? null;
  const enrichedTemplate = selectedTemplateId
    ? ENRICHED_TEMPLATES[selectedTemplateId] ?? null
    : null;
  const isWordLayers = selectedTemplateId === "word_layers";
  const enrichedDefaultPosition = {
    x: enrichedTemplate?.x ?? NOUN_POP_TEMPLATE.urdu_position_x_percent,
    y: enrichedTemplate?.y ?? NOUN_POP_TEMPLATE.urdu_position_y_percent,
  };
  const enrichmentReady =
    !enrichedTemplate ||
    (templateStatus?.status === "completed" &&
      captions.every(
        (caption) =>
          caption.urduText && caption.enrichedFrom === caption.text
      ));
  const captionDirection = resolveCaptionDirection(
    searchParams.get("captionLanguage"),
    jobStatus?.method ?? null
  );

  // Editor State
  const [selectedCaptionId, setSelectedCaptionId] = useState<string | null>(null);
  const [exportState, setExportState] = useState<{
    status: "idle" | "processing" | "done" | "error";
    progress: number;
    stage?: ExportStage;
    secondsLeft?: number | null;
    url?: string;
    error?: string;
  }>({ status: "idle", progress: 0 });
  const [isExportDialogOpen, setIsExportDialogOpen] = useState(false);
  const [lastExportSettings, setLastExportSettings] = useState<ExportSettings | null>(null);
  // The export window borrows the preview, so editing controls on it are hidden meanwhile.
  const isExportPreview = isExportDialogOpen && exportState.status !== "idle";
  const [timelineZoom, setTimelineZoom] = useState(1);
  const [captionPosition, setCaptionPosition] = useState({ x: 50, y: 80 });
  const [isDraggingCaption, setIsDraggingCaption] = useState(false);
  const [dragTarget, setDragTarget] = useState<"group" | "word" | "emphasis">("group");
  const [positionMode, setPositionMode] = useState<"group" | "word">("group");
  const [selectedWordId, setSelectedWordId] = useState<string | null>(null);
  const dragOffsetRef = useRef({ x: 0, y: 0 });
  // Displayed video frame: `videoFrame` in viewport coordinates (drag maths, font scale) and
  // `videoDimensions` in source display pixels; the inner caption stage uses those pixels.
  const [videoFrame, setVideoFrame] = useState<DOMRect | null>(null);
  const [videoDimensions, setVideoDimensions] = useState<{ width: number; height: number } | null>(null);
  const [renderScale, setRenderScale] = useState(0);
  const [frameOffset, setFrameOffset] = useState({ left: 0, top: 0 });
  const editVersionRef = useRef(0);
  const savedPositionsRef = useRef<Map<string, SavedPosition>>(new Map());
  const [editsLoaded, setEditsLoaded] = useState(false);
  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const saveChainRef = useRef(Promise.resolve());

  // Persistence of the edited caption timeline (timing / text / add / delete).
  const segmentSnapshot = useMemo(() => buildSegmentSnapshot(captions), [captions]);
  const wordFontAssetIdsKey = useMemo(
    () =>
      Array.from(
        new Set(
          captions.flatMap((caption) =>
            caption.words.flatMap((word) =>
              word.style?.fontAssetId ? [word.style.fontAssetId] : []
            )
          )
        )
      ).join(","),
    [captions]
  );
  const wordFontAssetIds = useMemo(
    () => (wordFontAssetIdsKey ? wordFontAssetIdsKey.split(",") : []),
    [wordFontAssetIdsKey]
  );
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
    onSaved: async () => {
      if (!videoId || !enrichedTemplate) return;
      try {
        const status = await apiFetch<CaptionTemplateStatus>(
          `/api/videos/${videoId}/caption-template`,
          {
            method: "PUT",
            body: JSON.stringify({ template_id: selectedTemplateId }),
          }
        );
        setTemplateStatus(status);
        setTemplateError(null);
      } catch (error) {
        setTemplateError(
          error instanceof ApiError
            ? error.message
            : "Updated captions could not be queued for enrichment."
        );
      }
    },
  });

  // UI / Styling States
  const [activeRightTab, setActiveRightTab] = useState<
    "Text" | "Templates" | "Transitions" | "Motion"
  >("Text");
  const [showCaptionTools, setShowCaptionTools] = useState(false);
  const [showHelp, setShowHelp] = useState(false);
  const [showMoreMenu, setShowMoreMenu] = useState(false);

  const [wordsPerPage, setWordsPerPage] = useState(6);
  const [linesPerScreen, setLinesPerScreen] = useState<LinesPerScreen>(DEFAULT_LINES_PER_SCREEN);
  // Words on each line follow from "words per screen" and "lines per screen". Preview, motion
  // layout and export (words_per_line) all read this one value, so they always agree.
  const wordsPerLine = wordsPerLineForLines(wordsPerPage, linesPerScreen);
  const handleWordsPerPageChange = (value: number) => {
    setWordsPerPage(value);
    setLinesPerScreen((current) => resolveLinesPerScreen(value, current));
  };
  const [wordLayout, setWordLayout] = useState<NonNullable<TemplateStyle["wordLayout"]>>("uniform");
  const [fontFamily, setFontFamily] = useState("Arial");
  const [selectedFont, setSelectedFont] = useState<FontAsset | null>(null);
  const [selectedFontId, setSelectedFontId] = useState<string | null>(null);
  const [fontWeight, setFontWeight] = useState(700);
  const [textSize, setTextSize] = useState(60);
  const [letterSpacing, setLetterSpacing] = useState(0);
  const [lineHeight, setLineHeight] = useState(1.2);
  const [textAlign, setTextAlign] = useState<"left" | "center" | "right">("center");
  const [textCase, setTextCase] = useState<TemplateStyle["textCase"]>("none");
  const [primaryColor, setPrimaryColor] = useState("#FFFFFF");
  const [emphasisColor, setEmphasisColor] = useState("#22c55e");
  const [backgroundColor, setBackgroundColor] = useState("#000000");
  const [backgroundOpacity, setBackgroundOpacity] = useState(0);
  const [outlineColor, setOutlineColor] = useState("#000000");
  const [outlineWidth, setOutlineWidth] = useState(4);
  const [shadowColor, setShadowColor] = useState("#000000");
  const [shadowBlur, setShadowBlur] = useState(5);
  const [borderRadius, setBorderRadius] = useState(6);
  const [textShadow, setTextShadow] = useState(true);
  const [metallicEffect, setMetallicEffect] = useState(false);
  const [activeTransition, setActiveTransition] = useState("Fade");
  const [motionLayout, setMotionLayout] = useState<MotionLayoutId>(DEFAULT_MOTION_LAYOUT);
  const [motionSeed, setMotionSeed] = useState(() => deterministicMotionSeed(videoId ?? ""));
  const [motionLayoutParameters, setMotionLayoutParameters] = useState(
    DEFAULT_MOTION_PARAMETERS
  );

  const applyServerCaptions = useCallback(
    (data: CaptionJobResponse) => {
      const normalized = normalizeCaptionSegments(data.captions);
      const next = normalized.map((caption) => ({
        ...caption,
        position:
          savedPositionsRef.current.get(savedPositionKey("group", caption.id)) ??
          caption.position,
        nounPosition:
          savedPositionsRef.current.get(savedPositionKey("noun", caption.id)) ??
          caption.nounPosition,
        emphasisPosition:
          savedPositionsRef.current.get(savedPositionKey("emphasis", caption.id)) ??
          caption.emphasisPosition,
        words: caption.words.map((word) => ({
          ...word,
          position:
            savedPositionsRef.current.get(savedPositionKey("word", word.id)) ??
            word.position,
        })),
      }));
      if (data.status === "completed") {
        // Sync the server version before segmentation so the existing autosave persists it.
        markSegmentsSynced(buildSegmentSnapshot(next), data.captions_version ?? 0);
      }
      setCaptions(segmentCaptions(next));
    },
    [markSegmentsSynced]
  );

  useEffect(() => {
    if (!videoId) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;

    const refreshTemplate = async () => {
      try {
        const status = await apiFetch<CaptionTemplateStatus>(
          `/api/videos/${videoId}/caption-template`
        );
        if (cancelled) return;
        setTemplateStatus(status);
        setTemplateError(status.status === "failed" ? status.error : null);
        if (status.status === "queued" || status.status === "processing") {
          timer = setTimeout(() => void refreshTemplate(), 2000);
          return;
        }
        if (
          status.status === "completed" &&
          status.template_id &&
          ENRICHED_TEMPLATES[status.template_id]
        ) {
          const captionsResult = await apiFetch<CaptionJobResponse>(
            `/api/videos/${videoId}/captions`
          );
          if (!cancelled) {
            setJobStatus(captionsResult);
            applyServerCaptions(captionsResult);
          }
        }
      } catch (error) {
        if (!cancelled) {
          setTemplateError(
            error instanceof ApiError
              ? error.message
              : "Caption template status could not be loaded."
          );
        }
      }
    };

    void refreshTemplate();
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [videoId, applyServerCaptions, retryRequest, templateStatus?.job_id, templateStatus?.status]);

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
      style: CaptionEditStyle;
      version: number;
    }>(
      `/api/videos/${videoId}/caption-edits`
    )
      .then((data) => {
        if (cancelled) return;
        const positions = new Map(
          data.positions.map((item) => [savedPositionKey(item.scope, item.id), item])
        );
        savedPositionsRef.current = positions;
        setCaptions((items) =>
          items.map((caption) => ({
            ...caption,
            position:
              positions.get(savedPositionKey("group", caption.id)) ?? caption.position,
            nounPosition:
              positions.get(savedPositionKey("noun", caption.id)) ?? caption.nounPosition,
            emphasisPosition:
              positions.get(savedPositionKey("emphasis", caption.id)) ??
              caption.emphasisPosition,
            words: caption.words.map((word) => ({
              ...word,
              position: positions.get(savedPositionKey("word", word.id)) ?? word.position,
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
        if (savedStyle.metallicEffect !== undefined) setMetallicEffect(savedStyle.metallicEffect);
        const restoredWordsPerPage = savedStyle.wordsPerPage ?? 6;
        if (savedStyle.wordsPerPage !== undefined) setWordsPerPage(savedStyle.wordsPerPage);
        if (savedStyle.linesPerScreen !== undefined) {
          setLinesPerScreen(resolveLinesPerScreen(restoredWordsPerPage, savedStyle.linesPerScreen));
        } else if (savedStyle.wordsPerLine !== undefined) {
          // Styles saved before "lines per screen" existed only stored words per line.
          setLinesPerScreen(linesForWordsPerLine(restoredWordsPerPage, savedStyle.wordsPerLine));
        }
        if (savedStyle.wordLayout) setWordLayout(savedStyle.wordLayout);
        if (savedStyle.activeTransition) setActiveTransition(savedStyle.activeTransition);
        if (savedStyle.motionLayout) setMotionLayout(savedStyle.motionLayout);
        if (savedStyle.motionSeed !== undefined) setMotionSeed(savedStyle.motionSeed);
        if (savedStyle.motionLayoutParameters) {
          setMotionLayoutParameters(savedStyle.motionLayoutParameters);
        }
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
        if (caption.nounPosition) positions.push({ id: caption.id, scope: "noun", ...caption.nounPosition });
        if (caption.emphasisPosition) positions.push({ id: caption.id, scope: "emphasis", ...caption.emphasisPosition });
        caption.words.forEach((word) => {
          if (word.position) positions.push({ id: word.id, scope: "word", ...word.position });
        });
      });
      const style: CaptionEditStyle = {
        fontFamily,
        fontWeight,
        textSize,
        letterSpacing,
        lineHeight,
        textAlign,
        textCase,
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
        metallicEffect,
        wordsPerLine,
        linesPerScreen,
        wordsPerPage,
        wordLayout,
        activeTransition,
        motionLayout,
        motionSeed,
        motionLayoutParameters,
        positionY: captionPosition.y,
      };
      saveChainRef.current = saveChainRef.current
        .then(() =>
          apiFetch<{ version: number }>(`/api/videos/${videoId}/caption-edits`, {
            method: "PUT",
            body: JSON.stringify({
              positions,
              custom_font_id: selectedFontId,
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
    metallicEffect,
    motionLayout,
    motionLayoutParameters,
    motionSeed,
    outlineColor,
    outlineWidth,
    primaryColor,
    selectedFontId,
    shadowBlur,
    shadowColor,
    textAlign,
    textCase,
    textSize,
    textShadow,
    videoId,
    wordLayout,
    wordsPerLine,
    linesPerScreen,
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
    const availableWidth = container.clientWidth;
    const availableHeight = container.clientHeight;
    if (!availableWidth || !availableHeight) return;
    const scale = Math.min(availableWidth / video.videoWidth, availableHeight / video.videoHeight);
    const width = video.videoWidth * scale;
    const height = video.videoHeight * scale;
    const offsetLeft = (availableWidth - width) / 2;
    const offsetTop = (availableHeight - height) / 2;
    const bounds = container.getBoundingClientRect();
    setVideoDimensions({ width: video.videoWidth, height: video.videoHeight });
    setRenderScale(scale);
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

  const jumpToTime = useCallback((time: number) => {
    if (videoRef.current) {
      videoRef.current.currentTime = time;
      setCurrentTime(time);
      videoRef.current.play().catch(() => {});
      setIsPlaying(true);
    }
  }, []);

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

  // While the export window shows the preview, the video plays muted in a loop. Afterwards
  // the editor gets it back at the same position and with the same sound setting.
  useEffect(() => {
    const video = videoRef.current;
    if (!isExportPreview || !video) return;
    const previousTime = video.currentTime;
    const previousMuted = video.muted;
    video.muted = true;
    video.loop = true;
    video.currentTime = 0;
    video.play().catch(() => {});
    return () => {
      video.pause();
      video.loop = false;
      video.muted = previousMuted;
      video.currentTime = previousTime;
      setCurrentTime(previousTime);
    };
  }, [isExportPreview]);

  useEffect(() => {
    if (!isExportPreview) return;
    if (exportState.status === "error") videoRef.current?.pause();
    // "Try again" keeps the window open, so the preview has to be started again.
    if (exportState.status === "processing") videoRef.current?.play().catch(() => {});
  }, [exportState.status, isExportPreview]);

  // Ask the server how far the export is. The first render reading is the starting point
  // for the time estimate.
  useEffect(() => {
    if (exportState.status !== "processing" || !videoId) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let renderStart: { at: number; percent: number } | null = null;
    const poll = async () => {
      try {
        const update = await apiFetch<{ stage: ExportStage | "idle"; percent: number }>(
          `/api/videos/${videoId}/export-progress`
        );
        if (cancelled) return;
        if (update.stage !== "idle") {
          const stage = update.stage;
          let secondsLeft: number | null = null;
          if (stage === "rendering") {
            renderStart ??= { at: Date.now(), percent: update.percent };
            const elapsed = (Date.now() - renderStart.at) / 1000;
            const gained = update.percent - renderStart.percent;
            if (elapsed >= 4 && gained >= 3) {
              secondsLeft = (elapsed / gained) * (100 - update.percent);
            }
          }
          setExportState((previous) =>
            previous.status === "processing"
              ? {
                  ...previous,
                  stage,
                  secondsLeft,
                  progress: Math.max(previous.progress, update.percent),
                }
              : previous
          );
        }
      } catch {
        // The export request itself reports real failures; a missed reading is harmless.
      }
      if (!cancelled) timer = setTimeout(poll, 1200);
    };
    timer = setTimeout(poll, 600);
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [exportState.status, videoId]);

  /** Show the fullscreen controls, then let them fade out again while the video plays. */
  const revealFullscreenControls = useCallback(() => {
    setShowFullscreenControls(true);
    if (controlsTimerRef.current) clearTimeout(controlsTimerRef.current);
    controlsTimerRef.current = setTimeout(() => setShowFullscreenControls(false), 2500);
  }, []);

  const toggleFullscreen = () => {
    if (document.fullscreenElement) {
      void document.exitFullscreen().catch(() => {});
    } else {
      void previewAreaRef.current?.requestFullscreen?.().catch(() => {});
    }
  };

  // Also covers leaving fullscreen with the Esc key.
  useEffect(() => {
    const handleFullscreenChange = () => {
      const active =
        document.fullscreenElement !== null &&
        document.fullscreenElement === previewAreaRef.current;
      setIsFullscreen(active);
      if (active) revealFullscreenControls();
    };
    document.addEventListener("fullscreenchange", handleFullscreenChange);
    return () => {
      document.removeEventListener("fullscreenchange", handleFullscreenChange);
      if (controlsTimerRef.current) clearTimeout(controlsTimerRef.current);
    };
  }, [revealFullscreenControls]);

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

  const createCaptionId = (existingCaptions: readonly CaptionItem[] = []) => {
    let id: string;
    do {
      id = `custom-${
        typeof crypto !== "undefined" && "randomUUID" in crypto
          ? crypto.randomUUID()
          : `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`
      }`;
    } while (existingCaptions.some((caption) => caption.id === id));
    return id;
  };

  /** Adds a caption at the playhead when there is enough free time to read it. */
  const handleAddCaption = (): string | null => {
    const slot = findNewCaptionSlot(captions, currentTime, duration);
    if (!slot.ok) {
      return slot.reason === "too-small"
        ? `Only ${slot.free.toFixed(2)} sec is free here, too short to read. Use "Add words" on a nearby caption, or shorten it first.`
        : "No free space at the playhead. Seek to an available point on the timeline.";
    }
    const id = createCaptionId(captions);
    const newCap: CaptionItem = {
      id,
      text: "New Caption",
      start: slot.start,
      end: slot.end,
      words: [
        {
          id: `${id}-w-0`,
          text: "New",
          start: slot.start,
          end: roundTime((slot.start + slot.end) / 2),
        },
        {
          id: `${id}-w-1`,
          text: "Caption",
          start: roundTime((slot.start + slot.end) / 2),
          end: slot.end,
        },
      ],
    };
    setCaptions((prev) => [...prev, newCap].sort((a, b) => a.start - b.start));
    setSelectedCaptionId(id);
    return null;
  };

  const handleSplitCaption = (captionId: string, wordId: string): string | null => {
    const result = splitCaptionAtWord(
      captions,
      captionId,
      wordId,
      [createCaptionId(captions), createCaptionId(captions)]
    );
    if (!result.ok) return result.error;
    // A split can leave a piece of a few milliseconds. Let it use the free time next to it.
    const previousIds = new Set(captions.map((caption) => caption.id));
    const pieceIds = result.captions
      .filter((caption) => caption.id === captionId || !previousIds.has(caption.id))
      .map((caption) => caption.id);
    setCaptions(
      lengthenShortCaptions(result.captions, duration, { ids: pieceIds, borrow: false }).captions
    );
    setSelectedCaptionId(result.createdCaption.id);
    return null;
  };

  const handleFixShortCaptions = (): string | null => {
    const result = lengthenShortCaptions(captions, duration, { borrow: true });
    setCaptions(result.captions);
    return result.remaining > 0
      ? `${result.remaining} could not be lengthened. Merge ${result.remaining === 1 ? "it" : "them"} with a nearby caption.`
      : null;
  };

  const handleMergeCaption = (captionId: string): string | null => {
    const result = mergeCaptionWithNext(captions, captionId);
    if (!result.ok) return result.error;
    setCaptions(result.captions);
    setSelectedCaptionId(result.mergedCaption.id);
    return null;
  };

  const handleInsertWords = (
    captionId: string,
    wordId: string,
    side: "before" | "after",
    input: string
  ): string | null => {
    const caption = captions.find((item) => item.id === captionId);
    if (!caption) return "The selected caption no longer exists.";
    const texts = input.trim().split(/\s+/u).filter(Boolean);
    const wordIds = createWordIds(captions, texts.length);
    const result = insertWordsAtCaptionGap(caption, wordId, side, texts, wordIds);
    if (!result.ok) return result.error;
    setCaptions((previous) =>
      previous.map((item) => (item.id === captionId ? result.caption : item))
    );
    return null;
  };

  const handleUpdateWordStyle = (
    captionId: string,
    wordId: string,
    updates: Partial<WordStyle>
  ) => {
    setCaptions((previous) =>
      previous.map((caption) =>
        caption.id !== captionId
          ? caption
          : {
              ...caption,
              words: caption.words.map((word) =>
                word.id === wordId
                  ? { ...word, style: { ...word.style, ...updates } }
                  : word
              ),
            }
      )
    );
  };

  const handleResetWordStyle = (captionId: string, wordId: string) => {
    setCaptions((previous) =>
      previous.map((caption) =>
        caption.id !== captionId
          ? caption
          : {
              ...caption,
              words: caption.words.map((word) =>
                word.id === wordId ? { ...word, style: undefined } : word
              ),
            }
      )
    );
  };

  const handleEditWord = (captionId: string, wordId: string, text: string): string | null => {
    const caption = captions.find((item) => item.id === captionId);
    if (!caption || !caption.words.some((word) => word.id === wordId)) {
      return "The selected word no longer exists.";
    }

    const remainingWords = caption.words.filter((word) => word.id !== wordId);
    if (!text.trim()) {
      if (remainingWords.length === 0) {
        setCaptions((previous) => previous.filter((item) => item.id !== captionId));
        if (selectedCaptionId === captionId) setSelectedCaptionId(null);
        return null;
      }

      setCaptions((previous) =>
        previous.map((item) =>
          item.id === captionId
            ? {
                ...item,
                text: remainingWords.map((word) => word.text).join(" "),
                words: remainingWords,
              }
            : item
        )
      );
      return null;
    }

    const replacementCount = text.trim().split(/\s+/u).filter(Boolean).length;
    const result = replaceWordTextWithWords(
      caption,
      wordId,
      text,
      createWordIds(captions, replacementCount - 1)
    );
    if (!result.ok) return result.error;
    setCaptions((previous) =>
      previous.map((caption) => {
        return caption.id === captionId ? result.caption : caption;
      })
    );
    return null;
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

  // The <video> `timeupdate` event fires only ~4x per second, so words would appear up to
  // 250 ms late. While playing, poll every frame but re-render only when the playhead crosses
  // a caption or word boundary: reveal timing is frame-accurate without 60 fps re-renders.
  const playbackBoundaries = useMemo(() => {
    const points: number[] = [];
    for (const caption of captions) {
      points.push(caption.start, caption.end);
      for (const word of caption.words) points.push(word.start, word.end);
      if (isWordLayers) {
        // Estimated word times (Roman / Urdu count differs) are boundaries of their own.
        for (const item of keywordTimeline(caption)) points.push(item.start);
        for (const item of urduTimeline(caption, wordsPerPage)) points.push(item.start);
      }
    }
    return points.sort((a, b) => a - b);
  }, [captions, isWordLayers, wordsPerPage]);

  useEffect(() => {
    if (!isPlaying) return;
    const video = videoRef.current;
    if (!video) return;
    const bucketOf = (time: number) => {
      let low = 0;
      let high = playbackBoundaries.length;
      while (low < high) {
        const mid = (low + high) >>> 1;
        if (playbackBoundaries[mid] <= time) low = mid + 1;
        else high = mid;
      }
      return low;
    };
    let lastBucket = bucketOf(video.currentTime);
    let frame = 0;
    const tick = () => {
      const time = video.currentTime;
      const bucket = bucketOf(time);
      if (bucket !== lastBucket) {
        lastBucket = bucket;
        setCurrentTime(time);
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [isPlaying, playbackBoundaries]);

  const activeCaptionChunks = useMemo(() => {
    if (!activeCaption || activeCaption.words.length === 0) return [];
    const alignedUrdu =
      selectedTemplateId === "noun_pop" &&
      activeCaption.enrichedFrom === activeCaption.text
        ? alignCaptionTokensToWords(activeCaption.urduText, activeCaption.words)
        : null;
    const displayWords = alignedUrdu
      ? activeCaption.words.map((word) => ({
          ...word,
          text: alignedUrdu.find((token) => token.wordId === word.id)?.text ?? word.text,
        }))
      : activeCaption.words;
    return chunkTimedWordsByPage(displayWords, wordsPerPage);
  }, [activeCaption, selectedTemplateId, wordsPerPage]);

  const currentDisplayState = useMemo(() => {
    if (!activeCaption || activeCaption.words.length === 0 || activeCaptionChunks.length === 0) {
      return null;
    }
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
    const activeWordId = activeCaption.words[activeWordIndex]?.id;
    const chunkIndex = activeCaptionChunks.findIndex((chunk) =>
      chunk.some((word) => word.id === activeWordId)
    );
    const visibleWords = activeCaptionChunks[Math.max(0, chunkIndex)] ?? [];
    const activeWordIdInChunk = activeCaption.words[activeWordIndex]?.id;

    return { visibleWords, activeWordIdInChunk, chunkIndex, captionId: activeCaption.id };
  }, [activeCaption, activeCaptionChunks, currentTime]);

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

  const handleUpdateSelectedWordStyle = useCallback(
    (updates: Partial<WordStyle>) => {
      if (positionMode !== "word" || !selectedWordId) return;

      setCaptions((previous) =>
        previous.map((caption) => ({
          ...caption,
          words: caption.words.map((word) =>
            word.id === selectedWordId
              ? { ...word, style: { ...word.style, ...updates } }
              : word
          ),
        }))
      );
    },
    [positionMode, selectedWordId]
  );

  const handleResetSelectedWordStyle = useCallback(() => {
    if (positionMode !== "word" || !selectedWordId) return;
    setCaptions((previous) =>
      previous.map((caption) => ({
        ...caption,
        words: caption.words.map((word) =>
          word.id === selectedWordId ? { ...word, style: undefined } : word
        ),
      }))
    );
  }, [positionMode, selectedWordId]);

  const handleDragStart = (
    e: React.MouseEvent,
    wordId?: string,
    target: "group" | "word" | "emphasis" = wordId ? "word" : "group"
  ) => {
    e.stopPropagation();
    setDragTarget(target);
    if (target === "group" && videoDimensions) {
      const frameRect = frameRef.current?.getBoundingClientRect() ?? videoFrame;
      if (frameRect?.width && frameRect.height) {
        const pointer = screenToVideoPx(
          e.clientX,
          e.clientY,
          frameRect,
          videoDimensions.width,
          videoDimensions.height
        );
        const groupPosition =
          enrichedTemplate
            ? activeCaption?.nounPosition ?? enrichedDefaultPosition
            : activeCaption?.position ?? captionPosition;
        const anchor = percentToFramePx(
          groupPosition.x,
          groupPosition.y,
          videoDimensions.width,
          videoDimensions.height
        );
        dragOffsetRef.current = {
          x: pointer.x - anchor.x,
          y: pointer.y - anchor.y,
        };
      }
    } else if (target === "word" && wordId && videoDimensions) {
      const frameRect = frameRef.current?.getBoundingClientRect() ?? videoFrame;
      const placement = currentMotionLayout.result?.placements.find(
        (item) => item.wordId === wordId
      );
      if (frameRect?.width && frameRect.height && placement) {
        const pointer = screenToVideoPx(
          e.clientX,
          e.clientY,
          frameRect,
          videoDimensions.width,
          videoDimensions.height
        );
        dragOffsetRef.current = {
          x: pointer.x - placement.x,
          y: pointer.y - placement.y,
        };
      }
    } else if (target === "emphasis" && isWordLayers && videoDimensions) {
      const frameRect = frameRef.current?.getBoundingClientRect() ?? videoFrame;
      if (frameRect?.width && frameRect.height) {
        const pointer = screenToVideoPx(
          e.clientX,
          e.clientY,
          frameRect,
          videoDimensions.width,
          videoDimensions.height
        );
        dragOffsetRef.current = {
          x: pointer.x - nounPopKeywordPositionPx.x,
          y: pointer.y - nounPopKeywordPositionPx.y,
        };
      }
    } else if (selectedTemplateId === "noun_pop" && videoDimensions) {
      const frameRect = frameRef.current?.getBoundingClientRect() ?? videoFrame;
      const targetRect = e.currentTarget.getBoundingClientRect();
      if (frameRect?.width && frameRect.height && targetRect.width && targetRect.height) {
        const pointer = screenToVideoPx(
          e.clientX,
          e.clientY,
          frameRect,
          videoDimensions.width,
          videoDimensions.height
        );
        const center = screenToVideoPx(
          targetRect.left + targetRect.width / 2,
          targetRect.top + targetRect.height / 2,
          frameRect,
          videoDimensions.width,
          videoDimensions.height
        );
        dragOffsetRef.current = {
          x: pointer.x - center.x,
          y: pointer.y - center.y,
        };
      }
    } else {
      dragOffsetRef.current = { x: 0, y: 0 };
    }
    if (wordId) {
      setSelectedWordId(wordId);
      setCaptions((prev) =>
        prev.map((caption) => {
          if (!activeCaption || caption.id !== activeCaption.id) return caption;
          const targetWord = caption.words.find((w) => w.id === wordId);
          if (targetWord && !targetWord.position) {
            const layoutPosition = currentMotionLayout.result?.placements.find(
              (placement) => placement.wordId === wordId
            );
            const defaultPos =
              layoutPosition && videoDimensions
                ? {
                    x: clampPercent(
                      (layoutPosition.x / videoDimensions.width) * 100
                    ),
                    y: clampPercent(
                      (layoutPosition.y / videoDimensions.height) * 100
                    ),
                  }
                : caption.position ?? captionPosition;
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
    if (!isDraggingCaption || !videoFrame || !videoDimensions || !activeCaption) return;
    const rect = frameRef.current?.getBoundingClientRect() ?? videoFrame;
    if (!rect.width || !rect.height) return;

    const rawPosition = screenToVideoPx(
      e.clientX,
      e.clientY,
      rect,
      videoDimensions.width,
      videoDimensions.height
    );

    let x = clampPercent(
      Number(
        (((rawPosition.x - dragOffsetRef.current.x) / videoDimensions.width) * 100).toFixed(2)
      )
    );
    let y = clampPercent(
      Number(
        (((rawPosition.y - dragOffsetRef.current.y) / videoDimensions.height) * 100).toFixed(2)
      )
    );
    if (
      dragTarget === "group" &&
      currentMotionLayout.result &&
      videoDimensions
    ) {
      const targetAnchor = {
        x: ((rawPosition.x - dragOffsetRef.current.x) / videoDimensions.width) * 100,
        y: ((rawPosition.y - dragOffsetRef.current.y) / videoDimensions.height) * 100,
      };
      const currentPosition =
        enrichedTemplate
          ? activeCaption.nounPosition ?? enrichedDefaultPosition
          : activeCaption.position ?? captionPosition;
      const currentAnchor = percentToFramePx(
        currentPosition.x,
        currentPosition.y,
        videoDimensions.width,
        videoDimensions.height
      );
      const safeAnchor = clampMotionAnchorToSafeArea(
        currentMotionLayout.result.placements,
        currentMotionLayout.metrics,
        videoDimensions.width,
        videoDimensions.height,
        currentAnchor,
        {
          x: (targetAnchor.x / 100) * videoDimensions.width,
          y: (targetAnchor.y / 100) * videoDimensions.height,
        },
        motionLayoutParameters.safeInsetRatio
      );
      x = clampPercent((safeAnchor.x / videoDimensions.width) * 100);
      y = clampPercent((safeAnchor.y / videoDimensions.height) * 100);
    } else if (
      dragTarget === "word" &&
      currentMotionLayout.result &&
      videoDimensions &&
      selectedWordId
    ) {
      const placement = currentMotionLayout.result.placements.find(
        (item) => item.wordId === selectedWordId
      );
      const word = currentMotionLayout.metrics.find(
        (item) => item.id === selectedWordId
      );
      if (placement && word) {
        const safePosition = clampMotionWordToSafeArea(
          placement,
          word,
          videoDimensions.width,
          videoDimensions.height,
          {
            x: rawPosition.x - dragOffsetRef.current.x,
            y: rawPosition.y - dragOffsetRef.current.y,
          },
          motionLayoutParameters.safeInsetRatio
        );
        x = clampPercent((safePosition.x / videoDimensions.width) * 100);
        y = clampPercent((safePosition.y / videoDimensions.height) * 100);
      }
    }

    setCaptions((items) =>
      items.map((caption) => {
        if (caption.id !== activeCaption.id) return caption;
        if (dragTarget === "emphasis") {
          return { ...caption, emphasisPosition: { x, y } };
        }
        if (dragTarget === "word" && selectedWordId) {
          return {
            ...caption,
            words: caption.words.map((word) =>
              word.id === selectedWordId ? { ...word, position: { x, y } } : word
            ),
          };
        }
        if (enrichedTemplate) {
          const previous = caption.nounPosition ?? enrichedDefaultPosition;
          const deltaX = x - previous.x;
          const deltaY = y - previous.y;
          return {
            ...caption,
            nounPosition: { x, y },
            emphasisPosition: caption.emphasisPosition
              ? {
                  x: clampPercent(caption.emphasisPosition.x + deltaX),
                  y: clampPercent(caption.emphasisPosition.y + deltaY),
                }
              : undefined,
            words: caption.words.map((word) =>
              word.position
                ? {
                    ...word,
                    position: {
                      x: clampPercent(word.position.x + deltaX),
                      y: clampPercent(word.position.y + deltaY),
                    },
                  }
                : word
            ),
          };
        }
        const previous = caption.position ?? captionPosition;
        const deltaX = x - previous.x;
        const deltaY = y - previous.y;
        return {
          ...caption,
          position: { x, y },
          words: caption.words.map((word) =>
            word.position
              ? {
                  ...word,
                  position: {
                    x: clampPercent(word.position.x + deltaX),
                    y: clampPercent(word.position.y + deltaY),
                  },
                }
              : word
          ),
        };
      })
    );
  };

  const handleDragEnd = () => {
    setIsDraggingCaption(false);
    setDragTarget("group");
  };

  const handleCustomFontsReadyChange = useCallback(
    (ready: boolean, error: string | null) => {
      if (!selectedFontId && !wordFontAssetIdsKey) {
        setCustomFontsReady(true);
        setCustomFontLoadError(null);
        return;
      }
      setCustomFontsReady(ready);
      setCustomFontLoadError(error);
    },
    [selectedFontId, wordFontAssetIdsKey]
  );

  const handleCustomFontSelect = useCallback(
    (font: FontAsset | null) => {
      if (positionMode === "word" && selectedWordId) {
        handleUpdateSelectedWordStyle(
          font
            ? { fontFamily: font.family_name, fontAssetId: font.id }
            : { fontFamily: undefined, fontAssetId: undefined }
        );
        return;
      }
      setSelectedFont(font);
      setSelectedFontId(font?.id ?? null);
      if (font) {
        setFontFamily(font.family_name);
      } else if (selectedFontId) {
        // The uploaded font's name means nothing once the font is deselected.
        setFontFamily("sans-serif");
      }
    },
    [handleUpdateSelectedWordStyle, positionMode, selectedFontId, selectedWordId]
  );

  const handleFontFamilyChange = (value: string) => {
    if (positionMode === "word" && selectedWordId) {
      handleUpdateSelectedWordStyle({ fontFamily: value, fontAssetId: undefined });
      return;
    }
    handleCustomFontSelect(null);
    setFontFamily(value);
  };

  /**
   * Starts the file download inside a hidden frame. Clicking a link to another domain counts
   * as leaving the page: with unsaved edits the browser asked "Leave site?", and "Cancel"
   * also cancelled the download. The server's response header sets the file name.
   */
  const startDownload = (url: string) => {
    const frame = document.createElement("iframe");
    frame.hidden = true;
    frame.title = "Video download";
    frame.src = url;
    document.body.appendChild(frame);
    window.setTimeout(() => frame.remove(), 120_000);
  };

  const handleExport = async (exportSettings: ExportSettings) => {
    setLastExportSettings(exportSettings);
    // Store pending edits first, so nothing is lost if the page is closed after the export.
    retrySegmentSave();
    if (!videoId || captions.length === 0) {
      setExportState({ status: "error", progress: 0, error: "Add or load captions before exporting." });
      return;
    }
    if (!enrichmentReady) {
      setExportState({
        status: "error",
        progress: 0,
        error: `${enrichedTemplate?.name ?? "Caption"} enrichment is incomplete. Retry enrichment before exporting.`,
      });
      return;
    }

    setExportState({ status: "processing", progress: 0, stage: "preparing" });
    try {
      if (!videoDimensions || !previewFontsReady || !customFontsReady) {
        throw new Error(
          previewFontError ||
            customFontLoadError ||
            "Wait for all caption fonts to finish loading before exporting."
        );
      }
      const activeVideoWidth = videoRef.current?.videoWidth || 1080;
      const activeVideoHeight = videoRef.current?.videoHeight || 1920;
      const measureContext = document.createElement("canvas").getContext("2d");
      if (!measureContext) {
        throw new Error("Caption layout could not measure text in this browser.");
      }
      const exportPlacements = new Map<
        string,
        MotionPlacement & { width: number; height: number }
      >();
      // Word Layers draws whole lines by their own rules, so it has no per-word placements.
      for (const caption of isWordLayers ? [] : captions) {
        const alignedUrdu =
          selectedTemplateId === "noun_pop" &&
          caption.enrichedFrom === caption.text
            ? alignCaptionTokensToWords(caption.urduText, caption.words)
            : null;
        const displayWords = alignedUrdu
          ? caption.words.map((word) => ({
              ...word,
              text: alignedUrdu.find((token) => token.wordId === word.id)?.text ?? word.text,
            }))
          : caption.words;
        const captionDirectionForLayout =
          selectedTemplateId === "noun_pop" &&
          displayWords.some((word) => /\p{Script=Arabic}/u.test(word.text))
            ? "rtl"
            : selectedTemplateId === "noun_pop"
              ? "ltr"
              : captionDirection;
        const anchorPosition =
          enrichedTemplate
            ? caption.nounPosition ?? enrichedDefaultPosition
            : caption.position ?? captionPosition;
        const anchor = percentToFramePx(
          anchorPosition.x,
          anchorPosition.y,
          videoDimensions.width,
          videoDimensions.height
        );
        for (const chunk of chunkTimedWordsByPage(displayWords, wordsPerPage)) {
          const lineIndexById = new Map(
            chunkCaptionWordsIntoLines(
              chunk,
              wordsPerLine,
              captionDirectionForLayout
            ).flatMap((line, lineIndex) =>
              line.map((word) => [word.id, lineIndex] as const)
            )
          );
          const metrics = chunk.map((word, index) => {
            const font = resolveWordVisual(word, index, chunk.length, false);
            const displayedText =
              textCase === "uppercase"
                ? word.text.toLocaleUpperCase()
                : textCase === "lowercase"
                  ? word.text.toLocaleLowerCase()
                  : word.text;
            measureContext.font = `${font.fontWeight} ${font.fontSize}px "${font.fontFamily}"`;
            measureContext.direction = captionDirectionForLayout;
            const measured = measureContext.measureText(displayedText);
            const outline = selectedTemplateId === "noun_pop"
              ? outlineWidth > 0
                ? outlineWidth * frameScale
                : font.fontSize * nounPopTemplate.urdu_outline_width_height_ratio
              : outlineWidth * (metallicEffect ? 1 : frameScale);
            return {
              id: word.id,
              width:
                measured.width +
                Math.max(0, displayedText.length - 1) * previewLetterSpacing +
                outline * 2,
              height:
                Math.max(
                  font.fontSize,
                  measured.actualBoundingBoxAscent + measured.actualBoundingBoxDescent
                ) +
                outline * 2,
              fontSize: font.fontSize,
              visualScale: font.scale,
              lineIndex: lineIndexById.get(word.id),
              ...(word.position && {
                manualPosition: percentToFramePx(
                  word.position.x,
                  word.position.y,
                  videoDimensions.width,
                  videoDimensions.height
                ),
              }),
            };
          });
          const result = computeMotionLayout(motionLayout, metrics, {
            frameWidth: videoDimensions.width,
            frameHeight: videoDimensions.height,
            direction: captionDirectionForLayout,
            align: textAlign,
            wordsPerLine,
            anchorX: anchor.x,
            anchorY: anchor.y,
            seed: motionSeed,
            ...motionLayoutParameters,
            lineHeight,
          });
          const metricById = new Map(metrics.map((metric) => [metric.id, metric]));
          result.placements.forEach((placement) => {
            const metric = metricById.get(placement.wordId);
            if (!metric) {
              throw new Error("Caption layout omitted a measured word.");
            }
            exportPlacements.set(`${caption.id}:${placement.wordId}`, {
              ...placement,
              width: metric.width * metric.visualScale * placement.scale,
              height: metric.height * metric.visualScale * placement.scale,
            });
          });
        }
      }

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
              roman_text: caption.romanText?.trim() || null,
              urdu_text: caption.urduText,
              emphasis: caption.emphasis,
              enriched_from: caption.enrichedFrom,
              emphasis_source: caption.emphasisSource,
              emphasis_removed: caption.emphasisRemoved ?? false,
              emphasis_anchor_word_id: caption.emphasisAnchorWordId,
              emphasis_anchor_time: caption.emphasisAnchorTime,
              position_x: caption.position?.x ?? captionPosition.x,
              position_y: caption.position?.y ?? captionPosition.y,
              noun_position_x:
                caption.nounPosition?.x ?? enrichedDefaultPosition.x,
              noun_position_y:
                caption.nounPosition?.y ?? enrichedDefaultPosition.y,
              emphasis_position_x: caption.emphasisPosition?.x,
              emphasis_position_y: caption.emphasisPosition?.y,
              words: caption.words.map((word) => ({
                id: word.id,
                word: word.text,
                start: word.start,
                end: word.end,
                line_break_before: word.lineBreakBefore ?? false,
                line_break_after: word.lineBreakAfter ?? false,
                position_x: word.position?.x,
                position_y: word.position?.y,
                font_family: word.style?.fontFamily,
                font_weight: word.style?.fontWeight,
                text_size: word.style?.textSize,
                color: word.style?.color,
                font_asset_id: word.style?.fontAssetId,
                layout_x_px: exportPlacements.get(`${caption.id}:${word.id}`)?.x,
                layout_y_px: exportPlacements.get(`${caption.id}:${word.id}`)?.y,
                layout_rotation: exportPlacements.get(`${caption.id}:${word.id}`)?.rotation,
                layout_scale: exportPlacements.get(`${caption.id}:${word.id}`)?.scale,
                layout_width_px: exportPlacements.get(`${caption.id}:${word.id}`)?.width,
                layout_height_px: exportPlacements.get(`${caption.id}:${word.id}`)?.height,
              })),
            })),
            style: {
              caption_direction:
                enrichedTemplate ? "auto" : captionDirection,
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
              metallic_effect: metallicEffect,
              caption_position_x: captionPosition.x,
              caption_position_y: captionPosition.y,
              active_transition: activeTransition,
              motion_layout: motionLayout,
              motion_seed: motionSeed,
              motion_safe_inset_ratio: motionLayoutParameters.safeInsetRatio,
              motion_word_gap_em: motionLayoutParameters.wordGapEm,
            },
            export_settings: exportSettings,
          }),
        }
      );
      if (!exportResult.export_url) {
        throw new Error("The backend did not return a captioned video.");
      }
      startDownload(exportResult.export_url);
      setExportState({
        status: "done",
        progress: 100,
        url: exportResult.export_url,
      });
    } catch (error) {
      // fetch() throws a TypeError when the server restarts or the connection drops.
      const message =
        error instanceof TypeError
          ? "The server did not respond. Try again, or choose a lower quality."
          : error instanceof Error && error.message
            ? error.message
            : "Captioned video export failed.";
      setExportState((previous) => ({
        status: "error",
        progress: previous.progress,
        error: message,
      }));
    }
  };

  const applyTemplateStyle = (style: Partial<TemplateStyle>) => {
    if (style.fontFamily && !selectedFontId) setFontFamily(style.fontFamily);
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
    if (style.metallicEffect !== undefined) setMetallicEffect(style.metallicEffect);
    const nextWordsPerPage = style.wordsPerPage ?? wordsPerPage;
    if (style.wordsPerPage !== undefined) setWordsPerPage(style.wordsPerPage);
    if (style.wordsPerLine !== undefined) {
      setLinesPerScreen(linesForWordsPerLine(nextWordsPerPage, style.wordsPerLine));
    }
    if (style.wordLayout) setWordLayout(style.wordLayout);
    if (style.positionY !== undefined) {
      setCaptionPosition((position) => ({ ...position, y: style.positionY as number }));
    }
    if (style.activeTransition) setActiveTransition(style.activeTransition);
  };

  const handleTemplateSelection = async (templateId: string | null): Promise<boolean> => {
    if (!videoId || templateBusy) return false;
    setTemplateBusy(true);
    setTemplateError(null);
    try {
      const status = await apiFetch<CaptionTemplateStatus>(
        `/api/videos/${videoId}/caption-template`,
        {
          method: "PUT",
          body: JSON.stringify({ template_id: templateId }),
        }
      );
      setTemplateStatus(status);
      if (status.status === "failed") setTemplateError(status.error || "Caption enrichment failed.");
      return true;
    } catch (error) {
      setTemplateError(error instanceof ApiError ? error.message : "Template selection failed.");
      return false;
    } finally {
      setTemplateBusy(false);
    }
  };

  const handleEnrichmentRetry = () => {
    void handleTemplateSelection(selectedTemplateId);
  };

  const updateActiveNounPopCaption = (
    updates: { urduText: string } | { romanText: string } | { emphasis: string | null }
  ) => {
    if (!activeCaption) return;
    if ("urduText" in updates) {
      setCaptions((previous) =>
        previous.map((caption) =>
          caption.id === activeCaption.id
            ? {
                ...caption,
                urduText: updates.urduText,
                enrichedFrom: caption.text,
              }
            : caption
        )
      );
      return;
    }

    if ("romanText" in updates) {
      setCaptions((previous) =>
        previous.map((caption) =>
          caption.id === activeCaption.id
            ? { ...caption, romanText: updates.romanText }
            : caption
        )
      );
      return;
    }

    const emphasis = updates.emphasis?.trim() || null;
    const resolvedAutoAnchor = resolveEmphasisEditAnchorWordId(
      activeCaption.emphasisAnchorWordId,
      activeCaption.emphasis,
      activeCaption.romanText,
      activeCaption.words
    );
    const fallbackAnchor = currentDisplayState?.visibleWords[0]?.id ?? null;
    const anchorWordId = resolvedAutoAnchor ?? fallbackAnchor;
    const anchorWord = activeCaption.words.find((word) => word.id === anchorWordId);
    setCaptions((previous) =>
      previous.map((caption) =>
        caption.id === activeCaption.id
          ? {
              ...caption,
              emphasis,
              emphasisSource: "user",
              emphasisRemoved: emphasis === null,
              emphasisAnchorWordId: anchorWordId,
              emphasisAnchorTime:
                anchorWord?.start ?? activeCaption.emphasisAnchorTime ?? null,
            }
          : caption
      )
    );
  };

  const effectiveFontFamily = selectedFont?.family_name || fontFamily;
  const nounPopTemplate = NOUN_POP_TEMPLATE;
  const layeredTemplate = isWordLayers ? WORD_LAYERS_TEMPLATE : NOUN_POP_TEMPLATE;
  const isNounPop = selectedTemplateId === "noun_pop";
  const nounPopScale = textSize / nounPopTemplate.default_text_size;
  const nounPopUrduFontSize = videoDimensions
    ? videoDimensions.height * nounPopTemplate.urdu_font_size_height_ratio * nounPopScale
    : textSize;
  const nounPopGroupPosition = activeCaption?.nounPosition ?? enrichedDefaultPosition;

  const groupDisplayPosition = enrichedTemplate
    ? nounPopGroupPosition
    : activeCaption?.position ?? captionPosition;
  const groupPositionPx = videoDimensions
    ? percentToFramePx(
        groupDisplayPosition.x,
        groupDisplayPosition.y,
        videoDimensions.width,
        videoDimensions.height
      )
    : { x: 0, y: 0 };
  const groupAnchorX = groupPositionPx.x;
  const groupAnchorY = groupPositionPx.y;
  const nounPopKeywordPositionPx = videoDimensions
    ? percentToFramePx(
        clampPercent(
          activeCaption?.emphasisPosition?.x ??
            nounPopGroupPosition.x +
              layeredTemplate.keyword_position_x_percent -
              layeredTemplate.urdu_position_x_percent
        ),
        clampPercent(
          activeCaption?.emphasisPosition?.y ??
            nounPopGroupPosition.y +
              layeredTemplate.keyword_position_y_percent -
              layeredTemplate.urdu_position_y_percent
        ),
        videoDimensions.width,
        videoDimensions.height
      )
    : { x: 0, y: 0 };

  const frameScale = videoDimensions ? layoutScale(videoDimensions.height) : 1;
  const previewFontSize = videoDimensions
    ? referenceFontSizeToVideoPx(textSize, videoDimensions.height)
    : textSize;
  const resolvedNounPopAnchor =
    activeCaption?.emphasisAnchorWordId ??
    (activeCaption
      ? resolveAutoEmphasisAnchorWordId(
          activeCaption.emphasis,
          activeCaption.romanText,
          activeCaption.words
        )
      : null);
  const nounPopAnchorWordId =
    activeCaption?.words.some((word) => word.id === resolvedNounPopAnchor)
      ? resolvedNounPopAnchor
      : null;
  const nounPopEmphasis =
    isNounPop &&
    activeCaption?.emphasis &&
    !activeCaption.emphasisRemoved &&
    currentDisplayState &&
    emphasisAnchorIsInChunk(
      nounPopAnchorWordId,
      currentDisplayState.visibleWords,
      activeCaption.emphasisAnchorTime
    )
      ? activeCaption.emphasis
      : null;
  const nounPopKeywordFontFamily = nounPopEmphasis
    ? emphasisFontFamily(nounPopEmphasis)
    : nounPopTemplate.keyword_font_family;
  const nounPopKeywordSize = videoDimensions
    ? videoDimensions.height *
      nounPopTemplate.keyword_font_size_height_ratio *
      nounPopScale
    : 0;
  const previewLetterSpacing = letterSpacing * frameScale;
  // Background box: the export paints it as a libass box (no glyph outline), so the preview
  // does the same instead of drawing a stroke.
  const captionHasBox = !isNounPop && !metallicEffect && backgroundOpacity > 0;
  const captionBoxPadding = BOX_PADDING_EM * textSize * frameScale;
  // Same family the export draws with (RTL + font without Urdu letters -> Noto Sans Arabic).
  const previewFontFamily = resolveCaptionFontFamily(
    effectiveFontFamily,
    captionDirection,
    Boolean(selectedFontId)
  );
  // The font actually drawn, so Urdu captions show an Urdu font even when the applied
  // template asks for a font without Urdu letters.
  const pickerWordStyle = positionMode === "word" ? selectedVisibleWord?.style : undefined;
  const fontPickerValue =
    pickerWordStyle?.fontFamily && selectedVisibleWord
      ? resolveWordFontFamily(
          pickerWordStyle.fontFamily,
          selectedVisibleWord.text,
          Boolean(pickerWordStyle.fontAssetId)
        )
      : previewFontFamily;
  const previewDirection: "ltr" | "rtl" =
    isNounPop &&
    currentDisplayState?.visibleWords.some((word) => /\p{Script=Arabic}/u.test(word.text))
      ? "rtl"
      : isNounPop
        ? "ltr"
        : captionDirection;
  const previewFontRequirements = useMemo(() => {
    const required = new Map<string, { family: string; weight: number; custom: boolean }>();
    const add = (family: string, weight: number, custom: boolean) => {
      const name = primaryFontFaceName(family);
      required.set(`${name}:${weight}`, { family: name, weight, custom });
    };
    add(previewFontFamily, fontWeight, Boolean(selectedFontId));
    captions.forEach((caption) =>
      caption.words.forEach((word) => {
        add(
          word.style?.fontFamily
            ? resolveWordFontFamily(
                word.style.fontFamily,
                word.text,
                Boolean(word.style.fontAssetId)
              )
            : previewFontFamily,
          word.style?.fontWeight || fontWeight,
          // Words without their own font use the caption font, which may be an uploaded one.
          Boolean(word.style?.fontFamily ? word.style.fontAssetId : selectedFontId)
        );
      })
    );
    if (selectedTemplateId === "noun_pop") {
      add(NOUN_POP_TEMPLATE.keyword_font_family, NOUN_POP_TEMPLATE.keyword_font_weight, false);
      add(NOUN_POP_TEMPLATE.urdu_font_family, NOUN_POP_TEMPLATE.urdu_font_weight, false);
      captions.forEach((caption) => {
        if (caption.emphasis && !caption.emphasisRemoved) {
          const family = emphasisFontFamily(caption.emphasis);
          add(family, NOUN_POP_TEMPLATE.keyword_font_weight, false);
        }
      });
    }
    if (selectedTemplateId === "word_layers") {
      add(WORD_LAYERS_TEMPLATE.keyword_font_family, WORD_LAYERS_TEMPLATE.keyword_font_weight, false);
      add(WORD_LAYERS_TEMPLATE.urdu_font_family, WORD_LAYERS_TEMPLATE.urdu_font_weight, false);
    }
    return Array.from(required.values());
  }, [
    captions,
    fontWeight,
    previewFontFamily,
    selectedFontId,
    selectedTemplateId,
  ]);
  const previewFontKey = JSON.stringify(previewFontRequirements);
  const previewFontsReady = loadedPreviewFontKey === previewFontKey;
  const previewFontError =
    previewFontFailure?.key === previewFontKey ? previewFontFailure.message : null;
  const nounPopKeywordScaleX = (() => {
    if (!nounPopEmphasis || !videoDimensions) return 0;
    if (!previewFontsReady) return 1;
    if (typeof document === "undefined") return 1;
    const context = document.createElement("canvas").getContext("2d");
    if (!context) return 1;
    context.font = `${NOUN_POP_TEMPLATE.keyword_font_weight} ${nounPopKeywordSize}px "${nounPopKeywordFontFamily}"`;
    const maxWidth = videoDimensions.width * NOUN_POP_TEMPLATE.max_width_ratio;
    return wrapAndFitText(
      nounPopEmphasis.toUpperCase(),
      maxWidth,
      (line) => context.measureText(line).width
    )[0]?.scaleX ?? 1;
  })();
  useEffect(() => {
    let cancelled = false;
    if (!customFontsReady) {
      return () => {
        cancelled = true;
      };
    }
    void (async () => {
      try {
        for (const requirement of previewFontRequirements) {
          const font = `${requirement.weight} 16px "${requirement.family}"`;
          const loadedFaces = await document.fonts.load(font);
          if (
            (PACKAGED_CAPTION_FONTS.has(requirement.family) || requirement.custom) &&
            loadedFaces.length === 0
          ) {
            throw new Error(`Caption font "${requirement.family}" is unavailable.`);
          }
          if (
            SYSTEM_CAPTION_FONTS.has(requirement.family) &&
            !document.fonts.check(font)
          ) {
            throw new Error(`Caption font "${requirement.family}" is unavailable.`);
          }
          if (
            !PACKAGED_CAPTION_FONTS.has(requirement.family) &&
            !SYSTEM_CAPTION_FONTS.has(requirement.family) &&
            !requirement.custom
          ) {
            throw new Error(`Caption font "${requirement.family}" is not registered.`);
          }
        }
        await document.fonts.ready;
        if (!cancelled) {
          setLoadedPreviewFontKey(previewFontKey);
          setPreviewFontFailure((current) =>
            current?.key === previewFontKey ? null : current
          );
        }
      } catch (error) {
        if (!cancelled) {
          setPreviewFontFailure({
            key: previewFontKey,
            message: error instanceof Error ? error.message : "Caption fonts could not be loaded.",
          });
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [customFontsReady, previewFontKey, previewFontRequirements]);
  const resolveWordVisual = (
    word: WordItem,
    wordIndex: number,
    wordCount: number,
    isActive: boolean
  ) =>
    resolveCaptionWordVisual(word, wordIndex, wordCount, isActive, {
      isNounPop,
      videoHeight: videoDimensions?.height ?? null,
      fontFamily: previewFontFamily,
      fontWeight,
      previewFontSize,
      frameScale,
      nounPopFontFamily: nounPopTemplate.urdu_font_family,
      nounPopFontSizeRatio: nounPopTemplate.urdu_font_size_height_ratio,
      nounPopDefaultSize: nounPopTemplate.default_text_size,
      nounPopScale,
      nounPopUrduFontSize,
      wordLayout,
      primaryColor,
      emphasisColor,
    });
  const currentChunkWords = currentDisplayState?.visibleWords ?? EMPTY_WORD_ITEMS;
  const currentMotionLayout: MotionPreviewState = (() => {
    if (
      isWordLayers ||
      !videoDimensions ||
      currentChunkWords.length === 0 ||
      !previewFontsReady ||
      !customFontsReady
    ) {
      return { result: null, metrics: [], error: null };
    }

    const context = document.createElement("canvas").getContext("2d");
    if (!context) {
      return {
        result: null,
        metrics: [],
        error: "Caption layout could not measure text in this browser.",
      };
    }
    try {
      const lineIndexById = new Map(
        chunkCaptionWordsIntoLines(
          currentChunkWords,
          wordsPerLine,
          previewDirection
        ).flatMap((line, lineIndex) =>
          line.map((word) => [word.id, lineIndex] as const)
        )
      );
      const visualOptions: WordVisualOptions = {
        isNounPop,
        videoHeight: videoDimensions.height,
        fontFamily: previewFontFamily,
        fontWeight,
        previewFontSize,
        frameScale,
        nounPopFontFamily: nounPopTemplate.urdu_font_family,
        nounPopFontSizeRatio: nounPopTemplate.urdu_font_size_height_ratio,
        nounPopDefaultSize: nounPopTemplate.default_text_size,
        nounPopScale,
        nounPopUrduFontSize,
        wordLayout,
        primaryColor,
        emphasisColor,
      };
      const metrics = currentChunkWords.map((word, index) => {
        const font = resolveCaptionWordVisual(
          word,
          index,
          currentChunkWords.length,
          false,
          visualOptions
        );
        context.font = `${font.fontWeight} ${font.fontSize}px "${font.fontFamily}"`;
        context.direction = previewDirection;
        const displayedText =
          textCase === "uppercase"
            ? word.text.toLocaleUpperCase()
            : textCase === "lowercase"
              ? word.text.toLocaleLowerCase()
              : word.text;
        const measured = context.measureText(displayedText);
        const outline = isNounPop
          ? outlineWidth > 0
            ? outlineWidth * frameScale
            : font.fontSize * nounPopTemplate.urdu_outline_width_height_ratio
          : outlineWidth * (metallicEffect ? 1 : frameScale);
        const width =
          measured.width +
          Math.max(0, displayedText.length - 1) * previewLetterSpacing +
          outline * 2;
        const height =
          Math.max(
            font.fontSize,
            measured.actualBoundingBoxAscent + measured.actualBoundingBoxDescent
          ) +
          outline * 2;
        return {
          id: word.id,
          width: Math.max(1, width),
          height: Math.max(1, height),
          fontSize: font.fontSize,
          visualScale: font.scale,
          lineIndex: lineIndexById.get(word.id),
          ...(word.position && {
            manualPosition: percentToFramePx(
              word.position.x,
              word.position.y,
              videoDimensions.width,
              videoDimensions.height
            ),
          }),
        };
      });
      const result = computeMotionLayout(motionLayout, metrics, {
        frameWidth: videoDimensions.width,
        frameHeight: videoDimensions.height,
        direction: previewDirection,
        align: textAlign,
        wordsPerLine,
        anchorX: groupAnchorX,
        anchorY: groupAnchorY,
        seed: motionSeed,
        ...motionLayoutParameters,
        lineHeight,
      });
      return { result, metrics, error: null };
    } catch (error) {
      return {
        result: null,
        metrics: [],
        error: error instanceof Error ? error.message : "Caption layout could not be calculated.",
      };
    }
  })();
  const hasManualMotionPositions = captions.some((caption) =>
    caption.words.some((word) => Boolean(word.position))
  );
  const resetMotionPositions = useCallback(() => {
    setCaptions((previous) =>
      previous.map((caption) => ({
        ...caption,
        words: caption.words.map((word) => ({ ...word, position: undefined })),
      }))
    );
    savedPositionsRef.current = new Map(
      Array.from(savedPositionsRef.current.entries()).filter(([key]) => !key.startsWith("word:"))
    );
  }, []);

  const fullscreenControlsHidden = isFullscreen && isPlaying && !showFullscreenControls;

  return (
    <div
      className="fixed inset-0 z-[100] sk-root flex flex-col gap-1.5 p-1.5 h-screen text-sm overflow-hidden select-none"
      onClick={() => {
        setShowMoreMenu(false);
        setShowHelp(false);
      }}
      onMouseMove={handleDragMove}
      onMouseUp={handleDragEnd}
      onMouseLeave={handleDragEnd}
    >
      {/* 1. TOP HEADER */}
      <header className="sk-panel relative h-[44px] flex items-center justify-between px-3 shrink-0 z-20">
        <div className="flex items-center gap-3">
          <button
            onClick={() => router.push("/dashboard")}
            className="sk-btn h-[30px] px-3.5 text-[13px]"
          >
            <span>&larr;</span> Back
          </button>
          <div className="relative group">
            <button
              onClick={(e) => {
                e.stopPropagation();
                setShowHelp(!showHelp);
              }}
              className="sk-round w-[26px] h-[26px] font-serif italic font-bold"
            >
              i
            </button>
            {showHelp && (
              <div className="absolute top-full left-0 sk-panel mt-2 text-xs p-3 w-64 z-50">
                Edit your captions here. Customize their appearance using the right panel, or drag the text directly in the preview to reposition it.
              </div>
            )}
          </div>
        </div>

        <div className="flex items-center gap-4">
          <div
            className={`sk-well flex items-center gap-2 h-[30px] px-3.5 text-[13px] font-semibold ${
              exportState.status === "error" ? "text-red-300" : "text-green-300"
            }`}
          >
            <span
              className={`sk-led ${exportState.status === "error" ? "sk-led-error" : ""} ${
                exportState.status === "processing" ? "animate-pulse" : ""
              }`}
            />
            {exportState.status === "processing"
              ? `Exporting ${exportState.progress}%`
              : exportState.status === "error"
              ? "Export stopped"
              : "Transcription ready"}
          </div>
          <button
            onClick={() => {
              // A running export is shown again; a finished one makes room for a new export.
              if (exportState.status !== "processing") {
                setExportState({ status: "idle", progress: 0 });
              }
              setIsExportDialogOpen(true);
            }}
            disabled={
              exportState.status !== "processing" &&
              !enrichmentReady
            }
            className="sk-btn sk-btn-on h-[30px] px-4 text-[13px] font-bold"
          >
            {exportState.status === "processing" ? "View Export" : "Export Video"}
          </button>
          <div className="relative">
            <button
              onClick={(e) => {
                e.stopPropagation();
                setShowMoreMenu(!showMoreMenu);
              }}
              className="sk-btn w-9 h-[30px]"
            >
              <span className="tracking-widest leading-none mb-1">...</span>
            </button>
            {showMoreMenu && (
              <div className="absolute top-full right-0 sk-panel mt-2 flex flex-col gap-1 p-1.5 w-32 z-50 text-xs">
                <button className="sk-btn w-full py-1.5">Settings</button>
                <button className="sk-btn w-full py-1.5">Shortcuts</button>
              </div>
            )}
          </div>
        </div>
        {isExportDialogOpen && (
          <ExportVideoDialog
            disabled={!enrichmentReady}
            status={exportState.status}
            stage={exportState.stage ?? "preparing"}
            progress={exportState.progress}
            secondsLeft={exportState.secondsLeft ?? null}
            error={exportState.error}
            exportedUrl={exportState.url}
            initialSettings={lastExportSettings}
            previewRef={previewContainerRef}
            previewAspectRatio={
              videoDimensions ? videoDimensions.width / videoDimensions.height : 9 / 16
            }
            isPlaying={isPlaying}
            currentTime={currentTime}
            duration={duration}
            onTogglePlay={togglePlay}
            onPausePreview={() => videoRef.current?.pause()}
            onDownload={() => {
              if (exportState.url) startDownload(exportState.url);
            }}
            onChangeSettings={() => setExportState({ status: "idle", progress: 0 })}
            onClose={() => setIsExportDialogOpen(false)}
            onExport={handleExport}
          />
        )}
      </header>

      {/* 2. MAIN WORKSPACE */}
      <div className="flex-1 min-h-0 flex gap-1.5">
        {/* --- LEFT SIDEBAR: Captions Panel --- */}
        <CaptionSidebar
          captions={captions}
          currentTime={currentTime}
          selectedCaptionId={selectedCaptionId}
          captionDirection={captionDirection}
          inheritedWordStyle={{ color: primaryColor, fontWeight, textSize }}
          showCaptionTools={showCaptionTools}
          wordsPerPage={wordsPerPage}
          linesPerScreen={linesPerScreen}
          linesApplyToLayout={motionLayoutUsesLines(motionLayout)}
          motionLayoutLabel={getMotionLayout(motionLayout).label}
          onUseLineLayout={() => setMotionLayout("line")}
          onToggleTools={() => setShowCaptionTools((prev) => !prev)}
          onCloseTools={() => setShowCaptionTools(false)}
          onWordsPerPageChange={handleWordsPerPageChange}
          onLinesPerScreenChange={(value) => {
            setLinesPerScreen(resolveLinesPerScreen(wordsPerPage, value));
            // Stack, Steps, Circle ... ignore the line count, so picking one switches to Line.
            if (!motionLayoutUsesLines(motionLayout)) setMotionLayout("line");
          }}
          onJumpToTime={jumpToTime}
          onSelectCaption={setSelectedCaptionId}
          onSplitCaption={handleSplitCaption}
          onMergeCaption={handleMergeCaption}
          onInsertWords={handleInsertWords}
          onEditWord={handleEditWord}
          onUpdateWordStyle={handleUpdateWordStyle}
          onResetWordStyle={handleResetWordStyle}
        />
        {/* --- CENTER AREA: Video Preview & Video Controls --- */}
        <div
          ref={previewAreaRef}
          onMouseMove={isFullscreen ? revealFullscreenControls : undefined}
          onClick={isFullscreen ? revealFullscreenControls : undefined}
          onKeyDown={isFullscreen ? revealFullscreenControls : undefined}
          className={`flex-1 min-w-0 flex flex-col items-center justify-center relative overflow-hidden ${
            isFullscreen ? "bg-black p-0" : "sk-panel px-2 pt-2 pb-1.5"
          } ${fullscreenControlsHidden ? "cursor-none" : ""}`}
        >
          {/* Monitor bezel around the preview; plain wrapper in full screen. */}
          <div className={`flex w-full flex-1 min-h-0 ${isFullscreen ? "" : "sk-monitor"}`}>
          <div
            ref={previewContainerRef}
            className={`relative w-full overflow-hidden flex items-center justify-center ${
              isFullscreen ? "bg-black" : "sk-screen"
            }`}
          >
            {videoSrc ? (
              <video
                ref={videoRef}
                crossOrigin="anonymous"
                src={videoSrc}
                className="absolute inset-0 w-full h-full object-contain"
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
            <div
              className={`absolute top-3 left-1/2 -translate-x-1/2 bg-black/60 border border-white/10 px-3 py-1 rounded-full text-[10px] text-gray-300 pointer-events-none z-20 ${
                isFullscreen || isExportPreview ? "hidden" : ""
              }`}
            >
              Drag text to move ({positionMode === "group" ? "Group Mode" : "Word Mode"})
            </div>
            <div
              className={`sk-well absolute top-2.5 right-2.5 z-20 gap-1 p-[3px] text-[11px] ${
                isFullscreen || isExportPreview ? "hidden" : "flex"
              }`}
            >
              <button
                type="button"
                onClick={() => setPositionMode("group")}
                className={`sk-btn px-2.5 py-1 ${positionMode === "group" ? "sk-btn-on" : ""}`}
              >
                Group
              </button>
              <button
                type="button"
                onClick={() => setPositionMode("word")}
                className={`sk-btn px-2.5 py-1 ${positionMode === "word" ? "sk-btn-on" : ""}`}
              >
                Word
              </button>
            </div>
            {(previewFontError || customFontLoadError) && (
              <div
                role="alert"
                className="absolute bottom-10 left-1/2 z-40 -translate-x-1/2 rounded border border-red-500/40 bg-black/90 px-3 py-2 text-xs text-red-300"
              >
                {previewFontError || customFontLoadError}
              </div>
            )}
            {!previewFontError && !customFontLoadError && (!previewFontsReady || !customFontsReady) && (
              <div className="absolute bottom-10 left-1/2 z-40 -translate-x-1/2 rounded bg-black/80 px-3 py-2 text-xs text-gray-300">
                Loading caption fonts…
              </div>
            )}

            {/* Caption overlays use video-pixel coordinates on a uniformly scaled stage. */}
            {videoFrame && videoDimensions && renderScale > 0 && (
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
                <div
                  className="absolute left-0 top-0"
                  style={{
                    width: `${videoDimensions.width}px`,
                    height: `${videoDimensions.height}px`,
                    transform: `scale(${renderScale})`,
                    transformOrigin: "top left",
                  }}
                >
                {previewFontsReady && customFontsReady && nounPopEmphasis && activeCaption && (
                  <div
                    aria-label={`Emphasis: ${nounPopEmphasis}`}
                    className={`absolute z-0 select-none whitespace-nowrap ${
                      positionMode === "word"
                        ? "pointer-events-auto cursor-move"
                        : "pointer-events-none"
                    } ${
                      previewTransitionClass(activeTransition)
                    }`}
                    style={{
                      left: `${nounPopKeywordPositionPx.x}px`,
                      top: `${nounPopKeywordPositionPx.y}px`,
                      transform: `translate(-50%, -50%) scaleX(${nounPopKeywordScaleX})`,
                      textAlign: "center",
                      color: nounPopTemplate.keyword_color,
                      fontFamily: `"${nounPopKeywordFontFamily}", sans-serif`,
                      fontSize: `${nounPopKeywordSize}px`,
                      fontWeight: nounPopTemplate.keyword_font_weight,
                      lineHeight: 0.9,
                    }}
                    onMouseDown={(event) => {
                      if (positionMode === "word") {
                        handleDragStart(event, undefined, "emphasis");
                      }
                    }}
                  >
                    {nounPopEmphasis.toLocaleUpperCase()}
                  </div>
                )}
                {previewFontsReady && customFontsReady && isWordLayers && activeCaption && (
                  <WordLayersPreview
                    caption={activeCaption}
                    currentTime={currentTime}
                    wordsPerPage={wordsPerPage}
                    frame={videoDimensions}
                    urduPosition={groupPositionPx}
                    keywordPosition={nounPopKeywordPositionPx}
                    scale={textSize / WORD_LAYERS_TEMPLATE.default_text_size}
                    urduColor={primaryColor}
                    keywordColor={emphasisColor}
                    outlineColor={outlineColor}
                    outlineWidth={outlineWidth * frameScale}
                    shadow={textShadow ? { color: shadowColor, blur: shadowBlur } : null}
                    transitionClass={previewTransitionClass(activeTransition)}
                    keywordDraggable={positionMode === "word"}
                    onDragGroup={(event) => handleDragStart(event)}
                    onDragKeyword={(event) => handleDragStart(event, undefined, "emphasis")}
                  />
                )}
                {/* MAIN CAPTION GROUP OVERLAY */}
                {previewFontsReady &&
                  customFontsReady &&
                  currentDisplayState &&
                  currentMotionLayout.result?.placements.map((placement) => {
                    const wordIndex = currentDisplayState.visibleWords.findIndex(
                      (word) => word.id === placement.wordId
                    );
                    const word = currentDisplayState.visibleWords[wordIndex];
                    if (!word) return null;
                    const motionEntrance = resolveMotionEntrance(
                      motionLayout,
                      wordIndex,
                      currentDisplayState.visibleWords.length,
                      previewDirection
                    );
                    // Words build up as they are spoken and stay until the chunk ends
                    // (the exporter draws them the same way).
                    if (motionEntrance && word.start > currentTime + 0.0005) return null;
                    const font = resolveWordVisual(
                      word,
                      wordIndex,
                      currentDisplayState.visibleWords.length,
                      word.id === currentDisplayState.activeWordIdInChunk
                    );
                    const isSelected =
                      !isExportPreview && positionMode === "word" && word.id === selectedWordId;
                    const wordMetric = currentMotionLayout.metrics.find(
                      (metric) => metric.id === word.id
                    );
                    const placedHeight = wordMetric
                      ? wordMetric.height * wordMetric.visualScale * placement.scale
                      : font.fontSize;
                    const outline = isNounPop
                      ? outlineWidth > 0
                        ? outlineWidth * frameScale
                        : font.fontSize * nounPopTemplate.urdu_outline_width_height_ratio
                      : outlineWidth * (metallicEffect ? 1 : frameScale);
                    return (
                      <div
                        key={`${currentDisplayState.captionId}-${currentDisplayState.chunkIndex}-${word.id}`}
                        dir="auto"
                        aria-label={word.text}
                        // A layout entrance replaces the chunk-level Transitions-tab animation,
                        // exactly like the exporter (both would fight over `transform`).
                        className={`absolute z-10 cursor-move select-none whitespace-nowrap pointer-events-auto ${
                          motionEntrance ? "" : previewTransitionClass(activeTransition)
                        }`}
                        ref={(element) => {
                          if (!element || !motionEntrance) return;
                          // Animate only words that really just started while playing; words
                          // that became visible through a seek or while paused stay settled.
                          playMotionEntrance(element, {
                            play: isPlaying && currentTime - word.start < 0.35,
                            entrance: motionEntrance,
                            wordSpanMs: (word.end - word.start) * 1000,
                            placedHeightPx: placedHeight,
                            rotationDeg: placement.rotation,
                            scale: font.scale * placement.scale,
                          });
                        }}
                        style={{
                          left: `${placement.x}px`,
                          top: `${placement.y}px`,
                          transform: `translate(-50%, -50%) rotate(${placement.rotation}deg) scale(${font.scale * placement.scale})`,
                          transformOrigin: "center",
                          fontFamily: font.fontFamily,
                          fontWeight: font.fontWeight,
                          fontSize: `${font.fontSize}px`,
                          letterSpacing: `${previewLetterSpacing}px`,
                          lineHeight,
                          textAlign: "center",
                          textTransform: textCase,
                          ...(isNounPop || metallicEffect
                            ? {
                                WebkitTextStroke:
                                  outline > 0 ? `${outline}px ${outlineColor}` : undefined,
                              }
                            : {
                                // libass draws the outline outside the glyph. A CSS stroke is
                                // centred on the edge, so double it and paint it under the fill.
                                WebkitTextStroke:
                                  outline > 0 && !captionHasBox
                                    ? `${outline * 2}px ${outlineColor}`
                                    : undefined,
                                paintOrder: "stroke fill" as const,
                                strokeLinejoin: "round" as const,
                              }),
                          ...(captionHasBox
                            ? {
                                backgroundColor: captionBoxColor(backgroundColor, backgroundOpacity),
                                padding: `${captionBoxPadding}px`,
                              }
                            : {}),
                          textShadow: textShadow
                            ? `2px 2px ${shadowBlur}px ${shadowColor}`
                            : undefined,
                          ...(metallicEffect && !word.style?.color
                            ? silverChromeTextStyle()
                            : { color: font.color }),
                          direction: previewDirection,
                          unicodeBidi: "isolate",
                          zIndex: isSelected ? 30 : undefined,
                          outline: isSelected ? "1px dashed rgba(255,255,255,.55)" : undefined,
                        }}
                        onMouseDown={(event) => {
                          if (positionMode === "word") {
                            handleDragStart(event, word.id);
                          } else {
                            handleDragStart(event);
                          }
                        }}
                        onClick={(event) => {
                          event.stopPropagation();
                          setSelectedWordId(word.id);
                        }}
                      >
                        {word.text}
                      </div>
                    );
                  })}
              </div>
              </div>
            )}
          </div>
          </div>

          {/* COMPACT & THIN VIDEO CONTROLLER */}
          <div
            className={`flex items-center gap-2.5 shrink-0 transition-opacity duration-300 ${
              isFullscreen
                ? "sk-panel absolute bottom-4 left-1/2 z-50 h-11 w-[92%] max-w-[1050px] -translate-x-1/2 px-4"
                : "relative z-20 mt-1.5 h-[30px] w-full px-1.5"
            } ${fullscreenControlsHidden ? "pointer-events-none opacity-0" : "opacity-100"}`}
          >
            <button
              onClick={togglePlay}
              className="sk-round w-[25px] h-[25px]"
              title={isPlaying ? "Pause" : "Play"}
            >
              {isPlaying ? (
                <svg className="w-3 h-3 fill-current" viewBox="0 0 24 24">
                  <path d="M6 19h4V5H6v14zm8-14v14h4V5h-4z" />
                </svg>
              ) : (
                <svg className="w-3 h-3 fill-current ml-0.5" viewBox="0 0 24 24">
                  <path d="M8 5v14l11-7z" />
                </svg>
              )}
            </button>

            <span className="flex items-center gap-1.5 shrink-0 select-none">
              <span className="sk-lcd px-2 py-1.5 text-[11px]">{formatTime(currentTime)}</span>
              <span className="sk-label">/</span>
              <span className="sk-lcd px-2 py-1.5 text-[11px]">{formatTime(duration)}</span>
            </span>

            <input
              type="range"
              min={0}
              max={duration || 100}
              step={0.1}
              value={currentTime}
              onChange={handleSeek}
              aria-label="Seek video"
              style={faderFill(currentTime, 0, duration || 100)}
              className="sk-range flex-1"
            />

            <button
              onClick={toggleMute}
              className="sk-round w-[25px] h-[25px]"
              title={isMuted ? "Unmute" : "Mute"}
            >
              {isMuted ? (
                <svg className="w-3 h-3 fill-current text-red-400" viewBox="0 0 24 24">
                  <path d="M16.5 12c0-1.77-1.02-3.29-2.5-4.03v2.21l2.45 2.45c.03-.2.05-.41.05-.63zm2.5 0c0 .94-.2 1.82-.54 2.64l1.51 1.51C20.63 14.91 21 13.5 21 12c0-4.28-2.99-7.86-7-8.77v2.06c2.89.86 5 3.54 5 6.71zM4.27 3L3 4.27 7.73 9H3v6h4l5 5v-6.73l4.25 4.25c-.67.52-1.42.93-2.25 1.18v2.06c1.38-.31 2.63-.95 3.69-1.81L19.73 21 21 19.73l-9-9L4.27 3zM12 4L9.91 6.09 12 8.18V4z" />
                </svg>
              ) : (
                <svg className="w-3 h-3 fill-current" viewBox="0 0 24 24">
                  <path d="M3 9v6h4l5 5V4L7 9H3zm13.5 3c0-1.77-1.02-3.29-2.5-4.03v8.05c1.48-.73 2.5-2.25 2.5-4.02zM14 3.23v2.06c2.89.86 5 3.54 5 6.71s-2.11 5.85-5 6.71v2.06c4.01-.91 7-4.49 7-8.77s-2.99-7.86-7-8.77z" />
                </svg>
              )}
            </button>

            <button
              type="button"
              onClick={toggleFullscreen}
              disabled={!videoSrc}
              className="sk-round w-[25px] h-[25px]"
              title={isFullscreen ? "Exit full screen (Esc)" : "Full screen"}
              aria-label={isFullscreen ? "Exit full screen" : "Full screen"}
            >
              <svg className="w-3 h-3 fill-current" viewBox="0 0 24 24">
                {isFullscreen ? (
                  <path d="M5 16h3v3h2v-5H5v2zm3-8H5v2h5V5H8v3zm6 11h2v-3h3v-2h-5v5zm2-11V5h-2v5h5V8h-3z" />
                ) : (
                  <path d="M7 14H5v5h5v-2H7v-3zm-2-4h2V7h3V5H5v5zm12 7h-3v2h5v-5h-2v3zM14 5v2h3v3h2V5h-5z" />
                )}
              </svg>
            </button>
          </div>
        </div>

        {/* --- RIGHT SIDEBAR: Settings --- */}
        {/* `zoom` enlarges the text and controls of this panel evenly (312px -> 343px). */}
        <div
          className="sk-panel w-[312px] p-2 gap-2 flex flex-col shrink-0"
          style={{ zoom: 1.1 }}
        >
          <div className="sk-well flex gap-1 p-1 shrink-0">
            {(["Text", "Templates", "Transitions", "Motion"] as const).map((tab) => (
              <button
                key={tab}
                onClick={() => setActiveRightTab(tab)}
                aria-pressed={activeRightTab === tab}
                className={`sk-btn h-[29px] flex-auto px-1 text-[11px] ${
                  activeRightTab === tab ? "sk-btn-down" : ""
                }`}
              >
                <span className={`sk-led ${activeRightTab === tab ? "" : "sk-led-off"}`} />
                {tab}
              </button>
            ))}
          </div>

          <div className="sk-scroll flex-1 min-h-0 overflow-y-auto px-1.5 pt-1 pb-3 space-y-3.5">
            <div className={activeRightTab === "Text" ? "contents" : "hidden"}>
              <CustomFontUpload
                selectedFontId={
                  positionMode === "word"
                    ? selectedVisibleWord?.style?.fontAssetId ?? selectedFontId
                    : selectedFontId
                }
                requiredFontIds={wordFontAssetIds}
                captionDirection={captionDirection}
                onSelect={handleCustomFontSelect}
                onFontsReadyChange={handleCustomFontsReadyChange}
              />
            </div>
            {activeRightTab === "Text" && (
              <>
                {positionMode === "word" && selectedWordId && (
                  <button
                    type="button"
                    onClick={handleResetSelectedWordStyle}
                    className="sk-btn w-full px-3 py-1.5 text-xs"
                  >
                    Reset selected word style
                  </button>
                )}

                <div>
                  <label className="sk-label text-xs block mb-1">Font Family</label>
                  <select
                    value={fontPickerValue}
                    onChange={(e) => {
                      handleFontFamilyChange(e.target.value);
                    }}
                    className="sk-field w-full h-[30px] px-3 text-xs"
                  >
                    {getCaptionFontOptions(captionDirection, fontPickerValue).map((font) => (
                      <option key={font.family} value={font.family}>
                        {font.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="sk-label text-xs block mb-1">Font Weight</label>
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
                    className="sk-field w-full h-[30px] px-3 text-xs"
                  >
                    <option value={400}>Normal (400)</option>
                    <option value={600}>Semi-Bold (600)</option>
                    <option value={700}>Bold (700)</option>
                    <option value={900}>Black (900)</option>
                  </select>
                </div>

                <div className="space-y-2.5">
                  <div className="flex items-center gap-2.5">
                    <label className="sk-label text-xs w-12">Size</label>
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
                      aria-label="Caption size"
                      style={faderFill(
                        positionMode === "word" && selectedVisibleWord?.style?.textSize !== undefined
                          ? selectedVisibleWord.style.textSize
                          : textSize,
                        10,
                        300
                      )}
                      className="sk-range flex-1"
                    />
                    <span className="sk-lcd w-[42px] px-1.5 py-1.5 text-right text-[10px]">
                      {positionMode === "word" && selectedVisibleWord?.style?.textSize !== undefined
                        ? selectedVisibleWord.style.textSize
                        : textSize}
                    </span>
                  </div>

                  <div className="flex items-center gap-2.5">
                    <label className="sk-label text-xs w-12">Spacing</label>
                    <input
                      type="range"
                      min={-5}
                      max={10}
                      step={1}
                      value={letterSpacing}
                      onChange={(e) => setLetterSpacing(Number(e.target.value))}
                      aria-label="Letter spacing"
                      style={faderFill(letterSpacing, -5, 10)}
                      className="sk-range flex-1"
                    />
                    <span className="sk-lcd w-[42px] px-1.5 py-1.5 text-right text-[10px]">{letterSpacing}</span>
                  </div>

                  <div className="flex items-center gap-2.5">
                    <label className="sk-label text-xs w-12">Line H</label>
                    <input
                      type="range"
                      min={0.5}
                      max={2}
                      step={0.1}
                      value={lineHeight}
                      onChange={(e) => setLineHeight(Number(e.target.value))}
                      aria-label="Line height"
                      style={faderFill(lineHeight, 0.5, 2)}
                      className="sk-range flex-1"
                    />
                    <span className="sk-lcd w-[42px] px-1.5 py-1.5 text-right text-[10px]">{lineHeight}</span>
                  </div>
                </div>

                <div className="space-y-3 pt-3.5 border-t border-white/[0.07]">
                  <div className="flex items-center justify-between">
                    <label className="sk-label text-xs">Alignment</label>
                    <div className="sk-well flex gap-1 p-[3px]">
                      {(["left", "center", "right"] as const).map((a) => (
                        <button
                          key={a}
                          onClick={() => setTextAlign(a)}
                          aria-pressed={textAlign === a}
                          className={`sk-btn min-w-8 px-2 py-1 text-xs ${textAlign === a ? "sk-btn-on" : ""}`}
                        >
                          {a.charAt(0).toUpperCase()}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="flex items-center justify-between">
                    <label className="sk-label text-xs">Case</label>
                    <div className="sk-well flex gap-1 p-[3px]">
                      {([
                        { id: "none", l: "Aa" },
                        { id: "uppercase", l: "AA" },
                        { id: "lowercase", l: "aa" },
                      ] as const).map((c) => (
                        <button
                          key={c.id}
                          onClick={() => setTextCase(c.id)}
                          aria-pressed={textCase === c.id}
                          className={`sk-btn min-w-8 px-2 py-1 text-xs ${textCase === c.id ? "sk-btn-on" : ""}`}
                        >
                          {c.l}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                <div className="space-y-3 pt-3.5 border-t border-white/[0.07]">
                  <div className="flex items-center justify-between">
                    <label className="sk-label text-xs">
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
                      className="sk-swatch mr-1 w-9 h-6"
                    />
                  </div>
                  <div className="flex items-center justify-between">
                    <label className="sk-label text-xs">Highlight Color</label>
                    <input
                      type="color"
                      value={emphasisColor}
                      onChange={(e) => setEmphasisColor(e.target.value)}
                      className="sk-swatch mr-1 w-9 h-6"
                    />
                  </div>
                </div>
              </>
            )}

            {/* TEMPLATES TAB INTEGRATED COMPONENT */}
            {activeRightTab === "Templates" && (
              <>
                <TemplatesTab
                  onApplyStyle={applyTemplateStyle}
                  selectedTemplateId={selectedTemplateId}
                  templateBusy={templateBusy}
                  onSelectTemplate={handleTemplateSelection}
                />
                {templateBusy && (
                  <p role="status" className="text-xs text-gray-300">
                    Saving caption template…
                  </p>
                )}
                {enrichedTemplate && (
                  <section className="sk-card cursor-default space-y-3 p-3">
                    <h3 className="text-xs font-semibold text-white">
                      {enrichedTemplate.name} enrichment
                    </h3>
                    {templateStatus?.status === "queued" || templateStatus?.status === "processing" ? (
                      <p role="status" className="text-xs text-gray-300">
                        Preparing Urdu captions…
                      </p>
                    ) : null}
                    {templateError && (
                      <div role="alert" className="space-y-2 text-xs text-red-300">
                        <p>{templateError}</p>
                        <button
                          type="button"
                          onClick={handleEnrichmentRetry}
                          disabled={templateBusy}
                          className="sk-btn sk-btn-danger px-2.5 py-1"
                        >
                          Retry enrichment
                        </button>
                      </div>
                    )}
                    {templateStatus?.status === "completed" &&
                      !enrichmentReady &&
                      !templateError && (
                        <p role="status" className="text-xs text-amber-200">
                          Some captions need enrichment before export. Their timed words remain visible in preview.
                        </p>
                      )}
                    {activeCaption && (
                      <div className="space-y-2 border-t border-white/[0.07] pt-3">
                        <label className="sk-label block text-[11px]">
                          Urdu caption
                          <textarea
                            dir="rtl"
                            value={activeCaption.urduText ?? ""}
                            onChange={(event) =>
                              updateActiveNounPopCaption({ urduText: event.target.value })
                            }
                            className="sk-field mt-1 min-h-20 w-full p-2 text-sm"
                          />
                        </label>
                        {isWordLayers && (
                          <>
                            <label className="sk-label block text-[11px]">
                              Roman words (background)
                              <textarea
                                dir="ltr"
                                value={activeCaption.romanText ?? ""}
                                onChange={(event) =>
                                  updateActiveNounPopCaption({ romanText: event.target.value })
                                }
                                className="sk-field mt-1 min-h-16 w-full p-2 text-sm"
                              />
                            </label>
                            {!hasExactWordTiming(activeCaption) && (
                              <p className="text-[11px] text-amber-200">
                                Word counts differ from the spoken words, so word timing is
                                estimated for this caption.
                              </p>
                            )}
                          </>
                        )}
                        {!isWordLayers && (
                          <>
                            <label className="sk-label block text-[11px]">
                              Emphasis word
                              <input
                                dir="auto"
                                value={activeCaption.emphasis ?? ""}
                                onChange={(event) =>
                                  updateActiveNounPopCaption({
                                    emphasis: event.target.value.trim() || null,
                                  })
                                }
                                className="sk-field mt-1 w-full px-2 py-1.5 text-sm"
                              />
                            </label>
                            <button
                              type="button"
                              disabled={!activeCaption.emphasis && activeCaption.emphasisRemoved}
                              onClick={() => updateActiveNounPopCaption({ emphasis: null })}
                              className="sk-btn px-2.5 py-1 text-[11px]"
                            >
                              Remove emphasis
                            </button>
                          </>
                        )}
                      </div>
                    )}
                  </section>
                )}
              </>
            )}

            {/* TRANSITIONS TAB INTEGRATED COMPONENT */}
            {activeRightTab === "Transitions" && (
              <TransitionsTab
                activeTransition={activeTransition}
                setActiveTransition={setActiveTransition}
              />
            )}
            {activeRightTab === "Motion" && (
              <MotionTab
                activeLayout={motionLayout}
                setActiveLayout={setMotionLayout}
                onResetPositions={resetMotionPositions}
                hasManualPositions={hasManualMotionPositions}
                usedStackedFallback={Boolean(currentMotionLayout.result?.usedStackedFallback)}
                fallbackWordCount={
                  currentMotionLayout.result?.usedStackedFallback
                    ? currentMotionLayout.result.placements.length
                    : 0
                }
                layoutError={currentMotionLayout.error}
              />
            )}
          </div>
        </div>
      </div>

      {/* 3. BOTTOM TIMELINE */}
      <div className="w-full shrink-0">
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
          onFixShortCaptions={handleFixShortCaptions}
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
      </div>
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