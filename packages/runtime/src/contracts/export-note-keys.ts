/**
 * Keys of the `key=value` pairs in `X-Mokun-Export-Note` (grammar:
 * `ipc/artifact-export-route.ts`). Writers build the note from these, and the
 * client boundary inventory derives its markers from them.
 */
export const EXPORT_NOTE_KEYS = {
  imageOnlySlides: "image-only-slides",
  missingFonts: "missing-fonts",
  chartFallbacks: "chart-fallbacks",
  tableFallbacks: "table-fallbacks",
  template: "template",
  templateLayoutFallbacks: "template-layout-fallbacks",
  templateLetterboxed: "template-letterboxed",
  soundSkipped: "sound-skipped"
} as const;
