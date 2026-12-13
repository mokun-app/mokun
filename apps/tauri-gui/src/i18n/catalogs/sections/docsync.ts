import type { SectionCatalogs } from "../section.js";

const en = {
  loadError: "DocSync status is not available — connect to the Mokun runtime.",
  docsFetched: "Docs fetched",
  notFetched: "Not fetched",
  docPages_one: "{{count}} doc page",
  docPages_other: "{{count}} doc pages",
  notFetchedYet: "Not fetched yet",
  checkingManifests: "Checking the project's manifest files…",
  noLibraries:
    "No known libraries found yet. DocSync reads files like package.json, requirements.txt or Cargo.toml.",
  turnOnHint: "Turn on DocSync above to fetch documentation for these libraries.",
  librariesTitle: "Libraries in this project",
  detecting: "Looking for libraries…",
  fetching: "Fetching docs…",
  syncNow: "Sync now",
  loading: "Loading DocSync status"
} as const;

export const docsync: SectionCatalogs<typeof en> = {
  en,
  de: {
    loadError: "DocSync-Status ist nicht verfügbar – verbinde dich mit der Mokun-Runtime.",
    docsFetched: "Doku abgerufen",
    notFetched: "Nicht abgerufen",
    docPages_one: "{{count}} Doku-Seite",
    docPages_other: "{{count}} Doku-Seiten",
    notFetchedYet: "Noch nicht abgerufen",
    checkingManifests: "Manifest-Dateien des Projekts werden geprüft…",
    noLibraries:
      "Noch keine bekannten Bibliotheken gefunden. DocSync liest Dateien wie package.json, requirements.txt oder Cargo.toml.",
    turnOnHint: "Schalte DocSync oben ein, um die Dokumentation für diese Bibliotheken abzurufen.",
    librariesTitle: "Bibliotheken in diesem Projekt",
    detecting: "Bibliotheken werden gesucht…",
    fetching: "Docs werden abgerufen…",
    syncNow: "Jetzt synchronisieren",
    loading: "DocSync-Status wird geladen"
  },
  es: {
    loadError: "El estado de DocSync no está disponible: conéctate al runtime de Mokun.",
    docsFetched: "Documentación descargada",
    notFetched: "Sin descargar",
    docPages_one: "{{count}} página de documentación",
    docPages_many: "{{count}} de páginas de documentación",
    docPages_other: "{{count}} páginas de documentación",
    notFetchedYet: "Aún sin descargar",
    checkingManifests: "Revisando los archivos de manifiesto del proyecto…",
    noLibraries:
      "Aún no se encontraron bibliotecas conocidas. DocSync lee archivos como package.json, requirements.txt o Cargo.toml.",
    turnOnHint: "Activa DocSync arriba para descargar la documentación de estas bibliotecas.",
    librariesTitle: "Bibliotecas de este proyecto",
    detecting: "Buscando bibliotecas…",
    fetching: "Obteniendo documentación…",
    syncNow: "Sincronizar ahora",
    loading: "Cargando el estado de DocSync"
  },
  fr: {
    loadError: "L’état DocSync n’est pas disponible — connectez-vous au runtime Mokun.",
    docsFetched: "Documentation récupérée",
    notFetched: "Non récupérée",
    docPages_one: "{{count}} page de documentation",
    docPages_many: "{{count}} de pages de documentation",
    docPages_other: "{{count}} pages de documentation",
    notFetchedYet: "Pas encore récupérée",
    checkingManifests: "Vérification des fichiers manifestes du projet…",
    noLibraries:
      "Aucune bibliothèque connue trouvée pour l’instant. DocSync lit des fichiers comme package.json, requirements.txt ou Cargo.toml.",
    turnOnHint: "Activez DocSync ci-dessus pour récupérer la documentation de ces bibliothèques.",
    librariesTitle: "Bibliothèques de ce projet",
    detecting: "Recherche de bibliothèques…",
    fetching: "Récupération de la documentation…",
    syncNow: "Synchroniser",
    loading: "Chargement de l’état de DocSync"
  },
  "zh-Hans": {
    loadError: "DocSync 状态不可用——请连接 Mokun 运行时。",
    docsFetched: "文档已获取",
    notFetched: "未获取",
    docPages_other: "{{count}} 页文档",
    notFetchedYet: "尚未获取",
    checkingManifests: "正在检查项目的清单文件…",
    noLibraries:
      "尚未找到已知的库。DocSync 会读取 package.json、requirements.txt 或 Cargo.toml 等文件。",
    turnOnHint: "在上方开启 DocSync，即可获取这些库的文档。",
    librariesTitle: "此项目中的库",
    detecting: "正在查找库…",
    fetching: "正在获取文档…",
    syncNow: "立即同步",
    loading: "正在加载 DocSync 状态"
  },
  ja: {
    loadError: "DocSync の状態を取得できません。Mokun ランタイムに接続してください。",
    docsFetched: "ドキュメント取得済み",
    notFetched: "未取得",
    docPages_other: "{{count}} ページのドキュメント",
    notFetchedYet: "まだ取得していません",
    checkingManifests: "プロジェクトのマニフェストファイルを確認しています…",
    noLibraries:
      "既知のライブラリはまだ見つかっていません。DocSync は package.json、requirements.txt、Cargo.toml などのファイルを読み取ります。",
    turnOnHint: "上で DocSync をオンにすると、これらのライブラリのドキュメントを取得します。",
    librariesTitle: "このプロジェクトのライブラリ",
    detecting: "ライブラリを探しています…",
    fetching: "ドキュメントを取得中…",
    syncNow: "今すぐ同期",
    loading: "DocSync の状態を読み込んでいます"
  }
};
