import type { PhraseTemplate } from "./step-prose-en.js";
import type { ExportNoteProseKey } from "./export-note-prose-en.js";

export const EXPORT_NOTE_PROSE_DE: Readonly<Record<ExportNoteProseKey, PhraseTemplate>> = {
  "export_note.slide": "Folie {number}",
  "export_note.list": "{first}, {rest}",
  "export_note.sound_opus":
    "Das Video hat keinen Ton: Dieser Computer konnte den WebM-Ton nicht kodieren.",
  "export_note.sound_encoder":
    "Das Video hat keinen Ton: Er ließ sich nicht in die MP4-Datei einfügen.",
  "export_note.sound_failed":
    "Das Video hat keinen Ton: Der Ton der Seite konnte nicht erzeugt werden.",
  "export_note.template": "Auf Vorlage „{name}“ aufgebaut",
  "export_note.template_layout":
    "Auf dem leeren Layout der Vorlage, kein passendes Layout deklariert: {slides}",
  "export_note.letterboxed": "Die Vorlage ist {ratio}: Folien werden mit Rändern eingepasst",
  "export_note.pictures": "Als Bilder beibehalten, nicht bearbeitbar: {slides}",
  "export_note.charts": "Diagramme als Bilder beibehalten, nicht bearbeitbar: {slides}",
  "export_note.tables":
    "Tabellen als Textfelder und Bilder beibehalten, nicht als Tabelle bearbeitbar: {slides}",
  "export_note.fonts": "Schriften nicht eingebettet, PowerPoint ersetzt sie womöglich: {fonts}"
};
