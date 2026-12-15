import type { SectionCatalogs } from "../section.js";

/**
 * Bringing memories, chats and projects over from another assistant: the
 * onboarding step, the Settings › Import data page and the read-only
 * banner of an imported chat. One flow, so one catalog.
 */
const en = {
  back: "Back",
  otherApp: "Another assistant",
  counts: {
    profile: "Profile",
    memories_one: "{{count, number}} memory",
    memories_other: "{{count, number}} memories",
    projects_one: "{{count, number}} project",
    projects_other: "{{count, number}} projects",
    chats_one: "{{count, number}} chat",
    chats_other: "{{count, number}} chats"
  },
  chooser: {
    title: "Bring what other assistants know",
    subtitle:
      "Start where you left off: what ChatGPT, Claude or Gemini learned about you, and the projects you set up there. Everything is read on {{device}}, and nothing is kept until you have looked at it.",
    memories: {
      title: "Memories",
      badge: "About 2 minutes",
      text: "Copy one prompt into your old assistant and paste its answer back. Mokun turns it into memories and a short profile you can edit.",
      sources: "ChatGPT · Claude · Gemini · Copilot · any other",
      action: "Start with memories"
    },
    chats: {
      title: "Chats & projects",
      badge: "From an export file",
      text: "Drop the export your old assistant emails you. Projects become Mokun projects, your chats become searchable history.",
      sources: "ChatGPT · Claude · Open WebUI · LibreChat · LM Studio",
      action: "Choose an export",
      folder: "Choose a folder"
    },
    gridTitle: "What each assistant lets you take along",
    exportGuide: "How to export",
    grid: {
      chatgpt: "Memories by prompt · chats as export (by email, up to 7 days)",
      claude:
        "Chats, projects and memories as export (valid 24 h). If Claude gives you a file with links, open each one and choose the ZIP files here.",
      gemini: "Memories by prompt · chats via Google Takeout",
      copilot: "Memories by prompt",
      openWebui: "Chats: Settings › Data Controls › Export",
      libreChat: "Chats: conversations JSON export",
      lmStudio: "Chats: read straight from its folder",
      codingTools: "Nothing to import: Mokun reads CLAUDE.md and Cursor rules"
    },
    footnote:
      "Read and sorted on {{device}}. You decide what Mokun keeps, and you can import later or undo it at any time in {{where}}.",
    noPicker: "Choosing a file needs the desktop app."
  },
  paste: {
    title: "Ask your old assistant what it knows",
    step1: "Copy this prompt",
    prompt:
      "I'm moving to a new assistant. List everything you remember about me and every standing instruction I gave you, one item per line, with the date you learned it if you know it. Include my work, projects, preferences and how I like answers. Answer only with the list, in one code block.",
    copy: "Copy prompt",
    copied: "Copied",
    remove: "Remove anything you’d rather not bring before you send it.",
    step2: "Paste it into a chat there",
    open: "Open {{app}} ↗",
    openNote:
      "Opens in your browser, where you are signed in. Use a chat where its memory is on, so it answers from what it saved.",
    incomplete:
      "The answer is often incomplete: assistants summarize what they saved. Ask once more (“anything else?”) and paste both answers.",
    step3: "Paste the answer here",
    answerLabel: "Answer of your old assistant",
    lines_one: "{{count, number}} line",
    lines_other: "{{count, number}} lines",
    sort: "Sort it for me",
    sorting: "Sorting…",
    noModel: "Without a model, Mokun keeps the lines as written and sorts them once you add one.",
    readFailed: "Mokun could not read this."
  },
  review: {
    title: "Here is what Mokun would keep",
    subtitle:
      "A short profile it reads in every chat, and memories it looks up only when they matter. Untick anything, or click to edit.",
    unsorted: "Not sorted yet: no model answered. Mokun keeps the lines as written.",
    profile: "Your profile",
    profileHint: "Read in every chat",
    name: "What Mokun calls you",
    about: "About you",
    aboutCount: "{{used}} / {{max}}",
    instructions: "How you want answers",
    style: "How you like answers",
    styleNote: "Sets the next step’s style choices for you.",
    chipStructureOn: "Headings and lists",
    chipStructureOff: "Plain text",
    chipEmojiOn: "Emoji",
    chipEmojiOff: "No emoji",
    chipLanguage: "Replies in {{language}}",
    removeChip: "Remove {{label}}",
    projects: "Projects",
    projectHelp:
      "{{name}} becomes a Mokun project; its memory goes there instead of your general chats.",
    memories: "Memories",
    kept: "{{kept}} of {{total}} kept",
    none: "No memories found.",
    keepLabel: "Keep this memory",
    editLabel: "Edit memory",
    flagSecret: "Looks like a secret. Mokun never keeps keys in memory.",
    flagPast: "This date has passed: kept as a past event",
    flagSuperseded: "A newer line replaces this one",
    remember: "Remember new things from general chats too",
    more: "Import more",
    keepProfileAndMemories_one: "Keep profile and {{count, number}} memory",
    keepProfileAndMemories_other: "Keep profile and {{count, number}} memories",
    keepMemories_one: "Keep {{count, number}} memory",
    keepMemories_other: "Keep {{count, number}} memories",
    keepProfile: "Keep profile",
    keep: "Keep",
    keeping: "Keeping…",
    commitFailed: "Mokun could not keep this."
  },
  archive: {
    title: "Your {{app}} export, read on {{device}}",
    chats_one: "{{count, number}} chat from {{from}} to {{to}}",
    chats_other: "{{count, number}} chats from {{from}} to {{to}}",
    chatsUndated_one: "{{count, number}} chat",
    chatsUndated_other: "{{count, number}} chats",
    projects_one: "{{count, number}} project",
    projects_other: "{{count, number}} projects",
    customInstructions: "custom instructions",
    addFile: "Add another file",
    nothing: "Nothing to import was found in this file.",
    projectsTitle: "Projects",
    projectsUnnamed:
      "The {{app}} export does not include project names. Mokun uses the title of each project’s latest chat; you can rename the projects after the import.",
    projectChatsUnknown:
      "The {{app}} export does not say which chat belongs to which project, so the chats come along outside the projects.",
    projectChats_one: "{{count, number}} chat",
    projectChats_other: "{{count, number}} chats",
    projectInstructions: "instructions",
    projectFiles_one: "{{count, number}} file",
    projectFiles_other: "{{count, number}} files",
    leftOut: "Not included: {{items}}",
    leftOutImages_one: "{{count, number}} image",
    leftOutImages_other: "{{count, number}} images",
    leftOutChats_one: "{{count, number}} group or Codex chat",
    leftOutChats_other: "{{count, number}} group or Codex chats",
    unreadable_one: "{{count, number}} unreadable item",
    unreadable_other: "{{count, number}} unreadable items",
    where_one: "Where should the other chat go?",
    where_other: "Where should the other {{count, number}} chats go?",
    sidebar:
      "In the sidebar, in a folder called Imported. Read-only, marked {{app}}; continue any of them as a new chat.",
    searchable: "Only searchable. Out of sight; Mokun looks things up in them when you ask.",
    leave: "Leave them out",
    learn: "Learn about you from these chats?",
    learnHint: "Mokun reads them in the background and suggests memories for you to review.",
    learnLocal: "Yes, on {{device}} with {{model}}. Nothing leaves {{device}}.",
    learnCloud: "Yes, with {{model}}. Faster; your chats are sent to {{provider}}.",
    learnNo: "No",
    learnNeedsModel: "Add a model to let Mokun learn from your chats.",
    instructionsTitle: "Custom instructions",
    instructionsText: "Goes to {{field}}, which you see in the review.",
    waitTitle: "Still waiting for an export?",
    waitText:
      "ChatGPT emails it, which can take up to 7 days; Claude’s link works for 24 hours. Finish setup now and import it later from {{where}}.",
    footnote: "Nothing is saved until you continue. One click in Settings undoes the whole import.",
    importProjects_one: "Import {{count, number}} project and the chats",
    importProjects_other: "Import {{count, number}} projects and the chats",
    importChats: "Import the chats",
    importing: "Importing…"
  },
  settings: {
    title: "Imported from other assistants",
    import: "Import from another assistant",
    start: "Import…",
    chatTabNote: "Imported chats and projects go to the Chat tab.",
    chatTabSwitch: "Switch to the Chat tab",
    batch: "{{app}} · {{date}}",
    undo: "Undo import",
    confirmTitle: "Undo this import?",
    confirmText: "Mokun removes the {{items}} it brought in. Your own chats stay.",
    undone: "Import undone.",
    undoFailed: "Mokun could not undo this import.",
    learning: "Learning from your chats: {{done}} of {{total}}",
    loadFailed: "Imports could not be loaded.",
    noBridge: "Importing needs the desktop app.",
    done: "Done"
  },
  imported: {
    banner: "Imported from {{app}} · read-only",
    continue: "Continue as new chat"
  }
} as const;

export const importAssistants: SectionCatalogs<typeof en> = {
  en,
  de: {
    back: "Zurück",
    otherApp: "Anderer Assistent",
    counts: {
      profile: "Profil",
      memories_one: "{{count, number}} Erinnerung",
      memories_other: "{{count, number}} Erinnerungen",
      projects_one: "{{count, number}} Projekt",
      projects_other: "{{count, number}} Projekte",
      chats_one: "{{count, number}} Chat",
      chats_other: "{{count, number}} Chats"
    },
    chooser: {
      title: "Bring mit, was andere Assistenten wissen",
      subtitle:
        "Mach dort weiter, wo du aufgehört hast: was ChatGPT, Claude oder Gemini über dich gelernt haben und die Projekte, die du dort eingerichtet hast. Alles wird auf {{device}} gelesen, und nichts bleibt gespeichert, bevor du es dir angesehen hast.",
      memories: {
        title: "Erinnerungen",
        badge: "Etwa 2 Minuten",
        text: "Kopiere einen Prompt in deinen alten Assistenten und füge seine Antwort hier wieder ein. Mokun macht daraus Erinnerungen und ein kurzes Profil, das du bearbeiten kannst.",
        sources: "ChatGPT · Claude · Gemini · Copilot · jeder andere",
        action: "Mit Erinnerungen starten"
      },
      chats: {
        title: "Chats und Projekte",
        badge: "Aus einer Export-Datei",
        text: "Ziehe den Export hinein, den dir dein alter Assistent per E-Mail schickt. Projekte werden zu Mokun-Projekten, deine Chats zu durchsuchbarem Verlauf.",
        sources: "ChatGPT · Claude · Open WebUI · LibreChat · LM Studio",
        action: "Export wählen",
        folder: "Ordner wählen"
      },
      gridTitle: "Was dir jeder Assistent mitgibt",
      exportGuide: "So exportierst du",
      grid: {
        chatgpt: "Erinnerungen per Prompt · Chats als Export (per E-Mail, bis zu 7 Tage)",
        claude:
          "Chats, Projekte und Erinnerungen als Export (24 Std. gültig). Bekommst du eine Datei mit Links, öffne jeden davon und wähle hier die ZIP-Dateien aus.",
        gemini: "Erinnerungen per Prompt · Chats über Google Takeout",
        copilot: "Erinnerungen per Prompt",
        openWebui: "Chats: Einstellungen › Datenkontrolle › Exportieren",
        libreChat: "Chats: Export der Unterhaltungen als JSON",
        lmStudio: "Chats: direkt aus dem Ordner gelesen",
        codingTools: "Nichts zu importieren: Mokun liest CLAUDE.md und Cursor-Regeln"
      },
      footnote:
        "Wird auf {{device}} gelesen und sortiert. Du entscheidest, was Mokun behält. Importieren oder rückgängig machen geht auch später jederzeit unter {{where}}.",
      noPicker: "Eine Datei auszuwählen geht nur in der Desktop-App."
    },
    paste: {
      title: "Frag deinen alten Assistenten, was er weiß",
      step1: "Diesen Prompt kopieren",
      prompt:
        "Ich wechsle zu einem neuen Assistenten. Liste alles auf, woran du dich über mich erinnerst, und jede dauerhafte Anweisung, die ich dir gegeben habe, ein Eintrag pro Zeile, mit dem Datum, an dem du es erfahren hast, falls du es weißt. Nimm meine Arbeit, Projekte, Vorlieben und die Art auf, wie ich Antworten mag. Antworte nur mit der Liste, in einem einzigen Codeblock.",
      copy: "Prompt kopieren",
      copied: "Kopiert",
      remove: "Entferne alles, was du lieber nicht mitnehmen willst, bevor du ihn abschickst.",
      step2: "In einen Chat dort einfügen",
      open: "{{app}} öffnen ↗",
      openNote:
        "Öffnet sich in deinem Browser, wo du angemeldet bist. Nimm einen Chat, in dem sein Gedächtnis eingeschaltet ist, damit er aus dem Gespeicherten antwortet.",
      incomplete:
        "Die Antwort ist oft unvollständig: Assistenten fassen zusammen, was sie gespeichert haben. Frag noch einmal („noch etwas?“) und füge beide Antworten ein.",
      step3: "Antwort hier einfügen",
      answerLabel: "Antwort deines alten Assistenten",
      lines_one: "{{count, number}} Zeile",
      lines_other: "{{count, number}} Zeilen",
      sort: "Für mich sortieren",
      sorting: "Wird sortiert…",
      noModel:
        "Ohne Modell behält Mokun die Zeilen, wie sie sind, und sortiert sie, sobald du eines hinzufügst.",
      readFailed: "Mokun konnte das nicht lesen."
    },
    review: {
      title: "Das würde Mokun behalten",
      subtitle:
        "Ein kurzes Profil, das es in jedem Chat liest, und Erinnerungen, die es nur nachschlägt, wenn sie wichtig sind. Hake ab, was nicht dazugehört, oder klicke zum Bearbeiten.",
      unsorted:
        "Noch nicht sortiert: Kein Modell hat geantwortet. Mokun behält die Zeilen, wie sie sind.",
      profile: "Dein Profil",
      profileHint: "Wird in jedem Chat gelesen",
      name: "Wie Mokun dich nennt",
      about: "Über dich",
      aboutCount: "{{used}} / {{max}}",
      instructions: "Wie du Antworten willst",
      style: "Wie du Antworten magst",
      styleNote: "Legt die Stilauswahl im nächsten Schritt für dich fest.",
      chipStructureOn: "Überschriften und Listen",
      chipStructureOff: "Nur Text",
      chipEmojiOn: "Emoji",
      chipEmojiOff: "Keine Emoji",
      chipLanguage: "Antworten auf {{language}}",
      removeChip: "{{label}} entfernen",
      projects: "Projekte",
      projectHelp:
        "{{name}} wird ein Mokun-Projekt; die zugehörigen Erinnerungen landen dort statt in deinen allgemeinen Chats.",
      memories: "Erinnerungen",
      kept: "{{kept}} von {{total}} behalten",
      none: "Keine Erinnerungen gefunden.",
      keepLabel: "Diese Erinnerung behalten",
      editLabel: "Erinnerung bearbeiten",
      flagSecret:
        "Sieht nach einem Geheimnis aus. Mokun behält keine Schlüssel in den Erinnerungen.",
      flagPast: "Dieses Datum ist vorbei: wird als vergangenes Ereignis behalten",
      flagSuperseded: "Eine neuere Zeile ersetzt diese",
      remember: "Auch neue Dinge aus allgemeinen Chats merken",
      more: "Mehr importieren",
      keepProfileAndMemories_one: "Profil und {{count, number}} Erinnerung behalten",
      keepProfileAndMemories_other: "Profil und {{count, number}} Erinnerungen behalten",
      keepMemories_one: "{{count, number}} Erinnerung behalten",
      keepMemories_other: "{{count, number}} Erinnerungen behalten",
      keepProfile: "Profil behalten",
      keep: "Behalten",
      keeping: "Wird gespeichert…",
      commitFailed: "Mokun konnte das nicht behalten."
    },
    archive: {
      title: "Dein {{app}}-Export, gelesen auf {{device}}",
      chats_one: "{{count, number}} Chat von {{from}} bis {{to}}",
      chats_other: "{{count, number}} Chats von {{from}} bis {{to}}",
      chatsUndated_one: "{{count, number}} Chat",
      chatsUndated_other: "{{count, number}} Chats",
      projects_one: "{{count, number}} Projekt",
      projects_other: "{{count, number}} Projekte",
      customInstructions: "eigene Anweisungen",
      addFile: "Weitere Datei hinzufügen",
      nothing: "In dieser Datei wurde nichts zum Importieren gefunden.",
      projectsTitle: "Projekte",
      projectsUnnamed:
        "Im Export von {{app}} fehlen die Projektnamen. Mokun nimmt dafür den Titel des neuesten Chats; nach dem Import kannst du die Projekte umbenennen.",
      projectChatsUnknown:
        "Im Export von {{app}} steht nicht, welcher Chat zu welchem Projekt gehört. Die Chats kommen deshalb außerhalb der Projekte mit.",
      projectChats_one: "{{count, number}} Chat",
      projectChats_other: "{{count, number}} Chats",
      projectInstructions: "Anweisungen",
      projectFiles_one: "{{count, number}} Datei",
      projectFiles_other: "{{count, number}} Dateien",
      leftOut: "Nicht enthalten: {{items}}",
      leftOutImages_one: "{{count, number}} Bild",
      leftOutImages_other: "{{count, number}} Bilder",
      leftOutChats_one: "{{count, number}} Gruppen- oder Codex-Chat",
      leftOutChats_other: "{{count, number}} Gruppen- oder Codex-Chats",
      unreadable_one: "{{count, number}} unlesbarer Eintrag",
      unreadable_other: "{{count, number}} unlesbare Einträge",
      where_one: "Wohin soll der andere Chat?",
      where_other: "Wohin sollen die anderen {{count, number}} Chats?",
      sidebar:
        "In die Seitenleiste, in einen Ordner namens „Importiert“. Schreibgeschützt und mit {{app}} markiert; jeden davon kannst du als neuen Chat fortsetzen.",
      searchable: "Nur durchsuchbar. Außer Sicht; Mokun schlägt darin nach, wenn du fragst.",
      leave: "Weglassen",
      learn: "Aus diesen Chats etwas über dich lernen?",
      learnHint: "Mokun liest sie im Hintergrund und schlägt dir Erinnerungen zur Durchsicht vor.",
      learnLocal: "Ja, auf {{device}} mit {{model}}. Nichts verlässt {{device}}.",
      learnCloud: "Ja, mit {{model}}. Schneller; deine Chats gehen an {{provider}}.",
      learnNo: "Nein",
      learnNeedsModel: "Füge ein Modell hinzu, damit Mokun aus deinen Chats lernen kann.",
      instructionsTitle: "Eigene Anweisungen",
      instructionsText: "Landen in „{{field}}“, das du in der Durchsicht siehst.",
      waitTitle: "Du wartest noch auf einen Export?",
      waitText:
        "ChatGPT schickt ihn per E-Mail, das kann bis zu 7 Tage dauern; der Link von Claude gilt 24 Stunden. Schließe die Einrichtung jetzt ab und importiere ihn später über {{where}}.",
      footnote:
        "Nichts wird gespeichert, bevor du weitermachst. Ein Klick in den Einstellungen macht den ganzen Import rückgängig.",
      importProjects_one: "{{count, number}} Projekt und die Chats importieren",
      importProjects_other: "{{count, number}} Projekte und die Chats importieren",
      importChats: "Chats importieren",
      importing: "Wird importiert…"
    },
    settings: {
      title: "Aus anderen Assistenten importiert",
      import: "Aus einem anderen Assistenten importieren",
      start: "Importieren…",
      chatTabNote: "Importierte Chats und Projekte landen im Chat-Tab.",
      chatTabSwitch: "Zum Chat-Tab wechseln",
      batch: "{{app}} · {{date}}",
      undo: "Import rückgängig machen",
      confirmTitle: "Diesen Import rückgängig machen?",
      confirmText: "Mokun entfernt {{items}}, die es mitgebracht hat. Deine eigenen Chats bleiben.",
      undone: "Import rückgängig gemacht.",
      undoFailed: "Mokun konnte diesen Import nicht rückgängig machen.",
      learning: "Lernt aus deinen Chats: {{done}} von {{total}}",
      loadFailed: "Die Importe konnten nicht geladen werden.",
      noBridge: "Importieren geht nur in der Desktop-App.",
      done: "Fertig"
    },
    imported: {
      banner: "Aus {{app}} importiert · schreibgeschützt",
      continue: "Als neuen Chat fortsetzen"
    }
  },
  es: {
    back: "Atrás",
    otherApp: "Otro asistente",
    counts: {
      profile: "Perfil",
      memories_one: "{{count, number}} recuerdo",
      memories_many: "{{count, number}} recuerdos",
      memories_other: "{{count, number}} recuerdos",
      projects_one: "{{count, number}} proyecto",
      projects_many: "{{count, number}} proyectos",
      projects_other: "{{count, number}} proyectos",
      chats_one: "{{count, number}} chat",
      chats_many: "{{count, number}} chats",
      chats_other: "{{count, number}} chats"
    },
    chooser: {
      title: "Trae lo que saben otros asistentes",
      subtitle:
        "Empieza donde lo dejaste: lo que ChatGPT, Claude o Gemini aprendieron sobre ti y los proyectos que configuraste allí. Todo se lee en {{device}} y nada se guarda hasta que lo hayas revisado.",
      memories: {
        title: "Recuerdos",
        badge: "Unos 2 minutos",
        text: "Copia un prompt en tu antiguo asistente y pega aquí su respuesta. Mokun la convierte en recuerdos y un perfil breve que puedes editar.",
        sources: "ChatGPT · Claude · Gemini · Copilot · cualquier otro",
        action: "Empezar con los recuerdos"
      },
      chats: {
        title: "Chats y proyectos",
        badge: "Desde un archivo de exportación",
        text: "Suelta la exportación que tu antiguo asistente te envía por correo. Los proyectos pasan a ser proyectos de Mokun y tus chats, un historial con búsqueda.",
        sources: "ChatGPT · Claude · Open WebUI · LibreChat · LM Studio",
        action: "Elegir una exportación",
        folder: "Elegir una carpeta"
      },
      gridTitle: "Lo que te deja llevar cada asistente",
      exportGuide: "Cómo exportar",
      grid: {
        chatgpt: "Recuerdos con un prompt · chats como exportación (por correo, hasta 7 días)",
        claude:
          "Chats, proyectos y recuerdos como exportación (válida 24 h). Si recibes un archivo con enlaces, abre cada uno y elige aquí los archivos ZIP.",
        gemini: "Recuerdos con un prompt · chats con Google Takeout",
        copilot: "Recuerdos con un prompt",
        openWebui: "Chats: Ajustes › Controles de datos › Exportar",
        libreChat: "Chats: exportación de conversaciones en JSON",
        lmStudio: "Chats: se leen directamente de su carpeta",
        codingTools: "Nada que importar: Mokun lee CLAUDE.md y las reglas de Cursor"
      },
      footnote:
        "Se lee y se ordena en {{device}}. Tú decides qué conserva Mokun, y puedes importar más tarde o deshacerlo cuando quieras en {{where}}.",
      noPicker: "Elegir un archivo requiere la app de escritorio."
    },
    paste: {
      title: "Pregunta a tu antiguo asistente qué sabe",
      step1: "Copia este prompt",
      prompt:
        "Me paso a un asistente nuevo. Enumera todo lo que recuerdas sobre mí y cada instrucción permanente que te di, un elemento por línea, con la fecha en que lo supiste si la conoces. Incluye mi trabajo, mis proyectos, mis preferencias y cómo me gustan las respuestas. Responde solo con la lista, en un único bloque de código.",
      copy: "Copiar prompt",
      copied: "Copiado",
      remove: "Quita lo que prefieras no traer antes de enviarlo.",
      step2: "Pégalo en un chat de allí",
      open: "Abrir {{app}} ↗",
      openNote:
        "Se abre en tu navegador, donde ya iniciaste sesión. Usa un chat con su memoria activada, para que responda con lo que guardó.",
      incomplete:
        "La respuesta suele quedar incompleta: los asistentes resumen lo que guardaron. Pregunta una vez más («¿algo más?») y pega ambas respuestas.",
      step3: "Pega aquí la respuesta",
      answerLabel: "Respuesta de tu antiguo asistente",
      lines_one: "{{count, number}} línea",
      lines_many: "{{count, number}} líneas",
      lines_other: "{{count, number}} líneas",
      sort: "Ordénalo por mí",
      sorting: "Ordenando…",
      noModel:
        "Sin un modelo, Mokun conserva las líneas tal como están y las ordena cuando añadas uno.",
      readFailed: "Mokun no pudo leer esto."
    },
    review: {
      title: "Esto es lo que Mokun conservaría",
      subtitle:
        "Un perfil breve que lee en cada chat y recuerdos que consulta solo cuando importan. Desmarca lo que no quieras o haz clic para editar.",
      unsorted:
        "Aún sin ordenar: ningún modelo respondió. Mokun conserva las líneas tal como están.",
      profile: "Tu perfil",
      profileHint: "Se lee en cada chat",
      name: "Cómo te llama Mokun",
      about: "Sobre ti",
      aboutCount: "{{used}} / {{max}}",
      instructions: "Cómo quieres las respuestas",
      style: "Cómo te gustan las respuestas",
      styleNote: "Fija por ti las opciones de estilo del siguiente paso.",
      chipStructureOn: "Títulos y listas",
      chipStructureOff: "Solo texto",
      chipEmojiOn: "Emoji",
      chipEmojiOff: "Sin emoji",
      chipLanguage: "Respuestas en {{language}}",
      removeChip: "Quitar {{label}}",
      projects: "Proyectos",
      projectHelp:
        "{{name}} pasa a ser un proyecto de Mokun; su memoria va allí en lugar de a tus chats generales.",
      memories: "Recuerdos",
      kept: "{{kept}} de {{total}} conservados",
      none: "No se encontraron recuerdos.",
      keepLabel: "Conservar este recuerdo",
      editLabel: "Editar recuerdo",
      flagSecret: "Parece un secreto. Mokun nunca guarda claves en la memoria.",
      flagPast: "Esta fecha ya pasó: se conserva como un hecho pasado",
      flagSuperseded: "Una línea más reciente sustituye a esta",
      remember: "Recordar también lo nuevo de los chats generales",
      more: "Importar más",
      keepProfileAndMemories_one: "Conservar el perfil y {{count, number}} recuerdo",
      keepProfileAndMemories_many: "Conservar el perfil y {{count, number}} recuerdos",
      keepProfileAndMemories_other: "Conservar el perfil y {{count, number}} recuerdos",
      keepMemories_one: "Conservar {{count, number}} recuerdo",
      keepMemories_many: "Conservar {{count, number}} recuerdos",
      keepMemories_other: "Conservar {{count, number}} recuerdos",
      keepProfile: "Conservar el perfil",
      keep: "Conservar",
      keeping: "Guardando…",
      commitFailed: "Mokun no pudo conservar esto."
    },
    archive: {
      title: "Tu exportación de {{app}}, leída en {{device}}",
      chats_one: "{{count, number}} chat de {{from}} a {{to}}",
      chats_many: "{{count, number}} chats de {{from}} a {{to}}",
      chats_other: "{{count, number}} chats de {{from}} a {{to}}",
      chatsUndated_one: "{{count, number}} chat",
      chatsUndated_many: "{{count, number}} chats",
      chatsUndated_other: "{{count, number}} chats",
      projects_one: "{{count, number}} proyecto",
      projects_many: "{{count, number}} proyectos",
      projects_other: "{{count, number}} proyectos",
      customInstructions: "instrucciones personalizadas",
      addFile: "Añadir otro archivo",
      nothing: "No se encontró nada que importar en este archivo.",
      projectsTitle: "Proyectos",
      projectsUnnamed:
        "La exportación de {{app}} no incluye los nombres de los proyectos. Mokun usa el título del chat más reciente de cada uno; puedes renombrarlos después de importar.",
      projectChatsUnknown:
        "La exportación de {{app}} no indica a qué proyecto pertenece cada chat, así que los chats llegan fuera de los proyectos.",
      projectChats_one: "{{count, number}} chat",
      projectChats_many: "{{count, number}} chats",
      projectChats_other: "{{count, number}} chats",
      projectInstructions: "instrucciones",
      projectFiles_one: "{{count, number}} archivo",
      projectFiles_many: "{{count, number}} archivos",
      projectFiles_other: "{{count, number}} archivos",
      leftOut: "No se incluye: {{items}}",
      leftOutImages_one: "{{count, number}} imagen",
      leftOutImages_many: "{{count, number}} de imágenes",
      leftOutImages_other: "{{count, number}} imágenes",
      leftOutChats_one: "{{count, number}} chat de grupo o de Codex",
      leftOutChats_many: "{{count, number}} de chats de grupo o de Codex",
      leftOutChats_other: "{{count, number}} chats de grupo o de Codex",
      unreadable_one: "{{count, number}} elemento ilegible",
      unreadable_many: "{{count, number}} de elementos ilegibles",
      unreadable_other: "{{count, number}} elementos ilegibles",
      where_one: "¿Dónde debe ir el otro chat?",
      where_many: "¿Dónde deben ir los otros {{count, number}} chats?",
      where_other: "¿Dónde deben ir los otros {{count, number}} chats?",
      sidebar:
        "En la barra lateral, en una carpeta llamada Importados. Solo lectura y marcados como {{app}}; puedes continuar cualquiera como un chat nuevo.",
      searchable: "Solo con búsqueda. Fuera de la vista; Mokun los consulta cuando se lo pides.",
      leave: "Dejarlos fuera",
      learn: "¿Aprender sobre ti a partir de estos chats?",
      learnHint: "Mokun los lee en segundo plano y te propone recuerdos para que los revises.",
      learnLocal: "Sí, en {{device}} con {{model}}. Nada sale de {{device}}.",
      learnCloud: "Sí, con {{model}}. Es más rápido; tus chats se envían a {{provider}}.",
      learnNo: "No",
      learnNeedsModel: "Añade un modelo para que Mokun pueda aprender de tus chats.",
      instructionsTitle: "Instrucciones personalizadas",
      instructionsText: "Van a «{{field}}», que verás en la revisión.",
      waitTitle: "¿Sigues esperando una exportación?",
      waitText:
        "ChatGPT la envía por correo, lo que puede tardar hasta 7 días; el enlace de Claude funciona 24 horas. Termina la configuración ahora e impórtala después desde {{where}}.",
      footnote:
        "No se guarda nada hasta que continúes. Un clic en Ajustes deshace toda la importación.",
      importProjects_one: "Importar {{count, number}} proyecto y los chats",
      importProjects_many: "Importar {{count, number}} proyectos y los chats",
      importProjects_other: "Importar {{count, number}} proyectos y los chats",
      importChats: "Importar los chats",
      importing: "Importando…"
    },
    settings: {
      title: "Importado de otros asistentes",
      import: "Importar de otro asistente",
      start: "Importar…",
      chatTabNote: "Los chats y proyectos importados van a la pestaña Chat.",
      chatTabSwitch: "Ir a la pestaña Chat",
      batch: "{{app}} · {{date}}",
      undo: "Deshacer importación",
      confirmTitle: "¿Deshacer esta importación?",
      confirmText: "Mokun elimina {{items}} que trajo. Tus propios chats se quedan.",
      undone: "Importación deshecha.",
      undoFailed: "Mokun no pudo deshacer esta importación.",
      learning: "Aprendiendo de tus chats: {{done}} de {{total}}",
      loadFailed: "No se pudieron cargar las importaciones.",
      noBridge: "Importar requiere la app de escritorio.",
      done: "Listo"
    },
    imported: {
      banner: "Importado de {{app}} · solo lectura",
      continue: "Continuar como chat nuevo"
    }
  },
  fr: {
    back: "Retour",
    otherApp: "Autre assistant",
    counts: {
      profile: "Profil",
      memories_one: "{{count, number}} souvenir",
      memories_many: "{{count, number}} souvenirs",
      memories_other: "{{count, number}} souvenirs",
      projects_one: "{{count, number}} projet",
      projects_many: "{{count, number}} projets",
      projects_other: "{{count, number}} projets",
      chats_one: "{{count, number}} chat",
      chats_many: "{{count, number}} chats",
      chats_other: "{{count, number}} chats"
    },
    chooser: {
      title: "Apportez ce que savent les autres assistants",
      subtitle:
        "Reprenez là où vous vous étiez arrêté : ce que ChatGPT, Claude ou Gemini ont appris sur vous, et les projets que vous y avez créés. Tout est lu sur {{device}}, et rien n’est conservé tant que vous ne l’avez pas examiné.",
      memories: {
        title: "Souvenirs",
        badge: "Environ 2 minutes",
        text: "Copiez une invite dans votre ancien assistant et collez sa réponse ici. Mokun la transforme en souvenirs et en un court profil que vous pouvez modifier.",
        sources: "ChatGPT · Claude · Gemini · Copilot · tout autre",
        action: "Commencer par les souvenirs"
      },
      chats: {
        title: "Chats et projets",
        badge: "À partir d’un fichier d’export",
        text: "Déposez l’export que votre ancien assistant vous envoie par e-mail. Les projets deviennent des projets Mokun, vos chats un historique disponible dans la recherche.",
        sources: "ChatGPT · Claude · Open WebUI · LibreChat · LM Studio",
        action: "Choisir un export",
        folder: "Choisir un dossier"
      },
      gridTitle: "Ce que chaque assistant vous laisse emporter",
      exportGuide: "Comment exporter",
      grid: {
        chatgpt: "Souvenirs par invite · chats en export (par e-mail, jusqu’à 7 jours)",
        claude:
          "Chats, projets et souvenirs en export (valable 24 h). Si vous recevez un fichier de liens, ouvrez chacun d’eux et choisissez ici les fichiers ZIP.",
        gemini: "Souvenirs par invite · chats via Google Takeout",
        copilot: "Souvenirs par invite",
        openWebui: "Chats : Paramètres › Contrôles des données › Exporter",
        libreChat: "Chats : export JSON des conversations",
        lmStudio: "Chats : lus directement dans son dossier",
        codingTools: "Rien à importer : Mokun lit CLAUDE.md et les règles Cursor"
      },
      footnote:
        "Lu et trié sur {{device}}. Vous décidez de ce que Mokun conserve, et vous pouvez importer plus tard ou annuler à tout moment dans {{where}}.",
      noPicker: "Le choix d’un fichier nécessite l’app de bureau."
    },
    paste: {
      title: "Demandez à votre ancien assistant ce qu’il sait",
      step1: "Copiez cette invite",
      prompt:
        "Je passe à un nouvel assistant. Listez tout ce dont vous vous souvenez à mon sujet et chaque instruction permanente que je vous ai donnée, un élément par ligne, avec la date à laquelle vous l’avez appris si vous la connaissez. Incluez mon travail, mes projets, mes préférences et la façon dont j’aime les réponses. Répondez uniquement avec la liste, dans un seul bloc de code.",
      copy: "Copier l’invite",
      copied: "Copié",
      remove: "Retirez ce que vous préférez ne pas apporter avant de l’envoyer.",
      step2: "Collez-la dans un chat de là-bas",
      open: "Ouvrir {{app}} ↗",
      openNote:
        "S’ouvre dans votre navigateur, où vous êtes connecté. Utilisez un chat dont la mémoire est activée, pour qu’il réponde à partir de ce qu’il a enregistré.",
      incomplete:
        "La réponse est souvent incomplète : les assistants résument ce qu’ils ont enregistré. Demandez encore une fois (« autre chose ? ») et collez les deux réponses.",
      step3: "Collez la réponse ici",
      answerLabel: "Réponse de votre ancien assistant",
      lines_one: "{{count, number}} ligne",
      lines_many: "{{count, number}} lignes",
      lines_other: "{{count, number}} lignes",
      sort: "Trier pour moi",
      sorting: "Tri en cours…",
      noModel:
        "Sans modèle, Mokun conserve les lignes telles quelles et les trie dès que vous en ajoutez un.",
      readFailed: "Mokun n’a pas pu lire ceci."
    },
    review: {
      title: "Voici ce que Mokun conserverait",
      subtitle:
        "Un court profil qu’il lit dans chaque chat, et des souvenirs qu’il ne consulte que lorsqu’ils comptent. Décochez ce que vous ne voulez pas, ou cliquez pour modifier.",
      unsorted:
        "Pas encore trié : aucun modèle n’a répondu. Mokun conserve les lignes telles quelles.",
      profile: "Votre profil",
      profileHint: "Lu dans chaque chat",
      name: "Comment Mokun vous appelle",
      about: "À propos de vous",
      aboutCount: "{{used}} / {{max}}",
      instructions: "Comment vous voulez les réponses",
      style: "Comment vous aimez les réponses",
      styleNote: "Préremplit pour vous les choix de style de l’étape suivante.",
      chipStructureOn: "Titres et listes",
      chipStructureOff: "Texte brut",
      chipEmojiOn: "Émojis",
      chipEmojiOff: "Sans émojis",
      chipLanguage: "Réponses en {{language}}",
      removeChip: "Retirer {{label}}",
      projects: "Projets",
      projectHelp:
        "{{name}} devient un projet Mokun ; sa mémoire va là plutôt que dans vos chats généraux.",
      memories: "Souvenirs",
      kept: "{{kept}} sur {{total}} conservés",
      none: "Aucun souvenir trouvé.",
      keepLabel: "Conserver ce souvenir",
      editLabel: "Modifier le souvenir",
      flagSecret: "Ressemble à un secret. Mokun ne conserve jamais de clés en mémoire.",
      flagPast: "Cette date est passée : conservé comme un événement passé",
      flagSuperseded: "Une ligne plus récente remplace celle-ci",
      remember: "Retenir aussi les nouveautés des chats généraux",
      more: "Importer davantage",
      keepProfileAndMemories_one: "Conserver le profil et {{count, number}} souvenir",
      keepProfileAndMemories_many: "Conserver le profil et {{count, number}} souvenirs",
      keepProfileAndMemories_other: "Conserver le profil et {{count, number}} souvenirs",
      keepMemories_one: "Conserver {{count, number}} souvenir",
      keepMemories_many: "Conserver {{count, number}} souvenirs",
      keepMemories_other: "Conserver {{count, number}} souvenirs",
      keepProfile: "Conserver le profil",
      keep: "Conserver",
      keeping: "Enregistrement…",
      commitFailed: "Mokun n’a pas pu conserver ceci."
    },
    archive: {
      title: "Votre export {{app}}, lu sur {{device}}",
      chats_one: "{{count, number}} chat de {{from}} à {{to}}",
      chats_many: "{{count, number}} chats de {{from}} à {{to}}",
      chats_other: "{{count, number}} chats de {{from}} à {{to}}",
      chatsUndated_one: "{{count, number}} chat",
      chatsUndated_many: "{{count, number}} chats",
      chatsUndated_other: "{{count, number}} chats",
      projects_one: "{{count, number}} projet",
      projects_many: "{{count, number}} projets",
      projects_other: "{{count, number}} projets",
      customInstructions: "instructions personnalisées",
      addFile: "Ajouter un autre fichier",
      nothing: "Rien à importer n’a été trouvé dans ce fichier.",
      projectsTitle: "Projets",
      projectsUnnamed:
        "L’export de {{app}} ne contient pas les noms des projets. Mokun reprend le titre du chat le plus récent de chacun ; vous pourrez les renommer après l’import.",
      projectChatsUnknown:
        "L’export de {{app}} n’indique pas à quel projet appartient chaque chat ; les chats arrivent donc hors des projets.",
      projectChats_one: "{{count, number}} chat",
      projectChats_many: "{{count, number}} chats",
      projectChats_other: "{{count, number}} chats",
      projectInstructions: "instructions",
      projectFiles_one: "{{count, number}} fichier",
      projectFiles_many: "{{count, number}} fichiers",
      projectFiles_other: "{{count, number}} fichiers",
      leftOut: "Non inclus : {{items}}",
      leftOutImages_one: "{{count, number}} image",
      leftOutImages_many: "{{count, number}} d’images",
      leftOutImages_other: "{{count, number}} images",
      leftOutChats_one: "{{count, number}} chat de groupe ou Codex",
      leftOutChats_many: "{{count, number}} de chats de groupe ou Codex",
      leftOutChats_other: "{{count, number}} chats de groupe ou Codex",
      unreadable_one: "{{count, number}} élément illisible",
      unreadable_many: "{{count, number}} d’éléments illisibles",
      unreadable_other: "{{count, number}} éléments illisibles",
      where_one: "Où doit aller l’autre chat ?",
      where_many: "Où doivent aller les {{count, number}} autres chats ?",
      where_other: "Où doivent aller les {{count, number}} autres chats ?",
      sidebar:
        "Dans la barre latérale, dans un dossier nommé Importés. En lecture seule, marqués {{app}} ; vous pouvez poursuivre n’importe lequel comme un nouveau chat.",
      searchable:
        "Seulement disponibles dans la recherche. Hors de vue ; Mokun y cherche quand vous le demandez.",
      leave: "Les laisser de côté",
      learn: "Apprendre à vous connaître grâce à ces chats ?",
      learnHint: "Mokun les lit en arrière-plan et vous propose des souvenirs à examiner.",
      learnLocal: "Oui, sur {{device}} avec {{model}}. Rien ne quitte {{device}}.",
      learnCloud: "Oui, avec {{model}}. Plus rapide ; vos chats sont envoyés à {{provider}}.",
      learnNo: "Non",
      learnNeedsModel: "Ajoutez un modèle pour que Mokun puisse apprendre de vos chats.",
      instructionsTitle: "Instructions personnalisées",
      instructionsText: "Elles vont dans « {{field}} », que vous voyez dans la révision.",
      waitTitle: "Vous attendez encore un export ?",
      waitText:
        "ChatGPT l’envoie par e-mail, ce qui peut prendre jusqu’à 7 jours ; le lien de Claude est valable 24 heures. Terminez la configuration maintenant et importez-le plus tard depuis {{where}}.",
      footnote:
        "Rien n’est enregistré tant que vous ne continuez pas. Un clic dans les Paramètres annule tout l’import.",
      importProjects_one: "Importer {{count, number}} projet et les chats",
      importProjects_many: "Importer {{count, number}} projets et les chats",
      importProjects_other: "Importer {{count, number}} projets et les chats",
      importChats: "Importer les chats",
      importing: "Import en cours…"
    },
    settings: {
      title: "Importé depuis d’autres assistants",
      import: "Importer depuis un autre assistant",
      start: "Importer…",
      chatTabNote: "Les chats et projets importés arrivent dans l’onglet Chat.",
      chatTabSwitch: "Passer à l’onglet Chat",
      batch: "{{app}} · {{date}}",
      undo: "Annuler l’import",
      confirmTitle: "Annuler cet import ?",
      confirmText: "Mokun supprime {{items}} qu’il a apportés. Vos propres chats restent.",
      undone: "Import annulé.",
      undoFailed: "Mokun n’a pas pu annuler cet import.",
      learning: "Apprentissage à partir de vos chats : {{done}} sur {{total}}",
      loadFailed: "Impossible de charger les imports.",
      noBridge: "L’import nécessite l’app de bureau.",
      done: "Terminé"
    },
    imported: {
      banner: "Importé depuis {{app}} · lecture seule",
      continue: "Continuer dans un nouveau chat"
    }
  },
  ja: {
    back: "戻る",
    otherApp: "ほかのアシスタント",
    counts: {
      profile: "プロフィール",
      memories_other: "メモリ {{count, number}} 件",
      projects_other: "プロジェクト {{count, number}} 件",
      chats_other: "チャット {{count, number}} 件"
    },
    chooser: {
      title: "ほかのアシスタントが知っていることを引き継ぐ",
      subtitle:
        "続きから始めましょう。ChatGPT、Claude、Gemini が学んだ自分のことや、そこで作ったプロジェクトを引き継げます。すべて {{device}} 上で読み込まれ、確認するまで何も保存されません。",
      memories: {
        title: "メモリ",
        badge: "約 2 分",
        text: "以前のアシスタントにプロンプトを 1 つコピーして、返ってきた答えをここに貼り付けます。Mokun がメモリと短いプロフィールにまとめます。どちらも編集できます。",
        sources: "ChatGPT · Claude · Gemini · Copilot · そのほか",
        action: "メモリから始める"
      },
      chats: {
        title: "チャットとプロジェクト",
        badge: "書き出しファイルから",
        text: "以前のアシスタントからメールで届く書き出しファイルを使います。プロジェクトは Mokun のプロジェクトに、チャットは検索できる履歴になります。",
        sources: "ChatGPT · Claude · Open WebUI · LibreChat · LM Studio",
        action: "書き出しファイルを選択",
        folder: "フォルダを選択"
      },
      gridTitle: "各アシスタントから引き継げるもの",
      exportGuide: "書き出し方法",
      grid: {
        chatgpt: "メモリはプロンプトで · チャットは書き出し（メールで届く、最大 7 日）",
        claude:
          "チャット、プロジェクト、メモリを書き出し（24 時間有効）。リンクの入ったファイルが届いた場合は、各リンクを開き、ZIP ファイルをここで選択してください。",
        gemini: "メモリはプロンプトで · チャットは Google Takeout から",
        copilot: "メモリはプロンプトで",
        openWebui: "チャット：設定 › データコントロール › 書き出し",
        libreChat: "チャット：会話の JSON 書き出し",
        lmStudio: "チャット：フォルダから直接読み込み",
        codingTools: "読み込むものはありません：Mokun は CLAUDE.md と Cursor のルールを読み取ります"
      },
      footnote:
        "{{device}} 上で読み取り、整理します。Mokun が何を保持するかは自分で決められます。読み込みと取り消しは、あとからいつでも {{where}} でできます。",
      noPicker: "ファイルの選択にはデスクトップアプリが必要です。"
    },
    paste: {
      title: "以前のアシスタントが知っていることを聞く",
      step1: "このプロンプトをコピー",
      prompt:
        "新しいアシスタントに移ります。私について覚えていること、そして私が出した常時有効な指示をすべて、1 行に 1 項目で書き出してください。いつ知ったかがわかる場合は、その日付も添えてください。仕事、プロジェクト、好み、回答のスタイルの希望も含めてください。回答は、1 つのコードブロックに入れたリストだけにしてください。",
      copy: "プロンプトをコピー",
      copied: "コピーしました",
      remove: "送信する前に、引き継ぎたくない内容は削除してください。",
      step2: "向こうのチャットに貼り付け",
      open: "{{app}} を開く ↗",
      openNote:
        "ログイン済みのブラウザで開きます。メモリをオンにしたチャットを使うと、保存した内容から答えてくれます。",
      incomplete:
        "答えが不完全なことはよくあります。アシスタントは保存した内容を要約するためです。もう一度「ほかには？」と聞いて、2 回分の答えを貼り付けてください。",
      step3: "答えをここに貼り付け",
      answerLabel: "以前のアシスタントの答え",
      lines_other: "{{count, number}} 行",
      sort: "整理してもらう",
      sorting: "整理中…",
      noModel: "モデルがない場合、Mokun は行をそのまま保持し、モデルを追加したあとで整理します。",
      readFailed: "Mokun はこれを読み取れませんでした。"
    },
    review: {
      title: "Mokun が保持する内容",
      subtitle:
        "どのチャットでも読み込まれる短いプロフィールと、必要なときだけ参照されるメモリです。不要なものはチェックを外し、クリックして編集できます。",
      unsorted:
        "まだ整理されていません：モデルから応答がありませんでした。Mokun は行をそのまま保持します。",
      profile: "プロフィール",
      profileHint: "すべてのチャットで読み込まれます",
      name: "Mokun からの呼び名",
      about: "自己紹介",
      aboutCount: "{{used}} / {{max}}",
      instructions: "回答の希望",
      style: "好みの回答スタイル",
      styleNote: "次のステップのスタイル選択をあらかじめ設定します。",
      chipStructureOn: "見出しと箇条書き",
      chipStructureOff: "テキストのみ",
      chipEmojiOn: "絵文字",
      chipEmojiOff: "絵文字なし",
      chipLanguage: "{{language}} で返信",
      removeChip: "{{label}} を削除",
      projects: "プロジェクト",
      projectHelp:
        "{{name}} は Mokun のプロジェクトになり、そのメモリは一般チャットではなくそこに入ります。",
      memories: "メモリ",
      kept: "{{total}} 件中 {{kept}} 件を保持",
      none: "メモリは見つかりませんでした。",
      keepLabel: "このメモリを保持",
      editLabel: "メモリを編集",
      flagSecret: "秘密情報のようです。Mokun はキーをメモリに保持しません。",
      flagPast: "この日付は過ぎています：過去の出来事として保持されます",
      flagSuperseded: "より新しい行がこれに置き換わります",
      remember: "一般チャットの新しい内容も覚える",
      more: "さらに読み込む",
      keepProfileAndMemories_other: "プロフィールとメモリ {{count, number}} 件を保持",
      keepMemories_other: "メモリ {{count, number}} 件を保持",
      keepProfile: "プロフィールを保持",
      keep: "保持",
      keeping: "保存中…",
      commitFailed: "Mokun はこれを保持できませんでした。"
    },
    archive: {
      title: "{{device}} で読み込んだ {{app}} の書き出し",
      chats_other: "チャット {{count, number}} 件（{{from}} から {{to}} まで）",
      chatsUndated_other: "チャット {{count, number}} 件",
      projects_other: "プロジェクト {{count, number}} 件",
      customInstructions: "カスタム指示",
      addFile: "ファイルを追加",
      nothing: "このファイルには読み込めるものがありませんでした。",
      projectsTitle: "プロジェクト",
      projectsUnnamed:
        "{{app}} の書き出しにはプロジェクト名が含まれていません。代わりに各プロジェクトの最新のチャットのタイトルを使います。読み込んだ後に名前を変更できます。",
      projectChatsUnknown:
        "{{app}} の書き出しには、どのチャットがどのプロジェクトのものかが記録されていません。そのため、チャットはプロジェクトの外に読み込まれます。",
      projectChats_other: "チャット {{count, number}} 件",
      projectInstructions: "指示あり",
      projectFiles_other: "ファイル {{count, number}} 件",
      leftOut: "含まれないもの：{{items}}",
      leftOutImages_other: "画像 {{count, number}} 件",
      leftOutChats_other: "グループまたは Codex のチャット {{count, number}} 件",
      unreadable_other: "読み取れない項目 {{count, number}} 件",
      where_other: "残りのチャット {{count, number}} 件をどこに置きますか？",
      sidebar:
        "サイドバーの「読み込み済み」フォルダに置きます。読み取り専用で {{app}} の印が付き、どれも新しいチャットとして続けられます。",
      searchable: "検索のみ。表示はされず、尋ねたときに Mokun が中身を調べます。",
      leave: "読み込まない",
      learn: "これらのチャットから自分のことを学習しますか？",
      learnHint: "Mokun がバックグラウンドで読み、確認用のメモリを提案します。",
      learnLocal:
        "はい、{{device}} 上で {{model}} を使います。{{device}} の外には何も送られません。",
      learnCloud:
        "はい、{{model}} を使います。より高速ですが、チャットが {{provider}} に送信されます。",
      learnNo: "いいえ",
      learnNeedsModel: "モデルを追加すると、Mokun がチャットから学べるようになります。",
      instructionsTitle: "カスタム指示",
      instructionsText: "「{{field}}」に入ります。確認の画面で見られます。",
      waitTitle: "書き出しファイルをまだ待っていますか？",
      waitText:
        "ChatGPT はメールで送られ、最大 7 日かかることがあります。Claude のリンクは 24 時間有効です。先にセットアップを終えて、あとから {{where}} で読み込めます。",
      footnote:
        "続行するまで何も保存されません。設定でワンクリックすれば、読み込み全体を取り消せます。",
      importProjects_other: "プロジェクト {{count, number}} 件とチャットを読み込む",
      importChats: "チャットを読み込む",
      importing: "読み込み中…"
    },
    settings: {
      title: "ほかのアシスタントから読み込み済み",
      import: "ほかのアシスタントから読み込む",
      start: "読み込む…",
      chatTabNote: "読み込んだチャットとプロジェクトは「チャット」タブに入ります。",
      chatTabSwitch: "「チャット」タブに切り替える",
      batch: "{{app}} · {{date}}",
      undo: "読み込みを取り消す",
      confirmTitle: "この読み込みを取り消しますか？",
      confirmText: "Mokun が取り込んだ {{items}} を削除します。自分のチャットは残ります。",
      undone: "読み込みを取り消しました。",
      undoFailed: "Mokun はこの読み込みを取り消せませんでした。",
      learning: "チャットから学習中：{{total}} 件中 {{done}} 件",
      loadFailed: "読み込み履歴を取得できませんでした。",
      noBridge: "読み込みにはデスクトップアプリが必要です。",
      done: "完了"
    },
    imported: {
      banner: "{{app}} から読み込み · 読み取り専用",
      continue: "新しいチャットとして続ける"
    }
  },
  "zh-Hans": {
    back: "返回",
    otherApp: "其他助手",
    counts: {
      profile: "资料",
      memories_other: "{{count, number}} 条记忆",
      projects_other: "{{count, number}} 个项目",
      chats_other: "{{count, number}} 个聊天"
    },
    chooser: {
      title: "带上其他助手了解的内容",
      subtitle:
        "从上次停下的地方继续：ChatGPT、Claude 或 Gemini 对你的了解，以及你在那里建立的项目。所有内容都在{{device}}上读取，你确认之前不会保存任何东西。",
      memories: {
        title: "记忆",
        badge: "约 2 分钟",
        text: "把一条提示词复制到你原来的助手，再把它的回答粘贴回来。Mokun 会整理成记忆和一份简短的资料，你都可以修改。",
        sources: "ChatGPT · Claude · Gemini · Copilot · 其他助手",
        action: "从记忆开始"
      },
      chats: {
        title: "聊天和项目",
        badge: "来自导出文件",
        text: "使用原来的助手通过邮件发给你的导出文件。项目会变成 Mokun 项目，聊天会变成可搜索的历史记录。",
        sources: "ChatGPT · Claude · Open WebUI · LibreChat · LM Studio",
        action: "选择导出文件",
        folder: "选择文件夹"
      },
      gridTitle: "各个助手能让你带走什么",
      exportGuide: "导出方法",
      grid: {
        chatgpt: "记忆用提示词获取 · 聊天以导出文件提供（通过邮件，最多 7 天）",
        claude:
          "聊天、项目和记忆以导出文件提供（24 小时内有效）。如果收到的是包含链接的文件，请逐个打开链接，然后在这里选择 ZIP 文件。",
        gemini: "记忆用提示词获取 · 聊天通过 Google Takeout",
        copilot: "记忆用提示词获取",
        openWebui: "聊天：设置 › 数据控制 › 导出",
        libreChat: "聊天：导出对话的 JSON 文件",
        lmStudio: "聊天：直接从它的文件夹读取",
        codingTools: "无需导入：Mokun 会读取 CLAUDE.md 和 Cursor 规则"
      },
      footnote:
        "在{{device}}上读取和整理。保留什么由你决定，之后随时可以在 {{where}} 中导入或撤销。",
      noPicker: "选择文件需要桌面应用。"
    },
    paste: {
      title: "问问你原来的助手它知道什么",
      step1: "复制这条提示词",
      prompt:
        "我要换到一个新助手。请列出你记得的关于我的一切，以及我给过你的每条长期指令，每行一项；如果你知道是什么时候了解到的，请附上日期。请包括我的工作、项目、偏好，以及我喜欢的回答方式。只回答这份列表，放在一个代码块里。",
      copy: "复制提示词",
      copied: "已复制",
      remove: "发送之前，请删掉你不想带走的内容。",
      step2: "粘贴到那边的聊天里",
      open: "打开 {{app}} ↗",
      openNote: "会在你已登录的浏览器中打开。请用已开启记忆的聊天，这样它会根据保存的内容来回答。",
      incomplete:
        "回答往往不完整，因为助手只会概括它保存的内容。再问一次（“还有别的吗？”），然后把两次的回答都粘贴过来。",
      step3: "把回答粘贴到这里",
      answerLabel: "原来助手的回答",
      lines_other: "{{count, number}} 行",
      sort: "帮我整理",
      sorting: "正在整理…",
      noModel: "没有模型时，Mokun 会按原样保留这些行，等你添加模型后再整理。",
      readFailed: "Mokun 无法读取这些内容。"
    },
    review: {
      title: "Mokun 将保留这些内容",
      subtitle:
        "一份每次聊天都会读取的简短资料，以及只在相关时才查阅的记忆。取消勾选不想要的内容，或点击进行编辑。",
      unsorted: "尚未整理：没有模型回应。Mokun 会按原样保留这些行。",
      profile: "你的资料",
      profileHint: "每次聊天都会读取",
      name: "Mokun 对你的称呼",
      about: "关于你",
      aboutCount: "{{used}} / {{max}}",
      instructions: "你希望的回答方式",
      style: "你喜欢的回答风格",
      styleNote: "为你预设下一步的风格选项。",
      chipStructureOn: "标题和列表",
      chipStructureOff: "纯文本",
      chipEmojiOn: "表情符号",
      chipEmojiOff: "不用表情符号",
      chipLanguage: "用{{language}}回复",
      removeChip: "移除{{label}}",
      projects: "项目",
      projectHelp: "{{name}} 会成为 Mokun 项目，它的记忆会放在项目里，而不是你的一般聊天中。",
      memories: "记忆",
      kept: "已保留 {{kept}} / {{total}} 条",
      none: "没有找到记忆。",
      keepLabel: "保留这条记忆",
      editLabel: "编辑记忆",
      flagSecret: "看起来像机密信息。Mokun 不会把密钥保存在记忆中。",
      flagPast: "这个日期已经过去：将作为过去的事件保留",
      flagSuperseded: "有更新的内容取代了这一条",
      remember: "也记住一般聊天中的新内容",
      more: "导入更多",
      keepProfileAndMemories_other: "保留资料和 {{count, number}} 条记忆",
      keepMemories_other: "保留 {{count, number}} 条记忆",
      keepProfile: "保留资料",
      keep: "保留",
      keeping: "正在保存…",
      commitFailed: "Mokun 无法保留这些内容。"
    },
    archive: {
      title: "在{{device}}上读取的 {{app}} 导出文件",
      chats_other: "{{count, number}} 个聊天，从 {{from}} 到 {{to}}",
      chatsUndated_other: "{{count, number}} 个聊天",
      projects_other: "{{count, number}} 个项目",
      customInstructions: "自定义指令",
      addFile: "再添加一个文件",
      nothing: "在这个文件中没有找到可导入的内容。",
      projectsTitle: "项目",
      projectsUnnamed:
        "{{app}} 的导出不包含项目名称。Mokun 会使用每个项目最近一次聊天的标题；导入后你可以重命名项目。",
      projectChatsUnknown: "{{app}} 的导出没有说明聊天属于哪个项目，因此聊天会导入到项目之外。",
      projectChats_other: "{{count, number}} 个聊天",
      projectInstructions: "指令",
      projectFiles_other: "{{count, number}} 个文件",
      leftOut: "未包含：{{items}}",
      leftOutImages_other: "{{count, number}} 张图片",
      leftOutChats_other: "{{count, number}} 个群组或 Codex 聊天",
      unreadable_other: "{{count, number}} 个无法读取的项目",
      where_other: "其余 {{count, number}} 个聊天放到哪里？",
      sidebar:
        "放在侧边栏中名为“已导入”的文件夹里。只读，并标有 {{app}}；任何一个都可以作为新聊天继续。",
      searchable: "仅可搜索。不显示出来；你提问时 Mokun 会从中查找。",
      leave: "不导入",
      learn: "要从这些聊天中了解你吗？",
      learnHint: "Mokun 会在后台读取，并给出记忆建议供你审阅。",
      learnLocal: "是，在{{device}}上使用 {{model}}。任何内容都不会离开{{device}}。",
      learnCloud: "是，使用 {{model}}。更快，但你的聊天会发送给 {{provider}}。",
      learnNo: "否",
      learnNeedsModel: "添加模型后，Mokun 才能从你的聊天中学习。",
      instructionsTitle: "自定义指令",
      instructionsText: "会放入“{{field}}”，你可以在审阅时看到。",
      waitTitle: "还在等导出文件吗？",
      waitText:
        "ChatGPT 会通过邮件发送，最多可能需要 7 天；Claude 的链接 24 小时内有效。你可以先完成设置，之后在 {{where}} 中导入。",
      footnote: "继续之前不会保存任何内容。在设置中点一下，就能撤销整个导入。",
      importProjects_other: "导入 {{count, number}} 个项目和聊天",
      importChats: "导入聊天",
      importing: "正在导入…"
    },
    settings: {
      title: "从其他助手导入的内容",
      import: "从其他助手导入",
      start: "导入…",
      chatTabNote: "导入的聊天和项目会出现在“聊天”标签页中。",
      chatTabSwitch: "切换到“聊天”标签页",
      batch: "{{app}} · {{date}}",
      undo: "撤销导入",
      confirmTitle: "要撤销这次导入吗？",
      confirmText: "Mokun 会移除它带来的{{items}}。你自己的聊天会保留。",
      undone: "已撤销导入。",
      undoFailed: "Mokun 无法撤销这次导入。",
      learning: "正在从你的聊天中学习：{{done}} / {{total}}",
      loadFailed: "无法加载导入记录。",
      noBridge: "导入需要桌面应用。",
      done: "完成"
    },
    imported: {
      banner: "已从 {{app}} 导入 · 只读",
      continue: "作为新聊天继续"
    }
  }
};
