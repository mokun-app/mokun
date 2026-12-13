import type { SectionCatalogs } from "../section.js";

const en = {
  page: {
    title: "Automations",
    subtitle: "An automation is started by you, a schedule or a folder. Every run is its own chat.",
    subtitleCode: "An automation is started by you or with @ in a chat. Every run is its own chat.",
    new: "New automation"
  },
  describe: {
    label: "Describe the automation",
    placeholder: "Describe what the automation should do…",
    when: "When?",
    chip: {
      folder: "New file in folder",
      manual: "Button only",
      daily: "Every day at 8:00"
    },
    continue: "Continue",
    more: "More…"
  },
  waiting: {
    title: "Waiting for you",
    wants: "{{agent}} wants to use {{tool}}",
    asks: "{{agent}} needs your answer",
    once: "Only this time",
    always: "Always allow",
    end: "End run",
    open: "Open chat",
    paused: "The run is paused, not cancelled.",
    badge: "{{count}} waiting or unread",
    stale: "That question has already moved on. Look at the run again.",
    importedAlways:
      "This automation comes from {{source}} and cannot be changed here, so “Always allow” has nowhere to save the rule. Copy it to Mokun first, or allow only this time.",
    noAskId: "This request cannot be allowed from here. Open the run to answer it.",
    gone: "The run no longer waits for an answer.",
    noGrantScope:
      "Could not find where this automation’s permissions are stored, so nothing was remembered."
  },
  list: {
    title: "Your automations",
    allProjects: "All projects",
    readOnly: "Read-only",
    next: "Next: {{when}}",
    runNow: "Run now",
    runNowFor: "Run {{name}} now",
    started: "Started {{time}}",
    runNowHint:
      "Starts a real run now with your normal approvals. Use Dry run in the editor to look first.",
    triggerProblem: "Trigger problem: {{message}}"
  },
  state: {
    waiting: "Waiting for you",
    running: "Running",
    failed: "Failed",
    scheduled: "Scheduled",
    idle: "On request"
  },
  nextRun: {
    today: "Today, {{time}}",
    tomorrow: "Tomorrow, {{time}}",
    on: "{{day}}, {{time}}"
  },
  trigger: {
    everyHours_one: "Every hour",
    everyHours_other: "Every {{count}} hours",
    everyDay: "Every day at {{time}}",
    weekdays: "Weekdays at {{time}}",
    onDays: "{{days}} at {{time}}",
    folder: "New files in {{folder}}",
    folderPattern: "New {{pattern}} files in {{folder}}",
    manualOnly: "Only when you start it with @",
    previewFailed: "This schedule could not be checked. Try again.",
    invalid: "This is not a valid schedule.",
    noUpcoming: "{{when}} – but no run is left ahead.",
    nextRuns: "Next runs",
    sheetTitle: "When should “{{name}}” run?",
    sheetSubtitle: "An automation can have several triggers. Starting with @ always works.",
    save: "Add trigger",
    kindSchedule: "Schedule",
    kindFolder: "Folder",
    repeat: "Repeat",
    repeatHour: "Hourly",
    repeatDay: "Daily",
    repeatWeekday: "Weekdays",
    repeatWeek: "Weekly",
    hours: "Every how many hours",
    time: "Time",
    days: "Days",
    folderLabel: "Folder",
    folderPlaceholder: "Path to the folder",
    choose: "Choose…",
    pickFailed: "The folder could not be chosen.",
    patternLabel: "File names (optional)",
    patternHint: "A pattern such as *.pdf. Empty means every new file.",
    recursive: "Include subfolders",
    incomplete: "Fill in the missing details.",
    search: "Search triggers",
    kinds: "Trigger type",
    group: {
      start: "You start it",
      time: "Time",
      event: "When something happens"
    },
    tileMention: "@ in a chat",
    tileMentionCaption: "Always on",
    tileScheduleCaption: "At set times",
    tileFolder: "New file in a folder",
    tileFolderCaption: "When a file arrives",
    kindOnce: "Once",
    tileOnceCaption: "One time, on a date",
    kindCron: "Custom (cron)",
    tileCronCaption: "Your own cron expression",
    date: "Date",
    cronLabel: "Cron expression",
    cronHint: "Five fields: minute, hour, day of month, month, day of week. Local time.",
    done: "{{when}} · done",
    bundle: "Several files arriving close together become one run.",
    scheduleNote: "Runs on its own at the times you set.",
    folderNote: "Runs when a new file lands in the folder.",
    folderAccess:
      "The folder is shared with the run automatically: it can read there, and change files only if you allow it under Allowed when unattended.",
    unsupported: "A trigger this version cannot edit"
  },
  cancel: "Cancel",
  retry: "Retry",
  loading: "Loading…",
  empty: {
    title: "No automations yet",
    text: "Describe a job above, or start from a template."
  },
  errors: {
    load: "The automations could not be loaded.",
    loadTitle: "Couldn't load automations",
    save: "The automation could not be saved.",
    delete: "The automation could not be deleted.",
    run: "The run could not be started.",
    grant: "The permission could not be saved.",
    answer: "The answer could not be sent.",
    withReason: "{{what}} {{reason}}"
  },
  model: {
    gated: "Unattended runs wait their turn on this server while another run or a chat uses it.",
    useDefault: "App default",
    isDefault: "App default model",
    singleSlot: "Local model with one slot: a background run slows running chats."
  },
  editor: {
    saveAndRun: "Save and run",
    saveAndTest: "Save and test",
    saved: "Saved",
    newTitle: "New automation",
    back: "Back",
    delete: "Delete",
    test: "Test run",
    testing: "Starting…",
    save: "Save",
    saving: "Saving…",
    readOnly: "This automation comes from {{source}} and cannot be changed here.",
    copy: "Copy to Mokun",
    when: "When it runs",
    addTrigger: "Add schedule or folder…",
    removeTrigger: "Remove trigger",
    what: "What it does",
    titleLabel: "Title",
    titlePlaceholder: "Morning overview",
    handleLabel: "Handle",
    handleHint:
      "The short name after @ that starts the automation. Letters, digits, - and _. Starts with a letter or digit.",
    handleIssue: {
      empty: "Enter a handle.",
      invalid:
        "Use letters, digits, - and _ only, starting with a letter or digit (up to 64 characters).",
      reserved: "This handle is reserved.",
      taken: "An automation with this handle exists already."
    },
    promptLabel: "Instructions",
    promptPlaceholder:
      "For example: Every morning, read the new messages in Team notes and list what needs an answer today.",
    descriptionLabel: "Short description",
    descriptionHint: "Optional. Taken from the first line of the instructions when empty.",
    modelLabel: "Model",
    workflowLabel: "Flow at the start",
    workflowNote:
      "A saved browser flow replays first, at no cost; the instructions then continue from the page it leaves.",
    workflowNone: "None",
    workflowFailed: "The flows could not be read.",
    scriptCheckedOnSave: "Checked when saved.",
    changedTitle: "This automation changed on disk",
    changedMessage:
      "The file was changed after you opened it, by another window or by hand. Reload to take the file, or save anyway to replace it with this form.",
    saveAnyway: "Save anyway",
    reloadTitle: "Reload and discard your changes?",
    reloadMessage:
      "The form has changes you have not saved. Reloading replaces them with the file as it is now.",
    unsaved: "Unsaved changes",
    hint: {
      title: "Add a title",
      handle: "Fix the handle",
      prompt: "Add instructions",
      script: "Add a command"
    },
    mayDo: "Allowed when unattended",
    mayDoNote: "What it may do while nobody is watching.",
    removeGrant: "Remove permission {{rule}}",
    after: "When it finishes",
    project: "Project",
    noProject: "No project",
    everyProject: "Use in every project",
    moveFailed: "The automation could not be moved.",
    homeRefusal: {
      notFound: "This automation no longer exists.",
      exists: "The target already has an automation with this @handle.",
      running: "This automation is running or waiting for you. Move it when the run is over.",
      sameHome: "It already lives there.",
      needsTrust: "Trust this automation first, then it can be used in every project.",
      needsNoProject: "Only an automation without a project can be used in every project.",
      projectNotFound: "That project no longer exists.",
      projectArchived: "That project is archived. Restore it first.",
      projectDesign: "A Design project cannot hold automations."
    },
    deleteTitle: "Delete “{{name}}”?",
    deleteMessage: "The automation's file is removed. Its earlier run chats stay.",
    catchUp:
      "A missed run is made up afterwards only while it is closer than the next regular run; otherwise it is recorded as missed.",
    modeLabel: "Runs as",
    modeModel: "Model",
    modeScript: "Script (no AI)",
    scriptLabel: "Command",
    scriptHint:
      "Runs in the project folder without a model, and without network unless you allow it. No output counts as nothing new.",
    scriptAllowed: "Allowed when unattended.",
    scriptNotAllowed: "Not allowed yet. A script run has nobody to ask.",
    scriptAllow: "Allow this command when unattended",
    sameChat: "Continue in one chat",
    sameChatHint: "Every run is added to the same chat instead of starting a new one.",
    deliverFile: "Also save as file in the library",
    deliverFileHint: "Each final answer is saved as a Markdown file in the project library.",
    lastFile: "Latest file: {{file}}",
    openLibrary: "Open library",
    testNote:
      "Runs the automation for real with your normal approvals. It raises no notification and does not count as the last run, but its side effects really happen.",
    testStart: "Start test run",
    discardTitle: "Discard unsaved changes?",
    discardMessage: "This automation has changes you have not saved.",
    keepEditing: "Keep editing",
    discard: "Discard anyway",
    runPanel: "Try it out",
    toolsLabel: "Tools it may use",
    toolsHint: "Limits which tools the automation can call. Remove all to lift the limit.",
    removeTool: "Remove tool {{tool}}",
    clearTools: "Remove all",
    whenNoteCode:
      "In a code project an automation starts with @ only. Open Automations in the Chat tab to add a schedule.",
    mentionRow: "In a chat",
    alwaysOn: "Always on",
    editTrigger: "Edit",
    subtitleCode: "An automation does a job for you when you call it with @ in a chat."
  },
  skills: {
    title: "Skills",
    note: "Skills every run loads, as if you had picked them in a chat.",
    remove: "Remove skill {{name}}",
    missing: "This skill is not installed any more.",
    add: "Add skill",
    noneInstalled: "No skills installed.",
    allChosen: "Every installed skill is chosen.",
    failed: "The skills could not be loaded."
  },
  permissions: {
    failed: "The available connections could not be loaded.",
    editFailed: "That change could not be applied.",
    connections: "Connections",
    files: "Files & folders",
    web: "Web",
    commands: "Commands",
    other: "Additional rules",
    connect: "Connect",
    notConnected: "Not connected right now. Connect it to choose what the automation may do.",
    tools: "Show the tools of {{name}}",
    levelFor: "Access for {{name}}",
    allTools: "all tools",
    toolCount_one: "{{count}} tool",
    toolCount_other: "{{count}} tools",
    allToolsSwitch: "All tools of {{name}}, also ones added later",
    toolHint: {
      reads: "The connector says it only reads.",
      destructive: "The connector says it deletes or overwrites."
    },
    removeConnection: "Remove all access to {{name}}",
    removeFolder: "Remove folder {{path}}",
    folder: {
      read: "Read",
      write: "Read + write",
      delete: "+ Delete"
    },
    search: "Web search",
    addSite: "Add a site",
    siteAccess: {
      read: "{{name}}, the automation may read pages",
      operate: "{{name}}, the automation may operate the site in the browser"
    },
    operateSite: "May operate this site in the browser",
    siteChoice: "How the automation uses the site",
    sitePlaceholder: "example.org",
    site: {
      read: "Read",
      operate: "Operate in browser"
    },
    removeSite: "Remove site {{domain}}",
    allWebsites: "All websites",
    addCommand: "Add a command",
    commandPlaceholder: "git status",
    commandsNote: "Only the exact command is allowed. Wildcards are not offered.",
    removeCommand: "Remove command {{command}}",
    access: {
      read: "Reads",
      write: "Changes things",
      delete: "Deletes"
    },
    new: "New",
    never: "Not used yet",
    lastUsed: "Last used {{when}}",
    unusedFor: "Not used for {{days}} days",
    suggest: {
      domains: "Allow “{{label}}” ({{count}} sites approved one by one)",
      folder: "Allow “{{label}}” ({{count}} files approved one by one)"
    },
    everythingElse: "Everything else pauses the run and asks you.",
    more: "Commands and rules…",
    countLine: "{{count}} allowed",
    note: {
      connections: "Apps and services it may use",
      files: "Where it may read or write",
      web: "Pages it may open, sites it may drive",
      commands: "Shell commands it may run",
      other: "Rules no group above covers"
    },
    addLabel: {
      connections: "New connection…",
      files: "Folder",
      web: "Site",
      commands: "Command"
    },
    addAria: {
      connections: "New connection",
      files: "Add a folder",
      web: "Add a site",
      commands: "Add a command"
    },
    edited: "Edited",
    removed: "Removed",
    undo: "Undo",
    undoRemove: "Undo removal of {{name}}",
    removeSearch: "Remove web search",
    dirty: {
      added: "{{count}} added",
      removed: "{{count}} removed",
      changed: "{{count}} changed",
      line: "{{parts}} — not saved yet"
    },
    revert: "Revert"
  },
  dryRun: {
    allowNote: "This only adds the rules to the form. Save to apply them.",
    addedToForm: "Added to the form. Save to apply.",
    start: "Dry run",
    note: "Runs the automation once as a chat you watch. Built-in writes are only listed; tools of connected apps ask before they run.",
    title: "Dry run",
    running: "Running… If it asks about a tool, answer here or in its chat.",
    wouldDo: "It would have done:",
    wouldCall: "Would call {{label}}",
    nothing: "It would have made no built-in changes.",
    ended: "The dry run ended early.",
    needsTitle: "Not yet allowed when unattended",
    needs: "This automation needs: {{rules}}",
    allowAll: "Allow all",
    review: "Review",
    openChat: "Show full run",
    banner:
      "Dry run of {{agent}} · built-in writes were only listed · tools of connected apps ran only where you chose Run for real",
    testBanner: "Test run of {{agent}}",
    backToEditor: "Back to editor",
    safe: "Safe",
    ask: {
      title: "Simulation: run {{tool}} for real?",
      explain: "It is a tool of a connected app; Mokun cannot tell what it changes.",
      run: "Run for real",
      skip: "Skip"
    }
  },
  draft: {
    title: "Proposed automation",
    drafting: "Drafting…",
    failed: "The automation could not be drafted.",
    when: "When",
    what: "What",
    mayDo: "Allowed when unattended",
    edit: "Edit",
    create: "Create",
    needsEdit: "Open Edit to add a name or instructions first.",
    warning: {
      label: "Left out",
      other: "Left out: {{subject}}",
      name_invalid: "The suggested name was not usable: {{subject}}",
      description_missing: "No short description was proposed.",
      prompt_missing: "No instructions were proposed.",
      trigger_dropped: "A trigger was left out: {{subject}}",
      tool_unknown: "An unknown tool was left out: {{subject}}",
      grant_dropped: "A permission was left out: {{subject}}",
      grant_unknown: "A permission for something not available here was left out: {{subject}}",
      grant_needs_explicit: "{{subject}} needs a deliberate choice, so it was left out.",
      notify_invalid: "The notification setting was not usable; the default applies."
    },
    createAndSimulate: "Create and dry run"
  },
  keepAlive: {
    onlyWhileRunning: "Schedules and folder triggers only fire while Mokun is running.",
    failed: "Could not check which projects have scheduled automations.",
    limit:
      "Mokun keeps only a few code projects running in the background. {{count}} more with scheduled automations run only while you have them open.",
    crashed:
      "Mokun stopped restarting the background runtimes that kept crashing (projects: {{count}}). Their scheduled automations run only while you have them open."
  },
  mention: {
    group: "Automations",
    open: "Open",
    starting: "Starting {{agent}}…"
  },
  fromChat: {
    menu: "Make an automation from this chat",
    failed: "The chat could not be read."
  },
  run: {
    label: "Trigger",
    link: "View instructions from @{{agent}}",
    scheduled: "On a schedule",
    folder: "New files",
    newFiles: "New files: {{names}}",
    andMore: "{{names}} and {{count}} more",
    caughtUp: "caught up at {{time}}",
    manual: "Started with Run now",
    test: "Test run",
    external: "Started from outside Mokun",
    externalWith: "Started from outside Mokun: {{text}}",
    caption: "You can just keep writing here, like in any chat. The agent gets the run so far.",
    row: {
      caughtUp: "Caught up at {{time}}",
      label: "Automation run",
      failed: "Failed",
      paused: "Paused",
      running: "Running",
      mention: "Started with @",
      schedule: "Scheduled",
      folder: "New files",
      manual: "Run now",
      test: "Test run",
      external: "Started from outside"
    }
  },
  inbox: {
    agentGone: "This automation no longer exists.",
    missedBecause: "Missed: {{cause}}",
    missed: "Missed, not made up",
    title: "Results",
    filterLabel: "Filter results",
    filter: { all: "All", unread: "Unread", problems: "Problems" },
    empty: {
      all: "No results yet. Runs that finish on their own show up here.",
      unread: "Nothing unread.",
      problems: "No problems."
    },
    open: "Open {{title}}",
    unreadDot: "Unread",
    quiet: "Nothing new",
    deliveryFailed: "Not saved as a file: {{error}}",
    savedFile: "Saved as {{file}}",
    status: {
      running: "Running",
      waiting: "Waiting for you",
      completed: "Done",
      failed: "Failed",
      cancelled: "Cancelled",
      skipped: "Skipped",
      blocked: "Blocked",
      unknown: "Unknown status"
    },
    skipCount_one: "skipped once",
    skipCount_other: "skipped {{count}} times",
    thisProject: "This project",
    queueRemoved: "Removed from the queue before it started."
  },
  pause: {
    pill: "Paused",
    agent: "{{name}} active",
    all: "Pause all automations",
    resumeAll: "Resume all automations",
    resume: "Resume",
    editorLabel: "Active",
    takesEffect: "Takes effect at once, without Save.",
    banner:
      "All automations are paused. Nothing starts on a schedule or from a folder. @, Run now and test runs still work.",
    failed: "The pause could not be changed."
  },
  notify: {
    label: "Notify me about runs",
    default: "Automatic",
    always: "Always",
    when_result: "Only when there is something new",
    never: "Never",
    note: "Failures and runs waiting for you always notify.",
    explain: {
      default: "Mokun sets this when you save the automation.",
      always: "Every finished run notifies you and appears in Results.",
      when_result: "Quiet runs show up under All in Results.",
      never: "No notifications. Runs still appear in Results."
    }
  },
  runs: {
    title: "Runs",
    latest: "Latest run",
    earlier: "Earlier runs",
    none: "No runs yet."
  },
  check: {
    title: "Ready to run on its own?",
    note: "Checks the model, connections and folders without starting a run.",
    now: "Check now",
    checking: "Checking…",
    ready: "Everything is ready.",
    failed: "The check could not run."
  },
  didNotRun: {
    line: "Did not run at {{time}} — {{reason}}"
  },
  chatSpace: {
    started: "“{{agent}}” was started in the background. Open the Chat tab to follow it.",
    unavailable:
      "“{{agent}}” belongs to the chat space, but Mokun cannot reach where it runs from the Code tab. Open the Chat tab and start it there."
  },
  pending: {
    due: "Due since {{time}}",
    files: "Files waiting since {{time}} ({{count}})",
    nextTry: "next try {{time}}"
  },
  diagnostic: {
    agentBusyHere: "This automation is already running or waiting for you.",
    lane_busy: "Another background run is using the model right now.",
    model_no_endpoint: "No model is set up.",
    model_unreachable: "The model {{subject}} cannot be reached.",
    mcp_not_connected: "{{subject}} is not connected.",
    script_not_granted: "The command {{subject}} is not allowed yet.",
    folder_missing: "The folder {{subject}} does not exist.",
    folder_unreadable: "The folder {{subject}} cannot be read.",
    missed: "The scheduled time passed without a run.",
    start_failed: "The run could not be started.",
    more: "{{text}} (+{{count}})",
    needs_trust: "The automation file has not been trusted yet.",
    unknown: "Something stops this automation from starting.",
    agent_busy: "{{subject}} is already running or waiting for you."
  },
  templates: {
    title: "Start from a template",
    failed: "The templates could not be loaded.",
    categories: "Template categories",
    category: {
      all: "All",
      work: "Work",
      documents: "Documents",
      learning: "Learning",
      home: "Home",
      watchers: "Watchers",
      on_call: "On call"
    },
    use: "Use template {{title}}",
    connect: "Connect",
    needs: "Needs {{names}}",
    setup: {
      folder: "Choose the folder to watch",
      time: "Pick when it should run",
      text: "Add what it should look at"
    }
  },
  deepLink: {
    title: "Start “{{agent}}”?",
    message:
      "Another app or a web page asked Mokun to run this automation. It runs with its own permissions. A link with text always asks; otherwise you are asked once per automation.",
    withText: "Text it sends: {{text}}",
    start: "Start automation",
    notFound: "No automation named “{{name}}” was found.",
    allowedNote: "Links from other apps may start this automation without asking.",
    revoke: "Revoke link permission",
    trustTitle: "“{{agent}}” needs your trust first",
    trustMessage:
      "A link cannot start an automation whose powers you have not reviewed. Review them and trust the automation, then open the link again.",
    review: "Review and trust"
  },
  trust: {
    title: "Needs your trust",
    note: "This file asks for powers of its own. Nothing in it starts on its own until you trust it.",
    changed:
      "This file changed since you trusted it. Nothing in it starts on its own until you trust it again.",
    pill: "Needs your trust",
    grants: "Allowed when unattended:",
    script: "Runs this script:",
    triggers: "Starts:",
    nothing: "This file asks for no extra powers.",
    action: "Trust this automation",
    failed: "The automation could not be trusted."
  }
} as const;

export const agents: SectionCatalogs<typeof en> = {
  en,
  de: {
    page: {
      title: "Automationen",
      subtitle:
        "Eine Automation wird von dir, per Zeitplan oder durch einen Ordner gestartet. Jeder Lauf ist ein eigener Chat.",
      subtitleCode:
        "Eine Automation wird von dir oder mit @ in einem Chat gestartet. Jeder Lauf ist ein eigener Chat.",
      new: "Neue Automation"
    },
    describe: {
      label: "Beschreibe die Automation",
      placeholder: "Beschreibe, was die Automation tun soll…",
      when: "Wann?",
      chip: {
        folder: "Neue Datei im Ordner",
        manual: "Nur auf Knopfdruck",
        daily: "Jeden Tag um 8:00"
      },
      continue: "Weiter",
      more: "Mehr…"
    },
    waiting: {
      title: "Wartet auf dich",
      wants: "{{agent}} möchte {{tool}} verwenden",
      asks: "{{agent}} braucht deine Antwort",
      once: "Nur dieses Mal",
      always: "Immer erlauben",
      end: "Lauf beenden",
      open: "Chat öffnen",
      paused: "Der Lauf ist angehalten, nicht abgebrochen.",
      badge: "{{count}} wartend oder ungelesen",
      stale: "Diese Frage hat sich schon erledigt. Sieh dir den Lauf noch einmal an.",
      importedAlways:
        "Diese Automation stammt aus {{source}} und lässt sich hier nicht ändern, deshalb kann „Immer erlauben“ die Regel nirgends speichern. Kopiere sie zuerst nach Mokun oder erlaube nur dieses Mal.",
      noAskId: "Das lässt sich von hier aus nicht erlauben. Öffne den Lauf, um zu antworten.",
      gone: "Der Lauf wartet nicht mehr auf eine Antwort.",
      noGrantScope:
        "Es ließ sich nicht feststellen, wo die Berechtigungen dieser Automation gespeichert sind. Deshalb wurde nichts gemerkt."
    },
    list: {
      title: "Deine Automationen",
      allProjects: "Alle Projekte",
      readOnly: "Schreibgeschützt",
      next: "Nächster Lauf: {{when}}",
      runNow: "Jetzt ausführen",
      runNowFor: "{{name}} jetzt ausführen",
      started: "Gestartet {{time}}",
      runNowHint:
        "Startet jetzt einen echten Lauf mit deinen normalen Freigaben. Wirf im Editor zuerst per Simulation einen Blick darauf.",
      triggerProblem: "Auslöser-Problem: {{message}}"
    },
    state: {
      waiting: "Wartet auf dich",
      running: "Läuft",
      failed: "Fehlgeschlagen",
      scheduled: "Geplant",
      idle: "Auf Zuruf"
    },
    nextRun: {
      today: "Heute, {{time}}",
      tomorrow: "Morgen, {{time}}",
      on: "{{day}}, {{time}}"
    },
    trigger: {
      everyHours_one: "Jede Stunde",
      everyHours_other: "Alle {{count}} Stunden",
      everyDay: "Jeden Tag um {{time}}",
      weekdays: "Werktags um {{time}}",
      onDays: "{{days}} um {{time}}",
      folder: "Neue Dateien in {{folder}}",
      folderPattern: "Neue Dateien ({{pattern}}) in {{folder}}",
      manualOnly: "Nur, wenn du sie mit @ startest",
      previewFailed: "Dieser Zeitplan konnte nicht geprüft werden. Versuche es erneut.",
      invalid: "Das ist kein gültiger Zeitplan.",
      noUpcoming: "{{when}} – aber es steht kein Lauf mehr an.",
      nextRuns: "Nächste Läufe",
      sheetTitle: "Wann soll „{{name}}“ laufen?",
      sheetSubtitle: "Eine Automation kann mehrere Auslöser haben. Der Start mit @ geht immer.",
      save: "Auslöser hinzufügen",
      kindSchedule: "Zeitplan",
      kindFolder: "Ordner",
      repeat: "Wiederholung",
      repeatHour: "Stündlich",
      repeatDay: "Täglich",
      repeatWeekday: "Werktags",
      repeatWeek: "Wöchentlich",
      hours: "Alle wie viele Stunden",
      time: "Uhrzeit",
      days: "Tage",
      folderLabel: "Ordner",
      folderPlaceholder: "Pfad zum Ordner",
      choose: "Auswählen…",
      pickFailed: "Der Ordner ließ sich nicht auswählen.",
      patternLabel: "Dateinamen (optional)",
      patternHint: "Ein Muster wie *.pdf. Leer heißt: jede neue Datei.",
      recursive: "Unterordner einbeziehen",
      incomplete: "Ergänze die fehlenden Angaben.",
      search: "Auslöser suchen",
      kinds: "Art des Auslösers",
      group: {
        start: "Du startest sie",
        time: "Zeit",
        event: "Wenn etwas passiert"
      },
      tileMention: "@ im Chat",
      tileMentionCaption: "Immer dabei",
      tileScheduleCaption: "Zu festen Zeiten",
      tileFolder: "Neue Datei im Ordner",
      tileFolderCaption: "Wenn eine Datei ankommt",
      kindOnce: "Einmalig",
      tileOnceCaption: "Einmal, an einem Datum",
      kindCron: "Benutzerdefiniert (Cron)",
      tileCronCaption: "Dein eigener Cron-Ausdruck",
      date: "Datum",
      cronLabel: "Cron-Ausdruck",
      cronHint: "Fünf Felder: Minute, Stunde, Tag des Monats, Monat, Wochentag. Ortszeit.",
      done: "{{when}} · erledigt",
      bundle: "Kommen mehrere Dateien kurz nacheinander, wird es ein Lauf.",
      scheduleNote: "Läuft von selbst zu den Zeiten, die du festlegst.",
      folderNote: "Läuft, sobald eine neue Datei im Ordner landet.",
      folderAccess:
        "Der Ordner wird dem Lauf automatisch freigegeben: Lesen ist erlaubt, Ändern nur, wenn du es unter „Erlaubt ohne dich“ erlaubst.",
      unsupported: "Ein Auslöser, den diese Version nicht bearbeiten kann"
    },
    cancel: "Abbrechen",
    retry: "Erneut versuchen",
    loading: "Wird geladen…",
    empty: {
      title: "Noch keine Automationen",
      text: "Beschreibe oben eine Aufgabe oder starte mit einer Vorlage."
    },
    errors: {
      load: "Die Automationen ließen sich nicht laden.",
      loadTitle: "Automationen konnten nicht geladen werden",
      save: "Die Automation ließ sich nicht speichern.",
      delete: "Die Automation ließ sich nicht löschen.",
      run: "Der Lauf ließ sich nicht starten.",
      grant: "Die Erlaubnis ließ sich nicht speichern.",
      answer: "Die Antwort ließ sich nicht senden.",
      withReason: "{{what}} {{reason}}"
    },
    model: {
      gated:
        "Läufe ohne dich warten auf diesem Server, bis ein anderer Lauf oder ein Chat ihn freigibt.",
      useDefault: "App-Standard",
      isDefault: "Standardmodell der App",
      singleSlot: "Lokales Modell mit einem Slot: Ein Hintergrundlauf bremst laufende Chats."
    },
    editor: {
      saveAndRun: "Speichern und ausführen",
      saveAndTest: "Speichern und Testlauf starten",
      saved: "Gespeichert",
      newTitle: "Neue Automation",
      back: "Zurück",
      delete: "Löschen",
      test: "Testlauf (echt)",
      testing: "Wird gestartet…",
      save: "Speichern",
      saving: "Wird gespeichert…",
      readOnly: "Diese Automation stammt aus {{source}} und lässt sich hier nicht ändern.",
      copy: "In Mokun übernehmen",
      when: "Wann sie läuft",
      addTrigger: "Zeitplan oder Ordner hinzufügen…",
      removeTrigger: "Auslöser entfernen",
      what: "Was sie tut",
      titleLabel: "Titel",
      titlePlaceholder: "Morgenübersicht",
      handleLabel: "Kürzel",
      handleHint:
        "Der kurze Name nach @, die die Automation startet. Buchstaben, Ziffern, - und _. Beginnt mit einem Buchstaben oder einer Ziffer.",
      handleIssue: {
        empty: "Gib ein Kürzel ein.",
        invalid:
          "Nur Buchstaben, Ziffern, - und _, beginnend mit einem Buchstaben oder einer Ziffer (bis zu 64 Zeichen).",
        reserved: "Dieses Kürzel ist reserviert.",
        taken: "Eine Automation mit diesem Kürzel gibt es schon."
      },
      promptLabel: "Anweisungen",
      promptPlaceholder:
        "Zum Beispiel: Lies jeden Morgen die neuen Nachrichten in den Team-Notizen und liste auf, was heute eine Antwort braucht.",
      descriptionLabel: "Kurzbeschreibung",
      descriptionHint: "Optional. Bleibt sie leer, steht dort die erste Zeile der Anweisungen.",
      modelLabel: "Modell",
      workflowLabel: "Ablauf zu Beginn",
      workflowNote:
        "Ein gespeicherter Browser-Ablauf wird zuerst kostenlos abgespielt; die Anweisungen setzen auf der Seite fort, auf der er endet.",
      workflowNone: "Keiner",
      workflowFailed: "Die Abläufe konnten nicht gelesen werden.",
      scriptCheckedOnSave: "Wird beim Speichern geprüft.",
      changedTitle: "Diese Automation wurde auf dem Datenträger geändert",
      changedMessage:
        "Die Datei wurde geändert, nachdem du sie geöffnet hast – in einem anderen Fenster oder von Hand. Lade neu, um die Datei zu übernehmen, oder speichere trotzdem, um sie durch dieses Formular zu ersetzen.",
      saveAnyway: "Trotzdem speichern",
      reloadTitle: "Neu laden und Änderungen verwerfen?",
      reloadMessage:
        "Das Formular enthält Änderungen, die du nicht gespeichert hast. Neu laden ersetzt sie durch die Datei, wie sie jetzt ist.",
      unsaved: "Nicht gespeicherte Änderungen",
      hint: {
        title: "Titel hinzufügen",
        handle: "Kürzel korrigieren",
        prompt: "Anweisungen hinzufügen",
        script: "Befehl hinzufügen"
      },
      mayDo: "Erlaubt ohne dich",
      mayDoNote: "Was sie tun darf, während niemand zuschaut.",
      removeGrant: "Erlaubnis {{rule}} entfernen",
      after: "Wenn sie fertig ist",
      project: "Projekt",
      noProject: "Kein Projekt",
      everyProject: "In jedem Projekt nutzen",
      moveFailed: "Die Automation konnte nicht verschoben werden.",
      homeRefusal: {
        notFound: "Diese Automation gibt es nicht mehr.",
        exists: "Am Ziel gibt es schon eine Automation mit diesem Kürzel.",
        running:
          "Die Automation läuft oder wartet auf dich. Verschiebe sie, wenn der Lauf vorbei ist.",
        sameHome: "Sie liegt dort bereits.",
        needsTrust: "Vertraue der Automation zuerst, dann lässt sie sich in jedem Projekt nutzen.",
        needsNoProject: "Nur eine Automation ohne Projekt lässt sich in jedem Projekt nutzen.",
        projectNotFound: "Dieses Projekt gibt es nicht mehr.",
        projectArchived: "Dieses Projekt ist archiviert. Stelle es zuerst wieder her.",
        projectDesign: "Ein Design-Projekt kann keine Automationen enthalten."
      },
      deleteTitle: "„{{name}}“ löschen?",
      deleteMessage:
        "Die Datei der Automation wird entfernt. Ihre bisherigen Lauf-Chats bleiben erhalten.",
      catchUp:
        "Eine verpasste Ausführung wird nur nachgeholt, solange sie näher liegt als der nächste reguläre Lauf, sonst wird sie als verpasst vermerkt.",
      modeLabel: "Läuft als",
      modeModel: "Modell",
      modeScript: "Skript (ohne KI)",
      scriptLabel: "Befehl",
      scriptHint:
        "Läuft im Projektordner ohne Modell und ohne Netzwerk, solange du es nicht erlaubst. Keine Ausgabe heißt: nichts Neues.",
      scriptAllowed: "Erlaubt ohne dich.",
      scriptNotAllowed: "Noch nicht erlaubt. Bei einem Skript-Lauf gibt es niemanden zum Fragen.",
      scriptAllow: "Diesen Befehl ohne Aufsicht erlauben",
      sameChat: "In einem Chat fortsetzen",
      sameChatHint: "Jeder Lauf wird an denselben Chat angehängt, statt einen neuen zu beginnen.",
      deliverFile: "Zusätzlich als Datei in der Bibliothek speichern",
      deliverFileHint:
        "Jede fertige Antwort wird als Markdown-Datei in der Projektbibliothek gespeichert.",
      lastFile: "Neueste Datei: {{file}}",
      openLibrary: "Bibliothek öffnen",
      testNote:
        "Ein Testlauf nutzt deine normalen Freigaben, löst keine Mitteilung aus und zählt nicht als letzter Lauf. Seine Seiteneffekte passieren wirklich.",
      testStart: "Testlauf starten",
      discardTitle: "Nicht gespeicherte Änderungen verwerfen?",
      discardMessage: "Diese Automation hat Änderungen, die du nicht gespeichert hast.",
      keepEditing: "Weiter bearbeiten",
      discard: "Trotzdem verwerfen",
      runPanel: "Ausprobieren",
      toolsLabel: "Tools, die sie nutzen darf",
      toolsHint:
        "Begrenzt, welche Tools die Automation aufrufen kann. Entferne alle, um die Begrenzung aufzuheben.",
      removeTool: "Tool {{tool}} entfernen",
      clearTools: "Alle entfernen",
      whenNoteCode:
        "In einem Code-Projekt startet eine Automation nur mit @. Öffne Automationen im Chat-Tab, um einen Zeitplan hinzuzufügen.",
      mentionRow: "Im Chat",
      alwaysOn: "Immer aktiv",
      editTrigger: "Bearbeiten",
      subtitleCode:
        "Eine Automation erledigt eine Aufgabe für dich, wenn du sie mit @ in einem Chat rufst."
    },
    skills: {
      title: "Skills",
      note: "Skills, die jeder Lauf lädt, als hättest du sie im Chat gewählt.",
      remove: "Skill {{name}} entfernen",
      missing: "Dieser Skill ist nicht mehr installiert.",
      add: "Skill hinzufügen",
      noneInstalled: "Keine Skills installiert.",
      allChosen: "Alle installierten Skills sind gewählt.",
      failed: "Die Skills konnten nicht geladen werden."
    },
    permissions: {
      failed: "Die verfügbaren Verbindungen konnten nicht geladen werden.",
      editFailed: "Die Änderung konnte nicht angewendet werden.",
      connections: "Verbindungen",
      files: "Dateien & Ordner",
      web: "Web",
      commands: "Befehle",
      other: "Zusätzliche Regeln",
      connect: "Verbinden",
      notConnected:
        "Gerade nicht verbunden. Verbinde sie, um festzulegen, was die Automation darf.",
      tools: "Tools von {{name}} anzeigen",
      levelFor: "Zugriff auf {{name}}",
      allTools: "alle Tools",
      toolCount_one: "{{count}} Tool",
      toolCount_other: "{{count}} Tools",
      allToolsSwitch: "Alle Tools von {{name}}, auch später hinzugefügte",
      toolHint: {
        reads: "Laut Connector liest er nur.",
        destructive: "Laut Connector löscht oder überschreibt er."
      },
      removeConnection: "Gesamten Zugriff auf {{name}} entfernen",
      removeFolder: "Ordner {{path}} entfernen",
      folder: {
        read: "Lesen",
        write: "Lesen + schreiben",
        delete: "+ Löschen"
      },
      search: "Websuche",
      addSite: "Website hinzufügen",
      siteAccess: {
        read: "{{name}}, die Automation darf Seiten lesen",
        operate: "{{name}}, die Automation darf die Website im Browser bedienen"
      },
      operateSite: "Darf diese Website im Browser bedienen",
      siteChoice: "Wie die Automation die Website nutzt",
      sitePlaceholder: "beispiel.de",
      site: {
        read: "Lesen",
        operate: "Im Browser bedienen"
      },
      removeSite: "Website {{domain}} entfernen",
      allWebsites: "Alle Websites",
      addCommand: "Befehl hinzufügen",
      commandPlaceholder: "git status",
      commandsNote: "Erlaubt ist nur der genaue Befehl. Platzhalter werden nicht angeboten.",
      removeCommand: "Befehl {{command}} entfernen",
      access: {
        read: "Liest",
        write: "Ändert etwas",
        delete: "Löscht"
      },
      new: "Neu",
      never: "Noch nicht genutzt",
      lastUsed: "Zuletzt genutzt {{when}}",
      unusedFor: "Seit {{days}} Tagen nicht genutzt",
      suggest: {
        domains: "„{{label}}“ erlauben ({{count}} Websites einzeln freigegeben)",
        folder: "„{{label}}“ erlauben ({{count}} Dateien einzeln freigegeben)"
      },
      everythingElse: "Alles andere hält den Lauf an und fragt dich.",
      more: "Befehle und Regeln…",
      countLine: "{{count}} erlaubt",
      note: {
        connections: "Apps und Dienste, die sie nutzen darf",
        files: "Wo sie lesen oder schreiben darf",
        web: "Seiten, die sie öffnen, und Sites, die sie steuern darf",
        commands: "Shell-Befehle, die sie ausführen darf",
        other: "Regeln, die keine Gruppe oben abdeckt"
      },
      addLabel: {
        connections: "Neue Verbindung…",
        files: "Ordner",
        web: "Site",
        commands: "Befehl"
      },
      addAria: {
        connections: "Neue Verbindung",
        files: "Ordner hinzufügen",
        web: "Website hinzufügen",
        commands: "Befehl hinzufügen"
      },
      edited: "Geändert",
      removed: "Entfernt",
      undo: "Rückgängig",
      undoRemove: "Entfernen von {{name}} rückgängig machen",
      removeSearch: "Websuche entfernen",
      dirty: {
        added: "{{count}} hinzugefügt",
        removed: "{{count}} entfernt",
        changed: "{{count}} geändert",
        line: "{{parts}} – noch nicht gespeichert"
      },
      revert: "Zurücksetzen"
    },
    dryRun: {
      allowNote: "Das fügt die Regeln nur dem Formular hinzu. Speichere, um sie zu übernehmen.",
      addedToForm: "Zum Formular hinzugefügt. Speichere, um es zu übernehmen.",
      start: "Simulation",
      note: "Führt die Automation einmal als Chat aus, den du verfolgst. Eingebaute Schreibzugriffe werden nur aufgelistet; Tools verbundener Apps fragen vor dem Start nach.",
      title: "Simulation",
      running: "Läuft… Fragt sie nach einem Tool, antworte hier oder in ihrem Chat.",
      wouldDo: "Sie hätte Folgendes getan:",
      wouldCall: "Würde {{label}} aufrufen",
      nothing: "Sie hätte nichts Eingebautes verändert.",
      ended: "Die Simulation wurde vorzeitig beendet.",
      needsTitle: "Noch nicht erlaubt ohne dich",
      needs: "Diese Automation braucht: {{rules}}",
      allowAll: "Alle erlauben",
      review: "Prüfen",
      openChat: "Ganzen Lauf anzeigen",
      banner:
        "Simulation von {{agent}} · eingebaute Schreibzugriffe wurden nur aufgelistet · Tools verbundener Apps liefen nur dort, wo du „Echt ausführen“ gewählt hast",
      testBanner: "Testlauf von {{agent}}",
      backToEditor: "Zurück zum Editor",
      safe: "Sicher",
      ask: {
        title: "Simulation: {{tool}} echt ausführen?",
        explain: "Das ist ein Tool einer verbundenen App; Mokun kann nicht sagen, was es ändert.",
        run: "Echt ausführen",
        skip: "Überspringen"
      }
    },
    draft: {
      title: "Vorgeschlagene Automation",
      drafting: "Entwurf wird erstellt…",
      failed: "Die Automation konnte nicht entworfen werden.",
      when: "Wann",
      what: "Was",
      mayDo: "Erlaubt ohne dich",
      edit: "Bearbeiten",
      create: "Erstellen",
      needsEdit: "Öffne „Bearbeiten“, um zuerst einen Namen oder Anweisungen zu ergänzen.",
      warning: {
        label: "Weggelassen",
        other: "Weggelassen: {{subject}}",
        name_invalid: "Der vorgeschlagene Name war nicht brauchbar: {{subject}}",
        description_missing: "Es wurde keine Kurzbeschreibung vorgeschlagen.",
        prompt_missing: "Es wurden keine Anweisungen vorgeschlagen.",
        trigger_dropped: "Ein Auslöser wurde weggelassen: {{subject}}",
        tool_unknown: "Ein unbekanntes Tool wurde weggelassen: {{subject}}",
        grant_dropped: "Eine Berechtigung wurde weggelassen: {{subject}}",
        grant_unknown:
          "Eine Berechtigung für etwas, das hier nicht verfügbar ist, wurde weggelassen: {{subject}}",
        grant_needs_explicit:
          "{{subject}} braucht eine bewusste Entscheidung und wurde deshalb weggelassen.",
        notify_invalid:
          "Die Benachrichtigungseinstellung war nicht brauchbar; es gilt der Standard."
      },
      createAndSimulate: "Anlegen und simulieren"
    },
    keepAlive: {
      onlyWhileRunning: "Zeitpläne und Ordner-Auslöser greifen nur, solange Mokun läuft.",
      failed: "Es konnte nicht geprüft werden, welche Projekte geplante Automationen haben.",
      limit:
        "Mokun hält nur wenige Code-Projekte im Hintergrund am Laufen. {{count}} weitere mit geplanten Automationen laufen nur, solange du sie geöffnet hast.",
      crashed:
        "Mokun startet die Hintergrund-Laufzeiten nicht mehr neu, die immer wieder abgestürzt sind (Projekte: {{count}}). Ihre geplanten Automationen laufen nur, solange du sie geöffnet hast."
    },
    mention: {
      group: "Automationen",
      open: "Öffnen",
      starting: "{{agent}} wird gestartet…"
    },
    fromChat: {
      menu: "Automation aus diesem Chat machen",
      failed: "Der Chat ließ sich nicht lesen."
    },
    run: {
      label: "Auslöser",
      link: "Anweisung von @{{agent}} ansehen",
      scheduled: "Nach Zeitplan",
      folder: "Neue Dateien",
      newFiles: "Neue Dateien: {{names}}",
      andMore: "{{names}} und {{count}} weitere",
      caughtUp: "nachgeholt um {{time}}",
      manual: "Mit „Jetzt ausführen“ gestartet",
      test: "Testlauf",
      external: "Von außerhalb von Mokun gestartet",
      externalWith: "Von außerhalb von Mokun gestartet: {{text}}",
      caption:
        "Du kannst hier einfach weiterschreiben, wie in jedem Chat. Der Agent bekommt den bisherigen Lauf mit.",
      row: {
        caughtUp: "Nachgeholt um {{time}}",
        label: "Lauf der Automation",
        failed: "Fehlgeschlagen",
        paused: "Angehalten",
        running: "Läuft",
        mention: "Mit @ gestartet",
        schedule: "Geplant",
        folder: "Neue Dateien",
        manual: "Jetzt ausgeführt",
        test: "Testlauf",
        external: "Von außen gestartet"
      }
    },
    inbox: {
      agentGone: "Diese Automation gibt es nicht mehr.",
      missedBecause: "Verpasst: {{cause}}",
      missed: "Verpasst, nicht nachgeholt",
      title: "Ergebnisse",
      filterLabel: "Ergebnisse filtern",
      filter: { all: "Alle", unread: "Ungelesen", problems: "Probleme" },
      empty: {
        all: "Noch keine Ergebnisse. Läufe, die von selbst enden, erscheinen hier.",
        unread: "Nichts Ungelesenes.",
        problems: "Keine Probleme."
      },
      open: "{{title}} öffnen",
      unreadDot: "Ungelesen",
      quiet: "Nichts Neues",
      deliveryFailed: "Nicht als Datei gespeichert: {{error}}",
      savedFile: "Gespeichert als {{file}}",
      status: {
        running: "Läuft",
        waiting: "Wartet auf dich",
        completed: "Fertig",
        failed: "Fehlgeschlagen",
        cancelled: "Abgebrochen",
        skipped: "Übersprungen",
        blocked: "Blockiert",
        unknown: "Status unbekannt"
      },
      skipCount_one: "einmal übersprungen",
      skipCount_other: "{{count}}-mal übersprungen",
      thisProject: "Dieses Projekt",
      queueRemoved: "Aus der Warteschlange entfernt, bevor er begann."
    },
    pause: {
      pill: "Pausiert",
      agent: "{{name}} aktiv",
      all: "Alle Automationen pausieren",
      resumeAll: "Alle Automationen fortsetzen",
      resume: "Fortsetzen",
      editorLabel: "Aktiv",
      takesEffect: "Wirkt sofort, ohne Speichern.",
      banner:
        "Alle Automationen sind pausiert. Nichts startet nach Zeitplan oder aus einem Ordner. @, „Jetzt ausführen“ und Testläufe gehen weiterhin.",
      failed: "Die Pause konnte nicht geändert werden."
    },
    notify: {
      label: "Über Läufe benachrichtigen",
      default: "Automatisch",
      always: "Immer",
      when_result: "Nur wenn es etwas Neues gibt",
      never: "Nie",
      note: "Fehlschläge und Läufe, die auf dich warten, melden sich immer.",
      explain: {
        default: "Mokun legt das beim Speichern der Automation fest.",
        always: "Jeder beendete Lauf meldet sich bei dir und erscheint unter „Ergebnisse“.",
        when_result: "Stille Läufe erscheinen nur unter „Alle“ in den Ergebnissen.",
        never: "Keine Mitteilungen. Läufe erscheinen trotzdem unter „Ergebnisse“."
      }
    },
    runs: {
      title: "Läufe",
      latest: "Letzter Lauf",
      earlier: "Frühere Läufe",
      none: "Noch keine Läufe."
    },
    check: {
      title: "Bereit, allein zu laufen?",
      note: "Prüft Modell, Verbindungen und Ordner, ohne einen Lauf zu starten.",
      now: "Jetzt prüfen",
      checking: "Wird geprüft…",
      ready: "Alles bereit.",
      failed: "Die Prüfung ließ sich nicht ausführen."
    },
    didNotRun: {
      line: "Lief um {{time}} nicht – {{reason}}"
    },
    chatSpace: {
      started:
        "„{{agent}}“ wurde im Hintergrund gestartet. Öffne den Chat-Tab, um den Lauf zu verfolgen.",
      unavailable:
        "„{{agent}}“ gehört zum Chat-Bereich, aber vom Code-Tab aus ist der Ort, an dem sie läuft, nicht erreichbar. Öffne den Chat-Tab und starte sie dort."
    },
    pending: {
      due: "Fällig seit {{time}}",
      files: "Dateien warten seit {{time}} ({{count}})",
      nextTry: "nächster Versuch {{time}}"
    },
    diagnostic: {
      agentBusyHere: "Diese Automation läuft bereits oder wartet auf dich.",
      lane_busy: "Ein anderer Hintergrundlauf nutzt gerade das Modell.",
      model_no_endpoint: "Es ist kein Modell eingerichtet.",
      model_unreachable: "Das Modell {{subject}} ist nicht erreichbar.",
      mcp_not_connected: "{{subject}} ist nicht verbunden.",
      script_not_granted: "Der Befehl {{subject}} ist noch nicht erlaubt.",
      folder_missing: "Den Ordner {{subject}} gibt es nicht.",
      folder_unreadable: "Der Ordner {{subject}} lässt sich nicht lesen.",
      missed: "Die geplante Zeit verstrich ohne Lauf.",
      start_failed: "Der Lauf konnte nicht gestartet werden.",
      more: "{{text}} (+{{count}})",
      needs_trust: "Der Datei dieser Automation wird noch nicht vertraut.",
      unknown: "Etwas hindert diese Automation am Start.",
      agent_busy: "{{subject}} läuft bereits oder wartet auf dich."
    },
    templates: {
      title: "Mit einer Vorlage starten",
      failed: "Die Vorlagen ließen sich nicht laden.",
      categories: "Vorlagenkategorien",
      category: {
        all: "Alle",
        work: "Arbeit",
        documents: "Dokumente",
        learning: "Lernen",
        home: "Zuhause",
        watchers: "Beobachter",
        on_call: "Bereitschaft"
      },
      use: "Vorlage {{title}} verwenden",
      connect: "Verbinden",
      needs: "Braucht {{names}}",
      setup: {
        folder: "Wähle den Ordner, der beobachtet wird",
        time: "Wähle, wann sie laufen soll",
        text: "Ergänze, was sie sich ansehen soll"
      }
    },
    deepLink: {
      title: "„{{agent}}“ starten?",
      message:
        "Eine andere App oder eine Webseite hat Mokun gebeten, diese Automation auszuführen. Sie läuft mit ihren eigenen Erlaubnissen. Ein Link mit Text fragt immer nach; sonst wirst du einmal pro Automation gefragt.",
      withText: "Text, den sie mitschickt: {{text}}",
      start: "Automation starten",
      notFound: "Eine Automation namens „{{name}}“ gibt es nicht.",
      allowedNote: "Links aus anderen Apps dürfen diese Automation ohne Nachfrage starten.",
      revoke: "Link-Freigabe widerrufen",
      trustTitle: "„{{agent}}“ braucht zuerst dein Vertrauen",
      trustMessage:
        "Ein Link kann keine Automation starten, deren Befugnisse du nicht geprüft hast. Prüfe sie, vertraue der Automation und öffne den Link dann erneut.",
      review: "Prüfen und vertrauen"
    },
    trust: {
      title: "Braucht dein Vertrauen",
      note: "Diese Datei verlangt eigene Befugnisse. Nichts darin startet von selbst, bis du ihr vertraust.",
      changed:
        "Diese Datei hat sich geändert, seit du ihr vertraut hast. Nichts darin startet von selbst, bis du ihr erneut vertraust.",
      pill: "Braucht dein Vertrauen",
      grants: "Erlaubt ohne dich:",
      script: "Führt dieses Skript aus:",
      triggers: "Startet:",
      nothing: "Diese Datei verlangt keine zusätzlichen Befugnisse.",
      action: "Dieser Automation vertrauen",
      failed: "Der Automation konnte nicht vertraut werden."
    }
  },
  es: {
    page: {
      title: "Automatizaciones",
      subtitle:
        "Una automatización hace una tarea por ti: cuando la llamas, según un horario o cuando ocurre algo.",
      subtitleCode: "Una automatización hace una tarea por ti, iniciada por ti o con @ en un chat.",
      new: "Nueva automatización"
    },
    describe: {
      label: "¿Qué debe hacer Mokun por ti y cuándo?",
      placeholder: "¿Qué debe hacer Mokun por ti y cuándo?",
      when: "¿Cuándo?",
      chip: {
        folder: "Archivo nuevo en carpeta",
        manual: "Solo a demanda",
        daily: "Cada día a las 8:00"
      },
      continue: "Configurar automatización",
      more: "Más…"
    },
    waiting: {
      title: "Esperando tu respuesta",
      wants: "{{agent}} quiere usar {{tool}}",
      asks: "{{agent}} necesita tu respuesta",
      once: "Solo esta vez",
      always: "Permitir siempre",
      end: "Terminar ejecución",
      open: "Abrir chat",
      paused: "La ejecución está en pausa, no cancelada.",
      badge: "{{count}} en espera o sin leer",
      stale: "Esa pregunta ya quedó atrás. Vuelve a mirar la ejecución.",
      importedAlways:
        "Esta automatización procede de {{source}} y no se puede cambiar aquí, así que «Permitir siempre» no tiene dónde guardar la regla. Cópiala primero a Mokun o permite solo esta vez.",
      noAskId: "Esto no se puede permitir desde aquí. Abre la ejecución para responder.",
      gone: "La ejecución ya no espera una respuesta.",
      noGrantScope:
        "No se pudo averiguar dónde se guardan los permisos de esta automatización, así que no se recordó nada."
    },
    list: {
      title: "En este proyecto",
      allProjects: "Todos los proyectos",
      readOnly: "Solo lectura",
      next: "Próxima ejecución: {{when}}",
      runNow: "Ejecutar ahora",
      runNowFor: "Ejecutar {{name}} ahora",
      started: "Iniciado {{time}}",
      runNowHint:
        "Inicia ya una ejecución real con tus aprobaciones habituales. Usa la simulación del editor para verlo antes.",
      triggerProblem: "Problema con el disparador: {{message}}"
    },
    state: {
      waiting: "Esperando tu respuesta",
      running: "En ejecución",
      failed: "Error",
      scheduled: "Programado",
      idle: "Bajo demanda"
    },
    nextRun: {
      today: "Hoy, {{time}}",
      tomorrow: "Mañana, {{time}}",
      on: "{{day}}, {{time}}"
    },
    trigger: {
      everyHours_one: "Cada hora",
      everyHours_many: "Cada {{count}} de horas",
      everyHours_other: "Cada {{count}} horas",
      everyDay: "Cada día a las {{time}}",
      weekdays: "Días laborables a las {{time}}",
      onDays: "{{days}} a las {{time}}",
      folder: "Archivos nuevos en {{folder}}",
      folderPattern: "Archivos nuevos ({{pattern}}) en {{folder}}",
      manualOnly: "Solo cuando la inicias con @",
      previewFailed: "No se pudo comprobar esta programación. Inténtalo de nuevo.",
      invalid: "No es una programación válida.",
      noUpcoming: "{{when}}, pero no queda ninguna ejecución por delante.",
      nextRuns: "Próximas ejecuciones",
      sheetTitle: "¿Cuándo debe ejecutarse «{{name}}»?",
      sheetSubtitle:
        "Una automatización puede tener varios activadores. Iniciarla con @ siempre funciona.",
      save: "Añadir activador",
      kindSchedule: "Horario",
      kindFolder: "Carpeta",
      repeat: "Repetición",
      repeatHour: "Cada hora",
      repeatDay: "Cada día",
      repeatWeekday: "Laborables",
      repeatWeek: "Cada semana",
      hours: "Cada cuántas horas",
      time: "Hora",
      days: "Días",
      folderLabel: "Carpeta",
      folderPlaceholder: "Ruta de la carpeta",
      choose: "Elegir…",
      pickFailed: "No se pudo elegir la carpeta.",
      patternLabel: "Nombres de archivo (opcional)",
      patternHint: "Un patrón como *.pdf. Vacío significa cualquier archivo nuevo.",
      recursive: "Incluir subcarpetas",
      incomplete: "Completa los datos que faltan.",
      search: "Buscar activadores",
      kinds: "Tipo de activador",
      group: {
        start: "Lo inicias tú",
        time: "Hora",
        event: "Cuando ocurre algo"
      },
      tileMention: "@ en un chat",
      tileMentionCaption: "Siempre activo",
      tileScheduleCaption: "A horas fijas",
      tileFolder: "Archivo nuevo en una carpeta",
      tileFolderCaption: "Cuando llega un archivo",
      kindOnce: "Una vez",
      tileOnceCaption: "Una sola vez, en una fecha",
      kindCron: "Personalizado (cron)",
      tileCronCaption: "Tu propia expresión cron",
      date: "Fecha",
      cronLabel: "Expresión cron",
      cronHint: "Cinco campos: minuto, hora, día del mes, mes, día de la semana. Hora local.",
      done: "{{when}} · hecho",
      bundle: "Si llegan varios archivos seguidos, se hace una sola ejecución.",
      scheduleNote: "Se ejecuta solo en los momentos que fijes.",
      folderNote: "Se ejecuta cuando llega un archivo nuevo a la carpeta.",
      folderAccess:
        "La carpeta se comparte con la ejecución automáticamente: puede leer en ella y solo cambiar archivos si lo permites en «Permitido sin supervisión».",
      unsupported: "Un disparador que esta versión no puede editar"
    },
    cancel: "Cancelar",
    retry: "Reintentar",
    loading: "Cargando…",
    empty: {
      title: "Aún no hay automatizaciones",
      text: "Describe una tarea arriba o empieza con una plantilla."
    },
    errors: {
      load: "No se pudieron cargar las automatizaciones.",
      loadTitle: "Automatizaciones no disponibles",
      save: "No se pudo guardar la automatización.",
      delete: "No se pudo eliminar la automatización.",
      run: "No se pudo iniciar la ejecución.",
      grant: "No se pudo guardar el permiso.",
      answer: "No se pudo enviar la respuesta.",
      withReason: "{{what}} {{reason}}"
    },
    model: {
      gated:
        "Las ejecuciones sin supervisión esperan su turno en este servidor mientras otra ejecución o un chat lo usa.",
      useDefault: "Predeterminado de la app",
      isDefault: "Modelo predeterminado de la app",
      singleSlot:
        "Modelo local con un solo slot: una ejecución en segundo plano ralentiza los chats en curso."
    },
    editor: {
      saveAndRun: "Guardar y ejecutar",
      saveAndTest: "Guardar e iniciar ejecución de prueba",
      saved: "Guardado",
      newTitle: "Nueva automatización",
      back: "Volver",
      delete: "Eliminar",
      test: "Ejecución de prueba",
      testing: "Iniciando…",
      save: "Guardar",
      saving: "Guardando…",
      readOnly: "Esta automatización viene de {{source}} y no se puede cambiar aquí.",
      copy: "Copiar a Mokun",
      when: "Cuándo se ejecuta",
      addTrigger: "Añadir horario o carpeta…",
      removeTrigger: "Quitar activador",
      what: "Qué hace",
      titleLabel: "Título",
      titlePlaceholder: "Resumen matinal",
      handleLabel: "Identificador",
      handleHint:
        "El nombre corto tras @ que inicia la automatización. Letras, dígitos, - y _. Empieza por una letra o un dígito.",
      handleIssue: {
        empty: "Escribe un identificador.",
        invalid:
          "Usa solo letras, dígitos, - y _, empezando por una letra o un dígito (hasta 64 caracteres).",
        reserved: "Este identificador está reservado.",
        taken: "Ya existe una automatización con este identificador."
      },
      promptLabel: "Instrucciones",
      promptPlaceholder:
        "Por ejemplo: Cada mañana, lee los mensajes nuevos de Notas del equipo y haz una lista de lo que hay que responder hoy.",
      descriptionLabel: "Descripción breve",
      descriptionHint: "Opcional. Si queda vacía, se usa la primera línea de las instrucciones.",
      modelLabel: "Modelo",
      workflowLabel: "Flujo al inicio",
      workflowNote:
        "Un flujo guardado del navegador se reproduce primero, sin coste; las instrucciones continúan desde la página en la que termina.",
      workflowNone: "Ninguno",
      workflowFailed: "No se pudieron leer los flujos.",
      scriptCheckedOnSave: "Se comprueba al guardar.",
      changedTitle: "Esta automatización se cambió en otro sitio",
      changedMessage:
        "El archivo de la automatización cambió desde que lo abriste. Recárgalo para tomarlo como está ahora, o guarda de todos modos para sobrescribirlo con este formulario.",
      saveAnyway: "Guardar de todos modos",
      reloadTitle: "¿Recargar y descartar los cambios?",
      reloadMessage:
        "El formulario tiene cambios sin guardar. Al recargar se sustituyen por el archivo tal como está ahora.",
      unsaved: "Cambios sin guardar",
      hint: {
        title: "Añade un título",
        handle: "Corrige el identificador",
        prompt: "Añade instrucciones",
        script: "Añade un comando"
      },
      mayDo: "Permitido sin supervisión",
      mayDoNote: "Lo que puede hacer mientras nadie mira.",
      removeGrant: "Quitar el permiso {{rule}}",
      after: "Cuando termina",
      project: "Proyecto",
      noProject: "Sin proyecto",
      everyProject: "Usar en todos los proyectos",
      moveFailed: "No se pudo mover la automatización.",
      homeRefusal: {
        notFound: "Esta automatización ya no existe.",
        exists: "Ya hay una automatización con este identificador en el destino.",
        running:
          "La automatización se está ejecutando o espera tu respuesta. Muévela cuando termine la ejecución.",
        sameHome: "Ya está ahí.",
        needsTrust:
          "Confía primero en esta automatización; después podrás usarla en todos los proyectos.",
        needsNoProject:
          "Solo una automatización sin proyecto se puede usar en todos los proyectos.",
        projectNotFound: "Ese proyecto ya no existe.",
        projectArchived: "Ese proyecto está archivado. Restáuralo primero.",
        projectDesign: "Un proyecto de Design no puede contener automatizaciones."
      },
      deleteTitle: "¿Eliminar «{{name}}»?",
      deleteMessage:
        "Se elimina el archivo de la automatización. Los chats de sus ejecuciones anteriores se conservan.",
      catchUp:
        "Una ejecución perdida solo se pone al día mientras esté más cerca que la siguiente ejecución regular; si no, se registra como perdida.",
      modeLabel: "Se ejecuta como",
      modeModel: "Modelo",
      modeScript: "Script (sin IA)",
      scriptLabel: "Comando",
      scriptHint:
        "Se ejecuta en la carpeta del proyecto sin modelo y sin red, salvo que lo permitas. Sin salida significa que no hay nada nuevo.",
      scriptAllowed: "Permitido sin supervisión.",
      scriptNotAllowed: "Aún no permitido. Una ejecución de script no tiene a quién preguntar.",
      scriptAllow: "Permitir este comando sin supervisión",
      sameChat: "Continuar en un solo chat",
      sameChatHint: "Cada ejecución se añade al mismo chat en lugar de iniciar uno nuevo.",
      deliverFile: "Guardar también como archivo en la biblioteca",
      deliverFileHint:
        "Cada respuesta final se guarda como archivo Markdown en la biblioteca del proyecto.",
      lastFile: "Último archivo: {{file}}",
      openLibrary: "Abrir biblioteca",
      testNote:
        "Una ejecución de prueba usa tus aprobaciones habituales, no crea avisos y no cuenta como última ejecución. Sus efectos ocurren de verdad.",
      testStart: "Iniciar ejecución de prueba",
      discardTitle: "¿Descartar los cambios?",
      discardMessage: "Esta automatización tiene cambios que no has guardado.",
      keepEditing: "Seguir editando",
      discard: "Descartar cambios",
      runPanel: "Probar",
      toolsLabel: "Herramientas que puede usar",
      toolsHint:
        "Limita qué herramientas puede llamar la automatización. Quítalas todas para levantar el límite.",
      removeTool: "Quitar la herramienta {{tool}}",
      clearTools: "Quitar todas",
      whenNoteCode:
        "En un proyecto de código, una automatización solo se inicia con @. Abre Automatizaciones en la pestaña Chat para añadir un horario.",
      mentionRow: "En un chat",
      alwaysOn: "Siempre activo",
      editTrigger: "Editar",
      subtitleCode: "Una automatización hace una tarea por ti cuando la llamas con @ en un chat."
    },
    skills: {
      title: "Skills",
      note: "Skills que carga cada ejecución, como si los hubieras elegido en un chat.",
      remove: "Quitar el skill {{name}}",
      missing: "Este skill ya no está instalado.",
      add: "Añadir skill",
      noneInstalled: "No hay skills instalados.",
      allChosen: "Todos los skills instalados están elegidos.",
      failed: "No se pudieron cargar los skills."
    },
    permissions: {
      failed: "No se pudieron cargar las conexiones disponibles.",
      editFailed: "No se pudo aplicar el cambio.",
      connections: "Conexiones",
      files: "Archivos y carpetas",
      web: "Web",
      commands: "Comandos",
      other: "Reglas adicionales",
      connect: "Conectar",
      notConnected:
        "No está conectada ahora. Conéctala para elegir lo que puede hacer la automatización.",
      tools: "Mostrar las herramientas de {{name}}",
      levelFor: "Acceso a {{name}}",
      allTools: "todas las herramientas",
      toolCount_one: "{{count}} herramienta",
      toolCount_many: "{{count}} de herramientas",
      toolCount_other: "{{count}} herramientas",
      allToolsSwitch: "Todas las herramientas de {{name}}, también las que se añadan después",
      toolHint: {
        reads: "El conector indica que solo lee.",
        destructive: "El conector indica que borra o sobrescribe."
      },
      removeConnection: "Quitar todo el acceso a {{name}}",
      removeFolder: "Quitar la carpeta {{path}}",
      folder: {
        read: "Leer",
        write: "Leer + escribir",
        delete: "+ Borrar"
      },
      search: "Búsqueda web",
      addSite: "Añadir un sitio",
      siteAccess: {
        read: "{{name}}, la automatización puede leer páginas",
        operate: "{{name}}, la automatización puede usar el sitio en el navegador"
      },
      operateSite: "Puede usar este sitio en el navegador",
      siteChoice: "Cómo usa la automatización el sitio",
      sitePlaceholder: "ejemplo.es",
      site: {
        read: "Leer",
        operate: "Usar en el navegador"
      },
      removeSite: "Quitar el sitio {{domain}}",
      allWebsites: "Todos los sitios web",
      addCommand: "Añadir un comando",
      commandPlaceholder: "git status",
      commandsNote: "Solo se permite el comando exacto. No se ofrecen comodines.",
      removeCommand: "Quitar el comando {{command}}",
      access: {
        read: "Lee",
        write: "Cambia cosas",
        delete: "Borra"
      },
      new: "Nuevo",
      never: "Aún sin usar",
      lastUsed: "Último uso: {{when}}",
      unusedFor: "Sin usar desde hace {{days}} días",
      suggest: {
        domains: "Permitir «{{label}}» ({{count}} sitios aprobados uno a uno)",
        folder: "Permitir «{{label}}» ({{count}} archivos aprobados uno a uno)"
      },
      everythingElse: "Todo lo demás detiene la ejecución y te pregunta.",
      more: "Comandos y reglas…",
      countLine: "{{count}} permitido(s)",
      note: {
        connections: "Apps y servicios que puede usar",
        files: "Dónde puede leer o escribir",
        web: "Páginas que puede abrir y sitios que puede manejar",
        commands: "Comandos de shell que puede ejecutar",
        other: "Reglas que ningún grupo de arriba cubre"
      },
      addLabel: {
        connections: "Nueva conexión…",
        files: "Carpeta",
        web: "Sitio",
        commands: "Comando"
      },
      addAria: {
        connections: "Nueva conexión",
        files: "Añadir una carpeta",
        web: "Añadir un sitio",
        commands: "Añadir un comando"
      },
      edited: "Editado",
      removed: "Quitado",
      undo: "Deshacer",
      undoRemove: "Deshacer la eliminación de {{name}}",
      removeSearch: "Quitar la búsqueda web",
      dirty: {
        added: "{{count}} añadido(s)",
        removed: "{{count}} quitado(s)",
        changed: "{{count}} cambiado(s)",
        line: "{{parts}}: aún sin guardar"
      },
      revert: "Revertir"
    },
    dryRun: {
      allowNote: "Esto solo añade las reglas al formulario. Guarda para aplicarlas.",
      addedToForm: "Añadido al formulario. Guarda para aplicarlo.",
      start: "Simulación",
      note: "Ejecuta la automatización una vez como un chat que puedes seguir. Las escrituras integradas solo se enumeran; las herramientas de apps conectadas preguntan antes de ejecutarse.",
      title: "Simulación",
      running: "En curso… Si pregunta por una herramienta, responde aquí o en su chat.",
      wouldDo: "Habría hecho esto:",
      wouldCall: "Llamaría a {{label}}",
      nothing: "No habría hecho ningún cambio integrado.",
      ended: "La simulación terminó antes de tiempo.",
      needsTitle: "Aún no permitido sin supervisión",
      needs: "Esta automatización necesita: {{rules}}",
      allowAll: "Permitir todo",
      review: "Revisar",
      openChat: "Mostrar ejecución completa",
      banner:
        "Simulación de {{agent}} · las escrituras integradas solo se enumeraron · las herramientas de apps conectadas solo se ejecutaron donde elegiste «Ejecutar de verdad»",
      testBanner: "Ejecución de prueba de {{agent}}",
      backToEditor: "Volver al editor",
      safe: "Seguro",
      ask: {
        title: "Simulación: ¿ejecutar {{tool}} de verdad?",
        explain: "Es una herramienta de una app conectada; Mokun no puede saber qué cambia.",
        run: "Ejecutar de verdad",
        skip: "Omitir"
      }
    },
    draft: {
      title: "Automatización propuesta",
      drafting: "Preparando el borrador…",
      failed: "No se pudo preparar el borrador de la automatización.",
      when: "Cuándo",
      what: "Qué",
      mayDo: "Permitido sin supervisión",
      edit: "Editar",
      create: "Crear",
      needsEdit: "Abre «Editar» para añadir antes un nombre o instrucciones.",
      warning: {
        label: "Omitido",
        other: "Omitido: {{subject}}",
        name_invalid: "El nombre propuesto no era válido: {{subject}}",
        description_missing: "No se propuso una descripción breve.",
        prompt_missing: "No se propusieron instrucciones.",
        trigger_dropped: "Se omitió un disparador: {{subject}}",
        tool_unknown: "Se omitió una herramienta desconocida: {{subject}}",
        grant_dropped: "Se omitió un permiso: {{subject}}",
        grant_unknown: "Se omitió un permiso para algo que no está disponible aquí: {{subject}}",
        grant_needs_explicit: "{{subject}} requiere una decisión deliberada, así que se omitió.",
        notify_invalid: "El ajuste de notificaciones no era válido; se aplica el predeterminado."
      },
      createAndSimulate: "Crear y simular"
    },
    keepAlive: {
      onlyWhileRunning:
        "Los horarios y los disparadores de carpeta solo se activan mientras Mokun está en ejecución.",
      failed: "No se pudo comprobar qué proyectos tienen automatizaciones programadas.",
      limit:
        "Mokun mantiene en segundo plano solo unos pocos proyectos de código. {{count}} más con automatizaciones programadas solo se ejecutan mientras los tengas abiertos.",
      crashed:
        "Mokun dejó de reiniciar los entornos de ejecución en segundo plano que seguían fallando (proyectos: {{count}}). Sus automatizaciones programadas solo se ejecutan mientras los tengas abiertos."
    },
    mention: {
      group: "Automatizaciones",
      open: "Abrir",
      starting: "Iniciando {{agent}}…"
    },
    fromChat: {
      menu: "Crear una automatización a partir de este chat",
      failed: "No se pudo leer el chat."
    },
    run: {
      label: "Activador",
      link: "Ver las instrucciones de @{{agent}}",
      scheduled: "Según el horario",
      folder: "Archivos nuevos",
      newFiles: "Archivos nuevos: {{names}}",
      andMore: "{{names}} y {{count}} más",
      caughtUp: "recuperada a las {{time}}",
      manual: "Iniciada con «Ejecutar ahora»",
      test: "Ejecución de prueba",
      external: "Iniciada desde fuera de Mokun",
      externalWith: "Iniciada desde fuera de Mokun: {{text}}",
      caption:
        "Puedes seguir escribiendo aquí, como en cualquier chat. El agente recibe la ejecución hasta ahora.",
      row: {
        caughtUp: "Recuperada a las {{time}}",
        label: "Ejecución de automatización",
        failed: "Fallida",
        paused: "En pausa",
        running: "En curso",
        mention: "Iniciada con @",
        schedule: "Programada",
        folder: "Archivos nuevos",
        manual: "Ejecutar ahora",
        test: "Ejecución de prueba",
        external: "Iniciada desde fuera"
      }
    },
    inbox: {
      agentGone: "Esta automatización ya no existe.",
      missedBecause: "Perdida: {{cause}}",
      missed: "Perdida, no recuperada",
      title: "Resultados",
      filterLabel: "Filtrar resultados",
      filter: { all: "Todos", unread: "Sin leer", problems: "Problemas" },
      empty: {
        all: "Aún no hay resultados. Las ejecuciones que terminan solas aparecen aquí.",
        unread: "Nada sin leer.",
        problems: "Sin problemas."
      },
      open: "Abrir {{title}}",
      unreadDot: "Sin leer",
      quiet: "Nada nuevo",
      deliveryFailed: "No se guardó como archivo: {{error}}",
      savedFile: "Guardado como {{file}}",
      status: {
        running: "En curso",
        waiting: "Esperándote",
        completed: "Hecho",
        failed: "Fallida",
        cancelled: "Cancelada",
        skipped: "Omitida",
        blocked: "Bloqueada",
        unknown: "Estado desconocido"
      },
      skipCount_one: "omitida una vez",
      skipCount_many: "omitida {{count}} veces",
      skipCount_other: "omitida {{count}} veces",
      thisProject: "Este proyecto",
      queueRemoved: "Se quitó de la cola antes de empezar."
    },
    pause: {
      pill: "En pausa",
      agent: "{{name}} activa",
      all: "Pausar todas las automatizaciones",
      resumeAll: "Reanudar todas las automatizaciones",
      resume: "Reanudar",
      editorLabel: "Activa",
      takesEffect: "Se aplica al instante, sin guardar.",
      banner:
        "Todas las automatizaciones están en pausa. Nada se inicia por horario ni desde una carpeta. @, «Ejecutar ahora» y las ejecuciones de prueba siguen funcionando.",
      failed: "No se pudo cambiar la pausa."
    },
    notify: {
      label: "Avisarme de las ejecuciones",
      default: "Automático",
      always: "Siempre",
      when_result: "Solo si hay algo nuevo",
      never: "Nunca",
      note: "Los fallos y las ejecuciones que te esperan siempre avisan.",
      explain: {
        default: "Mokun lo establece al guardar la automatización.",
        always: "Cada ejecución terminada te avisa y aparece en Resultados.",
        when_result: "Las ejecuciones silenciosas solo aparecen en «Todos» de Resultados.",
        never: "Sin avisos. Las ejecuciones siguen apareciendo en Resultados."
      }
    },
    runs: {
      title: "Ejecuciones",
      latest: "Última ejecución",
      earlier: "Ejecuciones anteriores",
      none: "Aún no hay ejecuciones."
    },
    check: {
      title: "¿Listo para ejecutarse solo?",
      note: "Comprueba el modelo, las conexiones y las carpetas sin iniciar una ejecución.",
      now: "Comprobar ahora",
      checking: "Comprobando…",
      ready: "Todo está listo.",
      failed: "No se pudo hacer la comprobación."
    },
    didNotRun: {
      line: "No se ejecutó ({{time}}): {{reason}}"
    },
    chatSpace: {
      started: "«{{agent}}» se inició en segundo plano. Abre la pestaña Chat para seguirlo.",
      unavailable:
        "«{{agent}}» pertenece al espacio de chat, pero desde la pestaña Code no se puede acceder a donde se ejecuta. Abre la pestaña Chat e inícialo allí."
    },
    pending: {
      due: "Pendiente desde {{time}}",
      files: "Archivos esperando desde {{time}} ({{count}})",
      nextTry: "próximo intento {{time}}"
    },
    diagnostic: {
      agentBusyHere: "Esta automatización ya está en ejecución o esperándote.",
      lane_busy: "Otra ejecución en segundo plano está usando el modelo ahora mismo.",
      model_no_endpoint: "No hay ningún modelo configurado.",
      model_unreachable: "No se puede acceder al modelo {{subject}}.",
      mcp_not_connected: "{{subject}} no está conectado.",
      script_not_granted: "El comando {{subject}} aún no está permitido.",
      folder_missing: "La carpeta {{subject}} no existe.",
      folder_unreadable: "No se puede leer la carpeta {{subject}}.",
      missed: "La hora programada pasó sin que se ejecutara.",
      start_failed: "No se pudo iniciar la ejecución.",
      more: "{{text}} (+{{count}})",
      needs_trust: "Aún no se ha confiado en el archivo de la automatización.",
      unknown: "Algo impide que esta automatización se inicie.",
      agent_busy: "{{subject}} ya se está ejecutando o espera tu respuesta."
    },
    templates: {
      title: "Empezar con una plantilla",
      failed: "No se pudieron cargar las plantillas.",
      categories: "Categorías de plantillas",
      category: {
        all: "Todas",
        work: "Trabajo",
        documents: "Documentos",
        learning: "Aprendizaje",
        home: "Hogar",
        watchers: "Vigilancia",
        on_call: "Guardia"
      },
      use: "Usar la plantilla {{title}}",
      connect: "Conectar",
      needs: "Necesita {{names}}",
      setup: {
        folder: "Elige la carpeta que se vigila",
        time: "Elige cuándo debe ejecutarse",
        text: "Añade qué debe mirar"
      }
    },
    deepLink: {
      title: "¿Iniciar «{{agent}}»?",
      message:
        "Otra app o una página web ha pedido a Mokun que ejecute esta automatización. Se ejecuta con sus propios permisos. Un enlace con texto siempre pregunta; si no, se te pregunta una vez por automatización.",
      withText: "Texto que envía: {{text}}",
      start: "Iniciar automatización",
      notFound: "No se encontró ninguna automatización llamada «{{name}}».",
      allowedNote: "Los enlaces de otras apps pueden iniciar esta automatización sin preguntar.",
      revoke: "Revocar el permiso de enlaces",
      trustTitle: "«{{agent}}» necesita antes tu confianza",
      trustMessage:
        "Un enlace no puede iniciar una automatización cuyos permisos no has revisado. Revísalos, confía en la automatización y abre el enlace de nuevo.",
      review: "Revisar y confiar"
    },
    trust: {
      title: "Necesita tu confianza",
      note: "Este archivo pide permisos propios. Nada de lo que contiene se inicia solo hasta que confíes en él.",
      changed:
        "Este archivo cambió desde que confiaste en él. Nada de lo que contiene se inicia solo hasta que vuelvas a confiar en él.",
      pill: "Necesita tu confianza",
      grants: "Permitido sin supervisión:",
      script: "Ejecuta este script:",
      triggers: "Se inicia:",
      nothing: "Este archivo no pide permisos adicionales.",
      action: "Confiar en esta automatización",
      failed: "No se pudo confiar en la automatización."
    }
  },
  fr: {
    page: {
      title: "Automatisations",
      subtitle:
        "Une automatisation accomplit une tâche pour vous\u00a0: quand vous l’appelez, selon un horaire ou quand quelque chose se produit.",
      subtitleCode:
        "Une automatisation accomplit une tâche pour vous, lancée par vous ou avec @ dans un chat.",
      new: "Nouvelle automatisation"
    },
    describe: {
      label: "Que doit faire Mokun pour vous, et quand\u202f?",
      placeholder: "Que doit faire Mokun pour vous, et quand\u202f?",
      when: "Quand\u202f?",
      chip: {
        folder: "Nouveau fichier dans un dossier",
        manual: "Seulement sur demande",
        daily: "Chaque jour à 8 h 00"
      },
      continue: "Configurer l’automatisation",
      more: "Plus…"
    },
    waiting: {
      title: "En attente de votre réponse",
      wants: "{{agent}} souhaite utiliser {{tool}}",
      asks: "{{agent}} a besoin de votre réponse",
      once: "Cette fois seulement",
      always: "Toujours autoriser",
      end: "Arrêter l’exécution",
      open: "Ouvrir le chat",
      paused: "L’exécution est en pause, pas annulée.",
      badge: "{{count}} en attente ou non lus",
      stale: "Cette question est déjà dépassée. Regardez de nouveau l’exécution.",
      importedAlways:
        "Cette automatisation vient de {{source}} et ne peut pas être modifiée ici\u00a0: «\u202fToujours autoriser\u202f» n’a donc nulle part où enregistrer la règle. Copiez-la d’abord dans Mokun ou n’autorisez que cette fois.",
      noAskId:
        "Cette demande ne peut pas être autorisée d’ici. Ouvrez l’exécution pour y répondre.",
      gone: "L’exécution n’attend plus de réponse.",
      noGrantScope:
        "Impossible de trouver où sont enregistrées les autorisations de cette automatisation ; rien n’a donc été mémorisé."
    },
    list: {
      title: "Dans ce projet",
      allProjects: "Tous les projets",
      readOnly: "Lecture seule",
      next: "Prochaine exécution\u00a0: {{when}}",
      runNow: "Exécuter maintenant",
      runNowFor: "Exécuter {{name}} maintenant",
      started: "Démarré {{time}}",
      runNowHint:
        "Lance tout de suite une exécution réelle avec vos autorisations habituelles. Utilisez d’abord la simulation de l’éditeur pour voir.",
      triggerProblem: "Problème de déclencheur\u00a0: {{message}}"
    },
    state: {
      waiting: "En attente de votre réponse",
      running: "En cours",
      failed: "Échec",
      scheduled: "Planifié",
      idle: "À la demande"
    },
    nextRun: {
      today: "Aujourd’hui, {{time}}",
      tomorrow: "Demain, {{time}}",
      on: "{{day}}, {{time}}"
    },
    trigger: {
      everyHours_one: "Toutes les heures",
      everyHours_many: "Toutes les {{count}} heures",
      everyHours_other: "Toutes les {{count}} heures",
      everyDay: "Chaque jour à {{time}}",
      weekdays: "En semaine à {{time}}",
      onDays: "{{days}} à {{time}}",
      folder: "Nouveaux fichiers dans {{folder}}",
      folderPattern: "Nouveaux fichiers ({{pattern}}) dans {{folder}}",
      manualOnly: "Seulement quand vous la lancez avec @",
      previewFailed: "Cette planification n’a pas pu être vérifiée. Réessayez.",
      invalid: "Ce n’est pas une planification valide.",
      noUpcoming: "{{when}} – mais aucune exécution n’est plus à venir.",
      nextRuns: "Prochaines exécutions",
      sheetTitle: "Quand «\u202f{{name}}\u202f» doit-il s’exécuter\u202f?",
      sheetSubtitle:
        "Une automatisation peut avoir plusieurs déclencheurs. Le lancement avec @ fonctionne toujours.",
      save: "Ajouter le déclencheur",
      kindSchedule: "Horaire",
      kindFolder: "Dossier",
      repeat: "Répétition",
      repeatHour: "Toutes les heures",
      repeatDay: "Chaque jour",
      repeatWeekday: "En semaine",
      repeatWeek: "Chaque semaine",
      hours: "Toutes les combien d’heures",
      time: "Heure",
      days: "Jours",
      folderLabel: "Dossier",
      folderPlaceholder: "Chemin du dossier",
      choose: "Choisir…",
      pickFailed: "Le dossier n’a pas pu être choisi.",
      patternLabel: "Noms de fichier (facultatif)",
      patternHint: "Un motif comme *.pdf. Vide signifie tout nouveau fichier.",
      recursive: "Inclure les sous-dossiers",
      incomplete: "Complétez les informations manquantes.",
      search: "Rechercher un déclencheur",
      kinds: "Type de déclencheur",
      group: {
        start: "Vous la lancez",
        time: "Heure",
        event: "Quand quelque chose se produit"
      },
      tileMention: "@ dans un chat",
      tileMentionCaption: "Toujours actif",
      tileScheduleCaption: "À heures fixes",
      tileFolder: "Nouveau fichier dans un dossier",
      tileFolderCaption: "Quand un fichier arrive",
      kindOnce: "Une fois",
      tileOnceCaption: "Une seule fois, à une date",
      kindCron: "Personnalisé (cron)",
      tileCronCaption: "Votre propre expression cron",
      date: "Date",
      cronLabel: "Expression cron",
      cronHint:
        "Cinq champs\u00a0: minute, heure, jour du mois, mois, jour de la semaine. Heure locale.",
      done: "{{when}} · terminé",
      bundle: "Plusieurs fichiers arrivant à la suite forment une seule exécution.",
      scheduleNote: "S’exécute seul aux moments que vous définissez.",
      folderNote: "S’exécute quand un nouveau fichier arrive dans le dossier.",
      folderAccess:
        "Le dossier est partagé automatiquement avec l’exécution\u00a0: lecture autorisée, modification seulement si vous l’autorisez sous «\u202fAutorisé sans surveillance\u202f».",
      unsupported: "Un déclencheur que cette version ne peut pas modifier"
    },
    cancel: "Annuler",
    retry: "Réessayer",
    loading: "Chargement…",
    empty: {
      title: "Aucune automatisation pour l’instant",
      text: "Décrivez une tâche ci-dessus ou partez d’un modèle."
    },
    errors: {
      load: "Les automatisations n’ont pas pu être chargées.",
      loadTitle: "Automatisations indisponibles",
      save: "L’automatisation n’a pas pu être enregistrée.",
      delete: "L’automatisation n’a pas pu être supprimée.",
      run: "L’exécution n’a pas pu démarrer.",
      grant: "L’autorisation n’a pas pu être enregistrée.",
      answer: "La réponse n’a pas pu être envoyée.",
      withReason: "{{what}} {{reason}}"
    },
    model: {
      gated:
        "Les exécutions sans surveillance attendent leur tour sur ce serveur tant qu’une autre exécution ou un chat l’utilise.",
      useDefault: "Modèle par défaut",
      isDefault: "Modèle par défaut de l’app",
      singleSlot:
        "Modèle local avec un seul slot\u00a0: une exécution en arrière-plan ralentit les chats en cours."
    },
    editor: {
      saveAndRun: "Enregistrer et exécuter",
      saveAndTest: "Enregistrer et lancer l’exécution de test",
      saved: "Enregistré",
      newTitle: "Nouvelle automatisation",
      back: "Retour",
      delete: "Supprimer",
      test: "Exécution de test",
      testing: "Démarrage…",
      save: "Enregistrer",
      saving: "Enregistrement…",
      readOnly: "Cette automatisation provient de {{source}} et ne peut pas être modifiée ici.",
      copy: "Copier dans Mokun",
      when: "Quand elle s’exécute",
      addTrigger: "Ajouter un horaire ou un dossier…",
      removeTrigger: "Retirer le déclencheur",
      what: "Ce qu’elle fait",
      titleLabel: "Titre",
      titlePlaceholder: "Aperçu du matin",
      handleLabel: "Identifiant",
      handleHint:
        "Le nom court après @ qui lance l’automatisation. Lettres, chiffres, - et _. Commence par une lettre ou un chiffre.",
      handleIssue: {
        empty: "Saisissez un identifiant.",
        invalid:
          "Utilisez uniquement des lettres, des chiffres, - et _, en commençant par une lettre ou un chiffre (64 caractères au maximum).",
        reserved: "Cet identifiant est réservé.",
        taken: "Une automatisation portant cet identifiant existe déjà."
      },
      promptLabel: "Instructions",
      promptPlaceholder:
        "Par exemple\u00a0: Chaque matin, lisez les nouveaux messages de Notes d’équipe et listez ce qui demande une réponse aujourd’hui.",
      descriptionLabel: "Description courte",
      descriptionHint:
        "Facultative. Si elle reste vide, la première ligne des instructions est utilisée.",
      modelLabel: "Modèle",
      workflowLabel: "Parcours au départ",
      workflowNote:
        "Un parcours enregistré du navigateur est rejoué d’abord, sans frais ; les instructions reprennent depuis la page où il s’arrête.",
      workflowNone: "Aucun",
      workflowFailed: "Les parcours n’ont pas pu être lus.",
      scriptCheckedOnSave: "Vérifié à l’enregistrement.",
      changedTitle: "Cette automatisation a été modifiée ailleurs",
      changedMessage:
        "Le fichier de l’automatisation a changé depuis que vous l’avez ouvert. Rechargez-le pour reprendre son état actuel, ou enregistrez quand même pour l’écraser avec ce formulaire.",
      saveAnyway: "Enregistrer quand même",
      reloadTitle: "Recharger et abandonner les modifications ?",
      reloadMessage:
        "Le formulaire contient des modifications non enregistrées. Recharger les remplace par le fichier tel qu’il est maintenant.",
      unsaved: "Modifications non enregistrées",
      hint: {
        title: "Ajoutez un titre",
        handle: "Corrigez l’identifiant",
        prompt: "Ajoutez des instructions",
        script: "Ajoutez une commande"
      },
      mayDo: "Autorisé sans surveillance",
      mayDoNote: "Ce qu’elle peut faire quand personne ne regarde.",
      removeGrant: "Retirer l’autorisation {{rule}}",
      after: "Quand elle a terminé",
      project: "Projet",
      noProject: "Aucun projet",
      everyProject: "Utiliser dans tous les projets",
      moveFailed: "Impossible de déplacer l’automatisation.",
      homeRefusal: {
        notFound: "Cette automatisation n’existe plus.",
        exists: "Une automatisation avec cet identifiant existe déjà à destination.",
        running:
          "L’automatisation s’exécute ou attend votre réponse. Déplacez-la une fois l’exécution terminée.",
        sameHome: "Elle s’y trouve déjà.",
        needsTrust:
          "Faites d’abord confiance à cette automatisation ; elle pourra ensuite servir dans tous les projets.",
        needsNoProject: "Seule une automatisation sans projet peut servir dans tous les projets.",
        projectNotFound: "Ce projet n’existe plus.",
        projectArchived: "Ce projet est archivé. Restaurez-le d’abord.",
        projectDesign: "Un projet Design ne peut pas contenir d’automatisations."
      },
      deleteTitle: "Supprimer «\u202f{{name}}\u202f»\u202f?",
      deleteMessage:
        "Le fichier de l’automatisation est supprimé. Les chats de ses exécutions passées sont conservés.",
      catchUp:
        "Une exécution manquée n’est rattrapée que tant qu’elle est plus proche que la prochaine exécution régulière, sinon elle est enregistrée comme manquée.",
      modeLabel: "S’exécute comme",
      modeModel: "Modèle",
      modeScript: "Script (sans IA)",
      scriptLabel: "Commande",
      scriptHint:
        "S’exécute dans le dossier du projet, sans modèle et sans réseau, sauf si vous l’autorisez. Aucune sortie signifie rien de nouveau.",
      scriptAllowed: "Autorisé sans surveillance.",
      scriptNotAllowed: "Pas encore autorisé. Une exécution de script n’a personne à qui demander.",
      scriptAllow: "Autoriser cette commande sans surveillance",
      sameChat: "Continuer dans un seul chat",
      sameChatHint: "Chaque exécution est ajoutée au même chat au lieu d’en ouvrir un nouveau.",
      deliverFile: "Enregistrer aussi en fichier dans la bibliothèque",
      deliverFileHint:
        "Chaque réponse finale est enregistrée en fichier Markdown dans la bibliothèque du projet.",
      lastFile: "Dernier fichier\u00a0: {{file}}",
      openLibrary: "Ouvrir la bibliothèque",
      testNote:
        "Une exécution de test utilise vos autorisations habituelles, ne crée aucune notification et ne compte pas comme dernière exécution. Ses effets ont vraiment lieu.",
      testStart: "Lancer l’exécution de test",
      discardTitle: "Abandonner les modifications ?",
      discardMessage: "Cette automatisation a des modifications que vous n’avez pas enregistrées.",
      keepEditing: "Continuer à modifier",
      discard: "Abandonner les modifications",
      runPanel: "Essayer",
      toolsLabel: "Outils qu’elle peut utiliser",
      toolsHint:
        "Limite les outils que l’automatisation peut appeler. Retirez-les tous pour lever la limite.",
      removeTool: "Retirer l’outil {{tool}}",
      clearTools: "Tout retirer",
      whenNoteCode:
        "Dans un projet de code, une automatisation démarre uniquement avec @. Ouvrez Automatisations dans l’onglet Chat pour ajouter un horaire.",
      mentionRow: "Dans un chat",
      alwaysOn: "Toujours actif",
      editTrigger: "Modifier",
      subtitleCode:
        "Une automatisation accomplit une tâche pour vous quand vous l’appelez avec @ dans un chat."
    },
    skills: {
      title: "Skills",
      note: "Skills que chaque exécution charge, comme si vous les aviez choisis dans un chat.",
      remove: "Retirer le skill {{name}}",
      missing: "Ce skill n’est plus installé.",
      add: "Ajouter un skill",
      noneInstalled: "Aucun skill installé.",
      allChosen: "Tous les skills installés sont choisis.",
      failed: "Les skills n’ont pas pu être chargés."
    },
    permissions: {
      failed: "Impossible de charger les connexions disponibles.",
      editFailed: "La modification n’a pas pu être appliquée.",
      connections: "Connexions",
      files: "Fichiers et dossiers",
      web: "Web",
      commands: "Commandes",
      other: "Règles supplémentaires",
      connect: "Connecter",
      notConnected:
        "Pas connectée pour le moment. Connectez-la pour choisir ce que l’automatisation peut faire.",
      tools: "Afficher les outils de {{name}}",
      levelFor: "Accès à {{name}}",
      allTools: "tous les outils",
      toolCount_one: "{{count}} outil",
      toolCount_many: "{{count}} d’outils",
      toolCount_other: "{{count}} outils",
      allToolsSwitch: "Tous les outils de {{name}}, y compris ceux ajoutés plus tard",
      toolHint: {
        reads: "Le connecteur indique qu’il se contente de lire.",
        destructive: "Le connecteur indique qu’il supprime ou écrase."
      },
      removeConnection: "Retirer tout accès à {{name}}",
      removeFolder: "Retirer le dossier {{path}}",
      folder: {
        read: "Lire",
        write: "Lire + écrire",
        delete: "+ Supprimer"
      },
      search: "Recherche web",
      addSite: "Ajouter un site",
      siteAccess: {
        read: "{{name}}, l’automatisation peut lire les pages",
        operate: "{{name}}, l’automatisation peut utiliser le site dans le navigateur"
      },
      operateSite: "Peut utiliser ce site dans le navigateur",
      siteChoice: "Comment l’automatisation utilise le site",
      sitePlaceholder: "exemple.fr",
      site: {
        read: "Lire",
        operate: "Utiliser dans le navigateur"
      },
      removeSite: "Retirer le site {{domain}}",
      allWebsites: "Tous les sites web",
      addCommand: "Ajouter une commande",
      commandPlaceholder: "git status",
      commandsNote: "Seule la commande exacte est autorisée. Les jokers ne sont pas proposés.",
      removeCommand: "Retirer la commande {{command}}",
      access: {
        read: "Lit",
        write: "Modifie des choses",
        delete: "Supprime"
      },
      new: "Nouveau",
      never: "Pas encore utilisé",
      lastUsed: "Dernière utilisation : {{when}}",
      unusedFor: "Inutilisé depuis {{days}} jours",
      suggest: {
        domains: "Autoriser « {{label}} » ({{count}} sites approuvés un par un)",
        folder: "Autoriser « {{label}} » ({{count}} fichiers approuvés un par un)"
      },
      everythingElse: "Tout le reste met l’exécution en pause et vous demande.",
      more: "Commandes et règles…",
      countLine: "{{count}} autorisé(s)",
      note: {
        connections: "Apps et services qu’elle peut utiliser",
        files: "Où elle peut lire ou écrire",
        web: "Pages qu’elle peut ouvrir, sites qu’elle peut piloter",
        commands: "Commandes shell qu’elle peut lancer",
        other: "Règles qu’aucun groupe ci-dessus ne couvre"
      },
      addLabel: {
        connections: "Nouvelle connexion…",
        files: "Dossier",
        web: "Site",
        commands: "Commande"
      },
      addAria: {
        connections: "Nouvelle connexion",
        files: "Ajouter un dossier",
        web: "Ajouter un site",
        commands: "Ajouter une commande"
      },
      edited: "Modifié",
      removed: "Retiré",
      undo: "Annuler",
      undoRemove: "Annuler le retrait de {{name}}",
      removeSearch: "Retirer la recherche web",
      dirty: {
        added: "{{count}} ajouté(s)",
        removed: "{{count}} retiré(s)",
        changed: "{{count}} modifié(s)",
        line: "{{parts}} : pas encore enregistré"
      },
      revert: "Rétablir"
    },
    dryRun: {
      allowNote: "Cela ajoute les règles au formulaire seulement. Enregistrez pour les appliquer.",
      addedToForm: "Ajouté au formulaire. Enregistrez pour l’appliquer.",
      start: "Simulation",
      note: "Exécute l’automatisation une fois comme un chat que vous suivez. Les écritures intégrées sont seulement listées ; les outils des apps connectées demandent avant de s’exécuter.",
      title: "Simulation",
      running: "En cours… Si elle pose une question sur un outil, répondez ici ou dans son chat.",
      wouldDo: "Elle aurait fait ceci :",
      wouldCall: "Appellerait {{label}}",
      nothing: "Elle n’aurait fait aucune modification intégrée.",
      ended: "La simulation s’est arrêtée plus tôt.",
      needsTitle: "Pas encore autorisé sans surveillance",
      needs: "Cette automatisation a besoin de : {{rules}}",
      allowAll: "Tout autoriser",
      review: "Vérifier",
      openChat: "Afficher l’exécution complète",
      banner:
        "Simulation de {{agent}} · les écritures intégrées ont seulement été listées · les outils des apps connectées ne se sont exécutés que là où vous avez choisi « Exécuter pour de bon »",
      testBanner: "Exécution de test de {{agent}}",
      backToEditor: "Retour à l’éditeur",
      safe: "Sans risque",
      ask: {
        title: "Simulation : exécuter {{tool}} pour de bon ?",
        explain: "C’est un outil d’une app connectée ; Mokun ne peut pas savoir ce qu’il modifie.",
        run: "Exécuter pour de bon",
        skip: "Ignorer"
      }
    },
    draft: {
      title: "Automatisation proposée",
      drafting: "Rédaction du brouillon…",
      failed: "Le brouillon de l’automatisation n’a pas pu être rédigé.",
      when: "Quand",
      what: "Quoi",
      mayDo: "Autorisé sans surveillance",
      edit: "Modifier",
      create: "Créer",
      needsEdit: "Ouvrez « Modifier » pour ajouter d’abord un nom ou des instructions.",
      warning: {
        label: "Écarté",
        other: "Écarté : {{subject}}",
        name_invalid: "Le nom proposé n’était pas utilisable : {{subject}}",
        description_missing: "Aucune courte description n’a été proposée.",
        prompt_missing: "Aucune instruction n’a été proposée.",
        trigger_dropped: "Un déclencheur a été écarté : {{subject}}",
        tool_unknown: "Un outil inconnu a été écarté : {{subject}}",
        grant_dropped: "Une autorisation a été écartée : {{subject}}",
        grant_unknown:
          "Une autorisation pour quelque chose d’indisponible ici a été écartée : {{subject}}",
        grant_needs_explicit: "{{subject}} demande un choix délibéré et a donc été écarté.",
        notify_invalid:
          "Le réglage des notifications n’était pas utilisable ; la valeur par défaut s’applique."
      },
      createAndSimulate: "Créer et simuler"
    },
    keepAlive: {
      onlyWhileRunning:
        "Les horaires et les déclencheurs de dossier ne s’activent que tant que Mokun est en cours d’exécution.",
      failed: "Impossible de vérifier quels projets ont des automatisations planifiées.",
      limit:
        "Mokun ne garde que quelques projets de code actifs en arrière-plan. {{count}} autres avec des automatisations planifiées ne s’exécutent que tant que vous les gardez ouverts.",
      crashed:
        "Mokun ne redémarre plus les environnements d’exécution en arrière-plan qui plantaient sans cesse (projets : {{count}}). Leurs automatisations planifiées ne s’exécutent que tant que vous les gardez ouverts."
    },
    mention: {
      group: "Automatisations",
      open: "Ouvrir",
      starting: "Démarrage de {{agent}}…"
    },
    fromChat: {
      menu: "Créer une automatisation à partir de ce chat",
      failed: "Le chat n’a pas pu être lu."
    },
    run: {
      label: "Déclencheur",
      link: "Voir les instructions de @{{agent}}",
      scheduled: "Selon l’horaire",
      folder: "Nouveaux fichiers",
      newFiles: "Nouveaux fichiers\u00a0: {{names}}",
      andMore: "{{names}} et {{count}} de plus",
      caughtUp: "rattrapée à {{time}}",
      manual: "Lancée avec «\u202fExécuter maintenant\u202f»",
      test: "Exécution de test",
      external: "Lancée depuis l’extérieur de Mokun",
      externalWith: "Lancée depuis l’extérieur de Mokun\u00a0: {{text}}",
      caption:
        "Vous pouvez simplement continuer à écrire ici, comme dans n’importe quel chat. L’agent reçoit l’exécution jusqu’ici.",
      row: {
        caughtUp: "Rattrapée à {{time}}",
        label: "Exécution d’automatisation",
        failed: "Échouée",
        paused: "En pause",
        running: "En cours",
        mention: "Lancée avec @",
        schedule: "Planifiée",
        folder: "Nouveaux fichiers",
        manual: "Exécutée maintenant",
        test: "Exécution de test",
        external: "Lancée de l’extérieur"
      }
    },
    inbox: {
      agentGone: "Cette automatisation n’existe plus.",
      missedBecause: "Manquée : {{cause}}",
      missed: "Manquée, non rattrapée",
      title: "Résultats",
      filterLabel: "Filtrer les résultats",
      filter: { all: "Tous", unread: "Non lus", problems: "Problèmes" },
      empty: {
        all: "Aucun résultat pour l’instant. Les exécutions qui se terminent seules apparaissent ici.",
        unread: "Rien de non lu.",
        problems: "Aucun problème."
      },
      open: "Ouvrir {{title}}",
      unreadDot: "Non lu",
      quiet: "Rien de nouveau",
      deliveryFailed: "Non enregistré en fichier\u00a0: {{error}}",
      savedFile: "Enregistré sous {{file}}",
      status: {
        running: "En cours",
        waiting: "Vous attend",
        completed: "Terminée",
        failed: "Échec",
        cancelled: "Annulée",
        skipped: "Ignorée",
        blocked: "Bloquée",
        unknown: "Statut inconnu"
      },
      skipCount_one: "ignorée une fois",
      skipCount_many: "ignorée {{count}} fois",
      skipCount_other: "ignorée {{count}} fois",
      thisProject: "Ce projet",
      queueRemoved: "Retirée de la file avant de démarrer."
    },
    pause: {
      pill: "En pause",
      agent: "{{name}} active",
      all: "Mettre toutes les automatisations en pause",
      resumeAll: "Reprendre toutes les automatisations",
      resume: "Reprendre",
      editorLabel: "Active",
      takesEffect: "Prend effet immédiatement, sans enregistrer.",
      banner:
        "Toutes les automatisations sont en pause. Rien ne démarre selon un horaire ou depuis un dossier. @, « Exécuter maintenant » et les exécutions de test fonctionnent toujours.",
      failed: "La pause n’a pas pu être modifiée."
    },
    notify: {
      label: "Me prévenir des exécutions",
      default: "Automatique",
      always: "Toujours",
      when_result: "Seulement s’il y a du nouveau",
      never: "Jamais",
      note: "Les échecs et les exécutions qui vous attendent préviennent toujours.",
      explain: {
        default: "Mokun le définit à l’enregistrement de l’automatisation.",
        always: "Chaque exécution terminée vous prévient et apparaît dans Résultats.",
        when_result:
          "Les exécutions silencieuses n’apparaissent que sous «\u202fTous\u202f» dans Résultats.",
        never: "Aucune notification. Les exécutions apparaissent quand même dans Résultats."
      }
    },
    runs: {
      title: "Exécutions",
      latest: "Dernière exécution",
      earlier: "Exécutions précédentes",
      none: "Aucune exécution pour l’instant."
    },
    check: {
      title: "Prêt à s’exécuter seul\u202f?",
      note: "Vérifie le modèle, les connexions et les dossiers sans lancer d’exécution.",
      now: "Vérifier maintenant",
      checking: "Vérification…",
      ready: "Tout est prêt.",
      failed: "La vérification n’a pas pu être effectuée."
    },
    didNotRun: {
      line: "Non exécuté ({{time}}) — {{reason}}"
    },
    chatSpace: {
      started: "« {{agent}} » a démarré en arrière-plan. Ouvrez l’onglet Chat pour le suivre.",
      unavailable:
        "« {{agent}} » relève de l’espace de chat, mais l’onglet Code ne peut pas atteindre l’endroit où elle s’exécute. Ouvrez l’onglet Chat et démarrez-la là."
    },
    pending: {
      due: "En attente depuis {{time}}",
      files: "Fichiers en attente depuis {{time}} ({{count}})",
      nextTry: "prochain essai {{time}}"
    },
    diagnostic: {
      agentBusyHere: "Cette automatisation est déjà en cours d’exécution ou vous attend.",
      lane_busy: "Une autre exécution en arrière-plan utilise le modèle en ce moment.",
      model_no_endpoint: "Aucun modèle n’est configuré.",
      model_unreachable: "Le modèle {{subject}} est inaccessible.",
      mcp_not_connected: "{{subject}} n’est pas connecté.",
      script_not_granted: "La commande {{subject}} n’est pas encore autorisée.",
      folder_missing: "Le dossier {{subject}} n’existe pas.",
      folder_unreadable: "Le dossier {{subject}} n’est pas lisible.",
      missed: "L’heure prévue est passée sans exécution.",
      start_failed: "L’exécution n’a pas pu démarrer.",
      more: "{{text}} (+{{count}})",
      needs_trust: "Le fichier de l’automatisation n’a pas encore reçu votre confiance.",
      unknown: "Quelque chose empêche cette automatisation de démarrer.",
      agent_busy: "{{subject}} est déjà en cours ou attend votre réponse."
    },
    templates: {
      title: "Partir d’une automatisation prête à l’emploi",
      failed: "Les automatisations prêtes à l’emploi n’ont pas pu être chargées.",
      categories: "Catégories",
      category: {
        all: "Tous",
        work: "Travail",
        documents: "Documents",
        learning: "Apprentissage",
        home: "Maison",
        watchers: "Veille",
        on_call: "Astreinte"
      },
      use: "Utiliser {{title}}",
      connect: "Connecter",
      needs: "Nécessite {{names}}",
      setup: {
        folder: "Choisissez le dossier à surveiller",
        time: "Choisissez quand elle doit s’exécuter",
        text: "Ajoutez ce qu’elle doit examiner"
      }
    },
    deepLink: {
      title: "Démarrer «\u202f{{agent}}\u202f»\u202f?",
      message:
        "Une autre app ou une page web a demandé à Mokun d’exécuter cette automatisation. Elle s’exécute avec ses propres autorisations. Un lien avec texte pose toujours la question ; sinon, elle vous est posée une fois par automatisation.",
      withText: "Texte envoyé\u00a0: {{text}}",
      start: "Démarrer l’automatisation",
      notFound: "Aucune automatisation nommée «\u202f{{name}}\u202f» n’a été trouvé.",
      allowedNote: "Les liens d’autres apps peuvent démarrer cette automatisation sans demander.",
      revoke: "Révoquer l’autorisation des liens",
      trustTitle: "«\u202f{{agent}}\u202f» demande d’abord votre confiance",
      trustMessage:
        "Un lien ne peut pas lancer une automatisation dont vous n’avez pas examiné les pouvoirs. Examinez-les, faites confiance à l’automatisation, puis rouvrez le lien.",
      review: "Examiner et faire confiance"
    },
    trust: {
      title: "Demande votre confiance",
      note: "Ce fichier demande des autorisations propres. Rien de ce qu’il contient ne démarre seul tant que vous ne lui faites pas confiance.",
      changed:
        "Ce fichier a changé depuis que vous lui avez fait confiance. Rien de ce qu’il contient ne démarre seul tant que vous ne lui faites pas de nouveau confiance.",
      pill: "Demande votre confiance",
      grants: "Autorisé sans surveillance\u00a0:",
      script: "Exécute ce script :",
      triggers: "Démarre :",
      nothing: "Ce fichier ne demande aucune autorisation supplémentaire.",
      action: "Faire confiance à cette automatisation",
      failed: "Impossible de faire confiance à l’automatisation."
    }
  },
  ja: {
    page: {
      title: "オートメーション",
      subtitle:
        "オートメーションは 1 つの仕事を代わりに行います。呼び出したとき、スケジュール、または何かが起きたときに実行されます。",
      subtitleCode:
        "オートメーションは 1 つの仕事を代わりに行います。自分で起動するか、チャットで @ を付けて呼び出します。",
      new: "新規オートメーション"
    },
    describe: {
      label: "Mokun に何をしてほしいですか？いつですか？",
      placeholder: "Mokun に何をしてほしいですか？いつですか？",
      when: "いつ？",
      chip: {
        folder: "フォルダの新規ファイル",
        manual: "手動のみ",
        daily: "毎日 8:00"
      },
      continue: "オートメーションを設定",
      more: "その他…"
    },
    waiting: {
      title: "確認待ち",
      wants: "{{agent}} が {{tool}} の使用を求めています",
      asks: "{{agent}} が回答を求めています",
      once: "今回のみ",
      always: "常に許可",
      end: "実行を終了",
      open: "チャットを開く",
      paused: "実行は中断中で、キャンセルされていません。",
      badge: "待機中・未読 {{count}} 件",
      stale: "この確認はすでに古くなっています。実行をもう一度ご確認ください。",
      importedAlways:
        "このオートメーションは {{source}} のものなので、ここでは変更できません。そのため「常に許可」はルールの保存先がありません。先に Mokun にコピーするか、今回だけ許可してください。",
      noAskId: "ここからはこのリクエストを許可できません。実行を開いて回答してください。",
      gone: "実行はもう応答を待っていません。",
      noGrantScope:
        "このオートメーションの権限の保存先が見つからなかったため、何も保存していません。"
    },
    list: {
      title: "このプロジェクト",
      allProjects: "すべてのプロジェクト",
      readOnly: "読み取り専用",
      next: "次回：{{when}}",
      runNow: "今すぐ実行",
      runNowFor: "{{name}} を今すぐ実行",
      started: "開始 {{time}}",
      runNowHint:
        "通常の承認を使って、今すぐ実際に実行します。まずエディタのシミュレーションで確認できます。",
      triggerProblem: "トリガーの問題：{{message}}"
    },
    state: {
      waiting: "確認待ち",
      running: "実行中",
      failed: "失敗",
      scheduled: "スケジュール済み",
      idle: "手動"
    },
    nextRun: {
      today: "今日 {{time}}",
      tomorrow: "明日 {{time}}",
      on: "{{day}} {{time}}"
    },
    trigger: {
      everyHours_other: "{{count}} 時間ごと",
      everyDay: "毎日 {{time}}",
      weekdays: "平日 {{time}}",
      onDays: "{{days}} {{time}}",
      folder: "{{folder}} 内の新規ファイル",
      folderPattern: "{{folder}} 内の新規ファイル（{{pattern}}）",
      manualOnly: "@ で起動したときのみ",
      previewFailed: "このスケジュールを確認できませんでした。もう一度お試しください。",
      invalid: "有効なスケジュールではありません。",
      noUpcoming: "{{when}} – ただし、これから実行される予定はありません。",
      nextRuns: "次の実行",
      sheetTitle: "「{{name}}」をいつ実行しますか？",
      sheetSubtitle: "オートメーションには複数のトリガを設定できます。@ での起動は常に使えます。",
      save: "トリガを追加",
      kindSchedule: "スケジュール",
      kindFolder: "フォルダ",
      repeat: "繰り返し",
      repeatHour: "毎時",
      repeatDay: "毎日",
      repeatWeekday: "平日",
      repeatWeek: "毎週",
      hours: "何時間ごとか",
      time: "時刻",
      days: "曜日",
      folderLabel: "フォルダ",
      folderPlaceholder: "フォルダのパス",
      choose: "選択…",
      pickFailed: "フォルダを選択できませんでした。",
      patternLabel: "ファイル名（任意）",
      patternHint: "*.pdf のようなパターン。空欄の場合はすべての新規ファイルが対象です。",
      recursive: "サブフォルダを含める",
      incomplete: "未入力の項目を入力してください。",
      search: "トリガを検索",
      kinds: "トリガの種類",
      group: {
        start: "自分で起動",
        time: "時刻",
        event: "何かが起きたとき"
      },
      tileMention: "チャットで @",
      tileMentionCaption: "常に有効",
      tileScheduleCaption: "決まった時刻に",
      tileFolder: "フォルダの新規ファイル",
      tileFolderCaption: "ファイルが届いたとき",
      kindOnce: "1 回のみ",
      tileOnceCaption: "指定した日時に 1 回",
      kindCron: "カスタム（cron）",
      tileCronCaption: "独自の cron 式",
      date: "日付",
      cronLabel: "cron 式",
      cronHint: "5 つのフィールド：分、時、日、月、曜日。現地時間です。",
      done: "{{when}}・完了",
      bundle: "短い間に複数のファイルが届いた場合は、1 回の実行にまとめます。",
      scheduleNote: "設定した時刻に自動で実行されます。",
      folderNote: "フォルダに新しいファイルが届いたときに実行されます。",
      folderAccess:
        "フォルダは自動的に実行へ共有されます。読み取りはでき、変更は「無人実行で許可」で許可した場合のみです。",
      unsupported: "このバージョンでは編集できないトリガー"
    },
    cancel: "キャンセル",
    retry: "再試行",
    loading: "読み込み中…",
    empty: {
      title: "オートメーションはまだありません",
      text: "上でタスクを説明するか、テンプレートから始めましょう。"
    },
    errors: {
      load: "オートメーションを読み込めませんでした。",
      loadTitle: "オートメーションを利用できません",
      save: "オートメーションを保存できませんでした。",
      delete: "オートメーションを削除できませんでした。",
      run: "実行を開始できませんでした。",
      grant: "許可を保存できませんでした。",
      answer: "回答を送信できませんでした。",
      withReason: "{{what}} {{reason}}"
    },
    model: {
      gated: "無人実行は、別の実行やチャットがこのサーバを使っている間、順番を待ちます。",
      useDefault: "アプリのデフォルト",
      isDefault: "アプリのデフォルトモデル",
      singleSlot:
        "スロットが 1 つのローカルモデル：バックグラウンド実行は実行中のチャットを遅くします。"
    },
    editor: {
      saveAndRun: "保存して実行",
      saveAndTest: "保存してテスト実行",
      saved: "保存しました",
      newTitle: "新規オートメーション",
      back: "戻る",
      delete: "削除",
      test: "テスト実行",
      testing: "開始中…",
      save: "保存",
      saving: "保存中…",
      readOnly:
        "このオートメーションは {{source}} から読み込まれたもので、ここでは変更できません。",
      copy: "Mokun にコピー",
      when: "実行されるタイミング",
      addTrigger: "スケジュールまたはフォルダを追加…",
      removeTrigger: "トリガを削除",
      what: "実行内容",
      titleLabel: "タイトル",
      titlePlaceholder: "朝のまとめ",
      handleLabel: "ハンドル名",
      handleHint:
        "@ の後ろに付ける、オートメーションを起動する短い名前です。英数字、- と _ が使えます。先頭は英数字にしてください。",
      handleIssue: {
        empty: "ハンドル名を入力してください。",
        invalid: "英数字、- と _ のみ使えます。先頭は英数字で、64 文字までです。",
        reserved: "このハンドル名は予約されています。",
        taken: "このハンドル名のオートメーションはすでにあります。"
      },
      promptLabel: "指示",
      promptPlaceholder:
        "例：毎朝、チームノートの新着メッセージを読んで、今日返信が必要なものを一覧にする。",
      descriptionLabel: "短い説明",
      descriptionHint: "任意です。空欄の場合は指示の 1 行目が使われます。",
      modelLabel: "モデル",
      workflowLabel: "開始時のフロー",
      workflowNote: "保存したブラウザのフローを最初に無料で再生し、その続きから指示を進めます。",
      workflowNone: "なし",
      workflowFailed: "フローを読み込めませんでした。",
      scriptCheckedOnSave: "保存時に確認されます。",
      changedTitle: "このオートメーションは別の場所で変更されました",
      changedMessage:
        "オートメーションのファイルは、開いた後に変更されています。再読み込みして現在の状態を取り込むか、このフォームで上書きして保存してください。",
      saveAnyway: "それでも保存",
      reloadTitle: "再読み込みして変更を破棄しますか？",
      reloadMessage:
        "フォームに未保存の変更があります。再読み込みすると、現在のファイルの内容に置き換わります。",
      unsaved: "未保存の変更",
      hint: {
        title: "タイトルを追加",
        handle: "ハンドル名を修正",
        prompt: "指示を追加",
        script: "コマンドを追加"
      },
      mayDo: "無人実行で許可",
      mayDoNote: "誰も見ていないときに行える操作です。",
      removeGrant: "許可 {{rule}} を削除",
      after: "完了時",
      project: "プロジェクト",
      noProject: "プロジェクトなし",
      everyProject: "すべてのプロジェクトで使う",
      moveFailed: "オートメーションを移動できませんでした。",
      homeRefusal: {
        notFound: "このオートメーションはもう存在しません。",
        exists: "移動先に同じハンドル名のオートメーションがあります。",
        running:
          "オートメーションは実行中か、返答を待っています。実行が終わってから移動してください。",
        sameHome: "すでにそこにあります。",
        needsTrust: "先にこのオートメーションを信頼すると、すべてのプロジェクトで使えます。",
        needsNoProject:
          "プロジェクトのないオートメーションだけが、すべてのプロジェクトで使えます。",
        projectNotFound: "そのプロジェクトはもう存在しません。",
        projectArchived: "そのプロジェクトはアーカイブ済みです。先に戻してください。",
        projectDesign: "デザインのプロジェクトにはオートメーションを置けません。"
      },
      deleteTitle: "「{{name}}」を削除しますか？",
      deleteMessage: "オートメーションのファイルが削除されます。過去の実行チャットは残ります。",
      catchUp:
        "実行を逃した場合、その時刻が次の通常の実行より近い間だけ後から実行され、それ以外は見逃しとして記録されます。",
      modeLabel: "実行方法",
      modeModel: "モデル",
      modeScript: "スクリプト（AI なし）",
      scriptLabel: "コマンド",
      scriptHint:
        "モデルなしでプロジェクトのフォルダ内で実行します。許可しない限りネットワークは使えません。出力がなければ新着なしとして扱います。",
      scriptAllowed: "無人実行で許可済み。",
      scriptNotAllowed: "まだ許可されていません。スクリプトの実行では確認できる相手がいません。",
      scriptAllow: "このコマンドを無人実行で許可",
      sameChat: "1 つのチャットで続ける",
      sameChatHint: "実行のたびに新しいチャットを作らず、同じチャットに追記します。",
      deliverFile: "ライブラリにファイルとしても保存",
      deliverFileHint: "最終回答を Markdown ファイルとしてプロジェクトのライブラリに保存します。",
      lastFile: "最新のファイル：{{file}}",
      openLibrary: "ライブラリを開く",
      testNote:
        "テスト実行では通常の承認が使われ、通知は作成されず、最後の実行にも数えられません。副作用は実際に発生します。",
      testStart: "テスト実行を開始",
      discardTitle: "変更を破棄しますか？",
      discardMessage: "このオートメーションには保存していない変更があります。",
      keepEditing: "編集を続ける",
      discard: "変更を破棄",
      runPanel: "試してみる",
      toolsLabel: "使用できるツール",
      toolsHint: "オートメーションが呼び出せるツールを制限します。すべて削除すると制限が外れます。",
      removeTool: "ツール {{tool}} を削除",
      clearTools: "すべて削除",
      whenNoteCode:
        "コードプロジェクトでは、オートメーションは @ でのみ起動します。スケジュールを追加するには、チャットタブでオートメーションを開いてください。",
      mentionRow: "チャットで",
      alwaysOn: "常にオン",
      editTrigger: "編集",
      subtitleCode: "オートメーションは、チャットで @ を付けて呼び出すと仕事を代わりに行います。"
    },
    skills: {
      title: "スキル",
      note: "チャットで選んだ場合と同じように、実行のたびに読み込まれるスキルです。",
      remove: "スキル {{name}} を外す",
      missing: "このスキルはインストールされていません。",
      add: "スキルを追加",
      noneInstalled: "インストール済みのスキルはありません。",
      allChosen: "インストール済みのスキルはすべて選択済みです。",
      failed: "スキルを読み込めませんでした。"
    },
    permissions: {
      failed: "利用できる接続を読み込めませんでした。",
      editFailed: "変更を適用できませんでした。",
      connections: "接続",
      files: "ファイルとフォルダ",
      web: "Web",
      commands: "コマンド",
      other: "追加のルール",
      connect: "接続",
      notConnected:
        "現在は接続されていません。接続すると、オートメーションに許可する操作を選べます。",
      tools: "{{name}}のツールを表示",
      levelFor: "{{name}}へのアクセス",
      allTools: "すべてのツール",
      toolCount_other: "{{count}} 個のツール",
      allToolsSwitch: "{{name}}のすべてのツール（今後追加されるものも含む）",
      toolHint: {
        reads: "コネクタによると、読み取りのみを行います。",
        destructive: "コネクタによると、削除または上書きを行います。"
      },
      removeConnection: "{{name}}へのアクセスをすべて削除",
      removeFolder: "フォルダ {{path}} を削除",
      folder: {
        read: "読み取り",
        write: "読み取り + 書き込み",
        delete: "+ 削除"
      },
      search: "Web 検索",
      addSite: "サイトを追加",
      siteAccess: {
        read: "{{name}}、オートメーションはページを読めます",
        operate: "{{name}}、オートメーションはブラウザでサイトを操作できます"
      },
      operateSite: "このサイトをブラウザで操作できます",
      siteChoice: "サイトの使い方",
      sitePlaceholder: "example.jp",
      site: {
        read: "読む",
        operate: "ブラウザで操作"
      },
      removeSite: "サイト {{domain}} を削除",
      allWebsites: "すべての Web サイト",
      addCommand: "コマンドを追加",
      commandPlaceholder: "git status",
      commandsNote: "許可されるのは入力どおりのコマンドだけです。ワイルドカードは使えません。",
      removeCommand: "コマンド {{command}} を削除",
      access: {
        read: "読み取り",
        write: "変更を伴う",
        delete: "削除"
      },
      new: "新規",
      never: "未使用",
      lastUsed: "最終使用：{{when}}",
      unusedFor: "{{days}}日間使われていません",
      suggest: {
        domains: "「{{label}}」を許可（{{count}}サイトを個別に承認済み）",
        folder: "「{{label}}」を許可（{{count}}件のファイルを個別に承認済み）"
      },
      everythingElse: "それ以外は実行を一時停止して確認します。",
      more: "コマンドとルール…",
      countLine: "{{count}} 件を許可",
      note: {
        connections: "使用できるアプリとサービス",
        files: "読み書きできる場所",
        web: "開けるページと操作できるサイト",
        commands: "実行できるシェルコマンド",
        other: "上のどのグループにも当てはまらないルール"
      },
      addLabel: {
        connections: "新しい接続…",
        files: "フォルダ",
        web: "サイト",
        commands: "コマンド"
      },
      addAria: {
        connections: "新しい接続",
        files: "フォルダを追加",
        web: "サイトを追加",
        commands: "コマンドを追加"
      },
      edited: "変更",
      removed: "削除",
      undo: "元に戻す",
      undoRemove: "{{name}} の削除を元に戻す",
      removeSearch: "Web 検索を削除",
      dirty: {
        added: "{{count}} 件追加",
        removed: "{{count}} 件削除",
        changed: "{{count}} 件変更",
        line: "{{parts}}：未保存"
      },
      revert: "元に戻す"
    },
    dryRun: {
      allowNote: "ルールをフォームに追加するだけです。保存すると適用されます。",
      addedToForm: "フォームに追加しました。保存すると適用されます。",
      start: "シミュレーション",
      note: "オートメーションを一度、見守れるチャットとして実行します。組み込みの書き込みは一覧に表示されるだけで、接続したアプリのツールは実行前に確認します。",
      title: "シミュレーション",
      running: "実行中… ツールについて確認されたら、ここまたはそのチャットで答えてください。",
      wouldDo: "実行されていた操作:",
      wouldCall: "{{label}} を呼び出す予定",
      nothing: "組み込みの変更はありませんでした。",
      ended: "シミュレーションは途中で終了しました。",
      needsTitle: "無人実行ではまだ許可されていません",
      needs: "このオートメーションに必要な権限：{{rules}}",
      allowAll: "すべて許可",
      review: "確認",
      openChat: "実行の全体を表示",
      banner:
        "{{agent}} のシミュレーション · 組み込みの書き込みは一覧に表示されただけです · 接続したアプリのツールは「実際に実行」を選んだ場合のみ実行されました",
      testBanner: "{{agent}} のテスト実行",
      backToEditor: "エディタに戻る",
      safe: "安全",
      ask: {
        title: "シミュレーション：{{tool}} を実際に実行しますか？",
        explain: "接続したアプリのツールです。何を変更するかは Mokun には分かりません。",
        run: "実際に実行",
        skip: "スキップ"
      }
    },
    draft: {
      title: "提案されたオートメーション",
      drafting: "下書きを作成中…",
      failed: "オートメーションの下書きを作成できませんでした。",
      when: "いつ",
      what: "内容",
      mayDo: "無人実行で許可",
      edit: "編集",
      create: "作成",
      needsEdit: "先に「編集」を開いて、名前か指示を追加してください。",
      warning: {
        label: "除外",
        other: "除外：{{subject}}",
        name_invalid: "提案された名前は使えませんでした：{{subject}}",
        description_missing: "短い説明は提案されませんでした。",
        prompt_missing: "指示は提案されませんでした。",
        trigger_dropped: "トリガーを除外しました：{{subject}}",
        tool_unknown: "不明なツールを除外しました：{{subject}}",
        grant_dropped: "権限を除外しました：{{subject}}",
        grant_unknown: "ここでは使えないものに対する権限を除外しました：{{subject}}",
        grant_needs_explicit: "{{subject}}は明示的な選択が必要なため、除外しました。",
        notify_invalid: "通知の設定が使えなかったため、デフォルトの設定になります。"
      },
      createAndSimulate: "作成してシミュレーション"
    },
    keepAlive: {
      onlyWhileRunning:
        "スケジュールとフォルダのトリガーは、Mokun が起動している間だけ動作します。",
      failed: "スケジュール済みのオートメーションがあるプロジェクトを確認できませんでした。",
      limit:
        "Mokun がバックグラウンドで動かし続けるコードプロジェクトは数件までです。スケジュール済みオートメーションがある残り{{count}}件は、開いている間だけ実行されます。",
      crashed:
        "クラッシュを繰り返したバックグラウンドのランタイムは、Mokun が再起動をやめました（プロジェクト数：{{count}}）。そのスケジュール付きオートメーションは、プロジェクトを開いている間だけ動きます。"
    },
    mention: {
      group: "オートメーション",
      open: "開く",
      starting: "{{agent}} を開始中…"
    },
    fromChat: {
      menu: "このチャットからオートメーションを作成",
      failed: "チャットを読み取れませんでした。"
    },
    run: {
      label: "トリガ",
      link: "@{{agent}} の指示を表示",
      scheduled: "スケジュール",
      folder: "新規ファイル",
      newFiles: "新規ファイル：{{names}}",
      andMore: "{{names}} ほか {{count}} 件",
      caughtUp: "{{time}} に追って実行",
      manual: "「今すぐ実行」で開始",
      test: "テスト実行",
      external: "Mokun の外部から開始",
      externalWith: "Mokun の外部から開始：{{text}}",
      caption:
        "ここでも通常のチャットと同じように続けて書けます。エージェントはこれまでの実行内容を受け取ります。",
      row: {
        caughtUp: "{{time}} に追って実行",
        label: "オートメーションの実行",
        failed: "失敗",
        paused: "中断中",
        running: "実行中",
        mention: "@ で開始",
        schedule: "スケジュール済み",
        folder: "新規ファイル",
        manual: "今すぐ実行",
        test: "テスト実行",
        external: "外部から開始"
      }
    },
    inbox: {
      agentGone: "このオートメーションはもう存在しません。",
      missedBecause: "見逃し：{{cause}}",
      missed: "見逃し、後からの実行なし",
      title: "結果",
      filterLabel: "結果を絞り込む",
      filter: { all: "すべて", unread: "未読", problems: "問題" },
      empty: {
        all: "結果はまだありません。自動で終わった実行がここに表示されます。",
        unread: "未読はありません。",
        problems: "問題はありません。"
      },
      open: "{{title}} を開く",
      unreadDot: "未読",
      quiet: "新着なし",
      deliveryFailed: "ファイルとして保存できませんでした：{{error}}",
      savedFile: "{{file}} として保存",
      status: {
        running: "実行中",
        waiting: "確認待ち",
        completed: "完了",
        failed: "失敗",
        cancelled: "キャンセル済み",
        skipped: "スキップ",
        blocked: "ブロック済み",
        unknown: "不明なステータス"
      },
      skipCount_other: "{{count}} 回スキップ",
      thisProject: "このプロジェクト",
      queueRemoved: "開始前にキューから削除されました。"
    },
    pause: {
      pill: "一時停止中",
      agent: "{{name}} を有効にする",
      all: "すべてのオートメーションを一時停止",
      resumeAll: "すべてのオートメーションを再開",
      resume: "再開",
      editorLabel: "有効",
      takesEffect: "保存しなくてもすぐに反映されます。",
      banner:
        "すべてのオートメーションが一時停止中です。スケジュールやフォルダでは何も始まりません。@、「今すぐ実行」、テスト実行は引き続き使えます。",
      failed: "一時停止を変更できませんでした。"
    },
    notify: {
      label: "実行を通知する",
      default: "自動",
      always: "常に",
      when_result: "新しい内容があるときだけ",
      never: "通知しない",
      note: "失敗した実行と確認待ちの実行は常に通知されます。",
      explain: {
        default: "オートメーションを保存するときに Mokun が設定します。",
        always: "終了した実行はすべて通知され、「結果」に表示されます。",
        when_result: "静かな実行は「結果」の「すべて」にのみ表示されます。",
        never: "通知はありません。実行は引き続き「結果」に表示されます。"
      }
    },
    runs: {
      title: "実行履歴",
      latest: "最新の実行",
      earlier: "以前の実行",
      none: "実行はまだありません。"
    },
    check: {
      title: "単独で実行できますか？",
      note: "実行を開始せずに、モデル、接続、フォルダを確認します。",
      now: "今すぐ確認",
      checking: "確認中…",
      ready: "準備は整っています。",
      failed: "確認を実行できませんでした。"
    },
    didNotRun: {
      line: "{{time}} に実行されませんでした：{{reason}}"
    },
    chatSpace: {
      started: "「{{agent}}」をバックグラウンドで開始しました。チャットタブで確認できます。",
      unavailable:
        "「{{agent}}」はチャット側のオートメーションですが、コードタブからは実行場所に接続できません。チャットタブを開いて、そこから開始してください。"
    },
    pending: {
      due: "{{time}} から実行待ち",
      files: "{{time}} から待機中のファイル（{{count}} 件）",
      nextTry: "次回の試行 {{time}}"
    },
    diagnostic: {
      agentBusyHere: "このオートメーションはすでに実行中か、確認待ちです。",
      lane_busy: "別のバックグラウンド実行がモデルを使用中です。",
      model_no_endpoint: "モデルが設定されていません。",
      model_unreachable: "モデル {{subject}} に接続できません。",
      mcp_not_connected: "{{subject}} が接続されていません。",
      script_not_granted: "コマンド {{subject}} はまだ許可されていません。",
      folder_missing: "フォルダ {{subject}} が見つかりません。",
      folder_unreadable: "フォルダ {{subject}} を読み取れません。",
      missed: "予定時刻を過ぎても実行されませんでした。",
      start_failed: "実行を開始できませんでした。",
      more: "{{text}}（ほか {{count}} 件）",
      needs_trust: "オートメーションのファイルはまだ信頼されていません。",
      unknown: "オートメーションの開始を妨げている問題があります。",
      agent_busy: "{{subject}} はすでに実行中か、確認待ちです。"
    },
    templates: {
      title: "テンプレートから始める",
      failed: "テンプレートを読み込めませんでした。",
      categories: "テンプレートのカテゴリ",
      category: {
        all: "すべて",
        work: "仕事",
        documents: "ドキュメント",
        learning: "学習",
        home: "暮らし",
        watchers: "監視",
        on_call: "当番"
      },
      use: "テンプレート {{title}} を使う",
      connect: "接続",
      needs: "{{names}} が必要",
      setup: {
        folder: "監視するフォルダを選択",
        time: "実行する時刻を選択",
        text: "対象を追加"
      }
    },
    deepLink: {
      title: "「{{agent}}」を開始しますか？",
      message:
        "別のアプリまたは Web ページが、このオートメーションの実行を Mokun に依頼しました。オートメーションは自身の許可で動作します。テキスト付きのリンクは毎回確認します。それ以外は、オートメーションごとに 1 回だけ確認します。",
      withText: "送信されるテキスト：{{text}}",
      start: "オートメーションを開始",
      notFound: "「{{name}}」という名前のオートメーションは見つかりません。",
      allowedNote: "他のアプリのリンクから、確認なしでこのオートメーションを開始できます。",
      revoke: "リンクの許可を取り消す",
      trustTitle: "「{{agent}}」はまず信頼が必要です",
      trustMessage:
        "リンクでは、権限を確認していないオートメーションは起動できません。権限を確認してオートメーションを信頼してから、もう一度リンクを開いてください。",
      review: "確認して信頼"
    },
    trust: {
      title: "信頼が必要です",
      note: "このファイルは独自の権限を要求しています。信頼するまで、その内容は自動で開始されません。",
      changed:
        "信頼したあとにこのファイルが変更されました。もう一度信頼するまで、その内容は自動で開始されません。",
      pill: "信頼が必要です",
      grants: "無人実行で許可：",
      script: "次のスクリプトを実行：",
      triggers: "開始条件：",
      nothing: "このファイルは追加の権限を要求していません。",
      action: "このオートメーションを信頼",
      failed: "オートメーションを信頼できませんでした。"
    }
  },
  "zh-Hans": {
    page: {
      title: "自动化",
      subtitle: "自动化替你完成一项任务：被你调用时、按计划或有事发生时运行。",
      subtitleCode: "自动化替你完成一项任务，由你启动或在聊天中用 @ 调用。",
      new: "新建自动化"
    },
    describe: {
      label: "Mokun 要为你做什么？什么时候做？",
      placeholder: "Mokun 要为你做什么？什么时候做？",
      when: "何时？",
      chip: {
        folder: "文件夹中的新文件",
        manual: "仅手动",
        daily: "每天 8:00"
      },
      continue: "设置自动化",
      more: "更多…"
    },
    waiting: {
      title: "等你处理",
      wants: "{{agent}} 想要使用 {{tool}}",
      asks: "{{agent}} 需要你的回答",
      once: "仅本次",
      always: "始终允许",
      end: "结束运行",
      open: "打开聊天",
      paused: "运行已暂停，并未取消。",
      badge: "{{count}} 项等待或未读",
      stale: "这个询问已经过时。请重新查看这次运行。",
      importedAlways:
        "这个自动化来自 {{source}}，无法在这里修改，所以“始终允许”没有地方保存规则。请先将它复制到 Mokun，或只允许这一次。",
      noAskId: "无法在此处允许此请求。请打开这次运行来回复。",
      gone: "该运行已不再等待回复。",
      noGrantScope: "找不到这个自动化的权限存放位置，所以没有记住任何内容。"
    },
    list: {
      title: "此项目中",
      allProjects: "所有项目",
      readOnly: "只读",
      next: "下次运行：{{when}}",
      runNow: "立即运行",
      runNowFor: "立即运行 {{name}}",
      started: "开始于 {{time}}",
      runNowHint: "使用你平时的批准设置，立即真实运行。可先在编辑器中模拟运行。",
      triggerProblem: "触发条件有问题：{{message}}"
    },
    state: {
      waiting: "等你处理",
      running: "运行中",
      failed: "失败",
      scheduled: "已安排",
      idle: "按需"
    },
    nextRun: {
      today: "今天 {{time}}",
      tomorrow: "明天 {{time}}",
      on: "{{day}} {{time}}"
    },
    trigger: {
      everyHours_other: "每 {{count}} 小时",
      everyDay: "每天 {{time}}",
      weekdays: "工作日 {{time}}",
      onDays: "{{days}} {{time}}",
      folder: "{{folder}} 中的新文件",
      folderPattern: "{{folder}} 中的新文件（{{pattern}}）",
      manualOnly: "仅在你用 @ 启动时",
      previewFailed: "无法检查此计划。请重试。",
      invalid: "这不是有效的计划。",
      noUpcoming: "{{when}} – 但之后没有待运行的时间。",
      nextRuns: "接下来的运行",
      sheetTitle: "“{{name}}”应在何时运行？",
      sheetSubtitle: "一个自动化可以有多个触发条件。用 @ 启动始终可用。",
      save: "添加触发条件",
      kindSchedule: "计划",
      kindFolder: "文件夹",
      repeat: "重复",
      repeatHour: "每小时",
      repeatDay: "每天",
      repeatWeekday: "工作日",
      repeatWeek: "每周",
      hours: "每隔几小时",
      time: "时间",
      days: "星期",
      folderLabel: "文件夹",
      folderPlaceholder: "文件夹路径",
      choose: "选择…",
      pickFailed: "无法选择该文件夹。",
      patternLabel: "文件名（可选）",
      patternHint: "类似 *.pdf 的匹配模式。留空表示所有新文件。",
      recursive: "包含子文件夹",
      incomplete: "请补全缺少的信息。",
      search: "搜索触发条件",
      kinds: "触发条件类型",
      group: {
        start: "由你启动",
        time: "时间",
        event: "有事发生时"
      },
      tileMention: "聊天中的 @",
      tileMentionCaption: "始终开启",
      tileScheduleCaption: "在固定时间",
      tileFolder: "文件夹中的新文件",
      tileFolderCaption: "文件到达时",
      kindOnce: "一次",
      tileOnceCaption: "在指定日期运行一次",
      kindCron: "自定义（cron）",
      tileCronCaption: "你自己的 cron 表达式",
      date: "日期",
      cronLabel: "cron 表达式",
      cronHint: "五个字段：分钟、小时、日、月、星期。使用本地时间。",
      done: "{{when}}·已完成",
      bundle: "短时间内到达的多个文件会合并为一次运行。",
      scheduleNote: "在你设定的时间自行运行。",
      folderNote: "当文件夹中出现新文件时运行。",
      folderAccess:
        "该文件夹会自动共享给本次运行：可以读取，只有在“无人值守时允许”中允许后才能修改文件。",
      unsupported: "此版本无法编辑的触发器"
    },
    cancel: "取消",
    retry: "重试",
    loading: "正在加载…",
    empty: {
      title: "还没有自动化",
      text: "在上方描述一项任务，或从模板开始。"
    },
    errors: {
      load: "无法加载自动化。",
      loadTitle: "自动化不可用",
      save: "无法保存自动化。",
      delete: "无法删除自动化。",
      run: "无法开始运行。",
      grant: "无法保存该权限。",
      answer: "无法发送回答。",
      withReason: "{{what}} {{reason}}"
    },
    model: {
      gated: "无人值守的运行会在其他运行或聊天占用此服务器时排队等候。",
      useDefault: "应用默认",
      isDefault: "应用默认模型",
      singleSlot: "只有一个槽位的本地模型：后台运行会拖慢正在进行的聊天。"
    },
    editor: {
      saveAndRun: "保存并运行",
      saveAndTest: "保存并测试运行",
      saved: "已保存",
      newTitle: "新建自动化",
      back: "返回",
      delete: "删除",
      test: "测试运行",
      testing: "正在启动…",
      save: "保存",
      saving: "正在保存…",
      readOnly: "这个自动化来自 {{source}}，无法在此修改。",
      copy: "复制到 Mokun",
      when: "何时运行",
      addTrigger: "添加计划或文件夹…",
      removeTrigger: "移除触发条件",
      what: "做什么",
      titleLabel: "标题",
      titlePlaceholder: "早间概览",
      handleLabel: "标识名",
      handleHint: "@ 后面用来启动自动化的简短名称。可用字母、数字、- 和 _，须以字母或数字开头。",
      handleIssue: {
        empty: "请输入标识名。",
        invalid: "只能使用字母、数字、- 和 _，且须以字母或数字开头（最多 64 个字符）。",
        reserved: "这个标识名已被保留。",
        taken: "已有使用此标识名的自动化。"
      },
      promptLabel: "指令",
      promptPlaceholder: "例如：每天早上阅读团队笔记里的新消息，列出今天需要回复的内容。",
      descriptionLabel: "简短说明",
      descriptionHint: "可选。留空时使用指令的第一行。",
      modelLabel: "模型",
      workflowLabel: "开始时的流程",
      workflowNote: "先免费重放已保存的浏览器流程，再从其结束的页面继续执行指令。",
      workflowNone: "无",
      workflowFailed: "无法读取流程。",
      scriptCheckedOnSave: "保存时检查。",
      changedTitle: "此自动化已在别处被修改",
      changedMessage:
        "自动化的文件在你打开后已发生变化。可以重新加载以采用当前内容，或仍然保存，用此表单覆盖它。",
      saveAnyway: "仍然保存",
      reloadTitle: "重新加载并放弃更改吗？",
      reloadMessage: "表单中有未保存的更改。重新加载会用文件当前的内容替换它们。",
      unsaved: "未保存的更改",
      hint: {
        title: "添加标题",
        handle: "请修正标识名",
        prompt: "添加指令",
        script: "添加命令"
      },
      mayDo: "无人值守时允许",
      mayDoNote: "无人看管时它可以做什么。",
      removeGrant: "移除权限 {{rule}}",
      after: "完成时",
      project: "项目",
      noProject: "无项目",
      everyProject: "在所有项目中使用",
      moveFailed: "无法移动这个自动化。",
      homeRefusal: {
        notFound: "这个自动化已不存在。",
        exists: "目标位置已有同名标识的自动化。",
        running: "这个自动化正在运行或在等你回复。运行结束后再移动。",
        sameHome: "它已经在那里了。",
        needsTrust: "先信任这个自动化，之后才能在所有项目中使用。",
        needsNoProject: "只有不属于任何项目的自动化才能在所有项目中使用。",
        projectNotFound: "该项目已不存在。",
        projectArchived: "该项目已归档。请先恢复。",
        projectDesign: "Design 项目不能包含自动化。"
      },
      deleteTitle: "删除“{{name}}”？",
      deleteMessage: "自动化的文件将被删除。它之前的运行聊天会保留。",
      catchUp: "错过的运行只有在比下一次常规运行更近时才会补跑，否则会记为已错过。",
      modeLabel: "运行方式",
      modeModel: "模型",
      modeScript: "脚本（不用 AI）",
      scriptLabel: "命令",
      scriptHint:
        "不使用模型，在项目文件夹中运行；除非你允许，否则不能联网。没有输出表示没有新内容。",
      scriptAllowed: "无人值守时允许。",
      scriptNotAllowed: "尚未允许。脚本运行时没有人可以询问。",
      scriptAllow: "无人值守时允许此命令",
      sameChat: "在同一个聊天中继续",
      sameChatHint: "每次运行都追加到同一个聊天，而不是新建聊天。",
      deliverFile: "同时保存为资料库中的文件",
      deliverFileHint: "每个最终回答都会作为 Markdown 文件保存到项目资料库。",
      lastFile: "最新文件：{{file}}",
      openLibrary: "打开资料库",
      testNote:
        "测试运行使用你平时的批准设置，不会产生通知，也不计为上次运行。它的副作用会真实发生。",
      testStart: "开始测试运行",
      discardTitle: "放弃更改吗？",
      discardMessage: "这个自动化有尚未保存的更改。",
      keepEditing: "继续编辑",
      discard: "放弃更改",
      runPanel: "试一试",
      toolsLabel: "可使用的工具",
      toolsHint: "限制自动化可以调用哪些工具。全部移除即可解除限制。",
      removeTool: "移除工具 {{tool}}",
      clearTools: "全部移除",
      whenNoteCode: "在代码项目中，自动化只能用 @ 启动。要添加计划，请在聊天标签页中打开自动化。",
      mentionRow: "在聊天中",
      alwaysOn: "始终开启",
      editTrigger: "编辑",
      subtitleCode: "在聊天中用 @ 调用自动化，它就会替你完成一项任务。"
    },
    skills: {
      title: "技能",
      note: "每次运行都会加载的技能，效果与你在聊天中选择它们相同。",
      remove: "移除技能 {{name}}",
      missing: "此技能已不再安装。",
      add: "添加技能",
      noneInstalled: "没有已安装的技能。",
      allChosen: "已选择所有已安装的技能。",
      failed: "无法加载技能。"
    },
    permissions: {
      failed: "无法加载可用的连接。",
      editFailed: "无法应用该更改。",
      connections: "连接",
      files: "文件和文件夹",
      web: "网页",
      commands: "命令",
      other: "附加规则",
      connect: "连接",
      notConnected: "目前未连接。连接后即可选择自动化可以做什么。",
      tools: "显示 {{name}} 的工具",
      levelFor: "{{name}} 的访问权限",
      allTools: "所有工具",
      toolCount_other: "{{count}} 个工具",
      allToolsSwitch: "{{name}} 的所有工具，包括之后新增的",
      toolHint: {
        reads: "连接器表示它只读取。",
        destructive: "连接器表示它会删除或覆盖。"
      },
      removeConnection: "移除对 {{name}} 的全部访问",
      removeFolder: "移除文件夹 {{path}}",
      folder: {
        read: "读取",
        write: "读取 + 写入",
        delete: "+ 删除"
      },
      search: "网页搜索",
      addSite: "添加网站",
      siteAccess: {
        read: "{{name}}，自动化可以读取页面",
        operate: "{{name}}，自动化可以在浏览器中操作该网站"
      },
      operateSite: "可在浏览器中操作此网站",
      siteChoice: "自动化如何使用该网站",
      sitePlaceholder: "example.cn",
      site: {
        read: "读取",
        operate: "在浏览器中操作"
      },
      removeSite: "移除网站 {{domain}}",
      allWebsites: "所有网站",
      addCommand: "添加命令",
      commandPlaceholder: "git status",
      commandsNote: "只允许完全一致的命令，不提供通配符。",
      removeCommand: "移除命令 {{command}}",
      access: {
        read: "读取",
        write: "会更改内容",
        delete: "删除"
      },
      new: "新增",
      never: "尚未使用",
      lastUsed: "上次使用：{{when}}",
      unusedFor: "已 {{days}} 天未使用",
      suggest: {
        domains: "允许“{{label}}”（已逐个批准 {{count}} 个网站）",
        folder: "允许“{{label}}”（已逐个批准 {{count}} 个文件）"
      },
      everythingElse: "其他所有操作都会暂停运行并询问你。",
      more: "命令和规则…",
      countLine: "已允许 {{count}} 项",
      note: {
        connections: "可使用的应用和服务",
        files: "可读取或写入的位置",
        web: "可打开的页面、可操作的网站",
        commands: "可运行的 shell 命令",
        other: "上面各组都不涵盖的规则"
      },
      addLabel: {
        connections: "新建连接…",
        files: "文件夹",
        web: "网站",
        commands: "命令"
      },
      addAria: {
        connections: "新建连接",
        files: "添加文件夹",
        web: "添加网站",
        commands: "添加命令"
      },
      edited: "已修改",
      removed: "已移除",
      undo: "撤销",
      undoRemove: "撤销移除 {{name}}",
      removeSearch: "移除网页搜索",
      dirty: {
        added: "新增 {{count}} 项",
        removed: "移除 {{count}} 项",
        changed: "修改 {{count}} 项",
        line: "{{parts}}：尚未保存"
      },
      revert: "还原"
    },
    dryRun: {
      allowNote: "这只会把规则添加到表单。保存后生效。",
      addedToForm: "已添加到表单。保存后生效。",
      start: "模拟运行",
      note: "把自动化作为你可以观看的聊天运行一次。内置写入操作只会列出；已连接应用的工具会在运行前询问。",
      title: "模拟运行",
      running: "运行中… 如果它询问某个工具，请在此处或它的聊天中回答。",
      wouldDo: "它本来会做：",
      wouldCall: "本来会调用 {{label}}",
      nothing: "它不会做任何内置更改。",
      ended: "模拟运行提前结束。",
      needsTitle: "尚未在无人值守时允许",
      needs: "此自动化需要：{{rules}}",
      allowAll: "全部允许",
      review: "查看",
      openChat: "显示完整运行",
      banner:
        "{{agent}} 的模拟运行 · 内置写入操作仅列出 · 已连接应用的工具仅在你选择“真实运行”时才运行",
      testBanner: "{{agent}} 的测试运行",
      backToEditor: "返回编辑器",
      safe: "安全",
      ask: {
        title: "模拟运行：真实运行 {{tool}}？",
        explain: "这是已连接应用的工具，Mokun 无法判断它会更改什么。",
        run: "真实运行",
        skip: "跳过"
      }
    },
    draft: {
      title: "建议的自动化",
      drafting: "正在起草…",
      failed: "无法起草该自动化。",
      when: "何时",
      what: "内容",
      mayDo: "无人值守时允许",
      edit: "编辑",
      create: "创建",
      needsEdit: "请先打开“编辑”，补充名称或指令。",
      warning: {
        label: "已省略",
        other: "已省略：{{subject}}",
        name_invalid: "建议的名称不可用：{{subject}}",
        description_missing: "没有给出简短说明。",
        prompt_missing: "没有给出指令。",
        trigger_dropped: "已省略一个触发条件：{{subject}}",
        tool_unknown: "已省略一个未知工具：{{subject}}",
        grant_dropped: "已省略一项权限：{{subject}}",
        grant_unknown: "已省略一项针对此处不可用内容的权限：{{subject}}",
        grant_needs_explicit: "{{subject}} 需要你明确选择，因此已省略。",
        notify_invalid: "通知设置不可用，将使用默认设置。"
      },
      createAndSimulate: "创建并模拟运行"
    },
    keepAlive: {
      onlyWhileRunning: "计划和文件夹触发条件只在 Mokun 运行期间生效。",
      failed: "无法检查哪些项目有定时自动化。",
      limit:
        "Mokun 只会让少数几个代码项目在后台保持运行。另有 {{count}} 个带定时自动化的项目只在你打开时运行。",
      crashed:
        "Mokun 已不再重启反复崩溃的后台运行时（项目数：{{count}}）。它们的定时自动化只会在你打开项目时运行。"
    },
    mention: {
      group: "自动化",
      open: "打开",
      starting: "正在启动 {{agent}}…"
    },
    fromChat: {
      menu: "用此聊天创建自动化",
      failed: "无法读取该聊天。"
    },
    run: {
      label: "触发器",
      link: "查看 @{{agent}} 的指令",
      scheduled: "按计划",
      folder: "新文件",
      newFiles: "新文件：{{names}}",
      andMore: "{{names}} 等 {{count}} 个",
      caughtUp: "已在 {{time}} 补跑",
      manual: "通过“立即运行”启动",
      test: "测试运行",
      external: "从 Mokun 外部启动",
      externalWith: "从 Mokun 外部启动：{{text}}",
      caption: "你可以像在任何聊天中一样在这里继续输入。智能体会收到此前的运行内容。",
      row: {
        caughtUp: "已在 {{time}} 补跑",
        label: "自动化运行",
        failed: "失败",
        paused: "已暂停",
        running: "运行中",
        mention: "通过 @ 启动",
        schedule: "已安排",
        folder: "新文件",
        manual: "立即运行",
        test: "测试运行",
        external: "外部启动"
      }
    },
    inbox: {
      agentGone: "此自动化已不存在。",
      missedBecause: "已错过：{{cause}}",
      missed: "已错过，未补跑",
      title: "结果",
      filterLabel: "筛选结果",
      filter: { all: "全部", unread: "未读", problems: "问题" },
      empty: {
        all: "还没有结果。自行结束的运行会显示在这里。",
        unread: "没有未读内容。",
        problems: "没有问题。"
      },
      open: "打开 {{title}}",
      unreadDot: "未读",
      quiet: "没有新内容",
      deliveryFailed: "未能保存为文件：{{error}}",
      savedFile: "已保存为 {{file}}",
      status: {
        running: "运行中",
        waiting: "等待你处理",
        completed: "已完成",
        failed: "失败",
        cancelled: "已取消",
        skipped: "已跳过",
        blocked: "已阻止",
        unknown: "状态未知"
      },
      skipCount_other: "已跳过 {{count}} 次",
      thisProject: "此项目",
      queueRemoved: "在开始前已从队列中移除。"
    },
    pause: {
      pill: "已暂停",
      agent: "启用 {{name}}",
      all: "暂停所有自动化",
      resumeAll: "恢复所有自动化",
      resume: "恢复",
      editorLabel: "已启用",
      takesEffect: "立即生效，无需保存。",
      banner: "所有自动化都已暂停。不会按计划或从文件夹启动。@、“立即运行”和测试运行仍然可用。",
      failed: "无法更改暂停状态。"
    },
    notify: {
      label: "通知我运行情况",
      default: "自动",
      always: "始终",
      when_result: "仅在有新内容时",
      never: "从不",
      note: "失败的运行和等待你处理的运行始终会通知。",
      explain: {
        default: "保存自动化时，Mokun 会自动设置。",
        always: "每次运行结束都会通知你，并显示在“结果”中。",
        when_result: "静默的运行只显示在“结果”的“全部”下。",
        never: "不发送通知。运行仍会显示在“结果”中。"
      }
    },
    runs: {
      title: "运行记录",
      latest: "最近一次运行",
      earlier: "更早的运行",
      none: "还没有运行。"
    },
    check: {
      title: "可以自行运行吗？",
      note: "不启动运行，直接检查模型、连接和文件夹。",
      now: "立即检查",
      checking: "正在检查…",
      ready: "一切就绪。",
      failed: "无法执行检查。"
    },
    didNotRun: {
      line: "{{time}} 未运行——{{reason}}"
    },
    chatSpace: {
      started: "“{{agent}}”已在后台启动。请打开聊天标签页查看。",
      unavailable:
        "“{{agent}}”属于聊天空间，但在代码标签页中无法连接到它的运行位置。请打开聊天标签页并在那里启动。"
    },
    pending: {
      due: "自 {{time}} 起待运行",
      files: "自 {{time}} 起等待中的文件（{{count}} 个）",
      nextTry: "下次尝试 {{time}}"
    },
    diagnostic: {
      agentBusyHere: "此自动化已在运行或正在等你。",
      lane_busy: "另一个后台运行正在使用该模型。",
      model_no_endpoint: "尚未设置模型。",
      model_unreachable: "无法连接模型 {{subject}}。",
      mcp_not_connected: "{{subject}} 未连接。",
      script_not_granted: "命令 {{subject}} 尚未允许。",
      folder_missing: "文件夹 {{subject}} 不存在。",
      folder_unreadable: "无法读取文件夹 {{subject}}。",
      missed: "计划时间已过，但没有运行。",
      start_failed: "无法启动运行。",
      more: "{{text}}（另有 {{count}} 项）",
      needs_trust: "尚未信任该自动化文件。",
      unknown: "有问题导致这个自动化无法启动。",
      agent_busy: "{{subject}} 正在运行，或在等你处理。"
    },
    templates: {
      title: "从模板开始",
      failed: "无法加载模板。",
      categories: "模板分类",
      category: {
        all: "全部",
        work: "工作",
        documents: "文档",
        learning: "学习",
        home: "家庭",
        watchers: "监控",
        on_call: "值班"
      },
      use: "使用模板 {{title}}",
      connect: "连接",
      needs: "需要 {{names}}",
      setup: {
        folder: "选择要监控的文件夹",
        time: "选择运行时间",
        text: "补充它要查看的内容"
      }
    },
    deepLink: {
      title: "要启动“{{agent}}”吗？",
      message:
        "其他应用或网页请求 Mokun 运行这个自动化。它使用自己的权限运行。带文本的链接每次都会询问；否则每个自动化只询问一次。",
      withText: "它发送的文本：{{text}}",
      start: "启动自动化",
      notFound: "找不到名为“{{name}}”的自动化。",
      allowedNote: "其他应用的链接可以直接启动此自动化，无需询问。",
      revoke: "撤销链接权限",
      trustTitle: "“{{agent}}”需要先获得你的信任",
      trustMessage:
        "链接无法启动你尚未检查其权限的自动化。请先检查权限并信任该自动化，然后再次打开链接。",
      review: "检查并信任"
    },
    trust: {
      title: "需要你的信任",
      note: "此文件请求了它自己的权限。在你信任它之前，其中的内容不会自动启动。",
      changed: "此文件在你信任之后发生了变化。在你再次信任它之前，其中的内容不会自动启动。",
      pill: "需要你的信任",
      grants: "无人值守时允许：",
      script: "运行此脚本：",
      triggers: "启动方式：",
      nothing: "此文件没有请求额外的权限。",
      action: "信任此自动化",
      failed: "无法信任该自动化。"
    }
  }
};
