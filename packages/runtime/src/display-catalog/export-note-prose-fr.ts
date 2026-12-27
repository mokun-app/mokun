import type { PhraseTemplate } from "./step-prose-en.js";
import type { ExportNoteProseKey } from "./export-note-prose-en.js";

export const EXPORT_NOTE_PROSE_FR: Readonly<Record<ExportNoteProseKey, PhraseTemplate>> = {
  "export_note.slide": "diapositive {number}",
  "export_note.list": "{first}, {rest}",
  "export_note.sound_opus":
    "La vidéo n’a pas de son : cet ordinateur n’a pas pu encoder l’audio WebM.",
  "export_note.sound_encoder":
    "La vidéo n’a pas de son : impossible d’ajouter le son au fichier MP4.",
  "export_note.sound_failed": "La vidéo n’a pas de son : impossible de créer le son de la page.",
  "export_note.template": "Construit sur le modèle « {name} »",
  "export_note.template_layout":
    "Sur la mise en page vide du modèle, aucune mise en page correspondante déclarée : {slides}",
  "export_note.letterboxed":
    "Le modèle est en {ratio} : les diapositives sont affichées avec des bandes",
  "export_note.pictures": "Conservées comme images, non modifiables : {slides}",
  "export_note.charts": "Graphiques conservés comme images, non modifiables : {slides}",
  "export_note.tables":
    "Tableaux conservés comme zones de texte et images, non modifiables comme tableaux : {slides}",
  "export_note.fonts": "Polices non intégrées, PowerPoint peut les remplacer : {fonts}"
};
