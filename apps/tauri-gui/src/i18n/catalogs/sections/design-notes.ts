import type { SectionCatalogs } from "../section.js";

/** The speaker-notes pane under a deck page in the Design preview. */
const en = {
  label: "Notes",
  field: "Speaker notes for slide {{number}}",
  placeholder: "Click to add speaker notes",
  show: "Show notes",
  hide: "Hide notes",
  resize: "Resize notes"
} as const;

export const designNotes: SectionCatalogs<typeof en> = {
  en,
  de: {
    label: "Notizen",
    field: "Sprechernotizen für Folie {{number}}",
    placeholder: "Klicke, um Sprechernotizen hinzuzufügen",
    show: "Notizen einblenden",
    hide: "Notizen ausblenden",
    resize: "Größe der Notizen ändern"
  },
  es: {
    label: "Notas",
    field: "Notas del orador de la diapositiva {{number}}",
    placeholder: "Haz clic para añadir notas del orador",
    show: "Mostrar notas",
    hide: "Ocultar notas",
    resize: "Cambiar el tamaño de las notas"
  },
  fr: {
    label: "Notes",
    field: "Notes de l’orateur de la diapositive {{number}}",
    placeholder: "Cliquez pour ajouter des notes de l’orateur",
    show: "Afficher les notes",
    hide: "Masquer les notes",
    resize: "Redimensionner les notes"
  },
  "zh-Hans": {
    label: "备注",
    field: "第 {{number}} 张幻灯片的演讲者备注",
    placeholder: "单击以添加演讲者备注",
    show: "显示备注",
    hide: "隐藏备注",
    resize: "调整备注大小"
  },
  ja: {
    label: "ノート",
    field: "スライド {{number}} のスピーカーノート",
    placeholder: "クリックしてスピーカーノートを追加",
    show: "ノートを表示",
    hide: "ノートを非表示",
    resize: "ノートのサイズを変更"
  }
};
