import type { SectionCatalogs } from "../section.js";

/** The Design preview's slide strip for a deck page (go to a slide, drag or key to reorder). */
const en = {
  label: "Slides",
  slide: "Slide {{number}}: {{title}}",
  untitled: "Untitled slide",
  reorderHint: "Drag a slide to reorder it, or press Alt+↑ / Alt+↓ on it.",
  movedTo: "Slide moved to position {{position}}",
  moveUp: "Move up",
  moveDown: "Move down",
  duplicate: "Duplicate",
  delete: "Delete",
  keepsOne: "A deck keeps at least one slide"
} as const;

export const designSlides: SectionCatalogs<typeof en> = {
  en,
  de: {
    label: "Folien",
    slide: "Folie {{number}}: {{title}}",
    untitled: "Folie ohne Titel",
    reorderHint: "Ziehe eine Folie, um sie umzusortieren, oder drücke Alt+↑ / Alt+↓.",
    movedTo: "Folie auf Position {{position}} verschoben",
    moveUp: "Nach oben",
    moveDown: "Nach unten",
    duplicate: "Duplizieren",
    delete: "Löschen",
    keepsOne: "Eine Präsentation behält mindestens eine Folie"
  },
  es: {
    label: "Diapositivas",
    slide: "Diapositiva {{number}}: {{title}}",
    untitled: "Diapositiva sin título",
    reorderHint: "Arrastra una diapositiva para reordenarla o pulsa Alt+↑ / Alt+↓.",
    movedTo: "Diapositiva movida a la posición {{position}}",
    moveUp: "Subir",
    moveDown: "Bajar",
    duplicate: "Duplicar",
    delete: "Eliminar",
    keepsOne: "Una presentación conserva al menos una diapositiva"
  },
  fr: {
    label: "Diapositives",
    slide: "Diapositive {{number}}\u00a0: {{title}}",
    untitled: "Diapositive sans titre",
    reorderHint:
      "Faites glisser une diapositive pour la réorganiser, ou appuyez sur Alt+↑ / Alt+↓.",
    movedTo: "Diapositive déplacée en position {{position}}",
    moveUp: "Monter",
    moveDown: "Descendre",
    duplicate: "Dupliquer",
    delete: "Supprimer",
    keepsOne: "Une présentation garde au moins une diapositive"
  },
  "zh-Hans": {
    label: "幻灯片",
    slide: "第 {{number}} 张幻灯片：{{title}}",
    untitled: "无标题幻灯片",
    reorderHint: "拖动幻灯片可调整顺序，或按 Alt+↑ / Alt+↓。",
    movedTo: "幻灯片已移到第 {{position}} 位",
    moveUp: "上移",
    moveDown: "下移",
    duplicate: "创建副本",
    delete: "删除",
    keepsOne: "演示文稿至少要保留一张幻灯片"
  },
  ja: {
    label: "スライド",
    slide: "スライド {{number}}：{{title}}",
    untitled: "無題のスライド",
    reorderHint: "スライドをドラッグするか、Alt+↑ / Alt+↓ で並べ替えます。",
    movedTo: "スライドを {{position}} 番目に移動しました",
    moveUp: "上へ移動",
    moveDown: "下へ移動",
    duplicate: "複製",
    delete: "削除",
    keepsOne: "プレゼンテーションには少なくとも 1 枚のスライドが必要です"
  }
};
