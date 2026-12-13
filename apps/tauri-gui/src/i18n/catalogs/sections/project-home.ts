import type { SectionCatalogs } from "../section.js";

const en = {
  tabs: "Project",
  tab: {
    chats: "Chats",
    files: "Files",
    knowledge: "Knowledge",
    settings: "Settings",
    changes: "Changes"
  },
  section: {
    instructions: "Instructions",
    sources: "Sources",
    memories: "Memories",
    general: "General",
    mcp: "Connectors",
    skills: "Skills",
    memorySearch: "Memory & search",
    design: "Design",
    storage: "Storage",
    danger: "Danger zone",
    subAgents: "Sub-agents",
    shell: "Shell & security",
    docsync: "DocSync"
  },
  edit: "Edit",
  noInstructions: "Tell Mokun how to work in this project: tone, formats, what to avoid.",
  composerSend: "Start chat",
  context: "Context",
  addInstructions: "Add instructions",
  addWorkingFolder: "Set a working folder",
  addReadOnlyFolder: "Add a read-only folder",
  recentFiles: "Recent files",
  recentFilesEmpty: "Files your chats create show up here.",
  allFiles: "All",
  off: "Off",
  workingFolder: "Working folder",
  memory: "Memory",
  index: "Index",
  linkedFolders: "Linked folders",
  searchSettings: "Search settings",
  indexOff: "Document search is off",
  memoryOff: "Remember automatically is off for this project.",
  openMemorySearch: "Open Memory & search",
  workingFolderDetail:
    "Every chat in this project can read and write there. A chat can still pick its own folder.",
  pickFolder: "Choose a folder every chat in this project can read and write",
  choose: "Choose…",
  remove: "Remove",
  look: "Look",
  projectFolder: "Project folder",
  updateFailed: "The project could not be updated.",
  folderFailed: "The working folder could not be set.",
  indexFiles_one: "{{count}} file",
  indexFiles_other: "{{count}} files",
  filesInContext: "Files in context",
  tag: {
    active: "{{name}} is active",
    filesLine: "{{files}} files, {{paths}} paths",
    on: "On",
    moveChat: "Move chat…",
    designSystem: "Design system"
  },
  folderOrigin: {
    useAnother: "Use another folder for this chat",
    openSettings: "Open project settings"
  },
  startIn: "Start a chat in {{name}}",
  code: {
    ready: "Ready",
    opening: "Opening {{name}}…",
    startHint: "Start it to see and change what belongs to this project.",
    start: "Start",
    instructionsHint:
      "Mokun reads AGENTS.md, CLAUDE.md, .cursorrules or mokun.md from the project folder — the first it finds.",
    openInEditor: "Open in editor"
  }
} as const;

export const projectHome: SectionCatalogs<typeof en> = {
  en,
  de: {
    tabs: "Projekt",
    tab: {
      chats: "Chats",
      files: "Dateien",
      knowledge: "Wissen",
      settings: "Einstellungen",
      changes: "Änderungen"
    },
    section: {
      instructions: "Anweisungen",
      sources: "Quellen",
      memories: "Erinnerungen",
      general: "Allgemein",
      mcp: "Connectors",
      skills: "Skills",
      memorySearch: "Erinnerungen & Suche",
      design: "Design",
      storage: "Speicher",
      danger: "Gefahrenzone",
      subAgents: "Sub-Agenten",
      shell: "Shell & Sicherheit",
      docsync: "Doku-Abgleich"
    },
    edit: "Bearbeiten",
    noInstructions:
      "Sag Mokun, wie es in diesem Projekt arbeiten soll: Ton, Formate, was es vermeiden soll.",
    composerSend: "Chat starten",
    context: "Kontext",
    addInstructions: "Anweisungen hinzufügen",
    addWorkingFolder: "Arbeitsordner festlegen",
    addReadOnlyFolder: "Schreibgeschützten Ordner hinzufügen",
    recentFiles: "Zuletzt verwendete Dateien",
    recentFilesEmpty: "Dateien, die deine Chats erstellen, erscheinen hier.",
    allFiles: "Alle",
    off: "Aus",
    workingFolder: "Arbeitsordner",
    memory: "Erinnerungen",
    index: "Index",
    linkedFolders: "Verknüpfte Ordner",
    searchSettings: "Einstellungen durchsuchen",
    indexOff: "Dokumentensuche ist aus",
    memoryOff: "„Automatisch merken“ ist für dieses Projekt aus.",
    openMemorySearch: "Erinnerungen & Suche öffnen",
    workingFolderDetail:
      "Jeder Chat in diesem Projekt kann dort lesen und schreiben. Ein Chat kann trotzdem einen eigenen Ordner wählen.",
    pickFolder: "Wähle einen Ordner, in dem jeder Chat dieses Projekts lesen und schreiben darf",
    choose: "Auswählen…",
    remove: "Entfernen",
    look: "Aussehen",
    projectFolder: "Projektordner",
    updateFailed: "Das Projekt konnte nicht aktualisiert werden.",
    folderFailed: "Der Arbeitsordner konnte nicht festgelegt werden.",
    indexFiles_one: "{{count}} Datei",
    indexFiles_other: "{{count}} Dateien",
    filesInContext: "Dateien im Kontext",
    tag: {
      active: "{{name}} ist aktiv",
      filesLine: "{{files}} Dateien, {{paths}} Pfade",
      on: "Ein",
      moveChat: "Chat verschieben…",
      designSystem: "Designsystem"
    },
    folderOrigin: {
      useAnother: "Anderen Ordner für diesen Chat verwenden",
      openSettings: "Projekteinstellungen öffnen"
    },
    startIn: "Chat in {{name}} starten",
    code: {
      ready: "Bereit",
      opening: "{{name}} wird geöffnet…",
      startHint: "Starte es, um zu sehen und zu ändern, was zu diesem Projekt gehört.",
      start: "Starten",
      instructionsHint:
        "Mokun liest AGENTS.md, CLAUDE.md, .cursorrules oder mokun.md aus dem Projektordner – die erste Datei, die es findet.",
      openInEditor: "Im Editor öffnen"
    }
  },
  es: {
    tabs: "Proyecto",
    tab: {
      chats: "Chats",
      files: "Archivos",
      knowledge: "Conocimiento",
      settings: "Ajustes",
      changes: "Cambios"
    },
    section: {
      instructions: "Instrucciones",
      sources: "Fuentes",
      memories: "Recuerdos",
      general: "General",
      mcp: "Conectores",
      skills: "Skills",
      memorySearch: "Memoria y búsqueda",
      design: "Diseño",
      storage: "Almacenamiento",
      danger: "Zona de peligro",
      subAgents: "Subagentes",
      shell: "Shell y seguridad",
      docsync: "Sincronización de docs"
    },
    edit: "Editar",
    noInstructions: "Dile a Mokun cómo trabajar en este proyecto: tono, formatos, qué evitar.",
    composerSend: "Iniciar chat",
    context: "Contexto",
    addInstructions: "Añadir instrucciones",
    addWorkingFolder: "Definir una carpeta de trabajo",
    addReadOnlyFolder: "Añadir una carpeta de solo lectura",
    recentFiles: "Archivos recientes",
    recentFilesEmpty: "Los archivos que crean tus chats aparecen aquí.",
    allFiles: "Todos",
    off: "Desactivado",
    workingFolder: "Carpeta de trabajo",
    memory: "Memoria",
    index: "Índice",
    linkedFolders: "Carpetas vinculadas",
    searchSettings: "Buscar en los ajustes",
    indexOff: "La búsqueda en documentos está desactivada",
    memoryOff: "«Recordar automáticamente» está desactivado en este proyecto.",
    openMemorySearch: "Abrir Memoria y búsqueda",
    workingFolderDetail:
      "Todos los chats de este proyecto pueden leer y escribir ahí. Un chat aún puede elegir su propia carpeta.",
    pickFolder:
      "Elige una carpeta en la que todos los chats de este proyecto puedan leer y escribir",
    choose: "Elegir…",
    remove: "Quitar",
    look: "Aspecto",
    projectFolder: "Carpeta del proyecto",
    updateFailed: "No se pudo actualizar el proyecto.",
    folderFailed: "No se pudo establecer la carpeta de trabajo.",
    indexFiles_one: "{{count}} archivo",
    indexFiles_many: "{{count}} de archivos",
    indexFiles_other: "{{count}} archivos",
    filesInContext: "Archivos en el contexto",
    tag: {
      active: "Proyecto activo: {{name}}",
      filesLine: "{{files}} archivos, {{paths}} rutas",
      on: "Activado",
      moveChat: "Mover chat…",
      designSystem: "Sistema de diseño"
    },
    folderOrigin: {
      useAnother: "Usar otra carpeta en este chat",
      openSettings: "Abrir los ajustes del proyecto"
    },
    startIn: "Iniciar un chat en {{name}}",
    code: {
      ready: "Listo",
      opening: "Abriendo {{name}}…",
      startHint: "Inícialo para ver y cambiar lo que pertenece a este proyecto.",
      start: "Iniciar",
      instructionsHint:
        "Mokun lee AGENTS.md, CLAUDE.md, .cursorrules o mokun.md de la carpeta del proyecto: el primero que encuentra.",
      openInEditor: "Abrir en el editor"
    }
  },
  fr: {
    tabs: "Projet",
    tab: {
      chats: "Chats",
      files: "Fichiers",
      knowledge: "Connaissances",
      settings: "Paramètres",
      changes: "Modifications"
    },
    section: {
      instructions: "Instructions",
      sources: "Sources",
      memories: "Souvenirs",
      general: "Général",
      mcp: "Connecteurs",
      skills: "Skills",
      memorySearch: "Mémoire et recherche",
      design: "Design",
      storage: "Stockage",
      danger: "Zone de danger",
      subAgents: "Sous-agents",
      shell: "Shell et sécurité",
      docsync: "Synchronisation des docs"
    },
    edit: "Modifier",
    noInstructions:
      "Dites à Mokun comment travailler dans ce projet : ton, formats, ce qu’il faut éviter.",
    composerSend: "Démarrer le chat",
    context: "Contexte",
    addInstructions: "Ajouter des instructions",
    addWorkingFolder: "Définir un dossier de travail",
    addReadOnlyFolder: "Ajouter un dossier en lecture seule",
    recentFiles: "Fichiers récents",
    recentFilesEmpty: "Les fichiers créés par vos chats apparaissent ici.",
    allFiles: "Tout",
    off: "Désactivé",
    workingFolder: "Dossier de travail",
    memory: "Mémoire",
    index: "Index",
    linkedFolders: "Dossiers liés",
    searchSettings: "Rechercher dans les réglages",
    indexOff: "La recherche dans les documents est désactivée",
    memoryOff: "« Mémoriser automatiquement » est désactivé pour ce projet.",
    openMemorySearch: "Ouvrir Mémoire et recherche",
    workingFolderDetail:
      "Tous les chats de ce projet peuvent y lire et y écrire. Un chat peut toujours choisir son propre dossier.",
    pickFolder:
      "Choisissez un dossier dans lequel tous les chats de ce projet peuvent lire et écrire",
    choose: "Choisir…",
    remove: "Retirer",
    look: "Apparence",
    projectFolder: "Dossier du projet",
    updateFailed: "Impossible de mettre à jour le projet.",
    folderFailed: "Impossible de définir le dossier de travail.",
    indexFiles_one: "{{count}} fichier",
    indexFiles_many: "{{count}} fichiers",
    indexFiles_other: "{{count}} fichiers",
    filesInContext: "Fichiers dans le contexte",
    tag: {
      active: "Projet actif : {{name}}",
      filesLine: "{{files}} fichiers, {{paths}} chemins",
      on: "Activé",
      moveChat: "Déplacer le chat…",
      designSystem: "Système de design"
    },
    folderOrigin: {
      useAnother: "Utiliser un autre dossier pour ce chat",
      openSettings: "Ouvrir les réglages du projet"
    },
    startIn: "Démarrer un chat dans {{name}}",
    code: {
      ready: "Prêt",
      opening: "Ouverture de {{name}}…",
      startHint: "Démarrez-le pour voir et modifier ce qui appartient à ce projet.",
      start: "Démarrer",
      instructionsHint:
        "Mokun lit AGENTS.md, CLAUDE.md, .cursorrules ou mokun.md dans le dossier du projet : le premier qu’il trouve.",
      openInEditor: "Ouvrir dans l’éditeur"
    }
  },
  ja: {
    tabs: "プロジェクト",
    tab: {
      chats: "チャット",
      files: "ファイル",
      knowledge: "ナレッジ",
      settings: "設定",
      changes: "変更"
    },
    section: {
      instructions: "指示",
      sources: "ソース",
      memories: "メモリ",
      general: "汎用",
      mcp: "コネクタ",
      skills: "スキル",
      memorySearch: "メモリと検索",
      design: "デザイン",
      storage: "ストレージ",
      danger: "危険な操作",
      subAgents: "サブエージェント",
      shell: "シェルとセキュリティ",
      docsync: "ドキュメント同期"
    },
    edit: "編集",
    noInstructions:
      "このプロジェクトでの Mokun の動き方（口調、形式、避けてほしいこと）を伝えましょう。",
    composerSend: "チャットを開始",
    context: "コンテキスト",
    addInstructions: "指示を追加",
    addWorkingFolder: "作業フォルダを設定",
    addReadOnlyFolder: "読み取り専用フォルダを追加",
    recentFiles: "最近のファイル",
    recentFilesEmpty: "チャットで作成したファイルがここに表示されます。",
    allFiles: "すべて",
    off: "オフ",
    workingFolder: "作業フォルダ",
    memory: "メモリ",
    index: "インデックス",
    linkedFolders: "リンク済みのフォルダ",
    searchSettings: "設定を検索",
    indexOff: "ドキュメント検索はオフです",
    memoryOff: "このプロジェクトでは「自動で覚える」がオフです。",
    openMemorySearch: "メモリと検索を開く",
    workingFolderDetail:
      "このプロジェクトのすべてのチャットが、そこで読み書きできます。チャットごとに別のフォルダを選ぶこともできます。",
    pickFolder: "このプロジェクトのすべてのチャットが読み書きできるフォルダを選択してください",
    choose: "選択…",
    remove: "削除",
    look: "外観",
    projectFolder: "プロジェクトフォルダ",
    updateFailed: "プロジェクトを更新できませんでした。",
    folderFailed: "作業フォルダを設定できませんでした。",
    indexFiles_other: "{{count}} 個のファイル",
    filesInContext: "コンテキスト内のファイル",
    tag: {
      active: "{{name}} がアクティブです",
      filesLine: "{{files}} 件のファイル、{{paths}} 件のパス",
      on: "オン",
      moveChat: "チャットを移動…",
      designSystem: "デザインシステム"
    },
    folderOrigin: {
      useAnother: "このチャットでは別のフォルダを使う",
      openSettings: "プロジェクト設定を開く"
    },
    startIn: "{{name}}でチャットを開始",
    code: {
      ready: "準備完了",
      opening: "{{name}}を開いています…",
      startHint: "開始すると、このプロジェクトに属するものを表示・変更できます。",
      start: "開始",
      instructionsHint:
        "Mokun はプロジェクトフォルダ内の AGENTS.md、CLAUDE.md、.cursorrules、mokun.md のうち、最初に見つかったものを読み込みます。",
      openInEditor: "エディタで開く"
    }
  },
  "zh-Hans": {
    tabs: "项目",
    tab: {
      chats: "聊天",
      files: "文件",
      knowledge: "知识",
      settings: "设置",
      changes: "更改"
    },
    section: {
      instructions: "指令",
      sources: "来源",
      memories: "记忆",
      general: "通用",
      mcp: "连接器",
      skills: "技能",
      memorySearch: "记忆与搜索",
      design: "设计",
      storage: "存储",
      danger: "危险区域",
      subAgents: "子智能体",
      shell: "Shell 与安全",
      docsync: "文档同步"
    },
    edit: "编辑",
    noInstructions: "告诉 Mokun 在这个项目中该怎么做：语气、格式、要避免的事。",
    composerSend: "开始聊天",
    context: "上下文",
    addInstructions: "添加指令",
    addWorkingFolder: "设置工作文件夹",
    addReadOnlyFolder: "添加只读文件夹",
    recentFiles: "最近的文件",
    recentFilesEmpty: "你的聊天创建的文件会显示在这里。",
    allFiles: "全部",
    off: "关",
    workingFolder: "工作文件夹",
    memory: "记忆",
    index: "索引",
    linkedFolders: "已关联的文件夹",
    searchSettings: "搜索设置",
    indexOff: "文档搜索已关闭",
    memoryOff: "此项目已关闭“自动记忆”。",
    openMemorySearch: "打开记忆与搜索",
    workingFolderDetail: "此项目中的每个聊天都可以在那里读取和写入。聊天仍然可以选择自己的文件夹。",
    pickFolder: "选择一个文件夹，此项目中的每个聊天都可以在其中读取和写入",
    choose: "选择…",
    remove: "移除",
    look: "外观",
    projectFolder: "项目文件夹",
    updateFailed: "无法更新项目。",
    folderFailed: "无法设置工作文件夹。",
    indexFiles_other: "{{count}} 个文件",
    filesInContext: "上下文中的文件",
    tag: {
      active: "当前项目：{{name}}",
      filesLine: "{{files}} 个文件，{{paths}} 个路径",
      on: "开",
      moveChat: "移动聊天…",
      designSystem: "设计系统"
    },
    folderOrigin: {
      useAnother: "为此聊天使用其他文件夹",
      openSettings: "打开项目设置"
    },
    startIn: "在 {{name}} 中开始聊天",
    code: {
      ready: "就绪",
      opening: "正在打开 {{name}}…",
      startHint: "启动后即可查看和更改属于此项目的内容。",
      start: "启动",
      instructionsHint:
        "Mokun 会读取项目文件夹中的 AGENTS.md、CLAUDE.md、.cursorrules 或 mokun.md，以找到的第一个为准。",
      openInEditor: "在编辑器中打开"
    }
  }
};
