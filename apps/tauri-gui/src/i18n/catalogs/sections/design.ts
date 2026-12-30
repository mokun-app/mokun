import type { SectionCatalogs } from "../section.js";

const en = {
  common: {
    cancel: "Cancel",
    add: "Add",
    restore: "Restore",
    sending: "Sending…",
    designSystem: "Design system",
    designSystems: "Design systems",
    designs: "Designs",
    removeItem: "Remove {{name}}",
    openItem: "Open {{name}}",
    itemActions: "{{name}} actions",
    before: "Before: {{label}}",
    whatShouldChange: "What should change here?",
    repositoryLink: "Repository link",
    none: "None"
  },
  menus: {
    compareWith: "Compare with…",
    secondVersion: "Second version…",
    versionWaits: "Available when Mokun has finished",
    cancelExport: "Cancel export",
    presentAll: "Present all variants",
    presentPage: "Present this page",
    openBoard: "Open the board",
    blendWith: "Combine with…",
    device: {
      fit: "Fit window",
      phone: "Phone",
      tablet: "Tablet",
      desktop: "Desktop"
    },
    fit: "Fit",
    zoom: "Zoom",
    zoomFit: "Zoom to fit",
    saveAsFile: "Save as file",
    keepWorking: "Keep working in Mokun",
    format: {
      png: "Image (PNG)",
      html: "Single HTML file",
      zip: "Folder as ZIP",
      pptx: "PowerPoint (editable)",
      pptxImage: "PowerPoint (pictures)",
      mp4: "Video (MP4)",
      webm: "Video (WebM)",
      wav: "Sound (WAV)"
    },
    formatFor: {
      pdf: "to print or send",
      png: "as a picture",
      html: "opens in any browser",
      zip: "all files, for your web host",
      pptx: "edit in PowerPoint",
      pptxImage: "looks as here, not editable",
      mp4: "a video that plays anywhere",
      gif: "a short loop for chats and websites",
      webm: "a small video for websites",
      wav: "only the sound"
    },
    combine: {
      title: "Combine these two pages?",
      message: "Mokun makes a new page out of “{{a}}” and “{{b}}”. Both stay as they are.",
      confirm: "Combine"
    },
    video: "Video",
    length: "{{format}} · length",
    auto: "Auto (the page's own length)",
    seconds_one: "{{count}} second",
    seconds_other: "{{count}} seconds",
    overflow: {
      improve: "Improve",
      history: "History",
      addToLibrary: "Add to your design systems"
    },
    jobsLabel: "For this page"
  },
  chatHeader: {
    chats: "Chats",
    newChat: "New chat",
    projectMenu: "{{name}}: chats"
  },
  card: {
    loadingCover: "Loading cover"
  },
  canvas: {
    emptyTitle: "No page yet",
    emptyText:
      "Describe what to make in the chat. The first page shows here as soon as it is written.",
    workingStep: "Working: {{step}}",
    workingFirst: "Working on the first page"
  },
  chip: {
    remove: "Remove"
  },
  comments: {
    detached: "no longer on the page",
    pin: "Pin {{number}}",
    reopen: "Reopen comment",
    resolve: "Resolve comment",
    remove: "Delete comment",
    close: "Close comments",
    tabsLabel: "Comment status",
    tabOpen: "Open · {{count}}",
    tabDone: "Done · {{count}}",
    doneEmpty: "Nothing done yet",
    tipsTitle: "How to work with Mokun",
    tip1: "Click an element in the preview",
    tip2: "Write what should change, or just ask",
    tip3: "Mokun changes it and answers here",
    statusNote: "Note",
    statusSent: "Sent",
    statusWorking: "Mokun is working on this",
    statusResolved: "Done",
    askMokun: "Ask Mokun to change",
    giveNotes_one: "Give {{count}} note to Mokun",
    giveNotes_other: "Give {{count}} notes to Mokun",
    statusQueued: "Waiting for Mokun to finish"
  },
  composer: {
    creating: "Creating…",
    createReturn: "Create design (Enter)",
    pickTypeFirst: "Pick what you are making first",
    describeFirst: "Describe what to design first",
    newDesign: "New design",
    brief: "Design brief",
    files: "Files for the brief",
    addFiles: "Attach screenshots or documents",
    create: "Create design",
    creatingStatus: "Creating",
    dropHint: "Drop files to send them with the brief"
  },
  context: {
    systemHint: "Your colors, type and components",
    figma: "Figma file",
    figmaHint: "A .fig file, read on {{device}}",
    screenshot: "Screenshot",
    screenshotHint: "A screen to match or improve",
    codebase: "Codebase",
    codebaseHint: "A folder Mokun may read, never change",
    githubHint: "A repository or website Mokun fetches and only reads",
    title: "Start with context",
    text: "Designs grounded in real context turn out better. Add some, or just describe what you want.",
    linkRepo: "Link a repository or website",
    notSource: "“{{url}}” is neither a repository link nor an https website address.",
    fetching: "Fetching…"
  },
  alike: {
    scope: "Apply changes to",
    onlyThis: "Only this one",
    all: "All {{n}}",
    kept: "{{n}} set differently, left as is"
  },
  edit: {
    loadingTokens: "Reading the page’s design tokens…",
    partlySaved: "Part of the change was saved. {{reason}}",
    stale: "The page changed since you picked this element. Pick it again, or reload the page.",
    text: "Text",
    background: "Background",
    size: "Size",
    fontSize: "Font size",
    fontWeight: "Font weight",
    alignment: "Alignment",
    alignLeft: "Align left",
    centerTitle: "Center",
    alignRight: "Align right",
    noTokens:
      "This page has no colors or sizes to fine-tune yet. Ask Mokun to make them adjustable.",
    typeInPage: "Type the text right in the page.",
    sectionColor: "Color",
    weightBold: "Bold",
    sizeLess: "Smaller",
    sizeMore: "Larger",
    colorTarget: "Which color",
    colorFromPage: "Color · from this page",
    colorOwn: "Custom…",
    showAllColors: "Show all {{count}} colors",
    showFewerColors: "Show fewer colors",
    scopeLabel: "Where the color applies",
    scopeHere: "Only here",
    scopeEverywhere: "Everywhere",
    scopeHint: "Everywhere changes the “{{token}}” color on the whole page."
  },
  handoff: {
    title: "Have it built as an app",
    intro:
      "Choose the code project that should build this design. Mokun puts the designs, the design system and a HANDOFF.md into it.",
    empty: "No recent code projects yet.",
    chooseFolder: "Choose folder…",
    chooseFolderDetail: "Any folder, or a new one",
    loading: "Looking up your code projects…",
    preparing: "Preparing the files in {{name}}…",
    codeProjects: "Code projects",
    recent: "Recent",
    openNow: "Open now · {{path}}",
    codeChooseFolder: "Choose a code folder for the app.",
    codeFolderMissing: "That code folder is no longer available. Choose another one.",
    codeFolderReserved: "Mokun’s own data folder is not a code project. Choose another folder.",
    recentsFailed: "The recent code projects could not be read: {{reason}}"
  },
  history: {
    viewing: "Viewing an earlier version · {{when}}",
    backToCurrent: "Back to current"
  },
  library: {
    label: "Your library",
    library: "Library",
    templates: "Templates",
    searchDesigns: "Search designs",
    sortDesigns: "Sort designs",
    layout: "Layout",
    grid: "Show as a grid",
    list: "Show as a list",
    searchSystemsLabel: "Search design systems",
    searchSystems: "Search systems",
    setUpSystem: "Set up design system",
    firstTitle: "Start your first design",
    firstText: "Describe it above. The preview builds beside the chat as Mokun works.",
    noMatch: "No design matches “{{query}}”.",
    noSystemsTitle: "No design systems yet",
    noSystemsText: "Import a folder, a .zip or a DESIGN.md to start every design from your brand.",
    noTemplatesTitle: "No templates in this build",
    noTemplatesText: "Designs start from the type you pick above.",
    templateType: "Template type",
    all: "All",
    searchTemplates: "Search templates",
    noTemplateMatch: "No template matches “{{query}}”."
  },
  overview: {
    title: "What should we create?",
    subtitle: "Describe it, pick a starting point, and watch it take shape beside the chat.",
    briefPlaceholder:
      "Describe what to make — for example, a pitch deck for a new product, calm and confident",
    noPack: "The design pack is not installed in this build. Designs start without templates."
  },
  compare: {
    label: "Comparing two versions",
    close: "Close",
    combine: "Combine these two",
    continueWith: "Continue with this one",
    switch: "Shown version"
  },
  secondVersion: {
    title: "Second version",
    question: "What should be different?",
    layout: "Layout",
    colors: "Colors",
    type: "Type",
    free: "Surprise me",
    own: "In your own words (optional)",
    create: "Create"
  },
  present: {
    label: "Presenting",
    end: "End presentation (Esc)",
    endText: "End",
    previous: "Previous variant (←)",
    next: "Next variant (→)"
  },
  bar: {
    compare: "Compare",
    label: "Design preview",
    pageMode: "Page mode",
    variant: "Variant: {{name}}",
    device: "Device: {{name}}",
    newVersion: "New version ready · View",
    dismiss: "Dismiss",
    exporting: "Exporting",
    cancel: "Cancel",
    more: "More",
    menuVariants: "Variants",
    menuDevice: "Device",
    zoomHelp: "Zoom · {{keys}} in the page",
    noPage: "Available once the first page is written",
    menuMore: "More actions",
    videoLength: "Video length",
    verbOn: "{{label}} (on)",
    commentCount: "Comments ({{count}})"
  },
  frame: {
    loadTimeout: "The page did not respond. Reload to try again.",
    pickCaption: "Click an element · Esc cancels"
  },
  pane: {
    cannotShow: "The page cannot be shown",
    opening: "Opening preview"
  },
  pagePanel: {
    label: "Page panel",
    page: "Page",
    resize: "Resize page panel",
    history: "History",
    systemNote: "The design system this design follows from its next change on",
    tabChange: "Change",
    tabs: "Panel tabs",
    look: "Look",
    allTokens: "All colors and sizes",
    change: "Change…",
    tip: "Click something on the page to change just that. A double-click edits text.",
    pageCaption: "{{name}} · applies to the whole page",
    wholePage: "Applies to the whole page",
    spacing: "Spacing",
    more: "More options",
    excerpt: "“{{text}}”",
    corners: "Corners",
    wholeStyle: "Whole page style"
  },
  project: {
    open: "Open",
    rename: "Rename…",
    duplicate: "Duplicate",
    delete: "Delete…",
    renameTitle: "Rename design",
    renameButton: "Rename",
    nameLabel: "Design name",
    deleteTitle: "Delete “{{name}}”?",
    deleteMessage: "Its pages, chats and comments are removed. This cannot be undone.",
    deleteButton: "Delete"
  },
  projects: {
    lastViewed: "Last viewed",
    lastEdited: "Last edited",
    name: "Name",
    star: "Star {{name}}",
    unstar: "Unstar {{name}}"
  },
  select: {
    label: "Selected: {{label}}",
    kindImage: "Image",
    kindVideo: "Video",
    kindField: "Field",
    kindButton: "Button",
    kindLink: "Link",
    kindOther: "Element",
    ask: "Ask in chat",
    collected_one: "{{count}} element",
    collected_other: "{{count}} elements",
    collectedTitle: "Shift-click adds or removes elements",
    commentText: "Comment text",
    addToPageTitle: "Keep it with this page's comments",
    addToMessage: "Add to message",
    placeholder: "What should be different?",
    suggestShorter: "Shorter",
    suggestShorterText: "Make it shorter",
    suggestClearer: "Clearer",
    suggestClearerText: "Make it clearer",
    note: "Save as note",
    askMokun: "Mokun: what should change?",
    editTextHint: "Double-click to edit the text",
    askToChange: "Ask Mokun to change",
    askTitle: "Send it to Mokun (Enter)",
    noteSaved: "Note saved. Nothing on the page has changed yet.",
    noteClose: "Close",
    builtByScript: "A script builds this element, so only Mokun can change it."
  },
  setupRows: {
    needsDesktop: "Needs the desktop app."
  },
  element: {
    heading: "Heading",
    text: "Text",
    button: "Button",
    image: "Image",
    link: "Web link",
    element: "Element"
  },
  drift: {
    badge: "Styles changed",
    title: "The design system changed after this page was made.",
    components: "Components: {{names}}",
    tokens: "Styles: {{names}}",
    update: "Update pages"
  },
  systemCard: {
    imported: "Imported",
    noneCaption: "The template's own colors and type",
    removeTitle: "Remove “{{name}}”?",
    removeMessage:
      "It leaves your design systems. Designs that already use it keep their own copy.",
    removeButton: "Remove",
    renameItem: "Rename {{name}}",
    renameField: "Name"
  },
  picker: {
    explainer:
      "Set up a design system so every project starts from your colors, type and components.",
    importFolderTitle:
      "A folder with a DESIGN.md, tokens or components. It stays here for every new design.",
    importing: "Importing…",
    importFolder: "Import folder…",
    importFileTitle:
      "A .zip, Markdown, Figma .fig or PowerPoint template (.pptx, .potx) design system. It stays here for every new design.",
    importFile: "Import file…",
    current: "Design system: {{name}}",
    choose: "Choose a design system",
    setUp: "Set up design system…",
    filterLabel: "Filter design systems",
    filterPlaceholder: "Filter by name, mood or field",
    noMatch: "No design system matches “{{query}}”."
  },
  systemPreview: {
    previewOf: "Preview of {{name}}",
    designMdOf: "DESIGN.md of {{name}}"
  },
  setup: {
    back: "Back",
    reading: "Reading your sources…",
    readingWebsites: "Reading your sources and websites… this can take a minute",
    continue: "Continue to generation",
    title: "Set up your design system",
    subtitle: "Tell Mokun about your company and attach any design resources you have.",
    nameLabel: "Company or design system name",
    namePlaceholder: "e.g. Mission Impastabowl",
    whatLabel: "What it is",
    optional: "(optional)",
    blurbPlaceholder:
      "e.g. Fast-casual pasta restaurant with an in-store kiosk, a mobile app and a website",
    examplesTitle: "Examples of your design system and products",
    allOptional: "(all optional)",
    examplesHint: "What works best: the code and designs of your design system and your products.",
    githubTitle: "Link code from GitHub",
    websiteTitle: "Link a website",
    websiteNote:
      "Mokun opens the page once and reads its colors and type. It never changes the site.",
    computerTitle: "Link code from your computer",
    computerNote:
      "This doesn't upload the whole codebase: Mokun reads only the files it needs, and never changes them. For a large codebase, pick a frontend-focused subfolder.",
    chooseFolder: "Choose a folder…",
    figTitle: "Add a .fig file",
    figNote: "Read on {{device}} — never uploaded.",
    chooseFig: "Choose a .fig file…",
    officeTitle: "Add a PowerPoint template",
    officeNote:
      "Read on {{device}} — never uploaded. Its slide layouts, colors, fonts and logos are used; the template itself stays in the design system.",
    chooseOffice: "Choose a .pptx or .potx file…",
    assetsTitle: "Add fonts, logos and assets",
    chooseFile: "Choose a file…",
    notesLabel: "Any other notes?",
    notesPlaceholder:
      "e.g. A warm, earthy palette with rounded corners. The brand voice is playful but professional.",
    runtimeOlder:
      "This runtime is older than the app and cannot set up a design system. Update the runtime and try again."
  },
  templates: {
    fromScratch: "From scratch",
    startWithout: "Start without a template",
    choose: "What are you making?",
    hideFormats: "Hide the formats",
    showFormats: "Show the formats",
    output: "Format",
    startFrom: "Starting point",
    template: "Template"
  },
  board: {
    label: "All variants",
    path: {
      label: "Where you are",
      back: "Show the board"
    },
    toolbar: "Board",
    pages_one: "{{count}} page",
    pages_other: "{{count}} pages",
    close: "Close the board (Esc)",
    missing_one: "{{count}} page no longer exists",
    missing_other: "{{count}} pages no longer exist",
    omitted_one: "{{count}} more page not shown",
    omitted_other: "{{count}} more pages not shown",
    hide: "Hide from board",
    hidden_one: "Show {{count}} hidden page",
    hidden_other: "Show {{count}} hidden pages",
    retry: "Try again",
    failed: "The board could not be opened."
  },
  box: {
    padding: "Inner spacing",
    margin: "Outer spacing",
    radius: "Corner radius",
    gap: "Gap",
    display: "Display",
    eachSide: "Set each side of {{name}} separately",
    top: "Top",
    right: "Right",
    bottom: "Bottom",
    left: "Left"
  },
  presenter: {
    label: "Presenter view",
    toggle: "Presenter view: notes, next slide and timer",
    toggleText: "Presenter",
    position: "Slide {{current}} of {{total}}",
    previous: "Previous slide (←)",
    next: "Next slide (→)",
    elapsed: "Elapsed time",
    resetTimer: "Reset timer",
    nextSlide: "Next slide",
    lastSlide: "Last slide",
    notes: "Notes",
    noNotes: "No notes for this slide."
  },
  draft: {
    badge: "Drafting…",
    blocked: "Mokun is still writing this page."
  },
  website: {
    notWebsiteHint: "“{{url}}” is not an https website address.",
    notRead: "The website could not be read."
  },
  importNotes: {
    title: "Import notes for “{{name}}”",
    dismiss: "Dismiss",
    line: "“{{name}}” was imported. {{notes}}"
  },
  versions: {
    loading: "Loading versions…",
    label: "Versions",
    current: "Current",
    show: "Show",
    empty: "No earlier version yet — every change by Mokun or by you keeps one.",
    createdHere: "created here"
  }
} as const;

export const design: SectionCatalogs<typeof en> = {
  en,
  de: {
    common: {
      cancel: "Abbrechen",
      add: "Hinzufügen",
      restore: "Wiederherstellen",
      sending: "Wird gesendet…",
      designSystem: "Designsystem",
      designSystems: "Designsysteme",
      designs: "Designs",
      removeItem: "{{name}} entfernen",
      openItem: "{{name}} öffnen",
      itemActions: "Aktionen für {{name}}",
      before: "Vorher: {{label}}",
      whatShouldChange: "Was soll sich hier ändern?",
      repositoryLink: "Repository-Link",
      none: "Keins"
    },
    menus: {
      compareWith: "Vergleichen mit…",
      secondVersion: "Zweite Version…",
      versionWaits: "Verfügbar, sobald Mokun fertig ist",
      cancelExport: "Export abbrechen",
      presentAll: "Alle Varianten präsentieren",
      presentPage: "Diese Seite präsentieren",
      openBoard: "Board öffnen",
      blendWith: "Kombinieren mit…",
      device: {
        fit: "An Fenster anpassen",
        phone: "Smartphone",
        tablet: "Tablet",
        desktop: "Desktop"
      },
      fit: "Einpassen",
      zoom: "Zoom",
      zoomFit: "Einpassen",
      saveAsFile: "Als Datei",
      keepWorking: "In Mokun weiterarbeiten",
      format: {
        png: "Bild (PNG)",
        html: "Einzelne HTML-Datei",
        zip: "Ordner als ZIP",
        pptx: "PowerPoint (bearbeitbar)",
        pptxImage: "PowerPoint (Bilder)",
        mp4: "Video (MP4)",
        webm: "Video (WebM)",
        wav: "Ton (WAV)"
      },
      formatFor: {
        pdf: "zum Drucken oder Verschicken",
        png: "als Bild",
        html: "lässt sich in jedem Browser öffnen",
        zip: "alle Dateien, z. B. für den Webhoster",
        pptx: "in PowerPoint weiterbearbeiten",
        pptxImage: "sieht aus wie hier, nicht bearbeitbar",
        mp4: "ein Video, das überall läuft",
        gif: "eine kurze Schleife für Chats und Websites",
        webm: "ein kleines Video für Websites",
        wav: "nur der Ton"
      },
      combine: {
        title: "Diese zwei Seiten kombinieren?",
        message:
          "Mokun macht aus „{{a}}“ und „{{b}}“ eine neue Seite. Beide bleiben, wie sie sind.",
        confirm: "Kombinieren"
      },
      video: "Video",
      length: "{{format}} · Länge",
      auto: "Automatisch (Länge der Seite)",
      seconds_one: "{{count}} Sekunde",
      seconds_other: "{{count}} Sekunden",
      overflow: {
        improve: "Verbessern",
        history: "Verlauf",
        addToLibrary: "Zu deinen Designsystemen hinzufügen"
      },
      jobsLabel: "Für diese Seite"
    },
    chatHeader: {
      chats: "Chats",
      newChat: "Neuer Chat",
      projectMenu: "{{name}}: Chats"
    },
    card: {
      loadingCover: "Titelbild wird geladen"
    },
    canvas: {
      emptyTitle: "Noch keine Seite",
      emptyText:
        "Beschreibe im Chat, was entstehen soll. Die erste Seite erscheint hier, sobald sie geschrieben ist.",
      workingStep: "In Arbeit: {{step}}",
      workingFirst: "Erste Seite entsteht"
    },
    chip: {
      remove: "Entfernen"
    },
    comments: {
      detached: "nicht mehr auf der Seite",
      pin: "Pin {{number}}",
      reopen: "Kommentar wieder öffnen",
      resolve: "Als erledigt markieren",
      remove: "Kommentar löschen",
      close: "Kommentare schließen",
      tabsLabel: "Status der Kommentare",
      tabOpen: "Offen · {{count}}",
      tabDone: "Erledigt · {{count}}",
      doneEmpty: "Noch nichts erledigt",
      tipsTitle: "So arbeitest du mit Mokun",
      tip1: "Klicke in der Vorschau ein Element an",
      tip2: "Schreibe, was sich ändern soll, oder frage einfach",
      tip3: "Mokun ändert es und antwortet hier",
      statusNote: "Notiz",
      statusSent: "Gesendet",
      statusWorking: "Mokun arbeitet daran",
      statusResolved: "Erledigt",
      askMokun: "Mokun ändern lassen",
      giveNotes_one: "{{count}} Notiz an Mokun geben",
      giveNotes_other: "{{count}} Notizen an Mokun geben",
      statusQueued: "Wartet, bis Mokun fertig ist"
    },
    composer: {
      creating: "Wird erstellt…",
      createReturn: "Design erstellen (Eingabetaste)",
      pickTypeFirst: "Wähle zuerst, was du erstellst",
      describeFirst: "Beschreibe zuerst, was du gestalten möchtest",
      newDesign: "Neues Design",
      brief: "Briefing",
      files: "Dateien für das Briefing",
      addFiles: "Bildschirmfotos oder Dokumente anhängen",
      create: "Design erstellen",
      creatingStatus: "Wird erstellt",
      dropHint: "Dateien ablegen, um sie mit dem Briefing zu senden"
    },
    context: {
      systemHint: "Deine Farben, Schriften und Komponenten",
      figma: "Figma-Datei",
      figmaHint: "Eine .fig-Datei, gelesen auf {{device}}",
      screenshot: "Screenshot",
      screenshotHint: "Ein Screen zum Nachbauen oder Verbessern",
      codebase: "Codebasis",
      codebaseHint: "Ein Ordner, den Mokun lesen, aber nie ändern darf",
      githubHint: "Ein Repository oder eine Website, die Mokun abruft und nur liest",
      title: "Mit Kontext starten",
      text: "Designs mit echtem Kontext werden besser. Füge etwas hinzu oder beschreibe einfach, was du möchtest.",
      linkRepo: "Repository oder Website verknüpfen",
      notSource: "„{{url}}“ ist weder ein Repository-Link noch eine https-Webadresse.",
      fetching: "Wird abgerufen…"
    },
    alike: {
      scope: "Änderungen anwenden auf",
      onlyThis: "Nur dieses",
      all: "Alle {{n}}",
      kept: "{{n}} mit eigener Einstellung bleiben unverändert"
    },
    edit: {
      loadingTokens: "Design-Tokens der Seite werden gelesen…",
      partlySaved: "Ein Teil der Änderung wurde gespeichert. {{reason}}",
      stale:
        "Die Seite hat sich geändert, seit du dieses Element gewählt hast. Wähle es erneut oder lade die Seite neu.",
      text: "Text",
      background: "Hintergrund",
      size: "Größe",
      fontSize: "Schriftgröße",
      fontWeight: "Schriftstärke",
      alignment: "Ausrichtung",
      alignLeft: "Linksbündig",
      centerTitle: "Zentriert",
      alignRight: "Rechtsbündig",
      noTokens:
        "Diese Seite hat noch keine Farben oder Größen zur Feinabstimmung. Lass Mokun sie anpassbar machen.",
      typeInPage: "Den Text direkt in der Seite tippen.",
      sectionColor: "Farbe",
      weightBold: "Fett",
      sizeLess: "Kleiner",
      sizeMore: "Größer",
      colorTarget: "Welche Farbe",
      colorFromPage: "Farbe · aus dieser Seite",
      colorOwn: "Eigene…",
      showAllColors: "Alle {{count}} Farben anzeigen",
      showFewerColors: "Weniger Farben anzeigen",
      scopeLabel: "Wo die Farbe gilt",
      scopeHere: "Nur hier",
      scopeEverywhere: "Überall",
      scopeHint: "Überall ändert die Farbe „{{token}}“ auf der ganzen Seite."
    },
    handoff: {
      title: "Als App bauen lassen",
      intro:
        "Wähle das Code-Projekt, das dieses Design umsetzen soll. Mokun legt die Designs, das Designsystem und eine HANDOFF.md darin ab.",
      empty: "Noch keine zuletzt verwendeten Code-Projekte.",
      chooseFolder: "Ordner auswählen…",
      chooseFolderDetail: "Beliebiger Ordner oder ein neuer",
      loading: "Deine Code-Projekte werden gesucht…",
      preparing: "Dateien in {{name}} werden vorbereitet…",
      codeProjects: "Code-Projekte",
      recent: "Zuletzt verwendet",
      openNow: "Gerade geöffnet · {{path}}",
      codeChooseFolder: "Wähle einen Code-Ordner für die App.",
      codeFolderMissing: "Dieser Code-Ordner ist nicht mehr verfügbar. Wähle einen anderen.",
      codeFolderReserved:
        "Mokuns eigener Datenordner ist kein Code-Projekt. Wähle einen anderen Ordner.",
      recentsFailed:
        "Die zuletzt verwendeten Code-Projekte konnten nicht gelesen werden: {{reason}}"
    },
    history: {
      viewing: "Frühere Version · {{when}}",
      backToCurrent: "Zur aktuellen Version"
    },
    library: {
      label: "Deine Bibliothek",
      library: "Bibliothek",
      templates: "Vorlagen",
      searchDesigns: "Designs durchsuchen",
      sortDesigns: "Designs sortieren",
      layout: "Darstellung",
      grid: "Als Raster anzeigen",
      list: "Als Liste anzeigen",
      searchSystemsLabel: "Designsysteme durchsuchen",
      searchSystems: "Systeme durchsuchen",
      setUpSystem: "Designsystem einrichten",
      firstTitle: "Starte dein erstes Design",
      firstText:
        "Beschreibe es oben. Die Vorschau entsteht neben dem Chat, während Mokun arbeitet.",
      noMatch: "Kein Design passt zu „{{query}}“.",
      noSystemsTitle: "Noch keine Designsysteme",
      noSystemsText:
        "Importiere einen Ordner, eine .zip-Datei oder eine DESIGN.md, damit jedes Design von deiner Marke ausgeht.",
      noTemplatesTitle: "Keine Vorlagen in diesem Build",
      noTemplatesText: "Designs starten mit dem Typ, den du oben wählst.",
      templateType: "Vorlagentyp",
      all: "Alle",
      searchTemplates: "Vorlagen durchsuchen",
      noTemplateMatch: "Keine Vorlage passt zu „{{query}}“."
    },
    overview: {
      title: "Was sollen wir erstellen?",
      subtitle:
        "Beschreibe es, wähle einen Ausgangspunkt und sieh zu, wie es neben dem Chat Gestalt annimmt.",
      briefPlaceholder:
        "Beschreibe, was entstehen soll – zum Beispiel ein Pitch-Deck für ein neues Produkt, ruhig und selbstbewusst",
      noPack:
        "Das Design-Paket ist in diesem Build nicht installiert. Designs starten ohne Vorlagen."
    },
    compare: {
      label: "Vergleich zweier Versionen",
      close: "Schließen",
      combine: "Diese beiden kombinieren",
      continueWith: "Mit dieser weitermachen",
      switch: "Angezeigte Version"
    },
    secondVersion: {
      title: "Zweite Version",
      question: "Was soll anders sein?",
      layout: "Aufbau",
      colors: "Farben",
      type: "Schrift",
      free: "Überrasche mich",
      own: "In eigenen Worten (optional)",
      create: "Erstellen"
    },
    present: {
      label: "Präsentation",
      end: "Präsentation beenden (Esc)",
      endText: "Beenden",
      previous: "Vorherige Variante (←)",
      next: "Nächste Variante (→)"
    },
    bar: {
      compare: "Vergleichen",
      label: "Design-Vorschau",
      pageMode: "Seitenmodus",
      variant: "Variante: {{name}}",
      device: "Gerät: {{name}}",
      newVersion: "Neue Version bereit · Ansehen",
      dismiss: "Ausblenden",
      exporting: "Wird exportiert",
      cancel: "Abbrechen",
      more: "Mehr",
      menuVariants: "Varianten",
      menuDevice: "Gerät",
      zoomHelp: "Zoom · {{keys}} in der Seite",
      noPage: "Verfügbar, sobald die erste Seite erstellt ist",
      menuMore: "Weitere Aktionen",
      videoLength: "Videolänge",
      verbOn: "{{label}} (an)",
      commentCount: "Kommentare ({{count}})"
    },
    frame: {
      loadTimeout: "Die Seite hat nicht geantwortet. Lade sie neu, um es erneut zu versuchen.",
      pickCaption: "Element anklicken · Esc bricht ab"
    },
    pane: {
      cannotShow: "Die Seite kann nicht angezeigt werden",
      opening: "Vorschau wird geöffnet"
    },
    pagePanel: {
      label: "Seitenbereich",
      page: "Seite",
      resize: "Größe des Seitenbereichs ändern",
      history: "Verlauf",
      systemNote: "Das Designsystem, dem dieses Design ab der nächsten Änderung folgt",
      tabChange: "Ändern",
      tabs: "Tabs des Seitenbereichs",
      look: "Aussehen",
      allTokens: "Alle Farben und Größen",
      change: "Wechseln…",
      tip: "Klicke etwas auf der Seite an, um nur das zu ändern. Ein Doppelklick bearbeitet Text.",
      pageCaption: "{{name}} · gilt für die ganze Seite",
      wholePage: "Gilt für die ganze Seite",
      spacing: "Abstände",
      more: "Mehr Optionen",
      excerpt: "„{{text}}“",
      corners: "Ecken",
      wholeStyle: "Stil der ganzen Seite"
    },
    project: {
      open: "Öffnen",
      rename: "Umbenennen…",
      duplicate: "Duplizieren",
      delete: "Löschen…",
      renameTitle: "Design umbenennen",
      renameButton: "Umbenennen",
      nameLabel: "Name des Designs",
      deleteTitle: "„{{name}}“ löschen?",
      deleteMessage:
        "Seiten, Chats und Kommentare werden entfernt. Das lässt sich nicht rückgängig machen.",
      deleteButton: "Löschen"
    },
    projects: {
      lastViewed: "Zuletzt angesehen",
      lastEdited: "Zuletzt bearbeitet",
      name: "Name",
      star: "{{name}} mit Stern markieren",
      unstar: "Stern von {{name}} entfernen"
    },
    select: {
      label: "Ausgewählt: {{label}}",
      kindImage: "Bild",
      kindVideo: "Video",
      kindField: "Feld",
      kindButton: "Schaltfläche",
      kindLink: "Link",
      kindOther: "Element",
      ask: "Im Chat fragen",
      collected_one: "{{count}} Element",
      collected_other: "{{count}} Elemente",
      collectedTitle: "Umschalt-Klick fügt Elemente hinzu oder entfernt sie",
      commentText: "Kommentartext",
      addToPageTitle: "Bei den Kommentaren dieser Seite behalten",
      addToMessage: "Zur Nachricht hinzufügen",
      placeholder: "Was soll anders sein?",
      suggestShorter: "Kürzer",
      suggestShorterText: "Bitte kürzer fassen",
      suggestClearer: "Klarer",
      suggestClearerText: "Bitte klarer formulieren",
      note: "Als Notiz merken",
      askMokun: "Mokun: Was soll sich ändern?",
      editTextHint: "Doppelklicke, um den Text zu bearbeiten",
      askToChange: "Mokun ändern lassen",
      askTitle: "An Mokun senden (Eingabetaste)",
      noteSaved: "Notiz gemerkt. An der Seite hat sich noch nichts geändert.",
      noteClose: "Schließen",
      builtByScript: "Dieses Element erzeugt ein Skript, deshalb kann nur Mokun es ändern."
    },
    setupRows: {
      needsDesktop: "Erfordert die Desktop-App."
    },
    element: {
      heading: "Überschrift",
      text: "Text",
      button: "Schaltfläche",
      image: "Bild",
      link: "Weblink",
      element: "Element"
    },
    drift: {
      badge: "Stile geändert",
      title: "Das Designsystem hat sich geändert, seit diese Seite erstellt wurde.",
      components: "Komponenten: {{names}}",
      tokens: "Stile: {{names}}",
      update: "Seiten anpassen"
    },
    systemCard: {
      imported: "Importiert",
      noneCaption: "Farben und Schriften der Vorlage",
      removeTitle: "„{{name}}“ entfernen?",
      removeMessage:
        "Es verschwindet aus deinen Designsystemen. Designs, die es schon nutzen, behalten ihre eigene Kopie.",
      removeButton: "Entfernen",
      renameItem: "{{name}} umbenennen",
      renameField: "Name"
    },
    picker: {
      explainer:
        "Richte ein Designsystem ein, damit jedes Projekt von deinen Farben, Schriften und Komponenten ausgeht.",
      importFolderTitle:
        "Ein Ordner mit einer DESIGN.md, Tokens oder Komponenten. Er bleibt hier für jedes neue Design.",
      importing: "Wird importiert…",
      importFolder: "Ordner importieren…",
      importFileTitle:
        "Ein Designsystem als .zip, Markdown, Figma-.fig oder PowerPoint-Vorlage (.pptx, .potx). Es bleibt hier für jedes neue Design.",
      importFile: "Datei importieren…",
      current: "Designsystem: {{name}}",
      choose: "Designsystem wählen",
      setUp: "Designsystem einrichten…",
      filterLabel: "Designsysteme filtern",
      filterPlaceholder: "Nach Name, Stimmung oder Branche filtern",
      noMatch: "Kein Designsystem passt zu „{{query}}“."
    },
    systemPreview: {
      previewOf: "Vorschau von {{name}}",
      designMdOf: "DESIGN.md von {{name}}"
    },
    setup: {
      back: "Zurück",
      reading: "Deine Quellen werden gelesen…",
      readingWebsites: "Deine Quellen und Websites werden gelesen… Das kann eine Minute dauern",
      continue: "Weiter zur Generierung",
      title: "Richte dein Designsystem ein",
      subtitle:
        "Erzähle Mokun von deinem Unternehmen und füge alle Design-Ressourcen hinzu, die du hast.",
      nameLabel: "Name des Unternehmens oder Designsystems",
      namePlaceholder: "z. B. Mission Impastabowl",
      whatLabel: "Was es ist",
      optional: "(optional)",
      blurbPlaceholder:
        "z. B. Fast-Casual-Pasta-Restaurant mit Bestellterminal im Laden, Mobile-App und Website",
      examplesTitle: "Beispiele deines Designsystems und deiner Produkte",
      allOptional: "(alles optional)",
      examplesHint:
        "Am besten eignen sich Code und Designs deines Designsystems und deiner Produkte.",
      githubTitle: "Code von GitHub verknüpfen",
      websiteTitle: "Website verknüpfen",
      websiteNote:
        "Mokun öffnet die Seite einmal und liest ihre Farben und Schriften. Die Website wird nie verändert.",
      computerTitle: "Code von deinem Computer verknüpfen",
      computerNote:
        "Dabei wird nicht die ganze Codebasis hochgeladen: Mokun liest nur die Dateien, die es braucht, und ändert sie nie. Wähle bei einer großen Codebasis einen Unterordner mit dem Frontend.",
      chooseFolder: "Ordner auswählen…",
      figTitle: "Eine .fig-Datei hinzufügen",
      figNote: "Wird auf {{device}} gelesen – nie hochgeladen.",
      chooseFig: ".fig-Datei auswählen…",
      officeTitle: "PowerPoint-Vorlage hinzufügen",
      officeNote:
        "Wird auf {{device}} gelesen – nie hochgeladen. Folienlayouts, Farben, Schriften und Logos werden übernommen; die Vorlage selbst bleibt im Designsystem.",
      chooseOffice: ".pptx- oder .potx-Datei auswählen…",
      assetsTitle: "Schriften, Logos und Assets hinzufügen",
      chooseFile: "Datei auswählen…",
      notesLabel: "Weitere Hinweise?",
      notesPlaceholder:
        "z. B. Eine warme, erdige Palette mit abgerundeten Ecken. Die Markenstimme ist verspielt, aber professionell.",
      runtimeOlder:
        "Diese Runtime ist älter als die App und kann kein Designsystem einrichten. Aktualisiere die Runtime und versuche es erneut."
    },
    templates: {
      fromScratch: "Von Grund auf",
      startWithout: "Ohne Vorlage starten",
      choose: "Was erstellst du?",
      hideFormats: "Formate ausblenden",
      showFormats: "Formate einblenden",
      output: "Format",
      startFrom: "Ausgangspunkt",
      template: "Vorlage"
    },
    board: {
      label: "Alle Varianten",
      path: {
        label: "Wo du gerade bist",
        back: "Board zeigen"
      },
      toolbar: "Board",
      pages_one: "{{count}} Seite",
      pages_other: "{{count}} Seiten",
      close: "Board schließen (Esc)",
      missing_one: "{{count}} Seite existiert nicht mehr",
      missing_other: "{{count}} Seiten existieren nicht mehr",
      omitted_one: "{{count}} weitere Seite nicht angezeigt",
      omitted_other: "{{count}} weitere Seiten nicht angezeigt",
      hide: "Auf dem Board ausblenden",
      hidden_one: "{{count}} ausgeblendete Seite einblenden",
      hidden_other: "{{count}} ausgeblendete Seiten einblenden",
      retry: "Erneut versuchen",
      failed: "Das Board konnte nicht geöffnet werden."
    },
    box: {
      padding: "Innenabstand",
      margin: "Außenabstand",
      radius: "Eckenradius",
      gap: "Abstand",
      display: "Darstellung",
      eachSide: "Jede Seite von „{{name}}“ einzeln einstellen",
      top: "Oben",
      right: "Rechts",
      bottom: "Unten",
      left: "Links"
    },
    presenter: {
      label: "Referentenansicht",
      toggle: "Referentenansicht: Notizen, nächste Folie und Zeit",
      toggleText: "Referent",
      position: "Folie {{current}} von {{total}}",
      previous: "Vorherige Folie (←)",
      next: "Nächste Folie (→)",
      elapsed: "Verstrichene Zeit",
      resetTimer: "Timer zurücksetzen",
      nextSlide: "Nächste Folie",
      lastSlide: "Letzte Folie",
      notes: "Notizen",
      noNotes: "Keine Notizen für diese Folie."
    },
    draft: {
      badge: "Entwerfe…",
      blocked: "Mokun schreibt diese Seite noch."
    },
    website: {
      notWebsiteHint: "„{{url}}“ ist keine https-Webadresse.",
      notRead: "Die Website konnte nicht gelesen werden."
    },
    importNotes: {
      title: "Hinweise zum Import von „{{name}}“",
      dismiss: "Ausblenden",
      line: "„{{name}}“ wurde importiert. {{notes}}"
    },
    versions: {
      loading: "Versionen werden geladen…",
      label: "Versionen",
      current: "Aktuell",
      show: "Anzeigen",
      empty: "Noch keine frühere Version – jede Änderung durch Mokun oder dich legt eine an.",
      createdHere: "hier erstellt"
    }
  },
  es: {
    common: {
      cancel: "Cancelar",
      add: "Añadir",
      restore: "Restaurar",
      sending: "Enviando…",
      designSystem: "Sistema de diseño",
      designSystems: "Sistemas de diseño",
      designs: "Diseños",
      removeItem: "Quitar {{name}}",
      openItem: "Abrir {{name}}",
      itemActions: "Acciones de {{name}}",
      before: "Antes: {{label}}",
      whatShouldChange: "¿Qué debería cambiar aquí?",
      repositoryLink: "Enlace del repositorio",
      none: "Ninguno"
    },
    menus: {
      compareWith: "Comparar con…",
      secondVersion: "Segunda versión…",
      versionWaits: "Disponible cuando Mokun termine",
      cancelExport: "Cancelar exportación",
      presentAll: "Presentar todas las variantes",
      presentPage: "Presentar esta página",
      openBoard: "Abrir la pizarra",
      blendWith: "Combinar con…",
      device: {
        fit: "Ajustar a la ventana",
        phone: "Teléfono",
        tablet: "Tablet",
        desktop: "Escritorio"
      },
      fit: "Ajustar",
      zoom: "Zoom",
      zoomFit: "Ajustar a la ventana",
      saveAsFile: "Guardar como archivo",
      keepWorking: "Seguir trabajando en Mokun",
      format: {
        png: "Imagen (PNG)",
        html: "Archivo HTML único",
        zip: "Carpeta como ZIP",
        pptx: "PowerPoint (editable)",
        pptxImage: "PowerPoint (imágenes)",
        mp4: "Video (MP4)",
        webm: "Video (WebM)",
        wav: "Sonido (WAV)"
      },
      formatFor: {
        pdf: "para imprimir o enviar",
        png: "como imagen",
        html: "se abre en cualquier navegador",
        zip: "todos los archivos, para tu alojamiento web",
        pptx: "para seguir editando en PowerPoint",
        pptxImage: "se ve como aquí, no editable",
        mp4: "un video que se reproduce en cualquier sitio",
        gif: "un bucle corto para chats y sitios web",
        webm: "un video ligero para sitios web",
        wav: "solo el sonido"
      },
      combine: {
        title: "¿Combinar estas dos páginas?",
        message:
          "Mokun crea una página nueva a partir de «{{a}}» y «{{b}}». Las dos se quedan como están.",
        confirm: "Combinar"
      },
      video: "Video",
      length: "{{format}} · duración",
      auto: "Automática (la duración de la página)",
      seconds_one: "{{count}} segundo",
      seconds_many: "{{count}} de segundos",
      seconds_other: "{{count}} segundos",
      overflow: {
        improve: "Mejorar",
        history: "Historial",
        addToLibrary: "Añadir a tus sistemas de diseño"
      },
      jobsLabel: "Para esta página"
    },
    chatHeader: {
      chats: "Chats",
      newChat: "Nuevo chat",
      projectMenu: "{{name}}: chats"
    },
    card: {
      loadingCover: "Cargando portada"
    },
    canvas: {
      emptyTitle: "Aún no hay página",
      emptyText:
        "Describe en el chat qué quieres crear. La primera página aparecerá aquí en cuanto esté escrita.",
      workingStep: "Trabajando: {{step}}",
      workingFirst: "Trabajando en la primera página"
    },
    chip: {
      remove: "Quitar"
    },
    comments: {
      detached: "ya no está en la página",
      pin: "Marca {{number}}",
      reopen: "Reabrir comentario",
      resolve: "Resolver comentario",
      remove: "Eliminar comentario",
      close: "Cerrar comentarios",
      tabsLabel: "Estado de los comentarios",
      tabOpen: "Abiertos · {{count}}",
      tabDone: "Resueltos · {{count}}",
      doneEmpty: "Aún no hay nada resuelto",
      tipsTitle: "Cómo trabajar con Mokun",
      tip1: "Haz clic en un elemento de la vista previa",
      tip2: "Escribe qué debería cambiar, o simplemente pregunta",
      tip3: "Mokun lo cambia y responde aquí",
      statusNote: "Nota",
      statusSent: "Enviado",
      statusWorking: "Mokun está trabajando en esto",
      statusResolved: "Resuelto",
      askMokun: "Que Mokun lo cambie",
      giveNotes_one: "Dar {{count}} nota a Mokun",
      giveNotes_many: "Dar {{count}} de notas a Mokun",
      giveNotes_other: "Dar {{count}} notas a Mokun",
      statusQueued: "Esperando a que Mokun termine"
    },
    composer: {
      creating: "Creando…",
      createReturn: "Crear diseño (Intro)",
      pickTypeFirst: "Primero elige qué vas a crear",
      describeFirst: "Describe primero qué quieres diseñar",
      newDesign: "Nuevo diseño",
      brief: "Briefing de diseño",
      files: "Archivos para el briefing",
      addFiles: "Adjuntar capturas o documentos",
      create: "Crear diseño",
      creatingStatus: "Creando",
      dropHint: "Suelta archivos para enviarlos con el briefing"
    },
    context: {
      systemHint: "Tus colores, tipografía y componentes",
      figma: "Archivo de Figma",
      figmaHint: "Un archivo .fig, leído en {{device}}",
      screenshot: "Captura de pantalla",
      screenshotHint: "Una pantalla para imitar o mejorar",
      codebase: "Código fuente",
      codebaseHint: "Una carpeta que Mokun puede leer, pero nunca modificar",
      githubHint: "Un repositorio o sitio web que Mokun descarga y que solo lee",
      title: "Empieza con contexto",
      text: "Los diseños basados en contexto real salen mejor. Añade algo o simplemente describe lo que quieres.",
      linkRepo: "Vincular un repositorio o sitio web",
      notSource: "«{{url}}» no es ni un enlace de repositorio ni una dirección web https.",
      fetching: "Obteniendo…"
    },
    alike: {
      scope: "Aplicar los cambios a",
      onlyThis: "Solo este",
      all: "Los {{n}}",
      kept: "{{n}} con otro ajuste, sin cambios"
    },
    edit: {
      loadingTokens: "Leyendo los tokens de diseño de la página…",
      partlySaved: "Se guardó una parte del cambio. {{reason}}",
      stale:
        "La página cambió desde que elegiste este elemento. Elígelo de nuevo o recarga la página.",
      text: "Texto",
      background: "Fondo",
      size: "Tamaño",
      fontSize: "Tamaño de fuente",
      fontWeight: "Grosor de fuente",
      alignment: "Alineación",
      alignLeft: "Alinear a la izquierda",
      centerTitle: "Centrar",
      alignRight: "Alinear a la derecha",
      noTokens:
        "Esta página aún no tiene colores ni tamaños que ajustar. Pide a Mokun que los haga ajustables.",
      typeInPage: "Escribe el texto directamente en la página.",
      sectionColor: "Color",
      weightBold: "Negrita",
      sizeLess: "Más pequeño",
      sizeMore: "Más grande",
      colorTarget: "Qué color",
      colorFromPage: "Color · de esta página",
      colorOwn: "Personalizado…",
      showAllColors: "Mostrar los {{count}} colores",
      showFewerColors: "Mostrar menos colores",
      scopeLabel: "Dónde se aplica el color",
      scopeHere: "Solo aquí",
      scopeEverywhere: "En todas partes",
      scopeHint: "En todas partes cambia el color «{{token}}» en toda la página."
    },
    handoff: {
      title: "Que se construya como app",
      intro:
        "Elige el proyecto de código que debe construir este diseño. Mokun pondrá en él los diseños, el sistema de diseño y un HANDOFF.md.",
      empty: "Aún no hay proyectos de código recientes.",
      chooseFolder: "Elegir carpeta…",
      chooseFolderDetail: "Cualquier carpeta o una nueva",
      loading: "Buscando tus proyectos de código…",
      preparing: "Preparando los archivos en {{name}}…",
      codeProjects: "Proyectos de código",
      recent: "Recientes",
      openNow: "Abierto ahora · {{path}}",
      codeChooseFolder: "Elige una carpeta de código para la app.",
      codeFolderMissing: "Esa carpeta de código ya no está disponible. Elige otra.",
      codeFolderReserved:
        "La carpeta de datos de Mokun no es un proyecto de código. Elige otra carpeta.",
      recentsFailed: "No se pudieron leer los proyectos de código recientes: {{reason}}"
    },
    history: {
      viewing: "Viendo una versión anterior · {{when}}",
      backToCurrent: "Volver a la actual"
    },
    library: {
      label: "Tu biblioteca",
      library: "Biblioteca",
      templates: "Plantillas",
      searchDesigns: "Buscar diseños",
      sortDesigns: "Ordenar diseños",
      layout: "Disposición",
      grid: "Ver como cuadrícula",
      list: "Ver como lista",
      searchSystemsLabel: "Buscar sistemas de diseño",
      searchSystems: "Buscar sistemas",
      setUpSystem: "Configurar sistema de diseño",
      firstTitle: "Empieza tu primer diseño",
      firstText:
        "Descríbelo arriba. La vista previa se construye junto al chat mientras Mokun trabaja.",
      noMatch: "Ningún diseño coincide con «{{query}}».",
      noSystemsTitle: "Aún no hay sistemas de diseño",
      noSystemsText:
        "Importa una carpeta, un .zip o un DESIGN.md para que cada diseño parta de tu marca.",
      noTemplatesTitle: "No hay plantillas en esta versión",
      noTemplatesText: "Los diseños parten del tipo que elijas arriba.",
      templateType: "Tipo de plantilla",
      all: "Todas",
      searchTemplates: "Buscar plantillas",
      noTemplateMatch: "Ninguna plantilla coincide con «{{query}}»."
    },
    overview: {
      title: "¿Qué creamos?",
      subtitle: "Descríbelo, elige un punto de partida y mira cómo toma forma junto al chat.",
      briefPlaceholder:
        "Describe qué crear; por ejemplo, una presentación para inversores de un nuevo producto, serena y segura",
      noPack:
        "El paquete de diseño no está instalado en esta versión. Los diseños empiezan sin plantillas."
    },
    compare: {
      label: "Comparación de dos versiones",
      close: "Cerrar",
      combine: "Combinar estas dos",
      continueWith: "Seguir con esta",
      switch: "Versión mostrada"
    },
    secondVersion: {
      title: "Segunda versión",
      question: "¿Qué debe ser distinto?",
      layout: "Distribución",
      colors: "Colores",
      type: "Tipografía",
      free: "Sorpréndeme",
      own: "Con tus palabras (opcional)",
      create: "Crear"
    },
    present: {
      label: "Presentando",
      end: "Terminar presentación (Esc)",
      endText: "Terminar",
      previous: "Variante anterior (←)",
      next: "Variante siguiente (→)"
    },
    bar: {
      compare: "Comparar",
      label: "Vista previa del diseño",
      pageMode: "Modo de la página",
      variant: "Variante: {{name}}",
      device: "Dispositivo: {{name}}",
      newVersion: "Nueva versión lista · Ver",
      dismiss: "Descartar",
      exporting: "Exportando",
      cancel: "Cancelar",
      more: "Más",
      menuVariants: "Variantes",
      menuDevice: "Dispositivo",
      zoomHelp: "Zoom · {{keys}} en la página",
      noPage: "Disponible en cuanto se cree la primera página",
      menuMore: "Más acciones",
      videoLength: "Duración del video",
      verbOn: "{{label}} (activado)",
      commentCount: "Comentarios ({{count}})"
    },
    frame: {
      loadTimeout: "La página no respondió. Vuelve a cargarla para intentarlo de nuevo.",
      pickCaption: "Haz clic en un elemento · Esc cancela"
    },
    pane: {
      cannotShow: "No se puede mostrar la página",
      opening: "Abriendo vista previa"
    },
    pagePanel: {
      label: "Panel de la página",
      page: "Página",
      resize: "Cambiar tamaño del panel de la página",
      history: "Historial",
      systemNote: "El sistema de diseño que seguirá este diseño a partir del próximo cambio",
      tabChange: "Cambiar",
      tabs: "Pestañas del panel",
      look: "Aspecto",
      allTokens: "Todos los colores y tamaños",
      change: "Cambiar…",
      tip: "Haz clic en algo de la página para cambiar solo eso. Un doble clic edita el texto.",
      pageCaption: "{{name}} · se aplica a toda la página",
      wholePage: "Se aplica a toda la página",
      spacing: "Espaciado",
      more: "Más opciones",
      excerpt: "«{{text}}»",
      corners: "Esquinas",
      wholeStyle: "Estilo de toda la página"
    },
    project: {
      open: "Abrir",
      rename: "Renombrar…",
      duplicate: "Duplicar",
      delete: "Eliminar…",
      renameTitle: "Renombrar diseño",
      renameButton: "Renombrar",
      nameLabel: "Nombre del diseño",
      deleteTitle: "¿Eliminar «{{name}}»?",
      deleteMessage:
        "Se eliminarán sus páginas, chats y comentarios. Esta acción no se puede deshacer.",
      deleteButton: "Eliminar"
    },
    projects: {
      lastViewed: "Visto por última vez",
      lastEdited: "Editado por última vez",
      name: "Nombre",
      star: "Destacar {{name}}",
      unstar: "Quitar {{name}} de destacados"
    },
    select: {
      label: "Seleccionado: {{label}}",
      kindImage: "Imagen",
      kindVideo: "Video",
      kindField: "Campo",
      kindButton: "Botón",
      kindLink: "Enlace",
      kindOther: "Elemento",
      ask: "Preguntar en el chat",
      collected_one: "{{count}} elemento",
      collected_many: "{{count}} de elementos",
      collected_other: "{{count}} elementos",
      collectedTitle: "Mayús + clic añade o quita elementos",
      commentText: "Texto del comentario",
      addToPageTitle: "Guardarlo con los comentarios de esta página",
      addToMessage: "Añadir al mensaje",
      placeholder: "¿Qué debería ser distinto?",
      suggestShorter: "Más corto",
      suggestShorterText: "Hazlo más corto",
      suggestClearer: "Más claro",
      suggestClearerText: "Hazlo más claro",
      note: "Guardar como nota",
      askMokun: "Mokun: ¿qué debería cambiar?",
      editTextHint: "Haz doble clic para editar el texto",
      askToChange: "Que Mokun lo cambie",
      askTitle: "Enviarlo a Mokun (Intro)",
      noteSaved: "Nota guardada. La página sigue sin cambios.",
      noteClose: "Cerrar",
      builtByScript: "Un script crea este elemento, así que solo Mokun puede cambiarlo."
    },
    setupRows: {
      needsDesktop: "Requiere la app de escritorio."
    },
    element: {
      heading: "Encabezado",
      text: "Texto",
      button: "Botón",
      image: "Imagen",
      link: "Enlace web",
      element: "Elemento"
    },
    drift: {
      badge: "Estilos modificados",
      title: "El sistema de diseño cambió después de crear esta página.",
      components: "Componentes: {{names}}",
      tokens: "Estilos: {{names}}",
      update: "Actualizar páginas"
    },
    systemCard: {
      imported: "Importado",
      noneCaption: "Los colores y la tipografía de la plantilla",
      removeTitle: "¿Quitar «{{name}}»?",
      removeMessage:
        "Desaparece de tus sistemas de diseño. Los diseños que ya lo usan conservan su propia copia.",
      removeButton: "Quitar",
      renameItem: "Renombrar {{name}}",
      renameField: "Nombre"
    },
    picker: {
      explainer:
        "Configura un sistema de diseño para que cada proyecto parta de tus colores, tipografía y componentes.",
      importFolderTitle:
        "Una carpeta con un DESIGN.md, tokens o componentes. Se queda aquí para cada nuevo diseño.",
      importing: "Importando…",
      importFolder: "Importar carpeta…",
      importFileTitle:
        "Un sistema de diseño en .zip, Markdown, .fig de Figma o plantilla de PowerPoint (.pptx, .potx). Se queda aquí para cada nuevo diseño.",
      importFile: "Importar archivo…",
      current: "Sistema de diseño: {{name}}",
      choose: "Elige un sistema de diseño",
      setUp: "Configurar sistema de diseño…",
      filterLabel: "Filtrar sistemas de diseño",
      filterPlaceholder: "Filtrar por nombre, estilo o sector",
      noMatch: "Ningún sistema de diseño coincide con «{{query}}»."
    },
    systemPreview: {
      previewOf: "Vista previa de {{name}}",
      designMdOf: "DESIGN.md de {{name}}"
    },
    setup: {
      back: "Atrás",
      reading: "Leyendo tus fuentes…",
      readingWebsites: "Leyendo tus fuentes y sitios web… puede tardar un minuto",
      continue: "Continuar con la generación",
      title: "Configura tu sistema de diseño",
      subtitle: "Cuéntale a Mokun sobre tu empresa y adjunta los recursos de diseño que tengas.",
      nameLabel: "Nombre de la empresa o del sistema de diseño",
      namePlaceholder: "p. ej., Mission Impastabowl",
      whatLabel: "Qué es",
      optional: "(opcional)",
      blurbPlaceholder:
        "p. ej., restaurante de pasta fast casual con quiosco en tienda, app móvil y sitio web",
      examplesTitle: "Ejemplos de tu sistema de diseño y tus productos",
      allOptional: "(todo opcional)",
      examplesHint:
        "Lo que mejor funciona: el código y los diseños de tu sistema de diseño y tus productos.",
      githubTitle: "Vincular código de GitHub",
      websiteTitle: "Vincular un sitio web",
      websiteNote:
        "Mokun abre la página una vez y lee sus colores y tipografía. Nunca modifica el sitio.",
      computerTitle: "Vincular código de tu equipo",
      computerNote:
        "No se sube todo el código: Mokun lee solo los archivos que necesita y nunca los modifica. Si el código es grande, elige una subcarpeta centrada en el frontend.",
      chooseFolder: "Elegir una carpeta…",
      figTitle: "Añadir un archivo .fig",
      figNote: "Se lee en {{device}}; nunca se sube.",
      chooseFig: "Elegir un archivo .fig…",
      officeTitle: "Añadir una plantilla de PowerPoint",
      officeNote:
        "Se lee en {{device}}; nunca se sube. Se usan sus diseños de diapositiva, colores, fuentes y logotipos; la plantilla en sí se queda en el sistema de diseño.",
      chooseOffice: "Elegir un archivo .pptx o .potx…",
      assetsTitle: "Añadir fuentes, logotipos y recursos",
      chooseFile: "Elegir un archivo…",
      notesLabel: "¿Alguna otra nota?",
      notesPlaceholder:
        "p. ej., una paleta cálida y terrosa con esquinas redondeadas. La voz de marca es desenfadada pero profesional.",
      runtimeOlder:
        "Este runtime es más antiguo que la app y no puede configurar un sistema de diseño. Actualiza el runtime e inténtalo de nuevo."
    },
    templates: {
      fromScratch: "Desde cero",
      startWithout: "Empezar sin plantilla",
      choose: "¿Qué vas a crear?",
      hideFormats: "Ocultar los formatos",
      showFormats: "Mostrar los formatos",
      output: "Formato",
      startFrom: "Punto de partida",
      template: "Plantilla"
    },
    board: {
      label: "Todas las variantes",
      path: {
        label: "Dónde estás",
        back: "Mostrar la pizarra"
      },
      toolbar: "Pizarra",
      pages_one: "{{count}} página",
      pages_many: "{{count}} de páginas",
      pages_other: "{{count}} páginas",
      close: "Cerrar la pizarra (Esc)",
      missing_one: "{{count}} página ya no existe",
      missing_many: "{{count}} de páginas ya no existen",
      missing_other: "{{count}} páginas ya no existen",
      omitted_one: "{{count}} página más sin mostrar",
      omitted_many: "{{count}} de páginas más sin mostrar",
      omitted_other: "{{count}} páginas más sin mostrar",
      hide: "Ocultar de la pizarra",
      hidden_one: "Mostrar {{count}} página oculta",
      hidden_many: "Mostrar {{count}} de páginas ocultas",
      hidden_other: "Mostrar {{count}} páginas ocultas",
      retry: "Reintentar",
      failed: "No se pudo abrir la pizarra."
    },
    box: {
      padding: "Relleno",
      margin: "Margen",
      radius: "Radio de las esquinas",
      gap: "Espaciado",
      display: "Visualización",
      eachSide: "Ajustar cada lado de «{{name}}» por separado",
      top: "Arriba",
      right: "Derecha",
      bottom: "Abajo",
      left: "Izquierda"
    },
    presenter: {
      label: "Vista del presentador",
      toggle: "Vista del presentador: notas, siguiente diapositiva y tiempo",
      toggleText: "Presentador",
      position: "Diapositiva {{current}} de {{total}}",
      previous: "Diapositiva anterior (←)",
      next: "Diapositiva siguiente (→)",
      elapsed: "Tiempo transcurrido",
      resetTimer: "Reiniciar el temporizador",
      nextSlide: "Diapositiva siguiente",
      lastSlide: "Última diapositiva",
      notes: "Notas",
      noNotes: "No hay notas para esta diapositiva."
    },
    draft: {
      badge: "Redactando…",
      blocked: "Mokun todavía está escribiendo esta página."
    },
    website: {
      notWebsiteHint: "«{{url}}» no es una dirección web https.",
      notRead: "No se pudo leer el sitio web."
    },
    importNotes: {
      title: "Notas de importación de «{{name}}»",
      dismiss: "Descartar",
      line: "Se importó «{{name}}». {{notes}}"
    },
    versions: {
      loading: "Cargando versiones…",
      label: "Versiones",
      current: "Actual",
      show: "Mostrar",
      empty: "Aún no hay versiones anteriores; cada cambio de Mokun o tuyo guarda una.",
      createdHere: "creada aquí"
    }
  },
  fr: {
    common: {
      cancel: "Annuler",
      add: "Ajouter",
      restore: "Restaurer",
      sending: "Envoi…",
      designSystem: "Système de design",
      designSystems: "Systèmes de design",
      designs: "Designs",
      removeItem: "Retirer {{name}}",
      openItem: "Ouvrir {{name}}",
      itemActions: "Actions pour {{name}}",
      before: "Avant : {{label}}",
      whatShouldChange: "Que faut-il changer ici ?",
      repositoryLink: "Lien du dépôt",
      none: "Aucun"
    },
    menus: {
      compareWith: "Comparer avec…",
      secondVersion: "Deuxième version…",
      versionWaits: "Disponible quand Mokun aura terminé",
      cancelExport: "Annuler l’exportation",
      presentAll: "Présenter toutes les variantes",
      presentPage: "Présenter cette page",
      openBoard: "Ouvrir le tableau",
      blendWith: "Combiner avec…",
      device: {
        fit: "Ajuster à la fenêtre",
        phone: "Téléphone",
        tablet: "Tablette",
        desktop: "Ordinateur"
      },
      fit: "Ajuster",
      zoom: "Zoom",
      zoomFit: "Ajuster à la fenêtre",
      saveAsFile: "Enregistrer comme fichier",
      keepWorking: "Continuer dans Mokun",
      format: {
        png: "Image (PNG)",
        html: "Fichier HTML unique",
        zip: "Dossier en ZIP",
        pptx: "PowerPoint (modifiable)",
        pptxImage: "PowerPoint (images)",
        mp4: "Vidéo (MP4)",
        webm: "Vidéo (WebM)",
        wav: "Son (WAV)"
      },
      formatFor: {
        pdf: "pour imprimer ou envoyer",
        png: "en image",
        html: "s’ouvre dans tout navigateur",
        zip: "tous les fichiers, pour votre hébergeur web",
        pptx: "à modifier dans PowerPoint",
        pptxImage: "comme ici, non modifiable",
        mp4: "une vidéo lisible partout",
        gif: "une courte boucle pour messageries et sites",
        webm: "une petite vidéo pour les sites web",
        wav: "le son seul"
      },
      combine: {
        title: "Combiner ces deux pages ?",
        message:
          "Mokun crée une nouvelle page à partir de « {{a}} » et « {{b}} ». Les deux restent telles quelles.",
        confirm: "Combiner"
      },
      video: "Vidéo",
      length: "{{format}} · durée",
      auto: "Auto (durée propre de la page)",
      seconds_one: "{{count}} seconde",
      seconds_many: "{{count}} de secondes",
      seconds_other: "{{count}} secondes",
      overflow: {
        improve: "Améliorer",
        history: "Historique",
        addToLibrary: "Ajouter à vos systèmes de design"
      },
      jobsLabel: "Pour cette page"
    },
    chatHeader: {
      chats: "Chats",
      newChat: "Nouveau chat",
      projectMenu: "{{name}} : chats"
    },
    card: {
      loadingCover: "Chargement de la couverture"
    },
    canvas: {
      emptyTitle: "Pas encore de page",
      emptyText:
        "Décrivez dans le chat ce qu’il faut créer. La première page s’affiche ici dès qu’elle est écrite.",
      workingStep: "En cours : {{step}}",
      workingFirst: "Création de la première page"
    },
    chip: {
      remove: "Retirer"
    },
    comments: {
      detached: "n’est plus sur la page",
      pin: "Repère {{number}}",
      reopen: "Rouvrir le commentaire",
      resolve: "Résoudre le commentaire",
      remove: "Supprimer le commentaire",
      close: "Fermer les commentaires",
      tabsLabel: "État des commentaires",
      tabOpen: "Ouverts · {{count}}",
      tabDone: "Terminés · {{count}}",
      doneEmpty: "Rien de terminé pour l’instant",
      tipsTitle: "Travailler avec Mokun",
      tip1: "Cliquez sur un élément de l’aperçu",
      tip2: "Écrivez ce qui doit changer, ou posez simplement une question",
      tip3: "Mokun le modifie et répond ici",
      statusNote: "Note",
      statusSent: "Envoyé",
      statusWorking: "Mokun y travaille",
      statusResolved: "Terminé",
      askMokun: "Faire modifier par Mokun",
      giveNotes_one: "Confier {{count}} note à Mokun",
      giveNotes_many: "Confier {{count}} de notes à Mokun",
      giveNotes_other: "Confier {{count}} notes à Mokun",
      statusQueued: "En attente que Mokun termine"
    },
    composer: {
      creating: "Création…",
      createReturn: "Créer le design (Entrée)",
      pickTypeFirst: "Choisissez d’abord ce que vous créez",
      describeFirst: "Décrivez d’abord ce que vous voulez concevoir",
      newDesign: "Nouveau design",
      brief: "Brief de design",
      files: "Fichiers pour le brief",
      addFiles: "Joindre des captures d’écran ou des documents",
      create: "Créer le design",
      creatingStatus: "Création",
      dropHint: "Déposez des fichiers pour les envoyer avec le brief"
    },
    context: {
      systemHint: "Vos couleurs, typographies et composants",
      figma: "Fichier Figma",
      figmaHint: "Un fichier .fig, lu sur {{device}}",
      screenshot: "Capture d’écran",
      screenshotHint: "Un écran à reproduire ou à améliorer",
      codebase: "Base de code",
      codebaseHint: "Un dossier que Mokun peut lire sans jamais le modifier",
      githubHint: "Un dépôt ou un site web que Mokun récupère et se contente de lire",
      title: "Partir d’un contexte",
      text: "Les designs ancrés dans un vrai contexte sont plus réussis. Ajoutez-en, ou décrivez simplement ce que vous voulez.",
      linkRepo: "Lier un dépôt ou un site web",
      notSource: "« {{url}} » n’est ni un lien de dépôt ni une adresse web https.",
      fetching: "Récupération…"
    },
    alike: {
      scope: "Appliquer les modifications à",
      onlyThis: "Celui-ci seulement",
      all: "Les {{n}}",
      kept: "{{n}} réglés autrement, laissés tels quels"
    },
    edit: {
      loadingTokens: "Lecture des design tokens de la page…",
      partlySaved: "Une partie de la modification a été enregistrée. {{reason}}",
      stale:
        "La page a changé depuis que vous avez choisi cet élément. Choisissez-le de nouveau ou rechargez la page.",
      text: "Texte",
      background: "Arrière-plan",
      size: "Taille",
      fontSize: "Taille de police",
      fontWeight: "Graisse",
      alignment: "Alignement",
      alignLeft: "Aligner à gauche",
      centerTitle: "Centrer",
      alignRight: "Aligner à droite",
      noTokens:
        "Cette page n’a pas encore de couleurs ni de tailles à ajuster. Demandez à Mokun de les rendre réglables.",
      typeInPage: "Saisissez le texte directement dans la page.",
      sectionColor: "Couleur",
      weightBold: "Gras",
      sizeLess: "Plus petit",
      sizeMore: "Plus grand",
      colorTarget: "Quelle couleur",
      colorFromPage: "Couleur · de cette page",
      colorOwn: "Personnalisée…",
      showAllColors: "Afficher les {{count}} couleurs",
      showFewerColors: "Afficher moins de couleurs",
      scopeLabel: "Où la couleur s’applique",
      scopeHere: "Ici seulement",
      scopeEverywhere: "Partout",
      scopeHint: "Partout modifie la couleur « {{token}} » sur toute la page."
    },
    handoff: {
      title: "Le faire construire comme application",
      intro:
        "Choisissez le projet de code qui doit réaliser ce design. Mokun y place les designs, le système de design et un fichier HANDOFF.md.",
      empty: "Aucun projet de code récent pour l’instant.",
      chooseFolder: "Choisir un dossier…",
      chooseFolderDetail: "N’importe quel dossier, ou un nouveau",
      loading: "Recherche de vos projets de code…",
      preparing: "Préparation des fichiers dans {{name}}…",
      codeProjects: "Projets de code",
      recent: "Récents",
      openNow: "Ouvert actuellement · {{path}}",
      codeChooseFolder: "Choisissez un dossier de code pour l’application.",
      codeFolderMissing: "Ce dossier de code n’est plus disponible. Choisissez-en un autre.",
      codeFolderReserved:
        "Le dossier de données de Mokun n’est pas un projet de code. Choisissez un autre dossier.",
      recentsFailed: "Les projets de code récents n’ont pas pu être lus : {{reason}}"
    },
    history: {
      viewing: "Version antérieure affichée · {{when}}",
      backToCurrent: "Revenir à l’actuelle"
    },
    library: {
      label: "Votre bibliothèque",
      library: "Bibliothèque",
      templates: "Modèles",
      searchDesigns: "Rechercher des designs",
      sortDesigns: "Trier les designs",
      layout: "Disposition",
      grid: "Afficher en grille",
      list: "Afficher en liste",
      searchSystemsLabel: "Rechercher des systèmes de design",
      searchSystems: "Rechercher des systèmes",
      setUpSystem: "Configurer un système de design",
      firstTitle: "Lancez votre premier design",
      firstText:
        "Décrivez-le ci-dessus. L’aperçu se construit à côté du chat pendant que Mokun travaille.",
      noMatch: "Aucun design ne correspond à « {{query}} ».",
      noSystemsTitle: "Aucun système de design pour l’instant",
      noSystemsText:
        "Importez un dossier, un .zip ou un DESIGN.md pour que chaque design parte de votre marque.",
      noTemplatesTitle: "Aucun modèle dans cette version",
      noTemplatesText: "Les designs partent du type choisi ci-dessus.",
      templateType: "Type de modèle",
      all: "Tous",
      searchTemplates: "Rechercher des modèles",
      noTemplateMatch: "Aucun modèle ne correspond à « {{query}} »."
    },
    overview: {
      title: "Que créons-nous ?",
      subtitle:
        "Décrivez-le, choisissez un point de départ et regardez-le prendre forme à côté du chat.",
      briefPlaceholder:
        "Décrivez ce qu’il faut créer — par exemple, un pitch deck pour un nouveau produit, calme et assuré",
      noPack:
        "Le pack de design n’est pas installé dans cette version. Les designs démarrent sans modèles."
    },
    compare: {
      label: "Comparaison de deux versions",
      close: "Fermer",
      combine: "Combiner ces deux-là",
      continueWith: "Continuer avec celle-ci",
      switch: "Version affichée"
    },
    secondVersion: {
      title: "Deuxième version",
      question: "Qu’est-ce qui doit changer ?",
      layout: "Mise en page",
      colors: "Couleurs",
      type: "Typographie",
      free: "Surprenez-moi",
      own: "Avec vos mots (facultatif)",
      create: "Créer"
    },
    present: {
      label: "Présentation",
      end: "Terminer la présentation (Échap)",
      endText: "Terminer",
      previous: "Variante précédente (←)",
      next: "Variante suivante (→)"
    },
    bar: {
      compare: "Comparer",
      label: "Aperçu du design",
      pageMode: "Mode de la page",
      variant: "Variante : {{name}}",
      device: "Appareil : {{name}}",
      newVersion: "Nouvelle version prête · Voir",
      dismiss: "Ignorer",
      exporting: "Exportation",
      cancel: "Annuler",
      more: "Plus",
      menuVariants: "Variantes",
      menuDevice: "Appareil",
      zoomHelp: "Zoom · {{keys}} dans la page",
      noPage: "Disponible dès que la première page est prête",
      menuMore: "Plus d’actions",
      videoLength: "Durée de la vidéo",
      verbOn: "{{label}} (activé)",
      commentCount: "Commentaires ({{count}})"
    },
    frame: {
      loadTimeout: "La page n’a pas répondu. Rechargez-la pour réessayer.",
      pickCaption: "Cliquez sur un élément · Échap pour annuler"
    },
    pane: {
      cannotShow: "Impossible d’afficher la page",
      opening: "Ouverture de l’aperçu"
    },
    pagePanel: {
      label: "Panneau de la page",
      page: "Page",
      resize: "Redimensionner le panneau de la page",
      history: "Historique",
      systemNote: "Le système de design que suivra ce design à partir de sa prochaine modification",
      tabChange: "Modifier",
      tabs: "Onglets du panneau",
      look: "Apparence",
      allTokens: "Toutes les couleurs et tailles",
      change: "Changer…",
      tip: "Cliquez sur un élément de la page pour ne modifier que lui. Un double-clic modifie le texte.",
      pageCaption: "{{name}} · s’applique à toute la page",
      wholePage: "S’applique à toute la page",
      spacing: "Espacement",
      more: "Plus d’options",
      excerpt: "« {{text}} »",
      corners: "Coins",
      wholeStyle: "Style de toute la page"
    },
    project: {
      open: "Ouvrir",
      rename: "Renommer…",
      duplicate: "Dupliquer",
      delete: "Supprimer…",
      renameTitle: "Renommer le design",
      renameButton: "Renommer",
      nameLabel: "Nom du design",
      deleteTitle: "Supprimer « {{name}} » ?",
      deleteMessage:
        "Ses pages, chats et commentaires seront supprimés. Cette action est irréversible.",
      deleteButton: "Supprimer"
    },
    projects: {
      lastViewed: "Dernière consultation",
      lastEdited: "Dernière modification",
      name: "Nom",
      star: "Ajouter {{name}} aux favoris",
      unstar: "Retirer {{name}} des favoris"
    },
    select: {
      label: "Sélection : {{label}}",
      kindImage: "Image",
      kindVideo: "Vidéo",
      kindField: "Champ",
      kindButton: "Bouton",
      kindLink: "Lien",
      kindOther: "Élément",
      ask: "Demander dans le chat",
      collected_one: "{{count}} élément",
      collected_many: "{{count}} d’éléments",
      collected_other: "{{count}} éléments",
      collectedTitle: "Maj + clic ajoute ou retire des éléments",
      commentText: "Texte du commentaire",
      addToPageTitle: "Conserver avec les commentaires de cette page",
      addToMessage: "Ajouter au message",
      placeholder: "Que faut-il changer ?",
      suggestShorter: "Plus court",
      suggestShorterText: "Rendez-le plus court",
      suggestClearer: "Plus clair",
      suggestClearerText: "Rendez-le plus clair",
      note: "Garder comme note",
      askMokun: "Mokun : que faut-il changer ?",
      editTextHint: "Double-cliquez pour modifier le texte",
      askToChange: "Faire modifier par Mokun",
      askTitle: "L’envoyer à Mokun (Entrée)",
      noteSaved: "Note enregistrée. La page n’a pas encore changé.",
      noteClose: "Fermer",
      builtByScript: "Un script crée cet élément, seul Mokun peut donc le modifier."
    },
    setupRows: {
      needsDesktop: "Nécessite l’app de bureau."
    },
    element: {
      heading: "Titre",
      text: "Texte",
      button: "Bouton",
      image: "Image",
      link: "Lien web",
      element: "Élément"
    },
    drift: {
      badge: "Styles modifiés",
      title: "Le système de design a changé depuis la création de cette page.",
      components: "Composants : {{names}}",
      tokens: "Styles : {{names}}",
      update: "Mettre à jour les pages"
    },
    systemCard: {
      imported: "Importé",
      noneCaption: "Les couleurs et la typographie du modèle",
      removeTitle: "Retirer « {{name}} » ?",
      removeMessage:
        "Il quitte vos systèmes de design. Les designs qui l’utilisent déjà gardent leur propre copie.",
      removeButton: "Retirer",
      renameItem: "Renommer {{name}}",
      renameField: "Nom"
    },
    picker: {
      explainer:
        "Configurez un système de design pour que chaque projet parte de vos couleurs, typographies et composants.",
      importFolderTitle:
        "Un dossier contenant un DESIGN.md, des tokens ou des composants. Il reste disponible pour chaque nouveau design.",
      importing: "Importation…",
      importFolder: "Importer un dossier…",
      importFileTitle:
        "Un système de design en .zip, Markdown, .fig Figma ou modèle PowerPoint (.pptx, .potx). Il reste disponible pour chaque nouveau design.",
      importFile: "Importer un fichier…",
      current: "Système de design : {{name}}",
      choose: "Choisir un système de design",
      setUp: "Configurer un système de design…",
      filterLabel: "Filtrer les systèmes de design",
      filterPlaceholder: "Filtrer par nom, ambiance ou secteur",
      noMatch: "Aucun système de design ne correspond à « {{query}} »."
    },
    systemPreview: {
      previewOf: "Aperçu de {{name}}",
      designMdOf: "DESIGN.md de {{name}}"
    },
    setup: {
      back: "Retour",
      reading: "Lecture de vos sources…",
      readingWebsites: "Lecture de vos sources et sites web… cela peut prendre une minute",
      continue: "Passer à la génération",
      title: "Configurez votre système de design",
      subtitle: "Présentez votre entreprise à Mokun et joignez toutes vos ressources de design.",
      nameLabel: "Nom de l’entreprise ou du système de design",
      namePlaceholder: "p. ex. Mission Impastabowl",
      whatLabel: "De quoi il s’agit",
      optional: "(facultatif)",
      blurbPlaceholder:
        "p. ex. Restaurant de pâtes fast casual avec borne en magasin, application mobile et site web",
      examplesTitle: "Exemples de votre système de design et de vos produits",
      allOptional: "(tout est facultatif)",
      examplesHint:
        "Le plus utile : le code et les maquettes de votre système de design et de vos produits.",
      githubTitle: "Lier du code depuis GitHub",
      websiteTitle: "Lier un site web",
      websiteNote:
        "Mokun ouvre la page une fois et lit ses couleurs et sa typographie. Il ne modifie jamais le site.",
      computerTitle: "Lier du code depuis votre ordinateur",
      computerNote:
        "La base de code n’est pas envoyée en entier : Mokun ne lit que les fichiers nécessaires et ne les modifie jamais. Pour une grande base de code, choisissez un sous-dossier centré sur le frontend.",
      chooseFolder: "Choisir un dossier…",
      figTitle: "Ajouter un fichier .fig",
      figNote: "Lu sur {{device}} — jamais envoyé.",
      chooseFig: "Choisir un fichier .fig…",
      officeTitle: "Ajouter un modèle PowerPoint",
      officeNote:
        "Lu sur {{device}} — jamais envoyé. Ses mises en page de diapositives, couleurs, polices et logos sont repris ; le modèle lui-même reste dans le système de design.",
      chooseOffice: "Choisir un fichier .pptx ou .potx…",
      assetsTitle: "Ajouter polices, logos et ressources",
      chooseFile: "Choisir un fichier…",
      notesLabel: "D’autres remarques ?",
      notesPlaceholder:
        "p. ex. Une palette chaude et terreuse aux coins arrondis. Le ton de la marque est ludique mais professionnel.",
      runtimeOlder:
        "Ce runtime est plus ancien que l’app et ne peut pas configurer de système de design. Mettez le runtime à jour et réessayez."
    },
    templates: {
      fromScratch: "Partir de zéro",
      startWithout: "Commencer sans modèle",
      choose: "Que créez-vous ?",
      hideFormats: "Masquer les formats",
      showFormats: "Afficher les formats",
      output: "Format",
      startFrom: "Point de départ",
      template: "Modèle"
    },
    board: {
      label: "Toutes les variantes",
      path: {
        label: "Où vous êtes",
        back: "Afficher le tableau"
      },
      toolbar: "Tableau",
      pages_one: "{{count}} page",
      pages_many: "{{count}} de pages",
      pages_other: "{{count}} pages",
      close: "Fermer le tableau (Échap)",
      missing_one: "{{count}} page n’existe plus",
      missing_many: "{{count}} de pages n’existent plus",
      missing_other: "{{count}} pages n’existent plus",
      omitted_one: "{{count}} page de plus non affichée",
      omitted_many: "{{count}} de pages de plus non affichées",
      omitted_other: "{{count}} pages de plus non affichées",
      hide: "Masquer du tableau",
      hidden_one: "Afficher {{count}} page masquée",
      hidden_many: "Afficher {{count}} de pages masquées",
      hidden_other: "Afficher {{count}} pages masquées",
      retry: "Réessayer",
      failed: "Impossible d’ouvrir le tableau."
    },
    box: {
      padding: "Marge intérieure",
      margin: "Marge extérieure",
      radius: "Rayon des coins",
      gap: "Espacement",
      display: "Affichage",
      eachSide: "Régler séparément chaque côté de « {{name}} »",
      top: "Haut",
      right: "Droite",
      bottom: "Bas",
      left: "Gauche"
    },
    presenter: {
      label: "Vue présentateur",
      toggle: "Vue présentateur : notes, diapositive suivante et chronomètre",
      toggleText: "Présentateur",
      position: "Diapositive {{current}} sur {{total}}",
      previous: "Diapositive précédente (←)",
      next: "Diapositive suivante (→)",
      elapsed: "Temps écoulé",
      resetTimer: "Réinitialiser le minuteur",
      nextSlide: "Diapositive suivante",
      lastSlide: "Dernière diapositive",
      notes: "Notes",
      noNotes: "Aucune note pour cette diapositive."
    },
    draft: {
      badge: "Rédaction…",
      blocked: "Mokun écrit encore cette page."
    },
    website: {
      notWebsiteHint: "« {{url}} » n’est pas une adresse web https.",
      notRead: "Le site web n’a pas pu être lu."
    },
    importNotes: {
      title: "Remarques sur l’import de « {{name}} »",
      dismiss: "Fermer",
      line: "« {{name}} » a été importé. {{notes}}"
    },
    versions: {
      loading: "Chargement des versions…",
      label: "Versions",
      current: "Actuelle",
      show: "Afficher",
      empty:
        "Aucune version antérieure pour l’instant — chaque modification, par Mokun ou par vous, en conserve une.",
      createdHere: "créée ici"
    }
  },
  "zh-Hans": {
    common: {
      cancel: "取消",
      add: "添加",
      restore: "恢复",
      sending: "正在发送…",
      designSystem: "设计系统",
      designSystems: "设计系统",
      designs: "设计",
      removeItem: "移除 {{name}}",
      openItem: "打开 {{name}}",
      itemActions: "{{name}} 的操作",
      before: "之前：{{label}}",
      whatShouldChange: "这里需要改什么？",
      repositoryLink: "仓库链接",
      none: "无"
    },
    menus: {
      compareWith: "与…比较",
      secondVersion: "第二个版本…",
      versionWaits: "Mokun 完成后可用",
      cancelExport: "取消导出",
      presentAll: "演示全部变体",
      presentPage: "演示此页面",
      openBoard: "打开白板",
      blendWith: "与…组合",
      device: {
        fit: "适应窗口",
        phone: "手机",
        tablet: "平板",
        desktop: "桌面"
      },
      fit: "适应窗口",
      zoom: "缩放",
      zoomFit: "缩放以适应窗口",
      saveAsFile: "存为文件",
      keepWorking: "在 Mokun 中继续工作",
      format: {
        png: "图片（PNG）",
        html: "单个 HTML 文件",
        zip: "文件夹（ZIP）",
        pptx: "PowerPoint（可编辑）",
        pptxImage: "PowerPoint（图片）",
        mp4: "视频（MP4）",
        webm: "视频（WebM）",
        wav: "声音（WAV）"
      },
      formatFor: {
        pdf: "用于打印或发送",
        png: "存为图片",
        html: "任何浏览器都能打开",
        zip: "全部文件，例如上传到网站主机",
        pptx: "可在 PowerPoint 中继续编辑",
        pptxImage: "外观一致，不可编辑",
        mp4: "随处可播放的视频",
        gif: "适合聊天和网站的短循环",
        webm: "适合网站的小视频",
        wav: "仅声音"
      },
      combine: {
        title: "组合这两个页面？",
        message: "Mokun 会用“{{a}}”和“{{b}}”生成一个新页面，两个原页面保持不变。",
        confirm: "组合"
      },
      video: "视频",
      length: "{{format}} · 时长",
      auto: "自动（页面自身时长）",
      seconds_other: "{{count}} 秒",
      overflow: {
        improve: "改进",
        history: "历史记录",
        addToLibrary: "添加到你的设计系统"
      },
      jobsLabel: "针对此页面"
    },
    chatHeader: {
      chats: "聊天",
      newChat: "新建聊天",
      projectMenu: "{{name}}：聊天"
    },
    card: {
      loadingCover: "正在加载封面"
    },
    canvas: {
      emptyTitle: "还没有页面",
      emptyText: "在聊天中描述要做什么。第一页写好后会立即显示在这里。",
      workingStep: "正在处理：{{step}}",
      workingFirst: "正在制作第一页"
    },
    chip: {
      remove: "移除"
    },
    comments: {
      detached: "已不在页面上",
      pin: "标记 {{number}}",
      reopen: "重新打开评论",
      resolve: "解决评论",
      remove: "删除评论",
      close: "关闭评论",
      tabsLabel: "评论状态",
      tabOpen: "未解决 · {{count}}",
      tabDone: "已完成 · {{count}}",
      doneEmpty: "还没有已完成的评论",
      tipsTitle: "如何使用 Mokun",
      tip1: "在预览中点击一个元素",
      tip2: "写下要改什么，或者直接提问",
      tip3: "Mokun 修改后会在这里回复",
      statusNote: "备注",
      statusSent: "已发送",
      statusWorking: "Mokun 正在处理此项",
      statusResolved: "已完成",
      askMokun: "让 Mokun 修改",
      giveNotes_other: "把 {{count}} 条备注交给 Mokun",
      statusQueued: "等待 Mokun 完成"
    },
    composer: {
      creating: "正在创建…",
      createReturn: "创建设计（Enter）",
      pickTypeFirst: "请先选择要制作的类型",
      describeFirst: "先描述要设计的内容",
      newDesign: "新建设计",
      brief: "设计需求",
      files: "设计需求所需文件",
      addFiles: "附加截图或文档",
      create: "创建设计",
      creatingStatus: "正在创建",
      dropHint: "拖放文件即可随设计需求一起发送"
    },
    context: {
      systemHint: "你的颜色、字体和组件",
      figma: "Figma 文件",
      figmaHint: "在{{device}}读取的 .fig 文件",
      screenshot: "截图",
      screenshotHint: "要还原或改进的界面",
      codebase: "代码库",
      codebaseHint: "Mokun 可读取但绝不修改的文件夹",
      githubHint: "Mokun 获取且只读的仓库或网站",
      title: "从上下文开始",
      text: "基于真实上下文的设计效果更好。添加一些上下文，或直接描述你想要的。",
      linkRepo: "关联仓库或网站",
      notSource: "“{{url}}”既不是仓库链接，也不是 https 网址。",
      fetching: "正在获取…"
    },
    alike: {
      scope: "更改应用于",
      onlyThis: "仅此一个",
      all: "全部 {{n}} 个",
      kept: "{{n}} 个另有设置，保持不变"
    },
    edit: {
      loadingTokens: "正在读取页面的设计令牌…",
      partlySaved: "更改已部分保存。{{reason}}",
      stale: "自你选择该元素后页面已更改。请重新选择，或重新加载页面。",
      text: "文本",
      background: "背景",
      size: "大小",
      fontSize: "字号",
      fontWeight: "字重",
      alignment: "对齐",
      alignLeft: "左对齐",
      centerTitle: "居中",
      alignRight: "右对齐",
      noTokens: "此页面还没有可微调的颜色或尺寸。请让 Mokun 将它们设为可调。",
      typeInPage: "直接在页面中输入文字。",
      sectionColor: "颜色",
      weightBold: "粗体",
      sizeLess: "减小",
      sizeMore: "增大",
      colorTarget: "哪种颜色",
      colorFromPage: "颜色 · 来自此页面",
      colorOwn: "自定义…",
      showAllColors: "显示全部 {{count}} 种颜色",
      showFewerColors: "显示较少颜色",
      scopeLabel: "颜色的应用范围",
      scopeHere: "仅此处",
      scopeEverywhere: "全部",
      scopeHint: "“全部”会更改整个页面的“{{token}}”颜色。"
    },
    handoff: {
      title: "让它构建成应用",
      intro: "选择要实现此设计的代码项目。Mokun 会将设计、设计系统和一个 HANDOFF.md 放入其中。",
      empty: "还没有最近的代码项目。",
      chooseFolder: "选择文件夹…",
      chooseFolderDetail: "任意文件夹或新文件夹",
      loading: "正在查找你的代码项目…",
      preparing: "正在 {{name}} 中准备文件…",
      codeProjects: "代码项目",
      recent: "最近",
      openNow: "当前打开 · {{path}}",
      codeChooseFolder: "请为应用选择一个代码文件夹。",
      codeFolderMissing: "该代码文件夹已不可用，请另选一个。",
      codeFolderReserved: "Mokun 自己的数据文件夹不是代码项目，请另选一个文件夹。",
      recentsFailed: "无法读取最近的代码项目：{{reason}}"
    },
    history: {
      viewing: "正在查看较早版本 · {{when}}",
      backToCurrent: "返回当前版本"
    },
    library: {
      label: "你的资料库",
      library: "资料库",
      templates: "模板",
      searchDesigns: "搜索设计",
      sortDesigns: "排序设计",
      layout: "布局",
      grid: "以网格显示",
      list: "以列表显示",
      searchSystemsLabel: "搜索设计系统",
      searchSystems: "搜索系统",
      setUpSystem: "配置设计系统",
      firstTitle: "开始你的第一个设计",
      firstText: "在上方描述它。Mokun 工作时，预览会在聊天旁逐步生成。",
      noMatch: "没有与“{{query}}”匹配的设计。",
      noSystemsTitle: "还没有设计系统",
      noSystemsText: "导入文件夹、.zip 或 DESIGN.md，让每个设计都从你的品牌出发。",
      noTemplatesTitle: "此版本中没有模板",
      noTemplatesText: "设计将从你在上方选择的类型开始。",
      templateType: "模板类型",
      all: "全部",
      searchTemplates: "搜索模板",
      noTemplateMatch: "没有与“{{query}}”匹配的模板。"
    },
    overview: {
      title: "我们要创建什么？",
      subtitle: "描述它，选一个起点，看它在聊天旁成形。",
      briefPlaceholder: "描述要做的东西——例如，为新产品做一份沉稳自信的路演演示文稿",
      noPack: "此版本未安装设计包。设计将不使用模板开始。"
    },
    compare: {
      label: "比较两个版本",
      close: "关闭",
      combine: "组合这两个",
      continueWith: "用这个继续",
      switch: "显示的版本"
    },
    secondVersion: {
      title: "第二个版本",
      question: "哪里应该不同？",
      layout: "版式",
      colors: "配色",
      type: "字体",
      free: "自由发挥",
      own: "用你自己的话说（可选）",
      create: "创建"
    },
    present: {
      label: "正在演示",
      end: "结束演示（Esc）",
      endText: "结束",
      previous: "上一个变体（←）",
      next: "下一个变体（→）"
    },
    bar: {
      compare: "比较",
      label: "设计预览",
      pageMode: "页面模式",
      variant: "变体：{{name}}",
      device: "设备：{{name}}",
      newVersion: "新版本已就绪 · 查看",
      dismiss: "关闭",
      exporting: "正在导出",
      cancel: "取消",
      more: "更多",
      menuVariants: "变体",
      menuDevice: "设备",
      zoomHelp: "缩放 · 在页面中按 {{keys}}",
      noPage: "首个页面生成后即可使用",
      menuMore: "更多操作",
      videoLength: "视频时长",
      verbOn: "{{label}}（已开启）",
      commentCount: "评论（{{count}}）"
    },
    frame: {
      loadTimeout: "页面没有响应。请重新加载后重试。",
      pickCaption: "点击一个元素 · 按 Esc 取消"
    },
    pane: {
      cannotShow: "无法显示该页面",
      opening: "正在打开预览"
    },
    pagePanel: {
      label: "页面面板",
      page: "页面",
      resize: "调整页面面板大小",
      history: "历史记录",
      systemNote: "此设计从下一次更改起遵循的设计系统",
      tabChange: "更改",
      tabs: "面板标签页",
      look: "外观",
      allTokens: "所有颜色和尺寸",
      change: "更换…",
      tip: "点击页面上的内容，只改动它。双击可编辑文字。",
      pageCaption: "{{name}} · 应用于整个页面",
      wholePage: "应用于整个页面",
      spacing: "间距",
      more: "更多选项",
      excerpt: "“{{text}}”",
      corners: "圆角",
      wholeStyle: "整页样式"
    },
    project: {
      open: "打开",
      rename: "重命名…",
      duplicate: "创建副本",
      delete: "删除…",
      renameTitle: "重命名设计",
      renameButton: "重命名",
      nameLabel: "设计名称",
      deleteTitle: "删除“{{name}}”？",
      deleteMessage: "其页面、聊天和评论将被删除。此操作无法撤销。",
      deleteButton: "删除"
    },
    projects: {
      lastViewed: "最近查看",
      lastEdited: "最近编辑",
      name: "名称",
      star: "为 {{name}} 加星标",
      unstar: "取消 {{name}} 的星标"
    },
    select: {
      label: "已选择：{{label}}",
      kindImage: "图片",
      kindVideo: "视频",
      kindField: "输入框",
      kindButton: "按钮",
      kindLink: "链接",
      kindOther: "元素",
      ask: "在聊天中提问",
      collected_other: "{{count}} 个元素",
      collectedTitle: "按住 Shift 点击可添加或移除元素",
      commentText: "评论内容",
      addToPageTitle: "与此页面的评论放在一起",
      addToMessage: "添加到消息",
      placeholder: "想改成什么样？",
      suggestShorter: "更短",
      suggestShorterText: "请改得更短",
      suggestClearer: "更清晰",
      suggestClearerText: "请改得更清晰",
      note: "存为备注",
      askMokun: "Mokun：要改什么？",
      editTextHint: "双击可编辑文字",
      askToChange: "让 Mokun 修改",
      askTitle: "发送给 Mokun（Enter）",
      noteSaved: "备注已保存。页面尚未发生任何更改。",
      noteClose: "关闭",
      builtByScript: "此元素由脚本生成，只有 Mokun 能修改它。"
    },
    setupRows: {
      needsDesktop: "需要桌面应用。"
    },
    element: {
      heading: "标题",
      text: "文本",
      button: "按钮",
      image: "图片",
      link: "网页链接",
      element: "元素"
    },
    drift: {
      badge: "样式已更改",
      title: "创建此页面后，设计系统已发生变化。",
      components: "组件：{{names}}",
      tokens: "样式：{{names}}",
      update: "更新页面"
    },
    systemCard: {
      imported: "已导入",
      noneCaption: "模板自身的颜色和字体",
      removeTitle: "移除“{{name}}”？",
      removeMessage: "它会从你的设计系统中移除。已在使用它的设计会保留各自的副本。",
      removeButton: "移除",
      renameItem: "重命名 {{name}}",
      renameField: "名称"
    },
    picker: {
      explainer: "设置设计系统，让每个项目都从你的颜色、字体和组件开始。",
      importFolderTitle: "包含 DESIGN.md、令牌或组件的文件夹。它会保留在这里，供每个新设计使用。",
      importing: "正在导入…",
      importFolder: "导入文件夹…",
      importFileTitle:
        "以 .zip、Markdown、Figma .fig 或 PowerPoint 模板（.pptx、.potx）形式提供的设计系统。它会保留在这里，供每个新设计使用。",
      importFile: "导入文件…",
      current: "设计系统：{{name}}",
      choose: "选择设计系统",
      setUp: "配置设计系统…",
      filterLabel: "筛选设计系统",
      filterPlaceholder: "按名称、风格或领域筛选",
      noMatch: "没有与“{{query}}”匹配的设计系统。"
    },
    systemPreview: {
      previewOf: "{{name}} 的预览",
      designMdOf: "{{name}} 的 DESIGN.md"
    },
    setup: {
      back: "返回",
      reading: "正在读取你的资料…",
      readingWebsites: "正在读取你的资料和网站…可能需要一分钟",
      continue: "继续生成",
      title: "配置你的设计系统",
      subtitle: "向 Mokun 介绍你的公司，并附上你已有的任何设计资源。",
      nameLabel: "公司或设计系统名称",
      namePlaceholder: "例如 Mission Impastabowl",
      whatLabel: "它是什么",
      optional: "（可选）",
      blurbPlaceholder: "例如：主打意面的快餐式休闲餐厅，有店内自助点餐机、移动应用和网站",
      examplesTitle: "你的设计系统和产品的示例",
      allOptional: "（均为可选）",
      examplesHint: "效果最好的是：你的设计系统和产品的代码与设计稿。",
      githubTitle: "从 GitHub 关联代码",
      websiteTitle: "关联网站",
      websiteNote: "Mokun 会打开该页面一次，读取其颜色和字体，不会修改网站。",
      computerTitle: "从你的电脑关联代码",
      computerNote:
        "不会上传整个代码库：Mokun 只读取需要的文件，且绝不修改。代码库较大时，请选择侧重前端的子文件夹。",
      chooseFolder: "选择文件夹…",
      figTitle: "添加 .fig 文件",
      figNote: "在{{device}}读取——绝不上传。",
      chooseFig: "选择 .fig 文件…",
      officeTitle: "添加 PowerPoint 模板",
      officeNote:
        "在{{device}}读取——绝不上传。会采用其幻灯片版式、颜色、字体和徽标；模板本身保留在设计系统中。",
      chooseOffice: "选择 .pptx 或 .potx 文件…",
      assetsTitle: "添加字体、标志和素材",
      chooseFile: "选择文件…",
      notesLabel: "还有其他说明吗？",
      notesPlaceholder: "例如：温暖的大地色调，圆角。品牌语气活泼而专业。",
      runtimeOlder: "此运行时比应用旧，无法设置设计系统。请更新运行时后重试。"
    },
    templates: {
      fromScratch: "从零开始",
      startWithout: "不使用模板开始",
      choose: "你要制作什么？",
      hideFormats: "隐藏格式",
      showFormats: "显示格式",
      output: "格式",
      startFrom: "起点",
      template: "模板"
    },
    board: {
      label: "所有变体",
      path: {
        label: "当前位置",
        back: "显示白板"
      },
      toolbar: "白板",
      pages_other: "{{count}} 个页面",
      close: "关闭白板（Esc）",
      missing_other: "{{count}} 个页面已不存在",
      omitted_other: "另有 {{count}} 个页面未显示",
      hide: "从白板中隐藏",
      hidden_other: "显示 {{count}} 个已隐藏的页面",
      retry: "重试",
      failed: "无法打开白板。"
    },
    box: {
      padding: "内边距",
      margin: "外边距",
      radius: "圆角半径",
      gap: "间距",
      display: "显示方式",
      eachSide: "分别设置“{{name}}”的每一边",
      top: "上",
      right: "右",
      bottom: "下",
      left: "左"
    },
    presenter: {
      label: "演讲者视图",
      toggle: "演讲者视图：备注、下一张幻灯片和计时",
      toggleText: "演讲者",
      position: "第 {{current}} 张，共 {{total}} 张",
      previous: "上一张幻灯片（←）",
      next: "下一张幻灯片（→）",
      elapsed: "已用时间",
      resetTimer: "重置计时器",
      nextSlide: "下一张幻灯片",
      lastSlide: "最后一张幻灯片",
      notes: "备注",
      noNotes: "这张幻灯片没有备注。"
    },
    draft: {
      badge: "正在起草…",
      blocked: "Mokun 仍在编写此页面。"
    },
    website: {
      notWebsiteHint: "“{{url}}”不是 https 网址。",
      notRead: "无法读取该网站。"
    },
    importNotes: {
      title: "“{{name}}”的导入说明",
      dismiss: "关闭",
      line: "已导入“{{name}}”。{{notes}}"
    },
    versions: {
      loading: "正在加载版本…",
      label: "版本",
      current: "当前",
      show: "显示",
      empty: "还没有较早版本——Mokun 或你的每次更改都会保留一个。",
      createdHere: "在此创建"
    }
  },
  ja: {
    common: {
      cancel: "キャンセル",
      add: "追加",
      restore: "復元",
      sending: "送信中…",
      designSystem: "デザインシステム",
      designSystems: "デザインシステム",
      designs: "デザイン",
      removeItem: "{{name}} を削除",
      openItem: "{{name}} を開く",
      itemActions: "{{name}} のアクション",
      before: "変更前：{{label}}",
      whatShouldChange: "ここで何を変えますか？",
      repositoryLink: "リポジトリのリンク",
      none: "なし"
    },
    menus: {
      compareWith: "比較する相手…",
      secondVersion: "別バージョン…",
      versionWaits: "Mokun の作業が終わると使えます",
      cancelExport: "書き出しをキャンセル",
      presentAll: "すべてのバリエーションをプレゼン",
      presentPage: "このページをプレゼン",
      openBoard: "ボードを開く",
      blendWith: "組み合わせる相手…",
      device: {
        fit: "ウインドウに合わせる",
        phone: "スマートフォン",
        tablet: "タブレット",
        desktop: "デスクトップ"
      },
      fit: "全体表示",
      zoom: "ズーム",
      zoomFit: "全体を表示",
      saveAsFile: "ファイルとして保存",
      keepWorking: "Mokun で作業を続ける",
      format: {
        png: "画像（PNG）",
        html: "単一の HTML ファイル",
        zip: "フォルダ（ZIP）",
        pptx: "PowerPoint（編集可能）",
        pptxImage: "PowerPoint（画像）",
        mp4: "ビデオ（MP4）",
        webm: "ビデオ（WebM）",
        wav: "音声（WAV）"
      },
      formatFor: {
        pdf: "印刷や送付に",
        png: "画像として",
        html: "どのブラウザでも開けます",
        zip: "全ファイル（Web ホスティング用など）",
        pptx: "PowerPoint で編集できます",
        pptxImage: "見た目はそのまま、編集は不可",
        mp4: "どこでも再生できる動画",
        gif: "チャットや Web 向けの短いループ",
        webm: "Web サイト向けの軽い動画",
        wav: "音声のみ"
      },
      combine: {
        title: "この 2 つのページを組み合わせますか？",
        message:
          "Mokun が「{{a}}」と「{{b}}」から新しいページを作ります。元の 2 つはそのまま残ります。",
        confirm: "組み合わせる"
      },
      video: "ビデオ",
      length: "{{format}} · 長さ",
      auto: "自動（ページ本来の長さ）",
      seconds_other: "{{count}} 秒",
      overflow: {
        improve: "改善",
        history: "履歴",
        addToLibrary: "デザインシステムに追加"
      },
      jobsLabel: "このページに対して"
    },
    chatHeader: {
      chats: "チャット",
      newChat: "新規チャット",
      projectMenu: "{{name}}：チャット"
    },
    card: {
      loadingCover: "カバーを読み込み中"
    },
    canvas: {
      emptyTitle: "まだページがありません",
      emptyText:
        "作りたいものをチャットで説明してください。最初のページが書き上がるとすぐにここに表示されます。",
      workingStep: "作業中：{{step}}",
      workingFirst: "最初のページを作成中"
    },
    chip: {
      remove: "削除"
    },
    comments: {
      detached: "ページ上にありません",
      pin: "ピン {{number}}",
      reopen: "コメントを再開",
      resolve: "コメントを解決",
      remove: "コメントを削除",
      close: "コメントを閉じる",
      tabsLabel: "コメントの状態",
      tabOpen: "未解決 · {{count}}",
      tabDone: "完了 · {{count}}",
      doneEmpty: "完了したものはまだありません",
      tipsTitle: "Mokun の使い方",
      tip1: "プレビューの要素をクリックします",
      tip2: "変えたいことを書くか、そのまま質問します",
      tip3: "Mokun が変更して、ここで答えます",
      statusNote: "メモ",
      statusSent: "送信済み",
      statusWorking: "Mokun が対応中",
      statusResolved: "完了",
      askMokun: "Mokun に変更を依頼",
      giveNotes_other: "{{count}} 件のメモを Mokun に渡す",
      statusQueued: "Mokun の作業完了を待っています"
    },
    composer: {
      creating: "作成中…",
      createReturn: "デザインを作成（Enter）",
      pickTypeFirst: "まず作るものを選んでください",
      describeFirst: "まず何をデザインするか説明してください",
      newDesign: "新しいデザイン",
      brief: "デザインの依頼内容",
      files: "依頼内容用のファイル",
      addFiles: "スクリーンショットやドキュメントを添付",
      create: "デザインを作成",
      creatingStatus: "作成中",
      dropHint: "ファイルをドロップすると依頼内容と一緒に送れます"
    },
    context: {
      systemHint: "自分の配色、書体、コンポーネント",
      figma: "Figma ファイル",
      figmaHint: "{{device}}で読み込む .fig ファイル",
      screenshot: "スクリーンショット",
      screenshotHint: "再現・改善したい画面",
      codebase: "コードベース",
      codebaseHint: "Mokun が読み取るだけで変更しないフォルダ",
      githubHint: "Mokun が取得して読み取るだけのリポジトリまたは Web サイト",
      title: "コンテキストから始める",
      text: "実際のコンテキストに基づいたデザインは仕上がりが良くなります。何か追加するか、欲しいものを説明するだけでも構いません。",
      linkRepo: "リポジトリまたは Web サイトをリンク",
      notSource: "「{{url}}」はリポジトリのリンクでも https の Web アドレスでもありません。",
      fetching: "取得中…"
    },
    alike: {
      scope: "変更の適用先",
      onlyThis: "これだけ",
      all: "すべて（{{n}}）",
      kept: "{{n}} 件は個別の設定があるためそのまま"
    },
    edit: {
      loadingTokens: "ページのデザイントークンを読み込み中…",
      partlySaved: "変更の一部のみ保存されました。{{reason}}",
      stale:
        "この要素を選択した後にページが変更されました。もう一度選択するか、ページを再読み込みしてください。",
      text: "テキスト",
      background: "背景",
      size: "サイズ",
      fontSize: "フォントサイズ",
      fontWeight: "フォントの太さ",
      alignment: "配置",
      alignLeft: "左揃え",
      centerTitle: "中央揃え",
      alignRight: "右揃え",
      noTokens:
        "このページにはまだ微調整できる色やサイズがありません。調整できるようにするよう Mokun に依頼してください。",
      typeInPage: "テキストはページ内で直接入力します。",
      sectionColor: "カラー",
      weightBold: "太字",
      sizeLess: "小さくする",
      sizeMore: "大きくする",
      colorTarget: "対象のカラー",
      colorFromPage: "カラー · このページから",
      colorOwn: "カスタム…",
      showAllColors: "{{count}} 色をすべて表示",
      showFewerColors: "表示する色を減らす",
      scopeLabel: "カラーの適用範囲",
      scopeHere: "ここだけ",
      scopeEverywhere: "すべて",
      scopeHint: "「すべて」を選ぶと、ページ全体の「{{token}}」が変わります。"
    },
    handoff: {
      title: "アプリとして作ってもらう",
      intro:
        "このデザインを実装するコードプロジェクトを選んでください。Mokun がデザイン、デザインシステム、HANDOFF.md をそこに配置します。",
      empty: "最近のコードプロジェクトはまだありません。",
      chooseFolder: "フォルダを選択…",
      chooseFolderDetail: "任意のフォルダ、または新規フォルダ",
      loading: "コードプロジェクトを検索中…",
      preparing: "{{name}} にファイルを準備中…",
      codeProjects: "コードプロジェクト",
      recent: "最近使った項目",
      openNow: "現在開いています · {{path}}",
      codeChooseFolder: "アプリ用のコードフォルダを選んでください。",
      codeFolderMissing:
        "そのコードフォルダは使用できなくなりました。別のフォルダを選んでください。",
      codeFolderReserved:
        "Mokun 自身のデータフォルダはコードプロジェクトではありません。別のフォルダを選んでください。",
      recentsFailed: "最近のコードプロジェクトを読み込めませんでした：{{reason}}"
    },
    history: {
      viewing: "以前のバージョンを表示中 · {{when}}",
      backToCurrent: "現在のバージョンに戻る"
    },
    library: {
      label: "自分のライブラリ",
      library: "ライブラリ",
      templates: "テンプレート",
      searchDesigns: "デザインを検索",
      sortDesigns: "デザインを並べ替え",
      layout: "レイアウト",
      grid: "グリッドで表示",
      list: "リストで表示",
      searchSystemsLabel: "デザインシステムを検索",
      searchSystems: "システムを検索",
      setUpSystem: "デザインシステムを設定",
      firstTitle: "最初のデザインを始めましょう",
      firstText:
        "上で説明してください。Mokun の作業に合わせて、チャットの横にプレビューが組み上がります。",
      noMatch: "「{{query}}」に一致するデザインはありません。",
      noSystemsTitle: "デザインシステムはまだありません",
      noSystemsText:
        "フォルダ、.zip、または DESIGN.md を読み込むと、すべてのデザインを自分のブランドから始められます。",
      noTemplatesTitle: "このビルドにはテンプレートがありません",
      noTemplatesText: "デザインは上で選んだ種類から始まります。",
      templateType: "テンプレートの種類",
      all: "すべて",
      searchTemplates: "テンプレートを検索",
      noTemplateMatch: "「{{query}}」に一致するテンプレートはありません。"
    },
    overview: {
      title: "何を作りましょうか？",
      subtitle: "説明して出発点を選べば、チャットの横で形になっていく様子を確認できます。",
      briefPlaceholder:
        "作りたいものを説明してください。例：新製品のピッチデッキ、落ち着いて自信のある雰囲気で",
      noPack:
        "このビルドにはデザインパックがインストールされていません。デザインはテンプレートなしで始まります。"
    },
    compare: {
      label: "2 つのバージョンの比較",
      close: "閉じる",
      combine: "この 2 つを組み合わせる",
      continueWith: "こちらで続ける",
      switch: "表示中のバージョン"
    },
    secondVersion: {
      title: "別バージョン",
      question: "何を変えますか？",
      layout: "レイアウト",
      colors: "色",
      type: "文字",
      free: "おまかせ",
      own: "自分の言葉で（任意）",
      create: "作成"
    },
    present: {
      label: "プレゼンテーション中",
      end: "プレゼンテーションを終了（Esc）",
      endText: "終了",
      previous: "前のバリエーション（←）",
      next: "次のバリエーション（→）"
    },
    bar: {
      compare: "比較",
      label: "デザインのプレビュー",
      pageMode: "ページのモード",
      variant: "バリエーション：{{name}}",
      device: "デバイス：{{name}}",
      newVersion: "新しいバージョンがあります · 表示",
      dismiss: "閉じる",
      exporting: "書き出し中",
      cancel: "キャンセル",
      more: "その他",
      menuVariants: "バリエーション",
      menuDevice: "デバイス",
      zoomHelp: "ズーム · ページ内で {{keys}}",
      noPage: "最初のページが作成されると使えます",
      menuMore: "その他のアクション",
      videoLength: "ビデオの長さ",
      verbOn: "{{label}}（オン）",
      commentCount: "コメント（{{count}}）"
    },
    frame: {
      loadTimeout: "ページが応答しませんでした。再読み込みしてもう一度お試しください。",
      pickCaption: "要素をクリック · Esc でキャンセル"
    },
    pane: {
      cannotShow: "ページを表示できません",
      opening: "プレビューを開いています"
    },
    pagePanel: {
      label: "ページパネル",
      page: "ページ",
      resize: "ページパネルのサイズを変更",
      history: "履歴",
      systemNote: "次の変更からこのデザインが従うデザインシステム",
      tabChange: "変更",
      tabs: "パネルのタブ",
      look: "見た目",
      allTokens: "すべての色とサイズ",
      change: "変更…",
      tip: "ページ上の要素をクリックすると、その要素だけを変更できます。ダブルクリックでテキストを編集します。",
      pageCaption: "{{name}} · ページ全体に適用",
      wholePage: "ページ全体に適用",
      spacing: "余白",
      more: "その他のオプション",
      excerpt: "「{{text}}」",
      corners: "角",
      wholeStyle: "ページ全体のスタイル"
    },
    project: {
      open: "開く",
      rename: "名前を変更…",
      duplicate: "複製",
      delete: "削除…",
      renameTitle: "デザインの名前を変更",
      renameButton: "名前を変更",
      nameLabel: "デザイン名",
      deleteTitle: "「{{name}}」を削除しますか？",
      deleteMessage: "ページ、チャット、コメントが削除されます。この操作は取り消せません。",
      deleteButton: "削除"
    },
    projects: {
      lastViewed: "最終閲覧日",
      lastEdited: "最終編集日",
      name: "名前",
      star: "{{name}} にスターを付ける",
      unstar: "{{name}} のスターを外す"
    },
    select: {
      label: "選択中：{{label}}",
      kindImage: "画像",
      kindVideo: "ビデオ",
      kindField: "入力欄",
      kindButton: "ボタン",
      kindLink: "リンク",
      kindOther: "要素",
      ask: "チャットで質問",
      collected_other: "{{count}} 個の要素",
      collectedTitle: "Shift キーを押しながらクリックすると要素を追加・解除できます",
      commentText: "コメント本文",
      addToPageTitle: "このページのコメントと一緒に保管",
      addToMessage: "メッセージに追加",
      placeholder: "どこを変えたいですか？",
      suggestShorter: "短く",
      suggestShorterText: "もっと短くしてください",
      suggestClearer: "分かりやすく",
      suggestClearerText: "もっと分かりやすくしてください",
      note: "メモとして保存",
      askMokun: "Mokun：何を変えますか？",
      editTextHint: "ダブルクリックでテキストを編集",
      askToChange: "Mokun に変更を依頼",
      askTitle: "Mokun に送る（Enter）",
      noteSaved: "メモを保存しました。ページはまだ何も変わっていません。",
      noteClose: "閉じる",
      builtByScript: "この要素はスクリプトが生成するため、変更できるのは Mokun だけです。"
    },
    setupRows: {
      needsDesktop: "デスクトップアプリが必要です。"
    },
    element: {
      heading: "見出し",
      text: "テキスト",
      button: "ボタン",
      image: "画像",
      link: "Web リンク",
      element: "要素"
    },
    drift: {
      badge: "スタイルが変更されました",
      title: "このページの作成後にデザインシステムが変更されました。",
      components: "コンポーネント：{{names}}",
      tokens: "スタイル：{{names}}",
      update: "ページを更新"
    },
    systemCard: {
      imported: "読み込み済み",
      noneCaption: "テンプレート本来の色と書体",
      removeTitle: "「{{name}}」を削除しますか？",
      removeMessage:
        "デザインシステムの一覧から外れます。すでに使っているデザインには、それぞれのコピーが残ります。",
      removeButton: "削除",
      renameItem: "{{name}} の名前を変更",
      renameField: "名前"
    },
    picker: {
      explainer:
        "デザインシステムを設定すると、すべてのプロジェクトが自分の配色、書体、コンポーネントから始まります。",
      importFolderTitle:
        "DESIGN.md、トークン、またはコンポーネントを含むフォルダ。新しいデザインのたびに使えるよう、ここに保持されます。",
      importing: "読み込み中…",
      importFolder: "フォルダを読み込む…",
      importFileTitle:
        ".zip、Markdown、Figma の .fig、または PowerPoint テンプレート（.pptx、.potx）形式のデザインシステム。新しいデザインのたびに使えるよう、ここに保持されます。",
      importFile: "ファイルを読み込む…",
      current: "デザインシステム：{{name}}",
      choose: "デザインシステムを選択",
      setUp: "デザインシステムを設定…",
      filterLabel: "デザインシステムを絞り込む",
      filterPlaceholder: "名前、雰囲気、分野で絞り込む",
      noMatch: "「{{query}}」に一致するデザインシステムはありません。"
    },
    systemPreview: {
      previewOf: "{{name}} のプレビュー",
      designMdOf: "{{name}} の DESIGN.md"
    },
    setup: {
      back: "戻る",
      reading: "ソースを読み込み中…",
      readingWebsites: "ソースと Web サイトを読み込み中です。1 分ほどかかることがあります",
      continue: "生成に進む",
      title: "デザインシステムを設定",
      subtitle: "会社について Mokun に伝え、手持ちのデザインリソースを添付してください。",
      nameLabel: "会社名またはデザインシステム名",
      namePlaceholder: "例：Mission Impastabowl",
      whatLabel: "概要",
      optional: "（任意）",
      blurbPlaceholder:
        "例：店内キオスク、モバイルアプリ、Web サイトを持つファストカジュアルのパスタレストラン",
      examplesTitle: "デザインシステムと製品の例",
      allOptional: "（すべて任意）",
      examplesHint: "最も効果的なのは、デザインシステムと製品のコードとデザインです。",
      githubTitle: "GitHub からコードをリンク",
      websiteTitle: "Web サイトをリンク",
      websiteNote: "Mokun はページを一度開き、色と書体を読み取ります。サイトは変更しません。",
      computerTitle: "このコンピュータからコードをリンク",
      computerNote:
        "コードベース全体をアップロードするわけではありません。Mokun は必要なファイルだけを読み込み、変更することはありません。大きなコードベースの場合は、フロントエンド中心のサブフォルダを選んでください。",
      chooseFolder: "フォルダを選択…",
      figTitle: ".fig ファイルを追加",
      figNote: "{{device}}で読み込み、アップロードはしません。",
      chooseFig: ".fig ファイルを選択…",
      officeTitle: "PowerPoint テンプレートを追加",
      officeNote:
        "{{device}}で読み込み、アップロードはしません。スライドレイアウト、色、フォント、ロゴを使用し、テンプレート自体はデザインシステムに残ります。",
      chooseOffice: ".pptx または .potx ファイルを選択…",
      assetsTitle: "フォント、ロゴ、アセットを追加",
      chooseFile: "ファイルを選択…",
      notesLabel: "ほかに伝えたいことはありますか？",
      notesPlaceholder:
        "例：角丸で、温かみのあるアーシーなパレット。ブランドの語り口は遊び心がありつつプロフェッショナル。",
      runtimeOlder:
        "このランタイムはアプリより古く、デザインシステムを設定できません。ランタイムを更新してからやり直してください。"
    },
    templates: {
      fromScratch: "ゼロから",
      startWithout: "テンプレートなしで始める",
      choose: "何を作りますか？",
      hideFormats: "フォーマットを隠す",
      showFormats: "フォーマットを表示",
      output: "形式",
      startFrom: "出発点",
      template: "テンプレート"
    },
    board: {
      label: "すべてのバリエーション",
      path: {
        label: "現在の場所",
        back: "ボードを表示"
      },
      toolbar: "ボード",
      pages_other: "{{count}} ページ",
      close: "ボードを閉じる（Esc）",
      missing_other: "{{count}} ページは存在しません",
      omitted_other: "ほか {{count}} ページは表示されていません",
      hide: "ボードから非表示にする",
      hidden_other: "非表示の {{count}} ページを表示",
      retry: "再試行",
      failed: "ボードを開けませんでした。"
    },
    box: {
      padding: "パディング",
      margin: "マージン",
      radius: "角の丸み",
      gap: "間隔",
      display: "表示",
      eachSide: "「{{name}}」の各辺を個別に設定",
      top: "上",
      right: "右",
      bottom: "下",
      left: "左"
    },
    presenter: {
      label: "発表者ビュー",
      toggle: "発表者ビュー：ノート、次のスライド、経過時間",
      toggleText: "発表者",
      position: "スライド {{current}} / {{total}}",
      previous: "前のスライド（←）",
      next: "次のスライド（→）",
      elapsed: "経過時間",
      resetTimer: "タイマーをリセット",
      nextSlide: "次のスライド",
      lastSlide: "最後のスライド",
      notes: "メモ",
      noNotes: "このスライドにノートはありません。"
    },
    draft: {
      badge: "下書き中…",
      blocked: "Mokun はまだこのページを書いています。"
    },
    website: {
      notWebsiteHint: "「{{url}}」は https の Web アドレスではありません。",
      notRead: "Web サイトを読み取れませんでした。"
    },
    importNotes: {
      title: "「{{name}}」の読み込みに関する注意",
      dismiss: "閉じる",
      line: "「{{name}}」を読み込みました。{{notes}}"
    },
    versions: {
      loading: "バージョンを読み込み中…",
      label: "バージョン",
      current: "現在",
      show: "表示",
      empty:
        "以前のバージョンはまだありません。Mokun または自分で変更するたびに 1 つ保存されます。",
      createdHere: "ここで作成"
    }
  }
};
