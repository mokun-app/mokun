import type { SectionCatalogs } from "../section.js";

const en = {
  appMenu: {
    label: "Application menu",
    mainMenu: "Main Menu"
  },
  panels: {
    sidebar: "Navigation sidebar",
    inspector: "Inspector",
    main: "Main detail",
    resizeSidebar: "Resize sidebar",
    resizeInspector: "Resize inspector",
    resizeHelp: "{{label}} — double-click to reset"
  },
  incognito: {
    chip: "Incognito · deleted when you leave",
    leaveTitle: "Leave incognito?",
    leaveMessage: "This chat and its files are deleted.",
    leaveAction: "Leave and delete"
  },
  modal: {
    close: "Close",
    closeHelp: "Close (Esc)"
  },
  window: {
    titleBar: "Window title bar",
    minimize: "Minimize window",
    toggleSize: "Toggle window size",
    close: "Close window",
    controls: "Window controls",
    restore: "Restore window",
    restoreDown: "Restore Down"
  },
  surface: {
    label: "Surface",
    codeHelp: "Work inside a project",
    chatHelp: "Chat without choosing a project",
    designHelp: "Design anything with a live preview"
  },
  chrome: {
    editor: "Editor",
    browser: "Browser",
    canvas: "Canvas",
    companionSwitch: "Show chat or companion",
    label: "Window chrome",
    hideSidebar: "Hide sidebar",
    showSidebar: "Show sidebar",
    hideTerminal: "Hide terminal",
    showTerminal: "Show terminal",
    hideBrowser: "Hide browser",
    showBrowserOpen: "Show browser (a page is open)",
    showBrowser: "Show browser",
    hideInspector: "Hide inspector",
    showInspector: "Show inspector"
  },
  switcher: {
    switchChatProject: "Switch chat project",
    projectMemoryOn: "Project memory on",
    chatPopover: "Chat project switcher",
    openAnother: "Open folder…",
    recent: "Recent",
    activeDetail: "Active · {{detail}}",
    copyWorkspacePath: "Copy project path",
    chatTitle: "Switch chat project. Each project has its own chats and memory.",
    manageProjects: "All projects…",
    newProject: "New project…",
    projectCounts: "{{documents}}, {{paths}}",
    pathCount_one: "{{count}} path",
    pathCount_other: "{{count}} paths",
    revealStorage: "Reveal project storage",
    copyStoragePath: "Copy project storage path"
  },
  customize: {
    memory: {
      title: "Memory",
      subtitle: "What Mokun remembers across chats"
    },
    index: {
      title: "Index",
      subtitle: "Which folders Mokun can search and quote"
    },
    subAgents: {
      title: "Sub-Agents",
      subtitle: "Sub-agents for side tasks and parallel work"
    },
    mcp: {
      title: "Connectors",
      subtitle: "Connected tools and services"
    },
    skills: {
      title: "Skills",
      subtitle: "Installed skills and what they may run"
    },
    security: {
      title: "Shell & security",
      subtitle: "What shell commands may do without asking"
    },
    docsync: {
      title: "DocSync",
      subtitle: "Library docs matching this project's stack"
    }
  }
} as const;

export const shell: SectionCatalogs<typeof en> = {
  en,
  de: {
    appMenu: {
      label: "Anwendungsmenü",
      mainMenu: "Hauptmenü"
    },
    panels: {
      sidebar: "Navigationsseitenleiste",
      inspector: "Inspektor",
      main: "Hauptbereich",
      resizeSidebar: "Seitenleistenbreite ändern",
      resizeInspector: "Inspektorbreite ändern",
      resizeHelp: "{{label}} – Doppelklick zum Zurücksetzen"
    },
    incognito: {
      chip: "Inkognito · wird beim Verlassen gelöscht",
      leaveTitle: "Inkognito verlassen?",
      leaveMessage: "Dieser Chat und seine Dateien werden gelöscht.",
      leaveAction: "Verlassen und löschen"
    },
    modal: {
      close: "Schließen",
      closeHelp: "Schließen (Esc)"
    },
    window: {
      titleBar: "Fenstertitelleiste",
      minimize: "Fenster minimieren",
      toggleSize: "Fenstergröße umschalten",
      close: "Fenster schließen",
      controls: "Fenstersteuerung",
      restore: "Fenster wiederherstellen",
      restoreDown: "Verkleinern"
    },
    surface: {
      label: "Bereich",
      codeHelp: "In einem Projekt arbeiten",
      chatHelp: "Chatten, ohne ein Projekt zu wählen",
      designHelp: "Gestalte alles mit Live-Vorschau"
    },
    chrome: {
      editor: "Editor",
      browser: "Browser",
      canvas: "Canvas",
      companionSwitch: "Chat oder Begleitansicht anzeigen",
      label: "Fensterleiste",
      hideSidebar: "Seitenleiste ausblenden",
      showSidebar: "Seitenleiste einblenden",
      hideTerminal: "Terminal ausblenden",
      showTerminal: "Terminal einblenden",
      hideBrowser: "Browser ausblenden",
      showBrowserOpen: "Browser einblenden (eine Seite ist geöffnet)",
      showBrowser: "Browser einblenden",
      hideInspector: "Inspektor ausblenden",
      showInspector: "Inspektor einblenden"
    },
    switcher: {
      switchChatProject: "Chat-Projekt wechseln",
      projectMemoryOn: "Projekt-Erinnerungen aktiv",
      chatPopover: "Chat-Projektauswahl",
      openAnother: "Ordner öffnen…",
      recent: "Zuletzt verwendet",
      activeDetail: "Aktiv · {{detail}}",
      copyWorkspacePath: "Projektpfad kopieren",
      chatTitle: "Chat-Projekt wechseln. Jedes Projekt hat eigene Chats und Erinnerungen.",
      manageProjects: "Alle Projekte…",
      newProject: "Neues Projekt…",
      projectCounts: "{{documents}}, {{paths}}",
      pathCount_one: "{{count}} Pfad",
      pathCount_other: "{{count}} Pfade",
      revealStorage: "Projektspeicher anzeigen",
      copyStoragePath: "Projektspeicherpfad kopieren"
    },
    customize: {
      memory: {
        title: "Erinnerungen",
        subtitle: "Was Mokun sich über Chats hinweg merkt"
      },
      index: {
        title: "Index",
        subtitle: "Welche Ordner Mokun durchsuchen und zitieren kann"
      },
      subAgents: {
        title: "Sub-Agenten",
        subtitle: "Sub-Agenten für Nebenaufgaben und parallele Arbeit"
      },
      mcp: {
        title: "Connectors",
        subtitle: "Verbundene Tools und Dienste"
      },
      skills: {
        title: "Skills",
        subtitle: "Installierte Skills und was sie ausführen dürfen"
      },
      security: {
        title: "Shell & Sicherheit",
        subtitle: "Was Shell-Befehle ohne Nachfrage tun dürfen"
      },
      docsync: {
        title: "Doku-Abgleich",
        subtitle: "Bibliotheksdokumentation passend zum Stack dieses Projekts"
      }
    }
  },
  es: {
    appMenu: {
      label: "Menú de la aplicación",
      mainMenu: "Menú principal"
    },
    panels: {
      sidebar: "Barra lateral de navegación",
      inspector: "Inspector",
      main: "Detalle principal",
      resizeSidebar: "Cambiar tamaño de la barra lateral",
      resizeInspector: "Cambiar tamaño del inspector",
      resizeHelp: "{{label}}: doble clic para restablecer"
    },
    incognito: {
      chip: "Incógnito · se elimina al salir",
      leaveTitle: "¿Salir del modo incógnito?",
      leaveMessage: "Este chat y sus archivos se eliminarán.",
      leaveAction: "Salir y eliminar"
    },
    modal: {
      close: "Cerrar",
      closeHelp: "Cerrar (Esc)"
    },
    window: {
      titleBar: "Barra de título de la ventana",
      minimize: "Minimizar ventana",
      toggleSize: "Cambiar tamaño de la ventana",
      close: "Cerrar ventana",
      controls: "Controles de la ventana",
      restore: "Restaurar ventana",
      restoreDown: "Restaurar"
    },
    surface: {
      label: "Espacio",
      codeHelp: "Trabaja dentro de un proyecto",
      chatHelp: "Chatea sin elegir un proyecto",
      designHelp: "Diseña lo que quieras con vista previa en vivo"
    },
    chrome: {
      editor: "Editor",
      browser: "Navegador",
      canvas: "Lienzo",
      companionSwitch: "Mostrar chat o panel complementario",
      label: "Barra de la ventana",
      hideSidebar: "Ocultar barra lateral",
      showSidebar: "Mostrar barra lateral",
      hideTerminal: "Ocultar terminal",
      showTerminal: "Mostrar terminal",
      hideBrowser: "Ocultar navegador",
      showBrowserOpen: "Mostrar navegador (hay una página abierta)",
      showBrowser: "Mostrar navegador",
      hideInspector: "Ocultar inspector",
      showInspector: "Mostrar inspector"
    },
    switcher: {
      switchChatProject: "Cambiar de proyecto de chat",
      projectMemoryOn: "Memoria del proyecto activada",
      chatPopover: "Selector de proyectos de chat",
      openAnother: "Abrir carpeta…",
      recent: "Recientes",
      activeDetail: "Activo · {{detail}}",
      copyWorkspacePath: "Copiar ruta del proyecto",
      chatTitle: "Cambia de proyecto de chat. Cada proyecto tiene sus propios chats y memoria.",
      manageProjects: "Todos los proyectos…",
      newProject: "Nuevo proyecto…",
      projectCounts: "{{documents}}, {{paths}}",
      pathCount_one: "{{count}} ruta",
      pathCount_other: "{{count}} rutas",
      revealStorage: "Mostrar almacenamiento del proyecto",
      copyStoragePath: "Copiar ruta de almacenamiento del proyecto",
      pathCount_many: "{{count}} de rutas"
    },
    customize: {
      memory: {
        title: "Memoria",
        subtitle: "Lo que Mokun recuerda entre chats"
      },
      index: {
        title: "Índice",
        subtitle: "Qué carpetas puede buscar y citar Mokun"
      },
      subAgents: {
        title: "Subagentes",
        subtitle: "Subagentes para tareas secundarias y trabajo en paralelo"
      },
      mcp: {
        title: "Conectores",
        subtitle: "Herramientas y servicios conectados"
      },
      skills: {
        title: "Skills",
        subtitle: "Skills instalados y lo que pueden ejecutar"
      },
      security: {
        title: "Shell y seguridad",
        subtitle: "Lo que pueden hacer los comandos de shell sin preguntar"
      },
      docsync: {
        title: "Sincronización de docs",
        subtitle: "Documentación de bibliotecas acorde al stack de este proyecto"
      }
    }
  },
  fr: {
    appMenu: {
      label: "Menu de l’application",
      mainMenu: "Menu principal"
    },
    panels: {
      sidebar: "Barre latérale de navigation",
      inspector: "Inspecteur",
      main: "Zone principale",
      resizeSidebar: "Redimensionner la barre latérale",
      resizeInspector: "Redimensionner l’inspecteur",
      resizeHelp: "{{label}} — double-cliquez pour réinitialiser"
    },
    incognito: {
      chip: "Incognito · supprimé à la sortie",
      leaveTitle: "Quitter le mode incognito ?",
      leaveMessage: "Ce chat et ses fichiers seront supprimés.",
      leaveAction: "Quitter et supprimer"
    },
    modal: {
      close: "Fermer",
      closeHelp: "Fermer (Échap)"
    },
    window: {
      titleBar: "Barre de titre de la fenêtre",
      minimize: "Réduire la fenêtre",
      toggleSize: "Changer la taille de la fenêtre",
      close: "Fermer la fenêtre",
      controls: "Commandes de la fenêtre",
      restore: "Restaurer la fenêtre",
      restoreDown: "Restaurer"
    },
    surface: {
      label: "Surface",
      codeHelp: "Travailler dans un projet",
      chatHelp: "Discuter sans choisir de projet",
      designHelp: "Concevez tout avec un aperçu en direct"
    },
    chrome: {
      editor: "Éditeur",
      browser: "Navigateur",
      canvas: "Canevas",
      companionSwitch: "Afficher le chat ou le panneau compagnon",
      label: "Barre de la fenêtre",
      hideSidebar: "Masquer la barre latérale",
      showSidebar: "Afficher la barre latérale",
      hideTerminal: "Masquer le terminal",
      showTerminal: "Afficher le terminal",
      hideBrowser: "Masquer le navigateur",
      showBrowserOpen: "Afficher le navigateur (une page est ouverte)",
      showBrowser: "Afficher le navigateur",
      hideInspector: "Masquer l’inspecteur",
      showInspector: "Afficher l’inspecteur"
    },
    switcher: {
      switchChatProject: "Changer de projet de chat",
      projectMemoryOn: "Mémoire du projet activée",
      chatPopover: "Sélecteur de projet de chat",
      openAnother: "Ouvrir un dossier…",
      recent: "Récents",
      activeDetail: "Actif · {{detail}}",
      copyWorkspacePath: "Copier le chemin du projet",
      chatTitle:
        "Changez de projet de chat. Chaque projet a ses propres chats et sa propre mémoire.",
      manageProjects: "Tous les projets…",
      newProject: "Nouveau projet…",
      projectCounts: "{{documents}}, {{paths}}",
      pathCount_one: "{{count}} chemin",
      pathCount_other: "{{count}} chemins",
      revealStorage: "Afficher le stockage du projet",
      copyStoragePath: "Copier le chemin de stockage du projet",
      pathCount_many: "{{count}} de chemins"
    },
    customize: {
      memory: {
        title: "Mémoire",
        subtitle: "Ce dont Mokun se souvient d’un chat à l’autre"
      },
      index: {
        title: "Index",
        subtitle: "Les dossiers que Mokun peut rechercher et citer"
      },
      subAgents: {
        title: "Sous-agents",
        subtitle: "Sous-agents pour les tâches annexes et le travail en parallèle"
      },
      mcp: {
        title: "Connecteurs",
        subtitle: "Outils et services connectés"
      },
      skills: {
        title: "Skills",
        subtitle: "Skills installés et ce qu’ils peuvent exécuter"
      },
      security: {
        title: "Shell et sécurité",
        subtitle: "Ce que les commandes shell peuvent faire sans demander"
      },
      docsync: {
        title: "Synchronisation des docs",
        subtitle: "Documentation des bibliothèques adaptée à la stack de ce projet"
      }
    }
  },
  "zh-Hans": {
    appMenu: {
      label: "应用程序菜单",
      mainMenu: "主菜单"
    },
    panels: {
      sidebar: "导航边栏",
      inspector: "检查器",
      main: "主详情区",
      resizeSidebar: "调整边栏大小",
      resizeInspector: "调整检查器大小",
      resizeHelp: "{{label}}——双击可重置"
    },
    incognito: {
      chip: "无痕 · 离开后删除",
      leaveTitle: "退出无痕模式？",
      leaveMessage: "此聊天及其文件将被删除。",
      leaveAction: "退出并删除"
    },
    modal: {
      close: "关闭",
      closeHelp: "关闭（Esc）"
    },
    window: {
      titleBar: "窗口标题栏",
      minimize: "最小化窗口",
      toggleSize: "切换窗口大小",
      close: "关闭窗口",
      controls: "窗口控件",
      restore: "还原窗口",
      restoreDown: "向下还原"
    },
    surface: {
      label: "界面",
      codeHelp: "在项目中工作",
      chatHelp: "无需选择项目即可聊天",
      designHelp: "借助实时预览设计任何内容"
    },
    chrome: {
      editor: "编辑器",
      browser: "浏览器",
      canvas: "画布",
      companionSwitch: "显示聊天或辅助面板",
      label: "窗口工具栏",
      hideSidebar: "隐藏边栏",
      showSidebar: "显示边栏",
      hideTerminal: "隐藏终端",
      showTerminal: "显示终端",
      hideBrowser: "隐藏浏览器",
      showBrowserOpen: "显示浏览器（有页面已打开）",
      showBrowser: "显示浏览器",
      hideInspector: "隐藏检查器",
      showInspector: "显示检查器"
    },
    switcher: {
      switchChatProject: "切换聊天项目",
      projectMemoryOn: "项目记忆已开启",
      chatPopover: "聊天项目切换器",
      openAnother: "打开文件夹…",
      recent: "最近",
      activeDetail: "当前 · {{detail}}",
      copyWorkspacePath: "复制项目路径",
      chatTitle: "切换聊天项目。每个项目都有自己的聊天和记忆。",
      manageProjects: "所有项目…",
      newProject: "新建项目…",
      projectCounts: "{{documents}}，{{paths}}",
      pathCount_other: "{{count}} 个路径",
      revealStorage: "显示项目存储位置",
      copyStoragePath: "复制项目存储路径"
    },
    customize: {
      memory: {
        title: "记忆",
        subtitle: "Mokun 在各个聊天之间记住的内容"
      },
      index: {
        title: "索引",
        subtitle: "Mokun 可以搜索和引用的文件夹"
      },
      subAgents: {
        title: "子智能体",
        subtitle: "用于支线任务和并行工作的子智能体"
      },
      mcp: {
        title: "连接器",
        subtitle: "已连接的工具和服务"
      },
      skills: {
        title: "技能",
        subtitle: "已安装的技能及其可运行的内容"
      },
      security: {
        title: "Shell 与安全",
        subtitle: "Shell 命令无需询问即可执行的操作"
      },
      docsync: {
        title: "文档同步",
        subtitle: "与此项目技术栈匹配的库文档"
      }
    }
  },
  ja: {
    appMenu: {
      label: "アプリケーションメニュー",
      mainMenu: "メインメニュー"
    },
    panels: {
      sidebar: "ナビゲーションサイドバー",
      inspector: "インスペクタ",
      main: "メイン領域",
      resizeSidebar: "サイドバーのサイズを変更",
      resizeInspector: "インスペクタのサイズを変更",
      resizeHelp: "{{label}}（ダブルクリックでリセット）"
    },
    incognito: {
      chip: "シークレット · 退出すると削除",
      leaveTitle: "シークレットを終了しますか？",
      leaveMessage: "このチャットとそのファイルは削除されます。",
      leaveAction: "終了して削除"
    },
    modal: {
      close: "閉じる",
      closeHelp: "閉じる（Esc）"
    },
    window: {
      titleBar: "ウインドウのタイトルバー",
      minimize: "ウインドウを最小化",
      toggleSize: "ウインドウサイズを切り替え",
      close: "ウインドウを閉じる",
      controls: "ウインドウのコントロール",
      restore: "ウインドウを元のサイズに戻す",
      restoreDown: "元のサイズに戻す"
    },
    surface: {
      label: "画面",
      codeHelp: "プロジェクト内で作業",
      chatHelp: "プロジェクトを選ばずにチャット",
      designHelp: "ライブプレビューで何でもデザイン"
    },
    chrome: {
      editor: "エディタ",
      browser: "ブラウザ",
      canvas: "キャンバス",
      companionSwitch: "チャットまたは補助パネルを表示",
      label: "ウインドウのツールバー",
      hideSidebar: "サイドバーを隠す",
      showSidebar: "サイドバーを表示",
      hideTerminal: "ターミナルを隠す",
      showTerminal: "ターミナルを表示",
      hideBrowser: "ブラウザを隠す",
      showBrowserOpen: "ブラウザを表示（ページを開いています）",
      showBrowser: "ブラウザを表示",
      hideInspector: "インスペクタを隠す",
      showInspector: "インスペクタを表示"
    },
    switcher: {
      switchChatProject: "チャットプロジェクトを切り替え",
      projectMemoryOn: "プロジェクトのメモリ：オン",
      chatPopover: "チャットプロジェクトの切り替え",
      openAnother: "フォルダを開く…",
      recent: "最近使った項目",
      activeDetail: "使用中 · {{detail}}",
      copyWorkspacePath: "プロジェクトのパスをコピー",
      chatTitle:
        "チャットプロジェクトを切り替えます。プロジェクトごとにチャットとメモリが分かれています。",
      manageProjects: "すべてのプロジェクト…",
      newProject: "新規プロジェクト…",
      projectCounts: "{{documents}}、{{paths}}",
      pathCount_other: "{{count}} 個のパス",
      revealStorage: "プロジェクトの保存場所を表示",
      copyStoragePath: "プロジェクトの保存先パスをコピー"
    },
    customize: {
      memory: {
        title: "メモリ",
        subtitle: "Mokun がチャットをまたいで覚えていること"
      },
      index: {
        title: "インデックス",
        subtitle: "Mokun が検索・引用できるフォルダ"
      },
      subAgents: {
        title: "サブエージェント",
        subtitle: "サイドタスクや並行作業のためのサブエージェント"
      },
      mcp: {
        title: "コネクタ",
        subtitle: "接続済みのツールとサービス"
      },
      skills: {
        title: "スキル",
        subtitle: "インストール済みのスキルと実行できる内容"
      },
      security: {
        title: "シェルとセキュリティ",
        subtitle: "シェルコマンドが確認なしで実行できること"
      },
      docsync: {
        title: "ドキュメント同期",
        subtitle: "このプロジェクトのスタックに合ったライブラリのドキュメント"
      }
    }
  }
};
