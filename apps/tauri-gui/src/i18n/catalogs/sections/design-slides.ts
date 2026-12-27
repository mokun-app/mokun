import type { SectionCatalogs } from "../section.js";

/** The Design preview's slide strip for a deck page (go to a slide, drag or key to reorder). */
const en = {
  label: "Slides",
  slide: "Slide {{number}}: {{title}}",
  untitled: "Untitled slide",
  reorderHint: "Drag a slide to reorder it, or press Alt+↑ / Alt+↓ on it.",
  movedTo: "Slide moved to position {{position}}"
} as const;

export const designSlides: SectionCatalogs<typeof en> = {
  en,
  de: {
    label: "Folien",
    slide: "Folie {{number}}: {{title}}",
    untitled: "Folie ohne Titel",
    reorderHint: "Ziehe eine Folie, um sie umzusortieren, oder drücke Alt+↑ / Alt+↓.",
    movedTo: "Folie auf Position {{position}} verschoben"
  },
  es: {
    label: "Diapositivas",
    slide: "Diapositiva {{number}}: {{title}}",
    untitled: "Diapositiva sin título",
    reorderHint: "Arrastra una diapositiva para reordenarla o pulsa Alt+↑ / Alt+↓.",
    movedTo: "Diapositiva movida a la posición {{position}}"
  },
  fr: {
    label: "Diapositives",
    slide: "Diapositive {{number}}\u00a0: {{title}}",
    untitled: "Diapositive sans titre",
    reorderHint:
      "Faites glisser une diapositive pour la réorganiser, ou appuyez sur Alt+↑ / Alt+↓.",
    movedTo: "Diapositive déplacée en position {{position}}"
  },
  "zh-Hans": {
    label: "幻灯片",
    slide: "第 {{number}} 张幻灯片：{{title}}",
    untitled: "无标题幻灯片",
    reorderHint: "拖动幻灯片可调整顺序，或按 Alt+↑ / Alt+↓。",
    movedTo: "幻灯片已移到第 {{position}} 位"
  },
  ja: {
    label: "スライド",
    slide: "スライド {{number}}：{{title}}",
    untitled: "無題のスライド",
    reorderHint: "スライドをドラッグするか、Alt+↑ / Alt+↓ で並べ替えます。",
    movedTo: "スライドを {{position}} 番目に移動しました"
  }
};
