import type { PhraseTemplate } from "./step-prose-en.js";
import type { ExportNoteProseKey } from "./export-note-prose-en.js";

export const EXPORT_NOTE_PROSE_ES: Readonly<Record<ExportNoteProseKey, PhraseTemplate>> = {
  "export_note.slide": "diapositiva {number}",
  "export_note.list": "{first}, {rest}",
  "export_note.sound_opus":
    "El video no tiene sonido: este equipo no pudo codificar el audio para WebM.",
  "export_note.sound_encoder": "El video no tiene sonido: no se pudo añadir el sonido al MP4.",
  "export_note.sound_failed": "El video no tiene sonido: no se pudo crear el sonido de la página.",
  "export_note.template": "Creado sobre la plantilla «{name}»",
  "export_note.template_layout":
    "En la disposición en blanco de la plantilla, sin disposición coincidente declarada: {slides}",
  "export_note.letterboxed": "La plantilla es {ratio}: las diapositivas se ajustan con bandas",
  "export_note.pictures": "Se mantienen como imágenes, no editables: {slides}",
  "export_note.charts": "Gráficos mantenidos como imágenes, no editables: {slides}",
  "export_note.tables":
    "Tablas mantenidas como cuadros de texto e imágenes, no editables como tablas: {slides}",
  "export_note.fonts": "Fuentes no incrustadas, PowerPoint puede sustituirlas: {fonts}"
};
