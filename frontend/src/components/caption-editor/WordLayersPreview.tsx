"use client";

import type { MouseEvent } from "react";
import templateConfig from "../../../../shared/caption_templates.json";
import { activeTextIndex, urduTimeline } from "./wordLayers";

const CONFIG = templateConfig.word_layers;

type Point = { x: number; y: number };

type WordLayersPreviewProps = {
  caption: Parameters<typeof urduTimeline>[0] & { id: string };
  /** The caption's noun, or null when it has none or the user removed it. */
  noun: string | null;
  currentTime: number;
  wordsPerPage: number;
  frame: { width: number; height: number };
  urduPosition: Point;
  keywordPosition: Point;
  /** Caption size relative to the template default (size slider). */
  scale: number;
  urduColor: string;
  keywordColor: string;
  outlineColor: string;
  /** Outline in video pixels; 0 uses the thin template outline. */
  outlineWidth: number;
  shadow: { color: string; blur: number } | null;
  transitionClass: string;
  keywordDraggable: boolean;
  onDragGroup: (event: MouseEvent) => void;
  onDragKeyword: (event: MouseEvent) => void;
};

function measureWidth(text: string, family: string, fontSize: number): number {
  const context = document.createElement("canvas").getContext("2d");
  if (!context) return 0;
  context.font = `400 ${fontSize}px "${family}"`;
  return context.measureText(text).width;
}

/**
 * Live preview of the Word Layers template, in video pixels.
 *
 * Text is placed by its baseline (SVG) because browsers and libass centre a line box with
 * different font metrics. The export uses the same baseline: `_word_layers_events` in
 * backend/app/services/video_export_service.py.
 */
export default function WordLayersPreview({
  caption,
  noun,
  currentTime,
  wordsPerPage,
  frame,
  urduPosition,
  keywordPosition,
  scale,
  urduColor,
  keywordColor,
  outlineColor,
  outlineWidth,
  shadow,
  transitionClass,
  keywordDraggable,
  onDragGroup,
  onDragKeyword,
}: WordLayersPreviewProps) {
  const pages = urduTimeline(caption, wordsPerPage);
  const keyword = noun?.trim().toUpperCase();
  const pageIndex = activeTextIndex(pages, currentTime);
  const urdu = pages[pageIndex]?.text;
  const maxWidth = frame.width * CONFIG.max_width_ratio;

  const keywordIsArabic = keyword ? /\p{Script=Arabic}/u.test(keyword) : false;
  const keywordFamily = keywordIsArabic ? CONFIG.urdu_font_family : CONFIG.keyword_font_family;
  const keywordSize = frame.height * CONFIG.keyword_font_size_height_ratio * scale;
  const keywordWidth = keyword ? measureWidth(keyword, keywordFamily, keywordSize) : 0;
  const keywordScaleX = keywordWidth > maxWidth ? maxWidth / keywordWidth : 1;

  const urduBaseSize = frame.height * CONFIG.urdu_font_size_height_ratio * scale;
  const urduWidth = urdu ? measureWidth(urdu, CONFIG.urdu_font_family, urduBaseSize) : 0;
  const urduSize = urduWidth > maxWidth ? (urduBaseSize * maxWidth) / urduWidth : urduBaseSize;
  const outline =
    outlineWidth > 0 ? outlineWidth : urduSize * CONFIG.urdu_outline_width_height_ratio;

  const svgProps = {
    width: frame.width,
    height: frame.height,
    className: "absolute left-0 top-0 overflow-visible",
    style: { pointerEvents: "none" as const },
  };

  return (
    <>
      {keyword && (
        <svg {...svgProps} aria-hidden="true">
          <text
            transform={`translate(${keywordPosition.x} ${
              keywordPosition.y + keywordSize * CONFIG.keyword_baseline_em
            }) scale(${keywordScaleX} 1)`}
            textAnchor="middle"
            textRendering="geometricPrecision"
            fill={keywordColor}
            fillOpacity={CONFIG.keyword_opacity}
            style={{
              fontFamily: `"${keywordFamily}"`,
              fontSize: `${keywordSize}px`,
              fontWeight: CONFIG.keyword_font_weight,
              pointerEvents: "all",
              cursor: "move",
              userSelect: "none",
            }}
            onMouseDown={keywordDraggable ? onDragKeyword : onDragGroup}
          >
            {keyword}
          </text>
        </svg>
      )}
      {urdu && (
        <div
          key={`${caption.id}-${pageIndex}`}
          className={`pointer-events-none absolute inset-0 z-10 ${transitionClass}`}
          style={{ transformOrigin: `${urduPosition.x}px ${urduPosition.y}px` }}
        >
          <svg {...svgProps}>
            <text
              x={urduPosition.x}
              y={urduPosition.y + urduSize * CONFIG.urdu_baseline_em}
              textAnchor="middle"
              textRendering="geometricPrecision"
              direction="rtl"
              fill={urduColor}
              stroke={outlineColor}
              // The export draws the outline outside the glyph; a stroke is centred on its edge.
              strokeWidth={outline * 2}
              strokeLinejoin="round"
              paintOrder="stroke fill"
              style={{
                fontFamily: `"${CONFIG.urdu_font_family}"`,
                fontSize: `${urduSize}px`,
                fontWeight: CONFIG.urdu_font_weight,
                filter: shadow
                  ? `drop-shadow(2px 2px ${shadow.blur / 2}px ${shadow.color})`
                  : undefined,
                pointerEvents: "all",
                cursor: "move",
                userSelect: "none",
              }}
              onMouseDown={onDragGroup}
              onClick={(event) => event.stopPropagation()}
            >
              {urdu}
            </text>
          </svg>
        </div>
      )}
    </>
  );
}
