import type { SectionCatalogs } from "../section.js";

const en = {
  projects: "Projects",
  chats: "Chats",
  newProject: "New project",
  showMore: "Show {{n}} more",
  showMoreChats: "Show {{n}} more chats",
  showLess: "Show less",
  empty: "No chats yet",
  needsYou: "Needs you",
  running: "{{n}} running",
  newChatIn: "New chat in {{name}}",
  pin: "Pin to top",
  unpin: "Unpin",
  deleteProject: "Delete project…",
  projectActions: "Project actions",
  expand: "Expand",
  collapse: "Collapse",
  pinFailed: "Could not pin the project",
  moveUp: "Move up",
  moveDown: "Move down",
  newAutomationIn: "New automation in {{name}}",
  code: {
    asleep: "Asleep",
    sleep: "Put to sleep",
    working: "Working",
    alreadyAsleep: "Already asleep",
    terminalRunning: "A terminal is still running here. Close its tab to put the project to sleep.",
    remove: "Remove from list",
    sleepFailed: "Work is still running here. Put it to sleep when it is done."
  },
  move: {
    menu: "Move to project…",
    title: "Move “{{title}}” to…",
    noProject: "Chats · no project",
    happens: "What happens",
    follows: "From your next message it follows that project’s instructions, knowledge and memory.",
    stays: "Files saved to the project and its memories stay in {{source}}.",
    copyMemories: "Also copy this chat’s memories to {{target}}",
    confirm: "Move chat"
  },
  moved: {
    to: "Moved to {{target}}",
    folders: "Folder access not carried over: {{folders}}",
    kept: "Stayed in {{origin}}: {{files}}",
    previous: "the previous project"
  },
  refusal: {
    unavailable: "The runtime cannot move chats right now.",
    sessionNotFound: "This chat no longer exists.",
    notAChat: "Only chats can be moved to a project.",
    projectNotFound: "That project no longer exists.",
    sessionRunning: "This chat is still running. Stop it or wait until it finishes, then move it.",
    sessionWaiting:
      "This chat is waiting for your answer or approval. Answer it first, then move it.",
    sessionIncognito: "Incognito chats are never saved, so they cannot be moved.",
    designProject: "Designs belong to the Design tab and cannot be moved here.",
    sameProject: "The chat is already in this project.",
    targetExists: "That project already holds a folder for this chat, so nothing was moved.",
    moveFailed: "The chat could not be moved. Nothing was changed.",
    other: "The chat could not be moved."
  },
  chatCount_one: "{{count}} chat",
  chatCount_other: "{{count}} chats",
  automationRuns: "{{name}} · {{n}} runs",
  foldRuns: "Fold the runs",
  showRuns: "Show the runs",
  archiveProject: "Archive project",
  loadingChats: "Loading chats…",
  loadFailed: "Couldn't load chats",
  archivedToast: "“{{name}}” archived"
} as const;

export const chatTree: SectionCatalogs<typeof en> = {
  en,
  de: {
    projects: "Projekte",
    chats: "Chats",
    newProject: "Neues Projekt",
    showMore: "{{n}} weitere anzeigen",
    showMoreChats: "{{n}} weitere Chats anzeigen",
    showLess: "Weniger anzeigen",
    empty: "Noch keine Chats",
    needsYou: "Wartet auf dich",
    running: "{{n}} laufend",
    newChatIn: "Neuer Chat in {{name}}",
    pin: "Oben anheften",
    unpin: "Lösen",
    deleteProject: "Projekt löschen…",
    projectActions: "Projektaktionen",
    expand: "Ausklappen",
    collapse: "Einklappen",
    pinFailed: "Projekt konnte nicht angeheftet werden",
    moveUp: "Nach oben",
    moveDown: "Nach unten",
    newAutomationIn: "Neue Automation in {{name}}",
    code: {
      asleep: "Schläft",
      sleep: "Schlafen legen",
      working: "Arbeitet",
      alreadyAsleep: "Schläft bereits",
      terminalRunning:
        "Hier läuft noch ein Terminal. Schließe seinen Tab, um das Projekt schlafen zu legen.",
      remove: "Aus der Liste entfernen",
      sleepFailed: "Hier läuft noch eine Aufgabe. Lege das Projekt schlafen, sobald sie fertig ist."
    },
    move: {
      menu: "In Projekt verschieben…",
      title: "„{{title}}“ verschieben nach…",
      noProject: "Chats · ohne Projekt",
      happens: "Was passiert",
      follows:
        "Ab deiner nächsten Nachricht folgt er den Anweisungen, dem Wissen und den Erinnerungen dieses Projekts.",
      stays: "Im Projekt gesicherte Dateien und seine Erinnerungen bleiben in {{source}}.",
      copyMemories: "Erinnerungen dieses Chats auch nach {{target}} kopieren",
      confirm: "Chat verschieben"
    },
    moved: {
      to: "Nach {{target}} verschoben",
      folders: "Ordnerzugriff nicht übernommen: {{folders}}",
      kept: "Verblieben in {{origin}}: {{files}}",
      previous: "dem vorherigen Projekt"
    },
    refusal: {
      unavailable: "Die Runtime kann Chats gerade nicht verschieben.",
      sessionNotFound: "Diesen Chat gibt es nicht mehr.",
      notAChat: "Nur Chats lassen sich in ein Projekt verschieben.",
      projectNotFound: "Dieses Projekt gibt es nicht mehr.",
      sessionRunning:
        "Dieser Chat läuft noch. Stoppe ihn oder warte, bis er fertig ist, und verschiebe ihn dann.",
      sessionWaiting:
        "Dieser Chat wartet auf deine Antwort oder Freigabe. Beantworte ihn zuerst und verschiebe ihn dann.",
      sessionIncognito:
        "Inkognito-Chats werden nie gespeichert und lassen sich daher nicht verschieben.",
      designProject: "Designs gehören zum Design-Tab und lassen sich hier nicht verschieben.",
      sameProject: "Der Chat ist bereits in diesem Projekt.",
      targetExists:
        "Dieses Projekt enthält bereits einen Ordner für diesen Chat, daher wurde nichts verschoben.",
      moveFailed: "Der Chat konnte nicht verschoben werden. Es wurde nichts geändert.",
      other: "Der Chat konnte nicht verschoben werden."
    },
    chatCount_one: "{{count}} Chat",
    chatCount_other: "{{count}} Chats",
    automationRuns: "{{name}} · {{n}} Läufe",
    foldRuns: "Läufe einklappen",
    showRuns: "Läufe anzeigen",
    archiveProject: "Projekt archivieren",
    loadingChats: "Chats werden geladen…",
    loadFailed: "Chats konnten nicht geladen werden",
    archivedToast: "„{{name}}“ archiviert"
  },
  es: {
    projects: "Proyectos",
    chats: "Chats",
    newProject: "Nuevo proyecto",
    showMore: "Mostrar {{n}} más",
    showMoreChats: "Mostrar {{n}} chats más",
    showLess: "Mostrar menos",
    empty: "Aún no hay chats",
    needsYou: "Te espera",
    running: "{{n}} en ejecución",
    newChatIn: "Nuevo chat en {{name}}",
    pin: "Fijar arriba",
    unpin: "Dejar de fijar",
    deleteProject: "Eliminar proyecto…",
    projectActions: "Acciones del proyecto",
    expand: "Expandir",
    collapse: "Contraer",
    pinFailed: "No se pudo fijar el proyecto",
    moveUp: "Subir",
    moveDown: "Bajar",
    newAutomationIn: "Nueva automatización en {{name}}",
    code: {
      asleep: "En reposo",
      sleep: "Poner en reposo",
      working: "Trabajando",
      alreadyAsleep: "Ya está en reposo",
      terminalRunning:
        "Todavía hay un terminal en ejecución aquí. Cierra su pestaña para poner el proyecto en reposo.",
      remove: "Quitar de la lista",
      sleepFailed: "Aquí aún hay trabajo en curso. Ponlo en reposo cuando termine."
    },
    move: {
      menu: "Mover a un proyecto…",
      title: "Mover «{{title}}» a…",
      noProject: "Chats · sin proyecto",
      happens: "Qué ocurre",
      follows:
        "Desde tu próximo mensaje sigue las instrucciones, el conocimiento y la memoria de ese proyecto.",
      stays: "Los archivos guardados en el proyecto y sus recuerdos se quedan en {{source}}.",
      copyMemories: "Copiar también los recuerdos de este chat a {{target}}",
      confirm: "Mover chat"
    },
    moved: {
      to: "Se movió a {{target}}",
      folders: "Acceso a carpetas no conservado: {{folders}}",
      kept: "Se quedaron en {{origin}}: {{files}}",
      previous: "el proyecto anterior"
    },
    refusal: {
      unavailable: "El runtime no puede mover chats en este momento.",
      sessionNotFound: "Este chat ya no existe.",
      notAChat: "Solo se pueden mover chats a un proyecto.",
      projectNotFound: "Ese proyecto ya no existe.",
      sessionRunning:
        "Este chat sigue en ejecución. Detenlo o espera a que termine y luego muévelo.",
      sessionWaiting:
        "Este chat espera tu respuesta o aprobación. Respóndelo primero y luego muévelo.",
      sessionIncognito: "Los chats de incógnito nunca se guardan, así que no se pueden mover.",
      designProject: "Los diseños pertenecen a la pestaña Diseño y no se pueden mover aquí.",
      sameProject: "El chat ya está en este proyecto.",
      targetExists: "Ese proyecto ya tiene una carpeta para este chat, así que no se movió nada.",
      moveFailed: "No se pudo mover el chat. No se cambió nada.",
      other: "No se pudo mover el chat."
    },
    chatCount_one: "{{count}} chat",
    chatCount_many: "{{count}} de chats",
    chatCount_other: "{{count}} chats",
    automationRuns: "{{name}} · {{n}} ejecuciones",
    foldRuns: "Plegar las ejecuciones",
    showRuns: "Mostrar las ejecuciones",
    archiveProject: "Archivar proyecto",
    loadingChats: "Cargando chats…",
    loadFailed: "No se pudieron cargar los chats",
    archivedToast: "«{{name}}» archivado"
  },
  fr: {
    projects: "Projets",
    chats: "Chats",
    newProject: "Nouveau projet",
    showMore: "Afficher {{n}} de plus",
    showMoreChats: "Afficher {{n}} chats de plus",
    showLess: "Afficher moins",
    empty: "Aucun chat pour l’instant",
    needsYou: "Vous attend",
    running: "{{n}} en cours",
    newChatIn: "Nouveau chat dans {{name}}",
    pin: "Épingler en haut",
    unpin: "Désépingler",
    deleteProject: "Supprimer le projet…",
    projectActions: "Actions du projet",
    expand: "Développer",
    collapse: "Réduire",
    pinFailed: "Impossible d’épingler le projet",
    moveUp: "Monter",
    moveDown: "Descendre",
    newAutomationIn: "Nouvelle automatisation dans {{name}}",
    code: {
      asleep: "En veille",
      sleep: "Mettre en veille",
      working: "Travaille",
      alreadyAsleep: "Déjà en veille",
      terminalRunning:
        "Un terminal est encore en cours d’exécution ici. Fermez son onglet pour mettre le projet en veille.",
      remove: "Retirer de la liste",
      sleepFailed:
        "Un travail est encore en cours ici. Mettez le projet en veille une fois terminé."
    },
    move: {
      menu: "Déplacer vers un projet…",
      title: "Déplacer « {{title}} » vers…",
      noProject: "Chats · sans projet",
      happens: "Ce qui se passe",
      follows:
        "Dès votre prochain message, il suit les instructions, les connaissances et la mémoire de ce projet.",
      stays: "Les fichiers enregistrés dans le projet et ses souvenirs restent dans {{source}}.",
      copyMemories: "Copier aussi les souvenirs de ce chat vers {{target}}",
      confirm: "Déplacer le chat"
    },
    moved: {
      to: "Déplacé vers {{target}}",
      folders: "Accès aux dossiers non conservé : {{folders}}",
      kept: "Restés dans {{origin}} : {{files}}",
      previous: "le projet précédent"
    },
    refusal: {
      unavailable: "Le runtime ne peut pas déplacer de chats pour le moment.",
      sessionNotFound: "Ce chat n’existe plus.",
      notAChat: "Seuls les chats peuvent être déplacés vers un projet.",
      projectNotFound: "Ce projet n’existe plus.",
      sessionRunning:
        "Ce chat est toujours en cours. Arrêtez-le ou attendez qu’il se termine, puis déplacez-le.",
      sessionWaiting:
        "Ce chat attend votre réponse ou votre approbation. Répondez d’abord, puis déplacez-le.",
      sessionIncognito:
        "Les chats incognito ne sont jamais enregistrés ; ils ne peuvent donc pas être déplacés.",
      designProject:
        "Les designs appartiennent à l’onglet Design et ne peuvent pas être déplacés ici.",
      sameProject: "Le chat est déjà dans ce projet.",
      targetExists: "Ce projet contient déjà un dossier pour ce chat ; rien n’a donc été déplacé.",
      moveFailed: "Le chat n’a pas pu être déplacé. Rien n’a été modifié.",
      other: "Le chat n’a pas pu être déplacé."
    },
    chatCount_one: "{{count}} chat",
    chatCount_many: "{{count}} de chats",
    chatCount_other: "{{count}} chats",
    automationRuns: "{{name}} · {{n}} exécutions",
    foldRuns: "Replier les exécutions",
    showRuns: "Afficher les exécutions",
    archiveProject: "Archiver le projet",
    loadingChats: "Chargement des chats…",
    loadFailed: "Impossible de charger les chats",
    archivedToast: "« {{name}} » archivé"
  },
  ja: {
    projects: "プロジェクト",
    chats: "チャット",
    newProject: "新規プロジェクト",
    showMore: "さらに {{n}} 件を表示",
    showMoreChats: "さらに {{n}} 件のチャットを表示",
    showLess: "表示を減らす",
    empty: "チャットはまだありません",
    needsYou: "確認待ち",
    running: "{{n}} 件実行中",
    newChatIn: "{{name}} に新規チャット",
    pin: "最上部にピン留め",
    unpin: "ピン留めを外す",
    deleteProject: "プロジェクトを削除…",
    projectActions: "プロジェクトの操作",
    expand: "展開",
    collapse: "折りたたむ",
    pinFailed: "プロジェクトをピン留めできませんでした",
    moveUp: "上へ移動",
    moveDown: "下へ移動",
    newAutomationIn: "{{name}} に新規オートメーション",
    code: {
      asleep: "スリープ中",
      sleep: "スリープさせる",
      working: "作業中",
      alreadyAsleep: "すでにスリープ中",
      terminalRunning:
        "ここではターミナルがまだ実行中です。タブを閉じるとプロジェクトをスリープできます。",
      remove: "リストから削除",
      sleepFailed: "ここではまだ処理が実行中です。終わってからスリープさせてください。"
    },
    move: {
      menu: "プロジェクトへ移動…",
      title: "「{{title}}」の移動先…",
      noProject: "チャット · プロジェクトなし",
      happens: "移動すると",
      follows: "次のメッセージから、そのプロジェクトの指示、ナレッジ、メモリが使われます。",
      stays: "プロジェクトに保存したファイルとそのメモリは {{source}} に残ります。",
      copyMemories: "このチャットのメモリも {{target}} にコピー",
      confirm: "チャットを移動"
    },
    moved: {
      to: "{{target}} に移動しました",
      folders: "引き継がれなかったフォルダへのアクセス：{{folders}}",
      kept: "{{origin}} に残ったファイル：{{files}}",
      previous: "元のプロジェクト"
    },
    refusal: {
      unavailable: "ランタイムは現在チャットを移動できません。",
      sessionNotFound: "このチャットはもう存在しません。",
      notAChat: "プロジェクトに移動できるのはチャットのみです。",
      projectNotFound: "そのプロジェクトはもう存在しません。",
      sessionRunning:
        "このチャットはまだ実行中です。停止するか終了するまで待ってから移動してください。",
      sessionWaiting:
        "このチャットは回答または承認を待っています。先に対応してから移動してください。",
      sessionIncognito: "シークレットチャットは保存されないため、移動できません。",
      designProject: "デザインは「デザイン」タブで管理されるため、ここでは移動できません。",
      sameProject: "チャットはすでにこのプロジェクトにあります。",
      targetExists:
        "そのプロジェクトにはこのチャットのフォルダがすでにあるため、何も移動されませんでした。",
      moveFailed: "チャットを移動できませんでした。何も変更されていません。",
      other: "チャットを移動できませんでした。"
    },
    chatCount_other: "{{count}} 件のチャット",
    automationRuns: "{{name}} · {{n}} 回の実行",
    foldRuns: "実行を折りたたむ",
    showRuns: "実行を表示",
    archiveProject: "プロジェクトをアーカイブ",
    loadingChats: "チャットを読み込み中…",
    loadFailed: "チャットを読み込めませんでした",
    archivedToast: "「{{name}}」をアーカイブしました"
  },
  "zh-Hans": {
    projects: "项目",
    chats: "聊天",
    newProject: "新建项目",
    showMore: "再显示 {{n}} 个",
    showMoreChats: "再显示 {{n}} 个聊天",
    showLess: "收起",
    empty: "暂无聊天",
    needsYou: "等你处理",
    running: "{{n}} 个运行中",
    newChatIn: "在 {{name}} 中新建聊天",
    pin: "置顶",
    unpin: "取消置顶",
    deleteProject: "删除项目…",
    projectActions: "项目操作",
    expand: "展开",
    collapse: "收起",
    pinFailed: "无法置顶项目",
    moveUp: "上移",
    moveDown: "下移",
    newAutomationIn: "在 {{name}} 中新建自动化",
    code: {
      asleep: "休眠中",
      sleep: "让项目休眠",
      working: "工作中",
      alreadyAsleep: "已处于休眠状态",
      terminalRunning: "此处仍有终端在运行。关闭它的标签页后才能让项目休眠。",
      remove: "从列表中移除",
      sleepFailed: "这里仍有任务在进行。等它完成后再让项目休眠。"
    },
    move: {
      menu: "移动到项目…",
      title: "将“{{title}}”移动到…",
      noProject: "聊天 · 不属于项目",
      happens: "会发生什么",
      follows: "从你的下一条消息起，它会使用该项目的指令、知识和记忆。",
      stays: "保存在项目中的文件及其记忆会留在 {{source}}。",
      copyMemories: "同时将此聊天的记忆复制到 {{target}}",
      confirm: "移动聊天"
    },
    moved: {
      to: "已移动到 {{target}}",
      folders: "未保留的文件夹访问权限：{{folders}}",
      kept: "留在 {{origin}} 的文件：{{files}}",
      previous: "原项目"
    },
    refusal: {
      unavailable: "运行时目前无法移动聊天。",
      sessionNotFound: "此聊天已不存在。",
      notAChat: "只有聊天可以移到项目中。",
      projectNotFound: "该项目已不存在。",
      sessionRunning: "此聊天仍在运行。请先停止它或等它结束，再移动。",
      sessionWaiting: "此聊天正在等待你的回答或批准。请先处理，再移动。",
      sessionIncognito: "无痕聊天不会被保存，因此无法移动。",
      designProject: "设计属于“设计”标签页，无法在此处移动。",
      sameProject: "聊天已在该项目中。",
      targetExists: "该项目中已有此聊天的文件夹，因此未移动任何内容。",
      moveFailed: "无法移动聊天。未做任何更改。",
      other: "无法移动聊天。"
    },
    chatCount_other: "{{count}} 个聊天",
    automationRuns: "{{name}} · {{n}} 次运行",
    foldRuns: "折叠运行记录",
    showRuns: "显示运行记录",
    archiveProject: "归档项目",
    loadingChats: "正在加载聊天…",
    loadFailed: "无法加载聊天",
    archivedToast: "“{{name}}”已归档"
  }
};
