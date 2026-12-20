"use client";

import { useEffect, useState, type CSSProperties } from "react";
import { silverChromeTextStyle } from "@/components/caption-editor/captionTextEffects";
import nounPopConfig from "../../../../shared/caption_templates.json";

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

type PreviewDecorationType =
  | "none"
  | "neon-corners"
  | "pixels"
  | "bubbles"
  | "archive"
  | "podcast-tag"
  | "letterbox"
  | "live"
  | "terminal"
  | "stripes"
  | "confetti"
  | "notebook"
  | "gold-frame"
  | "burst"
  | "fog";

type Template = {
  id: string;
  name: string;
  category: string;
  label?: "NEW" | "POPULAR";
  preview: string;
  accent: string;
  description: string;
  tags: string[];
  /** Preview-only visuals (card background + overlay decoration). */
  theme: {
    background: string;
    decoration: PreviewDecorationType;
  };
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
    theme: {
      background: "linear-gradient(135deg, #526454, #26352d 55%, #131d19)",
      decoration: "none",
    },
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
    theme: {
      background:
        "radial-gradient(ellipse at 50% 45%, #402065 0%, #15142d 45%, #080b15 100%)",
      decoration: "neon-corners",
    },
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
    theme: {
      background: "linear-gradient(145deg, #30343a, #111316 58%, #08090b)",
      decoration: "none",
    },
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
    preview: "کباب پہ پگھل جاتے ہیں",
    accent: "#A81212",
    description: "Nastaliq Urdu over an oversized Roman Urdu noun.",
    tags: ["Urdu", "Nastaliq", "Keyword"],
    theme: {
      background: "linear-gradient(145deg, #332521, #151213 58%, #08090b)",
      decoration: "none",
    },
    style: {
      fontFamily: "Noto Nastaliq Urdu",
      fontWeight: 400,
      textSize: nounPopConfig.noun_pop.default_text_size,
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
    id: "pixelated",
    name: "Pixelated",
    category: "Gaming",
    label: "NEW",
    preview: "READY PLAYER LEVEL UP",
    accent: "#55ff70",
    description: "Retro gaming typography with oversized words.",
    tags: ["Retro", "Gaming", "Bold"],
    theme: {
      background:
        "radial-gradient(ellipse at 25% 20%, #4521a1 0%, #16152d 45%, #090b12 100%)",
      decoration: "pixels",
    },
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
    theme: {
      background: "linear-gradient(135deg, #655037, #29271e 45%, #151716)",
      decoration: "none",
    },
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
    theme: {
      background: "linear-gradient(135deg, #2a2114, #111315 55%, #44331c)",
      decoration: "none",
    },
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
    theme: {
      background:
        "radial-gradient(ellipse at 50% 15%, #6a3769, #272039 60%, #111219)",
      decoration: "bubbles",
    },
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
    theme: {
      background: "linear-gradient(135deg, #45403c, #171a1a 55%, #292321)",
      decoration: "letterbox",
    },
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
    theme: {
      background: "linear-gradient(135deg, #5b5b5b, #292929 55%, #151515)",
      decoration: "archive",
    },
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
    theme: {
      background: "linear-gradient(135deg, #283b45, #172127 55%, #0b1116)",
      decoration: "none",
    },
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
    theme: {
      background: "radial-gradient(ellipse at 50% 0%, #20492f, #151b19 65%, #0a0c0b)",
      decoration: "podcast-tag",
    },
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
    theme: {
      background:
        "radial-gradient(ellipse at 50% 20%, #663b18, #25201b 60%, #101010)",
      decoration: "none",
    },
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
    theme: {
      background: "linear-gradient(135deg, #3a3f4b, #1d2027 55%, #101216)",
      decoration: "none",
    },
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
    theme: {
      background:
        "radial-gradient(ellipse at 50% 50%, #5a1f1b 0%, #24161a 60%, #0e0d12 100%)",
      decoration: "burst",
    },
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
    theme: {
      background: "linear-gradient(135deg, #2f3d55, #1b2433 55%, #0f141d)",
      decoration: "notebook",
    },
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
    theme: {
      background: "linear-gradient(135deg, #3b1a0e, #151212 55%, #0a0a0a)",
      decoration: "stripes",
    },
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
    theme: {
      background: "linear-gradient(135deg, #2b2418, #121110 55%, #0a0a0a)",
      decoration: "gold-frame",
    },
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
    theme: {
      background: "linear-gradient(135deg, #2a2a2e, #101012 55%, #050506)",
      decoration: "fog",
    },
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
    theme: {
      background: "linear-gradient(135deg, #161b22, #0d1117 55%, #070a0e)",
      decoration: "terminal",
    },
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
    theme: {
      background: "linear-gradient(135deg, #3a3f47, #1a1d22 55%, #0d0f12)",
      decoration: "live",
    },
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
    theme: {
      background:
        "radial-gradient(ellipse at 50% 10%, #5b1a3a, #231524 60%, #0f0a14)",
      decoration: "confetti",
    },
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
    theme: {
      background: "linear-gradient(135deg, #7a3b3b, #2e1e2b 55%, #14101c)",
      decoration: "none",
    },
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
    theme: {
      background: "linear-gradient(135deg, #2c4a44, #16262a 55%, #0c1317)",
      decoration: "none",
    },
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
    theme: {
      background: "linear-gradient(135deg, #3a1530, #170f1e 55%, #0b0a10)",
      decoration: "stripes",
    },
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
    theme: {
      background: "linear-gradient(135deg, #4b5563, #1f2937 55%, #0f141b)",
      decoration: "none",
    },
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
    theme: {
      background: "linear-gradient(135deg, #4c3a73, #231c3a 55%, #100d1c)",
      decoration: "bubbles",
    },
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
    theme: {
      background: "linear-gradient(135deg, #1f2937, #0b0f14 55%, #050709)",
      decoration: "neon-corners",
    },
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
    theme: {
      background: "linear-gradient(135deg, #5a4b36, #2a241b 55%, #14110d)",
      decoration: "letterbox",
    },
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
    theme: {
      background: "linear-gradient(135deg, #5b2a52, #271a30 55%, #130e1c)",
      decoration: "confetti",
    },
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
    theme: {
      background: "linear-gradient(135deg, #3f5260, #1d2a33 55%, #0e1418)",
      decoration: "none",
    },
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
    theme: {
      background: "linear-gradient(135deg, #1e4a63, #0f2233 55%, #070f18)",
      decoration: "fog",
    },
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
    theme: {
      background: "linear-gradient(135deg, #3a2f14, #17140d 55%, #0a0907)",
      decoration: "podcast-tag",
    },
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
    theme: {
      background: "linear-gradient(135deg, #3b4148, #1c2025 55%, #0e1114)",
      decoration: "none",
    },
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
    theme: {
      background: "linear-gradient(135deg, #4a1414, #1a0e0e 55%, #0a0606)",
      decoration: "live",
    },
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

/** Approximates how the caption text looks: outline + optional glow. */
function buildTextShadow(
  style: Partial<TemplateStyle>,
  hasBox: boolean,
): string {
  const parts: string[] = [];
  const outlineWidth = style.outlineWidth ?? 0;

  if (outlineWidth > 0) {
    const offset = Math.max(1, Math.round(outlineWidth * 0.4 * 10) / 10);
    const color = style.outlineColor ?? "#000000";
    const offsets: Array<[number, number]> = [
      [offset, 0],
      [-offset, 0],
      [0, offset],
      [0, -offset],
      [offset, offset],
      [-offset, -offset],
      [offset, -offset],
      [-offset, offset],
    ];
    for (const [x, y] of offsets) {
      parts.push(`${x}px ${y}px 0 ${color}`);
    }
  }

  if (style.textShadow && (style.shadowBlur ?? 0) > 0) {
    const blur = Math.min(style.shadowBlur ?? 0, 20);
    const color = style.shadowColor ?? "#000000";
    parts.push(`0 0 ${blur}px ${color}`, `0 0 ${Math.round(blur / 2)}px ${color}`);
  }

  if (parts.length === 0 && !hasBox) {
    parts.push("0 2px 4px rgba(0, 0, 0, 0.6)");
  }

  return parts.length > 0 ? parts.join(", ") : "none";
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

// ───────────────────────── Preview components ─────────────────────────

const CONFETTI: ReadonlyArray<readonly [string, string, string]> = [
  ["12%", "18%", "#fde047"],
  ["84%", "14%", "#38bdf8"],
  ["24%", "78%", "#4ade80"],
  ["90%", "70%", "#fb7185"],
  ["50%", "10%", "#f472b6"],
  ["70%", "86%", "#fde047"],
];

function PreviewDecoration({ type }: { type: PreviewDecorationType }) {
  switch (type) {
    case "neon-corners":
      return (
        <div className="absolute inset-x-4 top-3 flex justify-between pointer-events-none">
          <span className="h-6 w-6 border-l border-t border-cyan-300/30" />
          <span className="h-6 w-6 border-r border-t border-fuchsia-400/30" />
        </div>
      );

    case "pixels":
      return (
        <div className="absolute inset-x-0 top-2 flex justify-center gap-1 pointer-events-none">
          {[0, 1, 2, 3, 4, 5, 6].map((n) => (
            <span
              key={n}
              className="h-1 w-1"
              style={{ background: n % 2 ? "#55ff70" : "#bd6cff" }}
            />
          ))}
        </div>
      );

    case "bubbles":
      return (
        <div className="pointer-events-none">
          <span className="absolute left-4 top-3 h-4 w-4 rounded-full border-2 border-pink-300/50" />
          <span className="absolute right-5 top-5 h-2.5 w-2.5 rounded-full bg-yellow-300/50" />
        </div>
      );

    case "archive":
      return (
        <span className="absolute left-2.5 top-2 text-[8px] tracking-[0.2em] text-white/50 pointer-events-none">
          ARCHIVE / 001
        </span>
      );

    case "podcast-tag":
      return (
        <span className="absolute left-2.5 top-2 rounded border border-green-400/40 px-1.5 py-0.5 text-[7px] font-bold tracking-widest text-green-300 pointer-events-none">
          PODCAST
        </span>
      );

    case "letterbox":
      return (
        <div className="pointer-events-none">
          <span className="absolute inset-x-0 top-0 h-3 bg-black" />
          <span className="absolute inset-x-0 bottom-0 h-3 bg-black" />
        </div>
      );

    case "live":
      return (
        <span className="absolute left-2.5 top-2 flex items-center gap-1 rounded bg-red-600 px-1.5 py-0.5 text-[7px] font-black tracking-widest text-white pointer-events-none">
          <span className="h-1 w-1 animate-pulse rounded-full bg-white" />
          LIVE
        </span>
      );

    case "terminal":
      return (
        <div className="absolute left-2.5 top-2 flex items-center gap-1 pointer-events-none">
          <span className="h-1.5 w-1.5 rounded-full bg-red-500/80" />
          <span className="h-1.5 w-1.5 rounded-full bg-yellow-400/80" />
          <span className="h-1.5 w-1.5 rounded-full bg-green-500/80" />
          <span className="ml-1 text-[8px] tracking-wider text-white/40">
            ~/captions
          </span>
        </div>
      );

    case "stripes":
      return (
        <span
          className="pointer-events-none absolute inset-0 opacity-20"
          style={{
            backgroundImage:
              "repeating-linear-gradient(115deg, transparent 0 14px, rgba(255,61,0,0.35) 14px 18px)",
          }}
        />
      );

    case "confetti":
      return (
        <div className="pointer-events-none">
          {CONFETTI.map(([left, top, color], index) => (
            <span
              key={index}
              className="absolute h-1.5 w-1.5 rotate-45 rounded-[2px]"
              style={{ left, top, background: color }}
            />
          ))}
        </div>
      );

    case "notebook":
      return (
        <span
          className="pointer-events-none absolute inset-0 opacity-20"
          style={{
            backgroundImage:
              "repeating-linear-gradient(0deg, transparent 0 17px, rgba(147,197,253,0.6) 17px 18px)",
          }}
        />
      );

    case "gold-frame":
      return (
        <div className="pointer-events-none">
          <span className="absolute inset-1.5 border border-[#d4af37]/40" />
          <span className="absolute inset-2.5 border border-[#d4af37]/15" />
        </div>
      );

    case "burst":
      return (
        <span
          className="pointer-events-none absolute inset-0"
          style={{
            backgroundImage:
              "repeating-conic-gradient(from 0deg at 50% 50%, rgba(255,255,255,0.07) 0deg 10deg, transparent 10deg 20deg)",
          }}
        />
      );

    case "fog":
      return (
        <span
          className="pointer-events-none absolute inset-0"
          style={{
            background:
              "radial-gradient(ellipse at center, transparent 35%, rgba(0,0,0,0.7) 100%)",
          }}
        />
      );

    case "none":
    default:
      return null;
  }
}

function TemplatePreview({ template }: { template: Template }) {
  const style = resolveStyle(template);
  const words = template.preview.split(/\s+/);
  const wordsPerLine = Math.max(1, style.wordsPerLine ?? 3);
  const rows = chunkWords(words, wordsPerLine);
  const layout: WordLayout = style.wordLayout ?? "uniform";

  const basePx = Math.min(Math.max((style.textSize ?? 30) * 0.26, 9), 14);
  const boxOpacity = style.backgroundOpacity ?? 0;
  const hasBox = boxOpacity > 0;
  const textShadow = buildTextShadow(style, hasBox);

  const align = style.textAlign ?? "center";
  const justify =
    align === "left" ? "flex-start" : align === "right" ? "flex-end" : "center";

  const containerStyle: CSSProperties = {
    fontFamily: `${style.fontFamily ?? "Arial"}, sans-serif`,
    fontWeight: style.fontWeight,
    lineHeight: style.lineHeight,
    textTransform: style.textCase ?? "none",
    letterSpacing: `${(style.letterSpacing ?? 0) * 0.25}px`,
    alignItems: justify,
    backgroundColor: hasBox
      ? hexToRgba(style.backgroundColor ?? "#000000", boxOpacity)
      : "transparent",
    padding: hasBox ? "4px 8px" : "1px 3px",
    borderRadius: `${Math.min(style.borderRadius ?? 4, 14)}px`,
  };

  return (
    <div
      className="relative flex aspect-[2.2/1] items-center justify-center overflow-hidden px-3 py-3"
      style={{ background: template.theme.background }}
    >
      <div
        className="pointer-events-none absolute inset-0 opacity-20"
        style={{
          backgroundImage:
            "radial-gradient(circle at 20% 25%, white 0.7px, transparent 1px), radial-gradient(circle at 75% 65%, white 0.7px, transparent 1px)",
          backgroundSize: "17px 19px",
        }}
      />

      <PreviewDecoration type={template.theme.decoration} />

      <div
        className="relative z-10 flex max-w-full flex-col gap-0.5 transition-transform duration-200 group-hover:scale-[1.03]"
        style={containerStyle}
      >
        {rows.map((row, rowIndex) => (
          <div
            key={`${template.id}-row-${rowIndex}`}
            className="flex max-w-full flex-wrap items-center gap-x-1 gap-y-0.5"
            style={{ justifyContent: justify, minHeight: "1.2em" }}
          >
            {row.map((word, wordIndex) => {
              const absoluteIndex = rowIndex * wordsPerLine + wordIndex;
              const visual = getWordVisual(
                layout,
                absoluteIndex,
                words.length,
                style,
              );

              return (
                <span
                  key={`${template.id}-${rowIndex}-${wordIndex}`}
                  style={{
                    display: "inline-block",
                    fontSize: `${(basePx * visual.scale).toFixed(1)}px`,
                    fontWeight: visual.weight,
                    transform: visual.offsetY
                      ? `translateY(${visual.offsetY}px)`
                      : undefined,
                    ...(style.metallicEffect
                      ? silverChromeTextStyle()
                      : { color: visual.color, textShadow }),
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

      <span className="absolute bottom-1.5 left-2.5 z-10 text-[8px] font-medium tracking-wider text-white/40 pointer-events-none">
        {template.category.toUpperCase()}
      </span>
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
      <section className="rounded-xl border border-white/[0.08] bg-[#151516] p-2.5">
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => setShowPresets((previous) => !previous)}
            className="flex items-center gap-2 text-left"
          >
            <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-green-500/10 text-green-400">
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
              <span className="block text-[10px] text-gray-500">
                {presets.length} saved styles
              </span>
            </span>
          </button>

          <button
            type="button"
            onClick={handleSavePreset}
            className="rounded-lg border border-green-500/30 px-2.5 py-1 text-[11px] font-semibold text-green-400 transition hover:bg-green-500/10"
          >
            + Save current
          </button>
        </div>

        {showPresets && (
          <div className="mt-2.5">
            {presets.length === 0 ? (
              <p className="rounded-lg border border-dashed border-white/10 px-3 py-3 text-center text-[11px] text-gray-500">
                Apply a style, then save it here.
              </p>
            ) : (
              <div className="grid grid-cols-2 gap-1.5">
                {presets.map((preset, index) => (
                  <div
                    key={`${preset.name}-${index}`}
                    className="flex min-w-0 items-center gap-2 rounded-lg border border-white/10 bg-[#202021] px-2 py-1.5"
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
            <h3 className="text-xs font-bold tracking-wide">
              Caption Templates
            </h3>
            <p className="mt-0.5 text-[10px] text-gray-500">
              A distinct look, layout and motion for every style.
            </p>
          </div>

          <span className="rounded-full border border-white/10 px-2 py-0.5 text-[9px] text-gray-400">
            {filteredTemplates.length} styles
          </span>
        </div>

        {/* Category filters */}
        <div className="mb-3 flex gap-1.5 overflow-x-auto pb-1 scrollbar-hide">
          {categories.map((item) => (
            <button
              type="button"
              key={item}
              onClick={() => setCategory(item)}
              className={`shrink-0 rounded-full border px-2.5 py-1 text-[10px] font-medium transition ${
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
        <div className="grid grid-cols-1 gap-2.5">
          {filteredTemplates.map((template) => {
            const selected = selectedTemplateId === template.id;
            const resolved = resolveStyle(template);

            return (
              <button
                type="button"
                key={template.id}
                onClick={() => handleApply(template)}
                disabled={templateBusy}
                aria-pressed={selected}
                aria-label={`${selected ? "Remove" : "Apply"} ${template.name} template`}
                className={`group min-w-0 overflow-hidden rounded-xl border text-left transition duration-200 hover:-translate-y-0.5 hover:shadow-lg ${
                  selected
                    ? "border-green-400 ring-1 ring-green-400/40"
                    : "border-white/[0.09] hover:border-white/25"
                }`}
              >
                {/* Card title */}
                <div className="flex min-h-[40px] items-center justify-between gap-2 bg-[#222224] px-2.5 py-1.5">
                  <div className="flex min-w-0 items-center gap-1.5">
                    <span className="truncate text-xs font-bold">
                      {template.name}
                    </span>

                    {template.label && (
                      <span
                        className={`shrink-0 rounded px-1 py-0.5 text-[8px] font-black ${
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
                    className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border text-[10px] transition ${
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
                <div className="bg-[#1c1c1e] p-2.5">
                  <p className="mb-1.5 text-[10px] leading-snug text-gray-400">
                    {template.description}
                  </p>

                  <div className="flex flex-wrap gap-1">
                    {template.tags.map((tag) => (
                      <span
                        key={tag}
                        className="rounded-full border border-white/[0.08] bg-white/[0.04] px-1.5 py-0.5 text-[9px] text-gray-300"
                      >
                        {tag}
                      </span>
                    ))}
                  </div>

                  <p className="mt-2 text-[9px] text-gray-500">
                    Layout: {resolved.wordLayout ?? "uniform"}
                    {" · "}
                    {resolved.wordsPerLine ?? 3} words per line
                    {" · "}
                    {resolved.activeTransition ?? "None"}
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