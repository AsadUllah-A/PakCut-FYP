"use client";

import { useEffect, useRef, useState, type CSSProperties } from "react";
import { silverChromeTextStyle } from "@/components/caption-editor/captionTextEffects";
import captionTemplateConfig from "../../../../shared/caption_templates.json";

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
  wordsPerPage?: number;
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
  metallicEffect?: boolean;
};

type WordLayout = NonNullable<TemplateStyle["wordLayout"]>;

type Template = {
  id: string;
  name: string;
  category: string;
  label?: "NEW" | "POPULAR";
  preview: string;
  /** Preview-only: oversized word drawn behind the caption (Noun Pop, Word Layers). */
  previewKeyword?: string;
  accent: string;
  description: string;
  tags: string[];
  style: Partial<TemplateStyle>;
};

type SavedPreset = { name: string; style: Partial<TemplateStyle> };

const PRESET_STORAGE_KEY = "caption-templates:presets:v1";

const baseStyle: Partial<TemplateStyle> = {
  fontFamily: "Arial",
  fontWeight: 700,
  textSize: 60,
  letterSpacing: 0,
  lineHeight: 1.15,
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
  outlineWidth: 4,
  shadowColor: "#000000",
  shadowBlur: 5,
  borderRadius: 6,
  textShadow: true,
  metallicEffect: false,
};

const templates: Template[] = [
  // ───────────────────────── Existing templates ─────────────────────────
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
      fontWeight: 700,
      textSize: 58,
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
      outlineWidth: 0,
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
      fontFamily: "Montserrat",
      fontWeight: 700,
      textSize: 60,
      letterSpacing: 0,
      textCase: "uppercase",
      primaryColor: "#35f4ff",
      emphasisColor: "#ed40ff",
      activeTransition: "Zoom",
      wordsPerLine: 3,
      wordLayout: "alternate-color",
      positionY: 72,
      backgroundColor: "#080a20",
      backgroundOpacity: 0,
      outlineColor: "#101020",
      outlineWidth: 3,
      shadowColor: "#00eaff",
      shadowBlur: 18,
      borderRadius: 8,
      textShadow: true,
    },
  },
  {
    id: "silver-chrome",
    name: "Silver Chrome",
    category: "Creative",
    preview: "MADE TO STAND OUT",
    accent: "#cbd2d9",
    description: "Bold chrome lettering with reflective silver, beveled edges, and deep 3D shadows.",
    tags: ["Metallic", "Chrome", "3D", "Premium"],
    style: {
      fontFamily: "Arial Black",
      fontWeight: 900,
      textSize: 42,
      letterSpacing: 0.3,
      lineHeight: 1.12,
      textAlign: "center",
      textCase: "uppercase",
      primaryColor: "#cbd2d9",
      emphasisColor: "#920a0a",
      activeTransition: "Fade",
      wordsPerLine: 3,
      wordLayout: "uniform",
      positionY: 78,
      backgroundOpacity: 0,
      outlineColor: "#373d43",
      outlineWidth: 2,
      shadowColor: "#08090b",
      shadowBlur: 9,
      textShadow: true,
      metallicEffect: true,
    },
  },
  {
    id: "noun_pop",
    name: "Noun Pop",
    category: "Social",
    label: "NEW",
    preview: "",
    previewKeyword: "",
    accent: "#A81212",
    description: "Nastaliq Urdu over an oversized Roman Urdu noun.",
    tags: ["Urdu", "Nastaliq", "Keyword"],
    style: {
      fontFamily: "Noto Nastaliq Urdu",
      fontWeight: 400,
      textSize: captionTemplateConfig.noun_pop.default_text_size,
      lineHeight: 1.5,
      textAlign: "center",
      textCase: "none",
      primaryColor: "#FFE600",
      emphasisColor: "#A81212",
      activeTransition: "None",
      wordsPerLine: 3,
      wordLayout: "uniform",
      positionY: 52,
      backgroundOpacity: 0,
      outlineColor: "#000000",
      outlineWidth: 0,
      textShadow: false,
    },
  },
  {
    id: "word_layers",
    name: "Word Layers",
    category: "Social",
    label: "NEW",
    preview: "ویڈیو اپلوڈ کرو",
    previewKeyword: "VIDEO",
    accent: "#F0C010",
    description: "Nastaliq Urdu line over one oversized noun of the sentence.",
    tags: ["Urdu", "Nastaliq", "Roman"],
    style: {
      fontFamily: "Noto Nastaliq Urdu",
      fontWeight: 400,
      textSize: captionTemplateConfig.word_layers.default_text_size,
      lineHeight: 1.5,
      textAlign: "center",
      textCase: "none",
      primaryColor: "#FFFFFF",
      emphasisColor: captionTemplateConfig.word_layers.keyword_color,
      activeTransition: "None",
      wordsPerPage: 6,
      wordsPerLine: 6,
      wordLayout: "uniform",
      positionY: 50,
      backgroundOpacity: 0,
      outlineColor: "#000000",
      outlineWidth: 0,
      textShadow: false,
      metallicEffect: false,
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
      fontWeight: 700,
      textSize: 62,
      letterSpacing: 0,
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
      outlineWidth: 5,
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
      fontFamily: "Merriweather",
      fontWeight: 700,
      textSize: 54,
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
      outlineWidth: 0,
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
      fontFamily: "Anton",
      fontWeight: 400,
      textSize: 84,
      letterSpacing: 0,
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
      outlineWidth: 6,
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
      fontFamily: "Montserrat",
      fontWeight: 700,
      textSize: 62,
      letterSpacing: 0,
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
      outlineWidth: 6,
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
      fontFamily: "Playfair Display",
      fontWeight: 700,
      textSize: 52,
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
      outlineWidth: 0,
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
      fontWeight: 700,
      textSize: 48,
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
      outlineWidth: 0,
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
      fontWeight: 700,
      textSize: 56,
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
      outlineWidth: 4,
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
      fontWeight: 700,
      textSize: 56,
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
      fontFamily: "Montserrat",
      fontWeight: 700,
      textSize: 60,
      letterSpacing: 0,
      lineHeight: 1.15,
      textCase: "uppercase",
      primaryColor: "#ffffff",
      emphasisColor: "#ff9f43",
      activeTransition: "Pop",
      wordsPerLine: 3,
      wordLayout: "staggered",
      positionY: 76,
      backgroundColor: "#111111",
      backgroundOpacity: 0,
      outlineColor: "#000000",
      outlineWidth: 5,
      shadowColor: "#000000",
      shadowBlur: 6,
      borderRadius: 8,
      textShadow: true,
    },
  },

  // ───────────────────────── New templates ─────────────────────────
  {
    id: "highlighter",
    name: "Highlighter Box",
    category: "Social",
    label: "NEW",
    preview: "THIS ONE TRICK SAVES HOURS",
    accent: "#ffe600",
    description: "Solid marker-style box behind every line for maximum readability.",
    tags: ["Box", "Readable", "Marker"],
    style: {
      fontFamily: "Arial",
      fontWeight: 700,
      textSize: 54,
      letterSpacing: 0,
      lineHeight: 1.2,
      textAlign: "center",
      textCase: "uppercase",
      primaryColor: "#111111",
      emphasisColor: "#e11d48",
      activeTransition: "Pop",
      wordsPerLine: 3,
      wordLayout: "last-pop",
      positionY: 78,
      backgroundColor: "#ffe600",
      backgroundOpacity: 100,
      outlineColor: "#000000",
      outlineWidth: 0,
      shadowColor: "#000000",
      shadowBlur: 0,
      borderRadius: 6,
      textShadow: false,
    },
  },
  {
    id: "comic",
    name: "Comic Burst",
    category: "Creative",
    label: "NEW",
    preview: "BOOM WHAT A PLOT TWIST",
    accent: "#ff3b30",
    description: "Thick black outlines and bouncing words, like a comic panel.",
    tags: ["Comic", "Outline", "Loud"],
    style: {
      fontFamily: "Anton",
      fontWeight: 400,
      textSize: 80,
      letterSpacing: 1,
      lineHeight: 1.05,
      textAlign: "center",
      textCase: "uppercase",
      primaryColor: "#ffffff",
      emphasisColor: "#ff3b30",
      activeTransition: "Bounce",
      wordsPerLine: 2,
      wordLayout: "staggered",
      positionY: 74,
      backgroundColor: "#000000",
      backgroundOpacity: 0,
      outlineColor: "#000000",
      outlineWidth: 7,
      shadowColor: "#000000",
      shadowBlur: 6,
      borderRadius: 0,
      textShadow: true,
    },
  },
  {
    id: "study",
    name: "Study Notes",
    category: "Education",
    label: "NEW",
    preview: "Remember this formula for exams",
    accent: "#2563eb",
    description: "Light paper-card captions with dark text for tutorials and lectures.",
    tags: ["Light", "Tutorial", "Friendly"],
    style: {
      fontFamily: "Arial",
      fontWeight: 700,
      textSize: 52,
      letterSpacing: 0,
      lineHeight: 1.3,
      textAlign: "center",
      textCase: "none",
      primaryColor: "#1f2937",
      emphasisColor: "#2563eb",
      activeTransition: "Fade",
      wordsPerLine: 3,
      wordLayout: "center-pop",
      positionY: 82,
      backgroundColor: "#fff8dc",
      backgroundOpacity: 100,
      outlineColor: "#000000",
      outlineWidth: 0,
      shadowColor: "#000000",
      shadowBlur: 8,
      borderRadius: 10,
      textShadow: false,
    },
  },
  {
    id: "sports",
    name: "Stadium Hype",
    category: "Sports",
    label: "NEW",
    preview: "NO LIMITS ONLY WINNERS",
    accent: "#ff3d00",
    description: "Aggressive uppercase with a hot orange glow for fitness and sports.",
    tags: ["Energy", "Fitness", "Aggressive"],
    style: {
      fontFamily: "Montserrat",
      fontWeight: 700,
      textSize: 62,
      letterSpacing: 0,
      lineHeight: 1.05,
      textAlign: "center",
      textCase: "uppercase",
      primaryColor: "#ffffff",
      emphasisColor: "#ff3d00",
      activeTransition: "Zoom",
      wordsPerLine: 2,
      wordLayout: "first-pop",
      positionY: 76,
      backgroundColor: "#0a0a0a",
      backgroundOpacity: 70,
      outlineColor: "#000000",
      outlineWidth: 3,
      shadowColor: "#ff3d00",
      shadowBlur: 10,
      borderRadius: 0,
      textShadow: true,
    },
  },
  {
    id: "luxury",
    name: "Luxe Gold",
    category: "Lifestyle",
    label: "NEW",
    preview: "TIMELESS STYLE NEVER FADES",
    accent: "#d4af37",
    description: "Wide-tracked serif in champagne and gold for fashion and premium brands.",
    tags: ["Premium", "Serif", "Fashion"],
    style: {
      fontFamily: "Playfair Display",
      fontWeight: 400,
      textSize: 50,
      letterSpacing: 2,
      lineHeight: 1.5,
      textAlign: "center",
      textCase: "uppercase",
      primaryColor: "#f5e6c8",
      emphasisColor: "#d4af37",
      activeTransition: "Fade",
      wordsPerLine: 2,
      wordLayout: "last-pop",
      positionY: 80,
      backgroundColor: "#0b0b0b",
      backgroundOpacity: 55,
      outlineColor: "#000000",
      outlineWidth: 1,
      shadowColor: "#000000",
      shadowBlur: 8,
      borderRadius: 0,
      textShadow: false,
    },
  },
  {
    id: "darkstory",
    name: "Dark Story",
    category: "Creative",
    label: "NEW",
    preview: "NOBODY KNEW WHAT WAS WAITING",
    accent: "#dc2626",
    description: "Moody serif with a blood-red glow for mystery and true-crime stories.",
    tags: ["Mystery", "Horror", "Dramatic"],
    style: {
      fontFamily: "Playfair Display",
      fontWeight: 700,
      textSize: 58,
      letterSpacing: 1,
      lineHeight: 1.25,
      textAlign: "center",
      textCase: "uppercase",
      primaryColor: "#e5e5e5",
      emphasisColor: "#dc2626",
      activeTransition: "Fade",
      wordsPerLine: 3,
      wordLayout: "last-pop",
      positionY: 78,
      backgroundColor: "#000000",
      backgroundOpacity: 0,
      outlineColor: "#000000",
      outlineWidth: 4,
      shadowColor: "#dc2626",
      shadowBlur: 14,
      borderRadius: 0,
      textShadow: true,
    },
  },
  {
    id: "terminal",
    name: "Code Terminal",
    category: "Tech",
    label: "NEW",
    preview: "deploy to production now",
    accent: "#4ade80",
    description: "Green monospace on a dark console bar for tech and dev content.",
    tags: ["Dev", "Monospace", "Hacker"],
    style: {
      fontFamily: "monospace",
      fontWeight: 700,
      textSize: 48,
      letterSpacing: 0,
      lineHeight: 1.3,
      textAlign: "left",
      textCase: "lowercase",
      primaryColor: "#4ade80",
      emphasisColor: "#fbbf24",
      activeTransition: "Fade",
      wordsPerLine: 4,
      wordLayout: "alternate-color",
      positionY: 82,
      backgroundColor: "#0d1117",
      backgroundOpacity: 92,
      outlineColor: "#000000",
      outlineWidth: 0,
      shadowColor: "#000000",
      shadowBlur: 6,
      borderRadius: 6,
      textShadow: false,
    },
  },
  {
    id: "news",
    name: "Breaking News",
    category: "Professional",
    label: "NEW",
    preview: "BIG NEWS JUST BROKE TODAY",
    accent: "#b91c1c",
    description: "Solid red lower-third bar with left-aligned headline text.",
    tags: ["News", "Bar", "Headline"],
    style: {
      fontFamily: "Arial",
      fontWeight: 700,
      textSize: 52,
      letterSpacing: 0.5,
      lineHeight: 1.2,
      textAlign: "left",
      textCase: "uppercase",
      primaryColor: "#ffffff",
      emphasisColor: "#fde047",
      activeTransition: "Fade",
      wordsPerLine: 3,
      wordLayout: "last-pop",
      positionY: 86,
      backgroundColor: "#b91c1c",
      backgroundOpacity: 95,
      outlineColor: "#000000",
      outlineWidth: 0,
      shadowColor: "#000000",
      shadowBlur: 4,
      borderRadius: 0,
      textShadow: false,
    },
  },
  {
    id: "festive",
    name: "Festive Pop",
    category: "Social",
    label: "NEW",
    preview: "BIG SALE STARTS RIGHT NOW",
    accent: "#fde047",
    description: "Vibrant crimson badge with yellow highlights for promos and events.",
    tags: ["Promo", "Sale", "Celebration"],
    style: {
      fontFamily: "Montserrat",
      fontWeight: 700,
      textSize: 58,
      letterSpacing: 0,
      lineHeight: 1.1,
      textAlign: "center",
      textCase: "uppercase",
      primaryColor: "#ffffff",
      emphasisColor: "#fde047",
      activeTransition: "Bounce",
      wordsPerLine: 3,
      wordLayout: "center-pop",
      positionY: 76,
      backgroundColor: "#be123c",
      backgroundOpacity: 92,
      outlineColor: "#7f1d1d",
      outlineWidth: 2,
      shadowColor: "#000000",
      shadowBlur: 8,
      borderRadius: 14,
      textShadow: false,
    },
  },
  {
    id: "sunset",
    name: "Sunset Glow",
    category: "Lifestyle",
    label: "NEW",
    preview: "GOLDEN HOURS FEEL LIKE HOME",
    accent: "#ff5e7e",
    description: "Warm peach text with a soft rose glow for vlogs and travel.",
    tags: ["Warm", "Vlog", "Glow"],
    style: {
      fontFamily: "Playfair Display",
      fontWeight: 700,
      textSize: 58,
      letterSpacing: 0.5,
      lineHeight: 1.25,
      textAlign: "center",
      textCase: "none",
      primaryColor: "#ffd1a9",
      emphasisColor: "#ff5e7e",
      activeTransition: "Fade",
      wordsPerLine: 3,
      wordLayout: "last-pop",
      positionY: 78,
      backgroundColor: "#000000",
      backgroundOpacity: 0,
      outlineColor: "#2a1020",
      outlineWidth: 3,
      shadowColor: "#ff5e7e",
      shadowBlur: 16,
      borderRadius: 0,
      textShadow: true,
    },
  },

  // ───────────────────────── More templates ─────────────────────────
  {
    id: "mintpill",
    name: "Mint Pill",
    category: "Social",
    label: "NEW",
    preview: "SMALL HABITS BIG RESULTS",
    accent: "#6ee7b7",
    description: "Rounded white pill with dark text and a fresh mint highlight.",
    tags: ["Pill", "Fresh", "Clean"],
    style: {
      fontFamily: "Arial",
      fontWeight: 700,
      textSize: 54,
      textCase: "uppercase",
      primaryColor: "#0f172a",
      emphasisColor: "#059669",
      activeTransition: "Pop",
      wordsPerLine: 3,
      wordLayout: "center-pop",
      positionY: 78,
      backgroundColor: "#ffffff",
      backgroundOpacity: 96,
      outlineWidth: 0,
      borderRadius: 18,
      shadowBlur: 0,
    },
  },
  {
    id: "streetposter",
    name: "Street Poster",
    category: "Creative",
    label: "NEW",
    preview: "NO RULES JUST VIBES",
    accent: "#ff2d95",
    description: "Heavy outlined Impact letters with a hot magenta punch.",
    tags: ["Urban", "Outline", "Loud"],
    style: {
      fontFamily: "Anton",
      fontWeight: 400,
      textSize: 82,
      letterSpacing: 0,
      lineHeight: 1.05,
      textCase: "uppercase",
      primaryColor: "#ffffff",
      emphasisColor: "#ff2d95",
      activeTransition: "Zoom",
      wordsPerLine: 2,
      wordLayout: "alternate-color",
      positionY: 74,
      outlineColor: "#000000",
      outlineWidth: 7,
      shadowBlur: 0,
      borderRadius: 0,
    },
  },
  {
    id: "taglabel",
    name: "Tag Label",
    category: "Professional",
    label: "NEW",
    preview: "FOUR STEPS TO GROW FASTER",
    accent: "#f8fafc",
    description: "Sharp black label strip with white text, like a product tag.",
    tags: ["Label", "Sharp", "Business"],
    style: {
      fontFamily: "Arial",
      fontWeight: 700,
      textSize: 50,
      letterSpacing: 1.5,
      textCase: "uppercase",
      primaryColor: "#ffffff",
      emphasisColor: "#38bdf8",
      activeTransition: "Slide L/R",
      wordsPerLine: 4,
      wordLayout: "last-pop",
      positionY: 84,
      backgroundColor: "#000000",
      backgroundOpacity: 90,
      outlineWidth: 0,
      borderRadius: 0,
      shadowBlur: 0,
    },
  },
  {
    id: "lavender",
    name: "Lavender Dream",
    category: "Lifestyle",
    label: "NEW",
    preview: "SOFT MORNINGS SLOW DAYS",
    accent: "#c4b5fd",
    description: "Dreamy serif in lavender with a gentle violet glow.",
    tags: ["Soft", "Dreamy", "Aesthetic"],
    style: {
      fontFamily: "Playfair Display",
      fontWeight: 700,
      textSize: 58,
      letterSpacing: 1,
      lineHeight: 1.3,
      textCase: "none",
      primaryColor: "#ede9fe",
      emphasisColor: "#c084fc",
      activeTransition: "Fade",
      wordsPerLine: 3,
      wordLayout: "last-pop",
      positionY: 78,
      outlineWidth: 3,
      shadowColor: "#a78bfa",
      shadowBlur: 16,
      borderRadius: 0,
      textShadow: true,
      outlineColor: "#2e1065",
    },
  },
  {
    id: "cyberyellow",
    name: "Cyber Yellow",
    category: "Tech",
    label: "NEW",
    preview: "SYSTEM UPDATE COMPLETE",
    accent: "#facc15",
    description: "Yellow monospace on a black bar with a futuristic feel.",
    tags: ["Futuristic", "Mono", "Sharp"],
    style: {
      fontFamily: "monospace",
      fontWeight: 700,
      textSize: 50,
      letterSpacing: 2,
      textCase: "uppercase",
      primaryColor: "#facc15",
      emphasisColor: "#ffffff",
      activeTransition: "Focus",
      wordsPerLine: 3,
      wordLayout: "alternate-color",
      positionY: 82,
      backgroundColor: "#000000",
      backgroundOpacity: 88,
      outlineWidth: 0,
      borderRadius: 2,
      shadowBlur: 0,
    },
  },
  {
    id: "vintagefilm",
    name: "Vintage Film",
    category: "Creative",
    label: "NEW",
    preview: "Once upon a quiet summer",
    accent: "#e7d9b8",
    description: "Cream lowercase serif with letterbox bars, like an old movie.",
    tags: ["Film", "Cream", "Nostalgic"],
    style: {
      fontFamily: "Merriweather",
      fontWeight: 400,
      textSize: 52,
      letterSpacing: 0.5,
      lineHeight: 1.35,
      textCase: "lowercase",
      primaryColor: "#f1e6c9",
      emphasisColor: "#ffffff",
      activeTransition: "Fade",
      wordsPerLine: 4,
      wordLayout: "uniform",
      positionY: 82,
      outlineColor: "#1a140a",
      outlineWidth: 3,
      shadowBlur: 0,
      borderRadius: 0,
    },
  },
  {
    id: "candypop",
    name: "Candy Pop",
    category: "Social",
    label: "NEW",
    preview: "SWEET MOMENTS ONLY",
    accent: "#f472b6",
    description: "Bubblegum pink box with white bold text and a bouncy feel.",
    tags: ["Pink", "Cute", "Playful"],
    style: {
      fontFamily: "Montserrat",
      fontWeight: 700,
      textSize: 56,
      letterSpacing: 0,
      textCase: "uppercase",
      primaryColor: "#ffffff",
      emphasisColor: "#fef08a",
      activeTransition: "Pop",
      wordsPerLine: 3,
      wordLayout: "center-pop",
      positionY: 76,
      backgroundColor: "#ec4899",
      backgroundOpacity: 95,
      outlineWidth: 0,
      borderRadius: 20,
      shadowBlur: 0,
    },
  },
  {
    id: "slidestory",
    name: "Slide Story",
    category: "Lifestyle",
    label: "NEW",
    preview: "Swipe up for the full story",
    accent: "#ffffff",
    description: "Light, modern text that slides up softly, built for stories.",
    tags: ["Light", "Smooth", "Story"],
    style: {
      fontFamily: "Arial",
      fontWeight: 700,
      textSize: 56,
      letterSpacing: 0.5,
      textCase: "none",
      primaryColor: "#ffffff",
      emphasisColor: "#fcd34d",
      activeTransition: "Slide U/D",
      wordsPerLine: 4,
      wordLayout: "last-pop",
      positionY: 80,
      outlineWidth: 4,
      shadowBlur: 6,
      textShadow: true,
      borderRadius: 0,
    },
  },
  {
    id: "iceblue",
    name: "Ice Blue",
    category: "Creative",
    label: "NEW",
    preview: "COLD FOCUS CLEAR MIND",
    accent: "#7dd3fc",
    description: "Frosty blue letters with a cool glow and a focus-in effect.",
    tags: ["Frost", "Glow", "Calm"],
    style: {
      fontFamily: "Arial",
      fontWeight: 700,
      textSize: 58,
      letterSpacing: 2,
      textCase: "uppercase",
      primaryColor: "#e0f2fe",
      emphasisColor: "#38bdf8",
      activeTransition: "Focus",
      wordsPerLine: 3,
      wordLayout: "center-pop",
      positionY: 76,
      outlineColor: "#082f49",
      outlineWidth: 4,
      shadowColor: "#38bdf8",
      shadowBlur: 16,
      textShadow: true,
      borderRadius: 0,
    },
  },
  {
    id: "hustlegold",
    name: "Hustle Gold",
    category: "Podcast",
    label: "NEW",
    preview: "BUILD THE LIFE YOU WANT",
    accent: "#fbbf24",
    description: "Black box with gold highlight words for business and motivation.",
    tags: ["Gold", "Motivation", "Bold"],
    style: {
      fontFamily: "Montserrat",
      fontWeight: 700,
      textSize: 58,
      letterSpacing: 0,
      textCase: "uppercase",
      primaryColor: "#ffffff",
      emphasisColor: "#fbbf24",
      activeTransition: "Scale",
      wordsPerLine: 3,
      wordLayout: "last-pop",
      positionY: 80,
      backgroundColor: "#000000",
      backgroundOpacity: 82,
      outlineWidth: 0,
      borderRadius: 8,
      shadowBlur: 0,
    },
  },
  {
    id: "whisper",
    name: "Whisper",
    category: "Professional",
    label: "NEW",
    preview: "less noise more meaning",
    accent: "#e5e7eb",
    description: "Quiet lowercase captions with a light weight and no decoration.",
    tags: ["Quiet", "Minimal", "Elegant"],
    style: {
      fontFamily: "Arial",
      fontWeight: 400,
      textSize: 50,
      letterSpacing: 1,
      lineHeight: 1.4,
      textCase: "lowercase",
      primaryColor: "#f3f4f6",
      emphasisColor: "#ffffff",
      activeTransition: "Fade",
      wordsPerLine: 4,
      wordLayout: "uniform",
      positionY: 86,
      outlineWidth: 3,
      shadowBlur: 5,
      textShadow: true,
      borderRadius: 0,
    },
  },
  {
    id: "redalert",
    name: "Red Alert",
    category: "Sports",
    label: "NEW",
    preview: "FINAL SECONDS ANYTHING GOES",
    accent: "#ef4444",
    description: "Hard white text with a red outline for tense, high-energy clips.",
    tags: ["Intense", "Red", "Action"],
    style: {
      fontFamily: "Anton",
      fontWeight: 400,
      textSize: 78,
      letterSpacing: 0.5,
      lineHeight: 1.05,
      textCase: "uppercase",
      primaryColor: "#ffffff",
      emphasisColor: "#ef4444",
      activeTransition: "Zoom",
      wordsPerLine: 2,
      wordLayout: "first-pop",
      positionY: 74,
      outlineColor: "#450a0a",
      outlineWidth: 6,
      shadowColor: "#ef4444",
      shadowBlur: 12,
      textShadow: true,
      borderRadius: 0,
    },
  },
];

const categories = [
  "All",
  ...Array.from(new Set(templates.map((template) => template.category))),
];

// ───────────────────────── Preview clips ─────────────────────────

/**
 * Where the preview clips live. Set NEXT_PUBLIC_TEMPLATE_CLIPS_URL to the public
 * R2 folder URL. Without it, clips load from frontend/public/template-clips.
 */
const CLIP_BASE_URL = (
  process.env.NEXT_PUBLIC_TEMPLATE_CLIPS_URL || "/template-clips"
).replace(/\/+$/, "");

/**
 * Raise this number whenever a clip is replaced under the same file name, so
 * browsers and Cloudflare fetch the new file instead of their cached copy.
 */
const CLIP_VERSION = "2";

/**
 * Each name needs a <name>.mp4 and a <name>.jpg (poster) in the clips folder.
 * Footage: Intel IoT DevKit sample-videos (CC BY 4.0), cropped, shortened and
 * colour adjusted. https://github.com/intel-iot-devkit/sample-videos
 */
const PREVIEW_CLIPS = [
  "man",
  "woman",
  "drive",
  "duo",
  "shop",
  "woman2",
  "worker",
  "man2",
  "drive2",
];

/**
 * Templates with their own preview clip. Upload <name>.mp4 and <name>.jpg to the
 * same clips folder (R2) as the shared clips.
 */
const OWN_PREVIEW_CLIPS: Record<string, string> = {
  word_layers: "word-layers",
};

/** Clip URL without extension. Shared clips rotate over the remaining templates. */
const clipUrlByTemplateId = new Map<string, string>([
  ...templates
    .filter((template) => !OWN_PREVIEW_CLIPS[template.id])
    .map((template, index): [string, string] => [
      template.id,
      `${CLIP_BASE_URL}/${PREVIEW_CLIPS[index % PREVIEW_CLIPS.length]}`,
    ]),
  ...Object.entries(OWN_PREVIEW_CLIPS).map(([id, name]): [string, string] => [
    id,
    `${CLIP_BASE_URL}/${name}`,
  ]),
]);

const layoutNames: Record<WordLayout, string> = {
  uniform: "Uniform",
  "center-pop": "Center pop",
  "first-pop": "First pop",
  "last-pop": "Last pop",
  "alternate-color": "Alternate color",
  staggered: "Staggered",
};

// ───────────────────────── Helpers ─────────────────────────

/** Full style a template produces: base defaults first, so templates never inherit leftovers. */
function resolveStyle(template: Template): Partial<TemplateStyle> {
  return { ...baseStyle, ...template.style };
}

function stripUndefined<T extends object>(value: T): Partial<T> {
  return Object.fromEntries(
    Object.entries(value).filter(([, entry]) => entry !== undefined),
  ) as Partial<T>;
}

function hexToRgba(hex: string, opacityPercent: number): string {
  const clean = hex.replace("#", "");
  const full =
    clean.length === 3
      ? clean
          .split("")
          .map((char) => char + char)
          .join("")
      : clean;

  if (!/^[0-9a-fA-F]{6}$/.test(full)) return "transparent";

  const value = parseInt(full, 16);
  const alpha = Math.min(Math.max(opacityPercent, 0), 100) / 100;

  return `rgba(${(value >> 16) & 255}, ${(value >> 8) & 255}, ${value & 255}, ${alpha})`;
}

function chunkWords(words: string[], size: number): string[][] {
  const rows: string[][] = [];
  for (let i = 0; i < words.length; i += size) {
    rows.push(words.slice(i, i + size));
  }
  return rows;
}

function nextPresetName(existing: SavedPreset[]): string {
  const used = new Set(existing.map((preset) => preset.name));
  let n = existing.length + 1;
  while (used.has(`My Preset ${n}`)) n += 1;
  return `My Preset ${n}`;
}

function loadPresets(): SavedPreset[] {
  try {
    const raw = window.localStorage.getItem(PRESET_STORAGE_KEY);
    if (!raw) return [];

    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];

    return parsed.filter(
      (item): item is SavedPreset =>
        typeof item === "object" &&
        item !== null &&
        typeof (item as SavedPreset).name === "string" &&
        typeof (item as SavedPreset).style === "object" &&
        (item as SavedPreset).style !== null,
    );
  } catch {
    return [];
  }
}

/** Card summary line, e.g. "Center pop, 3 words per line, pop". */
function describeStyle(style: Partial<TemplateStyle>): string {
  const parts = [
    layoutNames[style.wordLayout ?? "uniform"],
    `${style.wordsPerLine ?? 3} words per line`,
  ];
  const motion = style.activeTransition ?? "None";
  if (motion !== "None") parts.push(motion.toLowerCase());
  return parts.join(", ");
}

/**
 * Converts a pixel size designed for a 360px wide card into container units,
 * so captions keep the same proportions at any panel width.
 */
function cq(px: number): string {
  return `${(px / 3.6).toFixed(3)}cqw`;
}

/** Caption outline + shadow or glow, scaled for the preview card. */
function getTextEffects(style: Partial<TemplateStyle>): CSSProperties {
  const outlineWidth = style.outlineWidth ?? 0;
  const blur = Math.min(style.shadowBlur ?? 0, 20);
  const shadowColor = style.shadowColor ?? "#000000";

  let textShadow = "none";
  if (style.textShadow && blur > 0) {
    textShadow =
      shadowColor === "#000000"
        ? `0 ${cq(2.6)} ${cq(blur * 0.52)} rgba(0, 0, 0, 0.6)`
        : `0 0 ${cq(blur * 0.78)} ${shadowColor}`;
  }

  return {
    textShadow,
    paintOrder: "stroke fill",
    WebkitTextStroke:
      outlineWidth > 0
        ? `${cq(outlineWidth * 0.72)} ${style.outlineColor ?? "#000000"}`
        : undefined,
  };
}

type WordVisual = {
  scale: number;
  color: string;
  weight: number;
  offsetY: number;
};

function getWordVisual(
  layout: WordLayout,
  index: number,
  total: number,
  style: Partial<TemplateStyle>,
): WordVisual {
  const emphasisColor = style.emphasisColor ?? "#22c55e";
  const normalColor = style.primaryColor ?? "#ffffff";

  const visual: WordVisual = {
    scale: 1,
    color: normalColor,
    weight: style.fontWeight ?? 700,
    offsetY: 0,
  };

  switch (layout) {
    case "center-pop":
      if (index === Math.floor(total / 2)) {
        visual.scale = 1.3;
        visual.color = emphasisColor;
        visual.weight = 900;
      }
      break;

    case "first-pop":
      if (index === 0) {
        visual.scale = 1.3;
        visual.color = emphasisColor;
        visual.weight = 900;
      }
      break;

    case "last-pop":
      if (index === total - 1) {
        visual.scale = 1.3;
        visual.color = emphasisColor;
        visual.weight = 900;
      }
      break;

    case "alternate-color":
      if (index % 2 === 1) visual.color = emphasisColor;
      if (index === Math.floor(total / 2)) {
        visual.scale = 1.15;
        visual.weight = 900;
      }
      break;

    case "staggered":
      if (index % 2 === 0) {
        visual.scale = 1.15;
        visual.color = emphasisColor;
        visual.offsetY = -1;
      } else {
        visual.scale = 0.85;
        visual.offsetY = 1;
      }
      break;

    case "uniform":
    default:
      break;
  }

  return visual;
}

// ───────────────────────── Preview motion ─────────────────────────

const WORD_SECONDS = 0.45;
const TAIL_SECONDS = 0.7;
const ENTER_SECONDS = 0.28;
const FRAME_MS = 40;

/** Ease-out with a small overshoot, used by the pop and bounce motions. */
function easeOutBack(progress: number): number {
  const p = progress - 1;
  return 1 + 2.7 * p * p * p + 1.7 * p * p;
}

/** Entrance motion of a caption line, `age` seconds after it appeared. */
function getLineMotion(transition: string, age: number): CSSProperties {
  const progress = Math.min(1, Math.max(0, age / ENTER_SECONDS));
  if (progress >= 1) return {};

  const eased = 1 - (1 - progress) * (1 - progress);

  switch (transition) {
    case "Fade":
      return { opacity: eased };
    case "Pop":
    case "Scale":
      return {
        opacity: Math.min(1, progress * 3),
        transform: `scale(${0.5 + 0.5 * easeOutBack(progress)})`,
      };
    case "Bounce":
      return {
        transform: `translateY(${cq((1 - easeOutBack(progress)) * 34)})`,
      };
    case "Zoom":
      return { opacity: eased, transform: `scale(${1.7 - 0.7 * eased})` };
    case "Slide L/R":
      return { opacity: eased, transform: `translateX(${cq((eased - 1) * 78)})` };
    case "Slide U/D":
      return { opacity: eased, transform: `translateY(${cq((1 - eased) * 44)})` };
    case "Focus":
      return {
        opacity: 0.3 + 0.7 * eased,
        filter: `blur(${(1 - eased) * 7}px)`,
      };
    default:
      return {};
  }
}

/** Seconds since `running` became true. Stays at 0 while stopped. */
function usePreviewClock(running: boolean): number {
  const [time, setTime] = useState(0);

  useEffect(() => {
    if (!running) return;

    const start = performance.now();
    let last = 0;
    let frame = 0;

    const tick = (now: number) => {
      frame = requestAnimationFrame(tick);
      if (now - last < FRAME_MS) return;
      last = now;
      setTime(Math.max(0, (now - start) / 1000));
    };

    frame = requestAnimationFrame(tick);

    return () => {
      cancelAnimationFrame(frame);
      setTime(0);
    };
  }, [running]);

  return time;
}

// ───────────────────────── Preview component ─────────────────────────

function TemplatePreview({ template }: { template: Template }) {
  const frameRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const [playing, setPlaying] = useState(false);
  const time = usePreviewClock(playing);

  // Play only while the card is on screen, and never with reduced motion on.
  useEffect(() => {
    const frame = frameRef.current;
    if (!frame) return;

    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
    let visible = false;

    const update = () => setPlaying(visible && !reducedMotion.matches);

    const observer = new IntersectionObserver(
      (entries) => {
        visible = entries[entries.length - 1].intersectionRatio >= 0.6;
        update();
      },
      { threshold: [0, 0.6] },
    );

    observer.observe(frame);
    reducedMotion.addEventListener("change", update);

    return () => {
      observer.disconnect();
      reducedMotion.removeEventListener("change", update);
    };
  }, []);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;

    if (playing) {
      video.muted = true;
      video.play().catch(() => {
        // Autoplay blocked or clip missing: the poster image stays visible.
      });
    } else {
      video.pause();
    }
  }, [playing]);

  const style = resolveStyle(template);
  const layout: WordLayout = style.wordLayout ?? "uniform";
  const transition = style.activeTransition ?? "None";
  const clipUrl =
    clipUrlByTemplateId.get(template.id) ?? `${CLIP_BASE_URL}/${PREVIEW_CLIPS[0]}`;

  // Which caption line is showing right now.
  const words = template.preview.split(/\s+/);
  const wordsPerLine = Math.max(1, style.wordsPerLine ?? 3);
  const lines = chunkWords(words, wordsPerLine);
  const duration = words.length * WORD_SECONDS + TAIL_SECONDS;
  const now = time % duration;
  const spokenIndex = Math.min(
    words.length - 1,
    Math.floor(now / WORD_SECONDS),
  );
  const lineIndex = Math.floor(spokenIndex / wordsPerLine);
  const line = lines[lineIndex];
  const lineAge = now - lineIndex * wordsPerLine * WORD_SECONDS;

  const keyword = template.previewKeyword;
  const isLayered = template.id === "word_layers";
  const hasKeyword = Boolean(keyword);
  const basePx = hasKeyword
    ? 27
    : Math.min(Math.max((style.textSize ?? 60) * 0.325, 18), 28);

  const boxOpacity = style.backgroundOpacity ?? 0;
  const hasBox = boxOpacity > 0;
  const textEffects = getTextEffects(
    hasKeyword && !isLayered ? { ...style, outlineWidth: 3 } : style,
  );
  const isRtl = /[\u0600-\u06FF]/.test(template.preview);

  const align = style.textAlign ?? "center";
  const justify =
    align === "left" ? "flex-start" : align === "right" ? "flex-end" : "center";

  const captionStyle: CSSProperties = {
    fontFamily: `${style.fontFamily ?? "Arial"}, sans-serif`,
    fontSynthesis: "none",
    lineHeight: hasKeyword ? 2 : style.lineHeight,
    textTransform: style.textCase ?? "none",
    letterSpacing: cq((style.letterSpacing ?? 0) * 0.4),
    justifyContent: justify,
    columnGap: cq(8.5),
    backgroundColor: hasBox
      ? hexToRgba(style.backgroundColor ?? "#000000", boxOpacity)
      : "transparent",
    padding: hasBox ? `${cq(5)} ${cq(10)}` : 0,
    borderRadius: cq(Math.min(style.borderRadius ?? 0, 16)),
    ...(playing ? getLineMotion(transition, lineAge) : {}),
  };

  return (
    <div
      ref={frameRef}
      className="sk-thumb relative aspect-video w-full overflow-hidden bg-[#26262a]"
      style={{ containerType: "inline-size" }}
    >
      <video
        ref={videoRef}
        src={`${clipUrl}.mp4?v=${CLIP_VERSION}`}
        poster={`${clipUrl}.jpg?v=${CLIP_VERSION}`}
        muted
        loop
        playsInline
        preload="none"
        aria-hidden="true"
        tabIndex={-1}
        className="pointer-events-none absolute inset-0 h-full w-full object-cover"
      />

      {/* Live caption */}
      <div
        className="pointer-events-none absolute inset-x-3 flex -translate-y-1/2"
        style={{
          top: `${hasKeyword ? 74 : Math.min(style.positionY ?? 80, 80)}%`,
          justifyContent: justify,
        }}
      >
        <div
          dir={isRtl ? "rtl" : "ltr"}
          className="relative flex max-w-full flex-wrap items-center"
          style={captionStyle}
        >
          {keyword && (
            <span
              className="absolute left-1/2 top-[58%] -translate-x-1/2 -translate-y-1/2 whitespace-nowrap leading-none"
              style={{
                fontFamily: isLayered ? '"Bebas Neue", sans-serif' : "Anton, sans-serif",
                opacity: isLayered ? captionTemplateConfig.word_layers.keyword_opacity : 1,
                fontSize: cq(70),
                color: style.emphasisColor,
              }}
            >
              {keyword}
            </span>
          )}

          {line.map((word, wordIndex) => {
            const visual = getWordVisual(layout, wordIndex, line.length, style);
            const wordAge =
              now - (lineIndex * wordsPerLine + wordIndex) * WORD_SECONDS;

            let scale = 1;
            let opacity = 1;
            if (playing && transition === "Word Pop") {
              const progress = Math.min(1, Math.max(0, wordAge / 0.2));
              scale = 0.6 + 0.4 * easeOutBack(progress);
              opacity = wordAge < 0 ? 0 : 1;
            } else if (
              playing &&
              !hasKeyword &&
              lineAge >= ENTER_SECONDS &&
              wordAge >= 0 &&
              wordAge < WORD_SECONDS
            ) {
              // Small pulse on the word being spoken.
              scale =
                1 + 0.07 * Math.sin(Math.min(1, wordAge / 0.3) * Math.PI);
            }

            return (
              <span
                key={`${template.id}-${lineIndex}-${wordIndex}`}
                style={{
                  position: "relative",
                  display: "inline-block",
                  ...(style.metallicEffect
                    ? silverChromeTextStyle()
                    : { color: visual.color, ...textEffects }),
                  fontSize: cq(basePx * visual.scale),
                  fontWeight: visual.weight,
                  opacity,
                  transform: `translateY(${visual.offsetY}px) scale(${scale})`,
                }}
              >
                {word}
              </span>
            );
          })}
        </div>
      </div>

      {template.label && (
        <span className="pointer-events-none absolute left-2.5 top-2.5 rounded-md bg-black/70 px-2 py-0.5 text-[11px] font-semibold text-white">
          {template.label === "POPULAR" ? "Popular" : "New"}
        </span>
      )}
    </div>
  );
}

// ───────────────────────── Main component ─────────────────────────

export default function TemplatesTab({
  onApplyStyle,
  currentStyle,
  selectedTemplateId,
  onSelectTemplate,
  templateBusy,
}: {
  onApplyStyle: (style: Partial<TemplateStyle>) => void;
  currentStyle?: Partial<TemplateStyle>;
  selectedTemplateId: string | null;
  onSelectTemplate: (templateId: string | null) => Promise<boolean>;
  templateBusy: boolean;
}) {
  const [presets, setPresets] = useState<SavedPreset[]>([]);
  const [presetsHydrated, setPresetsHydrated] = useState(false);
  const [category, setCategory] = useState("All");
  const [showPresets, setShowPresets] = useState(true);

  // Load saved presets once on the client (avoids SSR/hydration mismatch).
  useEffect(() => {
    setPresets(loadPresets());
    setPresetsHydrated(true);
  }, []);

  // Persist presets, but only after the initial load so we never overwrite with [].
  useEffect(() => {
    if (!presetsHydrated) return;
    try {
      window.localStorage.setItem(PRESET_STORAGE_KEY, JSON.stringify(presets));
    } catch {
      // Storage full or blocked (private mode): presets stay in memory only.
    }
  }, [presets, presetsHydrated]);

  const filteredTemplates =
    category === "All"
      ? templates
      : templates.filter((template) => template.category === category);

  const handleApply = async (template: Template) => {
    const removing = selectedTemplateId === template.id;
    if (!(await onSelectTemplate(removing ? null : template.id))) return;
    onApplyStyle(removing ? baseStyle : resolveStyle(template));
  };

  const handleSavePreset = () => {
    const style: Partial<TemplateStyle> = {
      ...baseStyle,
      ...stripUndefined(currentStyle ?? {}),
    };

    setPresets((previous) => [
      ...previous,
      { name: nextPresetName(previous), style },
    ]);

    setShowPresets(true);
  };

  const handleDeletePreset = (index: number) => {
    setPresets((previous) => previous.filter((_, i) => i !== index));
  };

  const handleApplyPreset = async (preset: SavedPreset) => {
    if (!(await onSelectTemplate(null))) return;
    onApplyStyle({ ...preset.style });
  };

  return (
    <div className="space-y-4 text-white">
      {/* Saved presets */}
      <section className="sk-card cursor-default p-2.5">
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => setShowPresets((previous) => !previous)}
            className="flex items-center gap-2 text-left"
          >
            <span className="sk-well flex h-7 w-7 items-center justify-center text-green-400">
              <svg
                viewBox="0 0 24 24"
                className="h-3.5 w-3.5"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.8"
              >
                <path d="M5 3h12l4 4v14H3V3h2Z" />
                <path d="M7 3v6h10V3M7 21v-8h10v8" />
              </svg>
            </span>

            <span>
              <span className="block text-xs font-bold">My Presets</span>
              <span className="block text-[11px] text-gray-400">
                {presets.length} saved styles
              </span>
            </span>
          </button>

          <button
            type="button"
            onClick={handleSavePreset}
            className="sk-btn px-2.5 py-1 text-[11px]"
          >
            + Save current
          </button>
        </div>

        {showPresets && (
          <div className="mt-2.5">
            {presets.length === 0 ? (
              <p className="sk-well px-3 py-3 text-center text-[11px] text-gray-400">
                Apply a style, then save it here.
              </p>
            ) : (
              <div className="grid grid-cols-2 gap-1.5">
                {presets.map((preset, index) => (
                  <div
                    key={`${preset.name}-${index}`}
                    className="sk-well flex min-w-0 items-center gap-2 px-2 py-1.5"
                  >
                    <button
                      type="button"
                      onClick={() => handleApplyPreset(preset)}
                      className="min-w-0 flex-1 truncate text-left text-[11px] font-medium hover:text-green-400"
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
        <div className="mb-2.5 flex items-center justify-between">
          <div>
            <h3 className="text-[13px] font-bold">
              Caption Templates
            </h3>
            <p className="mt-0.5 text-[11px] text-gray-400">
              A distinct look, layout and motion for every style.
            </p>
          </div>

          <span
            className="sk-lcd px-2 py-1.5 text-[10px]"
            aria-label={`${filteredTemplates.length} styles`}
          >
            {filteredTemplates.length}
          </span>
        </div>

        {/* Category filters */}
        <div className="mb-2 flex gap-1.5 overflow-x-auto pb-2 scrollbar-hide">
          {categories.map((item) => (
            <button
              type="button"
              key={item}
              onClick={() => setCategory(item)}
              aria-pressed={category === item}
              className={`sk-btn shrink-0 px-2.5 py-1 text-[11px] ${category === item ? "sk-btn-on" : ""}`}
            >
              {item}
            </button>
          ))}
        </div>

        {/* Template cards */}
        <div className="grid grid-cols-1 gap-3 px-0.5">
          {filteredTemplates.map((template) => {
            const selected = selectedTemplateId === template.id;

            return (
              <button
                type="button"
                key={template.id}
                onClick={() => handleApply(template)}
                disabled={templateBusy}
                aria-pressed={selected}
                aria-label={`${selected ? "Remove" : "Apply"} ${template.name} template`}
                className={`sk-card group min-w-0 p-1.5 text-left ${selected ? "sk-card-on" : ""}`}
              >
                {/* Video preview with live captions */}
                <TemplatePreview template={template} />

                {/* Name and style summary */}
                <div className="flex items-center justify-between gap-3.5 px-1.5 pb-1.5 pt-2">
                  <div className="min-w-0">
                    <span className="block truncate text-sm font-bold">
                      {template.name}
                    </span>
                    <span className="mt-0.5 block text-xs text-gray-400">
                      {describeStyle(resolveStyle(template))}
                    </span>
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      </section>
    </div>
  );
}