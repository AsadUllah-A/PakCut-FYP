// src/types/template.ts

export type CaptionTemplateStyle = {
  fontFamily: string;
  fontWeight: number;
  textSize: number;
  letterSpacing: number;
  lineHeight: number;
  textAlign: "left" | "center" | "right";
  textCase: "none" | "uppercase" | "lowercase";
  primaryColor: string;
  emphasisColor: string;
  backgroundColor?: string;
  activeTransition: string;
  wordsPerPage: number;
};

export type CaptionTemplate = {
  id: string;
  name: string;
  category: "Trending" | "Minimal" | "Bold" | "Neon" | "Custom";
  description: string;
  style: CaptionTemplateStyle;
  isBuiltIn?: boolean;
};