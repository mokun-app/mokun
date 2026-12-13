import type { SectionCatalogs } from "../section.js";

/** The Design tab's folders (UI: "Projects"): sidebar tree, menus, dialogs and the start page chip. */
const en = {
  count: {
    designs_one: "{{count}} design",
    designs_other: "{{count}} designs",
    projects_one: "{{count}} project",
    projects_other: "{{count}} projects"
  },
  sidebar: {
    newDesign: "New design",
    loose: "Loose designs",
    folderList: "Projects",
    chatList: "Chats of {{name}}",
    now: "Now",
    pinned: "Pinned",
    newDesignIn: "New design in {{name}}",
    expand: "Expand",
    collapse: "Collapse",
    openDesign: "Open design"
  },
  menu: {
    newDesignHere: "New design here",
    rename: "Rename…",
    designSystem: "Design system…",
    pin: "Pin",
    unpin: "Unpin",
    delete: "Delete project…",
    moveTo: "Move to…",
    moveHeader: "Move “{{name}}” to",
    noProject: "No project",
    useProjectSystem: "Use project system"
  },
  system: {
    header: "Design system of “{{name}}”",
    note: "Designs without a system of their own follow it.",
    none: "No design system"
  },
  dialog: {
    newTitle: "New project",
    newButton: "Create",
    nameLabel: "Project name",
    namePlaceholder: "Brand, campaign, client…",
    renameTitle: "Rename project",
    renameButton: "Rename",
    deleteTitle: "Delete project “{{name}}”?",
    deleteMessage:
      "Its designs stay and become loose designs. The project’s shared design system and sources are removed.",
    deleteButton: "Delete"
  },
  startPage: {
    inProject: "In {{name}}",
    removeChip: "Create outside {{name}}"
  },
  failure: {
    created: "The project could not be created",
    renamed: "The project could not be renamed",
    deleted: "The project could not be deleted",
    moved: "The design could not be moved",
    pinned: "The project could not be pinned",
    system: "The design system could not be applied"
  },
  handoff: {
    title: "Add “{{name}}” to a chat project",
    chatList: "Chat projects",
    noChatProjects: "There is no chat project yet. Create one in the Chat tab first.",
    landsAsCopy: "Lands as a copy in library/. Adding it again replaces it.",
    origin: "Came from here",
    originHelp: "The chat project this design was started from",
    confirm: "Add to project",
    close: "Close",
    openProject: "Open project",
    showPage: "Show page",
    done: "Added to {{project}}",
    failed: "The design could not be added to the chat project"
  },
  openInDesign: {
    title: "Open “{{name}}” in Design",
    looseDesign: "A loose design",
    newProject: "New project…",
    failed: "The page could not be opened in Design",
    workspaceFailed: "The project could not be opened in Design",
    existing: "“{{name}}” is already in a design.",
    openExisting: "Open the existing design",
    createAnother: "Create another"
  },
  library: {
    designs: "Designs",
    fromDesign: "From {{path}}"
  },
  provenance: {
    from: {
      chat: "From your chat “{{title}}”",
      chatUntitled: "From your chat",
      design: "From the design “{{title}}”",
      designUntitled: "From the design",
      app: "From your app “{{title}}”",
      appUntitled: "From your app",
      library: "From the library"
    },
    copied: {
      chat: "Copied from your chat “{{title}}”",
      chatUntitled: "Copied from your chat",
      design: "Copied from the design “{{title}}”",
      designUntitled: "Copied from the design",
      app: "Copied from your app “{{title}}”",
      appUntitled: "Copied from your app",
      library: "Copied from the library"
    },
    gone: "{{text}} (no longer available)",
    notOpen: "{{text}} (not open in this window)",
    newer: "Newer version in “{{title}}” · View",
    newerUntitled: "Newer version available · View",
    newerLibrary: "Newer version in the library · View",
    changed: {
      design: "Changed in Design · View",
      library: "Changed in the library · View",
      app: "Changed in your app · View"
    },
    disconnect: "Disconnect",
    options: "Options"
  }
} as const;

export const designFolders: SectionCatalogs<typeof en> = {
  en,
  de: {
    count: {
      designs_one: "{{count}} Design",
      designs_other: "{{count}} Designs",
      projects_one: "{{count}} Projekt",
      projects_other: "{{count}} Projekte"
    },
    sidebar: {
      newDesign: "Neues Design",
      loose: "Einzelne Designs",
      folderList: "Projekte",
      chatList: "Chats von {{name}}",
      now: "Jetzt",
      pinned: "Angeheftet",
      newDesignIn: "Neues Design in {{name}}",
      expand: "Ausklappen",
      collapse: "Einklappen",
      openDesign: "Design öffnen"
    },
    menu: {
      newDesignHere: "Neues Design hier",
      rename: "Umbenennen…",
      designSystem: "Designsystem…",
      pin: "Anheften",
      unpin: "Lösen",
      delete: "Projekt löschen…",
      moveTo: "Verschieben nach…",
      moveHeader: "„{{name}}“ verschieben nach",
      noProject: "Kein Projekt",
      useProjectSystem: "Projekt-Designsystem verwenden"
    },
    system: {
      header: "Designsystem von „{{name}}“",
      note: "Designs ohne eigenes Designsystem folgen diesem.",
      none: "Kein Designsystem"
    },
    dialog: {
      newTitle: "Neues Projekt",
      newButton: "Erstellen",
      nameLabel: "Projektname",
      namePlaceholder: "Marke, Kampagne, Kunde…",
      renameTitle: "Projekt umbenennen",
      renameButton: "Umbenennen",
      deleteTitle: "Projekt „{{name}}“ löschen?",
      deleteMessage:
        "Seine Designs bleiben erhalten und werden zu einzelnen Designs. Das gemeinsame Designsystem und die Quellen des Projekts werden entfernt.",
      deleteButton: "Löschen"
    },
    startPage: {
      inProject: "In {{name}}",
      removeChip: "Außerhalb von {{name}} erstellen"
    },
    failure: {
      created: "Das Projekt konnte nicht erstellt werden",
      renamed: "Das Projekt konnte nicht umbenannt werden",
      deleted: "Das Projekt konnte nicht gelöscht werden",
      moved: "Das Design konnte nicht verschoben werden",
      pinned: "Das Projekt konnte nicht angeheftet werden",
      system: "Das Designsystem konnte nicht angewendet werden"
    },
    handoff: {
      title: "„{{name}}“ zu einem Chat-Projekt hinzufügen",
      chatList: "Chat-Projekte",
      noChatProjects: "Es gibt noch kein Chat-Projekt. Lege zuerst eines im Chat-Tab an.",
      landsAsCopy: "Landet als Kopie in library/. Erneutes Hinzufügen ersetzt sie.",
      origin: "Hier entstanden",
      originHelp: "Das Chat-Projekt, aus dem dieses Design entstanden ist",
      confirm: "Zum Projekt hinzufügen",
      close: "Schließen",
      openProject: "Projekt öffnen",
      showPage: "Seite anzeigen",
      done: "Zu {{project}} hinzugefügt",
      failed: "Das Design konnte nicht zum Chat-Projekt hinzugefügt werden"
    },
    openInDesign: {
      title: "„{{name}}“ in Design öffnen",
      looseDesign: "Ein einzelnes Design",
      newProject: "Neues Projekt…",
      failed: "Die Seite konnte nicht in Design geöffnet werden",
      workspaceFailed: "Das Projekt konnte nicht in Design geöffnet werden",
      existing: "„{{name}}“ ist schon in einem Design.",
      openExisting: "Vorhandenes Design öffnen",
      createAnother: "Weiteres erstellen"
    },
    library: {
      designs: "Designs",
      fromDesign: "Aus {{path}}"
    },
    provenance: {
      from: {
        chat: "Aus deinem Chat „{{title}}“",
        chatUntitled: "Aus deinem Chat",
        design: "Aus dem Design „{{title}}“",
        designUntitled: "Aus dem Design",
        app: "Aus deiner App „{{title}}“",
        appUntitled: "Aus deiner App",
        library: "Aus der Bibliothek"
      },
      copied: {
        chat: "Kopiert aus deinem Chat „{{title}}“",
        chatUntitled: "Kopiert aus deinem Chat",
        design: "Kopiert aus dem Design „{{title}}“",
        designUntitled: "Kopiert aus dem Design",
        app: "Kopiert aus deiner App „{{title}}“",
        appUntitled: "Kopiert aus deiner App",
        library: "Kopiert aus der Bibliothek"
      },
      gone: "{{text}} (nicht mehr vorhanden)",
      notOpen: "{{text}} (in diesem Fenster nicht geöffnet)",
      newer: "Neuere Fassung in „{{title}}“ · Ansehen",
      newerUntitled: "Neuere Fassung vorhanden · Ansehen",
      newerLibrary: "Neuere Fassung in der Bibliothek · Ansehen",
      changed: {
        design: "In Design geändert · Ansehen",
        library: "In der Bibliothek geändert · Ansehen",
        app: "In deiner App geändert · Ansehen"
      },
      disconnect: "Verbindung trennen",
      options: "Optionen"
    }
  },
  es: {
    count: {
      designs_one: "{{count}} diseño",
      designs_other: "{{count}} diseños",
      designs_many: "{{count}} de diseños",
      projects_one: "{{count}} proyecto",
      projects_other: "{{count}} proyectos",
      projects_many: "{{count}} de proyectos"
    },
    sidebar: {
      newDesign: "Nuevo diseño",
      loose: "Diseños sueltos",
      folderList: "Proyectos",
      chatList: "Chats de {{name}}",
      now: "Ahora",
      pinned: "Fijado",
      newDesignIn: "Nuevo diseño en {{name}}",
      expand: "Expandir",
      collapse: "Contraer",
      openDesign: "Abrir diseño"
    },
    menu: {
      newDesignHere: "Nuevo diseño aquí",
      rename: "Renombrar…",
      designSystem: "Sistema de diseño…",
      pin: "Fijar",
      unpin: "Dejar de fijar",
      delete: "Eliminar proyecto…",
      moveTo: "Mover a…",
      moveHeader: "Mover «{{name}}» a",
      noProject: "Sin proyecto",
      useProjectSystem: "Usar el sistema del proyecto"
    },
    system: {
      header: "Sistema de diseño de «{{name}}»",
      note: "Los diseños sin sistema propio siguen este.",
      none: "Sin sistema de diseño"
    },
    dialog: {
      newTitle: "Nuevo proyecto",
      newButton: "Crear",
      nameLabel: "Nombre del proyecto",
      namePlaceholder: "Marca, campaña, cliente…",
      renameTitle: "Renombrar proyecto",
      renameButton: "Renombrar",
      deleteTitle: "¿Eliminar el proyecto «{{name}}»?",
      deleteMessage:
        "Sus diseños se conservan y pasan a ser diseños sueltos. Se eliminan el sistema de diseño compartido y las fuentes del proyecto.",
      deleteButton: "Eliminar"
    },
    startPage: {
      inProject: "En {{name}}",
      removeChip: "Crear fuera de {{name}}"
    },
    failure: {
      created: "No se pudo crear el proyecto",
      renamed: "No se pudo renombrar el proyecto",
      deleted: "No se pudo eliminar el proyecto",
      moved: "No se pudo mover el diseño",
      pinned: "No se pudo fijar el proyecto",
      system: "No se pudo aplicar el sistema de diseño"
    },
    handoff: {
      title: "Añadir «{{name}}» a un proyecto de chat",
      chatList: "Proyectos de chat",
      noChatProjects: "Aún no hay ningún proyecto de chat. Crea uno primero en la pestaña Chat.",
      landsAsCopy: "Se guarda como copia en library/. Volver a añadirla la reemplaza.",
      origin: "Creado aquí",
      originHelp: "El proyecto de chat del que partió este diseño",
      confirm: "Añadir al proyecto",
      close: "Cerrar",
      openProject: "Abrir proyecto",
      showPage: "Mostrar página",
      done: "Añadido a {{project}}",
      failed: "No se pudo añadir el diseño al proyecto de chat"
    },
    openInDesign: {
      title: "Abrir «{{name}}» en Diseño",
      looseDesign: "Un diseño suelto",
      newProject: "Nuevo proyecto…",
      failed: "No se pudo abrir la página en Diseño",
      workspaceFailed: "No se pudo abrir el proyecto en Diseño",
      existing: "«{{name}}» ya está en un diseño.",
      openExisting: "Abrir el diseño existente",
      createAnother: "Crear otro"
    },
    library: {
      designs: "Diseños",
      fromDesign: "De {{path}}"
    },
    provenance: {
      from: {
        chat: "De tu chat «{{title}}»",
        chatUntitled: "De tu chat",
        design: "Del diseño «{{title}}»",
        designUntitled: "Del diseño",
        app: "De tu app «{{title}}»",
        appUntitled: "De tu app",
        library: "De la biblioteca"
      },
      copied: {
        chat: "Copiado de tu chat «{{title}}»",
        chatUntitled: "Copiado de tu chat",
        design: "Copiado del diseño «{{title}}»",
        designUntitled: "Copiado del diseño",
        app: "Copiado de tu app «{{title}}»",
        appUntitled: "Copiado de tu app",
        library: "Copiado de la biblioteca"
      },
      gone: "{{text}} (ya no está disponible)",
      notOpen: "{{text}} (no está abierto en esta ventana)",
      newer: "Versión más reciente en «{{title}}» · Ver",
      newerUntitled: "Hay una versión más reciente · Ver",
      newerLibrary: "Versión más reciente en la biblioteca · Ver",
      changed: {
        design: "Modificado en Diseño · Ver",
        library: "Modificado en la biblioteca · Ver",
        app: "Modificado en tu app · Ver"
      },
      disconnect: "Desconectar",
      options: "Opciones"
    }
  },
  fr: {
    count: {
      designs_one: "{{count}} design",
      designs_other: "{{count}} designs",
      designs_many: "{{count}} de designs",
      projects_one: "{{count}} projet",
      projects_other: "{{count}} projets",
      projects_many: "{{count}} de projets"
    },
    sidebar: {
      newDesign: "Nouveau design",
      loose: "Designs isolés",
      folderList: "Projets",
      chatList: "Chats de {{name}}",
      now: "À l’instant",
      pinned: "Épinglés",
      newDesignIn: "Nouveau design dans {{name}}",
      expand: "Développer",
      collapse: "Réduire",
      openDesign: "Ouvrir le design"
    },
    menu: {
      newDesignHere: "Nouveau design ici",
      rename: "Renommer…",
      designSystem: "Système de design…",
      pin: "Épingler",
      unpin: "Désépingler",
      delete: "Supprimer le projet…",
      moveTo: "Déplacer vers…",
      moveHeader: "Déplacer « {{name}} » vers",
      noProject: "Aucun projet",
      useProjectSystem: "Utiliser le système du projet"
    },
    system: {
      header: "Système de design de « {{name}} »",
      note: "Les designs sans système propre suivent celui-ci.",
      none: "Aucun système de design"
    },
    dialog: {
      newTitle: "Nouveau projet",
      newButton: "Créer",
      nameLabel: "Nom du projet",
      namePlaceholder: "Marque, campagne, client…",
      renameTitle: "Renommer le projet",
      renameButton: "Renommer",
      deleteTitle: "Supprimer le projet « {{name}} » ?",
      deleteMessage:
        "Ses designs sont conservés et deviennent des designs isolés. Le système de design partagé et les sources du projet sont supprimés.",
      deleteButton: "Supprimer"
    },
    startPage: {
      inProject: "Dans {{name}}",
      removeChip: "Créer en dehors de {{name}}"
    },
    failure: {
      created: "Le projet n’a pas pu être créé",
      renamed: "Le projet n’a pas pu être renommé",
      deleted: "Le projet n’a pas pu être supprimé",
      moved: "Le design n’a pas pu être déplacé",
      pinned: "Le projet n’a pas pu être épinglé",
      system: "Le système de design n’a pas pu être appliqué"
    },
    handoff: {
      title: "Ajouter « {{name}} » à un projet de chat",
      chatList: "Projets de chat",
      noChatProjects:
        "Il n’y a pas encore de projet de chat. Créez-en d’abord un dans l’onglet Chat.",
      landsAsCopy: "Arrive comme copie dans library/. Un nouvel ajout la remplace.",
      origin: "Créé ici",
      originHelp: "Le projet de chat dont ce design est issu",
      confirm: "Ajouter au projet",
      close: "Fermer",
      openProject: "Ouvrir le projet",
      showPage: "Afficher la page",
      done: "Ajouté à {{project}}",
      failed: "Le design n’a pas pu être ajouté au projet de chat"
    },
    openInDesign: {
      title: "Ouvrir « {{name}} » dans Design",
      looseDesign: "Un design isolé",
      newProject: "Nouveau projet…",
      failed: "La page n’a pas pu être ouverte dans Design",
      workspaceFailed: "Le projet n’a pas pu être ouvert dans Design",
      existing: "« {{name}} » est déjà dans un design.",
      openExisting: "Ouvrir le design existant",
      createAnother: "En créer un autre"
    },
    library: {
      designs: "Designs",
      fromDesign: "Depuis {{path}}"
    },
    provenance: {
      from: {
        chat: "Depuis votre chat « {{title}} »",
        chatUntitled: "Depuis votre chat",
        design: "Depuis le design « {{title}} »",
        designUntitled: "Depuis le design",
        app: "Depuis votre application « {{title}} »",
        appUntitled: "Depuis votre application",
        library: "Depuis la bibliothèque"
      },
      copied: {
        chat: "Copié depuis votre chat « {{title}} »",
        chatUntitled: "Copié depuis votre chat",
        design: "Copié depuis le design « {{title}} »",
        designUntitled: "Copié depuis le design",
        app: "Copié depuis votre application « {{title}} »",
        appUntitled: "Copié depuis votre application",
        library: "Copié depuis la bibliothèque"
      },
      gone: "{{text}} (n’est plus disponible)",
      notOpen: "{{text}} (n’est pas ouvert dans cette fenêtre)",
      newer: "Version plus récente dans « {{title}} » · Voir",
      newerUntitled: "Version plus récente disponible · Voir",
      newerLibrary: "Version plus récente dans la bibliothèque · Voir",
      changed: {
        design: "Modifié dans Design · Voir",
        library: "Modifié dans la bibliothèque · Voir",
        app: "Modifié dans votre application · Voir"
      },
      disconnect: "Déconnecter",
      options: "Options"
    }
  },
  "zh-Hans": {
    count: {
      designs_other: "{{count}} 个设计",
      projects_other: "{{count}} 个项目"
    },
    sidebar: {
      newDesign: "新建设计",
      loose: "独立设计",
      folderList: "项目",
      chatList: "{{name}} 的聊天",
      now: "刚刚",
      pinned: "已置顶",
      newDesignIn: "在 {{name}} 中新建设计",
      expand: "展开",
      collapse: "收起",
      openDesign: "打开设计"
    },
    menu: {
      newDesignHere: "在此新建设计",
      rename: "重命名…",
      designSystem: "设计系统…",
      pin: "置顶",
      unpin: "取消置顶",
      delete: "删除项目…",
      moveTo: "移动到…",
      moveHeader: "将“{{name}}”移动到",
      noProject: "无项目",
      useProjectSystem: "使用项目的设计系统"
    },
    system: {
      header: "“{{name}}”的设计系统",
      note: "没有自己设计系统的设计会沿用它。",
      none: "无设计系统"
    },
    dialog: {
      newTitle: "新建项目",
      newButton: "创建",
      nameLabel: "项目名称",
      namePlaceholder: "品牌、活动、客户…",
      renameTitle: "重命名项目",
      renameButton: "重命名",
      deleteTitle: "删除项目“{{name}}”？",
      deleteMessage: "其中的设计会保留并变为单独的设计。项目共享的设计系统和资料来源将被移除。",
      deleteButton: "删除"
    },
    startPage: {
      inProject: "在 {{name}} 中",
      removeChip: "不在 {{name}} 中创建"
    },
    failure: {
      created: "无法创建项目",
      renamed: "无法重命名项目",
      deleted: "无法删除项目",
      moved: "无法移动设计",
      pinned: "无法置顶项目",
      system: "无法应用设计系统"
    },
    handoff: {
      title: "将“{{name}}”添加到聊天项目",
      chatList: "聊天项目",
      noChatProjects: "还没有聊天项目。请先在“聊天”标签页中创建一个。",
      landsAsCopy: "将作为副本放入 library/；再次添加会替换该副本。",
      origin: "创建于此",
      originHelp: "此设计最初来自的聊天项目",
      confirm: "添加到项目",
      close: "关闭",
      openProject: "打开项目",
      showPage: "显示页面",
      done: "已添加到 {{project}}",
      failed: "无法将设计添加到聊天项目"
    },
    openInDesign: {
      title: "在设计中打开“{{name}}”",
      looseDesign: "一个独立设计",
      newProject: "新建项目…",
      failed: "无法在设计中打开该页面",
      workspaceFailed: "无法在设计中打开该项目",
      existing: "“{{name}}”已在某个设计中。",
      openExisting: "打开现有设计",
      createAnother: "另外创建"
    },
    library: {
      designs: "设计",
      fromDesign: "来自 {{path}}"
    },
    provenance: {
      from: {
        chat: "来自你的聊天“{{title}}”",
        chatUntitled: "来自你的聊天",
        design: "来自设计“{{title}}”",
        designUntitled: "来自设计",
        app: "来自你的应用“{{title}}”",
        appUntitled: "来自你的应用",
        library: "来自资料库"
      },
      copied: {
        chat: "复制自你的聊天“{{title}}”",
        chatUntitled: "复制自你的聊天",
        design: "复制自设计“{{title}}”",
        designUntitled: "复制自设计",
        app: "复制自你的应用“{{title}}”",
        appUntitled: "复制自你的应用",
        library: "复制自资料库"
      },
      gone: "{{text}}（已不存在）",
      notOpen: "{{text}}（未在此窗口中打开）",
      newer: "“{{title}}”中有较新版本 · 查看",
      newerUntitled: "有较新版本 · 查看",
      newerLibrary: "资料库中有较新版本 · 查看",
      changed: {
        design: "已在设计中更改 · 查看",
        library: "已在资料库中更改 · 查看",
        app: "已在你的应用中更改 · 查看"
      },
      disconnect: "断开连接",
      options: "选项"
    }
  },
  ja: {
    count: {
      designs_other: "{{count}} 件のデザイン",
      projects_other: "{{count}} 件のプロジェクト"
    },
    sidebar: {
      newDesign: "新しいデザイン",
      loose: "単独のデザイン",
      folderList: "プロジェクト",
      chatList: "{{name}} のチャット",
      now: "今",
      pinned: "ピン留め済み",
      newDesignIn: "{{name}} に新しいデザイン",
      expand: "展開",
      collapse: "折りたたむ",
      openDesign: "デザインを開く"
    },
    menu: {
      newDesignHere: "ここに新しいデザイン",
      rename: "名前を変更…",
      designSystem: "デザインシステム…",
      pin: "ピン留め",
      unpin: "ピン留めを外す",
      delete: "プロジェクトを削除…",
      moveTo: "移動先…",
      moveHeader: "「{{name}}」の移動先",
      noProject: "プロジェクトなし",
      useProjectSystem: "プロジェクトのシステムを使用"
    },
    system: {
      header: "「{{name}}」のデザインシステム",
      note: "独自のシステムを持たないデザインはこれに従います。",
      none: "デザインシステムなし"
    },
    dialog: {
      newTitle: "新規プロジェクト",
      newButton: "作成",
      nameLabel: "プロジェクト名",
      namePlaceholder: "ブランド、キャンペーン、クライアント…",
      renameTitle: "プロジェクト名を変更",
      renameButton: "名前を変更",
      deleteTitle: "プロジェクト「{{name}}」を削除しますか？",
      deleteMessage:
        "デザインは残り、単独のデザインになります。プロジェクトで共有しているデザインシステムとソースは削除されます。",
      deleteButton: "削除"
    },
    startPage: {
      inProject: "{{name}} 内",
      removeChip: "{{name}} の外で作成"
    },
    failure: {
      created: "プロジェクトを作成できませんでした",
      renamed: "プロジェクト名を変更できませんでした",
      deleted: "プロジェクトを削除できませんでした",
      moved: "デザインを移動できませんでした",
      pinned: "プロジェクトをピン留めできませんでした",
      system: "デザインシステムを適用できませんでした"
    },
    handoff: {
      title: "「{{name}}」をチャットプロジェクトに追加",
      chatList: "チャットプロジェクト",
      noChatProjects: "チャットプロジェクトがまだありません。先にチャットタブで作成してください。",
      landsAsCopy: "library/ にコピーとして保存されます。もう一度追加すると置き換えられます。",
      origin: "ここから作成",
      originHelp: "このデザインの元になったチャットプロジェクト",
      confirm: "プロジェクトに追加",
      close: "閉じる",
      openProject: "プロジェクトを開く",
      showPage: "ページを表示",
      done: "{{project}} に追加しました",
      failed: "デザインをチャットプロジェクトに追加できませんでした"
    },
    openInDesign: {
      title: "「{{name}}」をデザインで開く",
      looseDesign: "単独のデザイン",
      newProject: "新規プロジェクト…",
      failed: "ページをデザインで開けませんでした",
      workspaceFailed: "プロジェクトをデザインで開けませんでした",
      existing: "「{{name}}」はすでにデザインにあります。",
      openExisting: "既存のデザインを開く",
      createAnother: "別に作成"
    },
    library: {
      designs: "デザイン",
      fromDesign: "{{path}} から"
    },
    provenance: {
      from: {
        chat: "チャット「{{title}}」から",
        chatUntitled: "チャットから",
        design: "デザイン「{{title}}」から",
        designUntitled: "デザインから",
        app: "アプリ「{{title}}」から",
        appUntitled: "アプリから",
        library: "ライブラリから"
      },
      copied: {
        chat: "チャット「{{title}}」からコピー",
        chatUntitled: "チャットからコピー",
        design: "デザイン「{{title}}」からコピー",
        designUntitled: "デザインからコピー",
        app: "アプリ「{{title}}」からコピー",
        appUntitled: "アプリからコピー",
        library: "ライブラリからコピー"
      },
      gone: "{{text}}（利用できません）",
      notOpen: "{{text}}（このウインドウでは開いていません）",
      newer: "「{{title}}」に新しいバージョン · 表示",
      newerUntitled: "新しいバージョンあり · 表示",
      newerLibrary: "ライブラリに新しいバージョン · 表示",
      changed: {
        design: "デザインで変更 · 表示",
        library: "ライブラリで変更 · 表示",
        app: "アプリで変更 · 表示"
      },
      disconnect: "接続を解除",
      options: "オプション"
    }
  }
};
