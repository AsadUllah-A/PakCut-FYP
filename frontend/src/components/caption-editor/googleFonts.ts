export type GoogleFontOption = {
  label: string;
  family: string;
  fileName: string;
};

export const GOOGLE_FONT_OPTIONS: GoogleFontOption[] = [
  { label: "Roboto", family: "Roboto", fileName: "Roboto.ttf" },
  { label: "Open Sans", family: "Open Sans", fileName: "OpenSans.ttf" },
  { label: "Lato", family: "Lato", fileName: "Lato.ttf" },
  { label: "Montserrat", family: "Montserrat", fileName: "Montserrat.ttf" },
  { label: "Poppins", family: "Poppins", fileName: "Poppins.ttf" },
  { label: "Oswald", family: "Oswald", fileName: "Oswald.ttf" },
  { label: "Raleway", family: "Raleway", fileName: "Raleway.ttf" },
  { label: "Nunito", family: "Nunito", fileName: "Nunito.ttf" },
  { label: "Inter", family: "Inter", fileName: "Inter.ttf" },
  { label: "Ubuntu", family: "Ubuntu", fileName: "Ubuntu.ttf" },
  { label: "Merriweather", family: "Merriweather", fileName: "Merriweather.ttf" },
  { label: "Playfair Display", family: "Playfair Display", fileName: "PlayfairDisplay.ttf" },
  { label: "Bebas Neue", family: "Bebas Neue", fileName: "BebasNeue.ttf" },
  { label: "Barlow", family: "Barlow", fileName: "Barlow.ttf" },
  { label: "Rubik", family: "Rubik", fileName: "Rubik.ttf" },
  { label: "Work Sans", family: "Work Sans", fileName: "WorkSans.ttf" },
  { label: "DM Sans", family: "DM Sans", fileName: "DMSans.ttf" },
  { label: "Archivo", family: "Archivo", fileName: "Archivo.ttf" },
  { label: "Fira Sans", family: "Fira Sans", fileName: "FiraSans.ttf" },
  { label: "Source Sans 3", family: "Source Sans 3", fileName: "SourceSans3.ttf" },
  { label: "Dancing Script", family: "Dancing Script", fileName: "DancingScript.ttf" },
  { label: "Pacifico", family: "Pacifico", fileName: "Pacifico.ttf" },
  { label: "Lobster", family: "Lobster", fileName: "Lobster.ttf" },
  { label: "Abril Fatface", family: "Abril Fatface", fileName: "AbrilFatface.ttf" },
];

export type CaptionFontOption = { label: string; family: string };

/**
 * Fonts offered for Urdu captions. Every font here must contain all Urdu letters and be listed
 * in URDU_CAPTION_FONTS (captionLayout.ts), otherwise the preview and export replace it.
 */
export const URDU_FONT_OPTIONS: CaptionFontOption[] = [
  { label: "Noto Sans Arabic (Default)", family: "Noto Sans Arabic" },
  { label: "Noto Nastaliq Urdu (Nastaliq)", family: "Noto Nastaliq Urdu" },
  { label: "Gulzar (Nastaliq)", family: "Gulzar" },
  { label: "IBM Plex Sans Arabic (Modern)", family: "IBM Plex Sans Arabic" },
  { label: "Harmattan (Simple)", family: "Harmattan" },
  { label: "Scheherazade New (Naskh)", family: "Scheherazade New" },
  { label: "Lateef (Naskh)", family: "Lateef" },
  { label: "Lalezar (Bold headline)", family: "Lalezar" },
  { label: "Rakkas (Decorative)", family: "Rakkas" },
];

/** Fonts offered for English and Roman Urdu captions. */
export const ENGLISH_FONT_OPTIONS: CaptionFontOption[] = [
  { label: "Sans Serif", family: "sans-serif" },
  { label: "Serif", family: "serif" },
  { label: "Monospace", family: "monospace" },
  { label: "Courier", family: "'Courier New', Courier, monospace" },
  { label: "Anton", family: "Anton" },
  ...GOOGLE_FONT_OPTIONS.map(({ label, family }) => ({ label, family })),
];

/**
 * Font list for the caption language: Urdu captions are right-to-left, English and Roman Urdu
 * are left-to-right. A current font outside the list (a template or uploaded font) is added,
 * so the dropdown never shows a different font than the one in use.
 */
export function getCaptionFontOptions(
  direction: "ltr" | "rtl",
  currentFamily: string
): CaptionFontOption[] {
  const options = direction === "rtl" ? URDU_FONT_OPTIONS : ENGLISH_FONT_OPTIONS;
  if (!currentFamily || options.some((option) => option.family === currentFamily)) {
    return options;
  }
  return [{ label: currentFamily, family: currentFamily }, ...options];
}