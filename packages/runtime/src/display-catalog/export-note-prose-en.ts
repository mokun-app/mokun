import type { PhraseTemplate } from "./step-prose-en.js";

/**
 * The line a finished design export shows about what it could not do, in the base
 * language (`tools/artifact/artifact-export-note-text.ts`). The wording is the Mac
 * String Catalog's.
 */
export const EXPORT_NOTE_PROSE_EN = {
  "export_note.slide": "slide {number}",
  "export_note.list": "{first}, {rest}",
  "export_note.sound_opus": "The video has no sound: this computer could not encode WebM audio.",
  "export_note.sound_encoder": "The video has no sound: the sound could not be added to the MP4.",
  "export_note.sound_failed": "The video has no sound: the page's sound could not be created.",
  "export_note.template": "Built on template “{name}”",
  "export_note.template_layout":
    "On the template's blank layout, no matching layout declared: {slides}",
  "export_note.letterboxed": "Template is {ratio}: slides are letterboxed",
  "export_note.pictures": "Kept as pictures, not editable: {slides}",
  "export_note.charts": "Charts kept as pictures, not editable: {slides}",
  "export_note.tables": "Tables kept as text boxes and pictures, not editable as tables: {slides}",
  "export_note.fonts": "Fonts not embedded, PowerPoint may substitute them: {fonts}"
} satisfies Record<string, PhraseTemplate>;

export type ExportNoteProseKey = keyof typeof EXPORT_NOTE_PROSE_EN;
