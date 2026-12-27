import type { SectionCatalogs } from "../section.js";

const en = {
  card: "About",
  row: "Open-source licenses",
  detail:
    "Mokun is licensed under the Apache License 2.0. The components it includes keep their own licenses.",
  open: "View licenses…",
  title: "Open-source licenses",
  search: "Search licenses",
  noMatches: "No matches",
  matches_one: "{{count}} match",
  matches_other: "{{count}} matches",
  hitLabel: "Page {{page}}: {{preview}}",
  page: "Page {{page}} of {{total}}",
  previous: "Previous page",
  next: "Next page",
  loading: "Loading…",
  unavailable: "License list not included",
  unavailableDetail: "This build does not include the license texts. Release builds do.",
  loadFailed: "The license list could not be read"
} as const;

export const licenses: SectionCatalogs<typeof en> = {
  en,
  de: {
    card: "Info",
    row: "Open-Source-Lizenzen",
    detail:
      "Mokun steht unter der Apache License 2.0. Die enthaltenen Komponenten behalten ihre eigenen Lizenzen.",
    open: "Lizenzen anzeigen…",
    title: "Open-Source-Lizenzen",
    search: "Lizenzen durchsuchen",
    noMatches: "Keine Treffer",
    matches_one: "{{count}} Treffer",
    matches_other: "{{count}} Treffer",
    hitLabel: "Seite {{page}}: {{preview}}",
    page: "Seite {{page}} von {{total}}",
    previous: "Vorherige Seite",
    next: "Nächste Seite",
    loading: "Wird geladen…",
    unavailable: "Lizenzliste nicht enthalten",
    unavailableDetail:
      "Dieser Build enthält die Lizenztexte nicht. Release-Builds liefern sie mit.",
    loadFailed: "Die Lizenzliste konnte nicht gelesen werden"
  },
  es: {
    card: "Acerca de",
    row: "Licencias de código abierto",
    detail:
      "Mokun tiene la licencia Apache License 2.0. Los componentes incluidos conservan sus propias licencias.",
    open: "Ver licencias…",
    title: "Licencias de código abierto",
    search: "Buscar licencias",
    noMatches: "Sin coincidencias",
    matches_one: "{{count}} coincidencia",
    matches_many: "{{count}} de coincidencias",
    matches_other: "{{count}} coincidencias",
    hitLabel: "Página {{page}}: {{preview}}",
    page: "Página {{page}} de {{total}}",
    previous: "Página anterior",
    next: "Página siguiente",
    loading: "Cargando…",
    unavailable: "Lista de licencias no incluida",
    unavailableDetail:
      "Esta compilación no incluye los textos de las licencias. Las compilaciones de lanzamiento sí.",
    loadFailed: "No se puede leer la lista de licencias"
  },
  fr: {
    card: "À propos",
    row: "Licences open source",
    detail:
      "Mokun est distribué sous licence Apache License 2.0. Les composants inclus conservent leur propre licence.",
    open: "Afficher les licences…",
    title: "Licences open source",
    search: "Rechercher dans les licences",
    noMatches: "Aucun résultat",
    matches_one: "{{count}} résultat",
    matches_many: "{{count}} de résultats",
    matches_other: "{{count}} résultats",
    hitLabel: "Page {{page}}\u00a0: {{preview}}",
    page: "Page {{page}} sur {{total}}",
    previous: "Page précédente",
    next: "Page suivante",
    loading: "Chargement…",
    unavailable: "Liste des licences non incluse",
    unavailableDetail:
      "Cette version ne contient pas les textes des licences. Les versions de production les incluent.",
    loadFailed: "Impossible de lire la liste des licences"
  },
  "zh-Hans": {
    card: "关于",
    row: "开源许可证",
    detail: "Mokun 采用 Apache License 2.0 许可。所含组件各自保留其许可证。",
    open: "查看许可证…",
    title: "开源许可证",
    search: "搜索许可证",
    noMatches: "无匹配项",
    matches_other: "{{count}} 个匹配项",
    hitLabel: "第 {{page}} 页：{{preview}}",
    page: "第 {{page}} 页，共 {{total}} 页",
    previous: "上一页",
    next: "下一页",
    loading: "正在加载…",
    unavailable: "未包含许可证列表",
    unavailableDetail: "此构建不包含许可证全文，发布版本包含。",
    loadFailed: "无法读取许可证列表"
  },
  ja: {
    card: "情報",
    row: "オープンソースライセンス",
    detail:
      "Mokun は Apache License 2.0 で提供されています。含まれるコンポーネントはそれぞれのライセンスに従います。",
    open: "ライセンスを表示…",
    title: "オープンソースライセンス",
    search: "ライセンスを検索",
    noMatches: "一致なし",
    matches_other: "{{count}} 件の一致",
    hitLabel: "{{page}}ページ：{{preview}}",
    page: "{{page}} / {{total}} ページ",
    previous: "前のページ",
    next: "次のページ",
    loading: "読み込み中…",
    unavailable: "ライセンス一覧は含まれていません",
    unavailableDetail:
      "このビルドにはライセンス全文が含まれていません。リリースビルドには含まれます。",
    loadFailed: "ライセンス一覧を読み込めませんでした"
  }
};
