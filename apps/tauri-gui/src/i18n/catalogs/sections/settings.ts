import type { SectionCatalogs } from "../section.js";

const en = {
  common: {
    off: "Off",
    on: "On",
    always: "Always",
    loading: "Loading…",
    add: "Add",
    remove: "Remove",
    cancel: "Cancel",
    dangerZone: "Danger zone",
    increase: "Increase {{label}}",
    decrease: "Decrease {{label}}",
    infoSection: "{{title}}: {{body}}"
  },
  schema: {
    search: {
      label: "Search with",
      builtin: "Built-in multi-search"
    },
    context: {
      title: "Context",
      autoDetect: "Match the model automatically",
      autoDetectHelp:
        "Uses the context size the server reports for the active model. Turn off to set a fixed limit below.",
      size: "Context size",
      buffer: "Room kept for the answer",
      noteSummarize:
        "When a chat gets close to the limit, older messages are summarized so the conversation can go on.",
      noteComposer: "The model and its thinking level are picked in the composer."
    },
    chats: {
      title: "Chats & attachments",
      noteRestart: "A new folder is used after Mokun restarts.",
      largestImage: "Largest image",
      noteScale: "Larger images are scaled down before they are sent to the model.",
      notifications: "Notifications",
      notificationsHelp:
        "Important: a chat needs you, or a run failed or stopped before finishing. All: also when a response is ready.",
      important: "Important",
      all: "All",
      designEverywhere: "Design quality in every chat",
      designEverywhereDetail:
        "Decks, documents and pages made in a chat with a cloud model follow the Design tab's guidance. Local models keep the lighter guidance, measured just as good and faster.",
      loginItem: "Open Mokun at login",
      loginItemDetail: "Keeps scheduled automations running in the system tray"
    },
    office: {
      title: "Office rendering",
      subtitle:
        "Optional: LibreOffice for Word, Excel and PowerPoint previews and old .doc/.xls/.ppt files. Downloads only when you ask."
    },
    web: {
      title: "Web search",
      noteBuiltin:
        "Asks several search engines at once on {{device}} and ranks the results together. No account or key needed.",
      noteExa: "Exa finds pages by meaning rather than keywords. Works without a key.",
      apiKey: "API key",
      optional: "Optional",
      braveKeyPlaceholder: "Brave Search API key",
      serverUrl: "Server URL",
      noteDuckDuckGo: "Keyless. If it fails, Mokun falls back to another engine automatically."
    },
    reading: {
      title: "Reading pages",
      subtitle:
        "Some pages only show their content after running JavaScript. Mokun loads pages quickly first and opens them in a browser only when needed.",
      openPages: "Open pages",
      auto: "Automatically (recommended)",
      alwaysBuiltin: "Always in the built-in browser",
      builtinWhenNeeded: "Built-in browser when needed",
      crawl4ai: "Crawl4AI when needed",
      never: "Never run JavaScript"
    },
    browserPane: {
      title: "Browser pane",
      developerMode: "Developer mode",
      developerModeDetail:
        "Lets the agent read the browser pane's console and network log and run JavaScript in the page. JavaScript on other sites asks you first; on your own local pages and sites you always allowed, it runs directly.",
      searchEngine: "Search engine",
      searchEngineHelp:
        "What the address bar searches with when you type something that is not an address.",
      searchEngineCustom: "Custom URL",
      searchUrl: "Search URL",
      searchUrlNote: "Use %s where the search terms go."
    },
    connection: {
      title: "Connection",
      subtitle:
        "How long Mokun waits for the model provider, and how often it tries again after an error.",
      timeout: "Wait for an answer up to",
      retries: "Retries after an error"
    },
    onDevice: {
      title: "On-device search models",
      subtitle: "Small models on {{device}} that search by meaning. Applies to every project.",
      semantic: "Search by meaning",
      semanticDetail:
        "Finds memories and document passages that mean the same thing, not just matching words, and double-checks searches in working folders. Turn off to save up to about 3 GB of memory; search then matches words only."
    },
    saveTokens: {
      title: "Save tokens",
      subtitle:
        "Experimental. Both make conversations cheaper and faster on small context windows, at some cost to readability.",
      terse: "Terse answers",
      terseInfo: "Terse answers (caveman mode)",
      lite: "Lite",
      liteBody: "Drops filler words and pleasantries.",
      full: "Full",
      fullBody: "Short sentences, only what matters.",
      ultra: "Ultra",
      ultraBody: "Telegraph style — as few words as possible.",
      compact: "Compact tool data",
      compactInfo: "Compact tool data (TOON)",
      whatItDoes: "What it does",
      compactBody:
        "Tool results that look like tables are sent to the model in a compact text format instead of JSON, which needs fewer tokens.",
      separator: "Column separator",
      comma: "Comma",
      tab: "Tab",
      pipe: "Pipe"
    }
  },
  project: {
    memory: {
      chatSpace: "Use memory in general chats",
      chatSpaceDetail:
        "Mokun remembers lasting facts and preferences across your general chats, kept apart from projects. Incognito chats never add to it.",
      auto: "Remember automatically",
      autoDetail:
        "After a chat, Mokun saves lasting facts and preferences — your stack, naming rules, decisions — so you don't have to repeat them."
    },
    index: {
      search: "Search documents",
      searchDetail:
        "Indexes this project's documents and the working folder of each chat, so answers can look things up and quote them.",
      rerank: "Sharper search everywhere",
      rerankDetail:
        "Searches in a chat's working folder are double-checked by a reranker on {{device}} when it answers in time. Turn this on to do the same for every search. Adds 2–3 s per search and about 3 GB of memory while it runs.",
      semanticOff:
        "Search by meaning is off on {{device}}, so search matches words only and nothing is reranked.",
      openSettings: "Open settings",
      searchDetailAll:
        "Indexes the working folder of each chat, so answers can look things up and quote them."
    },
    subAgents: {
      title: "Sub-Agents",
      enable: "Let the agent start sub-agents",
      enableDetail:
        "Sub-agents explore the codebase, research a question or work on separate parts in parallel, each in its own context; reports come back as a summary. When off, the agent does everything itself in the main chat.",
      modelTitle: "Sub-agent model",
      modelSubtitle:
        "Sub-agents can run on a different model than the main chat — often a smaller, faster one keeps them quick and cheap. Pick from the models checked in Providers, the same list as the composer.",
      parallelTitle: "Parallel work",
      parallelSubtitle:
        "How many sub-agents may run at the same time. More finish sooner but put more load on your computer or provider; extra sub-agents wait in line.",
      atOnce: "Sub-agents at once",
      parallelNote:
        "Sub-agents on the same local server as the main model slow it down unless the server serves several requests at once (llama.cpp --parallel 2 or more). A separate provider or a remote model avoids this."
    },
    shell: {
      title: "Shell commands",
      subtitle: "What commands the agent runs in this project may do on their own.",
      autoApprove: "Run every command without asking",
      autoApproveDetail:
        "Convenient for trusted projects, but the agent can then run anything — including deleting files. Leave off to approve commands, or allow safe ones under All projects.",
      sandbox: "Sandbox",
      whenAvailable: "When available",
      network: "Allow internet access",
      networkDetail:
        "Off keeps the sandbox offline outside the built-in registry list — private npm registries, fonts, CDNs and brew need this (or a per-command approve). npm, pip and cargo installs already work; risky commands still ask. Services on {{device}} (localhost) stay reachable, including databases and HTTP proxies — except SOCKS/Tor proxies, the Docker TCP port (unless Docker access is on) and the ports of this app and your configured model servers.",
      networkDetailLinux:
        "Off keeps the sandbox offline outside the built-in registry list — private npm registries, fonts, CDNs and brew need this (or a per-command approve). npm, pip and cargo installs already work; risky commands still ask. Services on {{device}} (localhost) are not reachable from the sandbox while this is off.",
      networkDetailWindows:
        "Off keeps the sandbox fully offline — Windows has no registry allowlist, so npm, pip and cargo installs, private registries, fonts and CDNs need this (or a per-command approve). Risky commands still ask.",
      localServers: "Allow local servers",
      localServersDetail:
        "Lets sandboxed commands run a dev server the agent can open in the browser pane. A server that listens on all interfaces is reachable from your network, like one you start yourself.",
      dockerAccess: "Allow Docker access",
      dockerAccessDetail:
        "Lets sandboxed commands reach the Docker daemon and read the registry auth config. The socket is daemon-level power — off keeps docker commands asking to leave the sandbox.",
      dockerAccessDetailLinux:
        "Lets sandboxed commands use a rootless Docker daemon of your session and read the registry login. A system-wide Docker daemon is reachable from the sandbox with or without this switch (it follows your docker group membership).",
      files: "Project files",
      canChange: "Can be changed",
      readOnly: "Read-only",
      sandboxNoteMacos:
        "A macOS boundary around each command: it can only change files in this project, temporary folders and package caches. “Always” refuses to run a command when the sandbox cannot start.",
      sandboxNoteLinux:
        "A Linux boundary around each command: it can only change files in this project, temporary folders and package caches. “Always” refuses to run a command when the sandbox cannot start.",
      sandboxNoteWindows:
        "A Windows boundary around each command: it can only change files in this project, temporary folders and package caches. “Always” refuses to run a command when the sandbox cannot start."
    },
    writes: {
      title: "File changes",
      subtitle: "When the agent asks before it changes files in this project.",
      ask: "Ask before writes",
      askHelp: "Off keeps autonomy; Risky gates medium+ risk tools; Every write gates all writes.",
      never: "Never",
      risky: "Risky tools",
      every: "Every write"
    },
    deps: {
      title: "Dependencies",
      subtitle: "Guardrails for packages the agent installs in this project.",
      blockScripts: "Block npm install scripts",
      blockScriptsDetail:
        "Packages can run their own code while they install. With this on, installs use --ignore-scripts so nothing runs by surprise."
    },
    mcp: {
      enable: "Use connectors in this project",
      enableDetail: "When off, no connector is started in this project.",
      enableAll: "Use connectors",
      enableAllDetail: "When off, no connector is started in any chat.",
      appNote: "Connectors from Settings also apply here."
    },
    skills: {
      enable: "Use skills in this project",
      enableDetail: "When off, no skill is used in this project.",
      enableAll: "Use skills",
      enableAllDetail: "When off, no skill is used in any chat.",
      appNote: "Skills from Settings also apply here."
    },
    docsync: {
      enable: "Fetch docs for this project's stack",
      enableDetail:
        "Mokun detects the libraries and versions this project uses and downloads their documentation, so the agent looks things up in the right docs instead of guessing from memory."
    },
    ownNote: "This project uses its own setting.",
    useAppSetting: "Use the app setting"
  },
  categories: {
    providers: {
      label: "Providers",
      description: "Accounts, API keys and the models the composer offers."
    },
    context: {
      label: "Context",
      description: "How much of a conversation the model can see at once."
    },
    appearance: {
      label: "Appearance",
      description: "How chats look and how answers appear."
    },
    chats: {
      label: "Chats & attachments",
      description: "Where chats are kept, what a message may carry, and when Mokun tells you."
    },
    activeTools: {
      label: "Active tools",
      description:
        "The tools every chat sends to the model. One you turn off stays reachable: Mokun loads it when a chat needs it."
    },
    webSearch: {
      label: "Web search",
      description: "How Mokun searches and reads the web when a question needs current information."
    },
    shell: {
      label: "Shell & security",
      description: "Shell commands that may run without asking, in every project."
    },
    voice: {
      label: "Voice",
      description: "Voice, speed and microphone for talk mode and read-aloud."
    },
    languageServers: {
      label: "Language servers",
      description: "Give Mokun the same code understanding your editor has."
    },
    dataImport: {
      label: "Import data",
      description:
        "Bring memories, chats and projects over from ChatGPT, Claude and other assistants."
    },
    backup: {
      label: "Backup",
      description: "Back up {{device}}'s Mokun data and share your setup."
    },
    companion: {
      label: "iOS Companion",
      description: "Let the Mokun iPhone app connect to {{device}} over your local network."
    },
    privacy: {
      label: "Privacy",
      description: "What stays on your machine."
    },
    keyboard: {
      label: "Keyboard",
      description: "Default shortcuts. Remapping is not available in the desktop app yet."
    },
    personalization: {
      label: "Personalization",
      description:
        "How Mokun answers, and what it should know about you. This adds to Mokun's own instructions; it never replaces them."
    },
    advanced: {
      label: "Advanced",
      description: "Connection, on-device models, token savings and the settings file."
    },
    skills: {
      label: "Skills",
      description:
        "Ready-made know-how Mokun picks up for a task. Available in every chat; a project can add its own or turn them off."
    },
    connectors: {
      label: "Connectors",
      description:
        "Apps and services Mokun can use, like your calendar, a database or your issue tracker. Available in every chat; a project can add its own or turn them off."
    },
    memory: {
      label: "Memory & search",
      description:
        "What Mokun remembers across your general chats and which documents it can search. Each project keeps its own."
    }
  },
  searchRows: {
    providers: {
      keys: {
        title: "API keys",
        subtitle: "Provider credentials"
      },
      default: {
        title: "Default model",
        subtitle: "Used by every chat"
      },
      custom: {
        title: "Custom endpoint",
        subtitle: "OpenAI-compatible server"
      }
    },
    context: {
      tokens: {
        title: "Context size",
        subtitle: "Prompt window size"
      },
      auto: {
        title: "Match the model automatically",
        subtitle: "Auto-detect context length"
      },
      buffer: {
        title: "Room kept for the answer",
        subtitle: "Safety buffer percent"
      }
    },
    appearance: {
      theme: {
        title: "Theme",
        subtitle: "System, Light, Dark"
      },
      language: {
        title: "Language",
        subtitle: "The language of Mokun’s menus, settings and messages"
      },
      font: {
        title: "Text size"
      },
      tokenCounts: {
        title: "Show token usage"
      },
      reveal: {
        title: "Answers appear",
        subtitle: "Smooth or instant"
      },
      density: {
        title: "Tool steps",
        subtitle: "Tool row density"
      },
      mapLookup: {
        title: "Look up places online",
        subtitle: "Map for places in answers"
      },
      pet: {
        title: "Desk pet",
        subtitle: "Animated coffee cup companion"
      },
      inspector: {
        title: "Inspector",
        subtitle: "Auto, always or hidden"
      }
    },
    chats: {
      folder: {
        title: "Chat folder",
        subtitle: "Where chats are saved"
      },
      imageSize: {
        title: "Largest image"
      },
      notifications: {
        title: "Notifications",
        subtitle: "Off, important or all"
      },
      designEverywhere: {
        title: "Design quality in every chat"
      },
      defaultDesignSystem: {
        title: "Default design system"
      }
    },
    web: {
      engine: {
        title: "Search with",
        subtitle: "Built-in, Exa, DuckDuckGo, Brave, SearXNG"
      },
      brave: {
        title: "Brave Search API key"
      },
      searxng: {
        title: "SearXNG server URL"
      },
      fetch: {
        title: "Open pages",
        subtitle: "Reading pages with JavaScript"
      },
      apiKey: { subtitle: "Exa, Brave" }
    },
    shell: {
      allowlist: {
        title: "Allowed command prefixes",
        subtitle: "Allowlist"
      },
      permissionRules: {
        title: "Permission rules",
        subtitle: "Allow, ask and deny files"
      }
    },
    voice: {
      voice: {
        title: "Voice for answers"
      },
      speed: {
        title: "Speed"
      },
      output: {
        title: "Output device"
      },
      mic: {
        title: "Talk mode microphone"
      },
      terms: {
        title: "Terms for bundled models"
      }
    },
    backup: {
      export: {
        title: "Export Mokun data",
        subtitle: "Zip backup"
      },
      import: {
        title: "Import Mokun data",
        subtitle: "Merge or replace"
      },
      rebuildIndex: { subtitle: "From manifests on disk" }
    },
    companion: {
      enable: {
        title: "iOS Companion",
        subtitle: "QR pairing"
      },
      port: {
        title: "Companion port"
      }
    },
    privacy: {
      local: {
        title: "Local-first privacy",
        subtitle: "Credential store, no cloud account"
      },
      telemetry: {
        title: "Telemetry",
        subtitle: "CodeGraph opted out"
      },
      appManagement: {
        title: "Research browser",
        subtitle: "Chrome / Playwright research browser"
      }
    },
    keyboard: {
      shortcuts: {
        title: "Keyboard shortcuts",
        subtitle: "Default shortcuts"
      },
      hotkey: "Hotkey"
    },
    adv: {
      timeout: {
        title: "Wait for an answer",
        subtitle: "Request timeout"
      },
      retries: {
        title: "Retries after an error",
        subtitle: "Max retries"
      },
      onDeviceModels: {
        title: "Search by meaning",
        subtitle: "On-device search models, semantic recall, reranker"
      },
      caveman: {
        title: "Terse answers",
        subtitle: "Caveman mode, experimental"
      },
      toon: {
        title: "Compact tool data",
        subtitle: "TOON, experimental"
      },
      export: {
        title: "Export settings"
      },
      settingsFile: "Settings file",
      import: {
        title: "Import settings"
      },
      reset: {
        title: "Reset settings to defaults"
      },
      budget: {
        title: "Task budget",
        subtitle: "Token usage, time and cost (list-price estimate) of the last request"
      },
      harness: {
        title: "Harness diagnostics",
        subtitle: "For developers"
      }
    },
    customize: {
      memory: {
        auto: {
          title: "Remember automatically",
          subtitle: "Auto memory extraction"
        },
        chatSpace: {
          title: "Use memory in general chats"
        }
      },
      index: {
        search: {
          title: "Search documents",
          subtitle: "Document index, working folders"
        },
        rerank: {
          title: "Sharper search everywhere",
          subtitle: "On-device reranker"
        }
      },
      subagents: {
        title: "Sub-agents",
        subtitle: "Model, parallel limit"
      },
      security: {
        sandbox: {
          title: "Shell sandbox",
          subtitle: "Auto-approve, network, filesystem"
        },
        writes: {
          title: "Ask before writes",
          subtitle: "Write review"
        },
        hooks: {
          title: "Project hooks"
        },
        skillHooks: {
          title: "Approved skill hooks"
        },
        npm: {
          title: "npm install scripts",
          subtitle: "Supply chain, new dependencies"
        }
      },
      mcp: {
        title: "Connectors"
      },
      skills: {
        title: "Skills"
      },
      docsync: {
        subtitle: "Library docs for the project stack"
      }
    },
    personalization: {
      length: "Brief, balanced or thorough answers",
      tone: "Playful, warm or neutral",
      language: "Follow my language or a fixed one"
    }
  },
  diagnostics: {
    title: "Diagnostics",
    subtitle: "How often the agent harness had to step in during this chat.",
    normalizations: "Normalizations",
    fidelityWarnings: "Fidelity warnings",
    demotions: "Demotions",
    rollbacks: "Rollbacks",
    recoveryEvents: "Recovery events",
    verdicts: "Steer / block / deny",
    disconnected: "Connect to a runtime to see harness counters.",
    forDevelopers: "For developers"
  },
  budget: {
    title: "Task budget",
    subtitle:
      "Tokens and time of the last request as reported by the provider. Costs appear when the provider sends them; hosted endpoints may show a list-price estimate (≈).",
    thisSubmit: "This submit (provider-reported tokens)",
    tokenSplit: "{{total}} ({{prompt}} prompt + {{completion}} completion)",
    turns: "Turns",
    workTime: "Work time",
    underMinute: "< 1 min",
    minutes: "{{minutes}} min",
    empty: "No usage observed yet — this fills in during a generation.",
    incomplete: "Incomplete — some turns have no provider usage",
    thisSession: "This session"
  },
  settingsFile: {
    title: "Settings file",
    unavailable: "Settings are unavailable",
    exportFailed: "Export failed",
    exported: "Settings exported",
    imported: "Settings imported",
    resetFailed: "Reset failed",
    resetDone: "Settings reset to defaults",
    move: "Move settings to another computer",
    moveDetail:
      "API keys are never written to the file. Importing merges the file into your current settings and keeps your saved API keys.",
    export: "Export settings…",
    import: "Import settings…",
    importLabel: "Import settings JSON",
    reset: "Reset settings to defaults",
    resetDetail:
      "Keeps your providers and API keys. Everything else — including allowed commands — goes back to how Mokun ships.",
    resetting: "Resetting…",
    resetButton: "Reset settings to defaults",
    resetConfirmTitle: "Reset Settings?",
    resetConfirmMessage:
      "Restores preferences to defaults. API keys and provider URLs are kept. Role model overrides are cleared.",
    resetConfirmButton: "Reset",
    importConfirmTitle: "Import these settings?",
    importConfirmMessage:
      "The file replaces your allowed shell commands and every other setting it contains. Your saved API keys are kept.",
    importConfirmButton: "Import"
  },
  allowedCommands: {
    title: "Allowed commands",
    updateFailed: "Update failed",
    empty: "No commands allowed",
    emptyDetail: "Every shell command will require approval.",
    listLabel: "Allowed commands",
    remove: "Remove {{command}}",
    removeHint: "Remove {{command}} from allowlist",
    note: "Commands that start with one of these prefixes run without asking; everything else shows an approval dialog. Outside the sandbox, destructive commands (like rm -rf) always ask, even if allowed here; inside it they run and can be undone with Restore checkpoint.",
    addPrefix: "Add a prefix",
    addLabel: "Add allowed command",
    placeholder: "e.g. npm test, git status",
    alwaysNote:
      "Choosing “Always allow” in an approval dialog adds the prefix here. A project can skip approvals entirely under This project."
  },
  appearance: {
    title: "Appearance",
    theme: "Theme",
    language: "Language",
    languageSystem: "System language",
    languageRestart: "Mokun switches to the new language when it restarts.",
    system: "System",
    light: "Light",
    dark: "Dark",
    smooth: "Smooth",
    instant: "Instant",
    compact: "Compact",
    standard: "Standard",
    detailed: "Detailed",
    textSize: "Text size",
    tokenUsage: "Show token usage",
    tokenUsageDetail: "Shows how many tokens a message used, under the composer.",
    reveal: "Answers appear",
    toolSteps: "Tool steps",
    mapLookup: "Look up places online",
    mapLookupDetail:
      "Shows a map for places in answers. Place names are sent to OpenStreetMap (Windows, Linux) or Apple Maps (Mac).",
    pet: "Desk pet",
    petDetail: "A little coffee cup beside the composer that reacts to what the agent is doing."
  },
  backup: {
    title: "Local backup",
    subtitle: "Saves all chats, projects, memories and settings of {{device}} into one file.",
    includeLogs: "Include app logs",
    includeTraces: "Include debug traces",
    row: "Back up and restore",
    unavailable:
      "Backup export and import run in the Mokun desktop app. They are unavailable in this browser preview.",
    exporting: "Exporting backup…",
    exportFailed: "Backup export failed",
    saved: "Backup saved",
    export: "Export Mokun data…",
    merging: "Importing (merge)…",
    mergeFailed: "Import (merge) failed",
    merged: "Backup imported (merge)",
    importMerge: "Import (merge)…",
    replaceTitle: "Import and replace",
    encrypt: "Protect with a password",
    encryptDetail:
      "Encrypts the file and keeps chats exactly as stored. The password cannot be recovered, and without it the backup cannot be opened.",
    plainDetail:
      "The file is not encrypted. Text in chats that looks like a key or token is replaced with a placeholder, so restored chats can differ.",
    password: "Backup password",
    passwordRepeat: "Repeat password",
    passwordMismatch: "The passwords do not match.",
    passwordShort: "Use at least 8 characters.",
    scopeNote:
      "Included: chats, attachments, memories, settings and the workplans of your projects. Not included: API keys, checkpoints (too large) and the knowledge index (rebuilt on demand).",
    importPassword: "Password of this backup",
    importPasswordNeeded:
      "This backup is password protected. Enter its password, then import again.",
    importPasswordWrong: "That password does not open the backup. Check it and import again.",
    plansWaiting:
      "Task plans for project folders that are not on {{device}} yet are kept. They return when you open those folders.",
    replaceDetail:
      "Overwrites matching chats and replaces memories. It is all or nothing: if anything fails, your data stays as it was. Extra local chats are kept.",
    replaceHint:
      "Overwrites matching chats and replaces the memories. If anything fails, nothing changes.",
    replaceLabel: "Import replace",
    replacing: "Importing (replace)…",
    replaceFailed: "Import (replace) failed",
    replaced: "Backup imported (replace)",
    importReplace: "Import (replace)…",
    replaceConfirmTitle: "Replace local Mokun data?",
    replaceConfirmMessage:
      "Overwrites matching chats and replaces memories. All or nothing: if anything fails, your data stays as it was. Extra local chats are kept.",
    replaceConfirmButton: "Replace",
    includeLsp: "Include language server data"
  },
  chatFolder: {
    title: "Chat folder",
    default: "Mokun's default location. Chats are always saved.",
    useDefault: "Use default",
    choose: "Choose…",
    pickerTitle: "Choose a folder for chats"
  },
  defaultDesignSystem: {
    title: "Default design system",
    detail:
      "New designs start from this system's colors and type, and so do plain chats while Design quality in every chat is on. A project or folder system comes first."
  },
  companion: {
    title: "iOS Companion",
    starting: "Starting…",
    running: "Running on port {{port}}",
    notRunning: "Not running",
    firewallWindows:
      "Windows Firewall may ask whether Node.js can accept connections — allow Private networks only, never Public.",
    firewallLinux:
      "If a firewall (ufw, firewalld) is active, allow TCP {{port}} from your LAN or tailnet only.",
    allow: "Allow iOS companion",
    endpointLan: "LAN",
    endpointNetwork: "Network",
    desktopOnly: "Available in the Mokun desktop app.",
    previewNote:
      "The companion listener is started by the Mokun desktop app. It is unavailable in this browser preview.",
    portRange: "Choose a port between 1024 and 65535.",
    network: "Allow connections from other devices",
    networkDetail:
      "Listens on all network interfaces so a phone on your LAN or tailnet can reach it. Off: {{device}} only (127.0.0.1).",
    loopbackNote:
      "Listening on {{device}} only. Turn on “Allow connections from other devices” to pair a phone over your LAN or tailnet.",
    noAddress: "No network address found. Connect to a LAN or tailnet to pair a phone.",
    port: "Port",
    portLabel: "Companion port",
    networkNote:
      "The companion listens on all interfaces. Keep the port reachable only on your trusted network — never port-forward it to the internet. Model & API keys stay on {{device}}.",
    localNote:
      "The companion listens on {{device}} only. Pairing a phone needs “Allow connections from other devices” — then keep the port reachable only on your trusted network. Model & API keys stay on {{device}}.",
    copyAddress: "Copy address ({{label}})",
    qrLabel: "Pairing QR code",
    audit: {
      approved: "approved",
      connected: "connected",
      disconnected: "disconnected",
      lockedOut: "locked out",
      authFailed: "auth failed"
    },
    recent: "Recent connections",
    pairTitle: "Pair your iPhone",
    qrScan: "Scan with the Mokun companion app",
    codeExpiresIn: "The code works once and expires in {{time}}.",
    codeExpired: "The code has expired. Create a new one to pair a phone.",
    newCode: "New code",
    copyLink: "Copy pairing link",
    recentDetail: "Which phone connected, and which one approved an ask.",
    devices: {
      title: "Paired devices",
      detail: "Revoking a phone disconnects it at once; it must pair again with a new code.",
      none: "No phone is paired yet.",
      lastSeen: "Last seen {{when}}",
      neverConnected: "Never connected",
      revoke: "Revoke",
      revokeAll: "Revoke all devices",
      revokeAllHint: "Every paired phone is disconnected and must pair again."
    },
    codeChats: "Allow code chats from the iPhone",
    codeChatsDetail:
      "Your iPhone can open, continue and start code chats in your repositories. When it asks, Mokun starts that project on {{device}}."
  },
  projectGroup: {
    group: "This project · {{project}}",
    scopeAll: "All projects",
    scopeAllHelp: "In every project.",
    scopeThis: "This project",
    appliesTo: "Applies to",
    empty: "Open a project to see its settings.",
    place: "This project › {{pane}}",
    scopeProject: "Only for {{project}}.",
    scopeOpen: "Only for the open project.",
    subtitle: "{{subtitle}}. {{scope}}"
  },
  generic: {
    loading: "Loading settings…",
    unavailable: "Settings are unavailable",
    noRecord: "The runtime did not return the settings record."
  },
  importedHooks: {
    noteUntrusted:
      "Not approved — these imported hooks do not run. Review the commands, then approve them.",
    noteChanged:
      "Changed since you approved them — imported hooks are off. Review the commands, then approve.",
    approved: "Approved",
    changed: "Changed",
    notApproved: "Not approved",
    nothing: "Nothing to approve",
    title: "Imported from Claude Code",
    jsonLabel: "Imported hooks JSON (read-only)",
    approveHint: "Allow exactly these commands to run in this project",
    approving: "Approving",
    approve: "Approve imported hooks",
    note: "Read from Claude Code settings and translated to Mokun tool names. Edit them in those files; Mokun never writes them. Any change turns them off until you approve again."
  },
  index: {
    loadError: "The index status is not available — connect to the Mokun runtime.",
    title: "Indexed folders",
    searchOffTitle: "Document search is off",
    searchOffText:
      "Turn on Search documents above to index this project's documents and the working folders of your chats.",
    nothingTitle: "Nothing indexed yet",
    nothingText:
      "Mokun can search your documents and quote them in answers: PDFs, Word, Excel, slides and notes. Choose a working folder in a chat or add documents to a project. Mokun indexes them in the background, and everything stays on {{device}}.",
    loading: "Loading the index status",
    resume: "Resume",
    pause: "Pause",
    progress: "Indexing progress",
    searchable: "Searchable",
    unreadable_one: "{{count}} file could not be read",
    unreadable_other: "{{count}} files could not be read",
    notIndexed: "Not indexed yet",
    openFile: "Open {{file}}",
    andMore_one: "and {{count}} more",
    andMore_other: "and {{count}} more",
    searchOffTextAll: "Turn on Search documents above to index the working folders of your chats."
  },
  lsp: {
    title: "Language servers",
    installed: "Installed",
    installFailed: "Install failed",
    whatIsThis: "What is this?",
    whereFrom: "Where it comes from",
    whereFromBody:
      "If your project has its own server in node_modules, Mokun uses that one — its version matches your project. Otherwise Mokun uses the copy it installed for you. Nothing is installed globally, and nothing is bundled into the app, so a server is never stale or in conflict with your toolchain.",
    explainer:
      "A language server is a background program that actually understands a language — the same thing that powers “Go to definition” in VS Code. With one installed, Mokun finds every real caller of a function instead of guessing from text search, and sees type errors right after an edit. Optional — without one Mokun falls back to text search and tells you it did. You only need the languages you actually write.",
    ready: "Ready",
    installing: "Installing…",
    install: "Install",
    copied: "Copied to clipboard: {{command}}",
    copyCommand: "Copy command",
    docs: "{{server}} docs",
    checking: "Checking…",
    empty: "No language servers configured.",
    usedHere: "used in this project",
    diagnosticsOnly: "diagnostics only",
    source: {
      project: "Project",
      managed: "Installed by Mokun",
      path: "System"
    },
    detailOrigin: "{{types}} · {{origin}}",
    detailNotInstalled: "{{types}} · not installed",
    detailToolchain: "{{types}} · ships with its toolchain: {{command}}",
    seeDocs: "see docs",
    infoWhatTitle: "What it is",
    infoWhat:
      'A small background program that understands one programming language — the same component behind "Go to definition" and red error underlines in VS Code. It speaks a standard protocol (LSP), so Mokun can start any of them.',
    infoWhyTitle: "Why Mokun wants one",
    infoWhy:
      "Text search matches letters; a language server matches meaning. If two classes both have a method called handleClick, grep finds both and cannot tell you which one is called where. The server resolves the real binding, so Mokun finds every caller before it renames or deletes something — and reports type errors immediately after an edit instead of at the next build.",
    infoNoneTitle: "If you install nothing",
    infoNone:
      "Mokun still works. It falls back to text search and says so in the tool result rather than pretending a symbol has no callers."
  },
  model: {
    title: "Model",
    subtitle: "Active model for new generations.",
    none: "No models available",
    filter: "Filter models",
    search: "Search models…",
    noMatch: "No matching models",
    inChat: "In chat",
    switching: "Switching…"
  },
  activeTools: {
    sentWithEveryChat: "Sent with every chat",
    tokensOfTotal: "{{on}} of {{all}}",
    thousandsOfTokens: "{{value}}k tokens",
    tokens_one: "{{count}} token",
    tokens_other: "{{count}} tokens",
    loading: "Loading tools…",
    groups: {
      files: "Files",
      web: "Web",
      artifacts: "Pages & whiteboards",
      word: "Word",
      spreadsheets: "Excel",
      presentations: "PowerPoint",
      officeEdits: "Edit Office files",
      analysis: "Data analysis",
      tasks: "Tasks",
      code: "Shell & checks",
      integrations: "Connectors",
      whiteboards: "Whiteboards",
      browser: "Browser control"
    }
  },
  officePack: {
    checking: "Checking…",
    install: "Install…",
    confirmLabel: "Install the Office rendering pack?",
    confirmText:
      "LibreOffice {{version}} — {{cost}}. It stays in Mokun's own folder and can be removed here.",
    download: "Download and install"
  },
  sandbox: {
    windows: "Windows sandbox",
    os: "OS sandbox",
    setupFailed: "Setup failed: {{error}}",
    cancelled: "Setup was cancelled at the administrator prompt.",
    active: "{{helper}} is active on {{device}} — commands in every project run inside it.",
    requiredNotReady:
      "{{helper}} is not ready on {{device}} — local commands are refused in every project until it is.",
    notReady: "{{helper}} is not ready — commands run without the sandbox.",
    settingUp: "Setting up…",
    setUp: "Set up sandbox",
    loopbackClosed: "Commands cannot reach servers running on this computer.",
    allowLocalServers: "Allow local servers",
    checking: "Checking…",
    recheck: "Recheck"
  },
  permissions: {
    addLabel: "Add permission rule",
    kind: "Kind",
    kindLabel: "Rule kind",
    decisionRule: {
      deny: "Deny rule",
      ask: "Ask rule",
      allow: "Allow rule"
    },
    decisionRules: {
      deny: "Deny rules",
      ask: "Ask rules",
      allow: "Allow rules"
    },
    settingsFile: "Settings file",
    writeTo: "Write to {{path}}",
    ruleLabel: "Permission rule",
    rulePlaceholder: "Rule (e.g. Bash(npm test:*), Read(./secrets/**), mcp__github)",
    removeRule: "Remove rule {{rule}}",
    readOnlyRule: "Read-only rule",
    readOnlyHint: "Read-only — this layer is not edited from Settings",
    notLoaded: "Not loaded",
    noRules: "No rules",
    ruleCount_one: "{{count}} rule",
    ruleCount_other: "{{count}} rules",
    title: "Permission rules",
    subtitle:
      "Allow, ask and deny rules from Mokun's permission files and Claude Code settings. Deny wins over ask, ask wins over allow — the order of the rules does not matter.",
    note: "Rules of your user file and this project's local file are edited here. Managed, shared project and Claude Code files are read-only — edit them by hand. Only user or managed settings may grant access: allow rules and the default mode in project, local or imported files are ignored.",
    defaultMode: "Default mode",
    files: "Files",
    filesLabel: "Permission files",
    present: "Exists",
    notPresent: "Not present",
    rules: "Rules",
    empty:
      "No permission rules. Approvals follow the session's approval mode and the allowed commands above.",
    addRule: "Add rule",
    ignoredTitle: "Ignored allow rules ({{count}})",
    ignoredSubtitle:
      "Found in project or imported files. Only user or managed settings may grant, so these have no effect.",
    ignoredLabel: "Ignored allow rules"
  },
  privacy: {
    onDevice: "On this device",
    localFirst: "Local-first",
    localFirstDetail:
      "Chats, memories and project files stay on {{device}}. Provider API keys are stored in {{store}}, not in project JSON.",
    noAccount: "No Mokun cloud account required",
    providersOnly: "Cloud LLM providers only receive what you send in that chat",
    noReporting: "No usage reporting",
    noReportingDetail:
      "The code index (CodeGraph) runs with its usage reporting turned off. Token and progress numbers in the app are computed on this device and never sent anywhere.",
    webPages: "Web pages",
    browser: "Bundled browser",
    browserDetail: "To read web pages, Mokun uses its own bundled browser — not your Chrome.",
    perProject: "Per project",
    perProjectSubtitle: "What Mokun remembers is decided per project.",
    memory: "Memory",
    memoryDetail: "Lasting facts and preferences across chats.",
    memoryButton: "Memory for this project…"
  },
  hooks: {
    noteUntrusted:
      "Not approved — these hooks do not run. Review the commands, then Save to approve them.",
    noteChanged:
      "Changed since you approved it — hooks are off. Review the commands, then Save to approve.",
    savedApproved: "Hooks saved and approved.",
    saved: "Hooks saved.",
    importedApproved: "Imported hooks approved.",
    title: "Project hooks",
    subtitle:
      "Commands that run automatically at points in the agent's work (for example before a commit). Stored in this project's .mokun/hooks.json.",
    saving: "Saving",
    save: "Save",
    jsonLabel: "Project hooks JSON",
    insertTemplate: "Insert template",
    note: "Supported events: SessionStart, UserPromptSubmit, PreToolUse, PostToolUse, PostToolUseFailure, PostToolBatch, Stop. Tool events support matcher values like shell_exec, workspace_write, or shell_exec|shell_start. Exit code 2 blocks; stdout JSON can return decision/block or additionalContext. Hooks run shell commands with your full environment, so a hooks file from a cloned repo or an agent edit stays off until you save it here."
  },
  projectIndex: {
    rebuilt_one: "Project index rebuilt ({{count}} project)",
    rebuilt_other: "Project index rebuilt ({{count}} projects)",
    failed: "Rebuild failed",
    title: "Project index",
    rebuild: "Rebuild index",
    detail:
      "Only needed if projects are missing from the list — rebuilds it from the project folders on disk.",
    hint: "Scan the Projects folder and rebuild index.json from manifests on disk",
    rebuilding: "Rebuilding…"
  },
  rolePicker: {
    modelRequired: "{{provider}} · model required",
    withModel: "{{provider}} · {{model}}",
    defaultModel: "default model",
    sameAsChat: "Same as chat",
    hint: "Checking models in Providers fills this list.",
    manage: "Manage models…",
    unchecked: "{{provider}} · not checked in Providers",
    defaultProvider: "Default provider",
    model: "Model",
    helpersUse: "Sub-agents will use: {{model}}",
    helperModel: "Sub-agent model"
  },
  field: {
    sandboxEnforced: "Enforced by the desktop app — the sandbox floor is non-downgradable.",
    sandboxEnforcedHelp: "OS sandbox is enforced (require) in the desktop app",
    secretDesktopOnly: "Saved in the OS credential store by the desktop app."
  },
  view: {
    searchLabel: "Search settings",
    search: "Search",
    clearSearch: "Clear search",
    noMatching: "No matching settings",
    matching_one: "{{count}} matching setting",
    matching_other: "{{count}} matching settings",
    showingFirst: "Showing first {{shown}} of {{total}} matches",
    matches: "Matches",
    settings: "Settings",
    category: "Settings category",
    results: "Search results",
    open: "Open {{category}}",
    noMatches: "Try another keyword — search covers setting names and categories.",
    noMatchesTitle: "No matches"
  },
  share: {
    checkFailed: "Export check failed",
    exportFailed: "Export failed",
    exported: "Setup exported",
    previewFailed: "Preview failed",
    notSetupFile: "Not a Mokun setup file",
    title: "Share setup",
    row: "Skills, commands, sub-agents and connectors",
    rowDetail:
      "Pass them to someone else — without your keys. Secrets are checked before the file is written: connector keys and tokens never travel, anything else that looks secret is up to you. Imported hooks and connectors stay off until you approve them.",
    export: "Export setup…",
    import: "Import setup…",
    working: "Working…",
    exportGroup: "Export setup",
    skill: "Skill · {{name}}",
    command: "Command · /{{name}}",
    agent: "Automation · {{name}}",
    mcpServer: "Connector · {{name}}",
    hooks_one: "Hooks · {{count}} command",
    hooks_other: "Hooks · {{count}} commands",
    hooksHelp: "The receiver has to approve them before they run.",
    leftOut: "Left out: {{message}}",
    decisionFor: "Decision for {{location}}",
    leaveOut: "Leave it out",
    leaveOutTitle: "Leave out",
    include: "Put it in as it is",
    includeTitle: "Include",
    decide_one: "Decide {{count}} finding",
    decide_other: "Decide {{count}} findings",
    exportButton: "Export…",
    importGroup: "Import setup",
    item: "{{kind}} · {{name}} — {{status}}",
    status: {
      unchanged: "already here",
      conflict: "differs from yours",
      new: "new"
    },
    replaceMine: "Replace my version",
    importButton: "Import"
  },
  inspector: {
    title: "Inspector",
    subtitle: "When the right inspector is shown. Auto follows the window width.",
    label: "Inspector visibility",
    auto: "Auto",
    shown: "Always show",
    hidden: "Always hide"
  },
  skillHooks: {
    revoked: 'Approval for "{{skill}}" revoked — its hooks are off until you allow them again.',
    notApproved: '"{{skill}}" was not approved.',
    title: "Approved skill hooks",
    subtitle: "Skill packages whose hook commands you allowed in this project.",
    count_one: "{{count}} approval",
    count_other: "{{count}} approvals",
    note: "Approval pins one exact package version; any change to the package asks again. Revoking turns the skill's hooks off at once, and Mokun asks again the next time the skill is activated.",
    empty: "No skill hooks approved. Mokun asks before a skill's hooks run for the first time.",
    listLabel: "Approved skill hooks",
    noPath: "Package path not recorded",
    revokeLabel: "Revoke {{skill}}",
    revoking: "Revoking…",
    revoke: "Revoke",
    revokeConfirmTitle: "Revoke hooks for {{skill}}?",
    revokeConfirmMessage:
      "Its hook commands stop running in this project. Mokun asks again the next time the skill is active."
  },
  voice: {
    speechOutput: "Speech output",
    voice: "Voice for answers",
    voicesFailed: "The voices could not be loaded.",
    notInstalled: "Not installed",
    speed: "Speed",
    preview: "Preview",
    playSample: "Play sample",
    sample: "This is how Mokun sounds.",
    output: "Output",
    systemDefault: "System default",
    talkMode: "Talk mode",
    microphone: "Microphone",
    terms: "Terms for bundled models",
    read: "Read",
    audioDevices: "Audio devices",
    refresh: "Refresh"
  },
  jsonBackup: {
    notObject: "Settings file must be a JSON object"
  },
  sharedMemoryHeading: "Memory",
  sharedSearchHeading: "Search",
  sharedMemoryCodeNote: "A code project keeps its own memory.",
  sharedOpenProjectMemory: "Open project memory",
  welcome: {
    title: "Welcome",
    replay: "Show welcome again",
    onboarding: "Onboarding",
    replayDetail: "Replays the first-launch tour. Changes no settings.",
    show: "Show"
  }
} as const;

export const settings: SectionCatalogs<typeof en> = {
  en,
  de: {
    common: {
      off: "Aus",
      on: "Ein",
      always: "Immer",
      loading: "Wird geladen…",
      add: "Hinzufügen",
      remove: "Entfernen",
      cancel: "Abbrechen",
      dangerZone: "Gefahrenzone",
      increase: "{{label}} erhöhen",
      decrease: "{{label}} verringern",
      infoSection: "{{title}}: {{body}}"
    },
    schema: {
      search: {
        label: "Suchen mit",
        builtin: "Integrierte Mehrfachsuche"
      },
      context: {
        title: "Kontext",
        autoDetect: "Automatisch ans Modell anpassen",
        autoDetectHelp:
          "Nutzt die Kontextgröße, die der Server für das aktive Modell meldet. Schalte es aus, um unten ein festes Limit festzulegen.",
        size: "Kontextgröße",
        buffer: "Reserve für die Antwort",
        noteSummarize:
          "Nähert sich ein Chat dem Limit, werden ältere Nachrichten zusammengefasst, damit der Chat weitergehen kann.",
        noteComposer: "Das Modell und seine Denkstufe wählst du im Eingabefeld."
      },
      chats: {
        title: "Chats & Anhänge",
        noteRestart: "Ein neuer Ordner wird nach einem Neustart von Mokun verwendet.",
        largestImage: "Größtes Bild",
        noteScale: "Größere Bilder werden verkleinert, bevor sie ans Modell gehen.",
        notifications: "Mitteilungen",
        notificationsHelp:
          "Wichtig: Ein Chat braucht dich, oder ein Lauf ist fehlgeschlagen oder wurde vorzeitig gestoppt. Alle: auch wenn eine Antwort fertig ist.",
        important: "Wichtig",
        all: "Alle",
        designEverywhere: "Design-Qualität in jedem Chat",
        designEverywhereDetail:
          "Präsentationen, Dokumente und Seiten aus einem Chat mit einem Cloud-Modell folgen den Vorgaben des Design-Tabs. Lokale Modelle behalten die schlankere Anleitung – gemessen genauso gut und schneller.",
        loginItem: "Mokun beim Anmelden öffnen",
        loginItemDetail: "Hält Automationen mit Zeitplan im Infobereich am Laufen"
      },
      office: {
        title: "Office-Darstellung",
        subtitle:
          "Optional: LibreOffice für Vorschauen von Word, Excel und PowerPoint sowie alte .doc/.xls/.ppt-Dateien. Wird nur auf deinen Wunsch geladen."
      },
      web: {
        title: "Websuche",
        noteBuiltin:
          "Fragt mehrere Suchmaschinen gleichzeitig auf {{device}} ab und sortiert die Ergebnisse gemeinsam. Kein Konto und kein Schlüssel nötig.",
        noteExa:
          "Exa findet Seiten nach Bedeutung statt nach Stichwörtern. Funktioniert ohne Schlüssel.",
        apiKey: "API-Schlüssel",
        optional: "Optional",
        braveKeyPlaceholder: "Brave-Search-API-Schlüssel",
        serverUrl: "Server-URL",
        noteDuckDuckGo:
          "Ohne Schlüssel. Schlägt sie fehl, weicht Mokun automatisch auf eine andere Suchmaschine aus."
      },
      reading: {
        title: "Seiten lesen",
        subtitle:
          "Manche Seiten zeigen ihren Inhalt erst, nachdem JavaScript gelaufen ist. Mokun lädt Seiten zuerst schnell und öffnet sie nur bei Bedarf in einem Browser.",
        openPages: "Seiten öffnen",
        auto: "Automatisch (empfohlen)",
        alwaysBuiltin: "Immer im integrierten Browser",
        builtinWhenNeeded: "Integrierter Browser bei Bedarf",
        crawl4ai: "Crawl4AI bei Bedarf",
        never: "Nie JavaScript ausführen"
      },
      browserPane: {
        title: "Browser-Bereich",
        developerMode: "Entwicklermodus",
        developerModeDetail:
          "Lässt den Agenten die Konsole und das Netzwerkprotokoll des Browser-Bereichs lesen und JavaScript auf der Seite ausführen. JavaScript auf anderen Websites fragt vorher bei dir nach; auf deinen eigenen lokalen Seiten und auf immer erlaubten Websites läuft es direkt.",
        searchEngine: "Suchmaschine",
        searchEngineHelp:
          "Damit sucht die Adressleiste, wenn du etwas eingibst, das keine Adresse ist.",
        searchEngineCustom: "Eigene URL",
        searchUrl: "Such-URL",
        searchUrlNote: "Setze %s dort ein, wo die Suchbegriffe stehen sollen."
      },
      connection: {
        title: "Verbindung",
        subtitle:
          "Wie lange Mokun auf den Modellanbieter wartet und wie oft es nach einem Fehler erneut versucht.",
        timeout: "Auf eine Antwort warten bis zu",
        retries: "Wiederholungen nach einem Fehler"
      },
      onDevice: {
        title: "Lokale Suchmodelle",
        subtitle:
          "Kleine Modelle auf {{device}}, die nach Bedeutung suchen. Gilt für alle Projekte.",
        semantic: "Nach Bedeutung suchen",
        semanticDetail:
          "Findet Erinnerungen und Dokumentpassagen mit derselben Bedeutung, nicht nur mit gleichen Wörtern, und prüft Suchen in Arbeitsordnern zusätzlich nach. Schalte es aus, um bis zu etwa 3 GB Arbeitsspeicher zu sparen; die Suche vergleicht dann nur noch Wörter."
      },
      saveTokens: {
        title: "Tokens sparen",
        subtitle:
          "Experimentell. Beide machen Chats bei kleinen Kontextfenstern günstiger und schneller, auf Kosten der Lesbarkeit.",
        terse: "Knappe Antworten",
        terseInfo: "Knappe Antworten (Höhlenmensch-Modus)",
        lite: "Leicht",
        liteBody: "Lässt Füllwörter und Höflichkeiten weg.",
        full: "Normal",
        fullBody: "Kurze Sätze, nur das Wesentliche.",
        ultra: "Ultra",
        ultraBody: "Telegrammstil – so wenige Wörter wie möglich.",
        compact: "Kompakte Tool-Daten",
        compactInfo: "Kompakte Tool-Daten (TOON)",
        whatItDoes: "Was es bewirkt",
        compactBody:
          "Tool-Ergebnisse, die wie Tabellen aussehen, gehen in einem kompakten Textformat statt als JSON ans Modell – das braucht weniger Tokens.",
        separator: "Spaltentrenner",
        comma: "Komma",
        tab: "Tab",
        pipe: "Senkrechter Strich"
      }
    },
    project: {
      memory: {
        chatSpace: "Erinnerungen in allgemeinen Chats nutzen",
        chatSpaceDetail:
          "Mokun merkt sich dauerhafte Fakten und Vorlieben aus deinen allgemeinen Chats, getrennt von Projekten. Inkognito-Chats tragen nie etwas dazu bei.",
        auto: "Automatisch merken",
        autoDetail:
          "Nach einem Chat speichert Mokun dauerhafte Fakten und Vorlieben – deinen Stack, Namensregeln, Entscheidungen –, damit du sie nicht wiederholen musst."
      },
      index: {
        search: "Dokumente durchsuchen",
        searchDetail:
          "Indexiert die Dokumente dieses Projekts und den Arbeitsordner jedes Chats, damit Antworten darin nachschlagen und daraus zitieren können.",
        rerank: "Überall genauer suchen",
        rerankDetail:
          "Suchen im Arbeitsordner eines Chats werden von einem Reranker auf {{device}} gegengeprüft, wenn er rechtzeitig antwortet. Schalte dies ein, um das bei jeder Suche zu tun. Kostet 2–3 s pro Suche und etwa 3 GB Arbeitsspeicher, solange er läuft.",
        semanticOff:
          "Die Suche nach Bedeutung ist auf {{device}} aus. Die Suche vergleicht daher nur Wörter, und nichts wird neu gewichtet.",
        openSettings: "Einstellungen öffnen",
        searchDetailAll:
          "Indexiert den Arbeitsordner jedes Chats, damit Antworten darin nachschlagen und daraus zitieren können."
      },
      subAgents: {
        title: "Sub-Agenten",
        enable: "Agent darf Sub-Agenten starten",
        enableDetail:
          "Sub-Agenten erkunden die Codebasis, recherchieren eine Frage oder arbeiten parallel an einzelnen Teilen, jeweils in eigenem Kontext; ihre Berichte kommen als Zusammenfassung zurück. Wenn aus, erledigt der Agent alles selbst im Haupt-Chat.",
        modelTitle: "Sub-Agent-Modell",
        modelSubtitle:
          "Sub-Agenten können ein anderes Modell als der Haupt-Chat nutzen – ein kleineres, schnelleres hält sie oft flott und günstig. Zur Wahl stehen die in den Anbietern angehakten Modelle, dieselbe Liste wie im Eingabefeld.",
        parallelTitle: "Parallele Arbeit",
        parallelSubtitle:
          "Wie viele Sub-Agenten gleichzeitig laufen dürfen. Mehr sind schneller fertig, belasten aber deinen Computer oder Anbieter stärker; weitere Sub-Agenten warten in der Schlange.",
        atOnce: "Sub-Agenten gleichzeitig",
        parallelNote:
          "Sub-Agenten auf demselben lokalen Server wie das Hauptmodell bremsen es aus, sofern der Server nicht mehrere Anfragen gleichzeitig bedient (llama.cpp --parallel 2 oder mehr). Ein eigener Anbieter oder ein entferntes Modell vermeidet das."
      },
      shell: {
        title: "Shell-Befehle",
        subtitle: "Was Befehle, die der Agent in diesem Projekt ausführt, von sich aus tun dürfen.",
        autoApprove: "Jeden Befehl ohne Nachfrage ausführen",
        autoApproveDetail:
          "Praktisch für vertrauenswürdige Projekte, aber der Agent kann dann alles ausführen – auch Dateien löschen. Lass es aus, um Befehle freizugeben, oder erlaube sichere unter „Alle Projekte“.",
        sandbox: "Sandbox",
        whenAvailable: "Wenn verfügbar",
        network: "Internetzugriff erlauben",
        networkDetail:
          "Aus hält die Sandbox außerhalb der eingebauten Registry-Liste offline – private npm-Registries, Fonts, CDNs und brew brauchen das (oder eine Freigabe pro Befehl). npm-, pip- und cargo-Installationen funktionieren bereits; riskante Befehle fragen weiterhin. Dienste auf {{device}} (localhost) bleiben erreichbar, auch Datenbanken und HTTP-Proxys – außer SOCKS-/Tor-Proxys, dem Docker-TCP-Port (solange der Docker-Zugriff aus ist) und den Ports dieser App und deiner konfigurierten Modellserver.",
        networkDetailLinux:
          "Aus hält die Sandbox außerhalb der eingebauten Registry-Liste offline – private npm-Registries, Fonts, CDNs und brew brauchen das (oder eine Freigabe pro Befehl). npm-, pip- und cargo-Installationen funktionieren bereits; riskante Befehle fragen weiterhin. Dienste auf {{device}} (localhost) sind aus der Sandbox nicht erreichbar, solange das aus ist.",
        networkDetailWindows:
          "Aus hält die Sandbox komplett offline – unter Windows gibt es keine Registry-Liste, daher brauchen npm-, pip- und cargo-Installationen, private Registries, Fonts und CDNs das (oder eine Freigabe pro Befehl). Riskante Befehle fragen weiterhin.",
        localServers: "Lokale Server erlauben",
        localServersDetail:
          "Erlaubt Befehlen in der Sandbox, einen Dev-Server zu starten, den der Agent im Browser-Bereich öffnen kann. Ein Server, der auf allen Schnittstellen lauscht, ist aus deinem Netzwerk erreichbar – wie einer, den du selbst startest.",
        dockerAccess: "Docker-Zugriff erlauben",
        dockerAccessDetail:
          "Lässt Befehle in der Sandbox den Docker-Daemon erreichen und die Registry-Auth-Konfiguration lesen. Der Socket ist Daemon-Vollzugriff – ist der Schalter aus, fragt Mokun bei Docker-Befehlen weiterhin nach, bevor sie die Sandbox verlassen.",
        dockerAccessDetailLinux:
          "Lässt Befehle in der Sandbox einen rootlosen Docker-Daemon deiner Sitzung nutzen und die Registry-Anmeldung lesen. Ein systemweiter Docker-Daemon ist aus der Sandbox mit oder ohne diesen Schalter erreichbar (je nach Mitgliedschaft in der docker-Gruppe).",
        files: "Projektdateien",
        canChange: "Änderbar",
        readOnly: "Schreibgeschützt",
        sandboxNoteMacos:
          "Eine macOS-Grenze um jeden Befehl: Er kann nur Dateien in diesem Projekt, in temporären Ordnern und in Paket-Caches ändern. „Immer“ verweigert einen Befehl, wenn die Sandbox nicht starten kann.",
        sandboxNoteLinux:
          "Eine Linux-Grenze um jeden Befehl: Er kann nur Dateien in diesem Projekt, in temporären Ordnern und in Paket-Caches ändern. „Immer“ verweigert einen Befehl, wenn die Sandbox nicht starten kann.",
        sandboxNoteWindows:
          "Eine Windows-Grenze um jeden Befehl: Er kann nur Dateien in diesem Projekt, in temporären Ordnern und in Paket-Caches ändern. „Immer“ verweigert einen Befehl, wenn die Sandbox nicht starten kann."
      },
      writes: {
        title: "Dateiänderungen",
        subtitle: "Wann der Agent fragt, bevor er Dateien in diesem Projekt ändert.",
        ask: "Vor dem Schreiben fragen",
        askHelp:
          "„Nie“: Der Agent entscheidet allein. „Riskante Tools“: Rückfrage ab mittlerem Risiko. „Jeder Schreibvorgang“: Rückfrage bei jedem Schreibzugriff.",
        never: "Nie",
        risky: "Riskante Tools",
        every: "Jeder Schreibvorgang"
      },
      deps: {
        title: "Abhängigkeiten",
        subtitle: "Leitplanken für Pakete, die der Agent in diesem Projekt installiert.",
        blockScripts: "npm-Installationsskripte blockieren",
        blockScriptsDetail:
          "Pakete können beim Installieren eigenen Code ausführen. Ist dies an, nutzen Installationen --ignore-scripts, damit nichts überraschend läuft."
      },
      mcp: {
        enable: "Connectors in diesem Projekt nutzen",
        enableDetail: "Wenn aus, wird in diesem Projekt kein Connector gestartet.",
        enableAll: "Connectors nutzen",
        enableAllDetail: "Wenn aus, wird in keinem Chat ein Connector gestartet.",
        appNote: "Connectors aus den Einstellungen gelten auch hier."
      },
      skills: {
        enable: "Skills in diesem Projekt nutzen",
        enableDetail: "Wenn aus, wird in diesem Projekt kein Skill verwendet.",
        enableAll: "Skills nutzen",
        enableAllDetail: "Wenn aus, wird in keinem Chat ein Skill verwendet.",
        appNote: "Skills aus den Einstellungen gelten auch hier."
      },
      docsync: {
        enable: "Docs für den Stack dieses Projekts abrufen",
        enableDetail:
          "Mokun erkennt die Bibliotheken und Versionen dieses Projekts und lädt ihre Dokumentation herunter, damit der Agent in der richtigen Doku nachschlägt, statt aus dem Gedächtnis zu raten."
      },
      ownNote: "Dieses Projekt nutzt eine eigene Einstellung.",
      useAppSetting: "App-Einstellung verwenden"
    },
    categories: {
      providers: {
        label: "Anbieter",
        description: "Konten, API-Schlüssel und die Modelle, die das Eingabefeld anbietet."
      },
      context: {
        label: "Kontext",
        description: "Wie viel von einem Chat das Modell auf einmal sehen kann."
      },
      appearance: {
        label: "Erscheinungsbild",
        description: "Wie Chats aussehen und wie Antworten erscheinen."
      },
      chats: {
        label: "Chats & Anhänge",
        description:
          "Wo Chats liegen, was eine Nachricht mitbringen darf und wann Mokun dir Bescheid gibt."
      },
      activeTools: {
        label: "Aktive Tools",
        description:
          "Die Tools, die jeder Chat an das Modell schickt. Ein ausgeschaltetes Tool bleibt erreichbar: Mokun lädt es, wenn ein Chat es braucht."
      },
      webSearch: {
        label: "Websuche",
        description:
          "Wie Mokun im Web sucht und liest, wenn eine Frage aktuelle Informationen braucht."
      },
      shell: {
        label: "Shell & Sicherheit",
        description: "Shell-Befehle, die in jedem Projekt ohne Nachfrage laufen dürfen."
      },
      voice: {
        label: "Sprachfunktionen",
        description: "Stimme, Tempo und Mikrofon für Sprachmodus und Vorlesen."
      },
      languageServers: {
        label: "Language Server",
        description: "Gib Mokun dasselbe Codeverständnis wie deinem Editor."
      },
      dataImport: {
        label: "Daten importieren",
        description:
          "Hol Erinnerungen, Chats und Projekte aus ChatGPT, Claude und anderen Assistenten zu Mokun."
      },
      backup: {
        label: "Backup",
        description: "Sichere die Mokun-Daten von {{device}} und teile dein Setup."
      },
      companion: {
        label: "iOS-Begleit-App",
        description:
          "Lass die Mokun-App fürs iPhone über dein lokales Netzwerk mit {{device}} verbinden."
      },
      privacy: {
        label: "Datenschutz",
        description: "Was auf deinem Gerät bleibt."
      },
      keyboard: {
        label: "Tastatur",
        description: "Standard-Tastenkürzel. Neu belegen geht in der Desktop-App noch nicht."
      },
      personalization: {
        label: "Personalisierung",
        description:
          "Wie Mokun antwortet und was es über dich wissen soll. Das ergänzt Mokuns eigene Anweisungen und ersetzt sie nie."
      },
      advanced: {
        label: "Erweitert",
        description: "Verbindung, lokale Modelle, Token sparen und die Einstellungsdatei."
      },
      skills: {
        label: "Skills",
        description:
          "Fertiges Know-how, das Mokun für eine Aufgabe aufgreift. In jedem Chat verfügbar; ein Projekt kann eigene ergänzen oder sie abschalten."
      },
      connectors: {
        label: "Connectors",
        description:
          "Apps und Dienste, die Mokun nutzen kann, etwa dein Kalender, eine Datenbank oder dein Issue-Tracker. In jedem Chat verfügbar; ein Projekt kann eigene ergänzen oder sie abschalten."
      },
      memory: {
        label: "Erinnerungen & Suche",
        description:
          "Was sich Mokun über deine allgemeinen Chats hinweg merkt und welche Dokumente es durchsuchen kann. Jedes Projekt hat seine eigenen."
      }
    },
    searchRows: {
      providers: {
        keys: {
          title: "API-Schlüssel",
          subtitle: "Anbieter-Zugangsdaten"
        },
        default: {
          title: "Standardmodell",
          subtitle: "Gilt für jeden Chat"
        },
        custom: {
          title: "Eigener Endpunkt",
          subtitle: "OpenAI-kompatibler Server"
        }
      },
      context: {
        tokens: {
          title: "Kontextgröße",
          subtitle: "Größe des Prompt-Fensters"
        },
        auto: {
          title: "Automatisch ans Modell anpassen",
          subtitle: "Kontextlänge automatisch erkennen"
        },
        buffer: {
          title: "Reserve für die Antwort",
          subtitle: "Sicherheitspuffer in Prozent"
        }
      },
      appearance: {
        theme: {
          title: "Farbschema",
          subtitle: "System, Hell, Dunkel"
        },
        language: {
          title: "Sprache",
          subtitle: "Die Sprache von Mokuns Menüs, Einstellungen und Meldungen"
        },
        font: {
          title: "Textgröße"
        },
        tokenCounts: {
          title: "Token-Verbrauch anzeigen"
        },
        reveal: {
          title: "Antworten erscheinen",
          subtitle: "Fließend oder sofort"
        },
        density: {
          title: "Tool-Schritte",
          subtitle: "Dichte der Tool-Zeilen"
        },
        mapLookup: {
          title: "Orte online nachschlagen",
          subtitle: "Karte für Orte in Antworten"
        },
        pet: {
          title: "Schreibtisch-Haustier",
          subtitle: "Animierte Kaffeetasse als Begleiter"
        },
        inspector: {
          title: "Inspektor",
          subtitle: "Automatisch, immer oder ausgeblendet"
        }
      },
      chats: {
        folder: {
          title: "Chat-Ordner",
          subtitle: "Wo Chats gespeichert werden"
        },
        imageSize: {
          title: "Größtes Bild"
        },
        notifications: {
          title: "Mitteilungen",
          subtitle: "Aus, wichtige oder alle"
        },
        designEverywhere: {
          title: "Design-Qualität in jedem Chat"
        },
        defaultDesignSystem: {
          title: "Standard-Designsystem"
        }
      },
      web: {
        engine: {
          title: "Suchen mit",
          subtitle: "Integriert, Exa, DuckDuckGo, Brave, SearXNG"
        },
        brave: {
          title: "Brave-Search-API-Schlüssel"
        },
        searxng: {
          title: "SearXNG-Server-URL"
        },
        fetch: {
          title: "Seiten öffnen",
          subtitle: "Seiten mit JavaScript lesen"
        },
        apiKey: { subtitle: "Exa, Brave" }
      },
      shell: {
        allowlist: {
          title: "Erlaubte Befehlspräfixe",
          subtitle: "Erlaubnisliste"
        },
        permissionRules: {
          title: "Berechtigungsregeln",
          subtitle: "Dateien für Erlauben, Nachfragen und Verweigern"
        }
      },
      voice: {
        voice: {
          title: "Stimme für Antworten"
        },
        speed: {
          title: "Geschwindigkeit"
        },
        output: {
          title: "Ausgabegerät"
        },
        mic: {
          title: "Mikrofon im Sprachmodus"
        },
        terms: {
          title: "Bedingungen für mitgelieferte Modelle"
        }
      },
      backup: {
        export: {
          title: "Mokun-Daten exportieren",
          subtitle: "ZIP-Backup"
        },
        import: {
          title: "Mokun-Daten importieren",
          subtitle: "Zusammenführen oder ersetzen"
        },
        rebuildIndex: { subtitle: "Aus Manifesten auf dem Datenträger" }
      },
      companion: {
        enable: {
          title: "iOS-Begleit-App",
          subtitle: "Koppeln per QR-Code"
        },
        port: {
          title: "Port der Begleit-App"
        }
      },
      privacy: {
        local: {
          title: "Datenschutz: lokal zuerst",
          subtitle: "Anmeldedatenspeicher, kein Cloud-Konto"
        },
        telemetry: {
          title: "Telemetrie",
          subtitle: "CodeGraph: Telemetrie aus"
        },
        appManagement: {
          title: "Recherche-Browser",
          subtitle: "Recherche-Browser Chrome / Playwright"
        }
      },
      keyboard: {
        shortcuts: {
          title: "Tastaturkurzbefehle",
          subtitle: "Standard-Tastenkürzel"
        },
        hotkey: "Tastenkürzel"
      },
      adv: {
        timeout: {
          title: "Auf Antwort warten",
          subtitle: "Zeitlimit für Anfragen"
        },
        retries: {
          title: "Wiederholungen nach einem Fehler",
          subtitle: "Maximale Wiederholungen"
        },
        onDeviceModels: {
          title: "Nach Bedeutung suchen",
          subtitle: "Lokale Suchmodelle, semantischer Abruf, Reranker"
        },
        caveman: {
          title: "Knappe Antworten",
          subtitle: "Höhlenmensch-Modus, experimentell"
        },
        toon: {
          title: "Kompakte Tool-Daten",
          subtitle: "TOON, experimentell"
        },
        export: {
          title: "Einstellungen exportieren"
        },
        settingsFile: "Einstellungsdatei",
        import: {
          title: "Einstellungen importieren"
        },
        reset: {
          title: "Einstellungen zurücksetzen"
        },
        budget: {
          title: "Aufgabenbudget",
          subtitle: "Token-Verbrauch, Zeit und Kosten (Listenpreis-Schätzung) der letzten Anfrage"
        },
        harness: {
          title: "Harness-Diagnose",
          subtitle: "Für Entwickler"
        }
      },
      customize: {
        memory: {
          auto: {
            title: "Automatisch merken",
            subtitle: "Erinnerungen automatisch speichern"
          },
          chatSpace: {
            title: "Erinnerungen in allgemeinen Chats nutzen"
          }
        },
        index: {
          search: {
            title: "Dokumente durchsuchen",
            subtitle: "Dokumentindex, Arbeitsordner"
          },
          rerank: {
            title: "Überall genauer suchen",
            subtitle: "Lokaler Reranker"
          }
        },
        subagents: {
          title: "Sub-Agenten",
          subtitle: "Modell, Parallel-Limit"
        },
        security: {
          sandbox: {
            title: "Shell-Sandbox",
            subtitle: "Automatisch erlauben, Netzwerk, Dateisystem"
          },
          writes: {
            title: "Vor dem Schreiben fragen",
            subtitle: "Schreibvorgänge prüfen"
          },
          hooks: {
            title: "Projekt-Hooks"
          },
          skillHooks: {
            title: "Freigegebene Skill-Hooks"
          },
          npm: {
            title: "npm-Installationsskripte",
            subtitle: "Lieferkette, neue Abhängigkeiten"
          }
        },
        mcp: {
          title: "Connectors"
        },
        skills: {
          title: "Skills"
        },
        docsync: {
          subtitle: "Bibliotheksdokumentation für den Projekt-Stack"
        }
      },
      personalization: {
        length: "Kurze, ausgewogene oder ausführliche Antworten",
        tone: "Verspielt, herzlich oder sachlich",
        language: "Meiner Sprache folgen oder eine feste Sprache wählen"
      }
    },
    diagnostics: {
      title: "Diagnose",
      subtitle: "Wie oft der Agent-Harness in diesem Chat eingreifen musste.",
      normalizations: "Normalisierungen",
      fidelityWarnings: "Hinweise zur Originaltreue",
      demotions: "Herabstufungen",
      rollbacks: "Zurücksetzungen",
      recoveryEvents: "Wiederherstellungen",
      verdicts: "Umlenken / Blockieren / Verweigern",
      disconnected: "Verbinde dich mit einer Runtime, um die Harness-Zähler zu sehen.",
      forDevelopers: "Für Entwickler"
    },
    budget: {
      title: "Aufgabenbudget",
      subtitle:
        "Token und Zeit der letzten Anfrage, wie vom Anbieter gemeldet. Kosten erscheinen, wenn der Anbieter sie mitschickt; gehostete Endpunkte zeigen eventuell eine Schätzung nach Listenpreis (≈).",
      thisSubmit: "Diese Anfrage (vom Anbieter gemeldete Tokens)",
      tokenSplit: "{{total}} ({{prompt}} Prompt + {{completion}} Antwort)",
      turns: "Durchgänge",
      workTime: "Arbeitszeit",
      underMinute: "< 1 Min.",
      minutes: "{{minutes}} Min.",
      empty: "Noch kein Verbrauch – das füllt sich während einer Antwort.",
      incomplete: "Unvollständig – für einige Durchgänge fehlen Anbieterdaten",
      thisSession: "Diese Sitzung"
    },
    settingsFile: {
      title: "Einstellungsdatei",
      unavailable: "Einstellungen sind nicht verfügbar",
      exportFailed: "Export fehlgeschlagen",
      exported: "Einstellungen exportiert",
      imported: "Einstellungen importiert",
      resetFailed: "Zurücksetzen fehlgeschlagen",
      resetDone: "Einstellungen zurückgesetzt",
      move: "Einstellungen auf einen anderen Computer übertragen",
      moveDetail:
        "API-Schlüssel landen nie in der Datei. Beim Import wird die Datei mit deinen aktuellen Einstellungen zusammengeführt; gespeicherte API-Schlüssel bleiben erhalten.",
      export: "Einstellungen exportieren…",
      import: "Einstellungen importieren…",
      importLabel: "Einstellungs-JSON importieren",
      reset: "Einstellungen zurücksetzen",
      resetDetail:
        "Anbieter und API-Schlüssel bleiben. Alles andere – auch erlaubte Befehle – geht zurück auf den Auslieferungszustand von Mokun.",
      resetting: "Wird zurückgesetzt…",
      resetButton: "Einstellungen zurücksetzen",
      resetConfirmTitle: "Einstellungen zurücksetzen?",
      resetConfirmMessage:
        "Setzt die Einstellungen auf die Standardwerte zurück. API-Schlüssel und Anbieter-URLs bleiben erhalten. Modellzuweisungen für Rollen werden gelöscht.",
      resetConfirmButton: "Zurücksetzen",
      importConfirmTitle: "Diese Einstellungen importieren?",
      importConfirmMessage:
        "Die Datei ersetzt deine erlaubten Shell-Befehle und jede andere darin enthaltene Einstellung. Deine gespeicherten API-Schlüssel bleiben erhalten.",
      importConfirmButton: "Importieren"
    },
    allowedCommands: {
      title: "Erlaubte Befehle",
      updateFailed: "Aktualisierung fehlgeschlagen",
      empty: "Keine Befehle erlaubt",
      emptyDetail: "Jeder Shell-Befehl braucht eine Freigabe.",
      listLabel: "Erlaubte Befehle",
      remove: "{{command}} entfernen",
      removeHint: "{{command}} aus der Erlaubnisliste entfernen",
      note: "Befehle, die mit einem dieser Präfixe beginnen, laufen ohne Nachfrage; für alles andere erscheint ein Freigabedialog. Außerhalb der Sandbox fragen destruktive Befehle (wie rm -rf) immer nach, auch wenn sie hier erlaubt sind; innerhalb laufen sie und lassen sich mit „Checkpoint wiederherstellen“ rückgängig machen.",
      addPrefix: "Präfix hinzufügen",
      addLabel: "Erlaubten Befehl hinzufügen",
      placeholder: "z. B. npm test, git status",
      alwaysNote:
        "Wählst du in einem Freigabedialog „Immer erlauben“, landet das Präfix hier. Ein Projekt kann Freigaben unter „Dieses Projekt“ ganz überspringen."
    },
    appearance: {
      title: "Erscheinungsbild",
      theme: "Farbschema",
      language: "Sprache",
      languageSystem: "Systemsprache",
      languageRestart: "Mokun wechselt beim nächsten Start in die neue Sprache.",
      system: "System",
      light: "Hell",
      dark: "Dunkel",
      smooth: "Fließend",
      instant: "Sofort",
      compact: "Kompakt",
      standard: "Standard",
      detailed: "Ausführlich",
      textSize: "Textgröße",
      tokenUsage: "Token-Verbrauch anzeigen",
      tokenUsageDetail:
        "Zeigt unter dem Eingabefeld, wie viele Token eine Nachricht verbraucht hat.",
      reveal: "Antworten erscheinen",
      toolSteps: "Tool-Schritte",
      mapLookup: "Orte online nachschlagen",
      mapLookupDetail:
        "Zeigt in Antworten eine Karte zu Orten. Ortsnamen werden an OpenStreetMap (Windows, Linux) oder Apple Karten (Mac) gesendet.",
      pet: "Schreibtisch-Haustier",
      petDetail:
        "Eine kleine Kaffeetasse neben dem Eingabefeld, die darauf reagiert, was der Agent gerade tut."
    },
    backup: {
      title: "Lokales Backup",
      subtitle:
        "Speichert alle Chats, Projekte, Erinnerungen und Einstellungen von {{device}} in einer Datei.",
      includeLogs: "App-Protokolle einschließen",
      includeTraces: "Debug-Traces einschließen",
      row: "Sichern und wiederherstellen",
      unavailable:
        "Backup-Export und -Import laufen in der Mokun-Desktop-App. In dieser Browser-Vorschau sind sie nicht verfügbar.",
      exporting: "Backup wird exportiert…",
      exportFailed: "Backup-Export fehlgeschlagen",
      saved: "Backup gespeichert",
      export: "Mokun-Daten exportieren…",
      merging: "Wird importiert (zusammenführen)…",
      mergeFailed: "Import (zusammenführen) fehlgeschlagen",
      merged: "Backup importiert (zusammengeführt)",
      importMerge: "Importieren (zusammenführen)…",
      replaceTitle: "Importieren und ersetzen",
      encrypt: "Mit Passwort schützen",
      encryptDetail:
        "Verschlüsselt die Datei und speichert Chats genau so, wie sie sind. Das Passwort lässt sich nicht wiederherstellen, und ohne es kann das Backup nicht geöffnet werden.",
      plainDetail:
        "Die Datei ist nicht verschlüsselt. Text in Chats, der wie ein Schlüssel oder Token aussieht, wird durch einen Platzhalter ersetzt – wiederhergestellte Chats können daher abweichen.",
      password: "Backup-Passwort",
      passwordRepeat: "Passwort wiederholen",
      passwordMismatch: "Die Passwörter stimmen nicht überein.",
      passwordShort: "Verwende mindestens 8 Zeichen.",
      scopeNote:
        "Enthalten: Chats, Anhänge, Erinnerungen, Einstellungen und die Arbeitspläne deiner Projekte. Nicht enthalten: API-Schlüssel, Checkpoints (zu groß) und der Wissensindex (wird bei Bedarf neu aufgebaut).",
      importPassword: "Passwort dieses Backups",
      importPasswordNeeded:
        "Dieses Backup ist passwortgeschützt. Gib das Passwort ein und importiere dann erneut.",
      importPasswordWrong:
        "Mit diesem Passwort lässt sich das Backup nicht öffnen. Prüfe es und importiere erneut.",
      plansWaiting:
        "Aufgabenpläne für Projektordner, die noch nicht auf {{device}} liegen, bleiben erhalten. Sie kehren zurück, sobald du diese Ordner öffnest.",
      replaceDetail:
        "Überschreibt passende Chats und ersetzt die Erinnerungen. Es wird alles übernommen oder nichts: Schlägt etwas fehl, bleiben deine Daten, wie sie waren. Zusätzliche lokale Chats bleiben erhalten.",
      replaceHint:
        "Überschreibt passende Chats und ersetzt die Erinnerungen. Schlägt etwas fehl, ändert sich nichts.",
      replaceLabel: "Importieren und ersetzen",
      replacing: "Wird importiert (ersetzen)…",
      replaceFailed: "Import (ersetzen) fehlgeschlagen",
      replaced: "Backup importiert (ersetzt)",
      importReplace: "Importieren (ersetzen)…",
      replaceConfirmTitle: "Lokale Mokun-Daten ersetzen?",
      replaceConfirmMessage:
        "Überschreibt passende Chats und ersetzt die Erinnerungen. Es wird alles übernommen oder nichts: Schlägt etwas fehl, bleiben deine Daten, wie sie waren. Zusätzliche lokale Chats bleiben erhalten.",
      replaceConfirmButton: "Ersetzen",
      includeLsp: "Language-Server-Daten einschließen"
    },
    chatFolder: {
      title: "Chat-Ordner",
      default: "Standardort von Mokun. Chats werden immer gespeichert.",
      useDefault: "Standard verwenden",
      choose: "Auswählen…",
      pickerTitle: "Ordner für Chats auswählen"
    },
    defaultDesignSystem: {
      title: "Standard-Designsystem",
      detail:
        "Neue Designs starten mit den Farben und der Schrift dieses Systems, einfache Chats ebenfalls, solange Design-Qualität in jedem Chat aktiv ist. Ein Projekt- oder Ordnersystem hat Vorrang."
    },
    companion: {
      title: "iOS-Begleit-App",
      starting: "Wird gestartet…",
      running: "Läuft auf Port {{port}}",
      notRunning: "Läuft nicht",
      firewallWindows:
        "Die Windows-Firewall fragt eventuell, ob Node.js Verbindungen annehmen darf – erlaube nur private Netzwerke, nie öffentliche.",
      firewallLinux:
        "Wenn eine Firewall (ufw, firewalld) aktiv ist, erlaube TCP {{port}} nur aus deinem LAN oder Tailnet.",
      allow: "iOS-Begleit-App erlauben",
      endpointLan: "LAN",
      endpointNetwork: "Netzwerk",
      desktopOnly: "In der Mokun-Desktop-App verfügbar.",
      previewNote:
        "Der Listener für die Begleit-App wird von der Mokun-Desktop-App gestartet. In dieser Browser-Vorschau ist er nicht verfügbar.",
      portRange: "Wähle einen Port zwischen 1024 und 65535.",
      network: "Verbindungen von anderen Geräten erlauben",
      networkDetail:
        "Lauscht auf allen Netzwerkschnittstellen, damit ein iPhone in deinem LAN oder Tailnet es erreicht. Aus: nur auf {{device}} (127.0.0.1).",
      loopbackNote:
        "Lauscht nur auf {{device}}. Schalte „Verbindungen von anderen Geräten erlauben“ ein, um ein iPhone über dein LAN oder Tailnet zu koppeln.",
      noAddress:
        "Keine Netzwerkadresse gefunden. Verbinde dich mit einem LAN oder Tailnet, um ein iPhone zu koppeln.",
      port: "Port",
      portLabel: "Port der Begleit-App",
      networkNote:
        "Die Begleit-App lauscht auf allen Schnittstellen. Halte den Port nur in deinem vertrauenswürdigen Netzwerk erreichbar – leite ihn nie ins Internet weiter. Modell und API-Schlüssel bleiben auf {{device}}.",
      localNote:
        "Die Begleit-App lauscht nur auf {{device}}. Zum Koppeln eines iPhones brauchst du „Verbindungen von anderen Geräten erlauben“ – halte den Port dann nur in deinem vertrauenswürdigen Netzwerk erreichbar. Modell und API-Schlüssel bleiben auf {{device}}.",
      copyAddress: "Adresse kopieren ({{label}})",
      qrLabel: "QR-Code zum Koppeln",
      audit: {
        approved: "freigegeben",
        connected: "verbunden",
        disconnected: "getrennt",
        lockedOut: "gesperrt",
        authFailed: "Anmeldung fehlgeschlagen"
      },
      recent: "Letzte Verbindungen",
      pairTitle: "iPhone koppeln",
      qrScan: "Mit der App Mokun Companion scannen",
      codeExpiresIn: "Der Code gilt einmal und läuft in {{time}} ab.",
      codeExpired: "Der Code ist abgelaufen. Erstelle einen neuen, um ein iPhone zu koppeln.",
      newCode: "Neuer Code",
      copyLink: "Kopplungslink kopieren",
      recentDetail: "Welches iPhone sich verbunden hat und welches eine Anfrage freigegeben hat.",
      devices: {
        title: "Gekoppelte Geräte",
        detail:
          "Wenn du ein iPhone widerrufst, wird es sofort getrennt und muss mit einem neuen Code erneut gekoppelt werden.",
        none: "Noch kein iPhone gekoppelt.",
        lastSeen: "Zuletzt aktiv {{when}}",
        neverConnected: "Noch nie verbunden",
        revoke: "Freigabe widerrufen",
        revokeAll: "Alle Geräte widerrufen",
        revokeAllHint: "Alle gekoppelten iPhones werden getrennt und müssen neu gekoppelt werden."
      },
      codeChats: "Code-Chats vom iPhone erlauben",
      codeChatsDetail:
        "Dein iPhone kann Code-Chats in deinen Repositories öffnen, fortsetzen und neue beginnen. Fragt es an, startet Mokun das Projekt auf {{device}}."
    },
    projectGroup: {
      group: "Dieses Projekt · {{project}}",
      scopeAll: "Alle Projekte",
      scopeAllHelp: "In jedem Projekt.",
      scopeThis: "Dieses Projekt",
      appliesTo: "Gilt für",
      empty: "Öffne ein Projekt, um seine Einstellungen zu sehen.",
      place: "Dieses Projekt › {{pane}}",
      scopeProject: "Nur für {{project}}.",
      scopeOpen: "Nur für das geöffnete Projekt.",
      subtitle: "{{subtitle}}. {{scope}}"
    },
    generic: {
      loading: "Einstellungen werden geladen…",
      unavailable: "Einstellungen sind nicht verfügbar",
      noRecord: "Die Runtime hat keine Einstellungen zurückgegeben."
    },
    importedHooks: {
      noteUntrusted:
        "Nicht freigegeben – diese importierten Hooks laufen nicht. Prüfe die Befehle und gib sie dann frei.",
      noteChanged:
        "Seit der Freigabe geändert – importierte Hooks sind aus. Prüfe die Befehle und gib sie dann frei.",
      approved: "Freigegeben",
      changed: "Geändert",
      notApproved: "Nicht freigegeben",
      nothing: "Nichts freizugeben",
      title: "Aus Claude Code importiert",
      jsonLabel: "JSON der importierten Hooks (schreibgeschützt)",
      approveHint: "Genau diese Befehle in diesem Projekt ausführen lassen",
      approving: "Wird freigegeben",
      approve: "Importierte Hooks freigeben",
      note: "Aus den Claude-Code-Einstellungen gelesen und auf Mokun-Tool-Namen übertragen. Bearbeite sie in diesen Dateien; Mokun schreibt sie nie. Jede Änderung schaltet sie ab, bis du sie erneut freigibst."
    },
    index: {
      loadError: "Der Indexstatus ist nicht verfügbar – verbinde dich mit der Mokun-Runtime.",
      title: "Indexierte Ordner",
      searchOffTitle: "Dokumentsuche ist aus",
      searchOffText:
        "Schalte oben „Dokumente durchsuchen“ ein, um die Dokumente dieses Projekts und die Arbeitsordner deiner Chats zu indexieren.",
      nothingTitle: "Noch nichts indexiert",
      nothingText:
        "Mokun kann deine Dokumente durchsuchen und in Antworten zitieren: PDFs, Word, Excel, Folien und Notizen. Wähle in einem Chat einen Arbeitsordner oder füge einem Projekt Dokumente hinzu. Mokun indexiert sie im Hintergrund, und alles bleibt auf {{device}}.",
      loading: "Indexstatus wird geladen",
      resume: "Fortsetzen",
      pause: "Pausieren",
      progress: "Fortschritt der Indexierung",
      searchable: "Durchsuchbar",
      unreadable_one: "{{count}} Datei konnte nicht gelesen werden",
      unreadable_other: "{{count}} Dateien konnten nicht gelesen werden",
      notIndexed: "Noch nicht indexiert",
      openFile: "{{file}} öffnen",
      andMore_one: "und {{count}} weitere",
      andMore_other: "und {{count}} weitere",
      searchOffTextAll:
        "Schalte oben „Dokumente durchsuchen“ ein, um die Arbeitsordner deiner Chats zu indexieren."
    },
    lsp: {
      title: "Language Server",
      installed: "Installiert",
      installFailed: "Installation fehlgeschlagen",
      whatIsThis: "Was ist das?",
      whereFrom: "Woher er kommt",
      whereFromBody:
        "Wenn dein Projekt einen eigenen Server in node_modules hat, nutzt Mokun diesen – seine Version passt zu deinem Projekt. Sonst nutzt Mokun die Kopie, die es für dich installiert hat. Nichts wird global installiert und nichts in die App gebündelt, daher ist ein Server nie veraltet oder im Konflikt mit deiner Toolchain.",
      explainer:
        "Ein Language Server ist ein Hintergrundprogramm, das eine Sprache wirklich versteht – dasselbe, was in VS Code „Gehe zu Definition“ antreibt. Mit einem installierten Server findet Mokun jeden echten Aufrufer einer Funktion, statt per Textsuche zu raten, und sieht Typfehler direkt nach einer Änderung. Optional – ohne ihn greift Mokun auf die Textsuche zurück und sagt dir das. Du brauchst nur die Sprachen, in denen du wirklich schreibst.",
      ready: "Bereit",
      installing: "Wird installiert…",
      install: "Installieren",
      copied: "In die Zwischenablage kopiert: {{command}}",
      copyCommand: "Befehl kopieren",
      docs: "Dokumentation zu {{server}}",
      checking: "Wird geprüft…",
      empty: "Keine Language Server eingerichtet.",
      usedHere: "in diesem Projekt genutzt",
      diagnosticsOnly: "nur Diagnosen",
      source: {
        project: "Projekt",
        managed: "Von Mokun installiert",
        path: "System"
      },
      detailOrigin: "{{types}} · {{origin}}",
      detailNotInstalled: "{{types}} · nicht installiert",
      detailToolchain: "{{types}} · kommt mit seiner Toolchain: {{command}}",
      seeDocs: "siehe Dokumentation",
      infoWhatTitle: "Was es ist",
      infoWhat:
        "Ein kleines Hintergrundprogramm, das eine Programmiersprache versteht – dieselbe Komponente, die in VS Code hinter „Gehe zu Definition“ und den roten Fehlerunterstreichungen steckt. Es spricht ein Standardprotokoll (LSP), daher kann Mokun jedes davon starten.",
      infoWhyTitle: "Warum Mokun einen braucht",
      infoWhy:
        "Die Textsuche vergleicht Buchstaben, ein Language Server versteht Bedeutung. Wenn zwei Klassen beide eine Methode namens handleClick haben, findet grep beide und kann nicht sagen, welche wo aufgerufen wird. Der Server löst die echte Bindung auf, sodass Mokun jeden Aufrufer findet, bevor es etwas umbenennt oder löscht – und Typfehler direkt nach einer Änderung meldet statt erst beim nächsten Build.",
      infoNoneTitle: "Wenn du nichts installierst",
      infoNone:
        "Mokun funktioniert trotzdem. Es greift auf die Textsuche zurück und sagt das im Tool-Ergebnis, statt so zu tun, als hätte ein Symbol keine Aufrufer."
    },
    model: {
      title: "Modell",
      subtitle: "Aktives Modell für neue Antworten.",
      none: "Keine Modelle verfügbar",
      filter: "Modelle filtern",
      search: "Modelle suchen…",
      noMatch: "Keine passenden Modelle",
      inChat: "Im Chat",
      switching: "Wird gewechselt…"
    },
    activeTools: {
      sentWithEveryChat: "Mit jedem Chat gesendet",
      tokensOfTotal: "{{on}} von {{all}}",
      thousandsOfTokens: "{{value}}k Tokens",
      tokens_one: "{{count}} Token",
      tokens_other: "{{count}} Tokens",
      loading: "Tools werden geladen…",
      groups: {
        files: "Dateien",
        web: "Web",
        artifacts: "Seiten & Whiteboards",
        word: "Word",
        spreadsheets: "Excel",
        presentations: "PowerPoint",
        officeEdits: "Office-Dateien bearbeiten",
        analysis: "Datenanalyse",
        tasks: "Aufgaben",
        code: "Shell & Prüfungen",
        integrations: "Connectors",
        whiteboards: "Whiteboards",
        browser: "Browser-Steuerung"
      }
    },
    officePack: {
      checking: "Wird geprüft…",
      install: "Installieren…",
      confirmLabel: "Office-Darstellungspaket installieren?",
      confirmText:
        "LibreOffice {{version}} – {{cost}}. Es bleibt in Mokuns eigenem Ordner und lässt sich hier wieder entfernen.",
      download: "Herunterladen und installieren"
    },
    sandbox: {
      windows: "Windows-Sandbox",
      os: "System-Sandbox",
      setupFailed: "Einrichtung fehlgeschlagen: {{error}}",
      cancelled: "Die Einrichtung wurde bei der Administrator-Abfrage abgebrochen.",
      active: "{{helper}} ist auf {{device}} aktiv – Befehle laufen in jedem Projekt darin.",
      requiredNotReady:
        "{{helper}} ist auf {{device}} nicht bereit – lokale Befehle werden in allen Projekten abgelehnt, bis es so weit ist.",
      notReady: "{{helper}} ist nicht bereit – Befehle laufen ohne Sandbox.",
      settingUp: "Wird eingerichtet…",
      setUp: "Sandbox einrichten",
      loopbackClosed: "Befehle erreichen keine Server, die auf diesem Computer laufen.",
      allowLocalServers: "Lokale Server erlauben",
      checking: "Wird geprüft…",
      recheck: "Erneut prüfen"
    },
    permissions: {
      addLabel: "Berechtigungsregel hinzufügen",
      kind: "Art",
      kindLabel: "Art der Regel",
      decisionRule: {
        deny: "Verweigern",
        ask: "Nachfragen",
        allow: "Erlauben"
      },
      decisionRules: {
        deny: "Verweigern-Regeln",
        ask: "Nachfragen-Regeln",
        allow: "Erlauben-Regeln"
      },
      settingsFile: "Einstellungsdatei",
      writeTo: "In {{path}} schreiben",
      ruleLabel: "Berechtigungsregel",
      rulePlaceholder: "Regel (z. B. Bash(npm test:*), Read(./secrets/**), mcp__github)",
      removeRule: "Regel {{rule}} entfernen",
      readOnlyRule: "Schreibgeschützte Regel",
      readOnlyHint: "Schreibgeschützt – diese Ebene wird nicht in den Einstellungen bearbeitet",
      notLoaded: "Nicht geladen",
      noRules: "Keine Regeln",
      ruleCount_one: "{{count}} Regel",
      ruleCount_other: "{{count}} Regeln",
      title: "Berechtigungsregeln",
      subtitle:
        "Regeln zum Erlauben, Nachfragen und Verweigern aus den Berechtigungsdateien von Mokun und den Claude-Code-Einstellungen. Verweigern schlägt Nachfragen, Nachfragen schlägt Erlauben – die Reihenfolge der Regeln spielt keine Rolle.",
      note: "Hier bearbeitest du die Regeln deiner Benutzerdatei und der lokalen Datei dieses Projekts. Verwaltete, geteilte Projekt- und Claude-Code-Dateien sind schreibgeschützt – bearbeite sie von Hand. Nur Benutzer- oder verwaltete Einstellungen dürfen Zugriff gewähren: Erlauben-Regeln und der Standardmodus in Projekt-, lokalen oder importierten Dateien werden ignoriert.",
      defaultMode: "Standardmodus",
      files: "Dateien",
      filesLabel: "Berechtigungsdateien",
      present: "Vorhanden",
      notPresent: "Nicht vorhanden",
      rules: "Regeln",
      empty:
        "Keine Berechtigungsregeln. Freigaben richten sich nach dem Freigabemodus der Sitzung und den erlaubten Befehlen oben.",
      addRule: "Regel hinzufügen",
      ignoredTitle: "Ignorierte Erlauben-Regeln ({{count}})",
      ignoredSubtitle:
        "In Projekt- oder importierten Dateien gefunden. Nur Benutzer- oder verwaltete Einstellungen dürfen Rechte gewähren, daher haben diese keine Wirkung.",
      ignoredLabel: "Ignorierte Erlauben-Regeln"
    },
    privacy: {
      onDevice: "Auf diesem Gerät",
      localFirst: "Lokal zuerst",
      localFirstDetail:
        "Chats, Erinnerungen und Projektdateien bleiben auf {{device}}. API-Schlüssel der Anbieter liegen in „{{store}}“, nicht im Projekt-JSON.",
      noAccount: "Kein Mokun-Cloud-Konto nötig",
      providersOnly: "Cloud-LLM-Anbieter erhalten nur, was du in diesem Chat sendest",
      noReporting: "Keine Nutzungsberichte",
      noReportingDetail:
        "Der Codeindex (CodeGraph) läuft mit abgeschalteten Nutzungsberichten. Token- und Fortschrittszahlen in der App werden auf diesem Gerät berechnet und nirgendwohin gesendet.",
      webPages: "Webseiten",
      browser: "Mitgelieferter Browser",
      browserDetail:
        "Zum Lesen von Webseiten nutzt Mokun einen eigenen mitgelieferten Browser – nicht dein Chrome.",
      perProject: "Pro Projekt",
      perProjectSubtitle: "Was Mokun sich merkt, wird pro Projekt festgelegt.",
      memory: "Erinnerungen",
      memoryDetail: "Dauerhafte Fakten und Vorlieben über Chats hinweg.",
      memoryButton: "Erinnerungen für dieses Projekt…"
    },
    hooks: {
      noteUntrusted:
        "Nicht freigegeben – diese Hooks laufen nicht. Prüfe die Befehle und gib sie dann mit „Speichern“ frei.",
      noteChanged:
        "Seit der Freigabe geändert – Hooks sind aus. Prüfe die Befehle und gib sie dann mit „Speichern“ frei.",
      savedApproved: "Hooks gespeichert und freigegeben.",
      saved: "Hooks gespeichert.",
      importedApproved: "Importierte Hooks freigegeben.",
      title: "Projekt-Hooks",
      subtitle:
        "Befehle, die an bestimmten Punkten der Agentenarbeit automatisch laufen (zum Beispiel vor einem Commit). Gespeichert in .mokun/hooks.json dieses Projekts.",
      saving: "Wird gespeichert",
      save: "Speichern",
      jsonLabel: "JSON der Projekt-Hooks",
      insertTemplate: "Vorlage einfügen",
      note: "Unterstützte Ereignisse: SessionStart, UserPromptSubmit, PreToolUse, PostToolUse, PostToolUseFailure, PostToolBatch, Stop. Tool-Ereignisse unterstützen Matcher-Werte wie shell_exec, workspace_write oder shell_exec|shell_start. Exit-Code 2 blockiert; JSON auf stdout kann decision/block oder additionalContext zurückgeben. Hooks führen Shell-Befehle mit deiner vollständigen Umgebung aus, daher bleibt eine Hooks-Datei aus einem geklonten Repo oder aus einer Agent-Änderung aus, bis du sie hier speicherst."
    },
    projectIndex: {
      rebuilt_one: "Projektindex neu aufgebaut ({{count}} Projekt)",
      rebuilt_other: "Projektindex neu aufgebaut ({{count}} Projekte)",
      failed: "Neuaufbau fehlgeschlagen",
      title: "Projektindex",
      rebuild: "Index neu aufbauen",
      detail:
        "Nur nötig, wenn Projekte in der Liste fehlen – baut sie aus den Projektordnern auf der Festplatte neu auf.",
      hint: "Den Projects-Ordner durchsuchen und index.json aus den Manifesten auf der Festplatte neu aufbauen",
      rebuilding: "Wird neu aufgebaut…"
    },
    rolePicker: {
      modelRequired: "{{provider}} · Modell erforderlich",
      withModel: "{{provider}} · {{model}}",
      defaultModel: "Standardmodell",
      sameAsChat: "Wie im Chat",
      hint: "Diese Liste füllt sich, wenn du unter „Anbieter“ Modelle anhakst.",
      manage: "Modelle verwalten…",
      unchecked: "{{provider}} · in den Anbietern nicht angehakt",
      defaultProvider: "Standardanbieter",
      model: "Modell",
      helpersUse: "Sub-Agenten nutzen: {{model}}",
      helperModel: "Sub-Agent-Modell"
    },
    field: {
      sandboxEnforced:
        "Von der Desktop-App erzwungen – die Mindest-Sandbox lässt sich nicht herabsetzen.",
      sandboxEnforcedHelp: "Die System-Sandbox ist in der Desktop-App erzwungen (require)",
      secretDesktopOnly: "Wird von der Desktop-App im Anmeldedatenspeicher des Systems gesichert."
    },
    view: {
      searchLabel: "Einstellungen durchsuchen",
      search: "Suchen",
      clearSearch: "Suche löschen",
      noMatching: "Keine passenden Einstellungen",
      matching_one: "{{count}} passende Einstellung",
      matching_other: "{{count}} passende Einstellungen",
      showingFirst: "Die ersten {{shown}} von {{total}} Treffern",
      matches: "Treffer",
      settings: "Einstellungen",
      category: "Einstellungskategorie",
      results: "Suchergebnisse",
      open: "{{category}} öffnen",
      noMatches:
        "Versuche ein anderes Stichwort – die Suche umfasst Namen und Kategorien der Einstellungen.",
      noMatchesTitle: "Keine Treffer"
    },
    share: {
      checkFailed: "Exportprüfung fehlgeschlagen",
      exportFailed: "Export fehlgeschlagen",
      exported: "Setup exportiert",
      previewFailed: "Vorschau fehlgeschlagen",
      notSetupFile: "Keine Mokun-Setup-Datei",
      title: "Setup teilen",
      row: "Skills, Befehle, Sub-Agenten und Connectors",
      rowDetail:
        "Gib sie weiter – ohne deine Schlüssel. Vor dem Schreiben der Datei wird nach Secrets gesucht: Connector-Schlüssel und -Tokens reisen nie mit, über alles andere, was geheim aussieht, entscheidest du. Importierte Hooks und Connectors bleiben aus, bis du sie freigibst.",
      export: "Setup exportieren…",
      import: "Setup importieren…",
      working: "Wird ausgeführt…",
      exportGroup: "Setup exportieren",
      skill: "Skill · {{name}}",
      command: "Befehl · /{{name}}",
      agent: "Automation · {{name}}",
      mcpServer: "Connector · {{name}}",
      hooks_one: "Hooks · {{count}} Befehl",
      hooks_other: "Hooks · {{count}} Befehle",
      hooksHelp: "Der Empfänger muss sie freigeben, bevor sie laufen.",
      leftOut: "Weggelassen: {{message}}",
      decisionFor: "Entscheidung für {{location}}",
      leaveOut: "Weglassen",
      leaveOutTitle: "Weglassen",
      include: "Unverändert aufnehmen",
      includeTitle: "Aufnehmen",
      decide_one: "{{count}} Befund klären",
      decide_other: "{{count}} Befunde klären",
      exportButton: "Exportieren…",
      importGroup: "Setup importieren",
      item: "{{kind}} · {{name}} – {{status}}",
      status: {
        unchanged: "schon vorhanden",
        conflict: "weicht von deinem ab",
        new: "neu"
      },
      replaceMine: "Meine Version ersetzen",
      importButton: "Importieren"
    },
    inspector: {
      title: "Inspektor",
      subtitle:
        "Wann der rechte Inspektor angezeigt wird. „Automatisch“ richtet sich nach der Fensterbreite.",
      label: "Sichtbarkeit des Inspektors",
      auto: "Automatisch",
      shown: "Immer anzeigen",
      hidden: "Immer ausblenden"
    },
    skillHooks: {
      revoked:
        "Freigabe für „{{skill}}“ widerrufen – seine Hooks sind aus, bis du sie wieder erlaubst.",
      notApproved: "„{{skill}}“ war nicht freigegeben.",
      title: "Freigegebene Skill-Hooks",
      subtitle: "Skill-Pakete, deren Hook-Befehle du in diesem Projekt erlaubt hast.",
      count_one: "{{count}} Freigabe",
      count_other: "{{count}} Freigaben",
      note: "Eine Freigabe gilt genau für eine Paketversion; jede Änderung am Paket fragt erneut. Widerrufen schaltet die Hooks des Skills sofort ab, und Mokun fragt beim nächsten Aktivieren des Skills wieder nach.",
      empty:
        "Keine Skill-Hooks freigegeben. Mokun fragt, bevor die Hooks eines Skills zum ersten Mal laufen.",
      listLabel: "Freigegebene Skill-Hooks",
      noPath: "Paketpfad nicht erfasst",
      revokeLabel: "{{skill}} widerrufen",
      revoking: "Wird widerrufen…",
      revoke: "Freigabe widerrufen",
      revokeConfirmTitle: "Hooks für {{skill}} widerrufen?",
      revokeConfirmMessage:
        "Seine Hook-Befehle laufen in diesem Projekt nicht mehr. Mokun fragt erneut, wenn der Skill das nächste Mal aktiv ist."
    },
    voice: {
      speechOutput: "Sprachausgabe",
      voice: "Stimme für Antworten",
      voicesFailed: "Die Stimmen konnten nicht geladen werden.",
      notInstalled: "Nicht installiert",
      speed: "Geschwindigkeit",
      preview: "Vorschau",
      playSample: "Hörprobe abspielen",
      sample: "So klingt Mokun.",
      output: "Ausgabe",
      systemDefault: "Systemstandard",
      talkMode: "Sprachmodus",
      microphone: "Mikrofon",
      terms: "Bedingungen für mitgelieferte Modelle",
      read: "Lesen",
      audioDevices: "Audiogeräte",
      refresh: "Aktualisieren"
    },
    jsonBackup: {
      notObject: "Die Einstellungsdatei muss ein JSON-Objekt sein"
    },
    sharedMemoryHeading: "Erinnerungen",
    sharedSearchHeading: "Suche",
    sharedMemoryCodeNote: "Ein Code-Projekt hat seine eigenen Erinnerungen.",
    sharedOpenProjectMemory: "Projekt-Erinnerungen öffnen",
    welcome: {
      title: "Willkommen",
      replay: "Willkommen erneut anzeigen",
      onboarding: "Onboarding",
      replayDetail:
        "Spielt die Einführung vom ersten Start noch einmal ab. Ändert keine Einstellungen.",
      show: "Anzeigen"
    }
  },
  es: {
    common: {
      off: "Desactivado",
      on: "Activado",
      always: "Siempre",
      loading: "Cargando…",
      add: "Añadir",
      remove: "Quitar",
      cancel: "Cancelar",
      dangerZone: "Zona de peligro",
      increase: "Aumentar {{label}}",
      decrease: "Reducir {{label}}",
      infoSection: "{{title}}: {{body}}"
    },
    schema: {
      search: {
        label: "Buscar con",
        builtin: "Búsqueda múltiple integrada"
      },
      context: {
        title: "Contexto",
        autoDetect: "Ajustar al modelo automáticamente",
        autoDetectHelp:
          "Usa el tamaño de contexto que el servidor indica para el modelo activo. Desactívalo para fijar un límite abajo.",
        size: "Tamaño del contexto",
        buffer: "Margen reservado para la respuesta",
        noteSummarize:
          "Cuando un chat se acerca al límite, los mensajes antiguos se resumen para que la conversación pueda continuar.",
        noteComposer: "El modelo y su nivel de razonamiento se eligen en el campo de mensaje."
      },
      chats: {
        title: "Chats y adjuntos",
        noteRestart: "La nueva carpeta se usa después de reiniciar Mokun.",
        largestImage: "Imagen más grande",
        noteScale: "Las imágenes más grandes se reducen antes de enviarlas al modelo.",
        notifications: "Notificaciones",
        notificationsHelp:
          "Importantes: un chat te necesita, o una ejecución falló o se detuvo antes de terminar. Todas: también cuando una respuesta está lista.",
        important: "Importantes",
        all: "Todas",
        designEverywhere: "Calidad de diseño en cada chat",
        designEverywhereDetail:
          "Las presentaciones, los documentos y las páginas creados en un chat con un modelo en la nube siguen las pautas de la pestaña Diseño. Los modelos locales mantienen la guía más ligera: medida, igual de buena y más rápida.",
        loginItem: "Abrir Mokun al iniciar sesión",
        loginItemDetail: "Mantiene las automatizaciones programadas en la bandeja del sistema"
      },
      office: {
        title: "Renderizado de Office",
        subtitle:
          "Opcional: LibreOffice para vistas previas de Word, Excel y PowerPoint y archivos antiguos .doc/.xls/.ppt. Solo se descarga cuando lo pides."
      },
      web: {
        title: "Búsqueda web",
        noteBuiltin:
          "Consulta varios buscadores a la vez en {{device}} y ordena los resultados en conjunto. No necesita cuenta ni clave.",
        noteExa:
          "Exa encuentra páginas por significado en lugar de por palabras clave. Funciona sin clave; con una clave, los límites son más altos.",
        apiKey: "Clave de API",
        optional: "Opcional",
        braveKeyPlaceholder: "Clave de API de Brave Search",
        serverUrl: "URL del servidor",
        noteDuckDuckGo: "Sin clave. Si falla, Mokun recurre automáticamente a otro buscador."
      },
      reading: {
        title: "Lectura de páginas",
        subtitle:
          "Algunas páginas solo muestran su contenido tras ejecutar JavaScript. Mokun carga primero las páginas de forma rápida y solo las abre en un navegador cuando hace falta.",
        openPages: "Abrir páginas",
        auto: "Automáticamente (recomendado)",
        alwaysBuiltin: "Siempre en el navegador integrado",
        builtinWhenNeeded: "Navegador integrado cuando haga falta",
        crawl4ai: "Crawl4AI cuando haga falta",
        never: "No ejecutar nunca JavaScript"
      },
      browserPane: {
        title: "Panel del navegador",
        developerMode: "Modo desarrollador",
        developerModeDetail:
          "Permite al agente leer la consola y el registro de red del panel del navegador y ejecutar JavaScript en la página. Ejecutar JavaScript en otros sitios te pregunta antes; en tus propias páginas locales y en los sitios que permitiste siempre, se ejecuta directamente.",
        searchEngine: "Motor de búsqueda",
        searchEngineHelp:
          "Con este motor busca la barra de direcciones cuando escribes algo que no es una dirección.",
        searchEngineCustom: "URL personalizada",
        searchUrl: "URL de búsqueda",
        searchUrlNote: "Usa %s donde deben ir los términos de búsqueda."
      },
      connection: {
        title: "Conexión",
        subtitle:
          "Cuánto espera Mokun al proveedor del modelo y cuántas veces reintenta tras un error.",
        timeout: "Esperar una respuesta hasta",
        retries: "Reintentos tras un error"
      },
      onDevice: {
        title: "Modelos de búsqueda en este equipo",
        subtitle:
          "Modelos pequeños en {{device}} que buscan por significado. Se aplica a todos los proyectos.",
        semantic: "Buscar por significado",
        semanticDetail:
          "Encuentra recuerdos y pasajes de documentos que significan lo mismo, no solo palabras coincidentes, y verifica las búsquedas en carpetas de trabajo. Desactívalo para ahorrar hasta unos 3 GB de memoria; la búsqueda solo coincidirá por palabras."
      },
      saveTokens: {
        title: "Ahorrar tokens",
        subtitle:
          "Experimental. Ambas abaratan y aceleran las conversaciones con ventanas de contexto pequeñas, a costa de algo de legibilidad.",
        terse: "Respuestas escuetas",
        terseInfo: "Respuestas escuetas (modo cavernícola)",
        lite: "Ligero",
        liteBody: "Elimina muletillas y cortesías.",
        full: "Completo",
        fullBody: "Frases cortas, solo lo importante.",
        ultra: "Ultra",
        ultraBody: "Estilo telegrama: las menos palabras posibles.",
        compact: "Datos de herramientas compactos",
        compactInfo: "Datos de herramientas compactos (TOON)",
        whatItDoes: "Qué hace",
        compactBody:
          "Los resultados de herramientas con forma de tabla se envían al modelo en un formato de texto compacto en lugar de JSON, que necesita menos tokens.",
        separator: "Separador de columnas",
        comma: "Coma",
        tab: "Tabulador",
        pipe: "Barra vertical"
      }
    },
    project: {
      memory: {
        chatSpace: "Usar memoria en los chats generales",
        chatSpaceDetail:
          "Mokun recuerda datos y preferencias duraderos de tus chats generales, separados de los proyectos. Los chats de incógnito nunca se añaden.",
        auto: "Recordar automáticamente",
        autoDetail:
          "Después de un chat, Mokun guarda datos y preferencias duraderos (tu stack, reglas de nombres, decisiones) para que no tengas que repetirlos."
      },
      index: {
        search: "Buscar en documentos",
        searchDetail:
          "Indexa los documentos de este proyecto y la carpeta de trabajo de cada chat, para que las respuestas puedan consultarlos y citarlos.",
        rerank: "Búsqueda más precisa en todas partes",
        rerankDetail:
          "Las búsquedas en la carpeta de trabajo de un chat las verifica un reranker en {{device}} cuando responde a tiempo. Actívalo para hacer lo mismo en todas las búsquedas. Añade 2–3 s por búsqueda y unos 3 GB de memoria mientras se ejecuta.",
        semanticOff:
          "La búsqueda por significado está desactivada en {{device}}, así que la búsqueda solo compara palabras y no se aplica ningún reranker.",
        openSettings: "Abrir Ajustes",
        searchDetailAll:
          "Indexa la carpeta de trabajo de cada chat, para que las respuestas puedan consultarla y citarla."
      },
      subAgents: {
        title: "Subagentes",
        enable: "Permitir que el agente inicie subagentes",
        enableDetail:
          "Los subagentes exploran el código, investigan una pregunta o trabajan en partes separadas en paralelo, cada uno en su propio contexto; sus informes vuelven como resumen. Si está desactivado, el agente lo hace todo él mismo en el chat principal.",
        modelTitle: "Modelo de los subagentes",
        modelSubtitle:
          "Los subagentes pueden usar un modelo distinto al del chat principal; uno más pequeño y rápido suele mantenerlos ágiles y baratos. Elige entre los modelos marcados en Proveedores, la misma lista que en el campo de mensaje.",
        parallelTitle: "Trabajo en paralelo",
        parallelSubtitle:
          "Cuántos subagentes pueden ejecutarse a la vez. Más terminan antes, pero cargan más tu equipo o tu proveedor; los subagentes adicionales esperan en cola.",
        atOnce: "Subagentes a la vez",
        parallelNote:
          "Los subagentes en el mismo servidor local que el modelo principal lo ralentizan, salvo que el servidor atienda varias peticiones a la vez (llama.cpp --parallel 2 o más). Un proveedor aparte o un modelo remoto lo evita."
      },
      shell: {
        title: "Comandos de shell",
        subtitle:
          "Qué pueden hacer por su cuenta los comandos que el agente ejecuta en este proyecto.",
        autoApprove: "Ejecutar todos los comandos sin preguntar",
        autoApproveDetail:
          "Práctico en proyectos de confianza, pero el agente podrá ejecutar cualquier cosa, incluso borrar archivos. Déjalo desactivado para aprobar comandos, o permite los seguros en «Todos los proyectos».",
        sandbox: "Sandbox",
        whenAvailable: "Si está disponible",
        network: "Permitir acceso a internet",
        networkDetail:
          "Si está desactivado, la sandbox no tiene conexión fuera de la lista de registros integrada: los registros npm privados, las fuentes, las CDN y brew necesitan este ajuste (o una aprobación por comando). Las instalaciones de npm, pip y cargo ya funcionan; los comandos de riesgo siguen preguntando. Los servicios de {{device}} (localhost) siguen siendo accesibles, incluidas las bases de datos y los proxies HTTP, salvo los proxies SOCKS/Tor, el puerto TCP de Docker (salvo que el acceso a Docker esté activado) y los puertos de esta app y de tus servidores de modelos configurados.",
        networkDetailLinux:
          "Si está desactivado, la sandbox no tiene conexión fuera de la lista de registros integrada: los registros npm privados, las fuentes, las CDN y brew necesitan este ajuste (o una aprobación por comando). Las instalaciones de npm, pip y cargo ya funcionan; los comandos de riesgo siguen preguntando. Mientras esté desactivado, la sandbox no puede acceder a los servicios de {{device}} (localhost).",
        networkDetailWindows:
          "Si está desactivado, la sandbox queda totalmente sin conexión: Windows no tiene lista de registros permitidos, así que las instalaciones de npm, pip y cargo, los registros privados, las fuentes y las CDN necesitan este ajuste (o una aprobación por comando). Los comandos de riesgo siguen preguntando.",
        localServers: "Permitir servidores locales",
        localServersDetail:
          "Permite que los comandos en la sandbox ejecuten un servidor de desarrollo que el agente puede abrir en el panel del navegador. Un servidor que escucha en todas las interfaces es accesible desde tu red, como uno que inicies tú.",
        dockerAccess: "Permitir acceso a Docker",
        dockerAccessDetail:
          "Permite a los comandos de la sandbox alcanzar el demonio de Docker y leer la configuración de autenticación del registro. El socket es poder a nivel de demonio; si está desactivado, los comandos docker siguen pidiendo salir de la sandbox.",
        dockerAccessDetailLinux:
          "Permite a los comandos de la sandbox usar un demonio de Docker sin root de tu sesión y leer el inicio de sesión del registro. Un demonio de Docker de todo el sistema es accesible desde la sandbox con o sin este interruptor (según tu pertenencia al grupo docker).",
        files: "Archivos del proyecto",
        canChange: "Modificables",
        readOnly: "Solo lectura",
        sandboxNoteMacos:
          "Un límite de macOS alrededor de cada comando: solo puede cambiar archivos dentro de este proyecto, carpetas temporales y cachés de paquetes. «Siempre» se niega a ejecutar un comando cuando la sandbox no puede iniciarse.",
        sandboxNoteLinux:
          "Un límite de Linux alrededor de cada comando: solo puede cambiar archivos dentro de este proyecto, carpetas temporales y cachés de paquetes. «Siempre» se niega a ejecutar un comando cuando la sandbox no puede iniciarse.",
        sandboxNoteWindows:
          "Un límite de Windows alrededor de cada comando: solo puede cambiar archivos dentro de este proyecto, carpetas temporales y cachés de paquetes. «Siempre» se niega a ejecutar un comando cuando la sandbox no puede iniciarse."
      },
      writes: {
        title: "Cambios en archivos",
        subtitle: "Cuándo pregunta el agente antes de cambiar archivos en este proyecto.",
        ask: "Preguntar antes de escribir",
        askHelp:
          "Nunca: el agente trabaja con autonomía. Herramientas arriesgadas: pregunta en las de riesgo medio o alto. Cada escritura: pregunta antes de toda escritura.",
        never: "Nunca",
        risky: "Herramientas arriesgadas",
        every: "Cada escritura"
      },
      deps: {
        title: "Dependencias",
        subtitle: "Límites para los paquetes que instala el agente en este proyecto.",
        blockScripts: "Bloquear scripts de instalación de npm",
        blockScriptsDetail:
          "Los paquetes pueden ejecutar su propio código al instalarse. Con esto activado, las instalaciones usan --ignore-scripts para que nada se ejecute por sorpresa."
      },
      mcp: {
        enable: "Usar conectores en este proyecto",
        enableDetail: "Si está desactivado, no se inicia ningún conector en este proyecto.",
        enableAll: "Usar conectores",
        enableAllDetail: "Si está desactivado, no se inicia ningún conector en ningún chat.",
        appNote: "Los conectores de Ajustes también se aplican aquí."
      },
      skills: {
        enable: "Usar skills en este proyecto",
        enableDetail: "Si está desactivado, no se usa ningún skill en este proyecto.",
        enableAll: "Usar skills",
        enableAllDetail: "Si está desactivado, no se usa ningún skill en ningún chat.",
        appNote: "Los skills de Ajustes también se aplican aquí."
      },
      docsync: {
        enable: "Obtener la documentación del stack de este proyecto",
        enableDetail:
          "Mokun detecta las bibliotecas y versiones que usa este proyecto y descarga su documentación, para que el agente consulte la documentación correcta en lugar de adivinar de memoria."
      },
      ownNote: "Este proyecto usa su propio ajuste.",
      useAppSetting: "Usar el ajuste de la app"
    },
    categories: {
      providers: {
        label: "Proveedores",
        description: "Cuentas, claves de API y los modelos que ofrece el campo de mensaje."
      },
      context: {
        label: "Contexto",
        description: "Cuánta conversación puede ver el modelo a la vez."
      },
      appearance: {
        label: "Apariencia",
        description: "Cómo se ven los chats y cómo aparecen las respuestas."
      },
      chats: {
        label: "Chats y adjuntos",
        description:
          "Dónde se guardan los chats, qué puede llevar un mensaje y cuándo te avisa Mokun."
      },
      activeTools: {
        label: "Herramientas activas",
        description:
          "Las herramientas que cada chat envía al modelo. Una que desactives sigue disponible: Mokun la carga cuando un chat la necesita."
      },
      webSearch: {
        label: "Búsqueda web",
        description:
          "Cómo busca y lee Mokun en la web cuando una pregunta necesita información actual."
      },
      shell: {
        label: "Shell y seguridad",
        description:
          "Comandos de shell que pueden ejecutarse sin preguntar, en todos los proyectos."
      },
      voice: {
        label: "Voz",
        description:
          "Voz, velocidad y micrófono para el modo de conversación y la lectura en voz alta."
      },
      languageServers: {
        label: "Servidores de lenguaje",
        description: "Dale a Mokun la misma comprensión del código que tiene tu editor."
      },
      dataImport: {
        label: "Importar datos",
        description: "Trae recuerdos, chats y proyectos de ChatGPT, Claude y otros asistentes."
      },
      backup: {
        label: "Copia de seguridad",
        description:
          "Haz una copia de los datos de Mokun de {{device}} y comparte tu configuración."
      },
      companion: {
        label: "App complementaria de iOS",
        description:
          "Permite que la app de Mokun para iPhone se conecte a {{device}} a través de tu red local."
      },
      privacy: {
        label: "Privacidad",
        description: "Lo que se queda en tu equipo."
      },
      keyboard: {
        label: "Teclado",
        description: "Atajos predeterminados. Aún no se pueden reasignar en la app de escritorio."
      },
      personalization: {
        label: "Personalización",
        description:
          "Cómo responde Mokun y qué debería saber sobre ti. Esto se suma a las instrucciones propias de Mokun y nunca las sustituye."
      },
      advanced: {
        label: "Avanzado",
        description: "Conexión, modelos en este equipo, ahorro de tokens y el archivo de ajustes."
      },
      skills: {
        label: "Skills",
        description:
          "Conocimiento ya preparado que Mokun usa para una tarea. Disponible en todos los chats; un proyecto puede añadir los suyos o desactivarlos."
      },
      connectors: {
        label: "Conectores",
        description:
          "Apps y servicios que Mokun puede usar, como tu calendario, una base de datos o tu gestor de incidencias. Disponibles en todos los chats; un proyecto puede añadir los suyos o desactivarlos."
      },
      memory: {
        label: "Memoria y búsqueda",
        description:
          "Lo que Mokun recuerda entre tus chats generales y qué documentos puede buscar. Cada proyecto tiene los suyos."
      }
    },
    searchRows: {
      providers: {
        keys: {
          title: "Claves de API",
          subtitle: "Credenciales del proveedor"
        },
        default: {
          title: "Modelo predeterminado",
          subtitle: "Lo usan todos los chats"
        },
        custom: {
          title: "Endpoint personalizado",
          subtitle: "Servidor compatible con OpenAI"
        }
      },
      context: {
        tokens: {
          title: "Tamaño del contexto",
          subtitle: "Tamaño de la ventana del prompt"
        },
        auto: {
          title: "Ajustar al modelo automáticamente",
          subtitle: "Detectar la longitud del contexto automáticamente"
        },
        buffer: {
          title: "Margen reservado para la respuesta",
          subtitle: "Porcentaje del margen de seguridad"
        }
      },
      appearance: {
        theme: {
          title: "Tema",
          subtitle: "Sistema, claro, oscuro"
        },
        language: {
          title: "Idioma",
          subtitle: "El idioma de los menús, ajustes y mensajes de Mokun"
        },
        font: {
          title: "Tamaño del texto"
        },
        tokenCounts: {
          title: "Mostrar uso de tokens"
        },
        reveal: {
          title: "Las respuestas aparecen",
          subtitle: "Fluido o al instante"
        },
        density: {
          title: "Pasos de herramientas",
          subtitle: "Densidad de las filas de herramientas"
        },
        mapLookup: {
          title: "Buscar lugares en línea",
          subtitle: "Mapa de los lugares en las respuestas"
        },
        pet: {
          title: "Mascota de escritorio",
          subtitle: "Taza de café animada que te acompaña"
        },
        inspector: {
          title: "Inspector",
          subtitle: "Automático, siempre u oculto"
        }
      },
      chats: {
        folder: {
          title: "Carpeta de chats",
          subtitle: "Dónde se guardan los chats"
        },
        imageSize: {
          title: "Imagen más grande"
        },
        notifications: {
          title: "Notificaciones",
          subtitle: "Desactivadas, importantes o todas"
        },
        designEverywhere: {
          title: "Calidad de diseño en cada chat"
        },
        defaultDesignSystem: {
          title: "Sistema de diseño predeterminado"
        }
      },
      web: {
        engine: {
          title: "Buscar con",
          subtitle: "Integrada, Exa, DuckDuckGo, Brave, SearXNG"
        },
        brave: {
          title: "Clave de API de Brave Search"
        },
        searxng: {
          title: "URL del servidor SearXNG"
        },
        fetch: {
          title: "Abrir páginas",
          subtitle: "Leer páginas con JavaScript"
        },
        apiKey: { subtitle: "Exa, Brave" }
      },
      shell: {
        allowlist: {
          title: "Prefijos de comandos permitidos",
          subtitle: "Lista de permitidos"
        },
        permissionRules: {
          title: "Reglas de permisos",
          subtitle: "Archivos de permiso, confirmación y denegación"
        }
      },
      voice: {
        voice: {
          title: "Voz de las respuestas"
        },
        speed: {
          title: "Velocidad"
        },
        output: {
          title: "Dispositivo de salida"
        },
        mic: {
          title: "Micrófono del modo de conversación"
        },
        terms: {
          title: "Condiciones de los modelos incluidos"
        }
      },
      backup: {
        export: {
          title: "Exportar datos de Mokun",
          subtitle: "Copia de seguridad en ZIP"
        },
        import: {
          title: "Importar datos de Mokun",
          subtitle: "Combinar o reemplazar"
        },
        rebuildIndex: { subtitle: "De manifiestos en disco" }
      },
      companion: {
        enable: {
          title: "App complementaria de iOS",
          subtitle: "Vinculación por QR"
        },
        port: {
          title: "Puerto de la app complementaria"
        }
      },
      privacy: {
        local: {
          title: "Privacidad con prioridad local",
          subtitle: "Almacén de credenciales, sin cuenta en la nube"
        },
        telemetry: {
          title: "Telemetría",
          subtitle: "CodeGraph desactivado"
        },
        appManagement: {
          title: "Navegador de investigación",
          subtitle: "Navegador de investigación Chrome / Playwright"
        }
      },
      keyboard: {
        shortcuts: {
          title: "Atajos de teclado",
          subtitle: "Atajos predeterminados"
        },
        hotkey: "Atajo"
      },
      adv: {
        timeout: {
          title: "Esperar una respuesta",
          subtitle: "Tiempo de espera de la solicitud"
        },
        retries: {
          title: "Reintentos tras un error",
          subtitle: "Reintentos máximos"
        },
        onDeviceModels: {
          title: "Buscar por significado",
          subtitle: "Modelos de búsqueda en este equipo, recuperación semántica, reranker"
        },
        caveman: {
          title: "Respuestas escuetas",
          subtitle: "Modo cavernícola, experimental"
        },
        toon: {
          title: "Datos de herramientas compactos",
          subtitle: "TOON, experimental"
        },
        export: {
          title: "Exportar ajustes"
        },
        settingsFile: "Archivo de ajustes",
        import: {
          title: "Importar ajustes"
        },
        reset: {
          title: "Restablecer los ajustes predeterminados"
        },
        budget: {
          title: "Presupuesto de la tarea",
          subtitle:
            "Uso de tokens, tiempo y coste (estimación a precio de lista) de la última solicitud"
        },
        harness: {
          title: "Diagnóstico del harness",
          subtitle: "Para desarrolladores"
        }
      },
      customize: {
        memory: {
          auto: {
            title: "Recordar automáticamente",
            subtitle: "Extracción automática de memoria"
          },
          chatSpace: {
            title: "Usar memoria en los chats generales"
          }
        },
        index: {
          search: {
            title: "Buscar en documentos",
            subtitle: "Índice de documentos, carpetas de trabajo"
          },
          rerank: {
            title: "Búsqueda más precisa en todas partes",
            subtitle: "Reranker en este equipo"
          }
        },
        subagents: {
          title: "Subagentes",
          subtitle: "Modelo, límite en paralelo"
        },
        security: {
          sandbox: {
            title: "Sandbox de shell",
            subtitle: "Aprobación automática, red, sistema de archivos"
          },
          writes: {
            title: "Preguntar antes de escribir",
            subtitle: "Revisión de escrituras"
          },
          hooks: {
            title: "Hooks del proyecto"
          },
          skillHooks: {
            title: "Hooks de skills aprobados"
          },
          npm: {
            title: "Scripts de instalación de npm",
            subtitle: "Cadena de suministro, dependencias nuevas"
          }
        },
        mcp: {
          title: "Conectores"
        },
        skills: {
          title: "Skills"
        },
        docsync: {
          subtitle: "Documentación de bibliotecas para el stack del proyecto"
        }
      },
      personalization: {
        length: "Respuestas breves, equilibradas o detalladas",
        tone: "Desenfadado, cercano o neutro",
        language: "Seguir mi idioma o usar uno fijo"
      }
    },
    diagnostics: {
      title: "Diagnóstico",
      subtitle: "Cuántas veces tuvo que intervenir el harness del agente en este chat.",
      normalizations: "Normalizaciones",
      fidelityWarnings: "Avisos de fidelidad",
      demotions: "Degradaciones",
      rollbacks: "Reversiones",
      recoveryEvents: "Eventos de recuperación",
      verdicts: "Redirigir / bloquear / denegar",
      disconnected: "Conéctate a un runtime para ver los contadores del harness.",
      forDevelopers: "Para desarrolladores"
    },
    budget: {
      title: "Presupuesto de la tarea",
      subtitle:
        "Tokens y tiempo de la última solicitud según el proveedor. Los costes aparecen cuando el proveedor los envía; los endpoints alojados pueden mostrar una estimación a precio de lista (≈).",
      thisSubmit: "Este envío (tokens según el proveedor)",
      tokenSplit: "{{total}} ({{prompt}} de prompt + {{completion}} de respuesta)",
      turns: "Turnos",
      workTime: "Tiempo de trabajo",
      underMinute: "< 1 min",
      minutes: "{{minutes}} min",
      empty: "Aún no hay uso registrado; se completa durante una generación.",
      incomplete: "Incompleto: algunos turnos no tienen datos de uso del proveedor",
      thisSession: "Esta sesión"
    },
    settingsFile: {
      title: "Archivo de ajustes",
      unavailable: "Los ajustes no están disponibles",
      exportFailed: "Error al exportar",
      exported: "Ajustes exportados",
      imported: "Ajustes importados",
      resetFailed: "Error al restablecer",
      resetDone: "Ajustes restablecidos",
      move: "Pasar los ajustes a otro equipo",
      moveDetail:
        "Las claves de API nunca se escriben en el archivo. Al importar, el archivo se combina con tus ajustes actuales y se conservan tus claves de API guardadas.",
      export: "Exportar ajustes…",
      import: "Importar ajustes…",
      importLabel: "Importar JSON de ajustes",
      reset: "Restablecer los ajustes predeterminados",
      resetDetail:
        "Conserva tus proveedores y claves de API. Todo lo demás, incluidos los comandos permitidos, vuelve a como viene Mokun de serie.",
      resetting: "Restableciendo…",
      resetButton: "Restablecer ajustes",
      resetConfirmTitle: "¿Restablecer los ajustes?",
      resetConfirmMessage:
        "Restablece las preferencias a sus valores predeterminados. Se conservan las claves de API y las URL de los proveedores. Se borran los modelos asignados a roles.",
      resetConfirmButton: "Restablecer",
      importConfirmTitle: "¿Importar estos ajustes?",
      importConfirmMessage:
        "El archivo reemplaza tus comandos de shell permitidos y cualquier otro ajuste que contenga. Se conservan tus claves de API guardadas.",
      importConfirmButton: "Importar"
    },
    allowedCommands: {
      title: "Comandos permitidos",
      updateFailed: "Error al actualizar",
      empty: "No hay comandos permitidos",
      emptyDetail: "Cada comando de shell requerirá aprobación.",
      listLabel: "Comandos permitidos",
      remove: "Quitar {{command}}",
      removeHint: "Quitar {{command}} de la lista de permitidos",
      note: "Los comandos que empiezan por uno de estos prefijos se ejecutan sin preguntar; para todo lo demás aparece un diálogo de aprobación. Fuera de la sandbox, los comandos destructivos (como rm -rf) siempre preguntan, aunque estén permitidos aquí; dentro se ejecutan y se pueden deshacer con «Restaurar punto de control».",
      addPrefix: "Añadir un prefijo",
      addLabel: "Añadir comando permitido",
      placeholder: "p. ej., npm test, git status",
      alwaysNote:
        "Elegir «Permitir siempre» en un diálogo de aprobación añade el prefijo aquí. Un proyecto puede omitir las aprobaciones por completo en «Este proyecto»."
    },
    appearance: {
      title: "Apariencia",
      theme: "Tema",
      language: "Idioma",
      languageSystem: "Idioma del sistema",
      languageRestart: "Mokun cambiará al nuevo idioma cuando se reinicie.",
      system: "Sistema",
      light: "Claro",
      dark: "Oscuro",
      smooth: "Fluido",
      instant: "Al instante",
      compact: "Compacto",
      standard: "Estándar",
      detailed: "Detallado",
      textSize: "Tamaño del texto",
      tokenUsage: "Mostrar uso de tokens",
      tokenUsageDetail: "Muestra bajo el campo de mensaje cuántos tokens usó un mensaje.",
      reveal: "Las respuestas aparecen",
      toolSteps: "Pasos de herramientas",
      mapLookup: "Buscar lugares en línea",
      mapLookupDetail:
        "Muestra un mapa de los lugares en las respuestas. Los nombres de los lugares se envían a OpenStreetMap (Windows, Linux) o a Apple Maps (Mac).",
      pet: "Mascota de escritorio",
      petDetail:
        "Una tacita de café junto al campo de mensaje que reacciona a lo que hace el agente."
    },
    backup: {
      title: "Copia de seguridad local",
      subtitle:
        "Guarda en un solo archivo todos los chats, proyectos, recuerdos y ajustes de {{device}}.",
      includeLogs: "Incluir registros de la app",
      includeTraces: "Incluir trazas de depuración",
      row: "Copia y restauración",
      unavailable:
        "La exportación e importación de copias se hacen en la app de escritorio de Mokun. No están disponibles en esta vista previa del navegador.",
      exporting: "Exportando copia…",
      exportFailed: "Error al exportar la copia",
      saved: "Copia guardada",
      export: "Exportar datos de Mokun…",
      merging: "Importando (combinar)…",
      mergeFailed: "Error al importar (combinar)",
      merged: "Copia importada (combinada)",
      importMerge: "Importar (combinar)…",
      replaceTitle: "Importar y reemplazar",
      encrypt: "Proteger con contraseña",
      encryptDetail:
        "Cifra el archivo y guarda los chats tal como están. La contraseña no se puede recuperar y, sin ella, la copia de seguridad no se puede abrir.",
      plainDetail:
        "El archivo no está cifrado. El texto de los chats que parece una clave o un token se reemplaza por un marcador, por lo que los chats restaurados pueden diferir.",
      password: "Contraseña de la copia",
      passwordRepeat: "Repetir contraseña",
      passwordMismatch: "Las contraseñas no coinciden.",
      passwordShort: "Usa al menos 8 caracteres.",
      scopeNote:
        "Incluye: chats, adjuntos, recuerdos, ajustes y los planes de trabajo de tus proyectos. No incluye: claves de API, checkpoints (demasiado grandes) ni el índice de conocimiento (se reconstruye cuando hace falta).",
      importPassword: "Contraseña de esta copia",
      importPasswordNeeded:
        "Esta copia de seguridad está protegida con contraseña. Escríbela y vuelve a importar.",
      importPasswordWrong:
        "Esa contraseña no abre la copia de seguridad. Compruébala y vuelve a importar.",
      plansWaiting:
        "Los planes de tareas de carpetas de proyecto que aún no están en {{device}} se conservan. Vuelven cuando abres esas carpetas.",
      replaceDetail:
        "Sobrescribe los chats coincidentes y reemplaza los recuerdos. Es todo o nada: si algo falla, tus datos quedan como estaban. Los chats locales adicionales se conservan.",
      replaceHint:
        "Sobrescribe los chats coincidentes y reemplaza los recuerdos. Si algo falla, no cambia nada.",
      replaceLabel: "Importar y reemplazar",
      replacing: "Importando (reemplazar)…",
      replaceFailed: "Error al importar (reemplazar)",
      replaced: "Copia importada (reemplazada)",
      importReplace: "Importar (reemplazar)…",
      replaceConfirmTitle: "¿Reemplazar los datos locales de Mokun?",
      replaceConfirmMessage:
        "Sobrescribe los chats coincidentes y reemplaza los recuerdos. Es todo o nada: si algo falla, tus datos quedan como estaban. Los chats locales adicionales se conservan.",
      replaceConfirmButton: "Reemplazar",
      includeLsp: "Incluir datos del servidor de lenguaje"
    },
    chatFolder: {
      title: "Carpeta de chats",
      default: "Ubicación predeterminada de Mokun. Los chats siempre se guardan.",
      useDefault: "Usar predeterminada",
      choose: "Elegir…",
      pickerTitle: "Elegir una carpeta para los chats"
    },
    defaultDesignSystem: {
      title: "Sistema de diseño predeterminado",
      detail:
        "Los diseños sin sistema propio parten de este, y los chats también mientras Calidad de diseño en cada chat esté activada."
    },
    companion: {
      title: "App complementaria de iOS",
      starting: "Iniciando…",
      running: "En ejecución en el puerto {{port}}",
      notRunning: "No está en ejecución",
      firewallWindows:
        "Es posible que el Firewall de Windows pregunte si Node.js puede aceptar conexiones: permite solo redes privadas, nunca públicas.",
      firewallLinux:
        "Si hay un firewall activo (ufw, firewalld), permite TCP {{port}} solo desde tu LAN o tailnet.",
      allow: "Permitir la app complementaria de iOS",
      endpointLan: "LAN",
      endpointNetwork: "Red",
      desktopOnly: "Disponible en la app de escritorio de Mokun.",
      previewNote:
        "La app de escritorio de Mokun inicia el servicio de la app complementaria. No está disponible en esta vista previa del navegador.",
      portRange: "Elige un puerto entre 1024 y 65535.",
      network: "Permitir conexiones desde otros dispositivos",
      networkDetail:
        "Escucha en todas las interfaces de red para que un teléfono de tu LAN o tailnet pueda conectarse. Desactivado: solo {{device}} (127.0.0.1).",
      loopbackNote:
        "Solo escucha en {{device}}. Activa «Permitir conexiones desde otros dispositivos» para vincular un teléfono a través de tu LAN o tailnet.",
      noAddress:
        "No se encontró ninguna dirección de red. Conéctate a una LAN o tailnet para vincular un teléfono.",
      port: "Puerto",
      portLabel: "Puerto de la app complementaria",
      networkNote:
        "La app complementaria escucha en todas las interfaces. Mantén el puerto accesible solo en tu red de confianza; nunca lo redirijas a internet. El modelo y las claves de API se quedan en {{device}}.",
      localNote:
        "La app complementaria escucha solo en {{device}}. Para vincular un teléfono necesitas «Permitir conexiones desde otros dispositivos»; después, mantén el puerto accesible solo en tu red de confianza. El modelo y las claves de API se quedan en {{device}}.",
      copyAddress: "Copiar dirección ({{label}})",
      qrLabel: "Código QR de vinculación",
      audit: {
        approved: "aprobado",
        connected: "conectado",
        disconnected: "desconectado",
        lockedOut: "bloqueado",
        authFailed: "error de autenticación"
      },
      recent: "Conexiones recientes",
      pairTitle: "Vincula tu iPhone",
      qrScan: "Escanea con la app complementaria de Mokun",
      codeExpiresIn: "El código sirve una sola vez y caduca en {{time}}.",
      codeExpired: "El código ha caducado. Crea uno nuevo para vincular un teléfono.",
      newCode: "Código nuevo",
      copyLink: "Copiar enlace de vinculación",
      recentDetail: "Qué teléfono se conectó y cuál aprobó una solicitud.",
      devices: {
        title: "Dispositivos vinculados",
        detail:
          "Al revocar un teléfono se desconecta al instante; deberá vincularse de nuevo con un código nuevo.",
        none: "Aún no hay ningún teléfono vinculado.",
        lastSeen: "Visto por última vez {{when}}",
        neverConnected: "Nunca se ha conectado",
        revoke: "Revocar",
        revokeAll: "Revocar todos los dispositivos",
        revokeAllHint: "Todos los teléfonos vinculados se desconectan y deben vincularse de nuevo."
      },
      codeChats: "Permitir chats de código desde el iPhone",
      codeChatsDetail:
        "Tu iPhone puede abrir y continuar chats de código en tus repositorios, y crear otros nuevos. Cuando lo pide, Mokun inicia ese proyecto en {{device}}."
    },
    projectGroup: {
      group: "Este proyecto · {{project}}",
      scopeAll: "Todos los proyectos",
      scopeAllHelp: "En todos los proyectos.",
      scopeThis: "Este proyecto",
      appliesTo: "Se aplica a",
      empty: "Abre un proyecto para ver sus ajustes.",
      place: "Este proyecto › {{pane}}",
      scopeProject: "Solo para {{project}}.",
      scopeOpen: "Solo para el proyecto abierto.",
      subtitle: "{{subtitle}}. {{scope}}"
    },
    generic: {
      loading: "Cargando ajustes…",
      unavailable: "Los ajustes no están disponibles",
      noRecord: "El runtime no devolvió los ajustes."
    },
    importedHooks: {
      noteUntrusted:
        "Sin aprobar: estos hooks importados no se ejecutan. Revisa los comandos y luego apruébalos.",
      noteChanged:
        "Cambiaron desde que los aprobaste: los hooks importados están desactivados. Revisa los comandos y luego apruébalos.",
      approved: "Aprobados",
      changed: "Modificados",
      notApproved: "Sin aprobar",
      nothing: "Nada que aprobar",
      title: "Importados de Claude Code",
      jsonLabel: "JSON de los hooks importados (solo lectura)",
      approveHint: "Permitir que exactamente estos comandos se ejecuten en este proyecto",
      approving: "Aprobando",
      approve: "Aprobar hooks importados",
      note: "Leídos de los ajustes de Claude Code y traducidos a nombres de herramientas de Mokun. Edítalos en esos archivos; Mokun nunca los escribe. Cualquier cambio los desactiva hasta que vuelvas a aprobarlos."
    },
    index: {
      loadError: "El estado del índice no está disponible: conéctate al runtime de Mokun.",
      title: "Carpetas indexadas",
      searchOffTitle: "La búsqueda de documentos está desactivada",
      searchOffText:
        "Activa Buscar en documentos arriba para indexar los documentos de este proyecto y las carpetas de trabajo de tus chats.",
      nothingTitle: "Aún no hay nada indexado",
      nothingText:
        "Mokun puede buscar en tus documentos y citarlos en las respuestas: PDF, Word, Excel, diapositivas y notas. Elige una carpeta de trabajo en un chat o añade documentos a un proyecto. Mokun los indexa en segundo plano y todo se queda en {{device}}.",
      loading: "Cargando el estado del índice",
      resume: "Reanudar",
      pause: "Pausar",
      progress: "Progreso de la indexación",
      searchable: "Listo para buscar",
      unreadable_one: "No se pudo leer {{count}} archivo",
      unreadable_other: "No se pudieron leer {{count}} archivos",
      unreadable_many: "No se pudieron leer {{count}} de archivos",
      notIndexed: "Aún sin indexar",
      openFile: "Abrir {{file}}",
      andMore_one: "y {{count}} más",
      andMore_other: "y {{count}} más",
      andMore_many: "y {{count}} más",
      searchOffTextAll:
        "Activa Buscar en documentos arriba para indexar las carpetas de trabajo de tus chats."
    },
    lsp: {
      title: "Servidores de lenguaje",
      installed: "Instalado",
      installFailed: "Error al instalar",
      whatIsThis: "¿Qué es esto?",
      whereFrom: "De dónde viene",
      whereFromBody:
        "Si tu proyecto tiene su propio servidor en node_modules, Mokun usa ese: su versión coincide con la de tu proyecto. Si no, Mokun usa la copia que instaló para ti. No se instala nada de forma global ni se incluye nada en la app, así que el servidor nunca queda obsoleto ni entra en conflicto con tus herramientas.",
      explainer:
        "Un servidor de lenguaje es un programa en segundo plano que entiende de verdad un lenguaje; es lo mismo que hace funcionar «Ir a la definición» en VS Code. Con uno instalado, Mokun encuentra cada llamada real a una función en lugar de adivinar con búsquedas de texto, y ve los errores de tipos justo después de una edición. Es opcional: sin él, Mokun recurre a la búsqueda de texto y te lo indica. Solo necesitas los lenguajes que de verdad usas.",
      ready: "Listo",
      installing: "Instalando…",
      install: "Instalar",
      copied: "Copiado al portapapeles: {{command}}",
      copyCommand: "Copiar comando",
      docs: "Documentación de {{server}}",
      checking: "Revisando…",
      empty: "No hay servidores de lenguaje configurados.",
      usedHere: "se usa en este proyecto",
      diagnosticsOnly: "solo diagnósticos",
      source: {
        project: "Proyecto",
        managed: "Instalado por Mokun",
        path: "Sistema"
      },
      detailOrigin: "{{types}} · {{origin}}",
      detailNotInstalled: "{{types}} · no instalado",
      detailToolchain: "{{types}} · viene con su toolchain: {{command}}",
      seeDocs: "consulta la documentación",
      infoWhatTitle: "Qué es",
      infoWhat:
        "Un pequeño programa en segundo plano que entiende un lenguaje de programación, el mismo componente que hay detrás de «Ir a la definición» y del subrayado rojo de errores en VS Code. Usa un protocolo estándar (LSP), así que Mokun puede iniciar cualquiera de ellos.",
      infoWhyTitle: "Por qué Mokun necesita uno",
      infoWhy:
        "La búsqueda de texto compara letras; un servidor de lenguaje entiende el significado. Si dos clases tienen un método llamado handleClick, grep encuentra ambos y no puede decirte cuál se llama dónde. El servidor resuelve el enlace real, así que Mokun encuentra todas las llamadas antes de renombrar o eliminar algo, y avisa de los errores de tipos justo después de una edición en lugar de en la siguiente compilación.",
      infoNoneTitle: "Si no instalas nada",
      infoNone:
        "Mokun sigue funcionando. Recurre a la búsqueda de texto y lo indica en el resultado de la herramienta, en lugar de fingir que un símbolo no tiene llamadas."
    },
    model: {
      title: "Modelo",
      subtitle: "Modelo activo para las nuevas generaciones.",
      none: "No hay modelos disponibles",
      filter: "Filtrar modelos",
      search: "Buscar modelos…",
      noMatch: "No hay modelos que coincidan",
      inChat: "En el chat",
      switching: "Cambiando…"
    },
    activeTools: {
      sentWithEveryChat: "Se envía con cada chat",
      tokensOfTotal: "{{on}} de {{all}}",
      thousandsOfTokens: "{{value}}k tokens",
      tokens_one: "{{count}} token",
      tokens_other: "{{count}} tokens",
      tokens_many: "{{count}} de tokens",
      loading: "Cargando herramientas…",
      groups: {
        files: "Archivos",
        web: "Web",
        artifacts: "Páginas y pizarras",
        word: "Word",
        spreadsheets: "Excel",
        presentations: "PowerPoint",
        officeEdits: "Editar archivos de Office",
        analysis: "Análisis de datos",
        tasks: "Tareas",
        code: "Shell y comprobaciones",
        integrations: "Conectores",
        whiteboards: "Pizarras",
        browser: "Control del navegador"
      }
    },
    officePack: {
      checking: "Revisando…",
      install: "Instalar…",
      confirmLabel: "¿Instalar el paquete de renderizado de Office?",
      confirmText:
        "LibreOffice {{version}}: {{cost}}. Se queda en la carpeta propia de Mokun y puedes quitarlo aquí.",
      download: "Descargar e instalar"
    },
    sandbox: {
      windows: "Sandbox de Windows",
      os: "Sandbox del sistema",
      setupFailed: "Error en la configuración: {{error}}",
      cancelled: "La configuración se canceló en la solicitud de administrador.",
      active:
        "{{helper}} está activo en {{device}}: los comandos de todos los proyectos se ejecutan dentro.",
      requiredNotReady:
        "{{helper}} no está listo en {{device}}: los comandos locales se rechazan en todos los proyectos hasta que lo esté.",
      notReady: "{{helper}} no está listo: los comandos se ejecutan sin sandbox.",
      settingUp: "Configurando…",
      setUp: "Configurar sandbox",
      loopbackClosed: "Los comandos no pueden acceder a servidores que se ejecutan en este equipo.",
      allowLocalServers: "Permitir servidores locales",
      checking: "Revisando…",
      recheck: "Volver a comprobar"
    },
    permissions: {
      addLabel: "Añadir regla de permisos",
      kind: "Tipo",
      kindLabel: "Tipo de regla",
      decisionRule: {
        deny: "Regla de denegación",
        ask: "Regla de confirmación",
        allow: "Regla de permiso"
      },
      decisionRules: {
        deny: "Reglas de denegación",
        ask: "Reglas de confirmación",
        allow: "Reglas de permiso"
      },
      settingsFile: "Archivo de ajustes",
      writeTo: "Escribir en {{path}}",
      ruleLabel: "Regla de permisos",
      rulePlaceholder: "Regla (p. ej., Bash(npm test:*), Read(./secrets/**), mcp__github)",
      removeRule: "Quitar la regla {{rule}}",
      readOnlyRule: "Regla de solo lectura",
      readOnlyHint: "Solo lectura: esta capa no se edita desde Ajustes",
      notLoaded: "No cargado",
      noRules: "Sin reglas",
      ruleCount_one: "{{count}} regla",
      ruleCount_other: "{{count}} reglas",
      ruleCount_many: "{{count}} de reglas",
      title: "Reglas de permisos",
      subtitle:
        "Reglas de permiso, confirmación y denegación de los archivos de permisos de Mokun y de los ajustes de Claude Code. La denegación prevalece sobre la confirmación y esta sobre el permiso; el orden de las reglas no importa.",
      note: "Aquí se editan las reglas de tu archivo de usuario y del archivo local de este proyecto. Los archivos administrados, los compartidos del proyecto y los de Claude Code son de solo lectura: edítalos a mano. Solo los ajustes de usuario o administrados pueden conceder acceso: las reglas de permiso y el modo predeterminado de archivos del proyecto, locales o importados se ignoran.",
      defaultMode: "Modo predeterminado",
      files: "Archivos",
      filesLabel: "Archivos de permisos",
      present: "Existe",
      notPresent: "No existe",
      rules: "Reglas",
      empty:
        "No hay reglas de permisos. Las aprobaciones siguen el modo de aprobación de la sesión y los comandos permitidos de arriba.",
      addRule: "Añadir regla",
      ignoredTitle: "Reglas de permiso ignoradas ({{count}})",
      ignoredSubtitle:
        "Encontradas en archivos del proyecto o importados. Solo los ajustes de usuario o administrados pueden conceder permisos, así que estas no tienen efecto.",
      ignoredLabel: "Reglas de permiso ignoradas"
    },
    privacy: {
      onDevice: "En este dispositivo",
      localFirst: "Prioridad local",
      localFirstDetail:
        "Mokun prioriza lo local. Los chats, la memoria y los archivos de proyecto se quedan en {{device}}. Las claves API de los proveedores se guardan en «{{store}}», no en el JSON del proyecto.",
      noAccount: "No se necesita cuenta en la nube de Mokun",
      providersOnly: "Los proveedores de LLM en la nube solo reciben lo que envías en ese chat",
      noReporting: "Sin informes de uso",
      noReportingDetail:
        "El índice de código (CodeGraph) funciona con los informes de uso desactivados. Los números de tokens y de progreso de la app se calculan en este dispositivo y nunca se envían a ninguna parte.",
      webPages: "Páginas web",
      browser: "Navegador incluido",
      browserDetail:
        "Para leer páginas web, Mokun usa su propio navegador incluido, no el Chrome que tienes instalado.",
      perProject: "Por proyecto",
      perProjectSubtitle: "Lo que Mokun recuerda y aprende se decide por proyecto.",
      memory: "Memoria",
      memoryDetail: "Datos y preferencias duraderos entre chats.",
      memoryButton: "Memoria de este proyecto…"
    },
    hooks: {
      noteUntrusted:
        "Sin aprobar: estos hooks no se ejecutan. Revisa los comandos y pulsa Guardar para aprobarlos.",
      noteChanged:
        "Cambió desde que lo aprobaste: los hooks están desactivados. Revisa los comandos y pulsa Guardar para aprobar.",
      savedApproved: "Hooks guardados y aprobados.",
      saved: "Hooks guardados.",
      importedApproved: "Hooks importados aprobados.",
      title: "Hooks del proyecto",
      subtitle:
        "Comandos que se ejecutan automáticamente en ciertos momentos del trabajo del agente (por ejemplo, antes de un commit). Se guardan en .mokun/hooks.json de este proyecto.",
      saving: "Guardando",
      save: "Guardar",
      jsonLabel: "JSON de los hooks del proyecto",
      insertTemplate: "Insertar plantilla",
      note: "Eventos admitidos: SessionStart, UserPromptSubmit, PreToolUse, PostToolUse, PostToolUseFailure, PostToolBatch, Stop. Los eventos de herramientas admiten valores de matcher como shell_exec, workspace_write o shell_exec|shell_start. El código de salida 2 bloquea; el JSON de stdout puede devolver decision/block o additionalContext. Los hooks ejecutan comandos de shell con todo tu entorno, así que un archivo de hooks de un repositorio clonado o de una edición del agente permanece desactivado hasta que lo guardes aquí."
    },
    projectIndex: {
      rebuilt_one: "Índice de proyectos reconstruido ({{count}} proyecto)",
      rebuilt_other: "Índice de proyectos reconstruido ({{count}} proyectos)",
      rebuilt_many: "Índice de proyectos reconstruido ({{count}} de proyectos)",
      failed: "Error al reconstruir",
      title: "Índice de proyectos",
      rebuild: "Reconstruir índice",
      detail:
        "Solo hace falta si faltan proyectos en la lista; la reconstruye a partir de las carpetas de proyecto del disco.",
      hint: "Examinar la carpeta Projects y reconstruir index.json a partir de los manifiestos del disco",
      rebuilding: "Reconstruyendo…"
    },
    rolePicker: {
      modelRequired: "{{provider}} · se necesita un modelo",
      withModel: "{{provider}} · {{model}}",
      defaultModel: "modelo predeterminado",
      sameAsChat: "Igual que el chat",
      hint: "Esta lista se llena al marcar modelos en Proveedores.",
      manage: "Gestionar modelos…",
      unchecked: "{{provider}} · no marcado en Proveedores",
      defaultProvider: "Proveedor predeterminado",
      model: "Modelo",
      helpersUse: "Los subagentes usarán: {{model}}",
      helperModel: "Modelo de los subagentes"
    },
    field: {
      sandboxEnforced:
        "Lo impone la app de escritorio: el nivel mínimo de la sandbox no se puede rebajar.",
      sandboxEnforcedHelp:
        "La sandbox del sistema es obligatoria (require) en la app de escritorio",
      secretDesktopOnly: "La app de escritorio lo guarda en el almacén de credenciales del sistema."
    },
    view: {
      searchLabel: "Buscar en los ajustes",
      search: "Buscar",
      clearSearch: "Borrar búsqueda",
      noMatching: "No hay ajustes que coincidan",
      matching_one: "{{count}} ajuste coincidente",
      matching_other: "{{count}} ajustes coincidentes",
      matching_many: "{{count}} de ajustes coincidentes",
      showingFirst: "Se muestran los primeros {{shown}} de {{total}} resultados",
      matches: "Resultados",
      settings: "Ajustes",
      category: "Categoría de ajustes",
      results: "Resultados de búsqueda",
      open: "Abrir {{category}}",
      noMatches: "Prueba otra palabra clave: la búsqueda abarca nombres y categorías de ajustes.",
      noMatchesTitle: "Sin coincidencias"
    },
    share: {
      checkFailed: "Error al comprobar la exportación",
      exportFailed: "Error al exportar",
      exported: "Configuración exportada",
      previewFailed: "Error en la vista previa",
      notSetupFile: "No es un archivo de configuración de Mokun",
      title: "Compartir configuración",
      row: "Skills, comandos, subagentes y conectores",
      rowDetail:
        "Pásalos a otra persona, sin tus claves. Se buscan secretos antes de escribir el archivo: las claves y tokens de los conectores nunca se incluyen; lo demás que parezca secreto lo decides tú. Los hooks y conectores importados permanecen desactivados hasta que los apruebes.",
      export: "Exportar configuración…",
      import: "Importar configuración…",
      working: "Trabajando…",
      exportGroup: "Exportar configuración",
      skill: "Skill · {{name}}",
      command: "Comando · /{{name}}",
      agent: "Automatización · {{name}}",
      mcpServer: "Conector · {{name}}",
      hooks_one: "Hooks · {{count}} comando",
      hooks_other: "Hooks · {{count}} comandos",
      hooks_many: "Hooks · {{count}} de comandos",
      hooksHelp: "Quien los reciba tendrá que aprobarlos antes de que se ejecuten.",
      leftOut: "Excluido: {{message}}",
      decisionFor: "Decisión para {{location}}",
      leaveOut: "Excluirlo",
      leaveOutTitle: "Excluir",
      include: "Incluirlo tal cual",
      includeTitle: "Incluir",
      decide_one: "Resolver {{count}} hallazgo",
      decide_other: "Resolver {{count}} hallazgos",
      decide_many: "Resolver {{count}} de hallazgos",
      exportButton: "Exportar…",
      importGroup: "Importar configuración",
      item: "{{kind}} · {{name}}: {{status}}",
      status: {
        unchanged: "ya existe",
        conflict: "difiere del tuyo",
        new: "nuevo"
      },
      replaceMine: "Reemplazar mi versión",
      importButton: "Importar"
    },
    inspector: {
      title: "Inspector",
      subtitle:
        "Cuándo se muestra el inspector de la derecha. Automático sigue el ancho de la ventana.",
      label: "Visibilidad del inspector",
      auto: "Automático",
      shown: "Mostrar siempre",
      hidden: "Ocultar siempre"
    },
    skillHooks: {
      revoked:
        "Se revocó la aprobación de «{{skill}}»: sus hooks están desactivados hasta que vuelvas a permitirlos.",
      notApproved: "«{{skill}}» no estaba aprobado.",
      title: "Hooks de skills aprobados",
      subtitle: "Paquetes de skills cuyos comandos de hook permitiste en este proyecto.",
      count_one: "{{count}} aprobación",
      count_other: "{{count}} aprobaciones",
      count_many: "{{count}} de aprobaciones",
      note: "La aprobación fija una versión exacta del paquete; cualquier cambio en el paquete vuelve a preguntar. Al revocarla, los hooks del skill se desactivan de inmediato y Mokun vuelve a preguntar la próxima vez que se active el skill.",
      empty:
        "No hay hooks de skills aprobados. Mokun pregunta antes de que los hooks de un skill se ejecuten por primera vez.",
      listLabel: "Hooks de skills aprobados",
      noPath: "Ruta del paquete no registrada",
      revokeLabel: "Revocar {{skill}}",
      revoking: "Revocando…",
      revoke: "Revocar",
      revokeConfirmTitle: "¿Revocar los hooks de {{skill}}?",
      revokeConfirmMessage:
        "Sus comandos de hook dejan de ejecutarse en este proyecto. Mokun volverá a preguntar la próxima vez que el skill esté activo."
    },
    voice: {
      speechOutput: "Salida de voz",
      voice: "Voz de las respuestas",
      voicesFailed: "No se pudieron cargar las voces.",
      notInstalled: "No instalado",
      speed: "Velocidad",
      preview: "Vista previa",
      playSample: "Reproducir muestra",
      sample: "Así suena Mokun.",
      output: "Salida",
      systemDefault: "Predeterminado del sistema",
      talkMode: "Modo de conversación",
      microphone: "Micrófono",
      terms: "Condiciones de los modelos incluidos",
      read: "Leer",
      audioDevices: "Dispositivos de audio",
      refresh: "Actualizar"
    },
    jsonBackup: {
      notObject: "El archivo de ajustes debe ser un objeto JSON"
    },
    sharedMemoryHeading: "Memoria",
    sharedSearchHeading: "Búsqueda",
    sharedMemoryCodeNote: "Un proyecto de código tiene su propia memoria.",
    sharedOpenProjectMemory: "Abrir la memoria del proyecto",
    welcome: {
      title: "Bienvenida",
      replay: "Mostrar la bienvenida de nuevo",
      onboarding: "Onboarding",
      replayDetail: "Repite el recorrido del primer inicio. No cambia ningún ajuste.",
      show: "Mostrar"
    }
  },
  fr: {
    common: {
      off: "Désactivé",
      on: "Activé",
      always: "Toujours",
      loading: "Chargement…",
      add: "Ajouter",
      remove: "Retirer",
      cancel: "Annuler",
      dangerZone: "Zone de danger",
      increase: "Augmenter {{label}}",
      decrease: "Diminuer {{label}}",
      infoSection: "{{title}} : {{body}}"
    },
    schema: {
      search: {
        label: "Rechercher avec",
        builtin: "Recherche multiple intégrée"
      },
      context: {
        title: "Contexte",
        autoDetect: "S’adapter au modèle automatiquement",
        autoDetectHelp:
          "Utilise la taille de contexte indiquée par le serveur pour le modèle actif. Désactivez pour fixer une limite ci-dessous.",
        size: "Taille du contexte",
        buffer: "Marge réservée à la réponse",
        noteSummarize:
          "Quand un chat approche de la limite, les anciens messages sont résumés pour que la conversation puisse continuer.",
        noteComposer: "Le modèle et son niveau de réflexion se choisissent dans le champ de saisie."
      },
      chats: {
        title: "Chats et pièces jointes",
        noteRestart: "Le nouveau dossier sera utilisé après le redémarrage de Mokun.",
        largestImage: "Image la plus grande",
        noteScale: "Les images plus grandes sont réduites avant d’être envoyées au modèle.",
        notifications: "Notifications",
        notificationsHelp:
          "Importantes : un chat a besoin de vous, ou une exécution a échoué ou s’est arrêtée avant la fin. Toutes : aussi quand une réponse est prête.",
        important: "Importantes",
        all: "Toutes",
        designEverywhere: "Qualité de design dans chaque chat",
        designEverywhereDetail:
          "Les présentations, documents et pages créés dans un chat avec un modèle cloud suivent les consignes de l’onglet Design. Les modèles locaux gardent les consignes allégées, mesurées aussi bonnes et plus rapides.",
        loginItem: "Ouvrir Mokun à l’ouverture de session",
        loginItemDetail: "Garde les automatisations planifiées actives dans la zone de notification"
      },
      office: {
        title: "Rendu Office",
        subtitle:
          "Facultatif : LibreOffice pour les aperçus Word, Excel et PowerPoint et les anciens fichiers .doc/.xls/.ppt. Téléchargé uniquement à votre demande."
      },
      web: {
        title: "Recherche web",
        noteBuiltin:
          "Interroge plusieurs moteurs de recherche à la fois sur {{device}} et classe les résultats ensemble. Aucun compte ni clé requis.",
        noteExa:
          "Exa trouve des pages par leur sens plutôt que par mots-clés. Fonctionne sans clé ; une clé relève les limites.",
        apiKey: "Clé d’API",
        optional: "Facultatif",
        braveKeyPlaceholder: "Clé d’API Brave Search",
        serverUrl: "URL du serveur",
        noteDuckDuckGo:
          "Sans clé. En cas d’échec, Mokun bascule automatiquement sur un autre moteur."
      },
      reading: {
        title: "Lecture des pages",
        subtitle:
          "Certaines pages n’affichent leur contenu qu’après avoir exécuté du JavaScript. Mokun charge d’abord les pages rapidement et ne les ouvre dans un navigateur que si nécessaire.",
        openPages: "Ouvrir les pages",
        auto: "Automatiquement (recommandé)",
        alwaysBuiltin: "Toujours dans le navigateur intégré",
        builtinWhenNeeded: "Navigateur intégré si nécessaire",
        crawl4ai: "Crawl4AI si nécessaire",
        never: "Ne jamais exécuter JavaScript"
      },
      browserPane: {
        title: "Panneau du navigateur",
        developerMode: "Mode développeur",
        developerModeDetail:
          "Permet à l’agent de lire la console et le journal réseau du panneau du navigateur et d’exécuter du JavaScript dans la page. L’exécution de JavaScript sur d’autres sites demande d’abord votre accord ; sur vos propres pages locales et sur les sites toujours autorisés, elle se fait directement.",
        searchEngine: "Moteur de recherche",
        searchEngineHelp:
          "Le moteur utilisé par la barre d’adresse quand vous saisissez autre chose qu’une adresse.",
        searchEngineCustom: "URL personnalisée",
        searchUrl: "URL de recherche",
        searchUrlNote: "Utilisez %s à l’endroit des termes de recherche."
      },
      connection: {
        title: "Connexion",
        subtitle:
          "Combien de temps Mokun attend le fournisseur du modèle, et combien de fois il réessaie après une erreur.",
        timeout: "Attendre une réponse jusqu’à",
        retries: "Nouvelles tentatives après une erreur"
      },
      onDevice: {
        title: "Modèles de recherche locaux",
        subtitle:
          "De petits modèles sur {{device}} qui recherchent par le sens. S’applique à tous les projets.",
        semantic: "Rechercher par le sens",
        semanticDetail:
          "Trouve les souvenirs et les passages de documents qui ont le même sens, pas seulement les mêmes mots, et vérifie les recherches dans les dossiers de travail. Désactivez-le pour économiser jusqu’à environ 3 Go de mémoire ; la recherche ne compare alors plus que les mots."
      },
      saveTokens: {
        title: "Économiser des tokens",
        subtitle:
          "Expérimental. Les deux rendent les conversations moins coûteuses et plus rapides sur de petites fenêtres de contexte, au prix d’une certaine lisibilité.",
        terse: "Réponses concises",
        terseInfo: "Réponses concises (mode homme des cavernes)",
        lite: "Léger",
        liteBody: "Supprime les mots de remplissage et les formules de politesse.",
        full: "Complet",
        fullBody: "Phrases courtes, seulement l’essentiel.",
        ultra: "Ultra",
        ultraBody: "Style télégraphique — le moins de mots possible.",
        compact: "Données d’outils compactes",
        compactInfo: "Données d’outils compactes (TOON)",
        whatItDoes: "Ce que ça fait",
        compactBody:
          "Les résultats d’outils qui ressemblent à des tableaux sont envoyés au modèle dans un format texte compact au lieu de JSON, ce qui demande moins de tokens.",
        separator: "Séparateur de colonnes",
        comma: "Virgule",
        tab: "Tabulation",
        pipe: "Barre verticale"
      }
    },
    project: {
      memory: {
        chatSpace: "Utiliser la mémoire dans les chats généraux",
        chatSpaceDetail:
          "Mokun retient les faits et préférences durables de vos chats généraux, séparément des projets. Les chats incognito n’y ajoutent jamais rien.",
        auto: "Mémoriser automatiquement",
        autoDetail:
          "Après un chat, Mokun enregistre les faits et préférences durables — votre stack, vos règles de nommage, vos décisions — pour que vous n’ayez pas à les répéter."
      },
      index: {
        search: "Rechercher dans les documents",
        searchDetail:
          "Indexe les documents de ce projet et le dossier de travail de chaque chat, pour que les réponses puissent y chercher et les citer.",
        rerank: "Recherche plus précise partout",
        rerankDetail:
          "Les recherches dans le dossier de travail d’un chat sont revérifiées par un reranker sur {{device}} lorsqu’il répond à temps. Activez cette option pour faire de même pour chaque recherche. Ajoute 2 à 3 s par recherche et environ 3 Go de mémoire pendant son exécution.",
        semanticOff:
          "La recherche par le sens est désactivée sur {{device}} : la recherche ne compare donc que les mots et rien n’est reclassé.",
        openSettings: "Ouvrir les paramètres",
        searchDetailAll:
          "Indexe le dossier de travail de chaque chat, pour que les réponses puissent y chercher et le citer."
      },
      subAgents: {
        title: "Sous-agents",
        enable: "Laisser l’agent lancer des sous-agents",
        enableDetail:
          "Les sous-agents explorent le code, étudient une question ou travaillent en parallèle sur des parties distinctes, chacun dans son propre contexte ; leurs rapports reviennent sous forme de résumé. Désactivé, l’agent fait tout lui-même dans le chat principal.",
        modelTitle: "Modèle des sous-agents",
        modelSubtitle:
          "Les sous-agents peuvent utiliser un autre modèle que le chat principal — un modèle plus petit et plus rapide les garde souvent vifs et économiques. Choisissez parmi les modèles cochés dans Fournisseurs, la même liste que dans le champ de saisie.",
        parallelTitle: "Travail en parallèle",
        parallelSubtitle:
          "Combien de sous-agents peuvent tourner en même temps. Plus ils sont nombreux, plus ils finissent tôt, mais plus ils chargent votre ordinateur ou votre fournisseur ; les sous-agents en surplus attendent leur tour.",
        atOnce: "Sous-agents simultanés",
        parallelNote:
          "Des sous-agents sur le même serveur local que le modèle principal le ralentissent, sauf si le serveur traite plusieurs requêtes à la fois (llama.cpp --parallel 2 ou plus). Un fournisseur distinct ou un modèle distant évite cela."
      },
      shell: {
        title: "Commandes shell",
        subtitle:
          "Ce que les commandes lancées par l’agent dans ce projet peuvent faire d’elles-mêmes.",
        autoApprove: "Exécuter chaque commande sans demander",
        autoApproveDetail:
          "Pratique pour les projets de confiance, mais l’agent peut alors tout exécuter — y compris supprimer des fichiers. Laissez désactivé pour approuver les commandes, ou autorisez les commandes sûres sous « Tous les projets ».",
        sandbox: "Bac à sable",
        whenAvailable: "Si disponible",
        network: "Autoriser l’accès à Internet",
        networkDetail:
          "Désactivé, le bac à sable reste hors ligne en dehors de la liste des registres intégrée — registres npm privés, polices, CDN et brew en ont besoin (ou une approbation par commande). Les installations npm, pip et cargo fonctionnent déjà ; les commandes à risque demandent toujours. Les services de {{device}} (localhost) restent accessibles, y compris les bases de données et les proxys HTTP, sauf les proxys SOCKS/Tor, le port TCP de Docker (tant que l’accès à Docker est désactivé) et les ports de cette app et de vos serveurs de modèles configurés.",
        networkDetailLinux:
          "Désactivé, le bac à sable reste hors ligne en dehors de la liste des registres intégrée — registres npm privés, polices, CDN et brew en ont besoin (ou une approbation par commande). Les installations npm, pip et cargo fonctionnent déjà ; les commandes à risque demandent toujours. Les services de {{device}} (localhost) ne sont pas joignables depuis le bac à sable tant que c’est désactivé.",
        networkDetailWindows:
          "Désactivé, le bac à sable reste entièrement hors ligne : Windows n’a pas de liste de registres, donc les installations npm, pip et cargo, les registres privés, les polices et les CDN en ont besoin (ou une approbation par commande). Les commandes à risque demandent toujours.",
        localServers: "Autoriser les serveurs locaux",
        localServersDetail:
          "Permet aux commandes exécutées dans le bac à sable de lancer un serveur de développement que l’agent peut ouvrir dans le panneau navigateur. Un serveur qui écoute sur toutes les interfaces est accessible depuis votre réseau, comme un serveur que vous lancez vous-même.",
        dockerAccess: "Autoriser l’accès à Docker",
        dockerAccessDetail:
          "Autorise les commandes du bac à sable à joindre le daemon Docker et à lire la configuration d’authentification du registre. Le socket donne les pleins pouvoirs sur le daemon ; si l’option est désactivée, les commandes docker demandent toujours à quitter le bac à sable.",
        dockerAccessDetailLinux:
          "Permet aux commandes en bac à sable d’utiliser un daemon Docker rootless de votre session et de lire la connexion au registre. Un daemon Docker système est joignable depuis le bac à sable avec ou sans ce paramètre (selon votre appartenance au groupe docker).",
        files: "Fichiers du projet",
        canChange: "Modifiables",
        readOnly: "Lecture seule",
        sandboxNoteMacos:
          "Une frontière macOS autour de chaque commande : elle ne peut modifier que les fichiers de ce projet, les dossiers temporaires et les caches de paquets. « Toujours » refuse d’exécuter une commande si le bac à sable ne peut pas démarrer.",
        sandboxNoteLinux:
          "Une frontière Linux autour de chaque commande : elle ne peut modifier que les fichiers de ce projet, les dossiers temporaires et les caches de paquets. « Toujours » refuse d’exécuter une commande si le bac à sable ne peut pas démarrer.",
        sandboxNoteWindows:
          "Une frontière Windows autour de chaque commande : elle ne peut modifier que les fichiers de ce projet, les dossiers temporaires et les caches de paquets. « Toujours » refuse d’exécuter une commande si le bac à sable ne peut pas démarrer."
      },
      writes: {
        title: "Modifications de fichiers",
        subtitle: "Quand l’agent demande avant de modifier des fichiers dans ce projet.",
        ask: "Demander avant d’écrire",
        askHelp:
          "Jamais conserve l’autonomie ; Outils risqués demande pour les outils à risque moyen ou plus ; Chaque écriture demande pour toutes les écritures.",
        never: "Jamais",
        risky: "Outils risqués",
        every: "Chaque écriture"
      },
      deps: {
        title: "Dépendances",
        subtitle: "Garde-fous pour les paquets que l’agent installe dans ce projet.",
        blockScripts: "Bloquer les scripts d’installation npm",
        blockScriptsDetail:
          "Les paquets peuvent exécuter leur propre code pendant l’installation. Avec cette option, les installations utilisent --ignore-scripts pour que rien ne s’exécute par surprise."
      },
      mcp: {
        enable: "Utiliser des connecteurs dans ce projet",
        enableDetail: "Désactivé, aucun connecteur n’est lancé dans ce projet.",
        enableAll: "Utiliser les connecteurs",
        enableAllDetail: "Désactivé, aucun connecteur n’est lancé dans aucun chat.",
        appNote: "Les connecteurs des réglages s’appliquent aussi ici."
      },
      skills: {
        enable: "Utiliser des skills dans ce projet",
        enableDetail: "Désactivé, aucun skill n’est utilisé dans ce projet.",
        enableAll: "Utiliser les skills",
        enableAllDetail: "Désactivé, aucun skill n’est utilisé dans aucun chat.",
        appNote: "Les skills des réglages s’appliquent aussi ici."
      },
      docsync: {
        enable: "Récupérer la documentation de la stack de ce projet",
        enableDetail:
          "Mokun détecte les bibliothèques et versions utilisées par ce projet et télécharge leur documentation, pour que l’agent consulte la bonne documentation au lieu de deviner de mémoire."
      },
      ownNote: "Ce projet utilise son propre réglage.",
      useAppSetting: "Utiliser le réglage de l’app"
    },
    categories: {
      providers: {
        label: "Fournisseurs",
        description: "Comptes, clés d’API et modèles proposés dans le champ de saisie."
      },
      context: {
        label: "Contexte",
        description: "La part d’une conversation que le modèle peut voir à la fois."
      },
      appearance: {
        label: "Apparence",
        description: "L’apparence des chats et la façon dont les réponses s’affichent."
      },
      chats: {
        label: "Chats et pièces jointes",
        description:
          "Où sont conservés les chats, ce qu’un message peut contenir et quand Mokun vous prévient."
      },
      activeTools: {
        label: "Outils actifs",
        description:
          "Les outils que chaque chat envoie au modèle. Un outil que vous désactivez reste accessible : Mokun le charge quand un chat en a besoin."
      },
      webSearch: {
        label: "Recherche web",
        description:
          "Comment Mokun cherche et lit sur le web quand une question demande des informations récentes."
      },
      shell: {
        label: "Shell et sécurité",
        description: "Commandes shell autorisées sans confirmation, dans tous les projets."
      },
      voice: {
        label: "Voix",
        description: "Voix, vitesse et micro pour le mode conversation et la lecture à voix haute."
      },
      languageServers: {
        label: "Serveurs de langage",
        description: "Donnez à Mokun la même compréhension du code que votre éditeur."
      },
      dataImport: {
        label: "Importer des données",
        description:
          "Récupérez souvenirs, chats et projets depuis ChatGPT, Claude et d’autres assistants."
      },
      backup: {
        label: "Sauvegarde",
        description: "Sauvegardez les données Mokun de {{device}} et partagez votre configuration."
      },
      companion: {
        label: "App compagnon iOS",
        description:
          "Permettez à l’app Mokun pour iPhone de se connecter à {{device}} via votre réseau local."
      },
      privacy: {
        label: "Confidentialité",
        description: "Ce qui reste sur votre machine."
      },
      keyboard: {
        label: "Clavier",
        description:
          "Raccourcis par défaut. La réaffectation n’est pas encore disponible dans l’app de bureau."
      },
      personalization: {
        label: "Personnalisation",
        description:
          "Comment Mokun répond et ce qu’il doit savoir sur vous. Cela s’ajoute aux instructions propres à Mokun et ne les remplace jamais."
      },
      advanced: {
        label: "Avancé",
        description:
          "Connexion, modèles sur l’appareil, économie de tokens et fichier de paramètres."
      },
      skills: {
        label: "Skills",
        description:
          "Savoir-faire prêt à l’emploi que Mokun utilise pour une tâche. Disponible dans tous les chats ; un projet peut ajouter les siens ou les désactiver."
      },
      connectors: {
        label: "Connecteurs",
        description:
          "Applications et services que Mokun peut utiliser, comme votre agenda, une base de données ou votre outil de suivi des tickets. Disponibles dans tous les chats ; un projet peut ajouter les siens ou les désactiver."
      },
      memory: {
        label: "Mémoire et recherche",
        description:
          "Ce dont Mokun se souvient d’un chat général à l’autre et les documents qu’il peut rechercher. Chaque projet a les siens."
      }
    },
    searchRows: {
      providers: {
        keys: {
          title: "Clés d’API",
          subtitle: "Identifiants du fournisseur"
        },
        default: {
          title: "Modèle par défaut",
          subtitle: "Utilisé par tous les chats"
        },
        custom: {
          title: "Point de terminaison personnalisé",
          subtitle: "Serveur compatible OpenAI"
        }
      },
      context: {
        tokens: {
          title: "Taille du contexte",
          subtitle: "Taille de la fenêtre de prompt"
        },
        auto: {
          title: "S’adapter au modèle automatiquement",
          subtitle: "Détecter la longueur du contexte automatiquement"
        },
        buffer: {
          title: "Marge réservée à la réponse",
          subtitle: "Pourcentage de marge de sécurité"
        }
      },
      appearance: {
        theme: {
          title: "Thème",
          subtitle: "Système, clair, sombre"
        },
        language: {
          title: "Langue",
          subtitle: "La langue des menus, paramètres et messages de Mokun"
        },
        font: {
          title: "Taille du texte"
        },
        tokenCounts: {
          title: "Afficher l’utilisation des tokens"
        },
        reveal: {
          title: "Affichage des réponses",
          subtitle: "Fluide ou instantané"
        },
        density: {
          title: "Étapes des outils",
          subtitle: "Densité des lignes d’outils"
        },
        mapLookup: {
          title: "Rechercher les lieux en ligne",
          subtitle: "Carte des lieux dans les réponses"
        },
        pet: {
          title: "Animal de bureau",
          subtitle: "Tasse de café animée pour vous tenir compagnie"
        },
        inspector: {
          title: "Inspecteur",
          subtitle: "Automatique, toujours ou masqué"
        }
      },
      chats: {
        folder: {
          title: "Dossier des chats",
          subtitle: "Emplacement d’enregistrement des chats"
        },
        imageSize: {
          title: "Image la plus grande"
        },
        notifications: {
          title: "Notifications",
          subtitle: "Désactivées, importantes ou toutes"
        },
        designEverywhere: {
          title: "Qualité de design dans chaque chat"
        },
        defaultDesignSystem: {
          title: "Système de design par défaut"
        }
      },
      web: {
        engine: {
          title: "Rechercher avec",
          subtitle: "Intégrée, Exa, DuckDuckGo, Brave, SearXNG"
        },
        brave: {
          title: "Clé d’API Brave Search"
        },
        searxng: {
          title: "URL du serveur SearXNG"
        },
        fetch: {
          title: "Ouvrir les pages",
          subtitle: "Lire les pages avec JavaScript"
        },
        apiKey: { subtitle: "Exa, Brave" }
      },
      shell: {
        allowlist: {
          title: "Préfixes de commandes autorisés",
          subtitle: "Liste d’autorisation"
        },
        permissionRules: {
          title: "Règles d’autorisation",
          subtitle: "Fichiers de règles (autoriser, confirmer, refuser)"
        }
      },
      voice: {
        voice: {
          title: "Voix des réponses"
        },
        speed: {
          title: "Vitesse"
        },
        output: {
          title: "Appareil de sortie"
        },
        mic: {
          title: "Micro du mode conversation"
        },
        terms: {
          title: "Conditions des modèles fournis"
        }
      },
      backup: {
        export: {
          title: "Exporter les données Mokun",
          subtitle: "Sauvegarde ZIP"
        },
        import: {
          title: "Importer les données Mokun",
          subtitle: "Fusionner ou remplacer"
        },
        rebuildIndex: { subtitle: "Depuis les manifestes sur le disque" }
      },
      companion: {
        enable: {
          title: "App compagnon iOS",
          subtitle: "Association par QR code"
        },
        port: {
          title: "Port de l’app compagnon"
        }
      },
      privacy: {
        local: {
          title: "Confidentialité, priorité au local",
          subtitle: "Magasin d’identifiants, aucun compte cloud"
        },
        telemetry: {
          title: "Télémétrie",
          subtitle: "CodeGraph désactivé"
        },
        appManagement: {
          title: "Navigateur de recherche",
          subtitle: "Navigateur de recherche Chrome / Playwright"
        }
      },
      keyboard: {
        shortcuts: {
          title: "Raccourcis clavier",
          subtitle: "Raccourcis par défaut"
        },
        hotkey: "Raccourci"
      },
      adv: {
        timeout: {
          title: "Attendre une réponse",
          subtitle: "Délai d’expiration des requêtes"
        },
        retries: {
          title: "Nouvelles tentatives après une erreur",
          subtitle: "Nombre maximal de tentatives"
        },
        onDeviceModels: {
          title: "Rechercher par le sens",
          subtitle: "Modèles de recherche sur l’appareil, rappel sémantique, reranker"
        },
        caveman: {
          title: "Réponses concises",
          subtitle: "Mode homme des cavernes, expérimental"
        },
        toon: {
          title: "Données d’outils compactes",
          subtitle: "TOON, expérimental"
        },
        export: {
          title: "Exporter les paramètres"
        },
        settingsFile: "Fichier de paramètres",
        import: {
          title: "Importer les paramètres"
        },
        reset: {
          title: "Rétablir les paramètres par défaut"
        },
        budget: {
          title: "Budget de la tâche",
          subtitle:
            "Consommation de tokens, durée et coût (estimation au tarif catalogue) de la dernière requête"
        },
        harness: {
          title: "Diagnostic du harness",
          subtitle: "Pour les développeurs"
        }
      },
      customize: {
        memory: {
          auto: {
            title: "Mémoriser automatiquement",
            subtitle: "Extraction automatique de mémoire"
          },
          chatSpace: {
            title: "Utiliser la mémoire dans les chats généraux"
          }
        },
        index: {
          search: {
            title: "Rechercher dans les documents",
            subtitle: "Index des documents, dossiers de travail"
          },
          rerank: {
            title: "Recherche plus précise partout",
            subtitle: "Reranker sur l’appareil"
          }
        },
        subagents: {
          title: "Sous-agents",
          subtitle: "Modèle, limite de parallélisme"
        },
        security: {
          sandbox: {
            title: "Bac à sable du shell",
            subtitle: "Approbation automatique, réseau, système de fichiers"
          },
          writes: {
            title: "Demander avant d’écrire",
            subtitle: "Vérification des écritures"
          },
          hooks: {
            title: "Hooks du projet"
          },
          skillHooks: {
            title: "Hooks de skills approuvés"
          },
          npm: {
            title: "Scripts d’installation npm",
            subtitle: "Chaîne d’approvisionnement, nouvelles dépendances"
          }
        },
        mcp: {
          title: "Connecteurs"
        },
        skills: {
          title: "Skills"
        },
        docsync: {
          subtitle: "Documentation des bibliothèques de la stack du projet"
        }
      },
      personalization: {
        length: "Réponses courtes, équilibrées ou détaillées",
        tone: "Enjoué, chaleureux ou neutre",
        language: "Suivre ma langue ou en utiliser une fixe"
      }
    },
    diagnostics: {
      title: "Diagnostics",
      subtitle: "Le nombre de fois où le harness de l’agent a dû intervenir dans ce chat.",
      normalizations: "Normalisations",
      fidelityWarnings: "Avertissements de fidélité",
      demotions: "Rétrogradations",
      rollbacks: "Annulations",
      recoveryEvents: "Événements de récupération",
      verdicts: "Réorienter / bloquer / refuser",
      disconnected: "Connectez-vous à un runtime pour voir les compteurs du harness.",
      forDevelopers: "Pour les développeurs"
    },
    budget: {
      title: "Budget de la tâche",
      subtitle:
        "Tokens et durée de la dernière requête, tels que rapportés par le fournisseur. Les coûts apparaissent quand le fournisseur les envoie ; les points de terminaison hébergés peuvent afficher une estimation au prix catalogue (≈).",
      thisSubmit: "Cet envoi (tokens indiqués par le fournisseur)",
      tokenSplit: "{{total}} ({{prompt}} prompt + {{completion}} réponse)",
      turns: "Tours",
      workTime: "Temps de travail",
      underMinute: "< 1 min",
      minutes: "{{minutes}} min",
      empty:
        "Aucune utilisation pour l’instant — ces valeurs se remplissent pendant une génération.",
      incomplete: "Incomplet — certains tours n’ont pas de données d’utilisation du fournisseur",
      thisSession: "Cette session"
    },
    settingsFile: {
      title: "Fichier de paramètres",
      unavailable: "Les paramètres ne sont pas disponibles",
      exportFailed: "Échec de l’exportation",
      exported: "Paramètres exportés",
      imported: "Paramètres importés",
      resetFailed: "Échec de la réinitialisation",
      resetDone: "Paramètres rétablis par défaut",
      move: "Transférer les paramètres vers un autre ordinateur",
      moveDetail:
        "Les clés d’API ne sont jamais écrites dans le fichier. L’importation fusionne le fichier avec vos paramètres actuels et conserve vos clés d’API enregistrées.",
      export: "Exporter les paramètres…",
      import: "Importer les paramètres…",
      importLabel: "Importer le JSON des paramètres",
      reset: "Rétablir les paramètres par défaut",
      resetDetail:
        "Conserve vos fournisseurs et clés d’API. Tout le reste — y compris les commandes autorisées — revient aux valeurs d’origine de Mokun.",
      resetting: "Réinitialisation…",
      resetButton: "Rétablir les paramètres par défaut",
      resetConfirmTitle: "Réinitialiser les réglages ?",
      resetConfirmMessage:
        "Rétablit les préférences par défaut. Les clés d’API et les URL des fournisseurs sont conservées. Les modèles attribués aux rôles sont effacés.",
      resetConfirmButton: "Réinitialiser",
      importConfirmTitle: "Importer ces réglages ?",
      importConfirmMessage:
        "Le fichier remplace vos commandes shell autorisées et tous les autres réglages qu’il contient. Vos clés d’API enregistrées sont conservées.",
      importConfirmButton: "Importer"
    },
    allowedCommands: {
      title: "Commandes autorisées",
      updateFailed: "Échec de la mise à jour",
      empty: "Aucune commande autorisée",
      emptyDetail: "Chaque commande shell nécessitera une approbation.",
      listLabel: "Commandes autorisées",
      remove: "Retirer {{command}}",
      removeHint: "Retirer {{command}} de la liste d’autorisation",
      note: "Les commandes qui commencent par l’un de ces préfixes s’exécutent sans confirmation ; pour tout le reste, une demande d’approbation s’affiche. En dehors du bac à sable, les commandes destructrices (comme rm -rf) demandent toujours, même si elles sont autorisées ici ; à l’intérieur, elles s’exécutent et peuvent être annulées avec « Restaurer le point de contrôle ».",
      addPrefix: "Ajouter un préfixe",
      addLabel: "Ajouter une commande autorisée",
      placeholder: "p. ex. npm test, git status",
      alwaysNote:
        "Choisir « Toujours autoriser » dans une demande d’approbation ajoute le préfixe ici. Un projet peut ignorer complètement les approbations sous « Ce projet »."
    },
    appearance: {
      title: "Apparence",
      theme: "Thème",
      language: "Langue",
      languageSystem: "Langue du système",
      languageRestart: "Mokun passera à la nouvelle langue au prochain redémarrage.",
      system: "Système",
      light: "Clair",
      dark: "Sombre",
      smooth: "Fluide",
      instant: "Instantané",
      compact: "Compact",
      standard: "Standard",
      detailed: "Détaillé",
      textSize: "Taille du texte",
      tokenUsage: "Afficher l’utilisation des tokens",
      tokenUsageDetail:
        "Affiche sous le champ de saisie le nombre de tokens utilisés par un message.",
      reveal: "Affichage des réponses",
      toolSteps: "Étapes des outils",
      mapLookup: "Rechercher les lieux en ligne",
      mapLookupDetail:
        "Affiche une carte des lieux dans les réponses. Les noms de lieux sont envoyés à OpenStreetMap (Windows, Linux) ou à Apple Plans (Mac).",
      pet: "Animal de bureau",
      petDetail:
        "Une petite tasse de café à côté du champ de saisie qui réagit à ce que fait l’agent."
    },
    backup: {
      title: "Sauvegarde locale",
      subtitle:
        "Enregistre tous les chats, projets, souvenirs et réglages de {{device}} dans un seul fichier.",
      includeLogs: "Inclure les journaux de l’app",
      includeTraces: "Inclure les traces de débogage",
      row: "Sauvegarder et restaurer",
      unavailable:
        "L’exportation et l’importation de sauvegardes se font dans l’app de bureau Mokun. Elles ne sont pas disponibles dans cet aperçu du navigateur.",
      exporting: "Exportation de la sauvegarde…",
      exportFailed: "Échec de l’exportation de la sauvegarde",
      saved: "Sauvegarde enregistrée",
      export: "Exporter les données Mokun…",
      merging: "Importation (fusion)…",
      mergeFailed: "Échec de l’importation (fusion)",
      merged: "Sauvegarde importée (fusion)",
      importMerge: "Importer (fusionner)…",
      replaceTitle: "Importer et remplacer",
      encrypt: "Protéger par mot de passe",
      encryptDetail:
        "Chiffre le fichier et conserve les chats tels qu’ils sont enregistrés. Le mot de passe est impossible à récupérer et, sans lui, la sauvegarde ne peut pas être ouverte.",
      plainDetail:
        "Le fichier n’est pas chiffré. Le texte des chats qui ressemble à une clé ou à un jeton est remplacé par un espace réservé, donc les chats restaurés peuvent différer.",
      password: "Mot de passe de la sauvegarde",
      passwordRepeat: "Répéter le mot de passe",
      passwordMismatch: "Les mots de passe ne correspondent pas.",
      passwordShort: "Utilisez au moins 8 caractères.",
      scopeNote:
        "Inclus : chats, pièces jointes, souvenirs, réglages et plans de travail de vos projets. Non inclus : clés d’API, checkpoints (trop volumineux) et index de connaissances (reconstruit à la demande).",
      importPassword: "Mot de passe de cette sauvegarde",
      importPasswordNeeded:
        "Cette sauvegarde est protégée par mot de passe. Saisissez-le, puis importez de nouveau.",
      importPasswordWrong:
        "Ce mot de passe n’ouvre pas la sauvegarde. Vérifiez-le, puis importez de nouveau.",
      plansWaiting:
        "Les plans de tâches des dossiers de projet absents de {{device}} sont conservés. Ils reviennent quand vous ouvrez ces dossiers.",
      replaceDetail:
        "Écrase les chats correspondants et remplace les souvenirs. Tout est appliqué ou rien : si une étape échoue, vos données restent telles qu’elles étaient. Les autres chats locaux sont conservés.",
      replaceHint:
        "Écrase les chats correspondants et remplace les souvenirs. Si une étape échoue, rien ne change.",
      replaceLabel: "Importer et remplacer",
      replacing: "Importation (remplacement)…",
      replaceFailed: "Échec de l’importation (remplacement)",
      replaced: "Sauvegarde importée (remplacement)",
      importReplace: "Importer (remplacer)…",
      replaceConfirmTitle: "Remplacer les données Mokun locales ?",
      replaceConfirmMessage:
        "Écrase les chats correspondants et remplace les souvenirs. Tout est appliqué ou rien : si une étape échoue, vos données restent telles qu’elles étaient. Les autres chats locaux sont conservés.",
      replaceConfirmButton: "Remplacer",
      includeLsp: "Inclure les données du serveur de langage"
    },
    chatFolder: {
      title: "Dossier des chats",
      default: "Emplacement par défaut de Mokun. Les chats sont toujours enregistrés.",
      useDefault: "Utiliser l’emplacement par défaut",
      choose: "Choisir…",
      pickerTitle: "Choisir un dossier pour les chats"
    },
    defaultDesignSystem: {
      title: "Système de design par défaut",
      detail:
        "Les designs sans système propre partent de celui-ci, tout comme les chats tant que Qualité de design dans chaque chat est activée."
    },
    companion: {
      title: "App compagnon iOS",
      starting: "Démarrage…",
      running: "Actif sur le port {{port}}",
      notRunning: "Arrêté",
      firewallWindows:
        "Le pare-feu Windows peut demander si Node.js peut accepter des connexions — autorisez uniquement les réseaux privés, jamais les réseaux publics.",
      firewallLinux:
        "Si un pare-feu (ufw, firewalld) est actif, autorisez TCP {{port}} uniquement depuis votre LAN ou votre tailnet.",
      allow: "Autoriser l’app compagnon iOS",
      endpointLan: "LAN",
      endpointNetwork: "Réseau",
      desktopOnly: "Disponible dans l’app de bureau Mokun.",
      previewNote:
        "L’écoute de l’app compagnon est lancée par l’app de bureau Mokun. Elle n’est pas disponible dans cet aperçu du navigateur.",
      portRange: "Choisissez un port entre 1024 et 65535.",
      network: "Autoriser les connexions depuis d’autres appareils",
      networkDetail:
        "Écoute sur toutes les interfaces réseau pour qu’un téléphone de votre LAN ou tailnet puisse s’y connecter. Désactivé : {{device}} uniquement (127.0.0.1).",
      loopbackNote:
        "Écoute sur {{device}} uniquement. Activez « Autoriser les connexions depuis d’autres appareils » pour associer un téléphone via votre LAN ou tailnet.",
      noAddress:
        "Aucune adresse réseau trouvée. Connectez-vous à un LAN ou à un tailnet pour associer un téléphone.",
      port: "Port",
      portLabel: "Port de l’app compagnon",
      networkNote:
        "L’app compagnon écoute sur toutes les interfaces. Gardez le port accessible uniquement sur votre réseau de confiance — ne le redirigez jamais vers Internet. Le modèle et les clés d’API restent sur {{device}}.",
      localNote:
        "L’app compagnon écoute sur {{device}} uniquement. Pour associer un téléphone, activez « Autoriser les connexions depuis d’autres appareils », puis gardez le port accessible uniquement sur votre réseau de confiance. Le modèle et les clés d’API restent sur {{device}}.",
      copyAddress: "Copier l’adresse ({{label}})",
      qrLabel: "QR code d’association",
      audit: {
        approved: "approuvé",
        connected: "connecté",
        disconnected: "déconnecté",
        lockedOut: "bloqué",
        authFailed: "échec d’authentification"
      },
      recent: "Connexions récentes",
      pairTitle: "Associer votre iPhone",
      qrScan: "Scannez avec l’app compagnon Mokun",
      codeExpiresIn: "Le code ne fonctionne qu’une fois et expire dans {{time}}.",
      codeExpired: "Le code a expiré. Créez-en un nouveau pour associer un téléphone.",
      newCode: "Nouveau code",
      copyLink: "Copier le lien d’association",
      recentDetail: "Quel téléphone s’est connecté et lequel a approuvé une demande.",
      devices: {
        title: "Appareils associés",
        detail:
          "Révoquer un téléphone le déconnecte immédiatement ; il doit être associé à nouveau avec un nouveau code.",
        none: "Aucun téléphone n’est encore associé.",
        lastSeen: "Dernière activité {{when}}",
        neverConnected: "Jamais connecté",
        revoke: "Révoquer",
        revokeAll: "Révoquer tous les appareils",
        revokeAllHint:
          "Tous les téléphones associés sont déconnectés et doivent être associés à nouveau."
      },
      codeChats: "Autoriser les chats de code depuis l’iPhone",
      codeChatsDetail:
        "Votre iPhone peut ouvrir et poursuivre des chats de code dans vos dépôts, et en créer de nouveaux. Lorsqu’il le demande, Mokun démarre ce projet sur {{device}}."
    },
    projectGroup: {
      group: "Ce projet · {{project}}",
      scopeAll: "Tous les projets",
      scopeAllHelp: "Dans tous les projets.",
      scopeThis: "Ce projet",
      appliesTo: "S’applique à",
      empty: "Ouvrez un projet pour voir ses réglages.",
      place: "Ce projet › {{pane}}",
      scopeProject: "Uniquement pour {{project}}.",
      scopeOpen: "Uniquement pour le projet ouvert.",
      subtitle: "{{subtitle}}. {{scope}}"
    },
    generic: {
      loading: "Chargement des paramètres…",
      unavailable: "Les paramètres ne sont pas disponibles",
      noRecord: "Le runtime n’a pas renvoyé les paramètres."
    },
    importedHooks: {
      noteUntrusted:
        "Non approuvés — ces hooks importés ne s’exécutent pas. Vérifiez les commandes, puis approuvez-les.",
      noteChanged:
        "Modifiés depuis votre approbation — les hooks importés sont désactivés. Vérifiez les commandes, puis approuvez-les.",
      approved: "Approuvés",
      changed: "Modifiés",
      notApproved: "Non approuvés",
      nothing: "Rien à approuver",
      title: "Importés depuis Claude Code",
      jsonLabel: "JSON des hooks importés (lecture seule)",
      approveHint: "Autoriser exactement ces commandes à s’exécuter dans ce projet",
      approving: "Approbation…",
      approve: "Approuver les hooks importés",
      note: "Lus depuis les paramètres de Claude Code et convertis en noms d’outils Mokun. Modifiez-les dans ces fichiers ; Mokun ne les écrit jamais. Toute modification les désactive jusqu’à une nouvelle approbation."
    },
    index: {
      loadError: "L’état de l’index n’est pas disponible — connectez-vous au runtime Mokun.",
      title: "Dossiers indexés",
      searchOffTitle: "La recherche de documents est désactivée",
      searchOffText:
        "Activez « Rechercher dans les documents » ci-dessus pour indexer les documents de ce projet et les dossiers de travail de vos chats.",
      nothingTitle: "Rien n’est encore indexé",
      nothingText:
        "Mokun peut rechercher dans vos documents et les citer dans ses réponses : PDF, Word, Excel, diapositives et notes. Choisissez un dossier de travail dans un chat ou ajoutez des documents à un projet. Mokun les indexe en arrière-plan, et tout reste sur {{device}}.",
      loading: "Chargement de l’état de l’index",
      resume: "Reprendre",
      pause: "Suspendre",
      progress: "Progression de l’indexation",
      searchable: "Indexé",
      unreadable_one: "{{count}} fichier n’a pas pu être lu",
      unreadable_other: "{{count}} fichiers n’ont pas pu être lus",
      unreadable_many: "{{count}} de fichiers n’ont pas pu être lus",
      notIndexed: "Pas encore indexé",
      openFile: "Ouvrir {{file}}",
      andMore_one: "et {{count}} autre",
      andMore_other: "et {{count}} autres",
      andMore_many: "et {{count}} d’autres",
      searchOffTextAll:
        "Activez « Rechercher dans les documents » ci-dessus pour indexer les dossiers de travail de vos chats."
    },
    lsp: {
      title: "Serveurs de langage",
      installed: "Installé",
      installFailed: "Échec de l’installation",
      whatIsThis: "Qu’est-ce que c’est ?",
      whereFrom: "D’où il provient",
      whereFromBody:
        "Si votre projet a son propre serveur dans node_modules, Mokun utilise celui-ci — sa version correspond à votre projet. Sinon, Mokun utilise la copie qu’il a installée pour vous. Rien n’est installé globalement ni intégré à l’app : un serveur n’est donc jamais obsolète ni en conflit avec votre chaîne d’outils.",
      explainer:
        "Un serveur de langage est un programme d’arrière-plan qui comprend réellement un langage — c’est ce qui fait fonctionner « Atteindre la définition » dans VS Code. Avec un serveur installé, Mokun trouve chaque véritable appel d’une fonction au lieu de deviner par recherche textuelle, et voit les erreurs de type juste après une modification. Facultatif — sans serveur, Mokun se rabat sur la recherche textuelle et vous le signale. Seuls les langages que vous utilisez vraiment sont nécessaires.",
      ready: "Prêt",
      installing: "Installation…",
      install: "Installer",
      copied: "Copié dans le presse-papiers : {{command}}",
      copyCommand: "Copier la commande",
      docs: "Documentation de {{server}}",
      checking: "Vérification…",
      empty: "Aucun serveur de langage configuré.",
      usedHere: "utilisé dans ce projet",
      diagnosticsOnly: "diagnostics uniquement",
      source: {
        project: "Projet",
        managed: "Installé par Mokun",
        path: "Système"
      },
      detailOrigin: "{{types}} · {{origin}}",
      detailNotInstalled: "{{types}} · non installé",
      detailToolchain: "{{types}} · fourni avec sa chaîne d’outils : {{command}}",
      seeDocs: "voir la documentation",
      infoWhatTitle: "De quoi il s’agit",
      infoWhat:
        "Un petit programme d’arrière-plan qui comprend un langage de programmation — le même composant que derrière « Atteindre la définition » et les soulignements d’erreur rouges dans VS Code. Il utilise un protocole standard (LSP), donc Mokun peut démarrer n’importe lequel d’entre eux.",
      infoWhyTitle: "Pourquoi Mokun en a besoin",
      infoWhy:
        "La recherche textuelle compare des lettres ; un serveur de langage comprend le sens. Si deux classes ont chacune une méthode handleClick, grep trouve les deux sans pouvoir dire laquelle est appelée où. Le serveur résout la véritable liaison : Mokun trouve donc chaque appelant avant de renommer ou de supprimer quoi que ce soit — et signale les erreurs de type juste après une modification plutôt qu’à la prochaine compilation.",
      infoNoneTitle: "Si vous n’installez rien",
      infoNone:
        "Mokun fonctionne toujours. Il se rabat sur la recherche textuelle et l’indique dans le résultat de l’outil, au lieu de prétendre qu’un symbole n’a aucun appelant."
    },
    model: {
      title: "Modèle",
      subtitle: "Modèle actif pour les nouvelles générations.",
      none: "Aucun modèle disponible",
      filter: "Filtrer les modèles",
      search: "Rechercher des modèles…",
      noMatch: "Aucun modèle correspondant",
      inChat: "Dans le chat",
      switching: "Changement…"
    },
    activeTools: {
      sentWithEveryChat: "Envoyé avec chaque chat",
      tokensOfTotal: "{{on}} sur {{all}}",
      thousandsOfTokens: "{{value}}k tokens",
      tokens_one: "{{count}} token",
      tokens_other: "{{count}} tokens",
      tokens_many: "{{count}} tokens",
      loading: "Chargement des outils…",
      groups: {
        files: "Fichiers",
        web: "Web",
        artifacts: "Pages et tableaux blancs",
        word: "Word",
        spreadsheets: "Excel",
        presentations: "PowerPoint",
        officeEdits: "Modifier des fichiers Office",
        analysis: "Analyse de données",
        tasks: "Tâches",
        code: "Shell et vérifications",
        integrations: "Connecteurs",
        whiteboards: "Tableaux blancs",
        browser: "Contrôle du navigateur"
      }
    },
    officePack: {
      checking: "Vérification…",
      install: "Installer…",
      confirmLabel: "Installer le pack de rendu Office ?",
      confirmText:
        "LibreOffice {{version}} — {{cost}}. Il reste dans le dossier propre à Mokun et peut être retiré ici.",
      download: "Télécharger et installer"
    },
    sandbox: {
      windows: "Bac à sable Windows",
      os: "Bac à sable du système",
      setupFailed: "Échec de la configuration : {{error}}",
      cancelled: "La configuration a été annulée à l’invite d’administrateur.",
      active:
        "{{helper}} est actif sur {{device}} — les commandes de tous les projets s’y exécutent.",
      requiredNotReady:
        "{{helper}} n’est pas prêt sur {{device}} — les commandes locales sont refusées dans tous les projets tant qu’il ne l’est pas.",
      notReady: "{{helper}} n’est pas prêt — les commandes s’exécutent sans bac à sable.",
      settingUp: "Configuration…",
      setUp: "Configurer le bac à sable",
      loopbackClosed:
        "Les commandes ne peuvent pas joindre les serveurs exécutés sur cet ordinateur.",
      allowLocalServers: "Autoriser les serveurs locaux",
      checking: "Vérification…",
      recheck: "Revérifier"
    },
    permissions: {
      addLabel: "Ajouter une règle d’autorisation",
      kind: "Type",
      kindLabel: "Type de règle",
      decisionRule: {
        deny: "Règle de refus",
        ask: "Règle de confirmation",
        allow: "Règle d’autorisation"
      },
      decisionRules: {
        deny: "Règles de refus",
        ask: "Règles de confirmation",
        allow: "Règles d’autorisation"
      },
      settingsFile: "Fichier de paramètres",
      writeTo: "Écrire dans {{path}}",
      ruleLabel: "Règle d’autorisation",
      rulePlaceholder: "Règle (p. ex. Bash(npm test:*), Read(./secrets/**), mcp__github)",
      removeRule: "Retirer la règle {{rule}}",
      readOnlyRule: "Règle en lecture seule",
      readOnlyHint: "Lecture seule — cette couche ne se modifie pas depuis les paramètres",
      notLoaded: "Non chargé",
      noRules: "Aucune règle",
      ruleCount_one: "{{count}} règle",
      ruleCount_other: "{{count}} règles",
      ruleCount_many: "{{count}} de règles",
      title: "Règles d’autorisation",
      subtitle:
        "Règles d’autorisation, de confirmation et de refus issues des fichiers d’autorisation de Mokun et des paramètres de Claude Code. Le refus l’emporte sur la confirmation, la confirmation sur l’autorisation — l’ordre des règles n’a pas d’importance.",
      note: "Les règles de votre fichier utilisateur et du fichier local de ce projet se modifient ici. Les fichiers gérés, les fichiers partagés du projet et ceux de Claude Code sont en lecture seule — modifiez-les à la main. Seuls les paramètres utilisateur ou gérés peuvent accorder un accès : les règles d’autorisation et le mode par défaut des fichiers de projet, locaux ou importés sont ignorés.",
      defaultMode: "Mode par défaut",
      files: "Fichiers",
      filesLabel: "Fichiers d’autorisation",
      present: "Présent",
      notPresent: "Absent",
      rules: "Règles",
      empty:
        "Aucune règle d’autorisation. Les approbations suivent le mode d’approbation de la session et les commandes autorisées ci-dessus.",
      addRule: "Ajouter une règle",
      ignoredTitle: "Règles d’autorisation ignorées ({{count}})",
      ignoredSubtitle:
        "Trouvées dans des fichiers de projet ou importés. Seuls les paramètres utilisateur ou gérés peuvent accorder un accès, elles n’ont donc aucun effet.",
      ignoredLabel: "Règles d’autorisation ignorées"
    },
    privacy: {
      onDevice: "Sur cet appareil",
      localFirst: "Priorité au local",
      localFirstDetail:
        "Mokun privilégie le local. Les chats, la mémoire et les fichiers de projet restent sur {{device}}. Les clés d’API des fournisseurs sont stockées dans « {{store}} », pas dans le JSON du projet.",
      noAccount: "Aucun compte cloud Mokun requis",
      providersOnly:
        "Les fournisseurs de LLM cloud ne reçoivent que ce que vous envoyez dans ce chat",
      noReporting: "Aucun rapport d’utilisation",
      noReportingDetail:
        "L’index du code (CodeGraph) fonctionne avec ses rapports d’utilisation désactivés. Les nombres de tokens et de progression de l’app sont calculés sur cet appareil et ne sont jamais envoyés.",
      webPages: "Pages web",
      browser: "Navigateur intégré",
      browserDetail:
        "Pour lire des pages web, Mokun utilise son propre navigateur intégré — pas votre Chrome installé.",
      perProject: "Par projet",
      perProjectSubtitle: "Ce que Mokun mémorise et apprend se décide par projet.",
      memory: "Mémoire",
      memoryDetail: "Faits et préférences durables d’un chat à l’autre.",
      memoryButton: "Mémoire de ce projet…"
    },
    hooks: {
      noteUntrusted:
        "Non approuvés — ces hooks ne s’exécutent pas. Vérifiez les commandes, puis cliquez sur Enregistrer pour les approuver.",
      noteChanged:
        "Modifié depuis votre approbation — les hooks sont désactivés. Vérifiez les commandes, puis cliquez sur Enregistrer pour approuver.",
      savedApproved: "Hooks enregistrés et approuvés.",
      saved: "Hooks enregistrés.",
      importedApproved: "Hooks importés approuvés.",
      title: "Hooks du projet",
      subtitle:
        "Commandes exécutées automatiquement à certains moments du travail de l’agent (par exemple avant un commit). Stockées dans le fichier .mokun/hooks.json de ce projet.",
      saving: "Enregistrement",
      save: "Enregistrer",
      jsonLabel: "JSON des hooks du projet",
      insertTemplate: "Insérer un modèle",
      note: "Événements pris en charge : SessionStart, UserPromptSubmit, PreToolUse, PostToolUse, PostToolUseFailure, PostToolBatch, Stop. Les événements d’outils acceptent des valeurs de matcher comme shell_exec, workspace_write ou shell_exec|shell_start. Le code de sortie 2 bloque ; le JSON sur stdout peut renvoyer decision/block ou additionalContext. Les hooks exécutent des commandes shell avec tout votre environnement : un fichier de hooks issu d’un dépôt cloné ou d’une modification de l’agent reste donc désactivé jusqu’à ce que vous l’enregistriez ici."
    },
    projectIndex: {
      rebuilt_one: "Index des projets reconstruit ({{count}} projet)",
      rebuilt_other: "Index des projets reconstruit ({{count}} projets)",
      rebuilt_many: "Index des projets reconstruit ({{count}} de projets)",
      failed: "Échec de la reconstruction",
      title: "Index des projets",
      rebuild: "Reconstruire l’index",
      detail:
        "Nécessaire seulement si des projets manquent dans la liste — la reconstruit à partir des dossiers de projet sur le disque.",
      hint: "Analyser le dossier Projects et reconstruire index.json à partir des manifestes sur le disque",
      rebuilding: "Reconstruction…"
    },
    rolePicker: {
      modelRequired: "{{provider}} · modèle requis",
      withModel: "{{provider}} · {{model}}",
      defaultModel: "modèle par défaut",
      sameAsChat: "Identique au chat",
      hint: "Cochez des modèles dans Fournisseurs pour remplir cette liste.",
      manage: "Gérer les modèles…",
      unchecked: "{{provider}} · non coché dans Fournisseurs",
      defaultProvider: "Fournisseur par défaut",
      model: "Modèle",
      helpersUse: "Les sous-agents utiliseront : {{model}}",
      helperModel: "Modèle des sous-agents"
    },
    field: {
      sandboxEnforced:
        "Imposé par l’app de bureau — le niveau minimal du bac à sable ne peut pas être abaissé.",
      sandboxEnforcedHelp: "Le bac à sable du système est imposé (require) dans l’app de bureau",
      secretDesktopOnly: "Enregistré par l’app de bureau dans le magasin d’identifiants du système."
    },
    view: {
      searchLabel: "Rechercher dans les paramètres",
      search: "Rechercher",
      clearSearch: "Effacer la recherche",
      noMatching: "Aucun réglage correspondant",
      matching_one: "{{count}} réglage correspondant",
      matching_other: "{{count}} paramètres correspondants",
      matching_many: "{{count}} de paramètres correspondants",
      showingFirst: "Affichage des {{shown}} premiers résultats sur {{total}}",
      matches: "Résultats",
      settings: "Paramètres",
      category: "Catégorie de paramètres",
      results: "Résultats de recherche",
      open: "Ouvrir {{category}}",
      noMatches:
        "Essayez un autre mot-clé — la recherche porte sur les noms et catégories des réglages.",
      noMatchesTitle: "Aucun résultat"
    },
    share: {
      checkFailed: "Échec de la vérification de l’exportation",
      exportFailed: "Échec de l’exportation",
      exported: "Configuration exportée",
      previewFailed: "Échec de l’aperçu",
      notSetupFile: "Ce n’est pas un fichier de configuration Mokun",
      title: "Partager la configuration",
      row: "Skills, commandes, sous-agents et connecteurs",
      rowDetail:
        "Transmettez-les à quelqu’un d’autre — sans vos clés. Les secrets sont recherchés avant l’écriture du fichier : les clés et jetons des connecteurs ne sont jamais transmis ; pour tout ce qui semble secret, c’est vous qui décidez. Les hooks et connecteurs importés restent désactivés jusqu’à votre approbation.",
      export: "Exporter la configuration…",
      import: "Importer une configuration…",
      working: "En cours…",
      exportGroup: "Exporter la configuration",
      skill: "Skill · {{name}}",
      command: "Commande · /{{name}}",
      agent: "Automatisation · {{name}}",
      mcpServer: "Connecteur · {{name}}",
      hooks_one: "Hooks · {{count}} commande",
      hooks_other: "Hooks · {{count}} commandes",
      hooks_many: "Hooks · {{count}} de commandes",
      hooksHelp: "Le destinataire doit les approuver avant qu’ils ne s’exécutent.",
      leftOut: "Exclu : {{message}}",
      decisionFor: "Décision pour {{location}}",
      leaveOut: "Ne pas l’inclure",
      leaveOutTitle: "Exclure",
      include: "L’inclure tel quel",
      includeTitle: "Inclure",
      decide_one: "Examiner {{count}} point signalé",
      decide_other: "Examiner {{count}} points signalés",
      decide_many: "Examiner {{count}} de points signalés",
      exportButton: "Exporter…",
      importGroup: "Importer une configuration",
      item: "{{kind}} · {{name}} — {{status}}",
      status: {
        unchanged: "déjà présent",
        conflict: "diffère du vôtre",
        new: "nouveau"
      },
      replaceMine: "Remplacer ma version",
      importButton: "Importer"
    },
    inspector: {
      title: "Inspecteur",
      subtitle:
        "Quand l’inspecteur de droite s’affiche. Automatique suit la largeur de la fenêtre.",
      label: "Visibilité de l’inspecteur",
      auto: "Automatique",
      shown: "Toujours afficher",
      hidden: "Toujours masquer"
    },
    skillHooks: {
      revoked:
        "Approbation de « {{skill}} » révoquée — ses hooks sont désactivés jusqu’à ce que vous les autorisiez de nouveau.",
      notApproved: "« {{skill}} » n’a pas été approuvé.",
      title: "Hooks de skills approuvés",
      subtitle: "Paquets de skills dont vous avez autorisé les commandes de hook dans ce projet.",
      count_one: "{{count}} approbation",
      count_other: "{{count}} approbations",
      count_many: "{{count}} approbations",
      note: "L’approbation fixe une version exacte du paquet ; toute modification du paquet redemande l’approbation. La révocation désactive immédiatement les hooks du skill, et Mokun redemande à la prochaine activation du skill.",
      empty:
        "Aucun hook de skill approuvé. Mokun demande avant la première exécution des hooks d’un skill.",
      listLabel: "Hooks de skills approuvés",
      noPath: "Chemin du paquet non enregistré",
      revokeLabel: "Révoquer {{skill}}",
      revoking: "Révocation…",
      revoke: "Révoquer",
      revokeConfirmTitle: "Révoquer les hooks de {{skill}} ?",
      revokeConfirmMessage:
        "Ses commandes de hook ne s’exécutent plus dans ce projet. Mokun vous redemandera la prochaine fois que le skill sera actif."
    },
    voice: {
      speechOutput: "Sortie vocale",
      voice: "Voix des réponses",
      voicesFailed: "Impossible de charger les voix.",
      notInstalled: "Non installé",
      speed: "Vitesse",
      preview: "Aperçu",
      playSample: "Écouter un échantillon",
      sample: "Voici comment parle Mokun.",
      output: "Sortie",
      systemDefault: "Par défaut du système",
      talkMode: "Mode conversation",
      microphone: "Micro",
      terms: "Conditions des modèles fournis",
      read: "Lire",
      audioDevices: "Appareils audio",
      refresh: "Actualiser"
    },
    jsonBackup: {
      notObject: "Le fichier de paramètres doit être un objet JSON"
    },
    sharedMemoryHeading: "Mémoire",
    sharedSearchHeading: "Recherche",
    sharedMemoryCodeNote: "Un projet de code garde sa propre mémoire.",
    sharedOpenProjectMemory: "Ouvrir la mémoire du projet",
    welcome: {
      title: "Bienvenue",
      replay: "Afficher à nouveau l’accueil",
      onboarding: "Onboarding",
      replayDetail: "Rejoue la présentation du premier lancement. Ne modifie aucun réglage.",
      show: "Afficher"
    }
  },
  "zh-Hans": {
    common: {
      off: "关",
      on: "开",
      always: "始终",
      loading: "正在加载…",
      add: "添加",
      remove: "移除",
      cancel: "取消",
      dangerZone: "危险区域",
      increase: "增大{{label}}",
      decrease: "减小{{label}}",
      infoSection: "{{title}}：{{body}}"
    },
    schema: {
      search: {
        label: "搜索方式",
        builtin: "内置多引擎搜索"
      },
      context: {
        title: "上下文",
        autoDetect: "自动匹配模型",
        autoDetectHelp: "使用服务器为当前模型报告的上下文大小。关闭后可在下方设置固定上限。",
        size: "上下文大小",
        buffer: "为回答预留的空间",
        noteSummarize: "聊天接近上限时，较早的消息会被总结，以便对话继续。",
        noteComposer: "模型及其思考级别在输入框中选择。"
      },
      chats: {
        title: "聊天与附件",
        noteRestart: "新文件夹将在 Mokun 重启后生效。",
        largestImage: "最大图片",
        noteScale: "较大的图片会在发送给模型前缩小。",
        notifications: "通知",
        notificationsHelp: "重要：聊天需要你处理，或运行失败、提前停止。全部：回复就绪时也通知。",
        important: "重要",
        all: "全部",
        designEverywhere: "すべてのチャットでデザイン品質を保つ",
        designEverywhereDetail:
          "クラウドモデルを使うチャットで作るスライド、ドキュメント、ページは、デザインタブのガイダンスに沿って仕上がります。ローカルモデルは軽いガイダンスのままです（計測上、同じ品質でより高速）。",
        loginItem: "登录时打开 Mokun",
        loginItemDetail: "让计划中的自动化在系统托盘中持续运行"
      },
      office: {
        title: "Office 渲染",
        subtitle:
          "可选：使用 LibreOffice 预览 Word、Excel 和 PowerPoint 文件以及旧版 .doc/.xls/.ppt 文件。仅在你请求时下载。"
      },
      web: {
        title: "网页搜索",
        noteBuiltin: "在{{device}}上同时查询多个搜索引擎，并统一排序结果。无需账户或密钥。",
        noteExa: "Exa 按含义而非关键词查找网页。无需密钥即可使用；有密钥可提高限额。",
        apiKey: "API 密钥",
        optional: "可选",
        braveKeyPlaceholder: "Brave Search API 密钥",
        serverUrl: "服务器 URL",
        noteDuckDuckGo: "无需密钥。如果失败，Mokun 会自动改用其他引擎。"
      },
      reading: {
        title: "读取网页",
        subtitle:
          "有些网页需要运行 JavaScript 才会显示内容。Mokun 会先快速加载网页，仅在需要时才在浏览器中打开。",
        openPages: "打开网页",
        auto: "自动（推荐）",
        alwaysBuiltin: "始终使用内置浏览器",
        builtinWhenNeeded: "需要时使用内置浏览器",
        crawl4ai: "需要时使用 Crawl4AI",
        never: "从不运行 JavaScript"
      },
      browserPane: {
        title: "浏览器面板",
        developerMode: "开发者模式",
        developerModeDetail:
          "允许智能体读取浏览器面板的控制台和网络日志，并在页面中运行 JavaScript。在其他网站上运行 JavaScript 会先征求你的同意；在你自己的本地页面和始终允许的网站上则直接运行。",
        searchEngine: "搜索引擎",
        searchEngineHelp: "输入的内容不是地址时，地址栏使用的搜索引擎。",
        searchEngineCustom: "自定义 URL",
        searchUrl: "搜索 URL",
        searchUrlNote: "在搜索词的位置使用 %s。"
      },
      connection: {
        title: "连接",
        subtitle: "Mokun 等待模型提供商的时长，以及出错后的重试次数。",
        timeout: "等待回答最长",
        retries: "出错后重试次数"
      },
      onDevice: {
        title: "本机搜索模型",
        subtitle: "在{{device}}上按含义搜索的小模型。适用于所有项目。",
        semantic: "按含义搜索",
        semanticDetail:
          "查找含义相同的记忆和文档段落，而不仅是字词匹配，并复核工作文件夹中的搜索。关闭后最多可节省约 3 GB 内存；搜索将只匹配字词。"
      },
      saveTokens: {
        title: "节省 token",
        subtitle: "实验性功能。两者都能让小上下文窗口下的对话更便宜、更快，但会牺牲一些可读性。",
        terse: "简短回答",
        terseInfo: "简短回答（穴居人模式）",
        lite: "轻度",
        liteBody: "省略口头禅和客套话。",
        full: "完整",
        fullBody: "短句，只说要点。",
        ultra: "极简",
        ultraBody: "电报风格——字越少越好。",
        compact: "紧凑工具数据",
        compactInfo: "紧凑工具数据（TOON）",
        whatItDoes: "作用",
        compactBody: "表格形式的工具结果会以紧凑文本格式而非 JSON 发送给模型，所需 token 更少。",
        separator: "列分隔符",
        comma: "逗号",
        tab: "制表符",
        pipe: "竖线"
      }
    },
    project: {
      memory: {
        chatSpace: "在通用聊天中使用记忆",
        chatSpaceDetail:
          "Mokun 会记住你在通用聊天中的长期事实和偏好，与项目分开保存。无痕聊天永远不会写入。",
        auto: "自动记忆",
        autoDetail:
          "聊天结束后，Mokun 会保存长期事实和偏好——你的技术栈、命名规则、决策——这样你就不必重复说明。"
      },
      index: {
        search: "搜索文档",
        searchDetail: "为此项目的文档和每个聊天的工作文件夹建立索引，以便回答时查阅和引用。",
        rerank: "处处更精准的搜索",
        rerankDetail:
          "聊天工作文件夹中的搜索会由{{device}}上的重排序模型复核，前提是它及时响应。开启后，所有搜索都会这样复核。每次搜索增加 2–3 秒，运行时约占用 3 GB 内存。",
        semanticOff: "{{device}}已关闭按含义搜索，因此搜索只匹配字词，也不会重排序。",
        openSettings: "打开设置",
        searchDetailAll: "为每个聊天的工作文件夹建立索引，以便回答时查阅和引用。"
      },
      subAgents: {
        title: "子智能体",
        enable: "允许智能体启动子智能体",
        enableDetail:
          "子智能体会探索代码库、研究问题或并行处理不同部分，各自拥有独立上下文；报告以摘要形式返回。关闭后，智能体会在主聊天中独自完成所有工作。",
        modelTitle: "子智能体模型",
        modelSubtitle:
          "子智能体可以使用与主聊天不同的模型——通常更小、更快的模型能让它们既快又省。可从“提供商”中勾选的模型里选择，与输入框中的列表相同。",
        parallelTitle: "并行工作",
        parallelSubtitle:
          "可同时运行的子智能体数量。数量越多完成越快，但会加重电脑或提供商的负载；多出的子智能体会排队等待。",
        atOnce: "同时运行的子智能体",
        parallelNote:
          "与主模型位于同一本地服务器上的子智能体会拖慢主模型，除非服务器能同时处理多个请求（llama.cpp --parallel 2 或更多）。使用单独的提供商或远程模型可避免此问题。"
      },
      shell: {
        title: "Shell 命令",
        subtitle: "智能体在此项目中运行的命令可以自行执行哪些操作。",
        autoApprove: "运行所有命令且不询问",
        autoApproveDetail:
          "适合可信项目使用，但智能体随后可以运行任何命令——包括删除文件。保持关闭以逐一批准命令，或在“所有项目”下放行安全的命令。",
        sandbox: "沙盒",
        whenAvailable: "可用时",
        network: "允许访问互联网",
        networkDetail:
          "关闭时，沙盒在内置仓库列表之外保持离线——私有 npm 仓库、字体、CDN 和 brew 需要开启（或逐条命令批准）。npm、pip 和 cargo 安装本已可用；风险命令仍会询问。{{device}}（localhost）上的服务仍可访问，包括数据库和 HTTP 代理，但 SOCKS/Tor 代理、Docker TCP 端口（未开启 Docker 访问时）以及本应用和你已配置的模型服务器的端口除外。",
        networkDetailLinux:
          "关闭时，沙盒在内置仓库列表之外保持离线——私有 npm 仓库、字体、CDN 和 brew 需要开启（或逐条命令批准）。npm、pip 和 cargo 安装本已可用；风险命令仍会询问。关闭期间，沙盒无法访问{{device}}（localhost）上的服务。",
        networkDetailWindows:
          "关闭时，沙盒完全离线——Windows 上没有仓库白名单，因此 npm、pip 和 cargo 安装、私有仓库、字体和 CDN 都需要开启（或逐条命令批准）。风险命令仍会询问。",
        localServers: "允许本地服务器",
        localServersDetail:
          "允许沙盒中的命令运行开发服务器，智能体可在浏览器面板中打开它。监听所有网络接口的服务器可从你的网络访问，与你自己启动的服务器一样。",
        dockerAccess: "允许 Docker 访问",
        dockerAccessDetail:
          "允许沙盒命令访问 Docker 守护进程并读取仓库认证配置。套接字具备守护进程级权限——关闭后 docker 命令仍会请求离开沙盒。",
        dockerAccessDetailLinux:
          "允许沙盒命令使用你会话中的无 root Docker 守护进程并读取仓库登录信息。无论是否开启此开关，沙盒都能访问系统级 Docker 守护进程（取决于你是否属于 docker 组）。",
        files: "项目文件",
        canChange: "可修改",
        readOnly: "只读",
        sandboxNoteMacos:
          "macOS 为每条命令设置的边界：命令只能更改此项目内的文件、临时文件夹和包缓存。“始终”会在沙盒无法启动时拒绝运行命令。",
        sandboxNoteLinux:
          "Linux 为每条命令设置的边界：命令只能更改此项目内的文件、临时文件夹和包缓存。“始终”会在沙盒无法启动时拒绝运行命令。",
        sandboxNoteWindows:
          "Windows 为每条命令设置的边界：命令只能更改此项目内的文件、临时文件夹和包缓存。“始终”会在沙盒无法启动时拒绝运行命令。"
      },
      writes: {
        title: "文件更改",
        subtitle: "智能体在更改此项目中的文件前何时询问。",
        ask: "写入前询问",
        askHelp:
          "从不：保持自主；有风险的工具：对中等及以上风险的工具询问；每次写入：所有写入都询问。",
        never: "从不",
        risky: "有风险的工具",
        every: "每次写入"
      },
      deps: {
        title: "依赖项",
        subtitle: "为智能体在此项目中安装的软件包设置防护规则。",
        blockScripts: "阻止 npm 安装脚本",
        blockScriptsDetail:
          "软件包在安装时可能运行自己的代码。开启后，安装会使用 --ignore-scripts，避免意外运行任何代码。"
      },
      mcp: {
        enable: "在此项目中使用连接器",
        enableDetail: "关闭后，此项目不会启动连接器。",
        enableAll: "使用连接器",
        enableAllDetail: "关闭后，任何聊天都不会启动连接器。",
        appNote: "设置中的连接器在这里同样适用。"
      },
      skills: {
        enable: "在此项目中使用技能",
        enableDetail: "关闭后，此项目不会使用技能。",
        enableAll: "使用技能",
        enableAllDetail: "关闭后，任何聊天都不会使用技能。",
        appNote: "设置中的技能在这里同样适用。"
      },
      docsync: {
        enable: "获取此项目技术栈的文档",
        enableDetail:
          "Mokun 会检测此项目使用的库和版本并下载其文档，让智能体查阅正确的文档，而不是凭记忆猜测。"
      },
      ownNote: "此项目使用自己的设置。",
      useAppSetting: "使用应用设置"
    },
    categories: {
      providers: {
        label: "提供商",
        description: "账户、API 密钥以及输入框中可选的模型。"
      },
      context: {
        label: "上下文",
        description: "模型一次能看到的对话量。"
      },
      appearance: {
        label: "外观",
        description: "聊天的外观和回答的呈现方式。"
      },
      chats: {
        label: "聊天与附件",
        description: "聊天的保存位置、消息可附带的内容，以及 Mokun 何时通知你。"
      },
      activeTools: {
        label: "已启用的工具",
        description:
          "每个聊天都会发送给模型的工具。关闭的工具仍可使用：聊天需要时，Mokun 会加载它。"
      },
      webSearch: {
        label: "网页搜索",
        description: "当问题需要最新信息时，Mokun 如何搜索和阅读网页。"
      },
      shell: {
        label: "Shell 与安全",
        description: "在所有项目中无需询问即可运行的 Shell 命令。"
      },
      voice: {
        label: "语音",
        description: "语音模式与朗读使用的语音、语速和麦克风。"
      },
      languageServers: {
        label: "语言服务器",
        description: "让 Mokun 拥有与你的编辑器相同的代码理解能力。"
      },
      dataImport: {
        label: "データを読み込む",
        description:
          "ChatGPT、Claude などのアシスタントからメモリ、チャット、プロジェクトを引き継ぎます。"
      },
      backup: {
        label: "备份",
        description: "备份{{device}}上的 Mokun 数据，并分享你的配置。"
      },
      companion: {
        label: "iOS 配套应用",
        description: "允许 Mokun iPhone 应用通过本地网络连接到{{device}}。"
      },
      privacy: {
        label: "隐私",
        description: "哪些内容留在你的设备上。"
      },
      keyboard: {
        label: "键盘",
        description: "默认快捷键。桌面应用暂不支持重新映射。"
      },
      personalization: {
        label: "个性化",
        description:
          "Mokun 如何回答，以及它应该了解你的哪些信息。这些设置是对 Mokun 自带指令的补充，不会取代它们。"
      },
      advanced: {
        label: "高级",
        description: "连接、本机模型、节省 token 以及设置文件。"
      },
      skills: {
        label: "技能",
        description:
          "Mokun 会为某项任务调用的现成技能。在每个聊天中可用；项目可以添加自己的技能，或将其关闭。"
      },
      connectors: {
        label: "连接器",
        description:
          "Mokun 可以使用的应用和服务，例如你的日历、数据库或问题追踪器。在每个聊天中可用；项目可以添加自己的连接器，或将其关闭。"
      },
      memory: {
        label: "记忆与搜索",
        description:
          "Mokun 在你的通用聊天之间记住的内容，以及它可以搜索的文档。每个项目各自保留自己的。"
      }
    },
    searchRows: {
      providers: {
        keys: {
          title: "API 密钥",
          subtitle: "提供商凭据"
        },
        default: {
          title: "默认模型",
          subtitle: "所有聊天都会使用"
        },
        custom: {
          title: "自定义端点",
          subtitle: "兼容 OpenAI 的服务器"
        }
      },
      context: {
        tokens: {
          title: "上下文大小",
          subtitle: "提示窗口大小"
        },
        auto: {
          title: "自动匹配模型",
          subtitle: "自动检测上下文长度"
        },
        buffer: {
          title: "为回答预留的空间",
          subtitle: "安全缓冲百分比"
        }
      },
      appearance: {
        theme: {
          title: "主题",
          subtitle: "系统、浅色、深色"
        },
        language: {
          title: "语言",
          subtitle: "Mokun 菜单、设置和消息所用的语言"
        },
        font: {
          title: "文字大小"
        },
        tokenCounts: {
          title: "显示 token 用量"
        },
        reveal: {
          title: "回答显示方式",
          subtitle: "平滑或即时"
        },
        density: {
          title: "工具步骤",
          subtitle: "工具行密度"
        },
        mapLookup: {
          title: "在线查找地点",
          subtitle: "回答中地点的地图"
        },
        pet: {
          title: "桌面宠物",
          subtitle: "会动的咖啡杯小伙伴"
        },
        inspector: {
          title: "检查器",
          subtitle: "自动、始终或隐藏"
        }
      },
      chats: {
        folder: {
          title: "聊天文件夹",
          subtitle: "聊天的保存位置"
        },
        imageSize: {
          title: "最大图片"
        },
        notifications: {
          title: "通知",
          subtitle: "关闭、重要或全部"
        },
        designEverywhere: {
          title: "すべてのチャットでデザイン品質を保つ"
        },
        defaultDesignSystem: {
          title: "默认设计系统"
        }
      },
      web: {
        engine: {
          title: "搜索方式",
          subtitle: "内置、Exa、DuckDuckGo、Brave、SearXNG"
        },
        brave: {
          title: "Brave Search API 密钥"
        },
        searxng: {
          title: "SearXNG 服务器 URL"
        },
        fetch: {
          title: "打开网页",
          subtitle: "用 JavaScript 读取网页"
        },
        apiKey: { subtitle: "Exa, Brave" }
      },
      shell: {
        allowlist: {
          title: "允许的命令前缀",
          subtitle: "允许列表"
        },
        permissionRules: {
          title: "权限规则",
          subtitle: "允许、询问和拒绝文件"
        }
      },
      voice: {
        voice: {
          title: "回答语音"
        },
        speed: {
          title: "速度"
        },
        output: {
          title: "输出设备"
        },
        mic: {
          title: "语音模式麦克风"
        },
        terms: {
          title: "随附模型条款"
        }
      },
      backup: {
        export: {
          title: "导出 Mokun 数据",
          subtitle: "ZIP 备份"
        },
        import: {
          title: "导入 Mokun 数据",
          subtitle: "合并或替换"
        },
        rebuildIndex: { subtitle: "来自磁盘上的清单文件" }
      },
      companion: {
        enable: {
          title: "iOS 配套应用",
          subtitle: "二维码配对"
        },
        port: {
          title: "配套应用端口"
        }
      },
      privacy: {
        local: {
          title: "本地优先的隐私",
          subtitle: "凭据存储，无需云账户"
        },
        telemetry: {
          title: "遥测",
          subtitle: "已退出 CodeGraph"
        },
        appManagement: {
          title: "研究浏览器",
          subtitle: "Chrome / Playwright 研究浏览器"
        }
      },
      keyboard: {
        shortcuts: {
          title: "键盘快捷键",
          subtitle: "默认快捷键"
        },
        hotkey: "快捷键"
      },
      adv: {
        timeout: {
          title: "等待回答",
          subtitle: "请求超时"
        },
        retries: {
          title: "出错后重试次数",
          subtitle: "最大重试次数"
        },
        onDeviceModels: {
          title: "按含义搜索",
          subtitle: "本机搜索模型、语义召回、重排序器"
        },
        caveman: {
          title: "简短回答",
          subtitle: "穴居人模式，实验性"
        },
        toon: {
          title: "紧凑工具数据",
          subtitle: "TOON，实验性"
        },
        export: {
          title: "导出设置"
        },
        settingsFile: "设置文件",
        import: {
          title: "导入设置"
        },
        reset: {
          title: "将设置恢复为默认值"
        },
        budget: {
          title: "任务预算",
          subtitle: "上一次请求的 Token 用量、耗时和费用（按标价估算）"
        },
        harness: {
          title: "Harness 诊断",
          subtitle: "面向开发者"
        }
      },
      customize: {
        memory: {
          auto: {
            title: "自动记忆",
            subtitle: "自动提取记忆"
          },
          chatSpace: {
            title: "在通用聊天中使用记忆"
          }
        },
        index: {
          search: {
            title: "搜索文档",
            subtitle: "文档索引、工作文件夹"
          },
          rerank: {
            title: "处处更精准的搜索",
            subtitle: "本机重排序器"
          }
        },
        subagents: {
          title: "子智能体",
          subtitle: "模型、并行上限"
        },
        security: {
          sandbox: {
            title: "Shell 沙盒",
            subtitle: "自动批准、网络、文件系统"
          },
          writes: {
            title: "写入前询问",
            subtitle: "写入审查"
          },
          hooks: {
            title: "项目钩子"
          },
          skillHooks: {
            title: "已批准的技能钩子"
          },
          npm: {
            title: "npm 安装脚本",
            subtitle: "供应链、新依赖"
          }
        },
        mcp: {
          title: "连接器"
        },
        skills: {
          title: "技能"
        },
        docsync: {
          subtitle: "项目技术栈的库文档"
        }
      },
      personalization: {
        length: "简短、适中或详尽的回答",
        tone: "俏皮、亲切或中性",
        language: "跟随我的语言，或固定使用某种语言"
      }
    },
    diagnostics: {
      title: "诊断",
      subtitle: "智能体 harness 在此聊天中需要介入的次数。",
      normalizations: "规范化",
      fidelityWarnings: "保真度警告",
      demotions: "降级",
      rollbacks: "回滚",
      recoveryEvents: "恢复事件",
      verdicts: "引导 / 阻止 / 拒绝",
      disconnected: "连接到运行时以查看 harness 计数。",
      forDevelopers: "面向开发者"
    },
    budget: {
      title: "任务预算",
      subtitle:
        "由提供商报告的上一次请求的 token 数和用时。提供商发送费用时才会显示；托管端点可能显示按标价估算的费用（≈）。",
      thisSubmit: "本次请求（提供商报告的 token）",
      tokenSplit: "{{total}}（提示 {{prompt}} + 补全 {{completion}}）",
      turns: "轮次",
      workTime: "工作时长",
      underMinute: "< 1 分钟",
      minutes: "{{minutes}} 分钟",
      empty: "尚未观察到用量——生成过程中会填入。",
      incomplete: "不完整——部分轮次没有提供商用量数据",
      thisSession: "本次会话"
    },
    settingsFile: {
      title: "设置文件",
      unavailable: "设置不可用",
      exportFailed: "导出失败",
      exported: "设置已导出",
      imported: "设置已导入",
      resetFailed: "重置失败",
      resetDone: "设置已恢复为默认值",
      move: "将设置迁移到另一台电脑",
      moveDetail:
        "API 密钥永远不会写入文件。导入会将文件合并到当前设置中，并保留已保存的 API 密钥。",
      export: "导出设置…",
      import: "导入设置…",
      importLabel: "导入设置 JSON",
      reset: "将设置恢复为默认值",
      resetDetail:
        "保留提供商和 API 密钥。其他所有内容（包括允许的命令）都会恢复为 Mokun 的出厂状态。",
      resetting: "正在重置…",
      resetButton: "恢复默认设置",
      resetConfirmTitle: "要重置设置吗？",
      resetConfirmMessage:
        "将偏好设置恢复为默认值。API 密钥和提供商 URL 会保留，角色模型覆盖会被清除。",
      resetConfirmButton: "重置",
      importConfirmTitle: "要导入这些设置吗？",
      importConfirmMessage:
        "该文件会替换你允许的 Shell 命令及其包含的所有其他设置。已保存的 API 密钥会保留。",
      importConfirmButton: "导入"
    },
    allowedCommands: {
      title: "允许的命令",
      updateFailed: "更新失败",
      empty: "没有允许的命令",
      emptyDetail: "每条 Shell 命令都需要批准。",
      listLabel: "允许的命令",
      remove: "移除 {{command}}",
      removeHint: "从允许列表中移除 {{command}}",
      note: "以这些前缀开头的命令无需询问即可运行；其他命令会显示批准对话框。在沙盒之外，破坏性命令（如 rm -rf）即使在此允许也始终会询问；在沙盒内则直接运行，并可通过“恢复检查点”撤销。",
      addPrefix: "添加前缀",
      addLabel: "添加允许的命令",
      placeholder: "例如 npm test、git status",
      alwaysNote:
        "在批准对话框中选择“始终允许”会将前缀添加到这里。项目可以在“此项目”下完全跳过批准。"
    },
    appearance: {
      title: "外观",
      theme: "主题",
      language: "语言",
      languageSystem: "系统语言",
      languageRestart: "Mokun 将在重新启动后切换到新语言。",
      system: "跟随系统",
      light: "浅色",
      dark: "深色",
      smooth: "平滑",
      instant: "即时",
      compact: "紧凑",
      standard: "标准",
      detailed: "详细",
      textSize: "文字大小",
      tokenUsage: "显示 token 用量",
      tokenUsageDetail: "在输入框下方显示一条消息使用了多少 token。",
      reveal: "回答显示方式",
      toolSteps: "工具步骤",
      mapLookup: "在线查找地点",
      mapLookupDetail:
        "在回答中显示地点地图。地点名称会发送到 OpenStreetMap（Windows、Linux）或 Apple 地图（Mac）。",
      pet: "桌面宠物",
      petDetail: "输入框旁的一只小咖啡杯，会对智能体正在做的事作出反应。"
    },
    backup: {
      title: "本地备份",
      subtitle: "将{{device}}上的所有聊天、项目、记忆和设置保存到一个文件中。",
      includeLogs: "包含应用日志",
      includeTraces: "包含调试跟踪",
      row: "备份与恢复",
      unavailable: "备份的导出和导入在 Mokun 桌面应用中运行，在此浏览器预览中不可用。",
      exporting: "正在导出备份…",
      exportFailed: "备份导出失败",
      saved: "备份已保存",
      export: "导出 Mokun 数据…",
      merging: "正在导入（合并）…",
      mergeFailed: "导入（合并）失败",
      merged: "备份已导入（合并）",
      importMerge: "导入（合并）…",
      replaceTitle: "导入并替换",
      encrypt: "用密码保护",
      encryptDetail: "加密文件，并按原样保存聊天内容。密码无法找回，没有密码就无法打开这份备份。",
      plainDetail:
        "文件不会加密。聊天中看起来像密钥或令牌的文本会被替换为占位符，因此恢复后的聊天可能与原文不同。",
      password: "备份密码",
      passwordRepeat: "重复密码",
      passwordMismatch: "两次输入的密码不一致。",
      passwordShort: "至少使用 8 个字符。",
      scopeNote:
        "包含：聊天、附件、记忆、设置以及你的项目的工作计划。不包含：API 密钥、检查点（体积过大）和知识索引（按需重建）。",
      importPassword: "这份备份的密码",
      importPasswordNeeded: "这份备份受密码保护。请输入密码，然后再次导入。",
      importPasswordWrong: "这个密码无法打开备份。请检查后再次导入。",
      plansWaiting:
        "尚未出现在{{device}}上的项目文件夹的任务计划会被保留，打开这些文件夹时会恢复。",
      replaceDetail:
        "覆盖匹配的聊天并替换记忆。要么全部成功，要么什么都不改变：任何一步失败，你的数据都会保持原样。额外的本地聊天会保留。",
      replaceHint: "覆盖匹配的聊天并替换记忆。任何一步失败，都不会有任何改变。",
      replaceLabel: "导入并替换",
      replacing: "正在导入（替换）…",
      replaceFailed: "导入（替换）失败",
      replaced: "备份已导入（替换）",
      importReplace: "导入（替换）…",
      replaceConfirmTitle: "要替换本地 Mokun 数据吗？",
      replaceConfirmMessage:
        "覆盖匹配的聊天并替换记忆。要么全部成功，要么什么都不改变：任何一步失败，你的数据都会保持原样。额外的本地聊天会保留。",
      replaceConfirmButton: "替换",
      includeLsp: "包含语言服务器数据"
    },
    chatFolder: {
      title: "聊天文件夹",
      default: "Mokun 的默认位置。聊天始终会被保存。",
      useDefault: "使用默认位置",
      choose: "选择…",
      pickerTitle: "为聊天选择文件夹"
    },
    defaultDesignSystem: {
      title: "默认设计系统",
      detail: "没有自带设计系统的设计会以它为起点；开启“每个聊天都有设计品质”后，聊天也一样。"
    },
    companion: {
      title: "iOS 配套应用",
      starting: "正在启动…",
      running: "正在端口 {{port}} 上运行",
      notRunning: "未运行",
      firewallWindows:
        "Windows 防火墙可能会询问是否允许 Node.js 接受连接——只允许专用网络，切勿允许公用网络。",
      firewallLinux:
        "如果启用了防火墙（ufw、firewalld），请只允许来自局域网或 tailnet 的 TCP {{port}}。",
      allow: "允许 iOS 配套应用",
      endpointLan: "局域网",
      endpointNetwork: "网络",
      desktopOnly: "可在 Mokun 桌面应用中使用。",
      previewNote: "配套应用的监听服务由 Mokun 桌面应用启动，在此浏览器预览中不可用。",
      portRange: "请选择 1024 到 65535 之间的端口。",
      network: "允许来自其他设备的连接",
      networkDetail:
        "在所有网络接口上监听，让局域网或 tailnet 中的手机可以访问。关闭时：仅限{{device}}（127.0.0.1）。",
      loopbackNote:
        "仅在{{device}}监听。打开“允许来自其他设备的连接”即可通过局域网或 tailnet 配对手机。",
      noAddress: "未找到网络地址。请连接到局域网或 tailnet 以配对手机。",
      port: "端口",
      portLabel: "配套应用端口",
      networkNote:
        "配套应用在所有接口上监听。请只让端口在受信任的网络中可访问——切勿将其端口转发到互联网。模型和 API 密钥保留在{{device}}上。",
      localNote:
        "配套应用仅在{{device}}监听。配对手机需要打开“允许来自其他设备的连接”，之后请只让端口在受信任的网络中可访问。模型和 API 密钥保留在{{device}}上。",
      copyAddress: "复制地址（{{label}}）",
      qrLabel: "配对二维码",
      audit: {
        approved: "已批准",
        connected: "已连接",
        disconnected: "已断开",
        lockedOut: "已锁定",
        authFailed: "认证失败"
      },
      recent: "最近的连接",
      pairTitle: "配对你的 iPhone",
      qrScan: "使用 Mokun 配套应用扫描",
      codeExpiresIn: "该代码只能使用一次，将在 {{time}} 后失效。",
      codeExpired: "代码已失效。请创建新代码来配对手机。",
      newCode: "新代码",
      copyLink: "复制配对链接",
      recentDetail: "显示哪部手机连接过，以及哪部手机批准了请求。",
      devices: {
        title: "已配对设备",
        detail: "撤销手机后会立即断开连接，需要用新代码重新配对。",
        none: "还没有配对的手机。",
        lastSeen: "上次在线 {{when}}",
        neverConnected: "从未连接",
        revoke: "撤销",
        revokeAll: "撤销所有设备",
        revokeAllHint: "所有已配对的手机都会断开连接，需要重新配对。"
      },
      codeChats: "允许 iPhone 使用代码聊天",
      codeChatsDetail:
        "你的 iPhone 可以打开并继续仓库中的代码聊天，也可以新建代码聊天。iPhone 发出请求时，Mokun 会在{{device}}上启动该项目。"
    },
    projectGroup: {
      group: "此项目 · {{project}}",
      scopeAll: "所有项目",
      scopeAllHelp: "适用于所有项目。",
      scopeThis: "此项目",
      appliesTo: "适用范围",
      empty: "打开一个项目即可查看其设置。",
      place: "此项目 › {{pane}}",
      scopeProject: "仅适用于 {{project}}。",
      scopeOpen: "仅适用于当前打开的项目。",
      subtitle: "{{subtitle}}。{{scope}}"
    },
    generic: {
      loading: "正在加载设置…",
      unavailable: "设置不可用",
      noRecord: "运行时没有返回设置记录。"
    },
    importedHooks: {
      noteUntrusted: "未批准——这些导入的钩子不会运行。请检查命令后再批准。",
      noteChanged: "批准后已更改——导入的钩子已关闭。请检查命令后再批准。",
      approved: "已批准",
      changed: "已更改",
      notApproved: "未批准",
      nothing: "无需批准",
      title: "从 Claude Code 导入",
      jsonLabel: "导入的钩子 JSON（只读）",
      approveHint: "仅允许这些命令在此项目中运行",
      approving: "正在批准",
      approve: "批准导入的钩子",
      note: "读取自 Claude Code 设置并转换为 Mokun 工具名称。请在那些文件中编辑；Mokun 从不写入它们。任何更改都会使其关闭，直到你再次批准。"
    },
    index: {
      loadError: "索引状态不可用——请连接到 Mokun 运行时。",
      title: "已索引的文件夹",
      searchOffTitle: "文档搜索已关闭",
      searchOffText: "打开上方的“搜索文档”，即可为此项目的文档和聊天的工作文件夹建立索引。",
      nothingTitle: "尚未建立任何索引",
      nothingText:
        "Mokun 可以搜索你的文档并在回答中引用：PDF、Word、Excel、幻灯片和笔记。在聊天中选择一个工作文件夹，或向项目添加文档。Mokun 会在后台为它们建立索引，所有内容都保留在{{device}}上。",
      loading: "正在加载索引状态",
      resume: "继续",
      pause: "暂停",
      progress: "索引进度",
      searchable: "可搜索",
      unreadable_other: "{{count}} 个文件无法读取",
      notIndexed: "尚未索引",
      openFile: "打开 {{file}}",
      andMore_other: "另有 {{count}} 个",
      searchOffTextAll: "打开上方的“搜索文档”，即可为聊天的工作文件夹建立索引。"
    },
    lsp: {
      title: "语言服务器",
      installed: "已安装",
      installFailed: "安装失败",
      whatIsThis: "这是什么？",
      whereFrom: "来源",
      whereFromBody:
        "如果你的项目在 node_modules 中有自己的服务器，Mokun 会使用它——其版本与项目一致。否则 Mokun 会使用为你安装的副本。不会进行全局安装，也不会打包进应用，因此服务器绝不会过时或与你的工具链冲突。",
      explainer:
        "语言服务器是真正理解某种语言的后台程序——VS Code 中“转到定义”就是靠它实现的。安装后，Mokun 能找到函数的每个真实调用者，而不是靠文本搜索猜测，并能在编辑后立即发现类型错误。这是可选的——没有它时，Mokun 会退回到文本搜索并告诉你。你只需要安装实际使用的语言。",
      ready: "就绪",
      installing: "正在安装…",
      install: "安装",
      copied: "已复制到剪贴板：{{command}}",
      copyCommand: "复制命令",
      docs: "{{server}} 文档",
      checking: "正在检查…",
      empty: "未配置语言服务器。",
      usedHere: "此项目使用",
      diagnosticsOnly: "仅诊断",
      source: {
        project: "项目",
        managed: "由 Mokun 安装",
        path: "系统"
      },
      detailOrigin: "{{types}} · {{origin}}",
      detailNotInstalled: "{{types}} · 未安装",
      detailToolchain: "{{types}} · 随工具链提供：{{command}}",
      seeDocs: "参见文档",
      infoWhatTitle: "它是什么",
      infoWhat:
        "一个理解某种编程语言的小型后台程序——也就是 VS Code 中“转到定义”和红色错误下划线背后的组件。它使用标准协议（LSP），因此 Mokun 可以启动其中任意一个。",
      infoWhyTitle: "Mokun 为什么需要它",
      infoWhy:
        "文本搜索匹配的是字母，语言服务器理解的是含义。如果两个类都有名为 handleClick 的方法，grep 会把两者都找出来，却无法告诉你哪里调用的是哪一个。语言服务器会解析真实的绑定，因此 Mokun 在重命名或删除任何内容之前都能找到每个调用方——并在编辑后立即报告类型错误，而不必等到下次构建。",
      infoNoneTitle: "如果你不安装任何东西",
      infoNone:
        "Mokun 仍可正常工作。它会退回到文本搜索，并在工具结果中说明，而不是假装某个符号没有调用方。"
    },
    model: {
      title: "模型",
      subtitle: "新生成内容使用的当前模型。",
      none: "没有可用的模型",
      filter: "筛选模型",
      search: "搜索模型…",
      noMatch: "没有匹配的模型",
      inChat: "聊天中",
      switching: "正在切换…"
    },
    activeTools: {
      sentWithEveryChat: "随每个聊天发送",
      tokensOfTotal: "{{on}} / {{all}}",
      thousandsOfTokens: "{{value}}k 个 token",
      tokens_other: "{{count}} 个 token",
      loading: "正在加载工具…",
      groups: {
        files: "文件",
        web: "Web",
        artifacts: "页面和白板",
        word: "Word",
        spreadsheets: "Excel",
        presentations: "PowerPoint",
        officeEdits: "编辑 Office 文件",
        analysis: "数据分析",
        tasks: "任务",
        code: "Shell 与检查",
        integrations: "连接器",
        whiteboards: "白板",
        browser: "浏览器控制"
      }
    },
    officePack: {
      checking: "正在检查…",
      install: "安装…",
      confirmLabel: "要安装 Office 渲染包吗？",
      confirmText:
        "LibreOffice {{version}}——{{cost}}。它保存在 Mokun 自己的文件夹中，可在此处移除。",
      download: "下载并安装"
    },
    sandbox: {
      windows: "Windows 沙盒",
      os: "系统沙盒",
      setupFailed: "设置失败：{{error}}",
      cancelled: "你在管理员权限提示中取消了设置。",
      active: "{{helper}} 已在{{device}}上启用——所有项目的命令都在其中运行。",
      requiredNotReady:
        "{{helper}} 在{{device}}上尚未就绪——在就绪之前，所有项目中的本地命令都会被拒绝。",
      notReady: "{{helper}} 尚未就绪——命令将在沙盒外运行。",
      settingUp: "正在配置…",
      setUp: "配置沙盒",
      loopbackClosed: "命令无法访问在这台电脑上运行的服务器。",
      allowLocalServers: "允许本地服务器",
      checking: "正在检查…",
      recheck: "重新检查"
    },
    permissions: {
      addLabel: "添加权限规则",
      kind: "类型",
      kindLabel: "规则类型",
      decisionRule: {
        deny: "拒绝规则",
        ask: "询问规则",
        allow: "允许规则"
      },
      decisionRules: {
        deny: "拒绝规则",
        ask: "询问规则",
        allow: "允许规则"
      },
      settingsFile: "设置文件",
      writeTo: "写入 {{path}}",
      ruleLabel: "权限规则",
      rulePlaceholder: "规则（例如 Bash(npm test:*)、Read(./secrets/**)、mcp__github）",
      removeRule: "移除规则 {{rule}}",
      readOnlyRule: "只读规则",
      readOnlyHint: "只读——此层级不能在设置中编辑",
      notLoaded: "未加载",
      noRules: "没有规则",
      ruleCount_other: "{{count}} 条规则",
      title: "权限规则",
      subtitle:
        "来自 Mokun 权限文件和 Claude Code 设置的允许、询问和拒绝规则。拒绝优先于询问，询问优先于允许——规则的顺序无关紧要。",
      note: "这里可以编辑你的用户文件和此项目本地文件中的规则。托管文件、共享的项目文件和 Claude Code 文件是只读的——请手动编辑。只有用户设置或托管设置可以授予访问权限：项目文件、本地文件或导入文件中的允许规则和默认模式会被忽略。",
      defaultMode: "默认模式",
      files: "文件",
      filesLabel: "权限文件",
      present: "存在",
      notPresent: "不存在",
      rules: "规则",
      empty: "没有权限规则。批准遵循会话的批准模式和上方允许的命令。",
      addRule: "添加规则",
      ignoredTitle: "已忽略的允许规则（{{count}}）",
      ignoredSubtitle:
        "在项目文件或导入的文件中找到。只有用户设置或托管设置可以授予权限，因此这些规则不生效。",
      ignoredLabel: "已忽略的允许规则"
    },
    privacy: {
      onDevice: "在此设备上",
      localFirst: "本地优先",
      localFirstDetail:
        "Mokun 以本地为先。聊天、记忆和项目文件都保留在{{device}}上。提供商 API 密钥存储在“{{store}}”中，而不是项目 JSON 中。",
      noAccount: "无需 Mokun 云账户",
      providersOnly: "云端 LLM 提供商只会收到你在该聊天中发送的内容",
      noReporting: "不上报使用情况",
      noReportingDetail:
        "代码索引（CodeGraph）在关闭使用情况上报的状态下运行。应用中的 token 和进度数字都在此设备上计算，从不发送到任何地方。",
      webPages: "网页",
      browser: "内置浏览器",
      browserDetail: "Mokun 使用自带的浏览器读取网页，而不是你安装的 Chrome。",
      perProject: "按项目",
      perProjectSubtitle: "Mokun 记住和学习什么，按项目分别决定。",
      memory: "记忆",
      memoryDetail: "跨聊天保留的事实和偏好。",
      memoryButton: "此项目的记忆…"
    },
    hooks: {
      noteUntrusted: "未批准——这些钩子不会运行。请检查命令，然后点击“保存”以批准。",
      noteChanged: "批准后已更改——钩子已关闭。请检查命令，然后点击“保存”以批准。",
      savedApproved: "钩子已保存并批准。",
      saved: "钩子已保存。",
      importedApproved: "导入的钩子已批准。",
      title: "项目钩子",
      subtitle:
        "在智能体工作的特定时刻自动运行的命令（例如提交之前）。保存在此项目的 .mokun/hooks.json 中。",
      saving: "正在保存",
      save: "保存",
      jsonLabel: "项目钩子 JSON",
      insertTemplate: "插入模板",
      note: "支持的事件：SessionStart、UserPromptSubmit、PreToolUse、PostToolUse、PostToolUseFailure、PostToolBatch、Stop。工具事件支持 shell_exec、workspace_write 或 shell_exec|shell_start 等匹配值。退出码 2 表示阻止；stdout 中的 JSON 可以返回 decision/block 或 additionalContext。钩子会以你的完整环境运行 Shell 命令，因此来自克隆仓库或智能体编辑的钩子文件在你于此处保存之前保持关闭。"
    },
    projectIndex: {
      rebuilt_other: "项目索引已重建（{{count}} 个项目）",
      failed: "重建失败",
      title: "项目索引",
      rebuild: "重建索引",
      detail: "仅在列表中缺少项目时需要——根据磁盘上的项目文件夹重建列表。",
      hint: "扫描 Projects 文件夹，并根据磁盘上的清单重建 index.json",
      rebuilding: "正在重建…"
    },
    rolePicker: {
      modelRequired: "{{provider}} · 需要选择模型",
      withModel: "{{provider}} · {{model}}",
      defaultModel: "默认模型",
      sameAsChat: "与聊天相同",
      hint: "在“提供商”中勾选模型即可填充此列表。",
      manage: "管理模型…",
      unchecked: "{{provider}} · 未在“提供商”中勾选",
      defaultProvider: "默认提供商",
      model: "模型",
      helpersUse: "子智能体将使用：{{model}}",
      helperModel: "子智能体模型"
    },
    field: {
      sandboxEnforced: "由桌面应用强制执行——沙盒的最低级别不可降低。",
      sandboxEnforcedHelp: "桌面应用中强制使用系统沙盒（require）",
      secretDesktopOnly: "由桌面应用保存在系统凭据存储中。"
    },
    view: {
      searchLabel: "搜索设置",
      search: "搜索",
      clearSearch: "清除搜索",
      noMatching: "没有匹配的设置",
      matching_other: "{{count}} 个匹配的设置",
      showingFirst: "显示 {{total}} 个结果中的前 {{shown}} 个",
      matches: "匹配项",
      settings: "设置",
      category: "设置类别",
      results: "搜索结果",
      open: "打开{{category}}",
      noMatches: "请尝试其他关键词——搜索范围包括设置名称和类别。",
      noMatchesTitle: "无匹配项"
    },
    share: {
      checkFailed: "导出检查失败",
      exportFailed: "导出失败",
      exported: "配置已导出",
      previewFailed: "预览失败",
      notSetupFile: "不是 Mokun 配置文件",
      title: "分享配置",
      row: "技能、命令、子智能体和连接器",
      rowDetail:
        "分享给其他人——不含你的密钥。写入文件前会检查机密：连接器密钥和令牌绝不会随文件导出；其他看起来像机密的内容由你决定。导入的钩子和连接器在你批准之前保持关闭。",
      export: "导出配置…",
      import: "导入配置…",
      working: "正在处理…",
      exportGroup: "导出配置",
      skill: "技能 · {{name}}",
      command: "命令 · /{{name}}",
      agent: "自动化 · {{name}}",
      mcpServer: "连接器 · {{name}}",
      hooks_other: "钩子 · {{count}} 条命令",
      hooksHelp: "接收方需要先批准才能运行它们。",
      leftOut: "已排除：{{message}}",
      decisionFor: "{{location}} 的处理方式",
      leaveOut: "排除",
      leaveOutTitle: "排除",
      include: "原样包含",
      includeTitle: "包含",
      decide_other: "还有 {{count}} 项需要你决定",
      exportButton: "导出…",
      importGroup: "导入配置",
      item: "{{kind}} · {{name}}——{{status}}",
      status: {
        unchanged: "已存在",
        conflict: "与你的不同",
        new: "新建"
      },
      replaceMine: "替换我的版本",
      importButton: "导入"
    },
    inspector: {
      title: "检查器",
      subtitle: "右侧检查器何时显示。“自动”会根据窗口宽度决定。",
      label: "检查器可见性",
      auto: "自动",
      shown: "始终显示",
      hidden: "始终隐藏"
    },
    skillHooks: {
      revoked: "已撤销对“{{skill}}”的批准——在你再次允许之前，它的钩子保持关闭。",
      notApproved: "“{{skill}}”未被批准。",
      title: "已批准的技能钩子",
      subtitle: "你在此项目中允许其钩子命令的技能包。",
      count_other: "{{count}} 项批准",
      note: "批准只针对一个确切的包版本；包的任何更改都会再次询问。撤销会立即关闭该技能的钩子，下次激活该技能时 Mokun 会再次询问。",
      empty: "没有已批准的技能钩子。技能的钩子首次运行前，Mokun 会先询问。",
      listLabel: "已批准的技能钩子",
      noPath: "未记录包路径",
      revokeLabel: "撤销 {{skill}}",
      revoking: "正在撤销…",
      revoke: "撤销",
      revokeConfirmTitle: "要撤销 {{skill}} 的钩子吗？",
      revokeConfirmMessage: "其钩子命令将不再在此项目中运行。下次该技能激活时，Mokun 会再次询问。"
    },
    voice: {
      speechOutput: "语音输出",
      voice: "回答语音",
      voicesFailed: "无法加载语音。",
      notInstalled: "未安装",
      speed: "速度",
      preview: "预览",
      playSample: "播放示例",
      sample: "这就是 Mokun 的声音。",
      output: "输出",
      systemDefault: "系统默认",
      talkMode: "语音模式",
      microphone: "麦克风",
      terms: "随附模型条款",
      read: "阅读",
      audioDevices: "音频设备",
      refresh: "刷新"
    },
    jsonBackup: {
      notObject: "设置文件必须是 JSON 对象"
    },
    sharedMemoryHeading: "记忆",
    sharedSearchHeading: "搜索",
    sharedMemoryCodeNote: "代码项目有自己的记忆。",
    sharedOpenProjectMemory: "打开项目记忆",
    welcome: {
      title: "欢迎",
      replay: "再次显示欢迎页",
      onboarding: "新手引导",
      replayDetail: "重新播放首次启动时的引导。不会更改任何设置。",
      show: "显示"
    }
  },
  ja: {
    common: {
      off: "オフ",
      on: "オン",
      always: "常に",
      loading: "読み込み中…",
      add: "追加",
      remove: "削除",
      cancel: "キャンセル",
      dangerZone: "危険な操作",
      increase: "{{label}} を増やす",
      decrease: "{{label}} を減らす",
      infoSection: "{{title}}：{{body}}"
    },
    schema: {
      search: {
        label: "検索方法",
        builtin: "内蔵マルチ検索"
      },
      context: {
        title: "コンテキスト",
        autoDetect: "モデルに自動で合わせる",
        autoDetectHelp:
          "サーバがアクティブなモデルについて報告するコンテキストサイズを使います。オフにすると、下で固定の上限を設定できます。",
        size: "コンテキストサイズ",
        buffer: "回答用に確保する余白",
        noteSummarize:
          "チャットが上限に近づくと、古いメッセージが要約され、会話を続けられるようになります。",
        noteComposer: "モデルと思考レベルは入力欄で選択します。"
      },
      chats: {
        title: "チャットと添付ファイル",
        noteRestart: "新しいフォルダは Mokun の再起動後に使用されます。",
        largestImage: "最大画像サイズ",
        noteScale: "大きな画像は、モデルに送信する前に縮小されます。",
        notifications: "通知",
        notificationsHelp:
          "重要：チャットが対応を求めているとき、または実行が失敗したり途中で停止したりしたとき。すべて：回答の準備ができたときにも通知します。",
        important: "重要",
        all: "すべて",
        designEverywhere: "每个聊天都有设计品质",
        designEverywhereDetail:
          "使用云端模型的聊天中制作的演示文稿、文档和页面，会遵循“设计”标签页的指引。本地模型保留更轻量的指引——经测量质量相同且更快。",
        loginItem: "ログイン時に Mokun を開く",
        loginItemDetail: "スケジュール付きオートメーションをシステムトレイで実行し続けます"
      },
      office: {
        title: "Office のレンダリング",
        subtitle:
          "オプション：Word、Excel、PowerPoint のプレビューと古い .doc/.xls/.ppt ファイル用の LibreOffice。依頼したときだけダウンロードします。"
      },
      web: {
        title: "Web 検索",
        noteBuiltin:
          "{{device}}上で複数の検索エンジンに同時に問い合わせ、結果をまとめて順位付けします。アカウントやキーは不要です。",
        noteExa:
          "Exa はキーワードではなく意味でページを探します。キーなしでも使えます。キーがあると上限が上がります。",
        apiKey: "API キー",
        optional: "任意",
        braveKeyPlaceholder: "Brave Search の API キー",
        serverUrl: "サーバ URL",
        noteDuckDuckGo: "キー不要です。失敗した場合、Mokun は自動的に別のエンジンに切り替えます。"
      },
      reading: {
        title: "ページの読み取り",
        subtitle:
          "ページによっては、JavaScript を実行しないと内容が表示されません。Mokun はまずページをすばやく読み込み、必要なときだけブラウザで開きます。",
        openPages: "ページを開く",
        auto: "自動（推奨）",
        alwaysBuiltin: "常に内蔵ブラウザで開く",
        builtinWhenNeeded: "必要に応じて内蔵ブラウザ",
        crawl4ai: "必要に応じて Crawl4AI",
        never: "JavaScript を実行しない"
      },
      browserPane: {
        title: "ブラウザペイン",
        developerMode: "開発者モード",
        developerModeDetail:
          "エージェントがブラウザペインのコンソールとネットワークログを読み取り、ページ内で JavaScript を実行できるようにします。他のサイトでの JavaScript の実行は先に確認を求め、自分のローカルページや常に許可したサイトではそのまま実行します。",
        searchEngine: "検索エンジン",
        searchEngineHelp:
          "アドレスではない文字列を入力したときに、アドレスバーが使う検索エンジンです。",
        searchEngineCustom: "カスタム URL",
        searchUrl: "検索 URL",
        searchUrlNote: "検索語を入れる位置に %s を使います。"
      },
      connection: {
        title: "接続",
        subtitle: "Mokun がモデルのプロバイダを待つ時間と、エラー後に再試行する回数。",
        timeout: "回答を待つ最大時間",
        retries: "エラー後の再試行回数"
      },
      onDevice: {
        title: "オンデバイス検索モデル",
        subtitle:
          "{{device}}上で意味による検索を行う小さなモデルです。すべてのプロジェクトに適用されます。",
        semantic: "意味で検索",
        semanticDetail:
          "単語の一致だけでなく、同じ意味のメモリやドキュメントの一節を見つけ、作業フォルダ内の検索も再確認します。オフにすると最大約 3 GB の RAM を節約でき、検索は単語の一致のみになります。"
      },
      saveTokens: {
        title: "トークンの節約",
        subtitle:
          "実験的機能。どちらも小さなコンテキストウインドウでの会話を安く速くしますが、読みやすさは多少下がります。",
        terse: "簡潔な回答",
        terseInfo: "簡潔な回答（原始人モード）",
        lite: "ライト",
        liteBody: "つなぎ言葉や社交辞令を省きます。",
        full: "フル",
        fullBody: "短い文で、要点だけを伝えます。",
        ultra: "ウルトラ",
        ultraBody: "電報スタイル：できるだけ少ない語数で。",
        compact: "コンパクトなツールデータ",
        compactInfo: "コンパクトなツールデータ（TOON）",
        whatItDoes: "機能",
        compactBody:
          "表のようなツール結果を、JSON ではなくコンパクトなテキスト形式でモデルに送ります。必要なトークンが少なくなります。",
        separator: "列の区切り文字",
        comma: "カンマ",
        tab: "タブ",
        pipe: "パイプ"
      }
    },
    project: {
      memory: {
        chatSpace: "一般チャットでメモリを使う",
        chatSpaceDetail:
          "Mokun は一般チャットでの長く役立つ事実や好みを、プロジェクトとは分けて覚えます。シークレットチャットの内容が加わることはありません。",
        auto: "自動で覚える",
        autoDetail:
          "チャットの後、Mokun は長く役立つ事実や好み（使用技術、命名ルール、決定事項など）を保存するので、同じことを繰り返し伝える必要がありません。"
      },
      index: {
        search: "ドキュメントを検索",
        searchDetail:
          "このプロジェクトのドキュメントと各チャットの作業フォルダをインデックス化し、回答で調べたり引用したりできるようにします。",
        rerank: "すべての検索をより正確に",
        rerankDetail:
          "チャットの作業フォルダ内の検索は、リランカーが時間内に応答すれば、{{device}}上で再確認されます。オンにすると、すべての検索で同じ処理を行います。検索ごとに 2〜3 秒かかり、実行中は約 3 GB の RAM を使います。",
        semanticOff:
          "{{device}}では意味による検索がオフのため、検索は単語の一致のみで、リランクは行われません。",
        openSettings: "設定を開く",
        searchDetailAll:
          "各チャットの作業フォルダをインデックス化し、回答で調べたり引用したりできるようにします。"
      },
      subAgents: {
        title: "サブエージェント",
        enable: "エージェントにサブエージェントの起動を許可",
        enableDetail:
          "サブエージェントはコードベースを調べたり、質問を調査したり、別々の部分を並行して作業したりします。それぞれ独自のコンテキストで動き、結果は要約として返ってきます。オフの場合、エージェントはメインのチャットですべて自分で行います。",
        modelTitle: "サブエージェントのモデル",
        modelSubtitle:
          "サブエージェントはメインのチャットとは別のモデルを使えます。小さく速いモデルにすると、多くの場合すばやく低コストに動きます。プロバイダでチェックしたモデル（入力欄と同じリスト）から選んでください。",
        parallelTitle: "並行作業",
        parallelSubtitle:
          "同時に実行できるサブエージェントの数です。多いほど早く終わりますが、コンピュータやプロバイダへの負荷が増えます。上限を超えたサブエージェントは順番を待ちます。",
        atOnce: "同時実行するサブエージェント数",
        parallelNote:
          "メインのモデルと同じローカルサーバ上のサブエージェントは、サーバが複数のリクエストを同時に処理できない限り（llama.cpp --parallel 2 以上）、メインのモデルを遅くします。別のプロバイダやリモートのモデルを使えば避けられます。"
      },
      shell: {
        title: "シェルコマンド",
        subtitle:
          "このプロジェクトでエージェントが実行するコマンドのうち、確認なしで行える操作です。",
        autoApprove: "すべてのコマンドを確認なしで実行",
        autoApproveDetail:
          "信頼できるプロジェクトでは便利ですが、エージェントはファイルの削除を含め、何でも実行できるようになります。オフのままにしてコマンドを承認するか、「すべてのプロジェクト」で安全なコマンドを許可してください。",
        sandbox: "サンドボックス",
        whenAvailable: "利用可能な場合",
        network: "インターネットへのアクセスを許可",
        networkDetail:
          "オフの場合、組み込みレジストリ一覧以外はサンドボックスがオフラインのままです（プライベート npm レジストリ、フォント、CDN、brew にはオンかコマンドごとの承認が必要）。npm・pip・cargo のインストールは既に動作し、リスクのあるコマンドは引き続き確認します。{{device}}上のサービス（localhost）には引き続き接続できます（データベースや HTTP プロキシを含む）。ただし、SOCKS/Tor プロキシ、Docker の TCP ポート（Docker アクセスがオフの場合）、このアプリと設定済みモデルサーバのポートは除きます。",
        networkDetailLinux:
          "オフの場合、組み込みレジストリ一覧以外はサンドボックスがオフラインのままです（プライベート npm レジストリ、フォント、CDN、brew にはオンかコマンドごとの承認が必要）。npm・pip・cargo のインストールは既に動作し、リスクのあるコマンドは引き続き確認します。オフの間、{{device}}上のサービス（localhost）にはサンドボックスから接続できません。",
        networkDetailWindows:
          "オフの場合、サンドボックスは完全にオフラインです。Windows にはレジストリの許可リストがないため、npm・pip・cargo のインストール、プライベートレジストリ、フォント、CDN にはオンかコマンドごとの承認が必要です。リスクのあるコマンドは引き続き確認します。",
        localServers: "ローカルサーバを許可",
        localServersDetail:
          "サンドボックス内のコマンドが開発サーバを起動し、エージェントがブラウザペインで開けるようにします。すべてのインターフェイスで待ち受けるサーバは、自分で起動したものと同様にネットワークからアクセスできます。",
        dockerAccess: "Docker アクセスを許可",
        dockerAccessDetail:
          "サンドボックス内のコマンドが Docker デーモンに接続し、レジストリ認証設定を読めるようにします。ソケットはデーモン級の権限です。オフのままだと docker コマンドは引き続きサンドボックス退出の確認を待ちます。",
        dockerAccessDetailLinux:
          "サンドボックス内のコマンドが、ユーザセッションのルートレス Docker デーモンを使い、レジストリのログイン情報を読めるようにします。システム全体の Docker デーモンは、このスイッチに関係なくサンドボックスから接続できます（docker グループへの所属に従います）。",
        files: "プロジェクトのファイル",
        canChange: "変更可能",
        readOnly: "読み取り専用",
        sandboxNoteMacos:
          "各コマンドを囲む macOS の境界です。コマンドが変更できるのは、このプロジェクト内のファイル、一時フォルダ、パッケージキャッシュだけです。「常に」では、サンドボックスを起動できないときはコマンドを実行しません。",
        sandboxNoteLinux:
          "各コマンドを囲む Linux の境界です。コマンドが変更できるのは、このプロジェクト内のファイル、一時フォルダ、パッケージキャッシュだけです。「常に」では、サンドボックスを起動できないときはコマンドを実行しません。",
        sandboxNoteWindows:
          "各コマンドを囲む Windows の境界です。コマンドが変更できるのは、このプロジェクト内のファイル、一時フォルダ、パッケージキャッシュだけです。「常に」では、サンドボックスを起動できないときはコマンドを実行しません。"
      },
      writes: {
        title: "ファイルの変更",
        subtitle:
          "このプロジェクトのファイルを変更する前に、エージェントが確認するタイミングです。",
        ask: "書き込み前に確認",
        askHelp:
          "しない：自律性を保ちます。危険なツール：中リスク以上のツールで確認します。すべての書き込み：すべての書き込みで確認します。",
        never: "しない",
        risky: "危険なツール",
        every: "すべての書き込み"
      },
      deps: {
        title: "依存関係",
        subtitle: "エージェントがこのプロジェクトにインストールするパッケージのガードレール。",
        blockScripts: "npm のインストールスクリプトをブロック",
        blockScriptsDetail:
          "パッケージはインストール中に独自のコードを実行できます。オンにすると、インストールに --ignore-scripts が使われ、予期せぬ実行を防ぎます。"
      },
      mcp: {
        enable: "このプロジェクトでコネクタを使う",
        enableDetail: "オフの場合、このプロジェクトではコネクタは起動しません。",
        enableAll: "コネクタを使う",
        enableAllDetail: "オフの場合、どのチャットでもコネクタは起動しません。",
        appNote: "設定のコネクタはここにも適用されます。"
      },
      skills: {
        enable: "このプロジェクトでスキルを使う",
        enableDetail: "オフの場合、このプロジェクトではスキルは使われません。",
        enableAll: "スキルを使う",
        enableAllDetail: "オフの場合、どのチャットでもスキルは使われません。",
        appNote: "設定のスキルはここにも適用されます。"
      },
      docsync: {
        enable: "このプロジェクトの技術スタックのドキュメントを取得",
        enableDetail:
          "Mokun はこのプロジェクトで使われているライブラリとバージョンを検出してドキュメントをダウンロードするので、エージェントはうろ覚えで推測する代わりに正しいドキュメントを参照します。"
      },
      ownNote: "このプロジェクトは独自の設定を使っています。",
      useAppSetting: "アプリの設定を使う"
    },
    categories: {
      providers: {
        label: "プロバイダ",
        description: "アカウント、API キー、入力欄で選べるモデル。"
      },
      context: {
        label: "コンテキスト",
        description: "モデルが一度に参照できる会話の量。"
      },
      appearance: {
        label: "外観",
        description: "チャットの見た目と回答の表示方法。"
      },
      chats: {
        label: "チャットと添付ファイル",
        description: "チャットの保存場所、メッセージに添付できるもの、Mokun が通知するタイミング。"
      },
      activeTools: {
        label: "有効なツール",
        description:
          "各チャットがモデルに送るツールです。オフにしたツールも使えます。チャットで必要になると Mokun が読み込みます。"
      },
      webSearch: {
        label: "Web 検索",
        description: "質問に最新情報が必要なとき、Mokun が Web を検索して読む方法。"
      },
      shell: {
        label: "シェルとセキュリティ",
        description: "すべてのプロジェクトで確認なしに実行できるシェルコマンド。"
      },
      voice: {
        label: "音声",
        description: "会話モードと読み上げの音声、速度、マイク。"
      },
      languageServers: {
        label: "言語サーバ",
        description: "エディタと同じコード理解を Mokun にも。"
      },
      dataImport: {
        label: "导入数据",
        description: "从 ChatGPT、Claude 和其他助手带来记忆、聊天和项目。"
      },
      backup: {
        label: "バックアップ",
        description: "{{device}}の Mokun データをバックアップし、セットアップを共有します。"
      },
      companion: {
        label: "iOS コンパニオン",
        description:
          "Mokun の iPhone アプリがローカルネットワーク経由で{{device}}に接続できるようにします。"
      },
      privacy: {
        label: "プライバシー",
        description: "お使いのマシンに残るもの。"
      },
      keyboard: {
        label: "キーボード",
        description:
          "デフォルトのショートカット。デスクトップアプリではまだ割り当てを変更できません。"
      },
      personalization: {
        label: "パーソナライズ",
        description:
          "Mokun の回答のしかたと、Mokun に知っておいてほしいこと。これは Mokun 自身の指示に加えるもので、置き換えることはありません。"
      },
      advanced: {
        label: "詳細設定",
        description: "接続、デバイス上のモデル、トークン節約、設定ファイル。"
      },
      skills: {
        label: "スキル",
        description:
          "Mokun がタスクに応じて使う、すぐ使えるノウハウです。すべてのチャットで使えます。プロジェクトは独自のものを追加したり、オフにしたりできます。"
      },
      connectors: {
        label: "コネクタ",
        description:
          "カレンダー、データベース、課題管理ツールなど、Mokun が使えるアプリとサービスです。すべてのチャットで使えます。プロジェクトは独自のものを追加したり、オフにしたりできます。"
      },
      memory: {
        label: "メモリと検索",
        description:
          "Mokun が一般のチャットをまたいで覚えていること、検索できるドキュメントです。プロジェクトごとに独自のものを持ちます。"
      }
    },
    searchRows: {
      providers: {
        keys: {
          title: "API キー",
          subtitle: "プロバイダの認証情報"
        },
        default: {
          title: "デフォルトのモデル",
          subtitle: "すべてのチャットで使用"
        },
        custom: {
          title: "カスタムエンドポイント",
          subtitle: "OpenAI 互換サーバ"
        }
      },
      context: {
        tokens: {
          title: "コンテキストサイズ",
          subtitle: "プロンプトウインドウのサイズ"
        },
        auto: {
          title: "モデルに自動で合わせる",
          subtitle: "コンテキスト長を自動検出"
        },
        buffer: {
          title: "回答用に確保する余白",
          subtitle: "安全バッファの割合"
        }
      },
      appearance: {
        theme: {
          title: "テーマ",
          subtitle: "システム、ライト、ダーク"
        },
        language: {
          title: "言語",
          subtitle: "Mokun のメニュー、設定、メッセージの言語"
        },
        font: {
          title: "文字サイズ"
        },
        tokenCounts: {
          title: "トークン使用量を表示"
        },
        reveal: {
          title: "回答の表示",
          subtitle: "なめらか、または即時"
        },
        density: {
          title: "ツールのステップ",
          subtitle: "ツール行の密度"
        },
        mapLookup: {
          title: "場所をオンラインで検索",
          subtitle: "回答内の場所の地図"
        },
        pet: {
          title: "デスクペット",
          subtitle: "アニメーションするコーヒーカップの相棒"
        },
        inspector: {
          title: "インスペクタ",
          subtitle: "自動、常に表示、非表示"
        }
      },
      chats: {
        folder: {
          title: "チャットフォルダ",
          subtitle: "チャットの保存場所"
        },
        imageSize: {
          title: "最大画像サイズ"
        },
        notifications: {
          title: "通知",
          subtitle: "オフ、重要のみ、すべて"
        },
        designEverywhere: {
          title: "每个聊天都有设计品质"
        },
        defaultDesignSystem: {
          title: "デフォルトのデザインシステム"
        }
      },
      web: {
        engine: {
          title: "検索方法",
          subtitle: "内蔵、Exa、DuckDuckGo、Brave、SearXNG"
        },
        brave: {
          title: "Brave Search の API キー"
        },
        searxng: {
          title: "SearXNG サーバの URL"
        },
        fetch: {
          title: "ページを開く",
          subtitle: "JavaScript でページを読む"
        },
        apiKey: { subtitle: "Exa, Brave" }
      },
      shell: {
        allowlist: {
          title: "許可するコマンドのプレフィックス",
          subtitle: "許可リスト"
        },
        permissionRules: {
          title: "権限ルール",
          subtitle: "許可・確認・拒否のファイル"
        }
      },
      voice: {
        voice: {
          title: "回答の音声"
        },
        speed: {
          title: "速度"
        },
        output: {
          title: "出力デバイス"
        },
        mic: {
          title: "会話モードのマイク"
        },
        terms: {
          title: "同梱モデルの利用条件"
        }
      },
      backup: {
        export: {
          title: "Mokun のデータを書き出す",
          subtitle: "ZIP バックアップ"
        },
        import: {
          title: "Mokun のデータを読み込む",
          subtitle: "結合または置き換え"
        },
        rebuildIndex: { subtitle: "ディスク上のマニフェストから" }
      },
      companion: {
        enable: {
          title: "iOS コンパニオン",
          subtitle: "QR コードでペアリング"
        },
        port: {
          title: "コンパニオンのポート"
        }
      },
      privacy: {
        local: {
          title: "ローカル優先のプライバシー",
          subtitle: "資格情報ストア、クラウドアカウント不要"
        },
        telemetry: {
          title: "テレメトリ",
          subtitle: "CodeGraph はオプトアウト済み"
        },
        appManagement: {
          title: "調査用ブラウザ",
          subtitle: "Chrome / Playwright リサーチ用ブラウザ"
        }
      },
      keyboard: {
        shortcuts: {
          title: "キーボードショートカット",
          subtitle: "標準のショートカット"
        },
        hotkey: "ホットキー"
      },
      adv: {
        timeout: {
          title: "回答を待つ時間",
          subtitle: "リクエストのタイムアウト"
        },
        retries: {
          title: "エラー後の再試行回数",
          subtitle: "最大再試行回数"
        },
        onDeviceModels: {
          title: "意味で検索",
          subtitle: "デバイス上の検索モデル、意味検索、リランカー"
        },
        caveman: {
          title: "簡潔な回答",
          subtitle: "原始人モード（実験的）"
        },
        toon: {
          title: "コンパクトなツールデータ",
          subtitle: "TOON（実験的）"
        },
        export: {
          title: "設定を書き出す"
        },
        settingsFile: "設定ファイル",
        import: {
          title: "設定を読み込む"
        },
        reset: {
          title: "設定をデフォルトに戻す"
        },
        budget: {
          title: "タスクの予算",
          subtitle: "直前のリクエストのトークン使用量、所要時間、コスト（定価ベースの概算）"
        },
        harness: {
          title: "ハーネス診断",
          subtitle: "開発者向け"
        }
      },
      customize: {
        memory: {
          auto: {
            title: "自動で覚える",
            subtitle: "メモリの自動抽出"
          },
          chatSpace: {
            title: "一般チャットでメモリを使う"
          }
        },
        index: {
          search: {
            title: "ドキュメントを検索",
            subtitle: "ドキュメントのインデックス、作業フォルダ"
          },
          rerank: {
            title: "すべての検索をより正確に",
            subtitle: "デバイス上のリランカー"
          }
        },
        subagents: {
          title: "サブエージェント",
          subtitle: "モデル、並列数の上限"
        },
        security: {
          sandbox: {
            title: "シェルのサンドボックス",
            subtitle: "自動承認、ネットワーク、ファイルシステム"
          },
          writes: {
            title: "書き込み前に確認",
            subtitle: "書き込みの確認"
          },
          hooks: {
            title: "プロジェクトのフック"
          },
          skillHooks: {
            title: "承認済みのスキルフック"
          },
          npm: {
            title: "npm のインストールスクリプト",
            subtitle: "サプライチェーン、新しい依存関係"
          }
        },
        mcp: {
          title: "コネクタ"
        },
        skills: {
          title: "スキル"
        },
        docsync: {
          subtitle: "プロジェクトのスタック向けライブラリドキュメント"
        }
      },
      personalization: {
        length: "簡潔、標準、詳細から選べる回答の長さ",
        tone: "遊び心、やさしい、ニュートラルのいずれか",
        language: "自分の言語に合わせるか、固定の言語を使う"
      }
    },
    diagnostics: {
      title: "診断",
      subtitle: "このチャットでエージェントのハーネスが介入した回数。",
      normalizations: "正規化",
      fidelityWarnings: "忠実度の警告",
      demotions: "降格",
      rollbacks: "ロールバック",
      recoveryEvents: "リカバリーイベント",
      verdicts: "軌道修正 / ブロック / 拒否",
      disconnected: "ハーネスのカウンターを見るにはランタイムに接続してください。",
      forDevelopers: "開発者向け"
    },
    budget: {
      title: "タスクの予算",
      subtitle:
        "プロバイダが報告した直近のリクエストのトークン数と時間です。費用はプロバイダが送信した場合に表示されます。ホスト型エンドポイントでは定価による見積もり（≈）が表示されることがあります。",
      thisSubmit: "今回の送信（プロバイダ報告のトークン）",
      tokenSplit: "{{total}}（プロンプト {{prompt}} + 応答 {{completion}}）",
      turns: "ターン",
      workTime: "作業時間",
      underMinute: "1 分未満",
      minutes: "{{minutes}} 分",
      empty: "まだ使用量はありません。生成中に表示されます。",
      incomplete: "不完全：一部のターンにプロバイダの使用量がありません",
      thisSession: "このセッション"
    },
    settingsFile: {
      title: "設定ファイル",
      unavailable: "設定を利用できません",
      exportFailed: "書き出しに失敗しました",
      exported: "設定を書き出しました",
      imported: "設定を読み込みました",
      resetFailed: "リセットに失敗しました",
      resetDone: "設定をデフォルトに戻しました",
      move: "設定を別のコンピュータに移す",
      moveDetail:
        "API キーがファイルに書き込まれることはありません。読み込むとファイルが現在の設定に結合され、保存済みの API キーはそのまま残ります。",
      export: "設定を書き出す…",
      import: "設定を読み込む…",
      importLabel: "設定 JSON を読み込む",
      reset: "設定をデフォルトに戻す",
      resetDetail:
        "プロバイダと API キーは保持されます。それ以外（許可するコマンドを含む）はすべて Mokun の出荷時の状態に戻ります。",
      resetting: "リセット中…",
      resetButton: "設定をデフォルトに戻す",
      resetConfirmTitle: "設定をリセットしますか？",
      resetConfirmMessage:
        "環境設定をデフォルトに戻します。API キーとプロバイダの URL は保持され、役割ごとのモデル指定は消去されます。",
      resetConfirmButton: "リセット",
      importConfirmTitle: "この設定を読み込みますか？",
      importConfirmMessage:
        "ファイルの内容で、許可したシェルコマンドと、ファイルに含まれるすべての設定が置き換えられます。保存済みの API キーは保持されます。",
      importConfirmButton: "読み込む"
    },
    allowedCommands: {
      title: "許可するコマンド",
      updateFailed: "更新に失敗しました",
      empty: "許可されたコマンドはありません",
      emptyDetail: "すべてのシェルコマンドに承認が必要になります。",
      listLabel: "許可するコマンド",
      remove: "{{command}} を削除",
      removeHint: "{{command}} を許可リストから削除",
      note: "これらのプレフィックスで始まるコマンドは確認なしで実行され、それ以外は承認ダイアログが表示されます。サンドボックスの外では、破壊的なコマンド（rm -rf など）は、ここで許可していても常に確認されます。サンドボックス内では実行され、「チェックポイントを復元」で元に戻せます。",
      addPrefix: "プレフィックスを追加",
      addLabel: "許可するコマンドを追加",
      placeholder: "例：npm test、git status",
      alwaysNote:
        "承認ダイアログで「常に許可」を選ぶと、ここにプレフィックスが追加されます。プロジェクトは「このプロジェクト」で承認を完全に省略できます。"
    },
    appearance: {
      title: "外観",
      theme: "テーマ",
      language: "言語",
      languageSystem: "システムの言語",
      languageRestart: "Mokun を再起動すると新しい言語に切り替わります。",
      system: "システム",
      light: "ライト",
      dark: "ダーク",
      smooth: "なめらか",
      instant: "即時",
      compact: "コンパクト",
      standard: "標準",
      detailed: "詳細",
      textSize: "文字サイズ",
      tokenUsage: "トークン使用量を表示",
      tokenUsageDetail: "メッセージが使ったトークン数を入力欄の下に表示します。",
      reveal: "回答の表示",
      toolSteps: "ツールのステップ",
      mapLookup: "場所をオンラインで検索",
      mapLookupDetail:
        "回答に出てくる場所の地図を表示します。場所の名前は OpenStreetMap（Windows、Linux）または Apple マップ（Mac）に送信されます。",
      pet: "デスクペット",
      petDetail: "入力欄の横で、エージェントの動きに反応する小さなコーヒーカップ。"
    },
    backup: {
      title: "ローカルバックアップ",
      subtitle:
        "{{device}}のすべてのチャット、プロジェクト、メモリ、設定を 1 つのファイルに保存します。",
      includeLogs: "アプリのログを含める",
      includeTraces: "デバッグトレースを含める",
      row: "バックアップと復元",
      unavailable:
        "バックアップの書き出しと読み込みは Mokun デスクトップアプリで行います。このブラウザプレビューでは利用できません。",
      exporting: "バックアップを書き出し中…",
      exportFailed: "バックアップの書き出しに失敗しました",
      saved: "バックアップを保存しました",
      export: "Mokun のデータを書き出す…",
      merging: "読み込み中（結合）…",
      mergeFailed: "読み込み（結合）に失敗しました",
      merged: "バックアップを読み込みました（結合）",
      importMerge: "読み込む（結合）…",
      replaceTitle: "読み込んで置き換え",
      encrypt: "パスワードで保護",
      encryptDetail:
        "ファイルを暗号化し、チャットを保存されたとおりに残します。パスワードは復元できず、パスワードがないとバックアップを開けません。",
      plainDetail:
        "ファイルは暗号化されません。チャット内のキーやトークンに見えるテキストはプレースホルダに置き換えられるため、復元したチャットは元と異なる場合があります。",
      password: "バックアップのパスワード",
      passwordRepeat: "パスワードを再入力",
      passwordMismatch: "パスワードが一致しません。",
      passwordShort: "8 文字以上にしてください。",
      scopeNote:
        "含まれるもの：チャット、添付ファイル、メモリ、設定、プロジェクトの作業計画。含まれないもの：API キー、チェックポイント（サイズが大きすぎるため）、ナレッジインデックス（必要に応じて再構築されます）。",
      importPassword: "このバックアップのパスワード",
      importPasswordNeeded:
        "このバックアップはパスワードで保護されています。パスワードを入力してから、もう一度読み込んでください。",
      importPasswordWrong:
        "このパスワードではバックアップを開けません。確認してから、もう一度読み込んでください。",
      plansWaiting:
        "{{device}}にまだないプロジェクトフォルダの作業計画は保管されます。そのフォルダを開くと戻ります。",
      replaceDetail:
        "一致するチャットを上書きし、メモリを置き換えます。すべて反映されるか、何も変わらないかのどちらかです。途中で失敗した場合、データは元のままです。それ以外のローカルチャットは残ります。",
      replaceHint:
        "一致するチャットを上書きし、メモリを置き換えます。途中で失敗した場合は何も変わりません。",
      replaceLabel: "読み込んで置き換え",
      replacing: "読み込み中（置き換え）…",
      replaceFailed: "読み込み（置き換え）に失敗しました",
      replaced: "バックアップを読み込みました（置き換え）",
      importReplace: "読み込む（置き換え）…",
      replaceConfirmTitle: "ローカルの Mokun データを置き換えますか？",
      replaceConfirmMessage:
        "一致するチャットを上書きし、メモリを置き換えます。すべて反映されるか、何も変わらないかのどちらかです。途中で失敗した場合、データは元のままです。それ以外のローカルチャットは残ります。",
      replaceConfirmButton: "置き換える",
      includeLsp: "言語サーバのデータを含める"
    },
    chatFolder: {
      title: "チャットフォルダ",
      default: "Mokun のデフォルトの場所です。チャットは常に保存されます。",
      useDefault: "デフォルトを使用",
      choose: "選択…",
      pickerTitle: "チャットのフォルダを選択"
    },
    defaultDesignSystem: {
      title: "デフォルトのデザインシステム",
      detail:
        "独自のデザインシステムがないデザインはこれをもとに始まります。「すべてのチャットでデザイン品質を保つ」がオンの間は、チャットも同様です。"
    },
    companion: {
      title: "iOS コンパニオン",
      starting: "起動中…",
      running: "ポート {{port}} で実行中",
      notRunning: "停止中",
      firewallWindows:
        "Windows ファイアウォールが Node.js の接続受け入れを確認することがあります。プライベートネットワークのみ許可し、パブリックは許可しないでください。",
      firewallLinux:
        "ファイアウォール（ufw、firewalld）が有効な場合は、LAN または tailnet からの TCP {{port}} のみ許可してください。",
      allow: "iOS コンパニオンを許可",
      endpointLan: "LAN",
      endpointNetwork: "ネットワーク",
      desktopOnly: "Mokun デスクトップアプリで利用できます。",
      previewNote:
        "コンパニオンの待ち受けは Mokun デスクトップアプリが起動します。このブラウザプレビューでは利用できません。",
      portRange: "1024〜65535 のポートを選んでください。",
      network: "ほかのデバイスからの接続を許可",
      networkDetail:
        "すべてのネットワークインターフェイスで待ち受け、LAN や tailnet 上の iPhone から接続できるようにします。オフ：{{device}}のみ（127.0.0.1）。",
      loopbackNote:
        "{{device}}でのみ待ち受けています。LAN や tailnet 経由で iPhone をペアリングするには「ほかのデバイスからの接続を許可」をオンにしてください。",
      noAddress:
        "ネットワークアドレスが見つかりません。iPhone をペアリングするには LAN または tailnet に接続してください。",
      port: "ポート",
      portLabel: "コンパニオンのポート",
      networkNote:
        "コンパニオンはすべてのインターフェイスで待ち受けています。ポートは信頼できるネットワーク内でのみ到達可能にし、インターネットへのポート転送は絶対にしないでください。モデルと API キーは{{device}}に残ります。",
      localNote:
        "コンパニオンは{{device}}でのみ待ち受けています。iPhone をペアリングするには「ほかのデバイスからの接続を許可」が必要です。その後、ポートは信頼できるネットワーク内でのみ到達可能にしてください。モデルと API キーは{{device}}に残ります。",
      copyAddress: "アドレスをコピー（{{label}}）",
      qrLabel: "ペアリング用 QR コード",
      audit: {
        approved: "承認",
        connected: "接続",
        disconnected: "切断",
        lockedOut: "ロックアウト",
        authFailed: "認証失敗"
      },
      recent: "最近の接続",
      pairTitle: "iPhone をペアリング",
      qrScan: "Mokun Companion アプリでスキャン",
      codeExpiresIn: "コードは 1 回のみ有効で、{{time}} 後に失効します。",
      codeExpired:
        "コードの有効期限が切れました。iPhone をペアリングするには新しいコードを作成してください。",
      newCode: "新しいコード",
      copyLink: "ペアリングリンクをコピー",
      recentDetail: "どの iPhone が接続し、どの iPhone が確認を承認したかを表示します。",
      devices: {
        title: "ペアリング済みデバイス",
        detail:
          "iPhone を取り消すとすぐに切断され、新しいコードで再度ペアリングする必要があります。",
        none: "ペアリング済みの iPhone はまだありません。",
        lastSeen: "最終接続 {{when}}",
        neverConnected: "未接続",
        revoke: "取り消す",
        revokeAll: "すべてのデバイスを取り消す",
        revokeAllHint:
          "ペアリング済みのすべての iPhone が切断され、再度ペアリングが必要になります。"
      },
      codeChats: "iPhone からのコードチャットを許可",
      codeChatsDetail:
        "iPhone からリポジトリのコードチャットを開いて続けたり、新しく始めたりできます。iPhone から要求があると、Mokun が{{device}}でそのプロジェクトを起動します。"
    },
    projectGroup: {
      group: "このプロジェクト · {{project}}",
      scopeAll: "すべてのプロジェクト",
      scopeAllHelp: "すべてのプロジェクトに適用されます。",
      scopeThis: "このプロジェクト",
      appliesTo: "適用範囲",
      empty: "プロジェクトを開くと、その設定が表示されます。",
      place: "このプロジェクト › {{pane}}",
      scopeProject: "{{project}} のみに適用されます。",
      scopeOpen: "開いているプロジェクトのみに適用されます。",
      subtitle: "{{subtitle}}。{{scope}}"
    },
    generic: {
      loading: "設定を読み込み中…",
      unavailable: "設定を利用できません",
      noRecord: "ランタイムが設定を返しませんでした。"
    },
    importedHooks: {
      noteUntrusted:
        "未承認のため、読み込んだフックは実行されません。コマンドを確認してから承認してください。",
      noteChanged:
        "承認後に変更されたため、読み込んだフックはオフです。コマンドを確認してから承認してください。",
      approved: "承認済み",
      changed: "変更あり",
      notApproved: "未承認",
      nothing: "承認するものはありません",
      title: "Claude Code から読み込み",
      jsonLabel: "読み込んだフックの JSON（読み取り専用）",
      approveHint: "このプロジェクトで、これらのコマンドだけ実行を許可",
      approving: "承認中",
      approve: "読み込んだフックを承認",
      note: "Claude Code の設定から読み込み、Mokun のツール名に変換したものです。編集はそれらのファイルで行ってください。Mokun が書き込むことはありません。変更があると、再度承認するまでオフになります。"
    },
    index: {
      loadError: "インデックスの状態を取得できません。Mokun ランタイムに接続してください。",
      title: "インデックス済みのフォルダ",
      searchOffTitle: "ドキュメント検索はオフです",
      searchOffText:
        "上の「ドキュメントを検索」をオンにすると、このプロジェクトのドキュメントとチャットの作業フォルダがインデックスされます。",
      nothingTitle: "まだ何もインデックスされていません",
      nothingText:
        "Mokun はドキュメントを検索して回答で引用できます（PDF、Word、Excel、スライド、メモ）。チャットで作業フォルダを選ぶか、プロジェクトにドキュメントを追加してください。Mokun がバックグラウンドでインデックスを作成し、すべて{{device}}内に保存されます。",
      loading: "インデックスの状態を読み込み中",
      resume: "再開",
      pause: "一時停止",
      progress: "インデックス作成の進捗",
      searchable: "検索可能",
      unreadable_other: "{{count}} 件のファイルを読み込めませんでした",
      notIndexed: "未インデックス",
      openFile: "{{file}} を開く",
      andMore_other: "ほか {{count}} 件",
      searchOffTextAll:
        "上の「ドキュメントを検索」をオンにすると、チャットの作業フォルダがインデックスされます。"
    },
    lsp: {
      title: "言語サーバ",
      installed: "インストール済み",
      installFailed: "インストールに失敗しました",
      whatIsThis: "これは何ですか？",
      whereFrom: "入手元",
      whereFromBody:
        "プロジェクトの node_modules に独自のサーバがある場合、Mokun はそれを使います（バージョンがプロジェクトと一致します）。ない場合は、Mokun がインストールしたコピーを使います。グローバルへのインストールやアプリへの同梱は行わないため、サーバが古くなったりツールチェーンと競合したりすることはありません。",
      explainer:
        "言語サーバは、言語を実際に理解するバックグラウンドプログラムです。VS Code の「定義へ移動」を支えているのと同じ仕組みです。インストールすると、Mokun はテキスト検索で推測する代わりに関数の実際の呼び出し元をすべて見つけ、編集直後に型エラーを把握できます。任意です。ない場合、Mokun はテキスト検索に切り替え、そのことをお知らせします。実際に書く言語の分だけあれば十分です。",
      ready: "準備完了",
      installing: "インストール中…",
      install: "インストール",
      copied: "クリップボードにコピーしました：{{command}}",
      copyCommand: "コマンドをコピー",
      docs: "{{server}} のドキュメント",
      checking: "確認中…",
      empty: "言語サーバが設定されていません。",
      usedHere: "このプロジェクトで使用",
      diagnosticsOnly: "診断のみ",
      source: {
        project: "プロジェクト",
        managed: "Mokun がインストール",
        path: "システム"
      },
      detailOrigin: "{{types}} · {{origin}}",
      detailNotInstalled: "{{types}} · 未インストール",
      detailToolchain: "{{types}} · ツールチェーンに同梱：{{command}}",
      seeDocs: "ドキュメントを参照",
      infoWhatTitle: "概要",
      infoWhat:
        "1 つのプログラミング言語を理解する小さなバックグラウンドプログラムです。VS Code の「定義へ移動」や赤いエラー下線を支えているのと同じコンポーネントです。標準プロトコル（LSP）で通信するため、Mokun はどれでも起動できます。",
      infoWhyTitle: "Mokun に必要な理由",
      infoWhy:
        "テキスト検索は文字を照合し、言語サーバは意味を理解します。2 つのクラスにどちらも handleClick というメソッドがある場合、grep は両方を見つけますが、どこでどちらが呼ばれているかは分かりません。サーバは実際のバインディングを解決するため、Mokun は名前の変更や削除の前にすべての呼び出し元を見つけ、型エラーも次のビルドを待たず編集直後に報告します。",
      infoNoneTitle: "何もインストールしない場合",
      infoNone:
        "Mokun は引き続き動作します。テキスト検索にフォールバックし、シンボルに呼び出し元がないかのように装うのではなく、その旨をツールの結果に明記します。"
    },
    model: {
      title: "モデル",
      subtitle: "新しい生成に使うモデル。",
      none: "利用できるモデルがありません",
      filter: "モデルを絞り込む",
      search: "モデルを検索…",
      noMatch: "一致するモデルはありません",
      inChat: "チャットで使用中",
      switching: "切り替え中…"
    },
    activeTools: {
      sentWithEveryChat: "各チャットで送信",
      tokensOfTotal: "{{on}} / {{all}}",
      thousandsOfTokens: "{{value}}k トークン",
      tokens_other: "{{count}} トークン",
      loading: "ツールを読み込み中…",
      groups: {
        files: "ファイル",
        web: "Web",
        artifacts: "ページとホワイトボード",
        word: "Word",
        spreadsheets: "Excel",
        presentations: "PowerPoint",
        officeEdits: "Office ファイルの編集",
        analysis: "データ分析",
        tasks: "タスク",
        code: "シェルとチェック",
        integrations: "コネクタ",
        whiteboards: "ホワイトボード",
        browser: "ブラウザ操作"
      }
    },
    officePack: {
      checking: "確認中…",
      install: "インストール…",
      confirmLabel: "Office レンダリングパックをインストールしますか？",
      confirmText:
        "LibreOffice {{version}}：{{cost}}。Mokun 専用のフォルダに保存され、ここから削除できます。",
      download: "ダウンロードしてインストール"
    },
    sandbox: {
      windows: "Windows サンドボックス",
      os: "OS のサンドボックス",
      setupFailed: "セットアップに失敗しました：{{error}}",
      cancelled: "管理者の確認画面でセットアップがキャンセルされました。",
      active:
        "{{helper}} は{{device}}で有効です。すべてのプロジェクトのコマンドがその中で実行されます。",
      requiredNotReady:
        "{{helper}} は{{device}}で準備ができていません。準備が整うまで、すべてのプロジェクトでローカルコマンドは拒否されます。",
      notReady: "{{helper}} の準備ができていません。コマンドはサンドボックスなしで実行されます。",
      settingUp: "セットアップ中…",
      setUp: "サンドボックスをセットアップ",
      loopbackClosed: "コマンドからこのコンピュータ上で動作しているサーバへは接続できません。",
      allowLocalServers: "ローカルサーバを許可",
      checking: "確認中…",
      recheck: "再確認"
    },
    permissions: {
      addLabel: "権限ルールを追加",
      kind: "種類",
      kindLabel: "ルールの種類",
      decisionRule: {
        deny: "拒否ルール",
        ask: "確認ルール",
        allow: "許可ルール"
      },
      decisionRules: {
        deny: "拒否ルール",
        ask: "確認ルール",
        allow: "許可ルール"
      },
      settingsFile: "設定ファイル",
      writeTo: "{{path}} に書き込む",
      ruleLabel: "権限ルール",
      rulePlaceholder: "ルール（例：Bash(npm test:*)、Read(./secrets/**)、mcp__github）",
      removeRule: "ルール {{rule}} を削除",
      readOnlyRule: "読み取り専用のルール",
      readOnlyHint: "読み取り専用：このレイヤーは設定から編集できません",
      notLoaded: "未読み込み",
      noRules: "ルールなし",
      ruleCount_other: "{{count}} 件のルール",
      title: "権限ルール",
      subtitle:
        "Mokun の権限ファイルと Claude Code の設定にある許可・確認・拒否のルールです。拒否は確認より、確認は許可より優先されます。ルールの順序は関係ありません。",
      note: "ここではユーザファイルとこのプロジェクトのローカルファイルのルールを編集できます。管理ファイル、共有プロジェクトファイル、Claude Code のファイルは読み取り専用なので、手動で編集してください。アクセスを付与できるのはユーザ設定または管理設定だけです。プロジェクト、ローカル、読み込んだファイルにある許可ルールとデフォルトモードは無視されます。",
      defaultMode: "デフォルトモード",
      files: "ファイル",
      filesLabel: "権限ファイル",
      present: "あり",
      notPresent: "なし",
      rules: "ルール",
      empty:
        "権限ルールはありません。承認はセッションの承認モードと上の許可するコマンドに従います。",
      addRule: "ルールを追加",
      ignoredTitle: "無視された許可ルール（{{count}}）",
      ignoredSubtitle:
        "プロジェクトファイルまたは読み込んだファイルで見つかりました。許可を与えられるのはユーザ設定か管理設定だけなので、これらは効果がありません。",
      ignoredLabel: "無視された許可ルール"
    },
    privacy: {
      onDevice: "このデバイス上",
      localFirst: "ローカル優先",
      localFirstDetail:
        "Mokun はローカル優先です。チャット、メモリ、プロジェクトファイルは{{device}}に保存されます。プロバイダの API キーはプロジェクトの JSON ではなく「{{store}}」に保存されます。",
      noAccount: "Mokun のクラウドアカウントは不要",
      providersOnly: "クラウドの LLM プロバイダが受け取るのは、そのチャットで送信した内容だけです",
      noReporting: "利用状況の送信なし",
      noReportingDetail:
        "コードインデックス（CodeGraph）は利用状況の送信をオフにして動作します。アプリ内のトークン数や進捗の数値はこのデバイスで計算され、どこにも送信されません。",
      webPages: "Web ページ",
      browser: "同梱のブラウザ",
      browserDetail:
        "Web ページの読み込みには、インストール済みの Chrome ではなく Mokun 同梱のブラウザを使います。",
      perProject: "プロジェクトごと",
      perProjectSubtitle: "Mokun が何を覚えて学習するかは、プロジェクトごとに決まります。",
      memory: "メモリ",
      memoryDetail: "チャットをまたいで残る事実と好み。",
      memoryButton: "このプロジェクトのメモリ…"
    },
    hooks: {
      noteUntrusted:
        "未承認のため、これらのフックは実行されません。コマンドを確認し、「保存」して承認してください。",
      noteChanged:
        "承認後に変更されたため、フックはオフです。コマンドを確認し、「保存」して承認してください。",
      savedApproved: "フックを保存して承認しました。",
      saved: "フックを保存しました。",
      importedApproved: "読み込んだフックを承認しました。",
      title: "プロジェクトのフック",
      subtitle:
        "エージェントの作業の特定のタイミング（コミット前など）で自動実行されるコマンドです。このプロジェクトの .mokun/hooks.json に保存されます。",
      saving: "保存中",
      save: "保存",
      jsonLabel: "プロジェクトのフックの JSON",
      insertTemplate: "テンプレートを挿入",
      note: "対応イベント：SessionStart、UserPromptSubmit、PreToolUse、PostToolUse、PostToolUseFailure、PostToolBatch、Stop。ツールイベントでは shell_exec、workspace_write、shell_exec|shell_start などのマッチャー値を使えます。終了コード 2 でブロックし、stdout の JSON で decision/block または additionalContext を返せます。フックはお使いの環境でそのままシェルコマンドを実行するため、クローンしたリポジトリやエージェントの編集によるフックファイルは、ここで保存するまでオフのままです。"
    },
    projectIndex: {
      rebuilt_other: "プロジェクトのインデックスを再構築しました（{{count}} 件）",
      failed: "再構築に失敗しました",
      title: "プロジェクトのインデックス",
      rebuild: "インデックスを再構築",
      detail:
        "一覧にプロジェクトが見つからない場合にのみ必要です。ディスク上のプロジェクトフォルダから一覧を再構築します。",
      hint: "Projects フォルダをスキャンし、ディスク上のマニフェストから index.json を再構築",
      rebuilding: "再構築中…"
    },
    rolePicker: {
      modelRequired: "{{provider}} · モデルが必要",
      withModel: "{{provider}} · {{model}}",
      defaultModel: "デフォルトのモデル",
      sameAsChat: "チャットと同じ",
      hint: "「プロバイダ」でモデルにチェックを入れると、この一覧に表示されます。",
      manage: "モデルを管理…",
      unchecked: "{{provider}} · 「プロバイダ」で未チェック",
      defaultProvider: "デフォルトのプロバイダ",
      model: "モデル",
      helpersUse: "サブエージェントが使うモデル：{{model}}",
      helperModel: "サブエージェントのモデル"
    },
    field: {
      sandboxEnforced:
        "デスクトップアプリにより強制されています。サンドボックスの最低レベルは下げられません。",
      sandboxEnforcedHelp: "デスクトップアプリでは OS のサンドボックスが必須（require）です",
      secretDesktopOnly: "デスクトップアプリが OS の認証情報ストアに保存します。"
    },
    view: {
      searchLabel: "設定を検索",
      search: "検索",
      clearSearch: "検索をクリア",
      noMatching: "一致する設定はありません",
      matching_other: "{{count}} 件の一致する設定",
      showingFirst: "{{total}} 件中、最初の {{shown}} 件を表示",
      matches: "一致",
      settings: "設定",
      category: "設定のカテゴリ",
      results: "検索結果",
      open: "{{category}} を開く",
      noMatches: "別のキーワードをお試しください。検索対象は設定名とカテゴリです。",
      noMatchesTitle: "一致なし"
    },
    share: {
      checkFailed: "書き出しの確認に失敗しました",
      exportFailed: "書き出しに失敗しました",
      exported: "セットアップを書き出しました",
      previewFailed: "プレビューに失敗しました",
      notSetupFile: "Mokun のセットアップファイルではありません",
      title: "セットアップを共有",
      row: "スキル、コマンド、サブエージェント、コネクタ",
      rowDetail:
        "キーを含めずに、ほかの人に渡せます。ファイルを書き出す前に機密を確認します。コネクタのキーとトークンは絶対に含まれません。それ以外の機密に見えるものは各自で判断してください。読み込んだフックとコネクタは、承認するまでオフのままです。",
      export: "セットアップを書き出す…",
      import: "セットアップを読み込む…",
      working: "作業中…",
      exportGroup: "セットアップを書き出す",
      skill: "スキル · {{name}}",
      command: "コマンド · /{{name}}",
      agent: "オートメーション · {{name}}",
      mcpServer: "コネクタ · {{name}}",
      hooks_other: "フック · {{count}} 件のコマンド",
      hooksHelp: "受け取った人が承認するまで実行されません。",
      leftOut: "除外：{{message}}",
      decisionFor: "{{location}} の扱い",
      leaveOut: "除外する",
      leaveOutTitle: "除外",
      include: "そのまま含める",
      includeTitle: "含める",
      decide_other: "{{count}} 件の検出項目を判断してください",
      exportButton: "書き出す…",
      importGroup: "セットアップを読み込む",
      item: "{{kind}} · {{name}}：{{status}}",
      status: {
        unchanged: "既にあります",
        conflict: "手元のものと異なります",
        new: "新規"
      },
      replaceMine: "自分のバージョンを置き換える",
      importButton: "読み込む"
    },
    inspector: {
      title: "インスペクタ",
      subtitle: "右側のインスペクタを表示するタイミング。「自動」はウインドウの幅に合わせます。",
      label: "インスペクタの表示",
      auto: "自動",
      shown: "常に表示",
      hidden: "常に非表示"
    },
    skillHooks: {
      revoked: "「{{skill}}」の承認を取り消しました。再び許可するまで、そのフックはオフです。",
      notApproved: "「{{skill}}」は承認されていませんでした。",
      title: "承認済みのスキルフック",
      subtitle: "このプロジェクトでフックコマンドを許可したスキルパッケージ。",
      count_other: "{{count}} 件の承認",
      note: "承認はパッケージの特定のバージョンに固定され、パッケージが変わると再度確認します。取り消すとスキルのフックはすぐにオフになり、次にスキルが有効になったときに Mokun が再度確認します。",
      empty:
        "承認済みのスキルフックはありません。スキルのフックが初めて実行される前に Mokun が確認します。",
      listLabel: "承認済みのスキルフック",
      noPath: "パッケージのパスは記録されていません",
      revokeLabel: "{{skill}} を取り消す",
      revoking: "取り消し中…",
      revoke: "取り消す",
      revokeConfirmTitle: "{{skill}} のフックを取り消しますか？",
      revokeConfirmMessage:
        "このプロジェクトではフックコマンドが実行されなくなります。次にスキルが有効になったときに Mokun が再度確認します。"
    },
    voice: {
      speechOutput: "音声出力",
      voice: "回答の音声",
      voicesFailed: "音声を読み込めませんでした。",
      notInstalled: "未インストール",
      speed: "速度",
      preview: "プレビュー",
      playSample: "サンプルを再生",
      sample: "これが Mokun の声です。",
      output: "出力",
      systemDefault: "システムのデフォルト",
      talkMode: "会話モード",
      microphone: "マイク",
      terms: "同梱モデルの利用条件",
      read: "読む",
      audioDevices: "オーディオデバイス",
      refresh: "更新"
    },
    jsonBackup: {
      notObject: "設定ファイルは JSON オブジェクトである必要があります"
    },
    sharedMemoryHeading: "メモリ",
    sharedSearchHeading: "検索",
    sharedMemoryCodeNote: "コードプロジェクトは独自のメモリを持ちます。",
    sharedOpenProjectMemory: "プロジェクトのメモリを開く",
    welcome: {
      title: "ようこそ",
      replay: "ウェルカム画面をもう一度表示",
      onboarding: "オンボーディング",
      replayDetail: "初回起動時のガイドをもう一度表示します。設定は変更されません。",
      show: "表示"
    }
  }
};
