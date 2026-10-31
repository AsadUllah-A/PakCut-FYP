
"use client";

import { useState } from "react";

export type TemplateStyle = {
  fontFamily: string;
  fontWeight: number;
  textSize: number;
  letterSpacing: number;
  lineHeight: number;
  textAlign: "left" | "center" | "right";
  textCase: "none" | "uppercase" | "lowercase";
  primaryColor: string;
  emphasisColor: string;
  activeTransition: string;

  // Caption layout properties
  wordsPerLine?: number;
  wordLayout?:
    | "uniform"
    | "center-pop"
    | "first-pop"
    | "last-pop"
    | "alternate-color"
    | "staggered";

  positionY?: number;
  backgroundColor?: string;
  backgroundOpacity?: number;
  outlineColor?: string;
  outlineWidth?: number;
  shadowColor?: string;
  shadowBlur?: number;
  borderRadius?: number;
  textShadow?: boolean;
};

type WordLayout = NonNullable<TemplateStyle["wordLayout"]>;

type Template = {
  id: string;
  name: string;
  category: string;
  label?: string;
  preview: string;
  accent: string;
  description: string;
  tags: string[];
  style: Partial<TemplateStyle>;
};

const baseStyle: Partial<TemplateStyle> = {
  fontFamily: "Arial",
  fontWeight: 700,
  textSize: 38,
  letterSpacing: 0,
  lineHeight: 1.2,
  textAlign: "center",
  textCase: "none",
  primaryColor: "#ffffff",
  emphasisColor: "#22c55e",
  activeTransition: "Fade",
  wordsPerLine: 3,
  wordLayout: "uniform",
  positionY: 80,
  backgroundColor: "#000000",
  backgroundOpacity: 0,
  outlineColor: "#000000",
  outlineWidth: 2,
  shadowColor: "#000000",
  shadowBlur: 5,
  borderRadius: 6,
  textShadow: false,
};

const templates: Template[] = [
  {
    id: "liquid",
    name: "Liquid",
    category: "Lifestyle",
    label: "NEW",
    preview: "CREATE YOUR OWN STORY",
    accent: "#d6e8ca",
    description: "Elegant glass captions with a soft, clean finish.",
    tags: ["Glass", "Clean", "Modern"],
    style: {
      fontFamily: "Arial",
      fontWeight: 500,
      textSize: 38,
      lineHeight: 1.25,
      textAlign: "center",
      textCase: "none",
      primaryColor: "#ffffff",
      emphasisColor: "#d6e8ca",
      activeTransition: "Fade",
      wordsPerLine: 3,
      wordLayout: "center-pop",
      positionY: 76,
      backgroundColor: "#111827",
      backgroundOpacity: 75,
      borderRadius: 14,
      shadowColor: "#000000",
      shadowBlur: 12,
    },
  },
  {
    id: "neon",
    name: "Neon Glowing",
    category: "Creative",
    preview: "OWN YOUR NEXT BIG MOMENT",
    accent: "#35f4ff",
    description: "Cyberpunk colors with glowing highlighted words.",
    tags: ["Neon", "Glow", "Cyber"],
    style: {
      fontFamily: "Arial",
      fontWeight: 900,
      textSize: 36,
      letterSpacing: 1,
      textCase: "uppercase",
      primaryColor: "#35f4ff",
      emphasisColor: "#ed40ff",
      activeTransition: "Zoom",
      wordsPerLine: 3,
      wordLayout: "alternate-color",
      positionY: 72,
      backgroundColor: "#080a20",
      backgroundOpacity: 35,
      outlineColor: "#101020",
      outlineWidth: 2,
      shadowColor: "#00eaff",
      shadowBlur: 18,
      borderRadius: 8,
      textShadow: true,
    },
  },
  {
    id: "pixelated",
    name: "Pixelated",
    category: "Gaming",
    label: "NEW",
    preview: "READY PLAYER LEVEL UP",
    accent: "#55ff70",
    description: "Retro gaming typography with oversized words.",
    tags: ["Retro", "Gaming", "Bold"],
    style: {
      fontFamily: "monospace",
      fontWeight: 900,
      textSize: 48,
      letterSpacing: -1,
      lineHeight: 1.1,
      textCase: "uppercase",
      primaryColor: "#ffffff",
      emphasisColor: "#55ff70",
      activeTransition: "Pop",
      wordsPerLine: 3,
      wordLayout: "first-pop",
      positionY: 76,
      backgroundColor: "#050505",
      backgroundOpacity: 0,
      outlineColor: "#000000",
      outlineWidth: 4,
      shadowColor: "#000000",
      shadowBlur: 3,
      borderRadius: 4,
      textShadow: true,
    },
  },
  {
    id: "retro",
    name: "Retro Vibe",
    category: "Creative",
    preview: "MAKE EVERY MOMENT COUNT",
    accent: "#ffd879",
    description: "Warm vintage typography with a cinematic feel.",
    tags: ["VHS", "Vintage", "Warm"],
    style: {
      fontFamily: "Georgia",
      fontWeight: 500,
      textSize: 31,
      letterSpacing: 0.5,
      lineHeight: 1.3,
      textCase: "none",
      primaryColor: "#ffd879",
      emphasisColor: "#fff0ba",
      activeTransition: "Fade",
      wordsPerLine: 3,
      wordLayout: "center-pop",
      positionY: 78,
      backgroundColor: "#17130b",
      backgroundOpacity: 90,
      shadowColor: "#000000",
      shadowBlur: 8,
      borderRadius: 12,
    },
  },
  {
    id: "impact",
    name: "Impact",
    category: "Podcast",
    label: "POPULAR",
    preview: "THIS CHANGES EVERYTHING",
    accent: "#ffe600",
    description: "Oversized center words for hooks and reactions.",
    tags: ["Bold Pop", "Kinetic", "Hook"],
    style: {
      fontFamily: "Arial Black",
      fontWeight: 900,
      textSize: 54,
      letterSpacing: -1,
      lineHeight: 1.05,
      textCase: "uppercase",
      primaryColor: "#ffffff",
      emphasisColor: "#ffe600",
      activeTransition: "Pop",
      wordsPerLine: 3,
      wordLayout: "center-pop",
      positionY: 76,
      backgroundColor: "#000000",
      backgroundOpacity: 0,
      outlineColor: "#000000",
      outlineWidth: 4,
      shadowColor: "#000000",
      shadowBlur: 5,
      borderRadius: 4,
      textShadow: true,
    },
  },
  {
    id: "bubble",
    name: "Bubble Pop",
    category: "Social",
    preview: "WAIT THIS IS CRAZY",
    accent: "#ff64bf",
    description: "Playful colors, punchy words and energetic captions.",
    tags: ["Funny", "Colorful", "Bouncy"],
    style: {
      fontFamily: "Arial Black",
      fontWeight: 900,
      textSize: 39,
      letterSpacing: -0.8,
      lineHeight: 1.1,
      textCase: "uppercase",
      primaryColor: "#ff65bd",
      emphasisColor: "#ffe735",
      activeTransition: "Bounce",
      wordsPerLine: 3,
      wordLayout: "alternate-color",
      positionY: 75,
      backgroundColor: "#111111",
      backgroundOpacity: 0,
      outlineColor: "#111111",
      outlineWidth: 5,
      shadowColor: "#000000",
      shadowBlur: 4,
      borderRadius: 18,
      textShadow: true,
    },
  },
  {
    id: "cinematic",
    name: "Cinematic",
    category: "Lifestyle",
    preview: "THE TRUTH HURTS SOMETIMES",
    accent: "#f5e9d7",
    description: "Elegant serif typography for storytelling videos.",
    tags: ["Classic", "Drama", "Elegant"],
    style: {
      fontFamily: "Georgia",
      fontWeight: 400,
      textSize: 29,
      letterSpacing: 0.5,
      lineHeight: 1.35,
      textCase: "uppercase",
      primaryColor: "#ffffff",
      emphasisColor: "#f5e9d7",
      activeTransition: "Fade",
      wordsPerLine: 3,
      wordLayout: "last-pop",
      positionY: 80,
      backgroundColor: "#101010",
      backgroundOpacity: 80,
      shadowColor: "#000000",
      shadowBlur: 10,
      borderRadius: 6,
    },
  },
  {
    id: "documentary",
    name: "Documentary",
    category: "Professional",
    preview: "DISCOVER THE FUTURE TOGETHER",
    accent: "#f3f3f3",
    description: "Minimal monochrome captions with editorial styling.",
    tags: ["Mono", "Editorial", "Minimal"],
    style: {
      fontFamily: "monospace",
      fontWeight: 600,
      textSize: 27,
      letterSpacing: 0.5,
      lineHeight: 1.3,
      textCase: "uppercase",
      primaryColor: "#ffffff",
      emphasisColor: "#e5e5e5",
      activeTransition: "Fade",
      wordsPerLine: 3,
      wordLayout: "uniform",
      positionY: 78,
      backgroundColor: "#111111",
      backgroundOpacity: 80,
      outlineColor: "#ffffff",
      outlineWidth: 1,
      shadowColor: "#000000",
      shadowBlur: 5,
      borderRadius: 2,
    },
  },
  {
    id: "minimal",
    name: "Minimal Clean",
    category: "Professional",
    preview: "KEEP IT SIMPLE ALWAYS",
    accent: "#ffffff",
    description: "Clean, readable captions without visual distractions.",
    tags: ["Clean", "Simple", "Modern"],
    style: {
      fontFamily: "Arial",
      fontWeight: 600,
      textSize: 28,
      letterSpacing: 0,
      lineHeight: 1.3,
      textCase: "none",
      primaryColor: "#ffffff",
      emphasisColor: "#22c55e",
      activeTransition: "None",
      wordsPerLine: 3,
      wordLayout: "uniform",
      positionY: 84,
      backgroundColor: "#000000",
      backgroundOpacity: 0,
      outlineColor: "#000000",
      outlineWidth: 2,
      shadowColor: "#000000",
      shadowBlur: 4,
      borderRadius: 4,
    },
  },
  {
    id: "podcast",
    name: "Podcast Pro",
    category: "Podcast",
    preview: "LET US TALK BUSINESS",
    accent: "#22c55e",
    description: "Professional talking-head captions with a bold center word.",
    tags: ["Podcast", "Readable", "Modern"],
    style: {
      fontFamily: "Arial",
      fontWeight: 800,
      textSize: 35,
      lineHeight: 1.15,
      textCase: "uppercase",
      primaryColor: "#ffffff",
      emphasisColor: "#22c55e",
      activeTransition: "Word Pop",
      wordsPerLine: 3,
      wordLayout: "center-pop",
      positionY: 82,
      backgroundColor: "#080808",
      backgroundOpacity: 75,
      outlineColor: "#000000",
      outlineWidth: 1,
      shadowColor: "#000000",
      shadowBlur: 6,
      borderRadius: 8,
    },
  },
  {
    id: "staggered",
    name: "Staggered Focus",
    category: "Social",
    label: "NEW",
    preview: "MAKE YOUR VOICE MATTER",
    accent: "#ff9f43",
    description: "Alternating word sizes create a dynamic visual rhythm.",
    tags: ["Dynamic", "Layered", "Creator"],
    style: {
      fontFamily: "Arial Black",
      fontWeight: 900,
      textSize: 42,
      letterSpacing: -0.5,
      lineHeight: 1.15,
      textCase: "uppercase",
      primaryColor: "#ffffff",
      emphasisColor: "#ff9f43",
      activeTransition: "Pop",
      wordsPerLine: 3,
      wordLayout: "staggered",
      positionY: 76,
      backgroundColor: "#111111",
      backgroundOpacity: 15,
      outlineColor: "#000000",
      outlineWidth: 2,
      shadowColor: "#000000",
      shadowBlur: 6,
      borderRadius: 8,
      textShadow: true,
    },
  },
];

const categories = [
  "All",
  "Podcast",
  "Gaming",
  "Social",
  "Lifestyle",
  "Creative",
  "Professional",
];

function getPreviewWordStyle(
  layout: WordLayout,
  index: number,
  total: number,
  style: Partial<TemplateStyle>,
): React.CSSProperties {
  const mainColor = style.emphasisColor ?? "#22c55e";
  const normalColor = style.primaryColor ?? "#ffffff";

  let size = 1;
  let color = normalColor;
  let weight = style.fontWeight ?? 700;
  let transform = "none";

  switch (layout) {
    case "center-pop":
      if (index === Math.floor(total / 2)) {
        size = 1.4;
        color = mainColor;
        weight = 900;
      }
      break;

    case "first-pop":
      if (index === 0) {
        size = 1.4;
        color = mainColor;
        weight = 900;
      }
      break;

    case "last-pop":
      if (index === total - 1) {
        size = 1.4;
        color = mainColor;
        weight = 900;
      }
      break;

    case "alternate-color":
      if (index % 2 === 1) {
        color = mainColor;
      }
      if (index === Math.floor(total / 2)) {
        size = 1.2;
        weight = 900;
      }
      break;

    case "staggered":
      if (index % 2 === 0) {
        size = 1.2;
        color = mainColor;
        transform = "translateY(-2px)";
      } else {
        size = 0.85;
        transform = "translateY(2px)";
      }
      break;

    case "uniform":
    default:
      break;
  }

  return {
    color,
    fontSize: `${size}em`,
    fontWeight: weight,
    transform,
    display: "inline-block",
    textShadow:
      style.textShadow || (style.outlineWidth ?? 0) > 0
        ? `1px 1px 0 ${style.outlineColor ?? "#000000"}, -1px -1px 0 ${style.outlineColor ?? "#000000"}`
        : "0 2px 5px #000000",
  };
}

function TemplatePreview({
  template,
}: {
  template: Template;
}) {
  const style = template.style;
  const words = template.preview.split(/\s+/);
  const wordsPerLine = Math.max(1, style.wordsPerLine ?? 3);

  const rows: string[][] = [];

  for (let i = 0; i < words.length; i += wordsPerLine) {
    rows.push(words.slice(i, i + wordsPerLine));
  }

  const layout: WordLayout = style.wordLayout ?? "uniform";

  const background =
    template.id === "neon"
      ? "radial-gradient(ellipse at 50% 45%, #402065 0%, #15142d 45%, #080b15 100%)"
      : template.id === "pixelated"
        ? "radial-gradient(ellipse at 25% 20%, #4521a1 0%, #16152d 45%, #090b12 100%)"
        : template.id === "retro"
          ? "linear-gradient(135deg, #655037, #29271e 45%, #151716)"
          : template.id === "impact"
            ? "linear-gradient(135deg, #2a2114, #111315 55%, #44331c)"
            : template.id === "bubble"
              ? "radial-gradient(ellipse at 50% 15%, #6a3769, #272039 60%, #111219)"
              : template.id === "cinematic"
                ? "linear-gradient(135deg, #45403c, #171a1a 55%, #292321)"
                : template.id === "documentary"
                  ? "linear-gradient(135deg, #5b5b5b, #292929 55%, #151515)"
                  : template.id === "podcast"
                    ? "radial-gradient(ellipse at 50% 0%, #20492f, #151b19 65%, #0a0c0b)"
                    : template.id === "minimal"
                      ? "linear-gradient(135deg, #283b45, #172127 55%, #0b1116)"
                      : template.id === "staggered"
                        ? "radial-gradient(ellipse at 50% 20%, #663b18, #25201b 60%, #101010)"
                        : "linear-gradient(135deg, #526454, #26352d 55%, #131d19)";

  return (
    <div
      className="relative flex aspect-[1.48/1] items-center justify-center overflow-hidden px-3 py-5"
      style={{ background }}
    >
      <div
        className="pointer-events-none absolute inset-0 opacity-20"
        style={{
          backgroundImage:
            "radial-gradient(circle at 20% 25%, white 0.7px, transparent 1px), radial-gradient(circle at 75% 65%, white 0.7px, transparent 1px)",
          backgroundSize: "17px 19px",
        }}
      />

      {template.id === "neon" && (
        <div className="absolute inset-x-5 top-4 flex justify-between">
          <span className="h-8 w-8 border-l border-t border-cyan-300/30" />
          <span className="h-8 w-8 border-r border-t border-fuchsia-400/30" />
        </div>
      )}

      {template.id === "pixelated" && (
        <div className="absolute inset-x-0 top-3 flex justify-center gap-1">
          {[0, 1, 2, 3, 4, 5, 6].map((n) => (
            <span
              key={n}
              className="h-1.5 w-1.5"
              style={{
                background: n % 2 ? "#55ff70" : "#bd6cff",
              }}
            />
          ))}
        </div>
      )}

      {template.id === "bubble" && (
        <>
          <span className="absolute left-5 top-5 h-5 w-5 rounded-full border-2 border-pink-300/50" />
          <span className="absolute right-7 top-8 h-3 w-3 rounded-full bg-yellow-300/50" />
        </>
      )}

      {template.id === "documentary" && (
        <span className="absolute left-3 top-3 text-[9px] tracking-[0.2em] text-white/50">
          ARCHIVE / 001
        </span>
      )}

      {template.id === "podcast" && (
        <span className="absolute left-3 top-3 rounded border border-green-400/40 px-2 py-1 text-[8px] font-bold tracking-widest text-green-300">
          PODCAST
        </span>
      )}

      <div
        className="relative z-10 flex max-w-full flex-col items-center justify-center gap-1 px-1 py-2 transition-transform duration-200 group-hover:scale-[1.04]"
        style={{
          fontFamily: style.fontFamily,
          fontWeight: style.fontWeight,
          lineHeight: style.lineHeight,
          textTransform:
            style.textCase === "none" ? "none" : style.textCase,
          letterSpacing: `${(style.letterSpacing ?? 0) * 0.3}px`,
          backgroundColor:
            style.backgroundOpacity && style.backgroundOpacity > 0
              ? style.backgroundColor
              : "transparent",
          borderRadius: `${style.borderRadius ?? 4}px`,
          boxShadow:
            style.textShadow && (style.shadowBlur ?? 0) > 0
              ? `0 0 ${Math.min(style.shadowBlur ?? 0, 12)}px ${style.shadowColor ?? "#000000"}`
              : "none",
        }}
      >
        {rows.map((row, rowIndex) => (
          <div
            key={`${template.id}-row-${rowIndex}`}
            className="flex max-w-full flex-wrap items-center justify-center gap-x-1.5 gap-y-1"
            style={{
              minHeight: "1.6em",
            }}
          >
            {row.map((word, wordIndex) => {
              const absoluteIndex =
                rowIndex * wordsPerLine + wordIndex;

              return (
                <span
                  key={`${template.id}-${rowIndex}-${wordIndex}`}
                  style={{
                    ...getPreviewWordStyle(
                      layout,
                      absoluteIndex,
                      words.length,
                      style,
                    ),
                    fontSize: `clamp(10px, ${Math.min(
                      (style.textSize ?? 30) * 0.28,
                      17,
                    ) * (getPreviewWordStyle(
                      layout,
                      absoluteIndex,
                      words.length,
                      style,
                    ).fontSize === "1.4em" ? 1.2 : 1)}px, 19px)`,
                    maxWidth: "100%",
                    overflowWrap: "anywhere",
                  }}
                >
                  {word}
                </span>
              );
            })}
          </div>
        ))}
      </div>

      <span className="absolute bottom-2 left-3 text-[9px] font-medium tracking-wider text-white/40">
        {template.category.toUpperCase()}
      </span>
    </div>
  );
}

export default function TemplatesTab({
  onApplyStyle,
  currentStyle,
}: {
  onApplyStyle: (style: Partial<TemplateStyle>) => void;
  currentStyle?: Partial<TemplateStyle>;
}) {
  const [presets, setPresets] = useState<
    { name: string; style: Partial<TemplateStyle> }[]
  >([]);

  const [category, setCategory] = useState("All");
  const [selectedId, setSelectedId] = useState("");
  const [showPresets, setShowPresets] = useState(true);

  const filteredTemplates =
    category === "All"
      ? templates
      : templates.filter(
          (template) => template.category === category,
        );

  const handleApply = (template: Template) => {
    setSelectedId(template.id);

    onApplyStyle({
      ...template.style,
      wordsPerLine: template.style.wordsPerLine ?? 3,
      wordLayout: template.style.wordLayout ?? "uniform",
    });
  };

  const handleSavePreset = () => {
    const style: Partial<TemplateStyle> = {
      ...baseStyle,
      ...currentStyle,
    };

    setPresets((previous) => [
      ...previous,
      {
        name: `My Preset ${previous.length + 1}`,
        style: { ...style },
      },
    ]);

    setShowPresets(true);
  };

  const handleDeletePreset = (index: number) => {
    setPresets((previous) =>
      previous.filter((_, i) => i !== index),
    );
  };

  const handleApplyPreset = (
    preset: { name: string; style: Partial<TemplateStyle> },
  ) => {
    setSelectedId("");
    onApplyStyle({ ...preset.style });
  };

  return (
    <div className="space-y-5 text-white">
      {/* Saved presets */}
      <section className="rounded-xl border border-white/[0.08] bg-[#151516] p-3">
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() =>
              setShowPresets((previous) => !previous)
            }
            className="flex items-center gap-2 text-left"
          >
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-green-500/10 text-green-400">
              <svg
                viewBox="0 0 24 24"
                className="h-4 w-4"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.8"
              >
                <path d="M5 3h12l4 4v14H3V3h2Z" />
                <path d="M7 3v6h10V3M7 21v-8h10v8" />
              </svg>
            </span>

            <span>
              <span className="block text-sm font-bold">
                My Presets
              </span>
              <span className="block text-[11px] text-gray-500">
                {presets.length} saved styles
              </span>
            </span>
          </button>

          <button
            type="button"
            onClick={handleSavePreset}
            className="rounded-lg border border-green-500/30 px-3 py-2 text-xs font-semibold text-green-400 transition hover:bg-green-500/10"
          >
            + Save current
          </button>
        </div>

        {showPresets && (
          <div className="mt-3">
            {presets.length === 0 ? (
              <p className="rounded-lg border border-dashed border-white/10 px-3 py-4 text-center text-xs text-gray-500">
                Apply a style, then save it here.
              </p>
            ) : (
              <div className="grid grid-cols-2 gap-2">
                {presets.map((preset, index) => (
                  <div
                    key={`${preset.name}-${index}`}
                    className="flex min-w-0 items-center gap-2 rounded-lg border border-white/10 bg-[#202021] p-2"
                  >
                    <button
                      type="button"
                      onClick={() => handleApplyPreset(preset)}
                      className="min-w-0 flex-1 truncate text-left text-xs font-medium hover:text-green-400"
                    >
                      {preset.name}
                    </button>

                    <button
                      type="button"
                      onClick={() => handleDeletePreset(index)}
                      aria-label={`Delete ${preset.name}`}
                      className="shrink-0 px-1 text-gray-500 hover:text-red-400"
                    >
                      ×
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </section>

      {/* Template library */}
      <section>
        <div className="mb-3 flex items-center justify-between">
          <div>
            <h3 className="text-sm font-bold tracking-wide">
              Caption Templates
            </h3>
            <p className="mt-1 text-[11px] text-gray-500">
              Three words per line. A unique look for every style.
            </p>
          </div>

          <span className="rounded-full border border-white/10 px-2.5 py-1 text-[10px] text-gray-400">
            {filteredTemplates.length} styles
          </span>
        </div>

        {/* Category filters */}
        <div className="mb-4 flex gap-2 overflow-x-auto pb-2">
          {categories.map((item) => (
            <button
              type="button"
              key={item}
              onClick={() => setCategory(item)}
              className={`shrink-0 rounded-full border px-3 py-1.5 text-[11px] font-medium transition ${
                category === item
                  ? "border-green-400 bg-green-500/15 text-green-300"
                  : "border-white/10 bg-[#19191a] text-gray-400 hover:border-white/25 hover:text-white"
              }`}
            >
              {item}
            </button>
          ))}
        </div>

        {/* Template cards */}
        <div className="grid grid-cols-1 gap-4">
          {filteredTemplates.map((template) => {
            const selected = selectedId === template.id;

            return (
              <button
                type="button"
                key={template.id}
                onClick={() => handleApply(template)}
                aria-pressed={selected}
                className={`group min-w-0 overflow-hidden rounded-2xl border text-left transition duration-200 hover:-translate-y-0.5 hover:shadow-xl ${
                  selected
                    ? "border-green-400 ring-1 ring-green-400/40"
                    : "border-white/[0.09] hover:border-white/25"
                }`}
              >
                {/* Card title */}
                <div className="flex min-h-[54px] items-center justify-between gap-2 bg-[#222224] px-3 py-3">
                  <div className="flex min-w-0 items-center gap-2">
                    <span className="truncate text-sm font-bold">
                      {template.name}
                    </span>

                    {template.label && (
                      <span
                        className={`shrink-0 rounded-md px-1.5 py-1 text-[9px] font-black ${
                          template.label === "POPULAR"
                            ? "bg-white text-black"
                            : "bg-orange-500 text-black"
                        }`}
                      >
                        {template.label}
                      </span>
                    )}
                  </div>

                  <span
                    className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full border text-xs transition ${
                      selected
                        ? "border-green-400 bg-green-500 text-black"
                        : "border-white/15 text-gray-500 group-hover:border-white/40"
                    }`}
                  >
                    {selected ? "✓" : "✦"}
                  </span>
                </div>

                {/* Word-by-word visual preview */}
                <TemplatePreview template={template} />

                {/* Template metadata */}
                <div className="bg-[#1c1c1e] p-3">
                  <p className="mb-2 text-[11px] leading-relaxed text-gray-400">
                    {template.description}
                  </p>

                  <div className="flex flex-wrap gap-1.5">
                    {template.tags.map((tag) => (
                      <span
                        key={tag}
                        className="rounded-full border border-white/[0.08] bg-white/[0.04] px-2 py-1 text-[10px] text-gray-300"
                      >
                        {tag}
                      </span>
                    ))}
                  </div>

                  <p className="mt-3 text-[10px] text-gray-500">
                    Layout: {template.style.wordLayout ?? "uniform"}
                    {" · "}
                    {template.style.wordsPerLine ?? 3} words per line
                  </p>
                </div>
              </button>
            );
          })}
        </div>
      </section>
    </div>
  );
}
