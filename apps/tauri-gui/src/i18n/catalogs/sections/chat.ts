import type { SectionCatalogs } from "../section.js";

const en = {
  common: {
    retry: "Retry",
    loading: "Loading…",
    open: "Open",
    cancel: "Cancel",
    copied: "Copied",
    copiedBang: "Copied!",
    retrying: "Retrying…",
    paneLoadFailed: "This view could not be loaded."
  },
  thinking: {
    toggle: "Toggle thinking",
    thought: "Thought",
    level: "Thinking level",
    levelHelp: "Thinking level (provider-declared)",
    levelFixed: "This model does not expose a thinking control.",
    thinking: "Thinking…",
    thinkingTitle: "Thinking",
    showFull: "Show full thought",
    showLess: "Show less"
  },
  attachments: {
    readFailed: "Could not read file",
    list: "Attachments",
    uploading: "Uploading…",
    limited: "Limited: {{message}}",
    uploadFailed: "Upload failed",
    retryNamed: "Retry {{name}}",
    openNamed: "Preview {{name}}",
    removeNamed: "Remove {{name}}",
    folderRejected:
      "Folders can't be attached — use the working-folder button to let Mokun read “{{name}}”.",
    tooMany: "Too many files in one drop",
    unavailable: "File is unavailable"
  },
  terminal: {
    drawer: "Bottom terminal",
    resize: "Resize terminal"
  },
  canvas: {
    previewDesktopOnly: "Preview is available in the desktop app.",
    previewFailed: "Preview failed",
    source: "Source",
    viewMode: "View",
    preview: "Preview",
    renderingPages: "Rendering pages…",
    noPreview: "No preview",
    pages: "Pages",
    page: "Page {{page}}",
    rendering: "Rendering…",
    showMorePages: "Show more pages ({{shown}} of {{total}})",
    previewUnavailable: "Preview unavailable",
    tablesNeedRuntime: "Tables need the runtime.",
    pagesNeedRuntime: "Pages need the runtime.",
    readingTable: "Reading table…",
    readingNotebook: "Reading notebook…",
    notebook: "Notebook",
    notebookImage: "Picture from the notebook",
    noTable: "No table",
    sheet: "Sheet",
    row: "Row",
    comparing: "Comparing…",
    noChangesToShow: "No changes to show",
    newInThisChat: "New in this chat",
    noDifferences: "No differences",
    whatChanged: "What changed",
    playbackDesktopOnly: "Playback is available in the desktop app.",
    recording: "Recording",
    transcript: "Transcript",
    lookingForTranscript: "Looking for a transcript…",
    noTranscript: "No transcript",
    noTranscriptYet: "No transcript yet",
    playFromHere: "Play from here",
    title: "Canvas",
    whiteboard: "Whiteboard",
    htmlPage: "HTML page",
    nothingPinned: "Nothing pinned",
    showFile: "Show the file",
    close: "Close canvas",
    emptyTitle: "No canvas yet",
    emptyText: "Open a file from this chat to see it beside the conversation.",
    markdown: "Markdown",
    table: "Table",
    switchCanvas: "Switch canvas",
    more: "More",
    goneTitle: "File is gone",
    goneText: "{{name}} is no longer on disk. Open another file from this chat.",
    missingFile: "Missing file",
    position: "{{kind}} · file {{index}} of {{total}}"
  },
  emptyState: {
    chat: {
      thinkTitle: "Think it through",
      thinkCopy: "Turn a half-baked idea into something worth keeping.",
      readTitle: "Read a file…",
      makeTitle: "Make a page",
      makeCopy: "Draft a small file — HTML, prose, a clean table."
    },
    incognito: {
      notSavedTitle: "Not saved",
      notSavedCopy: "Never shows up in the sidebar, search or a backup.",
      notRememberedTitle: "Not remembered",
      notRememberedCopy: "Mokun won't add memories or learn from this chat.",
      goneTitle: "Gone after",
      goneCopy: "Uploads and files it made are deleted with it.",
      heroTitle: "Incognito. Nothing sticks."
    },
    code: {
      reviewTitle: "Review",
      reviewCopy: "Find the sharp edges in this project.",
      fixTitle: "Fix a bug",
      fixCopy: "Explain this bug and patch it.",
      shipTitle: "Ship an idea",
      shipCopy: "Turn this rough idea into code."
    }
  },
  timeline: {
    transcript: "Transcript",
    jumpToLatest: "Jump to latest"
  },
  sandboxSetup: {
    title: "One-time setup for commands",
    text: "To run commands in your projects safely, Windows sets up a sealed-off account once. It asks for administrator rights one time and then covers every project.",
    action: "Set up now",
    busy: "Setting up…",
    cancelled:
      "Setup was cancelled at the administrator prompt. Commands stay blocked until it has run.",
    failed: "Setup failed: {{error}}"
  },
  view: {
    chat: "Chat",
    dropFiles: "Drop files to attach",
    reconnecting: "Reconnecting — loading the full transcript…",
    attachFiles: "Attach files",
    loadEarlier: "Load earlier messages",
    resume: "Resume generation",
    resumeHint: "Resume the suspended generation",
    resuming: "Resuming…",
    resumeFailed: "The generation could not be resumed."
  },
  citations: {
    source: "Source {{number}}",
    sources: "Sources",
    openSource: "Open source {{domain}}"
  },
  pet: {
    label: "Desk pet: {{pose}}",
    sleepGlyph: "z"
  },
  composer: {
    model: "Model",
    modelTitle: "Model: {{model}}",
    attachmentsUploading: "Attachments are still uploading",
    sendFailed: "Send failed",
    draftKept: "{{error}} — your draft was kept.",
    mayHaveArrived:
      "This message may already have arrived. Check the chat before sending it again.",
    stopFailed: "The response could not be stopped.",
    thinkingFailed: "The thinking level could not be changed.",
    connecting: "Connecting…",
    attachFile: "Attach file",
    message: "Message",
    chooseModel: "Choose a model"
  },
  addMenu: {
    back: "Back",
    add: "Add",
    title: "Add to this message",
    help: "Attach files, pick a folder, skills or connectors",
    attachSubtitle: "Images, PDFs, documents, code"
  },
  folder: {
    working: "Working folder",
    change: "Change working folder",
    changeNamed: "Change working folder ({{folder}})",
    showNamed: "Show working folder ({{folder}})",
    workIn: "Work in a folder",
    workInHint: "Let Mokun read and write a local folder",
    remove: "Remove working folder"
  },
  approval: {
    mode: "Approval mode",
    modeTitle: "{{label}} — {{help}}",
    menuHeading: "How much the agent may do in this chat without asking.",
    failed: "Could not approve the plan.",
    planApproval: "Plan approval",
    planMode: "Plan mode",
    planPaused: "Changes are paused until you approve the plan.",
    approveHint: "Switch to Accept edits and let the agent proceed",
    approving: "Approving…",
    approve: "Approve plan",
    approveSteps: "Approve {{taken}} of {{total}} steps",
    untickSteps: "Untick a step to leave it out.",
    requestChanges: "Request changes",
    feedbackPlaceholder: "What should change in the plan?",
    sendingFeedback: "Sending…"
  },
  pickers: {
    skills: "Skills",
    skillsActiveHelp:
      "Active this turn: {{names}}. Skill instructions are in the model context; file and shell tools are enabled when needed.",
    mcp: "Connectors",
    mcpHelp: "Connectors: {{summary}}",
    mcpServers: "Connectors",
    manageSkills: "Manage skills…",
    manageMcp: "Manage connectors…",
    manageModels: "Manage models…",
    modelContext: "{{size}} context",
    modelLocal: "Local",
    modelNotLoaded: "Not loaded",
    noModels: "No models in the catalog yet. Check models in Providers to show them here.",
    loadingSkills: "Loading skills…",
    noneInstalled: "None installed",
    offInChat: "Off in this chat",
    skillsTitle:
      "Pick a skill to use it in your next message. Mokun also loads one itself when it fits.",
    skillsPick: "Use one in your next message",
    mcpTitle:
      "Your connectors. Off in this chat until you turn one on — Mokun can also enable them when needed.",
    noSkills: "No skills installed",
    noDescription: "No description",
    loadingServers: "Loading connectors…",
    noMcp: "No connectors set up. Add them on the Connectors page to use them in this chat."
  },
  queue: {
    updateFailed: "Could not update the queued message.",
    steeringItem: "Follow-up waiting for the current step",
    item: "Queued follow-up",
    itemText: "Queued follow-up text",
    editHint: "Enter to save, Esc to cancel",
    attachmentOnly: "(attachment)",
    attachments_one: "{{count}} attachment",
    attachments_other: "{{count}} attachments",
    save: "Save queued follow-up",
    steerItem: "Send queued follow-up now",
    steering: "Runs after this step",
    steer: "Send now",
    edit: "Edit queued follow-up",
    remove: "Remove queued follow-up",
    header: "Queued",
    headerCount: "Queued · {{n}}",
    list: "Queued follow-ups"
  },
  send: {
    send: "Send",
    disconnected: "Runtime is not connected",
    queue: "Queue follow-up",
    queueHint: "Queue follow-up — sends when this turn finishes",
    stop: "Stop",
    stopping: "Stopping generation"
  },
  dictation: {
    dictate: "Dictate"
  },
  context: {
    assumedNote:
      "The server did not report its context window, so this size is assumed. Set it under Settings › Advanced › Context if it is wrong.",
    meter: "Context {{used}} / {{max}} tokens ({{pct}}%)",
    meterAssumed: "{{label}} — {{note}}"
  },
  mention: {
    title: "File reference",
    keys: "↑↓ navigate · {{enter}} select · {{esc}} dismiss",
    typeToSearch: "Type to search files",
    noMatches: "No matching files",
    list: "File references"
  },
  folderIndex: {
    folder: "Folder",
    overallProgress: "Overall progress",
    stageLabel: "{{title}}, {{state}}, {{progress}}",
    stateDone: "done",
    stateActive: "in progress",
    stateWaiting: "waiting",
    stageProgress: "{{title}} progress",
    why: "Why does this take a while?",
    unreadable_one: "{{count}} file could not be read",
    unreadable_other: "{{count}} files could not be read",
    partial_one: "{{count}} file was read partly",
    partial_other: "{{count}} files were read partly",
    resume: "Resume",
    pause: "Pause"
  },
  transcription: {
    failed: "The change did not go through — try again.",
    confirmTitle: "Transcribe recordings in this folder?",
    transcribe: "Transcribe",
    stop: "Stop transcribing",
    makeSearchable: "Make searchable…"
  },
  git: {
    checksRunning: "Checks running",
    checksPassing: "Checks passing",
    checksFailing: "Checks failing",
    conflicted: "Conflicts with its base branch",
    careElsewhere: "Another chat looks after it",
    repository: "Repository",
    pullRequest: "Pull request #{{number}}",
    openPullRequest: "Open pull request #{{number}}",
    moreActions: "More git actions",
    actions: "Git actions",
    actionFailed: "The action could not start.",
    lookAfter: "Look after it",
    lookingAfter: "Looking after it",
    lookAfterTitle: "Look after #{{number}}",
    lookAfterText:
      "Looks at GitHub every few minutes, commits what it changes and posts no comments there by itself. Ends when the pull request is merged or closed, and pauses while Mokun is not running.",
    fixChecks: "Fix failing checks",
    answerComments: "Work on review comments",
    pushWithoutAsking: "Push without asking",
    start: "Start",
    stopLookingAfter: "Stop looking after it",
    stuckChecks: "Failed again after a fix: {{checks}}",
    unreachable: "GitHub cannot be reached right now"
  },
  prNews: {
    checkFailed: "Check failed",
    inPullRequest: "in #{{number}}",
    commented: "{{author}} commented on #{{number}}"
  },
  html: {
    badge: "HTML",
    copySource: "Copy HTML source",
    collapsePreview: "Collapse preview",
    expandPreview: "Expand preview",
    showSource: "Show source code",
    render: "Render HTML",
    code: "Code",
    previewFrame: "HTML preview"
  },
  markdown: {
    copyCode: "Copy code",
    footnotes: "Footnotes",
    imageUnavailable: "Image unavailable",
    taskItem: "Task item",
    math: "math",
    mathFailed: "math — could not render, showing source"
  },
  diagram: {
    label: "Diagram",
    showDiagram: "Show diagram",
    showCode: "Show code",
    copySource: "Copy diagram source",
    export: "Export diagram",
    exportSvg: "Save as SVG",
    exportPng: "Save as PNG (2×)",
    exportFailed: "The diagram could not be exported.",
    openViewer: "Open in viewer",
    showAll: "Show all",
    showLess: "Show less",
    failed: "This diagram could not be drawn.",
    viewer: "Diagram viewer",
    zoomIn: "Zoom in",
    zoomOut: "Zoom out",
    fit: "Fit",
    actualSize: "100%"
  },
  mcpApp: {
    stageFailed: "The view could not be staged.",
    openLinkTitle: "This view wants to open a link",
    unavailable: "View unavailable: {{reason}}",
    loading: "Loading {{tool}} view…",
    frame: "{{tool}} view",
    failed: "The view failed."
  },
  messages: {
    ranTool: "Ran {{tool}}",
    toolResult: "Tool result",
    menu: "Message actions"
  },
  outline: {
    chapter: "Chapter: {{title}}",
    sideTaskDismissed: "Suggested task dismissed: {{title}}",
    requestFailed: "The request did not reach the app.",
    prompt: "Prompt",
    startedInNewChat: "Started in a new chat",
    startTask: "Start task",
    dismiss: "Dismiss",
    toc: "Conversation outline"
  },
  emailDraft: {
    title: "Email draft",
    copy: "Copy",
    copied: "Copied",
    openInMail: "Open in Mail",
    to: "To",
    cc: "Cc",
    bcc: "Bcc",
    subject: "Subject",
    body: "Message",
    bodyPlaceholder: "Write your message",
    addRecipients: "Add recipients",
    saveFailed: "The draft could not be saved.",
    openFailed: "The mail app could not be opened."
  },
  followUps: {
    label: "Suggested follow-ups",
    sendFailed: "The message could not be sent."
  },
  places: {
    mapLabel: "Map of the listed places",
    lookupNotice: "Places looked up via OpenStreetMap",
    lookupSettings: "Settings",
    title: "Places",
    appleMaps: "Apple Maps",
    googleMaps: "Google Maps",
    openPlaceIn: "Open {{place}} in {{app}}"
  },
  reference: {
    remove: "Remove reference {{reference}}"
  },
  overview: {
    context: "Context",
    window: "Window",
    windowAssumed: "{{used}} / {{max}} (assumed)",
    idle: "Idle",
    usage: "Usage"
  },
  slash: {
    title: "Commands",
    list: "Slash commands",
    none: "No command matches",
    off: "off"
  },
  subAgent: {
    stop: "Stop this sub-agent",
    stopFailed: "The sub-agent could not be stopped",
    showSteps: "Show {{name}}'s steps",
    details: "{{name}} details",
    explore: "Explore",
    general: "General",
    steps: "Steps",
    omittedSteps_one: "{{count}} earlier step not shown",
    omittedSteps_other: "{{count}} earlier steps not shown",
    noSteps: "No tool steps recorded.",
    stepsOf: "{{name}} steps"
  },
  todos: {
    title: "Tasks",
    progress: "{{done}}/{{total}} done",
    next: "Next"
  },
  tool: {
    diff: "Diff",
    before: "Before",
    after: "After",
    showMore: "Show more · {{count}} remaining",
    inlineDiff: "Switch to inline diff",
    sideBySideDiff: "Switch to side-by-side diff"
  },
  find: {
    noMatches: "No matches",
    position: "Message {{index}} of {{total}}",
    label: "Find in thread",
    previous: "Previous match",
    next: "Next match",
    close: "Close find"
  },
  createdFiles: {
    downloaded: "Saved “{{name}}”",
    download: "Download",
    browser: "Browser",
    revealFailed: "Couldn't show {{name}} in its folder.",
    downloadFailed: "Couldn't download {{name}}.",
    browserFailed: "Couldn't open {{name}} in the browser.",
    openFailed: "Couldn't open {{name}}."
  },
  filesChanged: {
    undoFailed: "Couldn't undo {{name}}. Stop generation and try again.",
    openFailed: "Couldn't open that file in the editor.",
    fileCount_one: "{{count}} file",
    fileCount_other: "{{count}} files",
    expandAll: "Expand all",
    collapseAll: "Collapse all",
    undoneCount_one: "{{count}} undone",
    undoneCount_other: "{{count}} undone",
    loadingDiffs: "Loading diffs…",
    reviewLabel: "Review file changes",
    review: "Review",
    changes: "Changes",
    undone: "Undone",
    stashed: "Stashed",
    undoing: "Undoing…",
    undo: "Undo"
  },
  turn: {
    working: "Working…",
    workingLabel: "Working",
    failed: "Failed",
    done: "Done",
    liveExcerpt:
      "Showing the latest live excerpt. Full thinking is available after completion when you expand this turn.",
    steps_one: "{{count}} step",
    steps_other: "{{count}} steps",
    earlierSteps_one: "{{count}} earlier step",
    earlierSteps_other: "{{count}} earlier steps",
    moreTargets: "{{targets}} and {{count}} more",
    expandAll: "Expand all",
    loadingThinking: "Loading full thinking…",
    thinkingLoadFailed: "Full thinking could not be loaded.",
    currentActivity: "Current activity",
    times: "{{title}}, {{n}} times",
    explored: "Explored",
    exploring: "Exploring…",
    stopCommand: "Stop this command",
    stopCommandFailed: "The command could not be stopped",
    runEdits_one: "{{count}} edit",
    runEdits_other: "{{count}} edits",
    runSearches_one: "{{count}} search",
    runSearches_other: "{{count}} searches",
    runThoughts_one: "{{count}} thought",
    runThoughts_other: "{{count}} thoughts",
    runChecked: "Checked",
    runCheckedBrowser: "Checked in browser",
    runRound: "Round {{n}}",
    retries_one: "{{count}} retry",
    retries_other: "{{count}} retries"
  },
  stepImage: {
    open: "Open {{name}} larger",
    lightbox: "{{name}} preview",
    unavailable: "Image no longer available"
  },
  stepDetail: {
    keyFindings: "Key findings",
    showAll: "Show all",
    exitCode: "Exit code {{code}}",
    loadFailed: "The full text could not be loaded.",
    checkPassed: "Passed",
    checkFailed: "Failed"
  },
  documents: {
    list: "Attached documents",
    attachedImage: "Attached image",
    openImage: "Open image {{name}}",
    attachedDocument: "Attached document",
    kCharsRead: "{{thousands}}k chars read",
    charsRead_one: "{{count}} char read",
    charsRead_other: "{{count}} chars read"
  },
  user: {
    stopBeforeEdit: "Stop generation before editing a message",
    editFailed: "The edit could not be applied.",
    you: "You",
    showLess: "Show less ↑",
    showMore: "Show more →",
    fromChat: "Message from chat “{{title}}”",
    fromOtherChat: "Message from another chat"
  },
  actions: {
    copy: "Copy",
    editHelp: "Edit and resubmit from this message",
    rewindConfirmTitle: "Restore checkpoint?",
    rewindConfirmMessage:
      "Project files return to their state before this message, and the conversation rewinds to this point. Later checkpoints are undone too.",
    rewindConfirmButton: "Restore files & conversation",
    changedFilesTitle: "Overwrite newer changes?",
    changedFilesMessage: "Changed outside this chat since its last edit:",
    changedFilesMore: "and {{count}} more",
    changedFilesOverwrite: "Overwrite",
    changedFilesKeep: "Keep changes",
    rewindHelp: "Rewind project files and conversation to before this message",
    rewindFiles: "Files that change:",
    rewindCommitted:
      "Files that change although they were committed since. The commits stay, and the older versions show up as uncommitted changes:",
    rewindNoFiles: "This chat has changed no project files since this message.",
    rewindUndoable: "You can undo this until you send the next message.",
    rewindFinal: "This cannot be undone.",
    undoRewind: "Undo",
    undoRewindHelp: "Bring back the files and messages this restore took away",
    deferred: "Full text on expand",
    showFullMessage: "Show full message",
    loadingFullMessage: "Loading full message…",
    fullMessageFailed: "Could not load the full message",
    regenerateFailed: "The response could not be regenerated.",
    stopReading: "Stop reading",
    readAloud: "Read aloud",
    copyAsMarkdown: "Copy as Markdown",
    copyMessage: "Copy message",
    forkShort: "Fork",
    copyFailed: "Couldn't copy to the clipboard."
  },
  placeholders: {
    code: {
      sharpFix: "Ask for the small sharp fix",
      weirdBit: "Point me at the weird bit",
      smoother: "Tell me what should feel smoother",
      hunch: "Drop a file, a hunch, or a bug",
      carefulPass: "Ask for a careful pass",
      messyPart: "Hand me the messy part"
    },
    chat: {
      askAnything: "Ask anything",
      halfFormed: "Start with the half-formed thought",
      circling: "Drop the question you keep circling",
      plainWords: "Tell me the thing in plain words",
      usefulVersion: "Ask for the useful version",
      messyIdea: "Bring me a messy idea",
      makeSense: "Let's make sense of it",
      untangling: "What are we untangling?"
    },
    codeFallback: "Ask Mokun to inspect, edit, or explain this project",
    design: {
      polished: "What should feel more polished?",
      awkward: "Point me at the awkward part",
      calmer: "Ask for the calmer version",
      feelsOff: "Tell me what still feels off",
      describeChange: "Describe a change…"
    },
    research: {
      verifyNext: "What should I verify next?",
      sourced: "Ask for the sourced version",
      lookUp: "Tell me what to look up",
      receipts: "Bring me the question with receipts"
    },
    bug: {
      misbehave: "Where does it misbehave?",
      symptom: "Tell me the symptom",
      failingPath: "Point me at the failing path",
      reliableFix: "Ask for the boring reliable fix"
    }
  },
  whiteboard: {
    openFailed: "Mokun could not open this board.",
    opening: "Opening board…",
    saved: "Saved to Mokun",
    saveFailed: "save failed",
    exportFailed: "Export failed",
    exported: "Saved {{name}} next to the board"
  },
  collapse: {
    thinkingSeconds: "Thinking for {{seconds}}s",
    thinkingMinutes: "Thinking for {{minutes}}m {{seconds}}s",
    thoughtSeconds: "Thought for {{seconds}}s",
    thoughtMinutes: "Thought for {{minutes}}m {{seconds}}s"
  },
  remedyOpenProviders: "Open providers",
  remedyPickModel: "Choose another model",
  failureContinue: "Continue",
  failureContinuing: "Continuing…"
} as const;

export const chat: SectionCatalogs<typeof en> = {
  en,
  de: {
    common: {
      retry: "Erneut versuchen",
      loading: "Wird geladen…",
      open: "Öffnen",
      cancel: "Abbrechen",
      copied: "Kopiert",
      copiedBang: "Kopiert!",
      retrying: "Neuer Versuch…",
      paneLoadFailed: "Diese Ansicht konnte nicht geladen werden."
    },
    thinking: {
      toggle: "Denkprozess ein-/ausblenden",
      thought: "Nachgedacht",
      level: "Denkstufe",
      levelHelp: "Denkstufe (vom Anbieter festgelegt)",
      levelFixed: "Dieses Modell bietet keine Steuerung für das Nachdenken.",
      thinking: "Denke nach…",
      thinkingTitle: "Denke nach",
      showFull: "Ganzen Gedankengang anzeigen",
      showLess: "Weniger anzeigen"
    },
    attachments: {
      readFailed: "Datei konnte nicht gelesen werden",
      list: "Anhänge",
      uploading: "Wird hochgeladen…",
      limited: "Eingeschränkt: {{message}}",
      uploadFailed: "Upload fehlgeschlagen",
      retryNamed: "{{name}} erneut versuchen",
      openNamed: "{{name}} ansehen",
      removeNamed: "{{name}} entfernen",
      folderRejected:
        "Ordner können nicht angehängt werden – nutze die Arbeitsordner-Taste, damit Mokun „{{name}}“ lesen kann.",
      tooMany: "Zu viele Dateien auf einmal",
      unavailable: "Datei ist nicht verfügbar"
    },
    terminal: {
      drawer: "Terminal unten",
      resize: "Terminalgröße ändern"
    },
    canvas: {
      previewDesktopOnly: "Die Vorschau ist in der Desktop-App verfügbar.",
      previewFailed: "Vorschau fehlgeschlagen",
      source: "Quelltext",
      viewMode: "Ansicht",
      preview: "Vorschau",
      renderingPages: "Seiten werden gerendert…",
      noPreview: "Keine Vorschau",
      pages: "Seiten",
      page: "Seite {{page}}",
      rendering: "Wird gerendert…",
      showMorePages: "Weitere Seiten anzeigen ({{shown}} von {{total}})",
      previewUnavailable: "Vorschau nicht verfügbar",
      tablesNeedRuntime: "Tabellen brauchen die Runtime.",
      pagesNeedRuntime: "Seiten brauchen die Runtime.",
      readingTable: "Tabelle wird gelesen…",
      readingNotebook: "Notizbuch wird gelesen…",
      notebook: "Notizbuch",
      notebookImage: "Bild aus dem Notizbuch",
      noTable: "Keine Tabelle",
      sheet: "Blatt",
      row: "Zeile",
      comparing: "Wird verglichen…",
      noChangesToShow: "Keine Änderungen anzuzeigen",
      newInThisChat: "Neu in diesem Chat",
      noDifferences: "Keine Unterschiede",
      whatChanged: "Was sich geändert hat",
      playbackDesktopOnly: "Die Wiedergabe ist in der Desktop-App verfügbar.",
      recording: "Aufnahme",
      transcript: "Transkript",
      lookingForTranscript: "Transkript wird gesucht…",
      noTranscript: "Kein Transkript",
      noTranscriptYet: "Noch kein Transkript",
      playFromHere: "Ab hier abspielen",
      title: "Canvas",
      whiteboard: "Whiteboard",
      htmlPage: "HTML-Seite",
      nothingPinned: "Nichts angeheftet",
      showFile: "Datei anzeigen",
      close: "Canvas schließen",
      emptyTitle: "Noch kein Canvas",
      emptyText: "Öffne eine Datei aus diesem Chat, um sie direkt neben den Nachrichten zu sehen.",
      markdown: "Markdown",
      table: "Tabelle",
      switchCanvas: "Canvas wechseln",
      more: "Mehr",
      goneTitle: "Datei ist weg",
      goneText:
        "{{name}} ist nicht mehr auf dem Datenträger. Öffne eine andere Datei aus diesem Chat.",
      missingFile: "Datei fehlt",
      position: "{{kind}} · Datei {{index}} von {{total}}"
    },
    emptyState: {
      chat: {
        thinkTitle: "Durchdenken",
        thinkCopy: "Mache aus einer ersten Idee etwas, das sich lohnt.",
        readTitle: "Datei lesen…",
        makeTitle: "Seite erstellen",
        makeCopy: "Entwirf eine kleine Datei – HTML, Text, eine saubere Tabelle."
      },
      incognito: {
        notSavedTitle: "Nicht gespeichert",
        notSavedCopy: "Taucht nie in der Seitenleiste, der Suche oder einem Backup auf.",
        notRememberedTitle: "Nicht gemerkt",
        notRememberedCopy: "Mokun legt keine Erinnerungen an und lernt nicht aus diesem Chat.",
        goneTitle: "Danach weg",
        goneCopy: "Uploads und erstellte Dateien werden mit ihm gelöscht.",
        heroTitle: "Inkognito. Hier bleibt nichts gespeichert."
      },
      code: {
        reviewTitle: "Prüfen",
        reviewCopy: "Finde Schwachstellen und Risiken in diesem Projekt.",
        fixTitle: "Bug beheben",
        fixCopy: "Erkläre diesen Bug und behebe ihn.",
        shipTitle: "Idee umsetzen",
        shipCopy: "Mache aus dieser ersten Idee Code."
      }
    },
    timeline: {
      transcript: "Verlauf",
      jumpToLatest: "Zum Neuesten"
    },
    sandboxSetup: {
      title: "Einmalige Einrichtung für Befehle",
      text: "Damit Mokun Befehle in deinen Projekten sicher ausführen kann, richtet Windows einmal ein abgeschottetes Konto ein. Das fragt einmal nach Administratorrechten und gilt dann für alle Projekte.",
      action: "Jetzt einrichten",
      busy: "Wird eingerichtet…",
      cancelled:
        "Die Einrichtung wurde an der Administrator-Abfrage abgebrochen. Bis sie gelaufen ist, bleiben Befehle gesperrt.",
      failed: "Einrichtung fehlgeschlagen: {{error}}"
    },
    view: {
      chat: "Chat",
      dropFiles: "Dateien zum Anhängen ablegen",
      reconnecting: "Verbindung wird wiederhergestellt – vollständiger Verlauf wird geladen…",
      attachFiles: "Dateien anhängen",
      loadEarlier: "Frühere Nachrichten laden",
      resume: "Generierung fortsetzen",
      resumeHint: "Die unterbrochene Generierung fortsetzen",
      resuming: "Wird fortgesetzt…",
      resumeFailed: "Die Generierung konnte nicht fortgesetzt werden."
    },
    citations: {
      source: "Quelle {{number}}",
      sources: "Quellen",
      openSource: "Quelle {{domain}} öffnen"
    },
    pet: {
      label: "Schreibtischhaustier: {{pose}}",
      sleepGlyph: "z"
    },
    composer: {
      model: "Modell",
      modelTitle: "Modell: {{model}}",
      attachmentsUploading: "Anhänge werden noch hochgeladen",
      sendFailed: "Senden fehlgeschlagen",
      draftKept: "{{error}} – dein Entwurf wurde behalten.",
      mayHaveArrived:
        "Diese Nachricht ist vielleicht schon angekommen. Prüfe den Chat, bevor du sie erneut sendest.",
      stopFailed: "Die Antwort konnte nicht gestoppt werden.",
      thinkingFailed: "Die Denktiefe konnte nicht geändert werden.",
      connecting: "Verbindung wird hergestellt…",
      attachFile: "Datei anhängen",
      message: "Nachricht",
      chooseModel: "Modell wählen"
    },
    addMenu: {
      back: "Zurück",
      add: "Hinzufügen",
      title: "Zu dieser Nachricht hinzufügen",
      help: "Dateien anhängen, Ordner, Skills oder Connectors wählen",
      attachSubtitle: "Bilder, PDFs, Dokumente, Code"
    },
    folder: {
      working: "Arbeitsordner",
      change: "Arbeitsordner ändern",
      changeNamed: "Arbeitsordner ändern ({{folder}})",
      showNamed: "Arbeitsordner anzeigen ({{folder}})",
      workIn: "In einem Ordner arbeiten",
      workInHint: "Mokun einen lokalen Ordner lesen und schreiben lassen",
      remove: "Arbeitsordner entfernen"
    },
    approval: {
      mode: "Freigabemodus",
      modeTitle: "{{label}} – {{help}}",
      menuHeading: "Wie viel der Agent in diesem Chat ohne Nachfrage tun darf.",
      failed: "Der Plan konnte nicht freigegeben werden.",
      planApproval: "Plan-Freigabe",
      planMode: "Planmodus",
      planPaused: "Änderungen pausieren, bis du den Plan freigibst.",
      approveHint: "Zu „Änderungen annehmen“ wechseln und den Agenten weitermachen lassen",
      approving: "Wird freigegeben…",
      approve: "Plan freigeben",
      approveSteps: "{{taken}} von {{total}} Schritten freigeben",
      untickSteps: "Wähle einen Schritt ab, um ihn wegzulassen.",
      requestChanges: "Änderungen anfordern",
      feedbackPlaceholder: "Was soll sich am Plan ändern?",
      sendingFeedback: "Wird gesendet…"
    },
    pickers: {
      skills: "Skills",
      skillsActiveHelp:
        "In diesem Durchgang aktiv: {{names}}. Die Skill-Anweisungen stehen im Modellkontext; Datei- und Shell-Tools werden bei Bedarf aktiviert.",
      mcp: "Connectors",
      mcpHelp: "Connectors: {{summary}}",
      mcpServers: "Connectors",
      manageSkills: "Skills verwalten…",
      manageMcp: "Connectors verwalten…",
      manageModels: "Modelle verwalten…",
      modelContext: "{{size}} Kontext",
      modelLocal: "Lokal",
      modelNotLoaded: "Nicht geladen",
      noModels:
        "Noch keine Modelle im Katalog. Hake unter „Anbieter“ Modelle an, damit sie hier erscheinen.",
      loadingSkills: "Skills werden geladen…",
      noneInstalled: "Keine installiert",
      offInChat: "In diesem Chat aus",
      skillsTitle:
        "Wähle einen Skill für deine nächste Nachricht. Mokun lädt auch selbst einen, wenn er passt.",
      skillsPick: "In der nächsten Nachricht verwenden",
      mcpTitle:
        "Deine Connectors. In diesem Chat aus, bis du einen einschaltest – Mokun kann sie bei Bedarf auch selbst aktivieren.",
      noSkills: "Keine Skills installiert",
      noDescription: "Keine Beschreibung",
      loadingServers: "Connectors werden geladen…",
      noMcp:
        "Keine Connectors eingerichtet. Füge sie auf der Seite Connectors hinzu, um sie in diesem Chat zu nutzen."
    },
    queue: {
      updateFailed: "Die wartende Nachricht konnte nicht aktualisiert werden.",
      steeringItem: "Nachricht wartet auf den aktuellen Schritt",
      item: "Wartende Nachricht",
      itemText: "Text der wartenden Nachricht",
      editHint: "Eingabetaste zum Speichern, Esc zum Abbrechen",
      attachmentOnly: "(Anhang)",
      attachments_one: "{{count}} Anhang",
      attachments_other: "{{count}} Anhänge",
      save: "Wartende Nachricht speichern",
      steerItem: "Wartende Nachricht jetzt berücksichtigen",
      steering: "Kommt nach diesem Schritt dran",
      steer: "Jetzt berücksichtigen",
      edit: "Wartende Nachricht bearbeiten",
      remove: "Wartende Nachricht entfernen",
      header: "In Warteschlange",
      headerCount: "In Warteschlange · {{n}}",
      list: "Wartende Nachrichten"
    },
    send: {
      send: "Senden",
      disconnected: "Runtime ist nicht verbunden",
      queue: "Nachricht einreihen",
      queueHint: "Nachricht einreihen – wird gesendet, wenn die laufende Antwort fertig ist",
      stop: "Stoppen",
      stopping: "Generierung wird gestoppt"
    },
    dictation: {
      dictate: "Diktieren"
    },
    context: {
      assumedNote:
        "Der Server hat sein Kontextfenster nicht gemeldet, deshalb wird diese Größe angenommen. Stelle sie unter Einstellungen › Erweitert › Kontext ein, falls sie nicht stimmt.",
      meter: "Kontext {{used}} / {{max}} Token ({{pct}} %)",
      meterAssumed: "{{label}} – {{note}}"
    },
    mention: {
      title: "Dateiverweis",
      keys: "↑↓ navigieren · {{enter}} auswählen · {{esc}} schließen",
      typeToSearch: "Tippen, um Dateien zu suchen",
      noMatches: "Keine passenden Dateien",
      list: "Dateiverweise"
    },
    folderIndex: {
      folder: "Ordner",
      overallProgress: "Gesamtfortschritt",
      stageLabel: "{{title}}, {{state}}, {{progress}}",
      stateDone: "fertig",
      stateActive: "läuft",
      stateWaiting: "wartet",
      stageProgress: "Fortschritt: {{title}}",
      why: "Warum dauert das eine Weile?",
      unreadable_one: "{{count}} Datei konnte nicht gelesen werden",
      unreadable_other: "{{count}} Dateien konnten nicht gelesen werden",
      partial_one: "{{count}} Datei wurde nur teilweise gelesen",
      partial_other: "{{count}} Dateien wurden nur teilweise gelesen",
      resume: "Fortsetzen",
      pause: "Pausieren"
    },
    transcription: {
      failed: "Die Änderung hat nicht geklappt – versuch es noch einmal.",
      confirmTitle: "Aufnahmen in diesem Ordner transkribieren?",
      transcribe: "Transkribieren",
      stop: "Transkription beenden",
      makeSearchable: "Durchsuchbar machen…"
    },
    git: {
      checksRunning: "Checks laufen",
      checksPassing: "Checks bestanden",
      checksFailing: "Checks fehlgeschlagen",
      conflicted: "Konflikt mit dem Zielbranch",
      careElsewhere: "Ein anderer Chat kümmert sich darum",
      repository: "Repository",
      pullRequest: "Pull-Request #{{number}}",
      openPullRequest: "Pull-Request #{{number}} öffnen",
      moreActions: "Weitere Git-Aktionen",
      actions: "Git-Aktionen",
      actionFailed: "Die Aktion konnte nicht gestartet werden.",
      lookAfter: "Betreuen",
      lookingAfter: "Wird betreut",
      lookAfterTitle: "#{{number}} betreuen",
      lookAfterText:
        "Schaut alle paar Minuten auf GitHub nach, committet, was es ändert, und schreibt dort von sich aus keine Kommentare. Endet, wenn der Pull Request gemergt oder geschlossen ist, und pausiert, solange Mokun nicht läuft.",
      fixChecks: "Fehlgeschlagene Checks beheben",
      answerComments: "Review-Kommentare bearbeiten",
      pushWithoutAsking: "Ohne Nachfrage pushen",
      start: "Starten",
      stopLookingAfter: "Nicht mehr betreuen",
      stuckChecks: "Nach einer Korrektur erneut fehlgeschlagen: {{checks}}",
      unreachable: "GitHub ist gerade nicht erreichbar"
    },
    prNews: {
      checkFailed: "Check fehlgeschlagen",
      inPullRequest: "in #{{number}}",
      commented: "{{author}} hat #{{number}} kommentiert"
    },
    html: {
      badge: "HTML",
      copySource: "HTML-Quelltext kopieren",
      collapsePreview: "Vorschau einklappen",
      expandPreview: "Vorschau ausklappen",
      showSource: "Quelltext anzeigen",
      render: "HTML rendern",
      code: "Code",
      previewFrame: "HTML-Vorschau"
    },
    markdown: {
      copyCode: "Code kopieren",
      footnotes: "Fußnoten",
      imageUnavailable: "Bild nicht verfügbar",
      taskItem: "Aufgabe",
      math: "Formel",
      mathFailed: "Formel – konnte nicht gerendert werden, Quelltext wird angezeigt"
    },
    diagram: {
      label: "Diagramm",
      showDiagram: "Diagramm anzeigen",
      showCode: "Code anzeigen",
      copySource: "Diagramm-Quelltext kopieren",
      export: "Diagramm exportieren",
      exportSvg: "Als SVG sichern",
      exportPng: "Als PNG sichern (2×)",
      exportFailed: "Das Diagramm konnte nicht exportiert werden.",
      openViewer: "Im Viewer öffnen",
      showAll: "Alles anzeigen",
      showLess: "Weniger anzeigen",
      failed: "Dieses Diagramm konnte nicht gezeichnet werden.",
      viewer: "Diagramm-Viewer",
      zoomIn: "Vergrößern",
      zoomOut: "Verkleinern",
      fit: "Einpassen",
      actualSize: "100 %"
    },
    mcpApp: {
      stageFailed: "Die Ansicht konnte nicht bereitgestellt werden.",
      openLinkTitle: "Diese Ansicht möchte einen Link öffnen",
      unavailable: "Ansicht nicht verfügbar: {{reason}}",
      loading: "Ansicht von {{tool}} wird geladen…",
      failed: "Die Ansicht ist fehlgeschlagen.",
      frame: "Ansicht von {{tool}}"
    },
    messages: {
      ranTool: "{{tool}} ausgeführt",
      toolResult: "Tool-Ergebnis",
      menu: "Nachrichtenaktionen"
    },
    outline: {
      chapter: "Kapitel: {{title}}",
      sideTaskDismissed: "Vorgeschlagene Aufgabe verworfen: {{title}}",
      requestFailed: "Die Anfrage hat die App nicht erreicht.",
      prompt: "Prompt",
      startedInNewChat: "In einem neuen Chat gestartet",
      startTask: "Aufgabe starten",
      dismiss: "Verwerfen",
      toc: "Chat-Gliederung"
    },
    emailDraft: {
      title: "E-Mail-Entwurf",
      copy: "Kopieren",
      copied: "Kopiert",
      openInMail: "In Mail öffnen",
      to: "An",
      cc: "Cc",
      bcc: "Bcc",
      subject: "Betreff",
      body: "Nachricht",
      bodyPlaceholder: "Nachricht schreiben",
      addRecipients: "Empfänger hinzufügen",
      saveFailed: "Der Entwurf konnte nicht gespeichert werden.",
      openFailed: "Die Mail-App konnte nicht geöffnet werden."
    },
    followUps: {
      label: "Vorgeschlagene Folgefragen",
      sendFailed: "Die Nachricht konnte nicht gesendet werden."
    },
    places: {
      mapLabel: "Karte der aufgeführten Orte",
      lookupNotice: "Orte über OpenStreetMap nachgeschlagen",
      lookupSettings: "Einstellungen",
      title: "Orte",
      appleMaps: "Apple Karten",
      googleMaps: "Google Maps",
      openPlaceIn: "{{place}} in {{app}} öffnen"
    },
    reference: {
      remove: "Verweis {{reference}} entfernen"
    },
    overview: {
      context: "Kontext",
      window: "Fenster",
      windowAssumed: "{{used}} / {{max}} (angenommen)",
      idle: "Inaktiv",
      usage: "Nutzung"
    },
    slash: {
      title: "Befehle",
      list: "Slash-Befehle",
      none: "Kein passender Befehl",
      off: "aus"
    },
    subAgent: {
      stop: "Diesen Sub-Agenten stoppen",
      stopFailed: "Der Sub-Agent ließ sich nicht stoppen",
      showSteps: "Schritte von {{name}} anzeigen",
      details: "Details zu {{name}}",
      explore: "Erkunden",
      general: "Allgemein",
      steps: "Schritte",
      omittedSteps_one: "{{count}} früherer Schritt ausgeblendet",
      omittedSteps_other: "{{count}} frühere Schritte ausgeblendet",
      noSteps: "Keine Tool-Schritte aufgezeichnet.",
      stepsOf: "Schritte von {{name}}"
    },
    todos: {
      title: "Aufgaben",
      progress: "{{done}}/{{total}} erledigt",
      next: "Danach"
    },
    tool: {
      diff: "Diff",
      before: "Vorher",
      after: "Nachher",
      showMore: "Mehr anzeigen · {{count}} verbleibend",
      inlineDiff: "Zu Inline-Diff wechseln",
      sideBySideDiff: "Zu Diff nebeneinander wechseln"
    },
    find: {
      noMatches: "Keine Treffer",
      position: "Nachricht {{index}} von {{total}}",
      label: "Im Verlauf suchen",
      previous: "Vorheriger Treffer",
      next: "Nächster Treffer",
      close: "Suche schließen"
    },
    createdFiles: {
      downloaded: "„{{name}}“ gespeichert",
      download: "Herunterladen",
      browser: "Browser",
      revealFailed: "{{name}} konnte nicht im Ordner gezeigt werden.",
      downloadFailed: "{{name}} konnte nicht heruntergeladen werden.",
      browserFailed: "{{name}} konnte nicht im Browser geöffnet werden.",
      openFailed: "{{name}} konnte nicht geöffnet werden."
    },
    filesChanged: {
      undoFailed:
        "{{name}} konnte nicht rückgängig gemacht werden. Stoppe die Generierung und versuche es erneut.",
      openFailed: "Diese Datei konnte nicht im Editor geöffnet werden.",
      fileCount_one: "{{count}} Datei",
      fileCount_other: "{{count}} Dateien",
      expandAll: "Alle ausklappen",
      collapseAll: "Alle einklappen",
      undoneCount_one: "{{count}} rückgängig gemacht",
      undoneCount_other: "{{count}} rückgängig gemacht",
      loadingDiffs: "Diffs werden geladen…",
      reviewLabel: "Dateiänderungen prüfen",
      review: "Prüfen",
      changes: "Änderungen",
      undone: "Rückgängig gemacht",
      stashed: "Im Stash",
      undoing: "Wird rückgängig gemacht…",
      undo: "Rückgängig"
    },
    turn: {
      working: "Arbeite…",
      workingLabel: "Arbeite",
      failed: "Fehlgeschlagen",
      done: "Fertig",
      liveExcerpt:
        "Zeigt den neuesten Live-Ausschnitt. Der vollständige Denkprozess ist nach Abschluss verfügbar, wenn du diesen Durchgang aufklappst.",
      steps_one: "{{count}} Schritt",
      steps_other: "{{count}} Schritte",
      earlierSteps_one: "{{count}} früherer Schritt",
      earlierSteps_other: "{{count}} frühere Schritte",
      moreTargets: "{{targets}} und {{count}} weitere",
      expandAll: "Alle ausklappen",
      loadingThinking: "Vollständiger Denkprozess wird geladen…",
      thinkingLoadFailed: "Der vollständige Denkprozess konnte nicht geladen werden.",
      currentActivity: "Aktuelle Aktivität",
      times: "{{title}}, {{n}}-mal",
      explored: "Erkundet",
      exploring: "Erkunde…",
      stopCommand: "Diesen Befehl stoppen",
      stopCommandFailed: "Der Befehl ließ sich nicht stoppen",
      runEdits_one: "{{count}} Bearbeitung",
      runEdits_other: "{{count}} Bearbeitungen",
      runSearches_one: "{{count}} Suche",
      runSearches_other: "{{count}} Suchen",
      runThoughts_one: "{{count}} Gedanke",
      runThoughts_other: "{{count}} Gedanken",
      runChecked: "Geprüft",
      runCheckedBrowser: "Im Browser geprüft",
      runRound: "Runde {{n}}",
      retries_one: "{{count}} neuer Versuch",
      retries_other: "{{count}} neue Versuche"
    },
    stepImage: {
      open: "{{name}} größer öffnen",
      lightbox: "Vorschau von {{name}}",
      unavailable: "Bild nicht mehr verfügbar"
    },
    stepDetail: {
      keyFindings: "Wichtigste Erkenntnisse",
      showAll: "Alles anzeigen",
      exitCode: "Exit-Code {{code}}",
      loadFailed: "Der vollständige Text konnte nicht geladen werden.",
      checkPassed: "Bestanden",
      checkFailed: "Fehlgeschlagen"
    },
    documents: {
      list: "Angehängte Dokumente",
      attachedImage: "Angehängtes Bild",
      openImage: "Bild {{name}} öffnen",
      attachedDocument: "Angehängtes Dokument",
      kCharsRead: "{{thousands}}k Zeichen gelesen",
      charsRead_one: "{{count}} Zeichen gelesen",
      charsRead_other: "{{count}} Zeichen gelesen"
    },
    user: {
      stopBeforeEdit: "Stoppe die Generierung, bevor du eine Nachricht bearbeitest",
      editFailed: "Die Änderung konnte nicht übernommen werden.",
      you: "Du",
      showLess: "Weniger anzeigen ↑",
      showMore: "Mehr anzeigen →",
      fromChat: "Nachricht aus Chat „{{title}}“",
      fromOtherChat: "Nachricht aus einem anderen Chat"
    },
    actions: {
      copy: "Kopieren",
      editHelp: "Bearbeiten und ab dieser Nachricht erneut senden",
      rewindConfirmTitle: "Checkpoint wiederherstellen?",
      rewindConfirmMessage:
        "Die Dateien im Projekt kehren zum Stand vor dieser Nachricht zurück, und der Chat springt zu diesem Punkt zurück. Spätere Checkpoints werden ebenfalls rückgängig gemacht.",
      rewindConfirmButton: "Dateien & Chat wiederherstellen",
      changedFilesTitle: "Neuere Änderungen überschreiben?",
      changedFilesMessage: "Seit der letzten Änderung dieses Chats anderswo bearbeitet:",
      changedFilesMore: "und {{count}} weitere",
      changedFilesOverwrite: "Überschreiben",
      changedFilesKeep: "Änderungen behalten",
      rewindHelp: "Dateien im Projekt und Chat auf den Stand vor dieser Nachricht zurücksetzen",
      rewindFiles: "Diese Dateien ändern sich:",
      rewindCommitted:
        "Dateien, die sich ändern, obwohl sie seitdem committet wurden. Die Commits bleiben, und die älteren Fassungen erscheinen als nicht committete Änderungen:",
      rewindNoFiles: "Dieser Chat hat seit dieser Nachricht keine Projektdateien geändert.",
      rewindUndoable: "Du kannst das rückgängig machen, bis du die nächste Nachricht sendest.",
      rewindFinal: "Das lässt sich nicht rückgängig machen.",
      undoRewind: "Rückgängig",
      undoRewindHelp:
        "Die Dateien und Nachrichten zurückholen, die das Wiederherstellen entfernt hat",
      deferred: "Volltext beim Aufklappen",
      showFullMessage: "Ganze Nachricht anzeigen",
      loadingFullMessage: "Ganze Nachricht wird geladen…",
      fullMessageFailed: "Die ganze Nachricht konnte nicht geladen werden",
      regenerateFailed: "Die Antwort konnte nicht neu erzeugt werden.",
      stopReading: "Vorlesen stoppen",
      readAloud: "Vorlesen",
      copyAsMarkdown: "Als Markdown kopieren",
      copyMessage: "Nachricht kopieren",
      forkShort: "Abzweigen",
      copyFailed: "Das Kopieren in die Zwischenablage ist fehlgeschlagen."
    },
    placeholders: {
      code: {
        sharpFix: "Frage nach dem gezielten, sauberen Fix",
        weirdBit: "Zeige mir die seltsame Stelle",
        smoother: "Sage mir, was sich runder anfühlen soll",
        hunch: "Wirf eine Datei, einen Verdacht oder einen Bug rein",
        carefulPass: "Bitte um einen gründlichen Blick drauf",
        messyPart: "Gib mir den kniffligen Teil"
      },
      chat: {
        askAnything: "Frage einfach drauflos",
        halfFormed: "Fange einfach mit der ersten vagen Idee an",
        circling: "Stelle die Frage, die dir schon länger im Kopf herumgeht",
        plainWords: "Beschreibe es einfach in eigenen Worten",
        usefulVersion: "Frage nach der praxisnahen Fassung",
        messyIdea: "Wirf eine unsortierte Idee rein",
        makeSense: "Bringen wir gemeinsam Ordnung rein",
        untangling: "Welchen Knoten lösen wir?"
      },
      codeFallback: "Frage Mokun, dieses Projekt zu prüfen, zu ändern oder zu erklären",
      design: {
        polished: "Was soll noch runder wirken?",
        awkward: "Zeige mir, wo es noch hakt",
        calmer: "Bitte um eine ruhigere Variante",
        feelsOff: "Sage mir, was sich noch nicht stimmig anfühlt",
        describeChange: "Änderung beschreiben…"
      },
      research: {
        verifyNext: "Was soll ich als Nächstes prüfen?",
        sourced: "Frage nach der Fassung mit Quellen",
        lookUp: "Sage mir, was ich nachschlagen soll",
        receipts: "Stelle die Frage – ich liefere die Belege dazu"
      },
      bug: {
        misbehave: "Wo verhält es sich unerwartet?",
        symptom: "Beschreibe kurz, was passiert",
        failingPath: "Zeige mir, wo es schiefläuft",
        reliableFix: "Frage nach der schlichten, verlässlichen Lösung"
      }
    },
    whiteboard: {
      openFailed: "Mokun konnte dieses Board nicht öffnen.",
      opening: "Board wird geöffnet…",
      saved: "In Mokun gespeichert",
      saveFailed: "Speichern fehlgeschlagen",
      exportFailed: "Export fehlgeschlagen",
      exported: "{{name}} neben dem Board gespeichert"
    },
    collapse: {
      thinkingSeconds: "Denkt seit {{seconds}} s nach",
      thinkingMinutes: "Denkt seit {{minutes}} min {{seconds}} s nach",
      thoughtSeconds: "{{seconds}} s nachgedacht",
      thoughtMinutes: "{{minutes}} min {{seconds}} s nachgedacht"
    },
    remedyOpenProviders: "Anbieter öffnen",
    remedyPickModel: "Anderes Modell wählen",
    failureContinue: "Weiter",
    failureContinuing: "Wird fortgesetzt…"
  },
  es: {
    common: {
      retry: "Reintentar",
      loading: "Cargando…",
      open: "Abrir",
      cancel: "Cancelar",
      copied: "Copiado",
      copiedBang: "¡Copiado!",
      retrying: "Reintentando…",
      paneLoadFailed: "No se pudo cargar esta vista."
    },
    thinking: {
      toggle: "Mostrar u ocultar el razonamiento",
      thought: "Razonamiento",
      level: "Nivel de razonamiento",
      levelHelp: "Nivel de razonamiento (definido por el proveedor)",
      levelFixed: "Este modelo no ofrece control del razonamiento.",
      thinking: "Pensando…",
      thinkingTitle: "Pensando",
      showFull: "Mostrar el razonamiento completo",
      showLess: "Mostrar menos"
    },
    attachments: {
      readFailed: "No se pudo leer el archivo",
      list: "Adjuntos",
      uploading: "Subiendo…",
      limited: "Limitado: {{message}}",
      uploadFailed: "La subida falló",
      retryNamed: "Reintentar {{name}}",
      openNamed: "Ver {{name}}",
      removeNamed: "Quitar {{name}}",
      folderRejected:
        "No se pueden adjuntar carpetas: usa el botón de carpeta de trabajo para que Mokun pueda leer «{{name}}».",
      tooMany: "Demasiados archivos de una vez",
      unavailable: "El archivo no está disponible"
    },
    terminal: {
      drawer: "Terminal inferior",
      resize: "Cambiar tamaño del terminal"
    },
    canvas: {
      previewDesktopOnly: "La vista previa está disponible en la app de escritorio.",
      previewFailed: "Error en la vista previa",
      source: "Código fuente",
      viewMode: "Vista",
      preview: "Vista previa",
      renderingPages: "Generando páginas…",
      noPreview: "Sin vista previa",
      pages: "Páginas",
      page: "Página {{page}}",
      rendering: "Generando…",
      showMorePages: "Mostrar más páginas ({{shown}} de {{total}})",
      previewUnavailable: "Vista previa no disponible",
      tablesNeedRuntime: "Las tablas necesitan el runtime.",
      pagesNeedRuntime: "Las páginas necesitan el runtime.",
      readingTable: "Leyendo la tabla…",
      readingNotebook: "Leyendo el cuaderno…",
      notebook: "Cuaderno",
      notebookImage: "Imagen del cuaderno",
      noTable: "Sin tabla",
      sheet: "Hoja",
      row: "Fila",
      comparing: "Comparando…",
      noChangesToShow: "No hay cambios que mostrar",
      newInThisChat: "Nuevo en este chat",
      noDifferences: "Sin diferencias",
      whatChanged: "Qué cambió",
      playbackDesktopOnly: "La reproducción está disponible en la app de escritorio.",
      recording: "Grabación",
      transcript: "Transcripción",
      lookingForTranscript: "Buscando una transcripción…",
      noTranscript: "Sin transcripción",
      noTranscriptYet: "Aún no hay transcripción",
      playFromHere: "Reproducir desde aquí",
      title: "Canvas",
      whiteboard: "Pizarra",
      htmlPage: "Página HTML",
      nothingPinned: "Nada fijado",
      showFile: "Mostrar el archivo",
      close: "Cerrar Canvas",
      emptyTitle: "Aún no hay Canvas",
      emptyText: "Abre un archivo de este chat para verlo junto a la conversación.",
      markdown: "Markdown",
      table: "Tabla",
      switchCanvas: "Cambiar de Canvas",
      more: "Más",
      goneTitle: "El archivo ya no existe",
      goneText: "{{name}} ya no está en el disco. Abre otro archivo de este chat.",
      missingFile: "Archivo no encontrado",
      position: "{{kind}} · archivo {{index}} de {{total}}"
    },
    emptyState: {
      chat: {
        thinkTitle: "Pensarlo bien",
        thinkCopy: "Convierte una idea a medio formar en algo que valga la pena.",
        readTitle: "Leer un archivo…",
        makeTitle: "Crear una página",
        makeCopy: "Crea un archivo pequeño: HTML, texto, una tabla limpia."
      },
      incognito: {
        notSavedTitle: "No se guarda",
        notSavedCopy: "Nunca aparece en la barra lateral, la búsqueda ni las copias de seguridad.",
        notRememberedTitle: "No se recuerda",
        notRememberedCopy: "Mokun no añadirá recuerdos ni aprenderá de este chat.",
        goneTitle: "Se borra al salir",
        goneCopy: "Los archivos subidos y los que haya creado se eliminan con él.",
        heroTitle: "Incógnito. No queda nada."
      },
      code: {
        reviewTitle: "Revisar",
        reviewCopy: "Encuentra los puntos débiles de este proyecto.",
        fixTitle: "Corregir un bug",
        fixCopy: "Explica este bug y corrígelo.",
        shipTitle: "Lanzar una idea",
        shipCopy: "Convierte esta idea en bruto en código."
      }
    },
    timeline: {
      transcript: "Conversación",
      jumpToLatest: "Ir a lo último"
    },
    sandboxSetup: {
      title: "Configuración única para comandos",
      text: "Para ejecutar comandos en tus proyectos de forma segura, Windows configura una vez una cuenta aislada. Pide permisos de administrador una sola vez y después sirve para todos los proyectos.",
      action: "Configurar ahora",
      busy: "Configurando…",
      cancelled:
        "La configuración se canceló en la solicitud de administrador. Los comandos siguen bloqueados hasta que se complete.",
      failed: "La configuración falló: {{error}}"
    },
    view: {
      chat: "Chat",
      dropFiles: "Suelta archivos para adjuntarlos",
      reconnecting: "Reconectando: cargando la conversación completa…",
      attachFiles: "Adjuntar archivos",
      loadEarlier: "Cargar mensajes anteriores",
      resume: "Reanudar la generación",
      resumeHint: "Reanudar la generación suspendida",
      resuming: "Reanudando…",
      resumeFailed: "No se pudo reanudar la generación."
    },
    citations: {
      source: "Fuente {{number}}",
      sources: "Fuentes",
      openSource: "Abrir la fuente {{domain}}"
    },
    pet: {
      label: "Mascota de escritorio: {{pose}}",
      sleepGlyph: "z"
    },
    composer: {
      model: "Modelo",
      modelTitle: "Modelo: {{model}}",
      attachmentsUploading: "Los adjuntos aún se están subiendo",
      sendFailed: "No se pudo enviar",
      draftKept: "{{error}}: se conservó tu borrador.",
      mayHaveArrived:
        "Puede que este mensaje ya haya llegado. Revisa el chat antes de volver a enviarlo.",
      stopFailed: "No se pudo detener la respuesta.",
      thinkingFailed: "No se pudo cambiar el nivel de razonamiento.",
      connecting: "Conectando…",
      attachFile: "Adjuntar archivo",
      message: "Mensaje",
      chooseModel: "Elegir un modelo"
    },
    addMenu: {
      back: "Atrás",
      add: "Añadir",
      title: "Añadir a este mensaje",
      help: "Adjunta archivos o elige una carpeta, skills o conectores",
      attachSubtitle: "Imágenes, PDF, documentos, código"
    },
    folder: {
      working: "Carpeta de trabajo",
      change: "Cambiar la carpeta de trabajo",
      changeNamed: "Cambiar la carpeta de trabajo ({{folder}})",
      showNamed: "Mostrar la carpeta de trabajo ({{folder}})",
      workIn: "Trabajar en una carpeta",
      workInHint: "Permite que Mokun lea y escriba en una carpeta local",
      remove: "Quitar la carpeta de trabajo"
    },
    approval: {
      mode: "Modo de aprobación",
      modeTitle: "{{label}}: {{help}}",
      menuHeading: "Cuánto puede hacer el agente en este chat sin preguntar.",
      failed: "No se pudo aprobar el plan.",
      planApproval: "Aprobación del plan",
      planMode: "Modo plan",
      planPaused: "Los cambios quedan en pausa hasta que apruebes el plan.",
      approveHint: "Cambiar a Aceptar ediciones y dejar que el agente continúe",
      approving: "Aprobando…",
      approve: "Aprobar el plan",
      approveSteps: "Aprobar {{taken}} de {{total}} pasos",
      untickSteps: "Desmarca un paso para omitirlo.",
      requestChanges: "Pedir cambios",
      feedbackPlaceholder: "¿Qué debe cambiar en el plan?",
      sendingFeedback: "Enviando…"
    },
    pickers: {
      skills: "Skills",
      skillsActiveHelp:
        "Activos en este turno: {{names}}. Las instrucciones de los skills están en el contexto del modelo; las herramientas de archivos y de shell se activan cuando hacen falta.",
      mcp: "Conectores",
      mcpHelp: "Conectores: {{summary}}",
      mcpServers: "Conectores",
      manageSkills: "Gestionar skills…",
      manageMcp: "Gestionar conectores…",
      manageModels: "Gestionar modelos…",
      modelContext: "{{size}} de contexto",
      modelLocal: "Local",
      modelNotLoaded: "No cargado",
      noModels:
        "Aún no hay modelos en el catálogo. Comprueba los modelos en Proveedores para verlos aquí.",
      loadingSkills: "Cargando skills…",
      noneInstalled: "Ninguno instalado",
      offInChat: "Desactivados en este chat",
      skillsTitle:
        "Elige un skill para tu próximo mensaje. Mokun también carga uno por sí mismo cuando encaja.",
      skillsPick: "Úsalo en tu próximo mensaje",
      mcpTitle:
        "Tus conectores. Desactivados en este chat hasta que actives uno; Mokun también puede activarlos cuando haga falta.",
      noSkills: "No hay skills instalados",
      noDescription: "Sin descripción",
      loadingServers: "Cargando conectores…",
      noMcp:
        "No hay conectores configurados. Añádelos en la página Conectores para usarlos en este chat."
    },
    queue: {
      updateFailed: "No se pudo actualizar el mensaje en cola.",
      steeringItem: "Mensaje a la espera del paso actual",
      item: "Mensaje en cola",
      itemText: "Texto del mensaje en cola",
      editHint: "Intro para guardar, Esc para cancelar",
      attachmentOnly: "(adjunto)",
      attachments_one: "{{count}} adjunto",
      attachments_many: "{{count}} de adjuntos",
      attachments_other: "{{count}} adjuntos",
      save: "Guardar el mensaje en cola",
      steerItem: "Atender ya el mensaje en cola",
      steering: "Se atiende tras este paso",
      steer: "Atender ya",
      edit: "Editar el mensaje en cola",
      remove: "Quitar el mensaje en cola",
      header: "En cola",
      headerCount: "En cola · {{n}}",
      list: "Mensajes en cola"
    },
    send: {
      send: "Enviar",
      disconnected: "El runtime no está conectado",
      queue: "Poner en cola",
      queueHint: "Poner en cola: se envía cuando termine este turno",
      stop: "Detener",
      stopping: "Deteniendo la generación"
    },
    dictation: {
      dictate: "Dictar"
    },
    context: {
      assumedNote:
        "El servidor no indicó su ventana de contexto, así que se supone este tamaño. Ajústalo en Ajustes › Avanzado › Contexto si no es correcto.",
      meter: "Contexto {{used}} / {{max}} tokens ({{pct}} %)",
      meterAssumed: "{{label}}. {{note}}"
    },
    mention: {
      title: "Referencia de archivo",
      keys: "↑↓ navegar · {{enter}} elegir · {{esc}} cerrar",
      typeToSearch: "Escribe para buscar archivos",
      noMatches: "No hay archivos que coincidan",
      list: "Referencias a archivos"
    },
    folderIndex: {
      folder: "Carpeta",
      overallProgress: "Progreso total",
      stageLabel: "{{title}}, {{state}}, {{progress}}",
      stateDone: "listo",
      stateActive: "en curso",
      stateWaiting: "en espera",
      stageProgress: "Progreso: {{title}}",
      why: "¿Por qué tarda un rato?",
      unreadable_one: "No se pudo leer {{count}} archivo",
      unreadable_many: "No se pudieron leer {{count}} de archivos",
      unreadable_other: "No se pudieron leer {{count}} archivos",
      partial_one: "{{count}} archivo se leyó solo en parte",
      partial_many: "{{count}} de archivos se leyeron solo en parte",
      partial_other: "{{count}} archivos se leyeron solo en parte",
      resume: "Reanudar",
      pause: "Pausar"
    },
    transcription: {
      failed: "El cambio no se aplicó. Inténtalo de nuevo.",
      confirmTitle: "¿Transcribir las grabaciones de esta carpeta?",
      transcribe: "Transcribir",
      stop: "Dejar de transcribir",
      makeSearchable: "Preparar para buscar…"
    },
    git: {
      checksRunning: "Comprobaciones en curso",
      checksPassing: "Comprobaciones superadas",
      checksFailing: "Comprobaciones fallidas",
      conflicted: "Tiene conflictos con su rama base",
      careElsewhere: "Otro chat se ocupa de ella",
      repository: "Repositorio",
      pullRequest: "Pull request #{{number}}",
      openPullRequest: "Abrir la pull request #{{number}}",
      moreActions: "Más acciones de Git",
      actions: "Acciones de Git",
      actionFailed: "No se pudo iniciar la acción.",
      lookAfter: "Ocuparse de él",
      lookingAfter: "Ocupándose de él",
      lookAfterTitle: "Ocuparse de #{{number}}",
      lookAfterText:
        "Consulta GitHub cada pocos minutos, hace commit de lo que cambia y no publica comentarios allí por su cuenta. Termina cuando la pull request se fusiona o se cierra, y se detiene mientras Mokun no esté en marcha.",
      fixChecks: "Arreglar las comprobaciones fallidas",
      answerComments: "Atender los comentarios de revisión",
      pushWithoutAsking: "Hacer push sin preguntar",
      start: "Empezar",
      stopLookingAfter: "Dejar de ocuparse de él",
      stuckChecks: "Volvió a fallar tras una corrección: {{checks}}",
      unreachable: "Ahora mismo no se puede acceder a GitHub"
    },
    prNews: {
      checkFailed: "Comprobación fallida",
      inPullRequest: "en #{{number}}",
      commented: "{{author}} comentó en #{{number}}"
    },
    html: {
      badge: "HTML",
      copySource: "Copiar el código HTML",
      collapsePreview: "Contraer la vista previa",
      expandPreview: "Ampliar vista previa",
      showSource: "Mostrar el código fuente",
      render: "Renderizar HTML",
      code: "Código",
      previewFrame: "Vista previa HTML"
    },
    markdown: {
      copyCode: "Copiar código",
      footnotes: "Notas al pie",
      imageUnavailable: "Imagen no disponible",
      taskItem: "Tarea",
      math: "fórmula",
      mathFailed: "fórmula: no se pudo renderizar, se muestra el código"
    },
    diagram: {
      label: "Diagrama",
      showDiagram: "Mostrar diagrama",
      showCode: "Mostrar código",
      copySource: "Copiar código del diagrama",
      export: "Exportar diagrama",
      exportSvg: "Guardar como SVG",
      exportPng: "Guardar como PNG (2×)",
      exportFailed: "No se pudo exportar el diagrama.",
      openViewer: "Abrir en el visor",
      showAll: "Mostrar todo",
      showLess: "Mostrar menos",
      failed: "No se pudo dibujar este diagrama.",
      viewer: "Visor de diagramas",
      zoomIn: "Acercar",
      zoomOut: "Alejar",
      fit: "Ajustar",
      actualSize: "100 %"
    },
    mcpApp: {
      stageFailed: "No se pudo preparar la vista.",
      openLinkTitle: "Esta vista quiere abrir un enlace",
      unavailable: "Vista no disponible: {{reason}}",
      loading: "Cargando la vista de {{tool}}…",
      frame: "Vista de {{tool}}",
      failed: "La vista falló."
    },
    messages: {
      ranTool: "Se ejecutó {{tool}}",
      toolResult: "Resultado de la herramienta",
      menu: "Acciones del mensaje"
    },
    outline: {
      chapter: "Capítulo: {{title}}",
      sideTaskDismissed: "Tarea sugerida descartada: {{title}}",
      requestFailed: "La solicitud no llegó a la app.",
      prompt: "Prompt",
      startedInNewChat: "Iniciada en un chat nuevo",
      startTask: "Iniciar tarea",
      dismiss: "Descartar",
      toc: "Índice de la conversación"
    },
    emailDraft: {
      title: "Borrador de correo",
      copy: "Copiar",
      copied: "Copiado",
      openInMail: "Abrir en Mail",
      to: "Para",
      cc: "Cc",
      bcc: "Cco",
      subject: "Asunto",
      body: "Mensaje",
      bodyPlaceholder: "Escribe tu mensaje",
      addRecipients: "Añadir destinatarios",
      saveFailed: "No se pudo guardar el borrador.",
      openFailed: "No se pudo abrir la app de correo."
    },
    followUps: {
      label: "Preguntas sugeridas",
      sendFailed: "No se pudo enviar el mensaje."
    },
    places: {
      mapLabel: "Mapa de los lugares de la lista",
      lookupNotice: "Lugares buscados con OpenStreetMap",
      lookupSettings: "Ajustes",
      title: "Lugares",
      appleMaps: "Apple Maps",
      googleMaps: "Google Maps",
      openPlaceIn: "Abrir {{place}} en {{app}}"
    },
    reference: {
      remove: "Quitar la referencia {{reference}}"
    },
    overview: {
      context: "Contexto",
      window: "Ventana de contexto",
      windowAssumed: "{{used}} / {{max}} (supuesto)",
      idle: "Inactivo",
      usage: "Uso"
    },
    slash: {
      title: "Comandos",
      list: "Comandos de barra",
      none: "Ningún comando coincide",
      off: "desactivado"
    },
    subAgent: {
      stop: "Detener este subagente",
      stopFailed: "No se pudo detener el subagente",
      showSteps: "Mostrar los pasos de {{name}}",
      details: "Detalles de {{name}}",
      explore: "Exploración",
      general: "General",
      steps: "Pasos",
      omittedSteps_one: "{{count}} paso anterior no se muestra",
      omittedSteps_many: "{{count}} de pasos anteriores no se muestran",
      omittedSteps_other: "{{count}} pasos anteriores no se muestran",
      noSteps: "No se registraron pasos de herramientas.",
      stepsOf: "Pasos de {{name}}"
    },
    todos: {
      title: "Tareas",
      progress: "{{done}}/{{total}} hechas",
      next: "Después"
    },
    tool: {
      diff: "Diff",
      before: "Antes",
      after: "Después",
      showMore: "Mostrar más · quedan {{count}}",
      inlineDiff: "Cambiar a diff integrado",
      sideBySideDiff: "Cambiar a diff en paralelo"
    },
    find: {
      noMatches: "Sin coincidencias",
      position: "Mensaje {{index}} de {{total}}",
      label: "Buscar en la conversación",
      previous: "Coincidencia anterior",
      next: "Coincidencia siguiente",
      close: "Cerrar búsqueda"
    },
    createdFiles: {
      downloaded: "Se guardó «{{name}}»",
      download: "Descargar",
      browser: "Navegador",
      revealFailed: "No se pudo mostrar {{name}} en su carpeta.",
      downloadFailed: "No se pudo descargar {{name}}.",
      browserFailed: "No se pudo abrir {{name}} en el navegador.",
      openFailed: "No se pudo abrir {{name}}."
    },
    filesChanged: {
      undoFailed: "No se pudo deshacer {{name}}. Detén la generación e inténtalo de nuevo.",
      openFailed: "No se pudo abrir ese archivo en el editor.",
      fileCount_one: "{{count}} archivo",
      fileCount_many: "{{count}} de archivos",
      fileCount_other: "{{count}} archivos",
      expandAll: "Expandir todo",
      collapseAll: "Contraer todo",
      undoneCount_one: "{{count}} deshecho",
      undoneCount_many: "{{count}} de deshechos",
      undoneCount_other: "{{count}} deshechos",
      loadingDiffs: "Cargando diferencias…",
      reviewLabel: "Revisar cambios en archivos",
      review: "Revisar",
      changes: "Cambios",
      undone: "Deshecho",
      stashed: "En el stash",
      undoing: "Deshaciendo…",
      undo: "Deshacer"
    },
    turn: {
      working: "Trabajando…",
      workingLabel: "Trabajando",
      failed: "Error",
      done: "Listo",
      liveExcerpt:
        "Se muestra el último fragmento en vivo. El razonamiento completo estará disponible al terminar, cuando expandas este turno.",
      steps_one: "{{count}} paso",
      steps_many: "{{count}} de pasos",
      steps_other: "{{count}} pasos",
      earlierSteps_one: "{{count}} paso anterior",
      earlierSteps_many: "{{count}} de pasos anteriores",
      earlierSteps_other: "{{count}} pasos anteriores",
      moreTargets: "{{targets}} y {{count}} más",
      expandAll: "Expandir todo",
      loadingThinking: "Cargando el razonamiento completo…",
      thinkingLoadFailed: "No se pudo cargar el razonamiento completo.",
      currentActivity: "Actividad actual",
      times: "{{title}}, {{n}} veces",
      explored: "Explorado",
      exploring: "Explorando…",
      stopCommand: "Detener este comando",
      stopCommandFailed: "No se pudo detener el comando",
      runEdits_one: "{{count}} edición",
      runEdits_many: "{{count}} de ediciones",
      runEdits_other: "{{count}} ediciones",
      runSearches_one: "{{count}} búsqueda",
      runSearches_many: "{{count}} de búsquedas",
      runSearches_other: "{{count}} búsquedas",
      runThoughts_one: "{{count}} pensamiento",
      runThoughts_many: "{{count}} de pensamientos",
      runThoughts_other: "{{count}} pensamientos",
      runChecked: "Comprobado",
      runCheckedBrowser: "Comprobado en el navegador",
      runRound: "Ronda {{n}}",
      retries_one: "{{count}} reintento",
      retries_many: "{{count}} de reintentos",
      retries_other: "{{count}} reintentos"
    },
    stepImage: {
      open: "Abrir {{name}} en grande",
      lightbox: "Vista previa de {{name}}",
      unavailable: "La imagen ya no está disponible"
    },
    stepDetail: {
      keyFindings: "Hallazgos clave",
      showAll: "Mostrar todo",
      exitCode: "Código de salida {{code}}",
      loadFailed: "No se pudo cargar el texto completo.",
      checkPassed: "Superada",
      checkFailed: "Fallida"
    },
    documents: {
      list: "Documentos adjuntos",
      attachedImage: "Imagen adjunta",
      openImage: "Abrir la imagen {{name}}",
      attachedDocument: "Documento adjunto",
      kCharsRead: "{{thousands}} mil caracteres leídos",
      charsRead_one: "{{count}} carácter leído",
      charsRead_many: "{{count}} de caracteres leídos",
      charsRead_other: "{{count}} caracteres leídos"
    },
    user: {
      stopBeforeEdit: "Detén la generación antes de editar un mensaje",
      editFailed: "No se pudo aplicar la edición.",
      you: "Tú",
      showLess: "Mostrar menos ↑",
      showMore: "Mostrar más →",
      fromChat: "Mensaje del chat «{{title}}»",
      fromOtherChat: "Mensaje de otro chat"
    },
    actions: {
      copy: "Copiar",
      editHelp: "Editar y reenviar desde este mensaje",
      rewindConfirmTitle: "¿Restaurar el punto de control?",
      rewindConfirmMessage:
        "Los archivos del proyecto vuelven al estado anterior a este mensaje y la conversación retrocede hasta este punto. Los puntos de control posteriores también se deshacen.",
      rewindConfirmButton: "Restaurar archivos y conversación",
      changedFilesTitle: "¿Sobrescribir los cambios más recientes?",
      changedFilesMessage: "Modificado fuera de este chat desde su última edición:",
      changedFilesMore: "y {{count}} más",
      changedFilesOverwrite: "Sobrescribir",
      changedFilesKeep: "Conservar cambios",
      rewindHelp: "Restaurar los archivos del proyecto y la conversación a antes de este mensaje",
      rewindFiles: "Archivos que cambian:",
      rewindCommitted:
        "Archivos que cambian aunque se hayan confirmado en un commit desde entonces. Los commits se conservan y las versiones anteriores aparecen como cambios sin confirmar:",
      rewindNoFiles: "Este chat no ha cambiado ningún archivo del proyecto desde este mensaje.",
      rewindUndoable: "Puedes deshacerlo hasta que envíes el siguiente mensaje.",
      rewindFinal: "No se puede deshacer.",
      undoRewind: "Deshacer",
      undoRewindHelp: "Recuperar los archivos y mensajes que quitó esta restauración",
      deferred: "Texto completo al expandir",
      showFullMessage: "Mostrar mensaje completo",
      loadingFullMessage: "Cargando el mensaje completo…",
      fullMessageFailed: "No se pudo cargar el mensaje completo",
      regenerateFailed: "No se pudo regenerar la respuesta.",
      stopReading: "Dejar de leer",
      readAloud: "Leer en voz alta",
      copyAsMarkdown: "Copiar como Markdown",
      copyMessage: "Copiar mensaje",
      forkShort: "Bifurcar",
      copyFailed: "No se pudo copiar al portapapeles."
    },
    placeholders: {
      code: {
        sharpFix: "Pide una corrección puntual y precisa",
        weirdBit: "Señálame la parte que se comporta raro",
        smoother: "Cuéntame qué debería sentirse más fluido",
        hunch: "Comparte un archivo, una sospecha o un error",
        carefulPass: "Pide una revisión cuidadosa",
        messyPart: "Pásame la parte enredada"
      },
      chat: {
        askAnything: "Pregunta lo que quieras",
        halfFormed: "Empieza con esa idea aún a medio formar",
        circling: "Suelta esa pregunta a la que le das vueltas",
        plainWords: "Cuéntamelo con tus propias palabras",
        usefulVersion: "Pide la versión directa y práctica",
        messyIdea: "Trae una idea desordenada y la ordenamos",
        makeSense: "Vamos a ponerle orden juntos",
        untangling: "¿Qué vamos a desenredar hoy?"
      },
      codeFallback: "Pídele a Mokun que revise, edite o explique este proyecto",
      design: {
        polished: "¿Qué te gustaría pulir un poco más?",
        awkward: "Señálame la parte que no termina de encajar",
        calmer: "Pide una versión más serena",
        feelsOff: "Dime qué todavía no te convence",
        describeChange: "Describe un cambio…"
      },
      research: {
        verifyNext: "¿Qué verificamos a continuación?",
        sourced: "Pide la respuesta con fuentes",
        lookUp: "Dime qué quieres que investigue",
        receipts: "Haz la pregunta y lo respaldo con pruebas"
      },
      bug: {
        misbehave: "¿Dónde falla o hace algo raro?",
        symptom: "Cuéntame qué está pasando exactamente",
        failingPath: "Indícame el flujo donde falla",
        reliableFix: "Pide la solución sencilla y confiable"
      }
    },
    whiteboard: {
      openFailed: "Mokun no pudo abrir esta pizarra.",
      opening: "Abriendo la pizarra…",
      saved: "Guardado en Mokun",
      saveFailed: "Error al guardar",
      exportFailed: "Error al exportar",
      exported: "Se guardó {{name}} junto a la pizarra"
    },
    collapse: {
      thinkingSeconds: "Pensando durante {{seconds}} s",
      thinkingMinutes: "Pensando durante {{minutes}} min {{seconds}} s",
      thoughtSeconds: "Pensó durante {{seconds}} s",
      thoughtMinutes: "Pensó durante {{minutes}} min {{seconds}} s"
    },
    remedyOpenProviders: "Abrir proveedores",
    remedyPickModel: "Elegir otro modelo",
    failureContinue: "Continuar",
    failureContinuing: "Continuando…"
  },
  fr: {
    common: {
      retry: "Réessayer",
      loading: "Chargement…",
      open: "Ouvrir",
      cancel: "Annuler",
      copied: "Copié",
      copiedBang: "Copié !",
      retrying: "Nouvelle tentative…",
      paneLoadFailed: "Impossible de charger cette vue."
    },
    thinking: {
      toggle: "Afficher ou masquer la réflexion",
      thought: "Réflexion",
      level: "Niveau de réflexion",
      levelHelp: "Niveau de réflexion (défini par le fournisseur)",
      levelFixed: "Ce modèle ne propose pas de réglage de la réflexion.",
      thinking: "Réflexion…",
      thinkingTitle: "Réfléchit",
      showFull: "Afficher toute la réflexion",
      showLess: "Afficher moins"
    },
    attachments: {
      readFailed: "Impossible de lire le fichier",
      list: "Pièces jointes",
      uploading: "Envoi…",
      limited: "Limité : {{message}}",
      uploadFailed: "Échec de l’envoi",
      retryNamed: "Réessayer {{name}}",
      openNamed: "Aperçu de {{name}}",
      removeNamed: "Retirer {{name}}",
      folderRejected:
        "Impossible de joindre des dossiers — utilisez le bouton du dossier de travail pour que Mokun puisse lire « {{name}} ».",
      tooMany: "Trop de fichiers en une fois",
      unavailable: "Fichier indisponible"
    },
    terminal: {
      drawer: "Terminal inférieur",
      resize: "Redimensionner le terminal"
    },
    canvas: {
      previewDesktopOnly: "L’aperçu est disponible dans l’app de bureau.",
      previewFailed: "Échec de l’aperçu",
      source: "Source",
      viewMode: "Affichage",
      preview: "Aperçu",
      renderingPages: "Rendu des pages…",
      noPreview: "Aucun aperçu",
      pages: "Pages",
      page: "Page {{page}}",
      rendering: "Rendu…",
      showMorePages: "Afficher plus de pages ({{shown}} sur {{total}})",
      previewUnavailable: "Aperçu indisponible",
      tablesNeedRuntime: "Les tableaux nécessitent le runtime.",
      pagesNeedRuntime: "Les pages nécessitent le runtime.",
      readingTable: "Lecture du tableau…",
      readingNotebook: "Lecture du carnet…",
      notebook: "Carnet",
      notebookImage: "Image du carnet",
      noTable: "Aucun tableau",
      sheet: "Feuille",
      row: "Ligne",
      comparing: "Comparaison…",
      noChangesToShow: "Aucune modification à afficher",
      newInThisChat: "Nouveau dans ce chat",
      noDifferences: "Aucune différence",
      whatChanged: "Ce qui a changé",
      playbackDesktopOnly: "La lecture est disponible dans l’app de bureau.",
      recording: "Enregistrement",
      transcript: "Transcription",
      lookingForTranscript: "Recherche d’une transcription…",
      noTranscript: "Aucune transcription",
      noTranscriptYet: "Pas encore de transcription",
      playFromHere: "Lire à partir d’ici",
      title: "Canvas",
      whiteboard: "Tableau blanc",
      htmlPage: "Page HTML",
      nothingPinned: "Rien d’épinglé",
      showFile: "Afficher le fichier",
      close: "Fermer le Canvas",
      emptyTitle: "Pas encore de Canvas",
      emptyText: "Ouvrez un fichier de ce chat pour l’afficher à côté de la conversation.",
      markdown: "Markdown",
      table: "Tableau",
      switchCanvas: "Changer de Canvas",
      more: "Plus",
      goneTitle: "Le fichier a disparu",
      goneText: "{{name}} n’est plus sur le disque. Ouvrez un autre fichier de ce chat.",
      missingFile: "Fichier manquant",
      position: "{{kind}} · fichier {{index}} sur {{total}}"
    },
    emptyState: {
      chat: {
        thinkTitle: "Réfléchir à fond",
        thinkCopy:
          "Transformez une idée à peine ébauchée en quelque chose qui vaut la peine d’être gardé.",
        readTitle: "Lire un fichier…",
        makeTitle: "Créer une page",
        makeCopy: "Rédigez un petit fichier : HTML, texte ou tableau soigné."
      },
      incognito: {
        notSavedTitle: "Non enregistré",
        notSavedCopy: "N’apparaît jamais dans la barre latérale, la recherche ni une sauvegarde.",
        notRememberedTitle: "Non mémorisé",
        notRememberedCopy: "Mokun n’ajoutera aucun souvenir et n’apprendra rien de ce chat.",
        goneTitle: "Disparaît après",
        goneCopy: "Les fichiers envoyés et ceux qu’il a créés sont supprimés avec lui.",
        heroTitle: "Chat incognito. Rien n’est conservé."
      },
      code: {
        reviewTitle: "Relire",
        reviewCopy: "Repérez les points sensibles de ce projet.",
        fixTitle: "Corriger un bug",
        fixCopy: "Expliquez ce bug et corrigez-le.",
        shipTitle: "Concrétiser une idée",
        shipCopy: "Transformez cette idée brute en code."
      }
    },
    timeline: {
      transcript: "Conversation",
      jumpToLatest: "Aller au plus récent"
    },
    sandboxSetup: {
      title: "Configuration unique pour les commandes",
      text: "Pour exécuter des commandes en toute sécurité dans vos projets, Windows configure une fois un compte isolé. Les droits d’administrateur sont demandés une seule fois, puis cela vaut pour tous les projets.",
      action: "Configurer maintenant",
      busy: "Configuration…",
      cancelled:
        "La configuration a été annulée à la demande d’administrateur. Les commandes restent bloquées tant qu’elle n’a pas eu lieu.",
      failed: "Échec de la configuration : {{error}}"
    },
    view: {
      chat: "Chat",
      dropFiles: "Déposez des fichiers à joindre",
      reconnecting: "Reconnexion — chargement de la conversation complète…",
      attachFiles: "Joindre des fichiers",
      loadEarlier: "Charger les messages précédents",
      resume: "Reprendre la génération",
      resumeHint: "Reprendre la génération suspendue",
      resuming: "Reprise…",
      resumeFailed: "La génération n’a pas pu reprendre."
    },
    citations: {
      source: "Source {{number}}",
      sources: "Sources",
      openSource: "Ouvrir la source {{domain}}"
    },
    pet: {
      label: "Mascotte de bureau : {{pose}}",
      sleepGlyph: "z"
    },
    composer: {
      model: "Modèle",
      modelTitle: "Modèle : {{model}}",
      attachmentsUploading: "Les pièces jointes sont encore en cours d’envoi",
      sendFailed: "Échec de l’envoi",
      draftKept: "{{error}} — votre brouillon a été conservé.",
      mayHaveArrived:
        "Ce message est peut-être déjà arrivé. Vérifiez le chat avant de le renvoyer.",
      stopFailed: "La réponse n’a pas pu être arrêtée.",
      thinkingFailed: "Le niveau de réflexion n’a pas pu être modifié.",
      connecting: "Connexion…",
      attachFile: "Joindre un fichier",
      message: "Message",
      chooseModel: "Choisir un modèle"
    },
    addMenu: {
      back: "Retour",
      add: "Ajouter",
      title: "Ajouter à ce message",
      help: "Joindre des fichiers, choisir un dossier, des skills ou des connecteurs",
      attachSubtitle: "Images, PDF, documents, code"
    },
    folder: {
      working: "Dossier de travail",
      change: "Changer de dossier de travail",
      changeNamed: "Changer de dossier de travail ({{folder}})",
      showNamed: "Afficher le dossier de travail ({{folder}})",
      workIn: "Travailler dans un dossier",
      workInHint: "Autoriser Mokun à lire et écrire dans un dossier local",
      remove: "Retirer le dossier de travail"
    },
    approval: {
      mode: "Mode d’approbation",
      modeTitle: "{{label}} — {{help}}",
      menuHeading: "Ce que l’agent peut faire dans ce chat sans demander.",
      failed: "Impossible d’approuver le plan.",
      planApproval: "Approbation du plan",
      planMode: "Mode plan",
      planPaused: "Les modifications sont en pause jusqu’à ce que vous approuviez le plan.",
      approveHint: "Passer à Accepter les modifications et laisser l’agent continuer",
      approving: "Approbation…",
      approve: "Approuver le plan",
      approveSteps: "Approuver {{taken}} étapes sur {{total}}",
      untickSteps: "Décochez une étape pour l’écarter.",
      requestChanges: "Demander des modifications",
      feedbackPlaceholder: "Que faut-il changer dans le plan ?",
      sendingFeedback: "Envoi…"
    },
    pickers: {
      skills: "Skills",
      skillsActiveHelp:
        "Actifs pendant ce tour : {{names}}. Les instructions des skills figurent dans le contexte du modèle ; les outils de fichiers et de shell sont activés si nécessaire.",
      mcp: "Connecteurs",
      mcpHelp: "Connecteurs : {{summary}}",
      mcpServers: "Connecteurs",
      manageSkills: "Gérer les skills…",
      manageMcp: "Gérer les connecteurs…",
      manageModels: "Gérer les modèles…",
      modelContext: "{{size}} de contexte",
      modelLocal: "Local",
      modelNotLoaded: "Non chargé",
      noModels:
        "Aucun modèle dans le catalogue pour l’instant. Cochez des modèles dans Fournisseurs pour les afficher ici.",
      loadingSkills: "Chargement des skills…",
      noneInstalled: "Aucun installé",
      offInChat: "Désactivés dans ce chat",
      skillsTitle:
        "Choisissez un skill pour votre prochain message. Mokun en charge aussi un de lui-même quand il convient.",
      skillsPick: "À utiliser dans votre prochain message",
      mcpTitle:
        "Vos connecteurs. Désactivés dans ce chat tant que vous n’en activez pas un — Mokun peut aussi les activer au besoin.",
      noSkills: "Aucun skill installé",
      noDescription: "Aucune description",
      loadingServers: "Chargement des connecteurs…",
      noMcp:
        "Aucun connecteur configuré. Ajoutez-en sur la page Connecteurs pour les utiliser dans ce chat."
    },
    queue: {
      updateFailed: "Impossible de mettre à jour le message en file d’attente.",
      steeringItem: "Message en attente de l’étape en cours",
      item: "Message en file d’attente",
      itemText: "Texte du message en attente",
      editHint: "Entrée pour enregistrer, Échap pour annuler",
      attachmentOnly: "(pièce jointe)",
      attachments_one: "{{count}} pièce jointe",
      attachments_many: "{{count}} de pièces jointes",
      attachments_other: "{{count}} pièces jointes",
      save: "Enregistrer le message en attente",
      steerItem: "Prendre en compte le message en attente",
      steering: "Après cette étape",
      steer: "Prendre en compte",
      edit: "Modifier le message en attente",
      remove: "Retirer le message en file d’attente",
      header: "En file d’attente",
      headerCount: "En file d’attente · {{n}}",
      list: "Messages en attente"
    },
    send: {
      send: "Envoyer",
      disconnected: "Le runtime n’est pas connecté",
      queue: "Mettre en file d’attente",
      queueHint: "Mettre en file d’attente — envoyé à la fin de ce tour",
      stop: "Arrêter",
      stopping: "Arrêt de la génération"
    },
    dictation: {
      dictate: "Dicter"
    },
    context: {
      assumedNote:
        "Le serveur n’a pas indiqué sa fenêtre de contexte, cette taille est donc supposée. Réglez-la dans Paramètres › Avancé › Contexte si elle est incorrecte.",
      meter: "Contexte {{used}} / {{max}} tokens ({{pct}} %)",
      meterAssumed: "{{label}} — {{note}}"
    },
    mention: {
      title: "Référence de fichier",
      keys: "↑↓ naviguer · {{enter}} choisir · {{esc}} fermer",
      typeToSearch: "Saisissez pour rechercher des fichiers",
      noMatches: "Aucun fichier correspondant",
      list: "Références de fichiers"
    },
    folderIndex: {
      folder: "Dossier",
      overallProgress: "Progression globale",
      stageLabel: "{{title}}, {{state}}, {{progress}}",
      stateDone: "terminé",
      stateActive: "en cours",
      stateWaiting: "en attente",
      stageProgress: "Progression : {{title}}",
      why: "Pourquoi cela prend-il du temps ?",
      unreadable_one: "{{count}} fichier n’a pas pu être lu",
      unreadable_many: "{{count}} de fichiers n’ont pas pu être lus",
      unreadable_other: "{{count}} fichiers n’ont pas pu être lus",
      partial_one: "{{count}} fichier a été lu partiellement",
      partial_many: "{{count}} de fichiers ont été lus partiellement",
      partial_other: "{{count}} fichiers ont été lus partiellement",
      resume: "Reprendre",
      pause: "Suspendre"
    },
    transcription: {
      failed: "La modification n’a pas abouti — réessayez.",
      confirmTitle: "Transcrire les enregistrements de ce dossier ?",
      transcribe: "Transcrire",
      stop: "Arrêter la transcription",
      makeSearchable: "Indexer…"
    },
    git: {
      checksRunning: "Vérifications en cours",
      checksPassing: "Vérifications réussies",
      checksFailing: "Vérifications en échec",
      conflicted: "En conflit avec sa branche de base",
      careElsewhere: "Un autre chat s’en occupe",
      repository: "Dépôt",
      pullRequest: "Pull request n° {{number}}",
      openPullRequest: "Ouvrir la pull request n° {{number}}",
      moreActions: "Autres actions Git",
      actions: "Actions Git",
      actionFailed: "Impossible de lancer l’action.",
      lookAfter: "S’en occuper",
      lookingAfter: "Suivi en cours",
      lookAfterTitle: "S’occuper de la n° {{number}}",
      lookAfterText:
        "Consulte GitHub toutes les quelques minutes, commite ses modifications et n’y publie aucun commentaire de lui-même. S’arrête quand la pull request est fusionnée ou fermée, et se met en pause quand Mokun n’est pas ouvert.",
      fixChecks: "Corriger les vérifications en échec",
      answerComments: "Traiter les commentaires de revue",
      pushWithoutAsking: "Pousser sans demander",
      start: "Démarrer",
      stopLookingAfter: "Ne plus s’en occuper",
      stuckChecks: "Nouvel échec après une correction : {{checks}}",
      unreachable: "GitHub est injoignable pour le moment"
    },
    prNews: {
      checkFailed: "Échec de la vérification",
      inPullRequest: "dans la n° {{number}}",
      commented: "{{author}} a commenté la n° {{number}}"
    },
    html: {
      badge: "HTML",
      copySource: "Copier le code HTML",
      collapsePreview: "Réduire l’aperçu",
      expandPreview: "Agrandir l’aperçu",
      showSource: "Afficher le code source",
      render: "Afficher le rendu HTML",
      code: "Code",
      previewFrame: "Aperçu HTML"
    },
    markdown: {
      copyCode: "Copier le code",
      footnotes: "Notes de bas de page",
      imageUnavailable: "Image indisponible",
      taskItem: "Tâche",
      math: "formule",
      mathFailed: "formule — rendu impossible, affichage de la source"
    },
    diagram: {
      label: "Diagramme",
      showDiagram: "Afficher le diagramme",
      showCode: "Afficher le code",
      copySource: "Copier la source du diagramme",
      export: "Exporter le diagramme",
      exportSvg: "Enregistrer en SVG",
      exportPng: "Enregistrer en PNG (2×)",
      exportFailed: "Le diagramme n’a pas pu être exporté.",
      openViewer: "Ouvrir dans la visionneuse",
      showAll: "Tout afficher",
      showLess: "Afficher moins",
      failed: "Ce diagramme n’a pas pu être dessiné.",
      viewer: "Visionneuse de diagrammes",
      zoomIn: "Zoom avant",
      zoomOut: "Zoom arrière",
      fit: "Ajuster",
      actualSize: "100 %"
    },
    mcpApp: {
      stageFailed: "Impossible de préparer la vue.",
      openLinkTitle: "Cette vue veut ouvrir un lien",
      unavailable: "Vue indisponible : {{reason}}",
      loading: "Chargement de la vue {{tool}}…",
      frame: "Vue {{tool}}",
      failed: "La vue a échoué."
    },
    messages: {
      ranTool: "{{tool}} exécuté",
      toolResult: "Résultat de l’outil",
      menu: "Actions du message"
    },
    outline: {
      chapter: "Chapitre : {{title}}",
      sideTaskDismissed: "Tâche suggérée ignorée : {{title}}",
      requestFailed: "La requête n’a pas atteint l’app.",
      prompt: "Prompt",
      startedInNewChat: "Lancée dans un nouveau chat",
      startTask: "Lancer la tâche",
      dismiss: "Ignorer",
      toc: "Plan de la conversation"
    },
    emailDraft: {
      title: "Brouillon d’e-mail",
      copy: "Copier",
      copied: "Copié",
      openInMail: "Ouvrir dans Mail",
      to: "À",
      cc: "Cc",
      bcc: "Cci",
      subject: "Objet",
      body: "Message",
      bodyPlaceholder: "Rédigez votre message",
      addRecipients: "Ajouter des destinataires",
      saveFailed: "Impossible d’enregistrer le brouillon.",
      openFailed: "Impossible d’ouvrir l’application de messagerie."
    },
    followUps: {
      label: "Suites suggérées",
      sendFailed: "Impossible d’envoyer le message."
    },
    places: {
      mapLabel: "Carte des lieux de la liste",
      lookupNotice: "Lieux recherchés via OpenStreetMap",
      lookupSettings: "Paramètres",
      title: "Lieux",
      appleMaps: "Apple Plans",
      googleMaps: "Google Maps",
      openPlaceIn: "Ouvrir {{place}} dans {{app}}"
    },
    reference: {
      remove: "Retirer la référence {{reference}}"
    },
    overview: {
      context: "Contexte",
      window: "Fenêtre",
      windowAssumed: "{{used}} / {{max}} (supposé)",
      idle: "Inactif",
      usage: "Utilisation"
    },
    slash: {
      title: "Commandes",
      list: "Commandes slash",
      none: "Aucune commande correspondante",
      off: "désactivé"
    },
    subAgent: {
      stop: "Arrêter ce sous-agent",
      stopFailed: "Impossible d’arrêter le sous-agent",
      showSteps: "Afficher les étapes de {{name}}",
      details: "Détails de {{name}}",
      explore: "Exploration",
      general: "Généraliste",
      steps: "Étapes",
      omittedSteps_one: "{{count}} étape antérieure masquée",
      omittedSteps_many: "{{count}} d’étapes antérieures masquées",
      omittedSteps_other: "{{count}} étapes antérieures masquées",
      noSteps: "Aucune étape d’outil enregistrée.",
      stepsOf: "Étapes de {{name}}"
    },
    todos: {
      title: "Tâches",
      progress: "{{done}}/{{total}} terminées",
      next: "Ensuite"
    },
    tool: {
      diff: "Diff",
      before: "Avant",
      after: "Après",
      showMore: "Afficher plus · {{count}} restantes",
      inlineDiff: "Passer au diff intégré",
      sideBySideDiff: "Passer au diff côte à côte"
    },
    find: {
      noMatches: "Aucun résultat",
      position: "Message {{index}} sur {{total}}",
      label: "Rechercher dans la conversation",
      previous: "Résultat précédent",
      next: "Résultat suivant",
      close: "Fermer la recherche"
    },
    createdFiles: {
      downloaded: "«\u202f{{name}}\u202f» enregistré",
      download: "Télécharger",
      browser: "Navigateur",
      revealFailed: "Impossible d’afficher {{name}} dans son dossier.",
      downloadFailed: "Impossible de télécharger {{name}}.",
      browserFailed: "Impossible d’ouvrir {{name}} dans le navigateur.",
      openFailed: "Impossible d’ouvrir {{name}}."
    },
    filesChanged: {
      undoFailed: "Impossible d’annuler {{name}}. Arrêtez la génération et réessayez.",
      openFailed: "Impossible d’ouvrir ce fichier dans l’éditeur.",
      fileCount_one: "{{count}} fichier",
      fileCount_many: "{{count}} de fichiers",
      fileCount_other: "{{count}} fichiers",
      expandAll: "Tout développer",
      collapseAll: "Tout réduire",
      undoneCount_one: "{{count}} annulé",
      undoneCount_many: "{{count}} annulés",
      undoneCount_other: "{{count}} annulés",
      loadingDiffs: "Chargement des diffs…",
      reviewLabel: "Examiner les modifications de fichiers",
      review: "Relire",
      changes: "Modifications",
      undone: "Annulé",
      stashed: "Dans le stash",
      undoing: "Annulation…",
      undo: "Annuler"
    },
    turn: {
      working: "En cours…",
      workingLabel: "Travaille",
      failed: "Échec",
      done: "Terminé",
      liveExcerpt:
        "Affichage du dernier extrait en direct. La réflexion complète sera disponible à la fin, lorsque vous déplierez ce tour.",
      steps_one: "{{count}} étape",
      steps_many: "{{count}} d’étapes",
      steps_other: "{{count}} étapes",
      earlierSteps_one: "{{count}} étape précédente",
      earlierSteps_many: "{{count}} d’étapes précédentes",
      earlierSteps_other: "{{count}} étapes précédentes",
      moreTargets: "{{targets}} et {{count}} de plus",
      expandAll: "Tout développer",
      loadingThinking: "Chargement de la réflexion complète…",
      thinkingLoadFailed: "Impossible de charger la réflexion complète.",
      currentActivity: "Activité en cours",
      times: "{{title}}, {{n}} fois",
      explored: "Exploré",
      exploring: "Exploration…",
      stopCommand: "Arrêter cette commande",
      stopCommandFailed: "Impossible d’arrêter la commande",
      runEdits_one: "{{count}} modification",
      runEdits_many: "{{count}} de modifications",
      runEdits_other: "{{count}} modifications",
      runSearches_one: "{{count}} recherche",
      runSearches_many: "{{count}} de recherches",
      runSearches_other: "{{count}} recherches",
      runThoughts_one: "{{count}} réflexion",
      runThoughts_many: "{{count}} de réflexions",
      runThoughts_other: "{{count}} réflexions",
      runChecked: "Vérifié",
      runCheckedBrowser: "Vérifié dans le navigateur",
      runRound: "Tour {{n}}",
      retries_one: "{{count}} nouvel essai",
      retries_many: "{{count}} de nouveaux essais",
      retries_other: "{{count}} nouveaux essais"
    },
    stepImage: {
      open: "Ouvrir {{name}} en grand",
      lightbox: "Aperçu de {{name}}",
      unavailable: "L’image n’est plus disponible"
    },
    stepDetail: {
      keyFindings: "Points clés",
      showAll: "Tout afficher",
      exitCode: "Code de sortie {{code}}",
      loadFailed: "Le texte complet n’a pas pu être chargé.",
      checkPassed: "Réussie",
      checkFailed: "Échouée"
    },
    documents: {
      list: "Documents joints",
      attachedImage: "Image jointe",
      openImage: "Ouvrir l’image {{name}}",
      attachedDocument: "Document joint",
      kCharsRead: "{{thousands}} k caractères lus",
      charsRead_one: "{{count}} caractère lu",
      charsRead_many: "{{count}} de caractères lus",
      charsRead_other: "{{count}} caractères lus"
    },
    user: {
      stopBeforeEdit: "Arrêtez la génération avant de modifier un message",
      editFailed: "La modification n’a pas pu être appliquée.",
      you: "Vous",
      showLess: "Afficher moins ↑",
      showMore: "Afficher plus →",
      fromChat: "Message du chat « {{title}} »",
      fromOtherChat: "Message d’un autre chat"
    },
    actions: {
      copy: "Copier",
      editHelp: "Modifier et renvoyer à partir de ce message",
      rewindConfirmTitle: "Restaurer le point de contrôle ?",
      rewindConfirmMessage:
        "Les fichiers du projet reviennent à leur état d’avant ce message, et la conversation revient à ce point. Les points de contrôle ultérieurs sont aussi annulés.",
      rewindConfirmButton: "Restaurer les fichiers et la conversation",
      changedFilesTitle: "Écraser les modifications plus récentes ?",
      changedFilesMessage: "Modifié en dehors de ce chat depuis sa dernière modification :",
      changedFilesMore: "et {{count}} autres",
      changedFilesOverwrite: "Écraser",
      changedFilesKeep: "Garder les modifications",
      rewindHelp: "Ramener les fichiers du projet et la conversation à l’état d’avant ce message",
      rewindFiles: "Fichiers modifiés :",
      rewindCommitted:
        "Fichiers modifiés bien qu’ils aient été commités depuis. Les commits restent, et les versions antérieures apparaissent comme des modifications non commitées :",
      rewindNoFiles: "Ce chat n’a modifié aucun fichier du projet depuis ce message.",
      rewindUndoable: "Vous pouvez annuler jusqu’à l’envoi du message suivant.",
      rewindFinal: "Cette action est irréversible.",
      undoRewind: "Annuler",
      undoRewindHelp: "Récupérer les fichiers et messages retirés par cette restauration",
      deferred: "Texte complet au dépliage",
      showFullMessage: "Afficher le message complet",
      loadingFullMessage: "Chargement du message complet…",
      fullMessageFailed: "Impossible de charger le message complet",
      regenerateFailed: "La réponse n’a pas pu être régénérée.",
      stopReading: "Arrêter la lecture",
      readAloud: "Lire à voix haute",
      copyAsMarkdown: "Copier en Markdown",
      copyMessage: "Copier le message",
      forkShort: "Créer une branche",
      copyFailed: "Impossible de copier dans le presse-papiers."
    },
    placeholders: {
      code: {
        sharpFix: "Demandez une correction ciblée et précise",
        weirdBit: "Montrez-moi ce qui vous semble étrange",
        smoother: "Dites-moi ce qui devrait être plus fluide",
        hunch: "Déposez un fichier, une piste ou un bug",
        carefulPass: "Demandez une relecture attentive",
        messyPart: "Confiez-moi la partie la plus délicate"
      },
      chat: {
        askAnything: "Posez votre question",
        halfFormed: "Partez d’une idée, même encore floue",
        circling: "Posez la question qui vous trotte dans la tête",
        plainWords: "Expliquez-le simplement avec vos mots",
        usefulVersion: "Demandez la version la plus concrète",
        messyIdea: "Apportez une idée en vrac, on la clarifie ensemble",
        makeSense: "Mettons tout cela au clair ensemble",
        untangling: "Qu’allons-nous démêler ensemble ?"
      },
      codeFallback: "Demandez à Mokun d’examiner, de modifier ou d’expliquer ce projet",
      design: {
        polished: "Qu’est-ce qui mérite d’être peaufiné ?",
        awkward: "Montrez-moi ce qui accroche encore",
        calmer: "Demandez une version plus épurée",
        feelsOff: "Dites-moi ce qui ne sonne pas encore juste",
        describeChange: "Décrivez une modification…"
      },
      research: {
        verifyNext: "Que souhaitez-vous vérifier ensuite ?",
        sourced: "Demandez une réponse appuyée par des sources",
        lookUp: "Dites-moi ce qu’il faut rechercher",
        receipts: "Posez votre question, je rassemble les preuves"
      },
      bug: {
        misbehave: "Où le comportement pose-t-il problème ?",
        symptom: "Décrivez ce que vous observez",
        failingPath: "Montrez-moi le scénario qui échoue",
        reliableFix: "Demandez la solution simple et fiable"
      }
    },
    whiteboard: {
      openFailed: "Mokun n’a pas pu ouvrir ce tableau.",
      opening: "Ouverture du tableau…",
      saved: "Enregistré dans Mokun",
      saveFailed: "Échec de l’enregistrement",
      exportFailed: "Échec de l’exportation",
      exported: "{{name}} enregistré à côté du tableau"
    },
    collapse: {
      thinkingSeconds: "Réflexion depuis {{seconds}} s",
      thinkingMinutes: "Réflexion depuis {{minutes}} min {{seconds}} s",
      thoughtSeconds: "Réflexion de {{seconds}} s",
      thoughtMinutes: "Réflexion de {{minutes}} min {{seconds}} s"
    },
    remedyOpenProviders: "Ouvrir les fournisseurs",
    remedyPickModel: "Choisir un autre modèle",
    failureContinue: "Continuer",
    failureContinuing: "Reprise…"
  },
  "zh-Hans": {
    common: {
      retry: "重试",
      loading: "正在加载…",
      open: "打开",
      cancel: "取消",
      copied: "已复制",
      copiedBang: "已复制！",
      retrying: "正在重试…",
      paneLoadFailed: "无法加载此视图。"
    },
    thinking: {
      toggle: "显示或隐藏思考过程",
      thought: "已思考",
      level: "思考级别",
      levelHelp: "思考级别（由提供商声明）",
      levelFixed: "此模型不提供思考控制。",
      thinking: "正在思考…",
      thinkingTitle: "思考中",
      showFull: "显示完整思考",
      showLess: "收起"
    },
    attachments: {
      readFailed: "无法读取文件",
      list: "附件",
      uploading: "正在上传…",
      limited: "受限：{{message}}",
      uploadFailed: "上传失败",
      retryNamed: "重试 {{name}}",
      openNamed: "预览 {{name}}",
      removeNamed: "移除 {{name}}",
      folderRejected: "无法附加文件夹——请使用工作文件夹按钮，让 Mokun 读取“{{name}}”。",
      tooMany: "一次拖入的文件过多",
      unavailable: "文件不可用"
    },
    terminal: {
      drawer: "底部终端",
      resize: "调整终端大小"
    },
    canvas: {
      previewDesktopOnly: "预览仅在桌面应用中可用。",
      previewFailed: "预览失败",
      source: "源代码",
      viewMode: "视图",
      preview: "预览",
      renderingPages: "正在渲染页面…",
      noPreview: "无预览",
      pages: "页面",
      page: "第 {{page}} 页",
      rendering: "正在渲染…",
      showMorePages: "显示更多页面（{{shown}}/{{total}}）",
      previewUnavailable: "预览不可用",
      tablesNeedRuntime: "表格需要运行时。",
      pagesNeedRuntime: "页面需要运行时。",
      readingTable: "正在读取表格…",
      readingNotebook: "正在读取笔记本…",
      notebook: "笔记本",
      notebookImage: "笔记本中的图片",
      noTable: "无表格",
      sheet: "工作表",
      row: "行",
      comparing: "正在比较…",
      noChangesToShow: "没有可显示的更改",
      newInThisChat: "本次聊天中新建",
      noDifferences: "没有差异",
      whatChanged: "更改内容",
      playbackDesktopOnly: "播放仅在桌面应用中可用。",
      recording: "录音",
      transcript: "转写稿",
      lookingForTranscript: "正在查找转写稿…",
      noTranscript: "无转写稿",
      noTranscriptYet: "暂无转写稿",
      playFromHere: "从此处播放",
      title: "Canvas",
      whiteboard: "白板",
      htmlPage: "HTML 页面",
      nothingPinned: "未固定任何内容",
      showFile: "显示文件",
      close: "关闭 Canvas",
      emptyTitle: "尚无 Canvas",
      emptyText: "打开此聊天中的文件，即可在对话旁查看。",
      markdown: "Markdown",
      table: "表格",
      switchCanvas: "切换 Canvas",
      more: "更多",
      goneTitle: "文件已不存在",
      goneText: "{{name}} 已不在磁盘上。请打开此聊天中的其他文件。",
      missingFile: "文件缺失",
      position: "{{kind}} · 文件 {{index}}/{{total}}"
    },
    emptyState: {
      chat: {
        thinkTitle: "想清楚",
        thinkCopy: "把初步的想法打磨成值得留下的成果。",
        readTitle: "读取文件…",
        makeTitle: "做一个页面",
        makeCopy: "起草一个小文件——HTML、文字或一张整洁的表格。"
      },
      incognito: {
        notSavedTitle: "不保存",
        notSavedCopy: "不会出现在侧边栏、搜索或备份中。",
        notRememberedTitle: "不记忆",
        notRememberedCopy: "Mokun 不会添加记忆，也不会从此聊天中学习。",
        goneTitle: "用后即删",
        goneCopy: "上传的文件和它创建的文件会随之删除。",
        heroTitle: "无痕模式，不留痕迹。"
      },
      code: {
        reviewTitle: "审查",
        reviewCopy: "找出这个项目里的棘手之处。",
        fixTitle: "修复 bug",
        fixCopy: "解释这个 bug 并修复它。",
        shipTitle: "落地想法",
        shipCopy: "把这个粗略的想法变成代码。"
      }
    },
    timeline: {
      transcript: "对话记录",
      jumpToLatest: "跳到最新"
    },
    sandboxSetup: {
      title: "命令的一次性设置",
      text: "为了在你的项目中安全地运行命令，Windows 会设置一次隔离账户。只需一次管理员授权，之后适用于所有项目。",
      action: "立即设置",
      busy: "正在设置…",
      cancelled: "设置在管理员提示处被取消。完成设置之前，命令仍会被阻止。",
      failed: "设置失败：{{error}}"
    },
    view: {
      chat: "聊天",
      dropFiles: "拖放文件以附加",
      reconnecting: "正在重新连接——正在加载完整对话记录…",
      attachFiles: "附加文件",
      loadEarlier: "加载更早的消息",
      resume: "继续生成",
      resumeHint: "继续已暂停的生成",
      resuming: "正在继续…",
      resumeFailed: "无法继续生成。"
    },
    citations: {
      source: "来源 {{number}}",
      sources: "来源",
      openSource: "打开来源 {{domain}}"
    },
    pet: {
      label: "桌面宠物：{{pose}}",
      sleepGlyph: "z"
    },
    composer: {
      model: "模型",
      modelTitle: "模型：{{model}}",
      attachmentsUploading: "附件仍在上传",
      sendFailed: "发送失败",
      draftKept: "{{error}}——草稿已保留。",
      mayHaveArrived: "此消息可能已经送达。重新发送前请先查看聊天。",
      stopFailed: "无法停止回复。",
      thinkingFailed: "无法更改思考级别。",
      connecting: "正在连接…",
      attachFile: "附加文件",
      message: "消息",
      chooseModel: "选择模型"
    },
    addMenu: {
      back: "返回",
      add: "添加",
      title: "添加到此消息",
      help: "附加文件，选择文件夹、技能或连接器",
      attachSubtitle: "图片、PDF、文档、代码"
    },
    folder: {
      working: "工作文件夹",
      change: "更改工作文件夹",
      changeNamed: "更改工作文件夹（{{folder}}）",
      showNamed: "显示工作文件夹（{{folder}}）",
      workIn: "在文件夹中工作",
      workInHint: "允许 Mokun 读写本地文件夹",
      remove: "移除工作文件夹"
    },
    approval: {
      mode: "批准模式",
      modeTitle: "{{label}}——{{help}}",
      menuHeading: "智能体在这个聊天中无需询问就能做多少事。",
      failed: "无法批准计划。",
      planApproval: "计划批准",
      planMode: "计划模式",
      planPaused: "更改已暂停，直到你批准计划。",
      approveHint: "切换到“接受编辑”并让智能体继续",
      approving: "正在批准…",
      approve: "批准计划",
      approveSteps: "批准 {{taken}}/{{total}} 个步骤",
      untickSteps: "取消勾选即可跳过该步骤。",
      requestChanges: "要求修改",
      feedbackPlaceholder: "计划中应做哪些调整？",
      sendingFeedback: "正在发送…"
    },
    pickers: {
      skills: "技能",
      skillsActiveHelp:
        "本轮已启用：{{names}}。技能说明已在模型上下文中；文件和 Shell 工具会在需要时启用。",
      mcp: "连接器",
      mcpHelp: "连接器：{{summary}}",
      mcpServers: "连接器",
      manageSkills: "管理技能…",
      manageMcp: "管理连接器…",
      manageModels: "管理模型…",
      modelContext: "上下文 {{size}}",
      modelLocal: "本地",
      modelNotLoaded: "未加载",
      noModels: "目录中还没有模型。在“提供商”中勾选模型后，它们会显示在这里。",
      loadingSkills: "正在加载技能…",
      noneInstalled: "未安装",
      offInChat: "此聊天中关闭",
      skillsTitle: "选择一个技能用于下一条消息。合适时 Mokun 也会自行加载。",
      skillsPick: "在下一条消息中使用",
      mcpTitle: "你的连接器。在你开启之前，它们在此聊天中保持关闭——Mokun 也可以在需要时启用它们。",
      noSkills: "未安装技能",
      noDescription: "无描述",
      loadingServers: "正在加载连接器…",
      noMcp: "尚未设置连接器。请在“连接器”页面添加，才能在此聊天中使用。"
    },
    queue: {
      updateFailed: "无法更新排队的消息。",
      steeringItem: "等待当前步骤完成的消息",
      item: "排队的消息",
      itemText: "排队消息的文本",
      editHint: "按 Enter 保存，按 Esc 取消",
      attachmentOnly: "（附件）",
      attachments_other: "{{count}} 个附件",
      save: "保存排队的消息",
      steerItem: "立即处理排队的消息",
      steering: "本步骤后处理",
      steer: "立即处理",
      edit: "编辑排队的消息",
      remove: "移除排队的消息",
      header: "已排队",
      headerCount: "已排队 · {{n}}",
      list: "排队的消息"
    },
    send: {
      send: "发送",
      disconnected: "运行时未连接",
      queue: "排队发送",
      queueHint: "排队发送——本轮结束后发送",
      stop: "停止",
      stopping: "正在停止生成"
    },
    dictation: {
      dictate: "听写"
    },
    context: {
      assumedNote:
        "服务器未报告其上下文窗口，因此此大小为假定值。如有误，请在“设置 › 高级 › 上下文”中设置。",
      meter: "上下文 {{used}} / {{max}} 个 token（{{pct}}%）",
      meterAssumed: "{{label}}——{{note}}"
    },
    mention: {
      title: "文件引用",
      keys: "↑↓ 导航 · {{enter}} 选择 · {{esc}} 关闭",
      typeToSearch: "输入以搜索文件",
      noMatches: "没有匹配的文件",
      list: "文件引用"
    },
    folderIndex: {
      folder: "文件夹",
      overallProgress: "总体进度",
      stageLabel: "{{title}}，{{state}}，{{progress}}",
      stateDone: "已完成",
      stateActive: "进行中",
      stateWaiting: "等待中",
      stageProgress: "{{title}}进度",
      why: "为什么需要一段时间？",
      unreadable_other: "{{count}} 个文件无法读取",
      partial_other: "{{count}} 个文件仅部分读取",
      resume: "继续",
      pause: "暂停"
    },
    transcription: {
      failed: "更改未生效——请重试。",
      confirmTitle: "转写此文件夹中的录音？",
      transcribe: "转写",
      stop: "停止转写",
      makeSearchable: "设为可搜索…"
    },
    git: {
      checksRunning: "检查运行中",
      checksPassing: "检查已通过",
      checksFailing: "检查未通过",
      conflicted: "与其基础分支有冲突",
      careElsewhere: "另一个聊天正在照看它",
      repository: "仓库",
      pullRequest: "拉取请求 #{{number}}",
      openPullRequest: "打开拉取请求 #{{number}}",
      moreActions: "更多 Git 操作",
      actions: "Git 操作",
      actionFailed: "无法启动该操作。",
      lookAfter: "交给 Mokun 跟进",
      lookingAfter: "正在跟进",
      lookAfterTitle: "跟进 #{{number}}",
      lookAfterText:
        "每隔几分钟查看一次 GitHub，提交所做的更改，不会自行在那里发表评论。拉取请求被合并或关闭后结束；Mokun 未运行时暂停。",
      fixChecks: "修复失败的检查",
      answerComments: "处理评审评论",
      pushWithoutAsking: "推送前不询问",
      start: "开始",
      stopLookingAfter: "停止跟进",
      stuckChecks: "修复后再次失败：{{checks}}",
      unreachable: "目前无法连接 GitHub"
    },
    prNews: {
      checkFailed: "检查未通过",
      inPullRequest: "位于 #{{number}}",
      commented: "{{author}} 评论了 #{{number}}"
    },
    html: {
      badge: "HTML",
      copySource: "复制 HTML 源代码",
      collapsePreview: "收起预览",
      expandPreview: "展开预览",
      showSource: "显示源代码",
      render: "渲染 HTML",
      code: "代码",
      previewFrame: "HTML 预览"
    },
    markdown: {
      copyCode: "复制代码",
      footnotes: "脚注",
      imageUnavailable: "图片不可用",
      taskItem: "任务项",
      math: "公式",
      mathFailed: "公式——无法渲染，显示源代码"
    },
    diagram: {
      label: "图表",
      showDiagram: "显示图表",
      showCode: "显示代码",
      copySource: "复制图表源代码",
      export: "导出图表",
      exportSvg: "保存为 SVG",
      exportPng: "保存为 PNG（2×）",
      exportFailed: "无法导出图表。",
      openViewer: "在查看器中打开",
      showAll: "显示全部",
      showLess: "收起",
      failed: "无法绘制此图表。",
      viewer: "图表查看器",
      zoomIn: "放大",
      zoomOut: "缩小",
      fit: "适应窗口",
      actualSize: "100%"
    },
    mcpApp: {
      stageFailed: "无法准备该视图。",
      openLinkTitle: "此视图想要打开一个链接",
      unavailable: "视图不可用：{{reason}}",
      loading: "正在加载 {{tool}} 视图…",
      frame: "{{tool}} 视图",
      failed: "视图出错。"
    },
    messages: {
      ranTool: "已运行 {{tool}}",
      toolResult: "工具结果",
      menu: "消息操作"
    },
    outline: {
      chapter: "章节：{{title}}",
      sideTaskDismissed: "已忽略建议的任务：{{title}}",
      requestFailed: "请求未能到达应用。",
      prompt: "提示词",
      startedInNewChat: "已在新聊天中开始",
      startTask: "开始任务",
      dismiss: "关闭",
      toc: "对话大纲"
    },
    emailDraft: {
      title: "邮件草稿",
      copy: "复制",
      copied: "已复制",
      openInMail: "在邮件中打开",
      to: "收件人",
      cc: "抄送",
      bcc: "密送",
      subject: "主题",
      body: "消息",
      bodyPlaceholder: "输入邮件内容",
      addRecipients: "添加收件人",
      saveFailed: "无法保存草稿。",
      openFailed: "无法打开邮件应用。"
    },
    followUps: {
      label: "建议的后续问题",
      sendFailed: "无法发送消息。"
    },
    places: {
      mapLabel: "列表中地点的地图",
      lookupNotice: "地点通过 OpenStreetMap 查找",
      lookupSettings: "设置",
      title: "地点",
      appleMaps: "Apple 地图",
      googleMaps: "Google 地图",
      openPlaceIn: "在 {{app}} 中打开 {{place}}"
    },
    reference: {
      remove: "移除引用 {{reference}}"
    },
    overview: {
      context: "上下文",
      window: "窗口",
      windowAssumed: "{{used}} / {{max}}（假定）",
      idle: "空闲",
      usage: "用量"
    },
    slash: {
      title: "命令",
      list: "斜杠命令",
      none: "没有匹配的命令",
      off: "关闭"
    },
    subAgent: {
      stop: "停止此子智能体",
      stopFailed: "无法停止该子智能体",
      showSteps: "显示 {{name}} 的步骤",
      details: "{{name}} 详情",
      explore: "探索",
      general: "通用",
      steps: "步骤",
      omittedSteps_other: "未显示 {{count}} 个更早的步骤",
      noSteps: "未记录工具步骤。",
      stepsOf: "{{name}} 的步骤"
    },
    todos: {
      title: "任务",
      progress: "已完成 {{done}}/{{total}}",
      next: "接下来"
    },
    tool: {
      diff: "差异",
      before: "之前",
      after: "之后",
      showMore: "显示更多 · 剩余 {{count}} 行",
      inlineDiff: "切换到行内差异",
      sideBySideDiff: "切换到并排差异"
    },
    find: {
      noMatches: "无匹配项",
      position: "第 {{index}} 条消息，共 {{total}} 条",
      label: "在对话中查找",
      previous: "上一个匹配项",
      next: "下一个匹配项",
      close: "关闭查找"
    },
    createdFiles: {
      downloaded: "已保存“{{name}}”",
      download: "下载",
      browser: "浏览器",
      revealFailed: "无法在文件夹中显示 {{name}}。",
      downloadFailed: "无法下载 {{name}}。",
      browserFailed: "无法在浏览器中打开 {{name}}。",
      openFailed: "无法打开 {{name}}。"
    },
    filesChanged: {
      undoFailed: "无法撤销 {{name}}。请停止生成后重试。",
      openFailed: "无法在编辑器中打开该文件。",
      fileCount_other: "{{count}} 个文件",
      expandAll: "全部展开",
      collapseAll: "全部折叠",
      undoneCount_other: "已撤销 {{count}} 个",
      loadingDiffs: "正在加载差异…",
      reviewLabel: "审查文件更改",
      review: "审查",
      changes: "更改",
      undone: "已撤销",
      stashed: "已贮藏",
      undoing: "正在撤销…",
      undo: "撤销"
    },
    turn: {
      working: "正在处理…",
      workingLabel: "正在处理",
      failed: "失败",
      done: "完成",
      liveExcerpt: "正在显示最新的实时片段。完成后展开此轮，即可查看完整的思考过程。",
      steps_other: "{{count}} 个步骤",
      earlierSteps_other: "更早的 {{count}} 个步骤",
      moreTargets: "{{targets}} 等另外 {{count}} 项",
      expandAll: "全部展开",
      loadingThinking: "正在加载完整的思考过程…",
      thinkingLoadFailed: "无法加载完整的思考过程。",
      currentActivity: "当前活动",
      times: "{{title}}，{{n}} 次",
      explored: "已浏览",
      exploring: "正在浏览…",
      stopCommand: "停止此命令",
      stopCommandFailed: "无法停止该命令",
      runEdits_other: "{{count}} 次编辑",
      runSearches_other: "{{count}} 次搜索",
      runThoughts_other: "{{count}} 段思考",
      runChecked: "已检查",
      runCheckedBrowser: "已在浏览器中检查",
      runRound: "第 {{n}} 轮",
      retries_other: "重试 {{count}} 次"
    },
    stepImage: {
      open: "放大查看 {{name}}",
      lightbox: "{{name}} 预览",
      unavailable: "图片已不可用"
    },
    stepDetail: {
      keyFindings: "主要发现",
      showAll: "显示全部",
      exitCode: "退出码 {{code}}",
      loadFailed: "无法加载完整文本。",
      checkPassed: "通过",
      checkFailed: "未通过"
    },
    documents: {
      list: "附加的文档",
      attachedImage: "附加的图片",
      openImage: "打开图片 {{name}}",
      attachedDocument: "附加的文档",
      kCharsRead: "已读取 {{thousands}}k 字符",
      charsRead_other: "已读取 {{count}} 个字符"
    },
    user: {
      stopBeforeEdit: "编辑消息前请先停止生成",
      editFailed: "无法应用编辑。",
      you: "你",
      showLess: "收起 ↑",
      showMore: "展开 →",
      fromChat: "来自聊天“{{title}}”的消息",
      fromOtherChat: "来自另一个聊天的消息"
    },
    actions: {
      copy: "复制",
      editHelp: "编辑并从此消息重新提交",
      rewindConfirmTitle: "要恢复检查点吗？",
      rewindConfirmMessage:
        "项目文件会恢复到此消息之前的状态，对话也会回退到此处。之后的检查点同样会被撤销。",
      rewindConfirmButton: "恢复文件和对话",
      changedFilesTitle: "要覆盖较新的更改吗？",
      changedFilesMessage: "自此对话上次编辑后，在对话之外被更改：",
      changedFilesMore: "另有 {{count}} 项",
      changedFilesOverwrite: "覆盖",
      changedFilesKeep: "保留更改",
      rewindHelp: "将项目文件和对话回退到此消息之前",
      rewindFiles: "会更改的文件：",
      rewindCommitted:
        "以下文件自此之后已提交，但仍会更改。提交会保留，旧版本会显示为未提交的更改：",
      rewindNoFiles: "自这条消息以来，此聊天未更改任何项目文件。",
      rewindUndoable: "在发送下一条消息之前，你都可以撤销。",
      rewindFinal: "此操作无法撤销。",
      undoRewind: "撤销",
      undoRewindHelp: "找回此次恢复移除的文件和消息",
      deferred: "展开后显示全文",
      showFullMessage: "显示完整消息",
      loadingFullMessage: "正在加载完整消息…",
      fullMessageFailed: "无法加载完整消息",
      regenerateFailed: "无法重新生成回复。",
      stopReading: "停止朗读",
      readAloud: "朗读",
      copyAsMarkdown: "复制为 Markdown",
      copyMessage: "复制消息",
      forkShort: "分叉",
      copyFailed: "无法复制到剪贴板。"
    },
    placeholders: {
      code: {
        sharpFix: "来个精准利落的小修复",
        weirdBit: "指给我看哪里不对劲",
        smoother: "说说哪里还能更顺手",
        hunch: "丢个文件、猜想或 Bug 过来",
        carefulPass: "让我仔细把把关",
        messyPart: "把最乱的那块交给我"
      },
      chat: {
        askAnything: "随便问点什么",
        halfFormed: "哪怕只有一个模糊念头，也可以从这儿聊起",
        circling: "把脑海里盘旋的问题直接说出来",
        plainWords: "用大白话直接说就好",
        usefulVersion: "让我整理成直接能用的版本",
        messyIdea: "把零散想法丢给我一起理清",
        makeSense: "一起把思路理顺",
        untangling: "今天先理清哪件事？"
      },
      codeFallback: "让 Mokun 检查、修改或讲解这个项目",
      design: {
        polished: "哪儿还想再打磨一下？",
        awkward: "告诉我哪里看着别扭",
        calmer: "换一个更克制清爽的版本",
        feelsOff: "说说哪里还差点意思",
        describeChange: "描述要做的修改…"
      },
      research: {
        verifyNext: "接下来要核实什么？",
        sourced: "要一份附带出处的版本",
        lookUp: "告诉我需要查些什么",
        receipts: "提出问题，我把依据一并找齐"
      },
      bug: {
        misbehave: "哪里表现异常？",
        symptom: "说说具体出现了什么现象",
        failingPath: "指给我看哪条路径报错了",
        reliableFix: "来个朴素但靠谱的修法"
      }
    },
    whiteboard: {
      openFailed: "Mokun 无法打开此白板。",
      opening: "正在打开白板…",
      saved: "已保存到 Mokun",
      saveFailed: "保存失败",
      exportFailed: "导出失败",
      exported: "已将 {{name}} 保存到白板旁"
    },
    collapse: {
      thinkingSeconds: "思考中 {{seconds}} 秒",
      thinkingMinutes: "思考中 {{minutes}} 分 {{seconds}} 秒",
      thoughtSeconds: "已思考 {{seconds}} 秒",
      thoughtMinutes: "已思考 {{minutes}} 分 {{seconds}} 秒"
    },
    remedyOpenProviders: "打开提供商",
    remedyPickModel: "选择其他模型",
    failureContinue: "继续",
    failureContinuing: "正在继续…"
  },
  ja: {
    common: {
      retry: "再試行",
      loading: "読み込み中…",
      open: "開く",
      cancel: "キャンセル",
      copied: "コピーしました",
      copiedBang: "コピーしました！",
      retrying: "再試行中…",
      paneLoadFailed: "このビューを読み込めませんでした。"
    },
    thinking: {
      toggle: "思考の表示を切り替え",
      thought: "思考",
      level: "思考レベル",
      levelHelp: "思考レベル（プロバイダ指定）",
      levelFixed: "このモデルには思考の調整機能がありません。",
      thinking: "思考中…",
      thinkingTitle: "思考中",
      showFull: "思考をすべて表示",
      showLess: "表示を減らす"
    },
    attachments: {
      readFailed: "ファイルを読み込めませんでした",
      list: "添付ファイル",
      uploading: "アップロード中…",
      limited: "制限あり：{{message}}",
      uploadFailed: "アップロードに失敗しました",
      retryNamed: "{{name}} を再試行",
      openNamed: "{{name}}をプレビュー",
      removeNamed: "{{name}} を削除",
      folderRejected:
        "フォルダは添付できません。作業フォルダボタンを使うと、Mokun が「{{name}}」を読めるようになります。",
      tooMany: "一度にドロップしたファイルが多すぎます",
      unavailable: "ファイルを利用できません"
    },
    terminal: {
      drawer: "下部ターミナル",
      resize: "ターミナルのサイズを変更"
    },
    canvas: {
      previewDesktopOnly: "プレビューはデスクトップアプリで利用できます。",
      previewFailed: "プレビューに失敗しました",
      source: "ソース",
      viewMode: "表示",
      preview: "プレビュー",
      renderingPages: "ページをレンダリング中…",
      noPreview: "プレビューなし",
      pages: "ページ",
      page: "ページ {{page}}",
      rendering: "レンダリング中…",
      showMorePages: "さらにページを表示（{{shown}}/{{total}}）",
      previewUnavailable: "プレビューを利用できません",
      tablesNeedRuntime: "表の表示にはランタイムが必要です。",
      pagesNeedRuntime: "ページの表示にはランタイムが必要です。",
      readingTable: "表を読み込み中…",
      readingNotebook: "ノートを読み込み中…",
      notebook: "ノート",
      notebookImage: "ノート内の画像",
      noTable: "表なし",
      sheet: "シート",
      row: "行",
      comparing: "比較中…",
      noChangesToShow: "表示する変更はありません",
      newInThisChat: "このチャットで新規作成",
      noDifferences: "差分はありません",
      whatChanged: "変更内容",
      playbackDesktopOnly: "再生はデスクトップアプリで利用できます。",
      recording: "録音",
      transcript: "文字起こし",
      lookingForTranscript: "文字起こしを探しています…",
      noTranscript: "文字起こしなし",
      noTranscriptYet: "文字起こしはまだありません",
      playFromHere: "ここから再生",
      title: "Canvas",
      whiteboard: "ホワイトボード",
      htmlPage: "HTML ページ",
      nothingPinned: "ピン留めなし",
      showFile: "ファイルを表示",
      close: "Canvas を閉じる",
      emptyTitle: "Canvas はまだありません",
      emptyText: "このチャットのファイルを開くと、会話の横に表示されます。",
      markdown: "Markdown",
      table: "表",
      switchCanvas: "Canvas を切り替え",
      more: "その他",
      goneTitle: "ファイルがありません",
      goneText: "{{name}} はディスク上にありません。このチャットの別のファイルを開いてください。",
      missingFile: "ファイルが見つかりません",
      position: "{{kind}} · ファイル {{index}}/{{total}}"
    },
    emptyState: {
      chat: {
        thinkTitle: "考え抜く",
        thinkCopy: "まだ漠然としたアイデアを、形にしてみましょう。",
        readTitle: "ファイルを読む…",
        makeTitle: "ページを作る",
        makeCopy: "小さなファイルを作成：HTML、文章、すっきりした表。"
      },
      incognito: {
        notSavedTitle: "保存されない",
        notSavedCopy: "サイドバー、検索、バックアップには一切表示されません。",
        notRememberedTitle: "メモリに残らない",
        notRememberedCopy: "Mokun はこのチャットからメモリを追加したり学習したりしません。",
        goneTitle: "終了後に消去",
        goneCopy: "アップロードしたファイルや作成されたファイルも一緒に削除されます。",
        heroTitle: "シークレット。何も残りません。"
      },
      code: {
        reviewTitle: "レビュー",
        reviewCopy: "このプロジェクトで問題になりそうな箇所を見つけてください。",
        fixTitle: "バグを修正",
        fixCopy: "このバグを説明して修正してください。",
        shipTitle: "アイデアを形にする",
        shipCopy: "このラフなアイデアをコードにしてください。"
      }
    },
    timeline: {
      transcript: "会話",
      jumpToLatest: "最新へ移動"
    },
    sandboxSetup: {
      title: "コマンド用の一回限りのセットアップ",
      text: "プロジェクトでコマンドを安全に実行するため、Windows に隔離されたアカウントを一度だけ設定します。管理者の確認は一度だけで、その後はすべてのプロジェクトに適用されます。",
      action: "今すぐ設定",
      busy: "設定しています…",
      cancelled:
        "管理者の確認でセットアップがキャンセルされました。完了するまでコマンドはブロックされたままです。",
      failed: "セットアップに失敗しました：{{error}}"
    },
    view: {
      chat: "チャット",
      dropFiles: "ファイルをドロップして添付",
      reconnecting: "再接続中です。会話全体を読み込んでいます…",
      attachFiles: "ファイルを添付",
      loadEarlier: "以前のメッセージを読み込む",
      resume: "生成を再開",
      resumeHint: "中断された生成を再開します",
      resuming: "再開中…",
      resumeFailed: "生成を再開できませんでした。"
    },
    citations: {
      source: "ソース {{number}}",
      sources: "ソース",
      openSource: "ソース {{domain}} を開く"
    },
    pet: {
      label: "デスクペット：{{pose}}",
      sleepGlyph: "z"
    },
    composer: {
      model: "モデル",
      modelTitle: "モデル：{{model}}",
      attachmentsUploading: "添付ファイルをまだアップロード中です",
      sendFailed: "送信に失敗しました",
      draftKept: "{{error}}（下書きは保持されています）",
      mayHaveArrived:
        "このメッセージはすでに届いている可能性があります。再送する前にチャットを確認してください。",
      stopFailed: "応答を停止できませんでした。",
      thinkingFailed: "思考レベルを変更できませんでした。",
      connecting: "接続中…",
      attachFile: "ファイルを添付",
      message: "メッセージ",
      chooseModel: "モデルを選択"
    },
    addMenu: {
      back: "戻る",
      add: "追加",
      title: "このメッセージに追加",
      help: "ファイルを添付、またはフォルダ、スキル、コネクタを選択",
      attachSubtitle: "画像、PDF、ドキュメント、コード"
    },
    folder: {
      working: "作業フォルダ",
      change: "作業フォルダを変更",
      changeNamed: "作業フォルダを変更（{{folder}}）",
      showNamed: "作業フォルダを表示（{{folder}}）",
      workIn: "フォルダで作業",
      workInHint: "Mokun にローカルフォルダの読み書きを許可します",
      remove: "作業フォルダを解除"
    },
    approval: {
      mode: "承認モード",
      modeTitle: "{{label}}：{{help}}",
      menuHeading: "このチャットでエージェントが確認なしに実行できる範囲。",
      failed: "プランを承認できませんでした。",
      planApproval: "プランの承認",
      planMode: "プランモード",
      planPaused: "プランを承認するまで変更は一時停止されます。",
      approveHint: "「編集を許可」に切り替えて、エージェントに続行させます",
      approving: "承認中…",
      approve: "プランを承認",
      approveSteps: "{{total}} ステップ中 {{taken}} 件を承認",
      untickSteps: "除外するステップのチェックを外してください。",
      requestChanges: "変更を依頼",
      feedbackPlaceholder: "プランのどこを変更しますか？",
      sendingFeedback: "送信中…"
    },
    pickers: {
      skills: "スキル",
      skillsActiveHelp:
        "このターンで有効：{{names}}。スキルの指示はモデルのコンテキストに含まれ、ファイルツールとシェルツールは必要に応じて有効になります。",
      mcp: "コネクタ",
      mcpHelp: "コネクタ：{{summary}}",
      mcpServers: "コネクタ",
      manageSkills: "スキルを管理…",
      manageMcp: "コネクタを管理…",
      manageModels: "モデルを管理…",
      modelContext: "コンテキスト {{size}}",
      modelLocal: "ローカル",
      modelNotLoaded: "未読み込み",
      noModels:
        "カタログにまだモデルがありません。「プロバイダ」でモデルを確認すると、ここに表示されます。",
      loadingSkills: "スキルを読み込み中…",
      noneInstalled: "インストールなし",
      offInChat: "このチャットではオフ",
      skillsTitle:
        "次のメッセージで使うスキルを選びます。合う場合は Mokun が自分で読み込むこともあります。",
      skillsPick: "次のメッセージで使う",
      mcpTitle:
        "コネクタです。オンにするまでこのチャットではオフです。必要に応じて Mokun が有効にすることもあります。",
      noSkills: "スキルがインストールされていません",
      noDescription: "説明なし",
      loadingServers: "コネクタを読み込み中…",
      noMcp:
        "コネクタが設定されていません。このチャットで使うには、コネクタのページで追加してください。"
    },
    queue: {
      updateFailed: "送信待ちのメッセージを更新できませんでした。",
      steeringItem: "現在のステップの完了待ちのメッセージ",
      item: "送信待ちのメッセージ",
      itemText: "送信待ちのメッセージのテキスト",
      editHint: "Enter で保存、Esc でキャンセル",
      attachmentOnly: "（添付ファイル）",
      attachments_other: "添付ファイル {{count}} 件",
      save: "送信待ちのメッセージを保存",
      steerItem: "待機中のメッセージを今すぐ反映",
      steering: "このステップの後に反映",
      steer: "今すぐ反映",
      edit: "送信待ちのメッセージを編集",
      remove: "送信待ちのメッセージを削除",
      header: "送信待ち",
      headerCount: "送信待ち · {{n}}",
      list: "送信待ちのメッセージ"
    },
    send: {
      send: "送信",
      disconnected: "ランタイムが接続されていません",
      queue: "後で送信",
      queueHint: "後で送信：このターンが終わると送信されます",
      stop: "停止",
      stopping: "生成を停止しています"
    },
    dictation: {
      dictate: "音声入力"
    },
    context: {
      assumedNote:
        "サーバがコンテキストウインドウを報告しなかったため、このサイズを想定しています。正しくない場合は「設定 › 詳細設定 › コンテキスト」で設定してください。",
      meter: "コンテキスト {{used}} / {{max}} トークン（{{pct}}%）",
      meterAssumed: "{{label}}：{{note}}"
    },
    mention: {
      title: "ファイル参照",
      keys: "↑↓ 移動 · {{enter}} 選択 · {{esc}} 閉じる",
      typeToSearch: "入力してファイルを検索",
      noMatches: "一致するファイルはありません",
      list: "ファイル参照"
    },
    folderIndex: {
      folder: "フォルダ",
      overallProgress: "全体の進捗",
      stageLabel: "{{title}}、{{state}}、{{progress}}",
      stateDone: "完了",
      stateActive: "処理中",
      stateWaiting: "待機中",
      stageProgress: "{{title}} の進捗",
      why: "時間がかかるのはなぜですか？",
      unreadable_other: "{{count}} 件のファイルを読み込めませんでした",
      partial_other: "{{count}} 件のファイルは一部のみ読み込まれました",
      resume: "再開",
      pause: "一時停止"
    },
    transcription: {
      failed: "変更を反映できませんでした。もう一度お試しください。",
      confirmTitle: "このフォルダの録音を文字起こししますか？",
      transcribe: "文字起こし",
      stop: "文字起こしを停止",
      makeSearchable: "検索できるようにする…"
    },
    git: {
      checksRunning: "チェック実行中",
      checksPassing: "チェック成功",
      checksFailing: "チェック失敗",
      conflicted: "ベースブランチと競合しています",
      careElsewhere: "別のチャットが見守っています",
      repository: "リポジトリ",
      pullRequest: "プルリクエスト #{{number}}",
      openPullRequest: "プルリクエスト #{{number}} を開く",
      moreActions: "その他の Git 操作",
      actions: "Git 操作",
      actionFailed: "操作を開始できませんでした。",
      lookAfter: "見守りを頼む",
      lookingAfter: "見守り中",
      lookAfterTitle: "#{{number}} の見守り",
      lookAfterText:
        "数分ごとに GitHub を確認して変更をコミットします。自分からコメントを投稿することはありません。プルリクエストがマージされるか閉じられると終了し、Mokun が起動していない間は一時停止します。",
      fixChecks: "失敗したチェックを修正",
      answerComments: "レビューコメントに対応",
      pushWithoutAsking: "確認せずにプッシュ",
      start: "開始",
      stopLookingAfter: "見守りをやめる",
      stuckChecks: "修正後も再び失敗しました：{{checks}}",
      unreachable: "現在 GitHub に接続できません"
    },
    prNews: {
      checkFailed: "チェック失敗",
      inPullRequest: "#{{number}}",
      commented: "{{author}} が #{{number}} にコメントしました"
    },
    html: {
      badge: "HTML",
      copySource: "HTML ソースをコピー",
      collapsePreview: "プレビューを縮小",
      expandPreview: "プレビューを拡大",
      showSource: "ソースコードを表示",
      render: "HTML をレンダリング",
      code: "コード",
      previewFrame: "HTML プレビュー"
    },
    markdown: {
      copyCode: "コードをコピー",
      footnotes: "脚注",
      imageUnavailable: "画像を表示できません",
      taskItem: "タスク項目",
      math: "数式",
      mathFailed: "数式：レンダリングできないため、ソースを表示しています"
    },
    diagram: {
      label: "図",
      showDiagram: "図を表示",
      showCode: "コードを表示",
      copySource: "図のソースをコピー",
      export: "図を書き出す",
      exportSvg: "SVG として保存",
      exportPng: "PNG として保存（2×）",
      exportFailed: "図を書き出せませんでした。",
      openViewer: "ビューアで開く",
      showAll: "すべて表示",
      showLess: "表示を減らす",
      failed: "この図を描画できませんでした。",
      viewer: "図ビューア",
      zoomIn: "拡大",
      zoomOut: "縮小",
      fit: "全体表示",
      actualSize: "100 %"
    },
    mcpApp: {
      stageFailed: "ビューを準備できませんでした。",
      openLinkTitle: "このビューがリンクを開こうとしています",
      unavailable: "ビューを利用できません：{{reason}}",
      loading: "{{tool}} のビューを読み込み中…",
      frame: "{{tool}} のビュー",
      failed: "ビューでエラーが発生しました。"
    },
    messages: {
      ranTool: "{{tool}} を実行しました",
      toolResult: "ツールの結果",
      menu: "メッセージのアクション"
    },
    outline: {
      chapter: "チャプター：{{title}}",
      sideTaskDismissed: "提案されたタスクを閉じました：{{title}}",
      requestFailed: "リクエストがアプリに届きませんでした。",
      prompt: "プロンプト",
      startedInNewChat: "新しいチャットで開始しました",
      startTask: "タスクを開始",
      dismiss: "閉じる",
      toc: "会話のアウトライン"
    },
    emailDraft: {
      title: "メールの下書き",
      copy: "コピー",
      copied: "コピーしました",
      openInMail: "メールで開く",
      to: "宛先",
      cc: "Cc",
      bcc: "Bcc",
      subject: "件名",
      body: "本文",
      bodyPlaceholder: "メッセージを入力",
      addRecipients: "宛先を追加",
      saveFailed: "下書きを保存できませんでした。",
      openFailed: "メールアプリを開けませんでした。"
    },
    followUps: {
      label: "次の質問の候補",
      sendFailed: "メッセージを送信できませんでした。"
    },
    places: {
      mapLabel: "一覧の場所の地図",
      lookupNotice: "場所は OpenStreetMap で検索しました",
      lookupSettings: "設定",
      title: "場所",
      appleMaps: "Apple マップ",
      googleMaps: "Google マップ",
      openPlaceIn: "{{place}} を {{app}} で開く"
    },
    reference: {
      remove: "参照 {{reference}} を削除"
    },
    overview: {
      context: "コンテキスト",
      window: "ウインドウ",
      windowAssumed: "{{used}} / {{max}}（推定）",
      idle: "アイドル中",
      usage: "使用量"
    },
    slash: {
      title: "コマンド",
      list: "スラッシュコマンド",
      none: "一致するコマンドはありません",
      off: "オフ"
    },
    subAgent: {
      stop: "このサブエージェントを停止",
      stopFailed: "サブエージェントを停止できませんでした",
      showSteps: "{{name}} のステップを表示",
      details: "{{name}} の詳細",
      explore: "探索",
      general: "汎用",
      steps: "ステップ",
      omittedSteps_other: "以前の {{count}} ステップは表示されていません",
      noSteps: "ツールのステップは記録されていません。",
      stepsOf: "{{name}} のステップ"
    },
    todos: {
      title: "タスク",
      progress: "{{done}}/{{total}} 完了",
      next: "次へ"
    },
    tool: {
      diff: "差分",
      before: "変更前",
      after: "変更後",
      showMore: "さらに表示 · 残り {{count}} 行",
      inlineDiff: "インライン差分に切り替え",
      sideBySideDiff: "左右比較の差分に切り替え"
    },
    find: {
      noMatches: "一致なし",
      position: "メッセージ {{index}} / {{total}}",
      label: "会話内を検索",
      previous: "前の一致",
      next: "次の一致",
      close: "検索を閉じる"
    },
    createdFiles: {
      downloaded: "「{{name}}」を保存しました",
      download: "ダウンロード",
      browser: "ブラウザ",
      revealFailed: "{{name}} をフォルダに表示できませんでした。",
      downloadFailed: "{{name}} をダウンロードできませんでした。",
      browserFailed: "{{name}} をブラウザで開けませんでした。",
      openFailed: "{{name}} を開けませんでした。"
    },
    filesChanged: {
      undoFailed: "{{name}} を元に戻せませんでした。生成を停止してから、もう一度お試しください。",
      openFailed: "そのファイルをエディタで開けませんでした。",
      fileCount_other: "{{count}} 個のファイル",
      expandAll: "すべて展開",
      collapseAll: "すべて折りたたむ",
      undoneCount_other: "{{count}} 件を元に戻しました",
      loadingDiffs: "差分を読み込み中…",
      reviewLabel: "ファイルの変更を確認",
      review: "確認",
      changes: "変更",
      undone: "元に戻しました",
      stashed: "スタッシュ済み",
      undoing: "元に戻しています…",
      undo: "元に戻す"
    },
    turn: {
      working: "作業中…",
      workingLabel: "作業中",
      failed: "失敗",
      done: "完了",
      liveExcerpt:
        "最新のライブ抜粋を表示しています。完了後にこのターンを展開すると、思考の全文を確認できます。",
      steps_other: "{{count}} ステップ",
      earlierSteps_other: "以前の {{count}} ステップ",
      moreTargets: "{{targets}} ほか {{count}} 件",
      expandAll: "すべて展開",
      loadingThinking: "思考の全文を読み込み中…",
      thinkingLoadFailed: "思考の全文を読み込めませんでした。",
      currentActivity: "現在のアクティビティ",
      times: "{{title}}、{{n}} 回",
      explored: "調査済み",
      exploring: "調査中…",
      stopCommand: "このコマンドを停止",
      stopCommandFailed: "コマンドを停止できませんでした",
      runEdits_other: "{{count}} 件の編集",
      runSearches_other: "{{count}} 件の検索",
      runThoughts_other: "{{count}} 件の思考",
      runChecked: "確認済み",
      runCheckedBrowser: "ブラウザで確認済み",
      runRound: "ラウンド {{n}}",
      retries_other: "{{count}} 回の再試行"
    },
    stepImage: {
      open: "{{name}} を拡大表示",
      lightbox: "{{name}} のプレビュー",
      unavailable: "画像は利用できなくなりました"
    },
    stepDetail: {
      keyFindings: "主な調査結果",
      showAll: "すべて表示",
      exitCode: "終了コード {{code}}",
      loadFailed: "全文を読み込めませんでした。",
      checkPassed: "合格",
      checkFailed: "不合格"
    },
    documents: {
      list: "添付されたドキュメント",
      attachedImage: "添付された画像",
      openImage: "画像 {{name}} を開く",
      attachedDocument: "添付されたドキュメント",
      kCharsRead: "{{thousands}}k 文字を読み込み済み",
      charsRead_other: "{{count}} 文字を読み込み済み"
    },
    user: {
      stopBeforeEdit: "メッセージを編集する前に生成を停止してください",
      editFailed: "編集を適用できませんでした。",
      you: "あなた",
      showLess: "折りたたむ ↑",
      showMore: "さらに表示 →",
      fromChat: "チャット「{{title}}」からのメッセージ",
      fromOtherChat: "別のチャットからのメッセージ"
    },
    actions: {
      copy: "コピー",
      editHelp: "編集してこのメッセージから再送信",
      rewindConfirmTitle: "チェックポイントを復元しますか？",
      rewindConfirmMessage:
        "プロジェクトのファイルはこのメッセージより前の状態に戻り、会話もこの時点まで巻き戻ります。以降のチェックポイントも取り消されます。",
      rewindConfirmButton: "ファイルと会話を復元",
      changedFilesTitle: "新しい変更を上書きしますか？",
      changedFilesMessage: "このチャットの最後の編集後に、ほかの場所で変更されました：",
      changedFilesMore: "ほか {{count}} 件",
      changedFilesOverwrite: "上書き",
      changedFilesKeep: "変更を残す",
      rewindHelp: "プロジェクトのファイルと会話をこのメッセージの前まで巻き戻す",
      rewindFiles: "変更されるファイル：",
      rewindCommitted:
        "その後コミットされたものの、変更されるファイル。コミットは残り、以前の内容は未コミットの変更として表示されます：",
      rewindNoFiles: "このメッセージ以降、このチャットはプロジェクトのファイルを変更していません。",
      rewindUndoable: "次のメッセージを送信するまでは取り消せます。",
      rewindFinal: "この操作は取り消せません。",
      undoRewind: "取り消す",
      undoRewindHelp: "この復元で失われたファイルとメッセージを元に戻す",
      deferred: "展開すると全文を表示",
      showFullMessage: "メッセージ全文を表示",
      loadingFullMessage: "メッセージ全文を読み込み中…",
      fullMessageFailed: "メッセージ全文を読み込めませんでした",
      regenerateFailed: "応答を再生成できませんでした。",
      stopReading: "読み上げを停止",
      readAloud: "読み上げ",
      copyAsMarkdown: "Markdown としてコピー",
      copyMessage: "メッセージをコピー",
      forkShort: "分岐",
      copyFailed: "クリップボードにコピーできませんでした。"
    },
    placeholders: {
      code: {
        sharpFix: "ピンポイントな修正を依頼",
        weirdBit: "気になる箇所を教えてください",
        smoother: "もっとスムーズにしたいところを教えてください",
        hunch: "ファイルや手がかり、不具合をそのままどうぞ",
        carefulPass: "じっくり見直しを依頼",
        messyPart: "ややこしい部分をお任せください"
      },
      chat: {
        askAnything: "何でも聞いてください",
        halfFormed: "まとまりきっていない考えからでも大丈夫です",
        circling: "ずっと気になっている疑問をどうぞ",
        plainWords: "思いついた言葉のままで教えてください",
        usefulVersion: "すぐ使える形にまとめてと依頼",
        messyIdea: "散らかったアイデアをそのままどうぞ",
        makeSense: "一緒に整理していきましょう",
        untangling: "何から紐解きましょうか？"
      },
      codeFallback: "このプロジェクトの確認、編集、説明を Mokun に依頼",
      design: {
        polished: "どこをさらに洗練させましょうか？",
        awkward: "違和感がある箇所を教えてください",
        calmer: "もう少し落ち着いた案を依頼",
        feelsOff: "まだしっくりこない点を教えてください",
        describeChange: "変更内容を入力…"
      },
      research: {
        verifyNext: "次に何を確かめましょうか？",
        sourced: "出典つきの回答を依頼",
        lookUp: "調べたいことを教えてください",
        receipts: "根拠までしっかり知りたい疑問をどうぞ"
      },
      bug: {
        misbehave: "どこで想定外の動きをしていますか？",
        symptom: "起きている症状を教えてください",
        failingPath: "失敗する手順や箇所を教えてください",
        reliableFix: "堅実で確実な修正を依頼"
      }
    },
    whiteboard: {
      openFailed: "Mokun でこのボードを開けませんでした。",
      opening: "ボードを開いています…",
      saved: "Mokun に保存しました",
      saveFailed: "保存に失敗しました",
      exportFailed: "書き出しに失敗しました",
      exported: "{{name}} をボードの横に保存しました"
    },
    collapse: {
      thinkingSeconds: "{{seconds}} 秒思考中",
      thinkingMinutes: "{{minutes}} 分 {{seconds}} 秒思考中",
      thoughtSeconds: "{{seconds}} 秒思考しました",
      thoughtMinutes: "{{minutes}} 分 {{seconds}} 秒思考しました"
    },
    remedyOpenProviders: "プロバイダを開く",
    remedyPickModel: "別のモデルを選ぶ",
    failureContinue: "続ける",
    failureContinuing: "続行中…"
  }
};
