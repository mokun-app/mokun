import type { SectionCatalogs } from "../section.js";

const en = {
  cancel: "Cancel",
  ok: "OK",
  about: {
    message: "Version {{version}}\n\nLocal AI coding and chat for {{os}}."
  },
  update: {
    ready: "Mokun {{version}} is ready.",
    restart: "Restart",
    dialogTitle: "Mokun {{version}} is ready",
    whatsNew: "What’s new",
    later: "Later",
    upToDate: "Mokun is up to date.",
    downloading: "Downloading Mokun {{version}}…",
    failed: "Couldn’t update Mokun: {{reason}}"
  },
  launch: {
    chat: "Opening Chat",
    chatDetail: "Preparing saved chats, uploads, and files.",
    design: "Opening Design",
    designDetail: "Preparing designs, templates, and files.",
    codeDetail: "Starting the local runtime and preparing this project."
  },
  modal: {
    settings: "Settings",
    customize: "Customize"
  },
  ui: {
    closeDialog: "Close dialog",
    closeNamed: "Close {{label}}",
    closeTab: "Close tab",
    default: "Default"
  },
  pickers: {
    openFolder: "Open a folder",
    workingFolder: "Choose a working folder for this chat",
    designCodeProject: "Choose the code project for this design",
    readOnlyFolder: "Choose a read-only folder",
    document: "Choose a document",
    skillPackage: "Choose a skill package",
    importData: "Import Mokun data",
    importSetup: "Import a Mokun setup",
    importAssistant: "Choose an export from another assistant",
    assistantExportFilter: "Assistant export",
    exportSkill: "Export skill",
    exportData: "Export Mokun data",
    exportSetup: "Export Mokun setup",
    attachFiles: "Attach files",
    uploadFile: "Choose a file to upload",
    uploadFiles: "Choose files to upload",
    skillFilter: "Skill package",
    backupFilter: "Mokun backup",
    setupFilter: "Mokun setup"
  },
  errors: {
    saveUnavailable: "Save unavailable",
    exportFailed: "Export failed",
    replyNotSent: "The reply could not be sent.",
    viewNotLoaded: "The view could not be loaded.",
    toolCallRefused: "The tool call was refused.",
    noFileSelected: "No file selected",
    notConnected: "Not connected",
    notConnectedRuntime: "Not connected to a runtime",
    modelChange: "Model change failed",
    attachmentsUploading: "Attachments are still uploading",
    runtimeNotConnected: "Runtime is not connected",
    filePicker: "File picker",
    filePickerUnavailable: "File picker unavailable",
    attachmentExpired: "Attachment expired",
    messageNotSent: "The message could not be sent.",
    requestFailed: "Request failed.",
    methodFailed: "{{method}} failed",
    promote: "Promote failed",
    remove: "Remove failed",
    noResponse: "No response",
    taskStart: "Task start failed",
    taskRead: "Task read failed",
    kill: "Kill failed",
    loadMemories: "Could not load memories",
    clear: "Clear failed",
    loadSkills: "Could not load skills",
    listSkillFiles: "Could not list skill files",
    readSkillFile: "Could not read skill file",
    search: "Search failed",
    loadProviders: "Could not load providers",
    loadMcpServers: "Could not load connectors",
    testServer: "Could not test the connector",
    loadConnectors: "Could not load connectors",
    attach: "Attach failed",
    loadHooks: "Failed to load project hooks",
    saveHooks: "Failed to save project hooks",
    approveHooks: "Failed to approve imported hooks",
    loadPermissionRules: "Failed to load permission rules",
    updatePermissionRules: "Failed to update permission rules",
    loadSkillHookApprovals: "Failed to load skill hook approvals",
    revokeSkillHookApproval: "Failed to revoke skill hook approval",
    actionNotStarted: "The action could not start.",
    taskNotStarted: "The task could not be started.",
    suggestionNotDismissed: "The suggestion could not be dismissed.",
    navigation: "Navigation failed.",
    elementSelection: "Element selection is not available.",
    pageAnswer: "The page did not take the answer.",
    uploadsNeedDesktop: "Uploads need the desktop app.",
    upload: "The upload failed.",
    listFiles: "Could not list files",
    readFile: "Could not read file",
    save: "Save failed",
    fileOperation: "The file operation failed"
  },
  design: {
    commentNotSaved: "The comment could not be saved.",
    defaultName: "Design",
    notImported: "“{{name}}” was not imported.",
    notImportedReason: "“{{name}}” was not imported: {{reason}}",
    systemNotRemoved: "The design system was not removed.",
    systemNotRenamed: "The design system was not renamed.",
    notCreated: "The design could not be created.",
    notSentWithBrief: "Not sent with the brief: {{files}}",
    noPageShown: "No page is shown.",
    changeNotSaved: "The change could not be saved.",
    handoffFailed: "The files for the app could not be prepared.",
    markupNoPicture: "The preview has no picture to mark up yet.",
    markupFailed: "The marked image could not be made.",
    addedToSystems: "“{{title}}” is in your design systems.",
    failure: "{{failure}}.",
    failureReason: "{{failure}}: {{reason}}",
    notRenamed: "The design could not be renamed",
    notDuplicated: "The design could not be duplicated",
    notDeleted: "The design could not be deleted",
    notSwitched: "The design could not be switched",
    starNotRemoved: "The star could not be removed",
    notStarred: "The design could not be starred",
    notRepositoryHint:
      "“{{url}}” is not a repository link. Paste its address, like https://github.com/owner/repo.",
    sourcesNeedDesktop: "Design sources need the desktop app.",
    sourcesNotRead: "The sources were not read.",
    runtimeOlder:
      "This runtime is older than the app. Pick the folders and files again, then continue.",
    systemNotCreated: "The design system was not created.",
    pickAgain: "{{reason}} Pick the folders and files again.",
    notRepository: "“{{url}}” is not a repository link.",
    cannotFetchRepos: "This runtime cannot fetch repositories yet.",
    repositoryNotRead: "The repository was not read.",
    noReferences: "The chat cannot take references here.",
    olderVersion: "Back to the current version first",
    pickRefusedShadow: "This element can’t be edited here — it’s inside a component.",
    pickRefusedFrame: "This element can’t be edited here — it’s inside an embedded frame.",
    saved: {
      pdf: "Saved the PDF as “{{name}}”.",
      image: "Saved the image as “{{name}}”.",
      html: "Saved the HTML file as “{{name}}”.",
      zip: "Saved the ZIP as “{{name}}”.",
      pptx: "Saved the PowerPoint as “{{name}}”.",
      gif: "Saved the GIF as “{{name}}”.",
      video: "Saved the video as “{{name}}”."
    }
  },
  domain: {
    approval: {
      ask: {
        label: "Ask before edits",
        help: "Ask before every file edit and command"
      },
      acceptEdits: {
        label: "Accept edits",
        help: "File edits run; commands and deletes still ask"
      },
      fullAuto: {
        label: "Full auto",
        help: "Runs without asking; flagged or unsandboxed commands still ask"
      },
      plan: {
        label: "Plan",
        help: "Read-only: the agent investigates and replies with a plan"
      }
    },
    artifactKind: {
      image: "Image",
      text: "Text",
      code: "Code",
      spreadsheet: "Spreadsheet",
      presentation: "Presentation",
      document: "Document",
      archive: "Archive",
      audio: "Audio",
      video: "Video",
      data: "Data",
      folder: "Folder",
      unknown: "File",
      sizeUnknown: "Unknown",
      bytes_one: "{{count}} byte",
      bytes_other: "{{count}} bytes"
    },
    artifacts: {
      userUpload: "User upload",
      generatedFile: "Generated file",
      sessionDeliverables: "Session deliverables",
      projectLibrary: "Project library"
    },
    attachments: {
      uploadFailed: "Upload failed",
      pastedFile: "Pasted file",
      tooLarge: "{{size}} exceeds the {{limit}} upload limit",
      nativeUnavailable: "Native attachments are unavailable",
      expired: "Attachment expired"
    },
    attention: {
      needsYou: "Mokun needs you",
      permission: "Permission",
      waitingAnswer: "Waiting for your answer",
      backgroundChat: "A background chat",
      chatNeedsApproval: "{{chat}} needs approval",
      chatWaitingAnswer: "{{chat}} is waiting for your answer",
      responseReady: "Response ready.",
      stoppedEarly: "Stopped before finishing — open the chat to continue.",
      runFailed: "The run failed."
    },
    browser: {
      newTab: "New tab",
      agentAction: "Agent: {{label}}"
    },
    chat: {
      sendRejected: "Send rejected"
    },
    commands: {
      skill: "Skill",
      create: "Create",
      analyze: "Analyze",
      code: "Code",
      other: "Other"
    },
    connection: {
      ready: "Connected",
      connecting: "Connecting…",
      reconnecting: "Reconnecting…",
      failed: "Can't reach the runtime",
      incompatible: "Runtime version doesn't match",
      stopped: "Runtime stopped",
      none: "Not connected",
      slowTitle: "Still connecting to the runtime",
      opening: "Opening {{name}}…",
      detail: {
        slow: "The runtime hasn't answered yet. Retry to start a new connection.",
        failed:
          "The connection to the Mokun runtime failed. Retry, or restart Mokun if it keeps failing.",
        incompatible:
          "The app and the runtime are different versions and need to match. Update or reinstall Mokun so both are the same version, then retry.",
        stopped: "This chat can't continue until the runtime runs again. Retry to connect."
      }
    },
    cookies: {
      noResult: "The runtime sent no result.",
      unavailable: "The browser sign-ins are not available."
    },
    designExport: {
      recording: "Recording… {{elapsed}} s",
      recordingOf: "Recording… {{elapsed}} / {{duration}} s",
      encodingGif: "Encoding the GIF…",
      encodingVideo: "Encoding the video…"
    },
    designSystems: {
      yours: "Yours",
      style: "Style"
    },
    diff: {
      withUndone: "{{base}} · {{undone}}",
      filesChanged_one: "{{count}} file changed",
      filesChanged_other: "{{count}} files changed",
      undone_one: "{{count}} undone",
      undone_other: "{{count}} undone"
    },
    export: {
      tool: "Tool",
      you: "You",
      exportedFrom: "Exported from Mokun — {{date}}"
    },
    fileChange: {
      noEarlier: "No earlier version.",
      comparedAsText: "compared as text",
      cutShort: "diff cut short"
    },
    folderIndexPlan: {
      title: "Index “{{folder}}”?",
      intro:
        "Mokun reads the files once so you can search and ask about them, then keeps the index up to date.",
      measuring: "Measuring the folder…",
      unavailable:
        "The folder could not be measured. You can still add it; Mokun indexes it in the background.",
      empty: "No files to index were found yet.",
      filesSize: "{{files}} · {{size}}",
      duration: "Estimated time: {{duration}}",
      indexSize: "Estimated index size: {{size}}",
      cloudOnly_one: "{{formatted}} file is only in the cloud and is not downloaded.",
      cloudOnly_other: "{{formatted}} files are only in the cloud and are not downloaded.",
      cloudFolder:
        "This folder is synced from the cloud. Only files already on this device are indexed.",
      limit: "Only the first {{max}} files are indexed.",
      alreadyIndexed_one: "{{formatted}} file is already in the index.",
      alreadyIndexed_other: "{{formatted}} files are already in the index.",
      confirm: "Add and index"
    },
    folderIndex: {
      status: {
        ready: "Index ready",
        paused: "Paused"
      },
      eta: {
        seconds: "about {{seconds}} s left",
        minutes: "about {{minutes}} min left",
        hours: "about {{hours}} h left",
        hoursMinutes: "about {{hours}} h {{minutes}} min left"
      },
      duration: {
        seconds: "{{seconds}} s",
        minutesSeconds: "{{minutes}} min {{seconds}} s",
        withStart: "{{work}} + {{start}} start",
        startOnly: "{{start}} start"
      },
      why: {
        tail: "Nothing leaves your {{device}}. You can already ask — files you ask about are prepared first.",
        withTail: "{{reason}} {{tail}}",
        manyFiles:
          "The folder holds {{files}} files; each one is read once and then kept up to date.",
        ocr_one:
          "{{files}} PDF is a scanned image ({{pages}} pages so far). Mokun reads the text on each page, about {{perPage}} s per page.",
        ocr_other:
          "{{files}} PDFs are scanned images ({{pages}} pages so far). Mokun reads the text on each page, about {{perPage}} s per page.",
        largeFiles_one: "{{files}} large file ({{mb}} MB together) takes longer to read.",
        largeFiles_other: "{{files}} large files ({{mb}} MB together) take longer to read."
      },
      of: "{{searchable}} of {{total}} files",
      title: {
        ready: "{{folder}} is ready",
        paused: "Preparing {{folder}} is paused",
        error: "{{folder}} could not be fully prepared",
        preparing: "Preparing {{folder}}"
      },
      subtitle: {
        alreadySearchable: "{{of}} are already searchable.",
        searchable: "{{of}} are searchable.",
        notPrepared: "Not prepared yet.",
        looking: "Looking through the folder…",
        allSearchable_one: "{{total}} file is searchable.",
        allSearchable_other: "All {{total}} files are searchable."
      },
      stage: {
        scanning: "Finding files",
        extracting: "Reading contents",
        ocr: "Reading scans",
        embedding: "Understanding contents"
      },
      count: {
        of: "{{done}} of {{total}}",
        files_one: "{{formatted}} file",
        files_other: "{{formatted}} files",
        pages_one: "{{formatted}} page",
        pages_other: "{{formatted}} pages"
      },
      a11y: {
        percent: "{{folder}}: {{percent}} percent searchable",
        ready: "{{folder}}: all files searchable",
        paused: "{{folder}}: indexing paused",
        errors_one: "{{folder}}: {{count}} file could not be read",
        errors_other: "{{folder}}: {{count}} files could not be read"
      }
    },
    generation: {
      status: {
        compacting: "Compacting context…",
        waitingProvider: "Waiting for provider…",
        prefill: "Prefill {{percent}}%",
        awaitingPermission: "Waiting for your approval…",
        awaitingInput: "Waiting for your input…",
        failed: "Generation failed",
        failure: {
          modelUnloaded: {
            title: "Model unloaded",
            detail: "Load the selected model in the provider, then continue."
          },
          outOfCredits: {
            title: "Out of credits",
            detail:
              "The selected provider has no remaining token balance. Top up the account, then continue."
          },
          rateLimited: {
            title: "Rate limited",
            detail: "The provider is temporarily limiting requests. Wait a moment, then continue."
          }
        },
        stopped: "Stopped"
      },
      tool: {
        driveBrowser: "Driving browser…",
        readCode: "Reading the code…",
        read: "Reading…",
        searchFiles: "Looking through files…",
        writeCode: "Writing code…",
        write: "Writing…",
        editCode: "Editing code…",
        edit: "Editing…",
        verify: "Verifying project…",
        checkArtifact: "Checking file…",
        check: "Checking…",
        buildArtifact: "Building file…",
        push: "Pushing branch…",
        commit: "Committing…",
        git: "Working with git…",
        webSearch: "Searching the web…",
        research: "Researching…",
        fetch: "Fetching…",
        useBrowser: "Using browser…",
        useTool: "Using a tool…",
        runTools: "Running tools…"
      },
      phrases: {
        chat: {
          p1: "Gathering thoughts…",
          p2: "Thinking this through…",
          p3: "Considering possibilities…",
          p4: "Mulling it over…",
          p5: "Putting words together…",
          p6: "Finding the right angle…",
          p7: "Connecting the dots…",
          p8: "Composing a thoughtful reply…",
          p9: "Weighing perspectives…",
          p10: "Letting ideas simmer…",
          p11: "Exploring that question…",
          p12: "Turning this over in my mind…",
          p13: "Looking at this from all sides…",
          p14: "Crafting a good answer…",
          p15: "Piecing things together…",
          p16: "Brewing something nice…",
          p17: "Stirring the thought soup…",
          p18: "Untangling ideas…",
          p19: "Rummaging through knowledge…",
          p20: "Polishing the response…",
          p21: "Warming up the idea oven…",
          p22: "Shaking the magic 8-ball…",
          p23: "Consulting the wisdom crystals…",
          p24: "Lighting the thinking candle…",
          p25: "Dusting off the good answers…",
          p26: "Opening a fresh page…",
          p27: "Sharpening the pencil…",
          p28: "Flipping through mental notes…",
          p29: "Tuning the creative frequency…",
          p30: "Idea garden is blooming…",
          p31: "Hold on, this is a good one…",
          p32: "Getting excited about this…",
          p33: "Oh, I have thoughts on this…",
          p34: "This is an interesting one…",
          p35: "Let me think about this properly…",
          p36: "Organizing my enthusiasm…",
          p37: "Taking a deep breath first…",
          p38: "Settling into focus mode…",
          p39: "Loading curiosity…",
          p40: "Patience is a virtue they say…",
          p41: "Letting the useful answer surface…",
          p42: "Finding the crisp version…",
          p43: "Giving this a gentle shake…",
          p44: "Holding the thought up to the light…",
          p45: "Arranging the pieces quietly…",
          p46: "Looking for the satisfying shape…",
          p47: "Making room for nuance…",
          p48: "Choosing the helpful path…"
        },
        code: {
          p1: "Initializing context matrix…",
          p2: "Calibrating syntax sensors…",
          p3: "Loading neural toolchain…",
          p4: "Synchronizing runtime modules…",
          p5: "Compiling good vibes…",
          p6: "Parsing stack trace emotionally…",
          p7: "Building temporary reality…",
          p8: "Gently waking up source code…",
          p9: "Injecting caffeine into runtime…",
          p10: "Taming dependency graph…",
          p11: "Negotiating order from chaos…",
          p12: "Sorting tokens with care…",
          p13: "AST whispering optimizations…",
          p14: "CPU doing a warm-up stretch…",
          p15: "Memory preparing itself…",
          p16: "Interviewing exceptions…",
          p17: "Build system is meditating…",
          p18: "API responding slowly but honestly…",
          p19: "Modules greeting each other politely…",
          p20: "Runtime putting on work clothes…",
          p21: "Garbage collector tidying quietly…",
          p22: "Bits debating architecture…",
          p23: "Cache remembering vaguely…",
          p24: "Optimizer waking up reluctantly…",
          p25: "Code undergoing socialization…",
          p26: "Functions learning teamwork…",
          p27: "Mapping dependency jungle…",
          p28: "Imports finding a home…",
          p29: "Build plan under moral review…",
          p30: "Tests searching for purpose…",
          p31: "CI pipeline starting cautiously…",
          p32: "Deployment putting on a helmet…",
          p33: "Production looking suspicious…",
          p34: "Logs writing their diary…",
          p35: "Refactoring reality…",
          p36: "git blame-ing the universe…",
          p37: "Resolving merge conflicts with destiny…",
          p38: "npm install patience…",
          p39: "Rebasing on good intentions…",
          p40: "Linting your thoughts…",
          p41: "Containerizing the answer…",
          p42: "Spawning worker threads…",
          p43: "Awaiting the promise of clarity…",
          p44: "Hydrating the response cache…",
          p45: "Recursing through possibilities…",
          p46: "Unwrapping optionals carefully…",
          p47: "Debouncing first impressions…",
          p48: "Hot-reloading brain cells…",
          p49: "Patching coherence…",
          p50: "Checking the sharp edges…",
          p51: "Smoothing the rough branch…",
          p52: "Letting the compiler breathe…",
          p53: "Inspecting the tiny hinge…",
          p54: "Making the local model look fancy…"
        },
        creative: {
          p1: "Summoning the muse…",
          p2: "Dipping pen in inspiration…",
          p3: "Words are finding their rhythm…",
          p4: "Letting creativity flow…",
          p5: "Weaving sentences together…",
          p6: "Drafting with care…"
        },
        explain: {
          p1: "Finding the clearest way to explain…",
          p2: "Building an intuition bridge…",
          p3: "Simplifying without losing the magic…",
          p4: "Making the complex feel friendly…",
          p5: "Choosing the right analogy…",
          p6: "Translating from expert to human…"
        },
        debug: {
          p1: "Putting on detective hat…",
          p2: "Following the trail of breadcrumbs…",
          p3: "Interrogating the stack trace…",
          p4: "Narrowing down suspects…",
          p5: "Reproducing the crime scene…",
          p6: "Isolating the troublemaker…"
        },
        design: {
          p1: "Sketching in pixels…",
          p2: "Aligning things beautifully…",
          p3: "Picking the perfect shade…",
          p4: "Making it feel just right…",
          p5: "Balancing form and function…",
          p6: "Pixel-perfecting the details…",
          p7: "Quieting the visual noise…",
          p8: "Finding the calmer rhythm…",
          p9: "Giving the interface a small exhale…"
        },
        data: {
          p1: "Crunching the numbers…",
          p2: "Finding patterns in the noise…",
          p3: "Letting the data tell its story…",
          p4: "Tabulating insights…",
          p5: "Running the mental spreadsheet…",
          p6: "Correlating the evidence…"
        },
        plan: {
          p1: "Sketching the blueprint…",
          p2: "Thinking architecturally…",
          p3: "Mapping the territory…",
          p4: "Considering trade-offs…",
          p5: "Drawing the big picture first…",
          p6: "Laying foundations carefully…"
        },
        communication: {
          p1: "Finding the right tone…",
          p2: "Drafting diplomatically…",
          p3: "Balancing warmth and clarity…",
          p4: "Choosing words with care…",
          p5: "Striking the right chord…",
          p6: "Composing thoughtfully…"
        },
        math: {
          p1: "Carrying the one…",
          p2: "Working through the logic…",
          p3: "Solving step by step…",
          p4: "Running mental calculations…",
          p5: "Checking the math twice…",
          p6: "Following the proof trail…"
        },
        test: {
          p1: "Asserting correctness…",
          p2: "Running mental test suite…",
          p3: "Checking edge cases…",
          p4: "Verifying assumptions…",
          p5: "Green-lighting the logic…",
          p6: "Coverage: thinking…"
        },
        ai: {
          p1: "Thinking about thinking…",
          p2: "Meta-cognition engaged…",
          p3: "Layers of abstraction activating…",
          p4: "Tokens aligning meaningfully…",
          p5: "Attention mechanisms focusing…",
          p6: "Inference in progress…"
        }
      }
    },
    git: {
      commit: "Commit",
      commitPush: "Commit and push",
      createPr: "Create PR",
      createDraftPr: "Create draft PR",
      fixCi: "Fix CI",
      viewPr: "View PR"
    },
    knowledge: {
      kind: {
        document: "Project documents",
        code: "Repository",
        folder: "Folder"
      },
      notIndexed: "Not indexed yet",
      counts: "{{files}} · {{passages}}",
      justNow: "just now",
      indexed: "Indexed {{when}}",
      leftover: {
        title: "Earlier folders",
        kind: "No longer open",
        detail: "Files from folders no open chat uses any more. They stay searchable."
      },
      summary: {
        storage: "Index size: {{size}}",
        embedded: "Meaning search: {{done}} of {{total}} passages",
        embeddedOff: "Meaning search is off on {{device}}"
      },
      actions: {
        rebuild: "Rebuild index",
        clear: "Delete index",
        failed: "That did not work — try again."
      },
      confirm: {
        rebuild: {
          title: "Rebuild the index?",
          message:
            "Mokun deletes the current index and reads every folder again. This can take a while; until it is done, searches may find less.",
          confirm: "Rebuild"
        },
        clear: {
          title: "Delete the index?",
          message:
            "Mokun deletes everything it has indexed and frees the disk space. Indexing stays paused until you resume it.",
          confirm: "Delete"
        }
      },
      activity: {
        pausedHint: "Indexing stays paused until you resume it.",
        paused: "Indexing is paused",
        indexing: "Indexing…",
        searchable: "{{searchable}} of {{total}} files are already searchable.",
        looking: "Looking through the folders…"
      },
      files_one: "{{formatted}} file",
      files_other: "{{formatted}} files",
      passages_one: "{{formatted}} passage",
      passages_other: "{{formatted}} passages",
      minutesAgo_one: "{{count}}m ago",
      minutesAgo_other: "{{count}}m ago",
      hoursAgo_one: "{{count}}h ago",
      hoursAgo_other: "{{count}}h ago",
      daysAgo_one: "{{count}}d ago",
      daysAgo_other: "{{count}}d ago"
    },
    mcpStatus: {
      connected: "Connected",
      disabled: "Disabled in connector settings",
      notConnected: "Not connected",
      toolsConnected_one: "{{count}} tool · connected",
      toolsConnected_other: "{{count}} tools · connected",
      toolsNotConnected_one: "{{count}} tool · not connected",
      toolsNotConnected_other: "{{count}} tools · not connected"
    },
    media: {
      noTranscript: "No transcript.",
      missingOn:
        "This folder is transcribed in the background; the transcript appears when it is done.",
      missingOff:
        "Ask the agent about this recording and Mokun transcribes it, or turn on transcription for its folder."
    },
    office: {
      twin: "Mokun layout",
      noPreview: "No preview",
      noPreviewHere: "No preview for this file here.",
      pages_one: "{{count}} page",
      pages_other: "{{count}} pages"
    },
    officePack: {
      cost: "Download {{download}} · needs about {{disk}} on disk",
      unsupported:
        "No download for {{device}}. Install LibreOffice yourself, for example from your system's package sources, and reopen Settings.",
      system: "Uses the LibreOffice installed on {{device}}.",
      downloading: "Downloading… {{percent}} % of {{total}}",
      installed: "Installed (LibreOffice {{version}}).",
      failed: "The last install failed: {{error}}",
      notInstalled: "Not installed."
    },
    permissionRules: {
      source: {
        managed: "Managed",
        user: "User",
        project: "Project",
        local: "Local",
        claudeImport: "Claude Code",
        session: "Session"
      },
      decision: {
        deny: "Deny",
        ask: "Ask",
        allow: "Allow"
      },
      projectLocal: "Project (local)",
      inSentence: {
        managed: "managed",
        user: "user",
        project: "project",
        local: "project (local)",
        claudeImport: "claude code",
        session: "session"
      },
      allowIgnored:
        "Allow rules in the {{layer}} file are ignored — a project cannot grant itself access. Add allow rules to User instead."
    },
    pet: {
      idle: "Relaxing",
      thinking: "Thinking",
      working: "Working",
      writing: "Writing",
      waiting: "Needs your input",
      failed: "Something went wrong",
      celebrating: "All done",
      sleeping: "Napping"
    },
    platform: {
      revealWindows: "Show in Explorer",
      deviceWindows: "this PC",
      revealLinux: "Show in Files",
      deviceLinux: "this computer",
      revealMac: "Reveal in Finder",
      deviceMac: "this Mac",
      myDeviceWindows: "my PC",
      myDeviceLinux: "my computer",
      myDeviceMac: "my Mac"
    },
    queue: {
      afterRun: "Runs after the current task",
      steering: "Steering — the agent reads this at its next step",
      unsupported: "This runtime cannot steer queued messages",
      steerNow: "Steer — send this into the running agent at its next step",
      attachmentsAfterRun: "Messages with attachments run after the current task.",
      commandAfterRun: "Commands run after the current task.",
      goalAfterRun: "/goal messages run after the current task.",
      mcpAfterRun: "Messages that add connectors run after the current task.",
      notFound: "That message already left the queue.",
      failedReason: "Could not steer: {{reason}}",
      failed: "Could not steer the message."
    },
    table: {
      none: "No table",
      noTable: "This file holds no table.",
      defaultName: "Table",
      footer: "{{rows}} · {{columns}}",
      footerPartial: "{{rows}} · {{columns}} · first {{shown}} shown",
      rows_one: "{{count}} row",
      rows_other: "{{count}} rows",
      columns_one: "{{count}} column",
      columns_other: "{{count}} columns"
    },
    thinking: {
      level: {
        off: "Off",
        deep: "Deep",
        on: "On",
        low: "Low",
        medium: "Medium",
        minimal: "Minimal",
        auto: "Auto"
      },
      subtitle: {
        auto: "Mokun decides when deeper reasoning helps",
        off: "Skip extended reasoning for quicker replies",
        deep: "Prefer thorough reasoning before answering",
        on: "Keep thinking enabled",
        light: "Light reasoning effort",
        balanced: "Balanced reasoning effort",
        provider: "Provider thinking level"
      }
    },
    transcription: {
      underMinute: "under a minute",
      minutes: "{{minutes}} min",
      hours: "{{hours}} h",
      hoursMinutes: "{{hours}} h {{minutes}} min",
      summary: "{{files}} · {{duration}}",
      summaryAbout: "{{files}} · about {{duration}}",
      stateOn: "Transcribed in the background so their words are searchable.",
      stateUnavailable: "Not searchable — {{device}} has no speech recognition ({{reason}}).",
      unavailable: "unavailable",
      stateOff: "Not searchable yet. They are only transcribed when you open one.",
      lessThanMinute: "less than a minute",
      about: "about {{duration}}",
      confirm:
        "{{summary}}. Transcribing takes {{time}} on {{device}} and runs in the background; new recordings in this folder are transcribed too. Transcripts are kept in Mokun's cache — your folder is not changed. You can turn this off here at any time.",
      recordings_one: "{{count}} recording",
      recordings_other: "{{count}} recordings",
      recordingsMore_one: "{{count}}+ recording",
      recordingsMore_other: "{{count}}+ recordings"
    },
    unknownError: "Unknown error",
    usage: {
      estimatedHint: "Estimated from list prices — not reported by the provider",
      estimated: "Estimated",
      estimatedSession: "Estimated (session)",
      reported: "Provider-reported",
      reportedSession: "Provider-reported (session)",
      tokenPair: "{{total}} ({{prompt}} prompt + {{completion}} completion)",
      incomplete: "Incomplete — some turns have no provider usage"
    },
    zoom: {
      fit: "Fit"
    },
    setupImport: {
      imported_one: "Imported {{count}} item(s)",
      imported_other: "Imported {{count}} item(s)",
      withUnchanged_one: "{{base}}, {{count}} already present",
      withUnchanged_other: "{{base}}, {{count}} already present",
      withFailed_one: "{{base}}. {{count}} failed — {{error}}",
      withFailed_other: "{{base}}. {{count}} failed — {{error}}"
    }
  }
} as const;

export const app: SectionCatalogs<typeof en> = {
  en,
  de: {
    cancel: "Abbrechen",
    ok: "OK",
    about: {
      message: "Version {{version}}\n\nLokales KI-Coding und Chat für {{os}}."
    },
    update: {
      ready: "Mokun {{version}} ist bereit.",
      restart: "Neu starten",
      dialogTitle: "Mokun {{version}} ist bereit",
      whatsNew: "Was ist neu",
      later: "Später",
      upToDate: "Mokun ist auf dem neuesten Stand.",
      downloading: "Mokun {{version}} wird heruntergeladen…",
      failed: "Mokun konnte nicht aktualisiert werden: {{reason}}"
    },
    launch: {
      chat: "Chat wird geöffnet",
      chatDetail: "Gespeicherte Chats, Uploads und Dateien werden vorbereitet.",
      design: "Design wird geöffnet",
      designDetail: "Designs, Vorlagen und Dateien werden vorbereitet.",
      codeDetail: "Die lokale Runtime wird gestartet und dieses Projekt vorbereitet."
    },
    modal: {
      settings: "Einstellungen",
      customize: "Anpassen"
    },
    ui: {
      closeDialog: "Dialog schließen",
      closeNamed: "{{label}} schließen",
      closeTab: "Tab schließen",
      default: "Standard"
    },
    pickers: {
      openFolder: "Ordner öffnen",
      workingFolder: "Arbeitsordner für diesen Chat auswählen",
      designCodeProject: "Code-Projekt für dieses Design auswählen",
      readOnlyFolder: "Schreibgeschützten Ordner auswählen",
      document: "Dokument auswählen",
      skillPackage: "Skill-Paket auswählen",
      importData: "Mokun-Daten importieren",
      importSetup: "Mokun-Setup importieren",
      importAssistant: "Export eines anderen Assistenten wählen",
      assistantExportFilter: "Assistenten-Export",
      exportSkill: "Skill exportieren",
      exportData: "Mokun-Daten exportieren",
      exportSetup: "Mokun-Setup exportieren",
      attachFiles: "Dateien anhängen",
      uploadFile: "Datei zum Hochladen auswählen",
      uploadFiles: "Dateien zum Hochladen auswählen",
      skillFilter: "Skill-Paket",
      backupFilter: "Mokun-Backup",
      setupFilter: "Mokun-Setup"
    },
    errors: {
      saveUnavailable: "Speichern nicht verfügbar",
      exportFailed: "Export fehlgeschlagen",
      replyNotSent: "Die Antwort konnte nicht gesendet werden.",
      viewNotLoaded: "Die Ansicht konnte nicht geladen werden.",
      toolCallRefused: "Der Tool-Aufruf wurde abgelehnt.",
      noFileSelected: "Keine Datei ausgewählt",
      notConnected: "Nicht verbunden",
      notConnectedRuntime: "Nicht mit einer Runtime verbunden",
      modelChange: "Modellwechsel fehlgeschlagen",
      attachmentsUploading: "Anhänge werden noch hochgeladen",
      runtimeNotConnected: "Runtime ist nicht verbunden",
      filePicker: "Dateiauswahl",
      filePickerUnavailable: "Dateiauswahl nicht verfügbar",
      attachmentExpired: "Anhang abgelaufen",
      messageNotSent: "Die Nachricht konnte nicht gesendet werden.",
      requestFailed: "Anfrage fehlgeschlagen.",
      methodFailed: "{{method}} fehlgeschlagen",
      promote: "Übernehmen fehlgeschlagen",
      remove: "Entfernen fehlgeschlagen",
      noResponse: "Keine Antwort",
      taskStart: "Aufgabe konnte nicht gestartet werden",
      taskRead: "Aufgabe konnte nicht gelesen werden",
      kill: "Beenden fehlgeschlagen",
      loadMemories: "Erinnerungen konnten nicht geladen werden",
      clear: "Löschen fehlgeschlagen",
      loadSkills: "Skills konnten nicht geladen werden",
      listSkillFiles: "Skill-Dateien konnten nicht aufgelistet werden",
      readSkillFile: "Skill-Datei konnte nicht gelesen werden",
      search: "Suche fehlgeschlagen",
      loadProviders: "Anbieter konnten nicht geladen werden",
      loadMcpServers: "Connectors konnten nicht geladen werden",
      testServer: "Der Connector konnte nicht getestet werden",
      loadConnectors: "Connectors konnten nicht geladen werden",
      attach: "Anhängen fehlgeschlagen",
      loadHooks: "Projekt-Hooks konnten nicht geladen werden",
      saveHooks: "Projekt-Hooks konnten nicht gespeichert werden",
      approveHooks: "Importierte Hooks konnten nicht freigegeben werden",
      loadPermissionRules: "Berechtigungsregeln konnten nicht geladen werden",
      updatePermissionRules: "Berechtigungsregeln konnten nicht aktualisiert werden",
      loadSkillHookApprovals: "Skill-Hook-Freigaben konnten nicht geladen werden",
      revokeSkillHookApproval: "Das Widerrufen der Skill-Hook-Freigabe ist fehlgeschlagen",
      actionNotStarted: "Die Aktion konnte nicht gestartet werden.",
      taskNotStarted: "Die Aufgabe konnte nicht gestartet werden.",
      suggestionNotDismissed: "Der Vorschlag konnte nicht verworfen werden.",
      navigation: "Navigation fehlgeschlagen.",
      elementSelection: "Elementauswahl ist nicht verfügbar.",
      pageAnswer: "Die Seite hat die Antwort nicht angenommen.",
      uploadsNeedDesktop: "Uploads benötigen die Desktop-App.",
      upload: "Der Upload ist fehlgeschlagen.",
      listFiles: "Dateien konnten nicht aufgelistet werden",
      readFile: "Datei konnte nicht gelesen werden",
      save: "Speichern fehlgeschlagen",
      fileOperation: "Der Dateivorgang ist fehlgeschlagen"
    },
    design: {
      commentNotSaved: "Der Kommentar konnte nicht gespeichert werden.",
      defaultName: "Design",
      notImported: "„{{name}}“ wurde nicht importiert.",
      notImportedReason: "„{{name}}“ wurde nicht importiert: {{reason}}",
      systemNotRemoved: "Das Designsystem wurde nicht entfernt.",
      systemNotRenamed: "Das Designsystem wurde nicht umbenannt.",
      notCreated: "Das Design konnte nicht erstellt werden.",
      notSentWithBrief: "Nicht mit dem Briefing gesendet: {{files}}",
      noPageShown: "Es wird keine Seite angezeigt.",
      changeNotSaved: "Die Änderung konnte nicht gespeichert werden.",
      handoffFailed: "Die Dateien für die App konnten nicht vorbereitet werden.",
      markupNoPicture: "Die Vorschau hat noch kein Bild zum Markieren.",
      markupFailed: "Das markierte Bild konnte nicht erstellt werden.",
      addedToSystems: "„{{title}}“ ist jetzt in deinen Designsystemen.",
      failure: "{{failure}}.",
      failureReason: "{{failure}}: {{reason}}",
      notRenamed: "Das Design konnte nicht umbenannt werden",
      notDuplicated: "Das Design konnte nicht dupliziert werden",
      notDeleted: "Das Design konnte nicht gelöscht werden",
      notSwitched: "Das Design konnte nicht gewechselt werden",
      starNotRemoved: "Der Stern konnte nicht entfernt werden",
      notStarred: "Das Design konnte nicht markiert werden",
      notRepositoryHint:
        "„{{url}}“ ist kein Repository-Link. Füge seine Adresse ein, etwa https://github.com/owner/repo.",
      sourcesNeedDesktop: "Designquellen benötigen die Desktop-App.",
      sourcesNotRead: "Die Quellen wurden nicht gelesen.",
      runtimeOlder:
        "Diese Runtime ist älter als die App. Wähle die Ordner und Dateien erneut aus und fahre dann fort.",
      systemNotCreated: "Das Designsystem wurde nicht erstellt.",
      pickAgain: "{{reason}} Wähle die Ordner und Dateien erneut aus.",
      notRepository: "„{{url}}“ ist kein Repository-Link.",
      cannotFetchRepos: "Diese Runtime kann noch keine Repositorys abrufen.",
      repositoryNotRead: "Das Repository wurde nicht gelesen.",
      noReferences: "Der Chat kann hier keine Verweise aufnehmen.",
      olderVersion: "Zuerst zur aktuellen Version zurückkehren",
      pickRefusedShadow:
        "Dieses Element lässt sich hier nicht bearbeiten – es liegt in einer Komponente.",
      pickRefusedFrame:
        "Dieses Element lässt sich hier nicht bearbeiten – es liegt in einem eingebetteten Frame.",
      saved: {
        pdf: "PDF als „{{name}}“ gespeichert.",
        image: "Bild als „{{name}}“ gespeichert.",
        html: "HTML-Datei als „{{name}}“ gespeichert.",
        zip: "ZIP als „{{name}}“ gespeichert.",
        pptx: "PowerPoint als „{{name}}“ gespeichert.",
        gif: "GIF als „{{name}}“ gespeichert.",
        video: "Video als „{{name}}“ gespeichert."
      }
    },
    domain: {
      approval: {
        ask: {
          label: "Vor Änderungen fragen",
          help: "Vor jeder Dateiänderung und jedem Befehl fragen"
        },
        acceptEdits: {
          label: "Änderungen annehmen",
          help: "Dateiänderungen laufen; Befehle und Löschungen fragen weiter"
        },
        fullAuto: {
          label: "Vollautomatisch",
          help: "Läuft ohne Nachfrage; markierte Befehle und Befehle ohne Sandbox fragen weiter"
        },
        plan: {
          label: "Planen",
          help: "Nur lesend: Der Agent untersucht und antwortet mit einem Plan"
        }
      },
      artifactKind: {
        image: "Bild",
        text: "Text",
        code: "Code",
        spreadsheet: "Tabelle",
        presentation: "Präsentation",
        document: "Dokument",
        archive: "Archiv",
        audio: "Audio",
        video: "Video",
        data: "Daten",
        folder: "Ordner",
        unknown: "Datei",
        sizeUnknown: "Unbekannt",
        bytes_one: "{{count}} Byte",
        bytes_other: "{{count}} Byte"
      },
      artifacts: {
        userUpload: "Eigener Upload",
        generatedFile: "Erzeugte Datei",
        sessionDeliverables: "Ergebnisse der Sitzung",
        projectLibrary: "Projektbibliothek"
      },
      attachments: {
        uploadFailed: "Upload fehlgeschlagen",
        pastedFile: "Eingefügte Datei",
        tooLarge: "{{size}} überschreitet das Upload-Limit von {{limit}}",
        nativeUnavailable: "Native Anhänge sind nicht verfügbar",
        expired: "Anhang abgelaufen"
      },
      attention: {
        needsYou: "Mokun braucht dich",
        permission: "Berechtigung",
        waitingAnswer: "Wartet auf deine Antwort",
        backgroundChat: "Ein Chat im Hintergrund",
        chatNeedsApproval: "{{chat}} braucht eine Freigabe",
        chatWaitingAnswer: "{{chat}} wartet auf deine Antwort",
        responseReady: "Antwort bereit.",
        stoppedEarly: "Vor dem Abschluss gestoppt – öffne den Chat, um fortzufahren.",
        runFailed: "Der Lauf ist fehlgeschlagen."
      },
      browser: {
        newTab: "Neuer Tab",
        agentAction: "Agent: {{label}}"
      },
      chat: {
        sendRejected: "Senden abgelehnt"
      },
      commands: {
        skill: "Skill",
        create: "Erstellen",
        analyze: "Analysieren",
        code: "Code",
        other: "Sonstige"
      },
      connection: {
        ready: "Verbunden",
        connecting: "Verbindung wird hergestellt…",
        reconnecting: "Verbindung wird wiederhergestellt…",
        failed: "Runtime nicht erreichbar",
        incompatible: "Runtime-Version passt nicht",
        stopped: "Runtime beendet",
        none: "Nicht verbunden",
        slowTitle: "Verbindung zur Runtime wird noch hergestellt",
        opening: "{{name}} wird geöffnet…",
        detail: {
          slow: "Die Runtime hat noch nicht geantwortet. Versuche es erneut, um eine neue Verbindung aufzubauen.",
          failed:
            "Die Verbindung zur Mokun-Runtime ist fehlgeschlagen. Versuche es erneut oder starte Mokun neu, wenn es weiter fehlschlägt.",
          incompatible:
            "App und Runtime haben unterschiedliche Versionen, müssen aber übereinstimmen. Aktualisiere oder installiere Mokun neu, damit beide dieselbe Version haben, und versuche es dann erneut.",
          stopped:
            "Dieser Chat kann erst weitergehen, wenn die Runtime wieder läuft. Versuche erneut, dich zu verbinden."
        }
      },
      cookies: {
        noResult: "Die Runtime hat kein Ergebnis gesendet.",
        unavailable: "Die Browser-Anmeldungen sind nicht verfügbar."
      },
      designExport: {
        recording: "Aufnahme… {{elapsed}} s",
        recordingOf: "Aufnahme… {{elapsed}} / {{duration}} s",
        encodingGif: "GIF wird kodiert…",
        encodingVideo: "Video wird kodiert…"
      },
      designSystems: {
        yours: "Deine",
        style: "Stil"
      },
      diff: {
        withUndone: "{{base}} · {{undone}}",
        filesChanged_one: "{{count}} Datei geändert",
        filesChanged_other: "{{count}} Dateien geändert",
        undone_one: "{{count}} rückgängig gemacht",
        undone_other: "{{count}} rückgängig gemacht"
      },
      export: {
        tool: "Tool",
        you: "Du",
        exportedFrom: "Aus Mokun exportiert – {{date}}"
      },
      fileChange: {
        noEarlier: "Keine frühere Version.",
        comparedAsText: "als Text verglichen",
        cutShort: "Diff gekürzt"
      },
      folderIndexPlan: {
        title: "„{{folder}}“ indexieren?",
        intro:
          "Mokun liest die Dateien einmal, damit du Fragen dazu stellen und sie durchsuchen kannst. Danach hält Mokun den Index aktuell.",
        measuring: "Ordner wird vermessen…",
        unavailable:
          "Der Ordner konnte nicht vermessen werden. Du kannst ihn trotzdem hinzufügen; Mokun indexiert ihn im Hintergrund.",
        empty: "Noch keine indexierbaren Dateien gefunden.",
        filesSize: "{{files}} · {{size}}",
        duration: "Geschätzte Dauer: {{duration}}",
        indexSize: "Geschätzte Indexgröße: {{size}}",
        cloudOnly_one: "{{formatted}} Datei liegt nur in der Cloud und wird nicht heruntergeladen.",
        cloudOnly_other:
          "{{formatted}} Dateien liegen nur in der Cloud und werden nicht heruntergeladen.",
        cloudFolder:
          "Dieser Ordner wird aus der Cloud synchronisiert. Nur Dateien, die schon auf diesem Gerät liegen, werden indexiert.",
        limit: "Nur die ersten {{max}} Dateien werden indexiert.",
        alreadyIndexed_one: "{{formatted}} Datei ist bereits im Index.",
        alreadyIndexed_other: "{{formatted}} Dateien sind bereits im Index.",
        confirm: "Hinzufügen und indexieren"
      },
      folderIndex: {
        status: {
          ready: "Index fertig",
          paused: "Pausiert"
        },
        eta: {
          seconds: "noch etwa {{seconds}} s",
          minutes: "noch etwa {{minutes}} min",
          hours: "noch etwa {{hours}} h",
          hoursMinutes: "noch etwa {{hours}} h {{minutes}} min"
        },
        duration: {
          seconds: "{{seconds}} s",
          minutesSeconds: "{{minutes}} min {{seconds}} s",
          withStart: "{{work}} + {{start}} Start",
          startOnly: "{{start}} Start"
        },
        why: {
          tail: "Nichts verlässt deinen {{device}}. Du kannst schon fragen – Dateien, nach denen du fragst, werden zuerst vorbereitet.",
          withTail: "{{reason}} {{tail}}",
          manyFiles:
            "Der Ordner enthält {{files}} Dateien; jede wird einmal gelesen und dann aktuell gehalten.",
          ocr_one:
            "{{files}} PDF ist ein gescanntes Bild (bisher {{pages}} Seiten). Mokun liest den Text auf jeder Seite, etwa {{perPage}} s pro Seite.",
          ocr_other:
            "{{files}} PDFs sind gescannte Bilder (bisher {{pages}} Seiten). Mokun liest den Text auf jeder Seite, etwa {{perPage}} s pro Seite.",
          largeFiles_one: "{{files}} große Datei ({{mb}} MB insgesamt) braucht länger zum Lesen.",
          largeFiles_other:
            "{{files}} große Dateien ({{mb}} MB insgesamt) brauchen länger zum Lesen."
        },
        of: "{{searchable}} von {{total}} Dateien",
        title: {
          ready: "{{folder}} ist bereit",
          paused: "Vorbereitung von {{folder}} pausiert",
          error: "{{folder}} konnte nicht vollständig vorbereitet werden",
          preparing: "{{folder}} wird vorbereitet"
        },
        subtitle: {
          alreadySearchable: "{{of}} sind bereits durchsuchbar.",
          searchable: "{{of}} sind durchsuchbar.",
          notPrepared: "Noch nicht vorbereitet.",
          looking: "Ordner wird durchgesehen…",
          allSearchable_one: "{{total}} Datei ist durchsuchbar.",
          allSearchable_other: "Alle {{total}} Dateien sind durchsuchbar."
        },
        stage: {
          scanning: "Suche Dateien",
          extracting: "Lese Inhalte",
          ocr: "Lese Scans",
          embedding: "Verstehe Inhalte"
        },
        count: {
          of: "{{done}} von {{total}}",
          files_one: "{{formatted}} Datei",
          files_other: "{{formatted}} Dateien",
          pages_one: "{{formatted}} Seite",
          pages_other: "{{formatted}} Seiten"
        },
        a11y: {
          percent: "{{folder}}: {{percent}} Prozent durchsuchbar",
          ready: "{{folder}}: alle Dateien durchsuchbar",
          paused: "{{folder}}: Indexierung pausiert",
          errors_one: "{{folder}}: {{count}} Datei konnte nicht gelesen werden",
          errors_other: "{{folder}}: {{count}} Dateien konnten nicht gelesen werden"
        }
      },
      generation: {
        status: {
          compacting: "Kontext wird komprimiert…",
          waitingProvider: "Wartet auf Anbieter…",
          prefill: "Prefill {{percent}} %",
          awaitingPermission: "Wartet auf deine Freigabe…",
          awaitingInput: "Wartet auf deine Eingabe…",
          failed: "Erzeugung fehlgeschlagen",
          failure: {
            modelUnloaded: {
              title: "Modell nicht geladen",
              detail: "Lade das ausgewählte Modell beim Anbieter und fahre dann fort."
            },
            outOfCredits: {
              title: "Kein Guthaben mehr",
              detail:
                "Beim ausgewählten Anbieter ist kein Token-Guthaben mehr übrig. Lade das Konto auf und mach dann weiter."
            },
            rateLimited: {
              title: "Anfragelimit erreicht",
              detail:
                "Der Anbieter begrenzt vorübergehend die Anfragen. Warte einen Moment und mach dann weiter."
            }
          },
          stopped: "Gestoppt"
        },
        tool: {
          driveBrowser: "Steuere den Browser…",
          readCode: "Lese den Code…",
          read: "Lese…",
          searchFiles: "Dateien werden durchsucht…",
          writeCode: "Schreibe Code…",
          write: "Schreibe…",
          editCode: "Bearbeite Code…",
          edit: "Wird bearbeitet…",
          verify: "Projekt wird geprüft…",
          checkArtifact: "Datei wird geprüft…",
          check: "Wird geprüft…",
          buildArtifact: "Datei wird erstellt…",
          push: "Branch wird gepusht…",
          commit: "Commit wird erstellt…",
          git: "Arbeite mit git…",
          webSearch: "Web wird durchsucht…",
          research: "Recherche läuft…",
          fetch: "Wird abgerufen…",
          useBrowser: "Verwende den Browser…",
          useTool: "Verwende ein Tool…",
          runTools: "Tools laufen…"
        },
        phrases: {
          chat: {
            p1: "Sammle Gedanken…",
            p2: "Denke das gut durch…",
            p3: "Wäge Möglichkeiten ab…",
            p4: "Darüber grübeln…",
            p5: "Setze Worte zusammen…",
            p6: "Suche den richtigen Blickwinkel…",
            p7: "Verbinde die Punkte…",
            p8: "Formuliere eine durchdachte Antwort…",
            p9: "Wäge Perspektiven ab…",
            p10: "Lasse die Ideen köcheln…",
            p11: "Erkunde diese Frage…",
            p12: "Wende das hin und her…",
            p13: "Betrachte das von allen Seiten…",
            p14: "Feile an einer guten Antwort…",
            p15: "Die Teile zusammenfügen…",
            p16: "Braue etwas Schönes zusammen…",
            p17: "Rühre in der Gedankensuppe…",
            p18: "Entwirre Ideen…",
            p19: "Krame im Wissen…",
            p20: "Poliere die Antwort…",
            p21: "Heize den Ideenofen vor…",
            p22: "Schüttle die magische Kugel…",
            p23: "Befrage die Weisheitskristalle…",
            p24: "Zünde die Denkkerze an…",
            p25: "Staube die guten Antworten ab…",
            p26: "Schlage eine frische Seite auf…",
            p27: "Spitze den Bleistift…",
            p28: "Blättere durch gedankliche Notizen…",
            p29: "Stelle die kreative Frequenz ein…",
            p30: "Der Ideengarten blüht…",
            p31: "Moment, das wird gut…",
            p32: "Ich freu mich richtig darauf…",
            p33: "Oh, dazu habe ich einiges zu sagen…",
            p34: "Das ist eine spannende Frage…",
            p35: "Lass mich das ordentlich durchdenken…",
            p36: "Ordne meine Begeisterung…",
            p37: "Erst mal tief durchatmen…",
            p38: "Finde in den Fokusmodus…",
            p39: "Neugier wird geladen…",
            p40: "Geduld ist eine Tugend, sagt man…",
            p41: "Lasse die hilfreiche Antwort auftauchen…",
            p42: "Suche die knackige Fassung…",
            p43: "Schüttle das hier sanft durch…",
            p44: "Halte den Gedanken ins Licht…",
            p45: "Ordne die Teile in Ruhe…",
            p46: "Suche nach der stimmigen Form…",
            p47: "Schaffe Platz für Nuancen…",
            p48: "Den hilfreichen Weg wählen…"
          },
          code: {
            p1: "Initialisiere die Kontextmatrix…",
            p2: "Syntaxsensoren werden kalibriert…",
            p3: "Neuronale Toolchain wird geladen…",
            p4: "Runtime-Module werden synchronisiert…",
            p5: "Kompiliere gute Laune…",
            p6: "Parse den Stacktrace emotional…",
            p7: "Temporäre Realität wird gebaut…",
            p8: "Wecke den Quellcode sanft auf…",
            p9: "Injiziere Koffein in die Runtime…",
            p10: "Zähme den Abhängigkeitsgraphen…",
            p11: "Ringe dem Chaos Ordnung ab…",
            p12: "Sortiere Tokens sorgfältig…",
            p13: "Der AST flüstert Optimierungen…",
            p14: "CPU macht Dehnübungen…",
            p15: "Erinnerungen machen sich bereit…",
            p16: "Befrage die Exceptions…",
            p17: "Das Build-System meditiert…",
            p18: "API antwortet langsam, aber ehrlich…",
            p19: "Module begrüßen sich höflich…",
            p20: "Runtime zieht die Arbeitskleidung an…",
            p21: "Garbage Collector räumt leise auf…",
            p22: "Bits diskutieren über Architektur…",
            p23: "Cache erinnert sich vage…",
            p24: "Optimierer wacht widerwillig auf…",
            p25: "Code wird sozialisiert…",
            p26: "Funktionen lernen Teamarbeit…",
            p27: "Kartiere den Abhängigkeitsdschungel…",
            p28: "Imports finden ein Zuhause…",
            p29: "Build-Plan in moralischer Prüfung…",
            p30: "Tests suchen ihren Sinn…",
            p31: "CI-Pipeline startet vorsichtig…",
            p32: "Deployment setzt den Helm auf…",
            p33: "Produktion schaut misstrauisch…",
            p34: "Logs schreiben Tagebuch…",
            p35: "Refaktoriere die Realität…",
            p36: "git blame für das Universum…",
            p37: "Löse Merge-Konflikte mit dem Schicksal…",
            p38: "npm install Geduld…",
            p39: "Rebase auf gute Absichten…",
            p40: "Linte deine Gedanken…",
            p41: "Containerisiere die Antwort…",
            p42: "Starte Worker-Threads…",
            p43: "Warte auf das Promise der Klarheit…",
            p44: "Befülle den Antwort-Cache…",
            p45: "Rekursion durch die Möglichkeiten…",
            p46: "Entpacke Optionals vorsichtig…",
            p47: "Entprelle erste Eindrücke…",
            p48: "Lade Gehirnzellen im laufenden Betrieb neu…",
            p49: "Patche die Kohärenz…",
            p50: "Die scharfen Kanten werden geprüft…",
            p51: "Glätte den rauen Branch…",
            p52: "Der Compiler darf durchatmen…",
            p53: "Inspiziere das winzige Scharnier…",
            p54: "Mache das lokale Modell schick…"
          },
          creative: {
            p1: "Rufe die Muse…",
            p2: "Tauche die Feder in Inspiration…",
            p3: "Die Worte finden ihren Rhythmus…",
            p4: "Lasse die Kreativität fließen…",
            p5: "Webe Sätze zusammen…",
            p6: "Formuliere mit Sorgfalt…"
          },
          explain: {
            p1: "Suche die klarste Erklärung…",
            p2: "Baue eine Brücke zum Verständnis…",
            p3: "Vereinfache, ohne den Zauber zu verlieren…",
            p4: "Mache das Komplexe zugänglich…",
            p5: "Die passende Analogie wählen…",
            p6: "Von Expertisch in Menschlich übersetzen…"
          },
          debug: {
            p1: "Setze die Detektivmütze auf…",
            p2: "Folge der Brotkrumenspur…",
            p3: "Verhöre den Stacktrace…",
            p4: "Die Verdächtigen eingrenzen…",
            p5: "Stelle den Tatort nach…",
            p6: "Isoliere den Störenfried…"
          },
          design: {
            p1: "Skizziere in Pixeln…",
            p2: "Richte alles schön aus…",
            p3: "Den perfekten Farbton wählen…",
            p4: "Bis es sich genau richtig anfühlt…",
            p5: "Balanciere Form und Funktion aus…",
            p6: "Mache die Details pixelgenau…",
            p7: "Dämpfe das visuelle Rauschen…",
            p8: "Finde den ruhigeren Rhythmus…",
            p9: "Gönne der Oberfläche ein kleines Durchatmen…"
          },
          data: {
            p1: "Verarbeite die Zahlen…",
            p2: "Finde Muster im Rauschen…",
            p3: "Lasse die Daten ihre Geschichte erzählen…",
            p4: "Tabelliere Erkenntnisse…",
            p5: "Rechne die Tabelle im Kopf durch…",
            p6: "Gleiche die Belege ab…"
          },
          plan: {
            p1: "Skizziere den Bauplan…",
            p2: "Denke architektonisch…",
            p3: "Kartiere das Gelände…",
            p4: "Wäge Kompromisse ab…",
            p5: "Zeichne erst das große Ganze…",
            p6: "Lege das Fundament sorgfältig…"
          },
          communication: {
            p1: "Suche den richtigen Ton…",
            p2: "Formuliere diplomatisch…",
            p3: "Balanciere Wärme und Klarheit aus…",
            p4: "Worte mit Bedacht wählen…",
            p5: "Treffe den richtigen Ton…",
            p6: "Formuliere mit Bedacht…"
          },
          math: {
            p1: "Eins im Sinn…",
            p2: "Arbeite die Logik durch…",
            p3: "Löse es Schritt für Schritt…",
            p4: "Rechne im Kopf…",
            p5: "Doppelt nachrechnen…",
            p6: "Folge der Beweisspur…"
          },
          test: {
            p1: "Prüfe die Korrektheit…",
            p2: "Lasse die Testsuite im Kopf laufen…",
            p3: "Grenzfälle prüfen…",
            p4: "Verifiziere Annahmen…",
            p5: "Gebe der Logik grünes Licht…",
            p6: "Coverage: denke nach…"
          },
          ai: {
            p1: "Über das Denken nachdenken…",
            p2: "Metakognition aktiviert…",
            p3: "Abstraktionsschichten werden aktiv…",
            p4: "Tokens richten sich sinnvoll aus…",
            p5: "Fokussiere die Attention-Mechanismen…",
            p6: "Inferenz läuft…"
          }
        }
      },
      git: {
        commit: "Commit",
        commitPush: "Commit und Push",
        createPr: "PR erstellen",
        createDraftPr: "Entwurfs-PR erstellen",
        fixCi: "CI reparieren",
        viewPr: "PR anzeigen"
      },
      knowledge: {
        kind: {
          document: "Projektdokumente",
          code: "Repository",
          folder: "Ordner"
        },
        notIndexed: "Noch nicht indexiert",
        counts: "{{files}} · {{passages}}",
        justNow: "gerade eben",
        indexed: "Indexiert {{when}}",
        leftover: {
          title: "Frühere Ordner",
          kind: "Nicht mehr geöffnet",
          detail: "Dateien aus Ordnern, die kein offener Chat mehr nutzt. Sie bleiben durchsuchbar."
        },
        summary: {
          storage: "Indexgröße: {{size}}",
          embedded: "Bedeutungssuche: {{done}} von {{total}} Abschnitten",
          embeddedOff: "Die Bedeutungssuche ist auf {{device}} aus"
        },
        actions: {
          rebuild: "Index neu aufbauen",
          clear: "Index löschen",
          failed: "Das hat nicht geklappt – versuche es erneut."
        },
        confirm: {
          rebuild: {
            title: "Index neu aufbauen?",
            message:
              "Mokun löscht den aktuellen Index und liest alle Ordner erneut. Das kann dauern; bis dahin findet die Suche unter Umständen weniger.",
            confirm: "Neu aufbauen"
          },
          clear: {
            title: "Index löschen?",
            message:
              "Mokun löscht alles, was indexiert wurde, und gibt den Speicherplatz frei. Die Indexierung bleibt angehalten, bis du sie fortsetzt.",
            confirm: "Löschen"
          }
        },
        activity: {
          pausedHint: "Die Indexierung bleibt angehalten, bis du sie fortsetzt.",
          paused: "Indexierung pausiert",
          indexing: "Indexierung läuft…",
          searchable: "{{searchable}} von {{total}} Dateien sind bereits durchsuchbar.",
          looking: "Ordner werden durchgesehen…"
        },
        files_one: "{{formatted}} Datei",
        files_other: "{{formatted}} Dateien",
        passages_one: "{{formatted}} Abschnitt",
        passages_other: "{{formatted}} Abschnitte",
        minutesAgo_one: "vor {{count}} Min.",
        minutesAgo_other: "vor {{count}} Min.",
        hoursAgo_one: "vor {{count}} Std.",
        hoursAgo_other: "vor {{count}} Std.",
        daysAgo_one: "vor {{count}} Tag",
        daysAgo_other: "vor {{count}} Tagen"
      },
      mcpStatus: {
        connected: "Verbunden",
        disabled: "In den Connector-Einstellungen deaktiviert",
        notConnected: "Nicht verbunden",
        toolsConnected_one: "{{count}} Tool · Verbunden",
        toolsConnected_other: "{{count}} Tools · Verbunden",
        toolsNotConnected_one: "{{count}} Tool · Nicht verbunden",
        toolsNotConnected_other: "{{count}} Tools · Nicht verbunden"
      },
      media: {
        noTranscript: "Kein Transkript.",
        missingOn:
          "Dieser Ordner wird im Hintergrund transkribiert; das Transkript erscheint, sobald es fertig ist.",
        missingOff:
          "Frag den Agenten nach dieser Aufnahme, dann transkribiert Mokun sie – oder schalte die Transkription für ihren Ordner ein."
      },
      office: {
        twin: "Mokun-Layout",
        noPreview: "Keine Vorschau",
        noPreviewHere: "Für diese Datei gibt es hier keine Vorschau.",
        pages_one: "{{count}} Seite",
        pages_other: "{{count}} Seiten"
      },
      officePack: {
        cost: "Download {{download}} · braucht etwa {{disk}} Speicherplatz",
        unsupported:
          "Für {{device}} gibt es keinen Download. Installiere LibreOffice selbst, zum Beispiel aus den Paketquellen deines Systems, und öffne die Einstellungen erneut.",
        system: "Nutzt das auf {{device}} installierte LibreOffice.",
        downloading: "Wird heruntergeladen… {{percent}} % von {{total}}",
        installed: "Installiert (LibreOffice {{version}}).",
        failed: "Die letzte Installation ist fehlgeschlagen: {{error}}",
        notInstalled: "Nicht installiert."
      },
      permissionRules: {
        source: {
          managed: "Verwaltet",
          user: "Benutzer",
          project: "Projekt",
          local: "Lokal",
          claudeImport: "Claude Code",
          session: "Sitzung"
        },
        decision: {
          deny: "Verweigern",
          ask: "Nachfragen",
          allow: "Erlauben"
        },
        projectLocal: "Projekt (lokal)",
        inSentence: {
          managed: "Verwaltet",
          user: "Benutzer",
          project: "Projekt",
          local: "Projekt (lokal)",
          claudeImport: "Claude Code",
          session: "Sitzung"
        },
        allowIgnored:
          "Erlauben-Regeln in der Datei „{{layer}}“ werden ignoriert – ein Projekt kann sich nicht selbst Zugriff gewähren. Füge Erlauben-Regeln stattdessen bei „Benutzer“ hinzu."
      },
      pet: {
        idle: "Entspannt",
        thinking: "Denke nach",
        working: "Arbeite",
        writing: "Schreibe",
        waiting: "Braucht deine Eingabe",
        failed: "Etwas ist schiefgelaufen",
        celebrating: "Alles erledigt",
        sleeping: "Macht ein Nickerchen"
      },
      platform: {
        revealWindows: "Im Explorer anzeigen",
        deviceWindows: "diesem PC",
        revealLinux: "In Dateien anzeigen",
        deviceLinux: "diesem Computer",
        revealMac: "Im Finder anzeigen",
        deviceMac: "diesem Mac",
        myDeviceWindows: "meinem PC",
        myDeviceLinux: "meinem Computer",
        myDeviceMac: "meinem Mac"
      },
      queue: {
        afterRun: "Läuft nach der aktuellen Aufgabe",
        steering: "Wird zugestellt – der Agent liest das bei seinem nächsten Schritt",
        unsupported: "Diese Runtime kann wartende Nachrichten nicht sofort senden",
        steerNow: "Sofort senden – der laufende Agent liest es bei seinem nächsten Schritt",
        attachmentsAfterRun: "Nachrichten mit Anhängen laufen nach der aktuellen Aufgabe.",
        commandAfterRun: "Befehle laufen nach der aktuellen Aufgabe.",
        goalAfterRun: "/goal-Nachrichten laufen nach der aktuellen Aufgabe.",
        mcpAfterRun: "Nachrichten, die Connectors hinzufügen, laufen nach der aktuellen Aufgabe.",
        notFound: "Diese Nachricht ist nicht mehr in der Warteschlange.",
        failedReason: "Sofort senden nicht möglich: {{reason}}",
        failed: "Die Nachricht konnte nicht sofort zugestellt werden."
      },
      table: {
        none: "Keine Tabelle",
        noTable: "Diese Datei enthält keine Tabelle.",
        defaultName: "Tabelle",
        footer: "{{rows}} · {{columns}}",
        footerPartial: "{{rows}} · {{columns}} · erste {{shown}} angezeigt",
        rows_one: "{{count}} Zeile",
        rows_other: "{{count}} Zeilen",
        columns_one: "{{count}} Spalte",
        columns_other: "{{count}} Spalten"
      },
      thinking: {
        level: {
          off: "Aus",
          deep: "Tief",
          on: "Ein",
          low: "Niedrig",
          medium: "Mittel",
          minimal: "Minimal",
          auto: "Automatisch"
        },
        subtitle: {
          auto: "Mokun entscheidet, wann tieferes Nachdenken hilft",
          off: "Ohne ausführliches Nachdenken für schnellere Antworten",
          deep: "Vor dem Antworten lieber gründlich nachdenken",
          on: "Denken eingeschaltet lassen",
          light: "Leichtes Nachdenken",
          balanced: "Ausgewogenes Nachdenken",
          provider: "Denkstufe des Anbieters"
        }
      },
      transcription: {
        underMinute: "unter einer Minute",
        minutes: "{{minutes}} Min.",
        hours: "{{hours}} Std.",
        hoursMinutes: "{{hours}} Std. {{minutes}} Min.",
        summary: "{{files}} · {{duration}}",
        summaryAbout: "{{files}} · etwa {{duration}}",
        stateOn: "Im Hintergrund transkribiert, damit ihr Inhalt durchsuchbar ist.",
        stateUnavailable:
          "Nicht durchsuchbar – auf {{device}} gibt es keine Spracherkennung ({{reason}}).",
        unavailable: "nicht verfügbar",
        stateOff: "Noch nicht durchsuchbar. Sie werden erst transkribiert, wenn du eine öffnest.",
        lessThanMinute: "weniger als eine Minute",
        about: "etwa {{duration}}",
        confirm:
          "{{summary}}. Das Transkribieren dauert auf {{device}} {{time}} und läuft im Hintergrund; neue Aufnahmen in diesem Ordner werden ebenfalls transkribiert. Transkripte liegen im Cache von Mokun – dein Ordner wird nicht verändert. Du kannst das hier jederzeit ausschalten.",
        recordings_one: "{{count}} Aufnahme",
        recordings_other: "{{count}} Aufnahmen",
        recordingsMore_one: "{{count}}+ Aufnahme",
        recordingsMore_other: "{{count}}+ Aufnahmen"
      },
      unknownError: "Unbekannter Fehler",
      usage: {
        estimatedHint: "Aus Listenpreisen geschätzt – nicht vom Anbieter gemeldet",
        estimated: "Geschätzt",
        estimatedSession: "Geschätzt (Sitzung)",
        reported: "Vom Anbieter gemeldet",
        reportedSession: "Vom Anbieter gemeldet (Sitzung)",
        tokenPair: "{{total}} ({{prompt}} Prompt + {{completion}} Antwort)",
        incomplete: "Unvollständig – für einige Durchgänge fehlen Anbieterdaten"
      },
      zoom: {
        fit: "Einpassen"
      },
      setupImport: {
        imported_one: "{{count}} Element importiert",
        imported_other: "{{count}} Elemente importiert",
        withUnchanged_one: "{{base}}, {{count}} bereits vorhanden",
        withUnchanged_other: "{{base}}, {{count}} bereits vorhanden",
        withFailed_one: "{{base}}. {{count}} fehlgeschlagen – {{error}}",
        withFailed_other: "{{base}}. {{count}} fehlgeschlagen – {{error}}"
      }
    }
  },
  es: {
    cancel: "Cancelar",
    ok: "Aceptar",
    about: {
      message: "Versión {{version}}\n\nProgramación y chat con IA en local para {{os}}."
    },
    update: {
      ready: "Mokun {{version}} está listo.",
      restart: "Reiniciar",
      dialogTitle: "Mokun {{version}} está listo",
      whatsNew: "Novedades",
      later: "Más tarde",
      upToDate: "Mokun está actualizado.",
      downloading: "Descargando Mokun {{version}}…",
      failed: "No se pudo actualizar Mokun: {{reason}}"
    },
    launch: {
      chat: "Abriendo Chat",
      chatDetail: "Preparando los chats guardados, las subidas y los archivos.",
      design: "Abriendo Diseño",
      designDetail: "Preparando los diseños, las plantillas y los archivos.",
      codeDetail: "Iniciando el runtime local y preparando este proyecto."
    },
    modal: {
      settings: "Ajustes",
      customize: "Personalizar"
    },
    ui: {
      closeDialog: "Cerrar diálogo",
      closeNamed: "Cerrar {{label}}",
      closeTab: "Cerrar pestaña",
      default: "Predeterminado"
    },
    pickers: {
      openFolder: "Abrir una carpeta",
      workingFolder: "Elige una carpeta de trabajo para este chat",
      designCodeProject: "Elige el proyecto de código para este diseño",
      readOnlyFolder: "Elige una carpeta de solo lectura",
      document: "Elige un documento",
      skillPackage: "Elige un paquete de skill",
      importData: "Importar datos de Mokun",
      importSetup: "Importar una configuración de Mokun",
      importAssistant: "Elige una exportación de otro asistente",
      assistantExportFilter: "Exportación de asistente",
      exportSkill: "Exportar skill",
      exportData: "Exportar datos de Mokun",
      exportSetup: "Exportar configuración de Mokun",
      attachFiles: "Adjuntar archivos",
      uploadFile: "Elige el archivo que quieres subir",
      uploadFiles: "Elige los archivos que quieres subir",
      skillFilter: "Paquete de skill",
      backupFilter: "Copia de seguridad de Mokun",
      setupFilter: "Configuración de Mokun"
    },
    errors: {
      saveUnavailable: "No se puede guardar",
      exportFailed: "Error al exportar",
      replyNotSent: "No se pudo enviar la respuesta.",
      viewNotLoaded: "No se pudo cargar la vista.",
      toolCallRefused: "Se rechazó la llamada a la herramienta.",
      noFileSelected: "No se seleccionó ningún archivo",
      notConnected: "Sin conexión",
      notConnectedRuntime: "Sin conexión a un runtime",
      modelChange: "No se pudo cambiar el modelo",
      attachmentsUploading: "Los adjuntos aún se están subiendo",
      runtimeNotConnected: "El runtime no está conectado",
      filePicker: "Selector de archivos",
      filePickerUnavailable: "Selector de archivos no disponible",
      attachmentExpired: "El adjunto caducó",
      messageNotSent: "No se pudo enviar el mensaje.",
      requestFailed: "La solicitud falló.",
      methodFailed: "{{method}} falló",
      promote: "No se pudo añadir a la biblioteca",
      remove: "No se pudo quitar",
      noResponse: "Sin respuesta",
      taskStart: "No se pudo iniciar la tarea",
      taskRead: "No se pudo leer la tarea",
      kill: "No se pudo detener",
      loadMemories: "No se pudieron cargar los recuerdos",
      clear: "No se pudo borrar",
      loadSkills: "No se pudieron cargar los skills",
      listSkillFiles: "No se pudieron listar los archivos del skill",
      readSkillFile: "No se pudo leer el archivo del skill",
      search: "La búsqueda falló",
      loadProviders: "No se pudieron cargar los proveedores",
      loadMcpServers: "No se pudieron cargar los conectores",
      testServer: "No se pudo probar el conector",
      loadConnectors: "No se pudieron cargar los conectores",
      attach: "No se pudo adjuntar",
      loadHooks: "No se pudieron cargar los hooks del proyecto",
      saveHooks: "No se pudieron guardar los hooks del proyecto",
      approveHooks: "No se pudieron aprobar los hooks importados",
      loadPermissionRules: "No se pudieron cargar las reglas de permisos",
      updatePermissionRules: "No se pudieron actualizar las reglas de permisos",
      loadSkillHookApprovals: "No se pudieron cargar las aprobaciones de hooks de skills",
      revokeSkillHookApproval: "No se pudo revocar la aprobación del hook del skill",
      actionNotStarted: "No se pudo iniciar la acción.",
      taskNotStarted: "No se pudo iniciar la tarea.",
      suggestionNotDismissed: "No se pudo descartar la sugerencia.",
      navigation: "La navegación falló.",
      elementSelection: "La selección de elementos no está disponible.",
      pageAnswer: "La página no aceptó la respuesta.",
      uploadsNeedDesktop: "Para subir archivos se necesita la app de escritorio.",
      upload: "La subida falló.",
      listFiles: "No se pudieron listar los archivos",
      readFile: "No se pudo leer el archivo",
      save: "No se pudo guardar",
      fileOperation: "La operación de archivo falló"
    },
    design: {
      commentNotSaved: "No se pudo guardar el comentario.",
      defaultName: "Diseño",
      notImported: "No se importó «{{name}}».",
      notImportedReason: "No se importó «{{name}}»: {{reason}}",
      systemNotRemoved: "No se quitó el sistema de diseño.",
      systemNotRenamed: "No se renombró el sistema de diseño.",
      notCreated: "No se pudo crear el diseño.",
      notSentWithBrief: "No se envió con el briefing: {{files}}",
      noPageShown: "No se muestra ninguna página.",
      changeNotSaved: "No se pudo guardar el cambio.",
      handoffFailed: "No se pudieron preparar los archivos para la app.",
      markupNoPicture: "La vista previa aún no tiene una imagen para marcar.",
      markupFailed: "No se pudo crear la imagen marcada.",
      addedToSystems: "«{{title}}» ya está en tus sistemas de diseño.",
      failure: "{{failure}}.",
      failureReason: "{{failure}}: {{reason}}",
      notRenamed: "No se pudo renombrar el diseño",
      notDuplicated: "No se pudo duplicar el diseño",
      notDeleted: "No se pudo eliminar el diseño",
      notSwitched: "No se pudo cambiar de diseño",
      starNotRemoved: "No se pudo quitar la estrella",
      notStarred: "No se pudo marcar el diseño con estrella",
      notRepositoryHint:
        "«{{url}}» no es un enlace a un repositorio. Pega su dirección, por ejemplo https://github.com/owner/repo.",
      sourcesNeedDesktop: "Las fuentes de diseño necesitan la app de escritorio.",
      sourcesNotRead: "No se leyeron las fuentes.",
      runtimeOlder:
        "Este runtime es más antiguo que la app. Vuelve a elegir las carpetas y los archivos y continúa.",
      systemNotCreated: "No se creó el sistema de diseño.",
      pickAgain: "{{reason}} Vuelve a elegir las carpetas y los archivos.",
      notRepository: "«{{url}}» no es un enlace a un repositorio.",
      cannotFetchRepos: "Este runtime aún no puede descargar repositorios.",
      repositoryNotRead: "No se leyó el repositorio.",
      noReferences: "El chat no admite referencias aquí.",
      olderVersion: "Vuelve primero a la versión actual",
      pickRefusedShadow: "Este elemento no se puede editar aquí: está dentro de un componente.",
      pickRefusedFrame:
        "Este elemento no se puede editar aquí: está dentro de un marco incrustado.",
      saved: {
        pdf: "PDF guardado como «{{name}}».",
        image: "Imagen guardada como «{{name}}».",
        html: "Archivo HTML guardado como «{{name}}».",
        zip: "ZIP guardado como «{{name}}».",
        pptx: "PowerPoint guardado como «{{name}}».",
        gif: "GIF guardado como «{{name}}».",
        video: "Video guardado como «{{name}}»."
      }
    },
    domain: {
      approval: {
        ask: {
          label: "Preguntar antes de editar",
          help: "Preguntar antes de cada edición de archivo y cada comando"
        },
        acceptEdits: {
          label: "Aceptar ediciones",
          help: "Las ediciones de archivos se aplican; los comandos y borrados siguen preguntando"
        },
        fullAuto: {
          label: "Automático total",
          help: "Se ejecuta sin preguntar; los comandos marcados o fuera de la sandbox siguen preguntando"
        },
        plan: {
          label: "Planificar",
          help: "Solo lectura: el agente investiga y responde con un plan"
        }
      },
      artifactKind: {
        image: "Imagen",
        text: "Texto",
        code: "Código",
        spreadsheet: "Hoja de cálculo",
        presentation: "Presentación",
        document: "Documento",
        archive: "Archivo comprimido",
        audio: "Audio",
        video: "Video",
        data: "Datos",
        folder: "Carpeta",
        unknown: "Archivo",
        sizeUnknown: "Desconocido",
        bytes_one: "{{count}} byte",
        bytes_many: "{{count}} de bytes",
        bytes_other: "{{count}} bytes"
      },
      artifacts: {
        userUpload: "Archivo subido",
        generatedFile: "Archivo generado",
        sessionDeliverables: "Resultados de la sesión",
        projectLibrary: "Biblioteca del proyecto"
      },
      attachments: {
        uploadFailed: "La subida falló",
        pastedFile: "Archivo pegado",
        tooLarge: "{{size}} supera el límite de subida de {{limit}}",
        nativeUnavailable: "Los adjuntos nativos no están disponibles",
        expired: "El adjunto caducó"
      },
      attention: {
        needsYou: "Mokun te necesita",
        permission: "Permiso",
        waitingAnswer: "Esperando tu respuesta",
        backgroundChat: "Un chat en segundo plano",
        chatNeedsApproval: "{{chat}} necesita aprobación",
        chatWaitingAnswer: "{{chat}} espera tu respuesta",
        responseReady: "Respuesta lista.",
        stoppedEarly: "Se detuvo antes de terminar: abre el chat para continuar.",
        runFailed: "La ejecución falló."
      },
      browser: {
        newTab: "Nueva pestaña",
        agentAction: "Agente: {{label}}"
      },
      chat: {
        sendRejected: "Envío rechazado"
      },
      commands: {
        skill: "Skill",
        create: "Crear",
        analyze: "Analizar",
        code: "Código",
        other: "Otros"
      },
      connection: {
        ready: "Conectado",
        connecting: "Conectando…",
        reconnecting: "Reconectando…",
        failed: "No se puede conectar con el runtime",
        incompatible: "La versión del runtime no coincide",
        stopped: "Runtime detenido",
        none: "Sin conexión",
        slowTitle: "Sigue conectando con el runtime…",
        opening: "Abriendo {{name}}…",
        detail: {
          slow: "El runtime aún no ha respondido. Reintenta para iniciar una nueva conexión.",
          failed:
            "Falló la conexión con el runtime de Mokun. Reintenta o reinicia Mokun si sigue fallando.",
          incompatible:
            "La app y el runtime tienen versiones distintas y deben coincidir. Actualiza o reinstala Mokun para que ambos tengan la misma versión y vuelve a intentarlo.",
          stopped:
            "Este chat no puede continuar hasta que el runtime vuelva a ejecutarse. Reintenta para conectar."
        }
      },
      cookies: {
        noResult: "El runtime no envió ningún resultado.",
        unavailable: "Los inicios de sesión del navegador no están disponibles."
      },
      designExport: {
        recording: "Grabando… {{elapsed}} s",
        recordingOf: "Grabando… {{elapsed}} / {{duration}} s",
        encodingGif: "Codificando el GIF…",
        encodingVideo: "Codificando el video…"
      },
      designSystems: {
        yours: "Tuyos",
        style: "Estilo"
      },
      diff: {
        withUndone: "{{base}} · {{undone}}",
        filesChanged_one: "{{count}} archivo modificado",
        filesChanged_many: "{{count}} de archivos modificados",
        filesChanged_other: "{{count}} archivos modificados",
        undone_one: "{{count}} deshecho",
        undone_many: "{{count}} de deshechos",
        undone_other: "{{count}} deshechos"
      },
      export: {
        tool: "Herramienta",
        you: "Tú",
        exportedFrom: "Exportado desde Mokun: {{date}}"
      },
      fileChange: {
        noEarlier: "No hay ninguna versión anterior.",
        comparedAsText: "comparado como texto",
        cutShort: "diff recortado"
      },
      folderIndexPlan: {
        title: "¿Indexar «{{folder}}»?",
        intro:
          "Mokun lee los archivos una vez para que puedas buscar y preguntar sobre ellos, y después mantiene el índice al día.",
        measuring: "Midiendo la carpeta…",
        unavailable:
          "No se pudo medir la carpeta. Aun así puedes añadirla; Mokun la indexa en segundo plano.",
        empty: "Aún no hay archivos que indexar.",
        filesSize: "{{files}} · {{size}}",
        duration: "Duración estimada: {{duration}}",
        indexSize: "Tamaño estimado del índice: {{size}}",
        cloudOnly_one: "{{formatted}} archivo está solo en la nube y no se descarga.",
        cloudOnly_many: "{{formatted}} de archivos están solo en la nube y no se descargan.",
        cloudOnly_other: "{{formatted}} archivos están solo en la nube y no se descargan.",
        cloudFolder:
          "Esta carpeta se sincroniza desde la nube. Solo se indexan los archivos que ya están en este dispositivo.",
        limit: "Solo se indexan los primeros {{max}} archivos.",
        alreadyIndexed_one: "{{formatted}} archivo ya está en el índice.",
        alreadyIndexed_many: "{{formatted}} de archivos ya están en el índice.",
        alreadyIndexed_other: "{{formatted}} archivos ya están en el índice.",
        confirm: "Añadir e indexar"
      },
      folderIndex: {
        status: {
          ready: "Índice listo",
          paused: "En pausa"
        },
        eta: {
          seconds: "quedan unos {{seconds}} s",
          minutes: "quedan unos {{minutes}} min",
          hours: "quedan unas {{hours}} h",
          hoursMinutes: "quedan unas {{hours}} h {{minutes}} min"
        },
        duration: {
          seconds: "{{seconds}} s",
          minutesSeconds: "{{minutes}} min {{seconds}} s",
          withStart: "{{work}} + {{start}} de inicio",
          startOnly: "{{start}} de inicio"
        },
        why: {
          tail: "Nada sale de tu {{device}}. Ya puedes preguntar: los archivos por los que preguntes se preparan primero.",
          withTail: "{{reason}} {{tail}}",
          manyFiles:
            "La carpeta contiene {{files}} archivos; cada uno se lee una vez y luego se mantiene al día.",
          ocr_one:
            "{{files}} PDF es una imagen escaneada ({{pages}} páginas hasta ahora). Mokun lee el texto de cada página, unos {{perPage}} s por página.",
          ocr_many:
            "{{files}} de PDF son imágenes escaneadas ({{pages}} páginas hasta ahora). Mokun lee el texto de cada página, unos {{perPage}} s por página.",
          ocr_other:
            "{{files}} PDF son imágenes escaneadas ({{pages}} páginas hasta ahora). Mokun lee el texto de cada página, unos {{perPage}} s por página.",
          largeFiles_one: "{{files}} archivo grande ({{mb}} MB en total) tarda más en leerse.",
          largeFiles_many:
            "{{files}} de archivos grandes ({{mb}} MB en total) tardan más en leerse.",
          largeFiles_other: "{{files}} archivos grandes ({{mb}} MB en total) tardan más en leerse."
        },
        of: "{{searchable}} de {{total}} archivos",
        title: {
          ready: "{{folder}} está listo",
          paused: "La preparación de {{folder}} está en pausa",
          error: "{{folder}} no se pudo preparar por completo",
          preparing: "Preparando {{folder}}"
        },
        subtitle: {
          alreadySearchable: "{{of}} ya se pueden buscar.",
          searchable: "{{of}} se pueden buscar.",
          notPrepared: "Aún no está preparado.",
          looking: "Revisando la carpeta…",
          allSearchable_one: "{{total}} archivo se puede buscar.",
          allSearchable_many: "Los {{total}} de archivos se pueden buscar.",
          allSearchable_other: "Los {{total}} archivos se pueden buscar."
        },
        stage: {
          scanning: "Buscando archivos",
          extracting: "Leyendo el contenido",
          ocr: "Leyendo escaneos",
          embedding: "Comprendiendo el contenido"
        },
        count: {
          of: "{{done}} de {{total}}",
          files_one: "{{formatted}} archivo",
          files_many: "{{formatted}} de archivos",
          files_other: "{{formatted}} archivos",
          pages_one: "{{formatted}} página",
          pages_many: "{{formatted}} de páginas",
          pages_other: "{{formatted}} páginas"
        },
        a11y: {
          percent: "{{folder}}: {{percent}} % se puede buscar",
          ready: "{{folder}}: todos los archivos se pueden buscar",
          paused: "{{folder}}: indexación en pausa",
          errors_one: "{{folder}}: no se pudo leer {{count}} archivo",
          errors_many: "{{folder}}: no se pudieron leer {{count}} de archivos",
          errors_other: "{{folder}}: no se pudieron leer {{count}} archivos"
        }
      },
      generation: {
        status: {
          compacting: "Compactando el contexto…",
          waitingProvider: "Esperando al proveedor…",
          prefill: "Prefill {{percent}} %",
          awaitingPermission: "Esperando tu aprobación…",
          awaitingInput: "Esperando tu respuesta…",
          failed: "Error de generación",
          failure: {
            modelUnloaded: {
              title: "Modelo descargado de memoria",
              detail: "Carga el modelo seleccionado en el proveedor y luego continúa."
            },
            outOfCredits: {
              title: "Sin créditos",
              detail:
                "El proveedor seleccionado no tiene saldo de tokens. Recarga la cuenta y luego continúa."
            },
            rateLimited: {
              title: "Límite de solicitudes alcanzado",
              detail:
                "El proveedor está limitando las solicitudes temporalmente. Espera un momento y luego continúa."
            }
          },
          stopped: "Detenido"
        },
        tool: {
          driveBrowser: "Controlando el navegador…",
          readCode: "Leyendo el código…",
          read: "Leyendo…",
          searchFiles: "Revisando archivos…",
          writeCode: "Escribiendo código…",
          write: "Escribiendo…",
          editCode: "Editando código…",
          edit: "Editando…",
          verify: "Verificando el proyecto…",
          checkArtifact: "Revisando el archivo…",
          check: "Revisando…",
          buildArtifact: "Creando el archivo…",
          push: "Enviando la rama…",
          commit: "Haciendo commit…",
          git: "Trabajando con git…",
          webSearch: "Buscando en la web…",
          research: "Investigando…",
          fetch: "Obteniendo…",
          useBrowser: "Usando el navegador…",
          useTool: "Usando una herramienta…",
          runTools: "Ejecutando herramientas…"
        },
        phrases: {
          chat: {
            p1: "Ordenando ideas…",
            p2: "Pensándolo bien…",
            p3: "Considerando posibilidades…",
            p4: "Dándole vueltas…",
            p5: "Juntando palabras…",
            p6: "Buscando el ángulo adecuado…",
            p7: "Uniendo los puntos…",
            p8: "Redactando una respuesta pensada…",
            p9: "Sopesando perspectivas…",
            p10: "Dejando que las ideas se cocinen…",
            p11: "Explorando esa pregunta…",
            p12: "Dándole vueltas en la cabeza…",
            p13: "Mirándolo desde todos los ángulos…",
            p14: "Elaborando una buena respuesta…",
            p15: "Encajando las piezas…",
            p16: "Preparando algo bonito…",
            p17: "Removiendo la sopa de ideas…",
            p18: "Desenredando ideas…",
            p19: "Rebuscando en lo que sé…",
            p20: "Puliendo la respuesta…",
            p21: "Precalentando el horno de ideas…",
            p22: "Agitando la bola mágica…",
            p23: "Consultando los cristales de la sabiduría…",
            p24: "Encendiendo la vela del pensamiento…",
            p25: "Desempolvando las buenas respuestas…",
            p26: "Abriendo una página nueva…",
            p27: "Afilando el lápiz…",
            p28: "Hojeando notas mentales…",
            p29: "Sintonizando la frecuencia creativa…",
            p30: "El jardín de ideas está floreciendo…",
            p31: "Espera, esta es buena…",
            p32: "Esto me emociona…",
            p33: "Oh, tengo cosas que decir sobre esto…",
            p34: "Esta es interesante…",
            p35: "Déjame pensarlo bien…",
            p36: "Ordenando mi entusiasmo…",
            p37: "Primero, una respiración profunda…",
            p38: "Entrando en modo concentración…",
            p39: "Cargando curiosidad…",
            p40: "La paciencia es una virtud, dicen…",
            p41: "Dejando que salga la respuesta útil…",
            p42: "Buscando la versión más nítida…",
            p43: "Dándole una sacudida suave…",
            p44: "Mirando la idea a contraluz…",
            p45: "Ordenando las piezas con calma…",
            p46: "Buscando la forma que encaje…",
            p47: "Haciendo sitio a los matices…",
            p48: "Eligiendo el camino útil…"
          },
          code: {
            p1: "Inicializando la matriz de contexto…",
            p2: "Calibrando los sensores de sintaxis…",
            p3: "Cargando la toolchain neuronal…",
            p4: "Sincronizando los módulos del runtime…",
            p5: "Compilando buenas vibras…",
            p6: "Analizando el stack trace con sentimiento…",
            p7: "Construyendo una realidad temporal…",
            p8: "Despertando el código fuente con suavidad…",
            p9: "Inyectando cafeína en el runtime…",
            p10: "Domando el grafo de dependencias…",
            p11: "Negociando orden con el caos…",
            p12: "Ordenando tokens con cuidado…",
            p13: "El AST susurra optimizaciones…",
            p14: "La CPU hace estiramientos…",
            p15: "La memoria se prepara…",
            p16: "Entrevistando a las excepciones…",
            p17: "El sistema de build está meditando…",
            p18: "La API responde lento, pero con honestidad…",
            p19: "Los módulos se saludan con educación…",
            p20: "El runtime se pone la ropa de trabajo…",
            p21: "El recolector de basura ordena en silencio…",
            p22: "Los bits debaten sobre arquitectura…",
            p23: "La caché recuerda vagamente…",
            p24: "El optimizador se despierta a regañadientes…",
            p25: "El código está socializando…",
            p26: "Las funciones aprenden a trabajar en equipo…",
            p27: "Cartografiando la jungla de dependencias…",
            p28: "Los imports encuentran su hogar…",
            p29: "Plan de build en revisión moral…",
            p30: "Los tests buscan su propósito…",
            p31: "El pipeline de CI arranca con cautela…",
            p32: "El despliegue se pone el casco…",
            p33: "Producción mira con desconfianza…",
            p34: "Los logs escriben su diario…",
            p35: "Refactorizando la realidad…",
            p36: "Haciendo git blame al universo…",
            p37: "Resolviendo conflictos de merge con el destino…",
            p38: "npm install paciencia…",
            p39: "Haciendo rebase sobre buenas intenciones…",
            p40: "Pasando el linter a tus ideas…",
            p41: "Metiendo la respuesta en un contenedor…",
            p42: "Lanzando hilos de trabajo…",
            p43: "Esperando la promesa de claridad…",
            p44: "Hidratando la caché de respuestas…",
            p45: "Recorriendo posibilidades en recursión…",
            p46: "Desenvolviendo opcionales con cuidado…",
            p47: "Aplicando debounce a las primeras impresiones…",
            p48: "Recargando neuronas en caliente…",
            p49: "Parcheando la coherencia…",
            p50: "Revisando los bordes afilados…",
            p51: "Puliendo la rama áspera…",
            p52: "Dejando respirar al compilador…",
            p53: "Inspeccionando la bisagra diminuta…",
            p54: "Haciendo que el modelo local parezca elegante…"
          },
          creative: {
            p1: "Invocando a la musa…",
            p2: "Mojando la pluma en inspiración…",
            p3: "Las palabras encuentran su ritmo…",
            p4: "Dejando fluir la creatividad…",
            p5: "Tejiendo frases…",
            p6: "Redactando con cuidado…"
          },
          explain: {
            p1: "Buscando la forma más clara de explicarlo…",
            p2: "Tendiendo un puente hacia la intuición…",
            p3: "Simplificando sin perder la magia…",
            p4: "Haciendo amable lo complejo…",
            p5: "Eligiendo la analogía adecuada…",
            p6: "Traduciendo de experto a humano…"
          },
          debug: {
            p1: "Poniéndome el sombrero de detective…",
            p2: "Siguiendo el rastro de migas de pan…",
            p3: "Interrogando al stack trace…",
            p4: "Acotando a los sospechosos…",
            p5: "Reconstruyendo la escena del crimen…",
            p6: "Aislando al culpable…"
          },
          design: {
            p1: "Bocetando en píxeles…",
            p2: "Alineándolo todo con gusto…",
            p3: "Eligiendo el tono perfecto…",
            p4: "Dándole el toque justo…",
            p5: "Equilibrando forma y función…",
            p6: "Afinando los detalles al píxel…",
            p7: "Calmando el ruido visual…",
            p8: "Buscando un ritmo más sereno…",
            p9: "Dejando que la interfaz respire un poco…"
          },
          data: {
            p1: "Haciendo números…",
            p2: "Buscando patrones en el ruido…",
            p3: "Dejando que los datos cuenten su historia…",
            p4: "Tabulando conclusiones…",
            p5: "Pasando la hoja de cálculo mental…",
            p6: "Cruzando las evidencias…"
          },
          plan: {
            p1: "Trazando los planos…",
            p2: "Pensando como arquitecto…",
            p3: "Cartografiando el terreno…",
            p4: "Sopesando compromisos…",
            p5: "Dibujando primero el panorama general…",
            p6: "Poniendo cimientos con cuidado…"
          },
          communication: {
            p1: "Buscando el tono adecuado…",
            p2: "Redactando con diplomacia…",
            p3: "Equilibrando calidez y claridad…",
            p4: "Eligiendo las palabras con cuidado…",
            p5: "Dando con la nota justa…",
            p6: "Redactando con atención…"
          },
          math: {
            p1: "Me llevo una…",
            p2: "Siguiendo la lógica…",
            p3: "Resolviendo paso a paso…",
            p4: "Haciendo cálculos mentales…",
            p5: "Revisando las cuentas dos veces…",
            p6: "Siguiendo el hilo de la demostración…"
          },
          test: {
            p1: "Comprobando la corrección…",
            p2: "Ejecutando la batería de tests mental…",
            p3: "Revisando casos límite…",
            p4: "Verificando suposiciones…",
            p5: "Dando luz verde a la lógica…",
            p6: "Cobertura: pensando…"
          },
          ai: {
            p1: "Pensando en pensar…",
            p2: "Metacognición activada…",
            p3: "Activando capas de abstracción…",
            p4: "Los tokens se alinean con sentido…",
            p5: "Los mecanismos de atención se enfocan…",
            p6: "Inferencia en curso…"
          }
        }
      },
      git: {
        commit: "Commit",
        commitPush: "Commit y push",
        createPr: "Crear PR",
        createDraftPr: "Crear PR en borrador",
        fixCi: "Arreglar la CI",
        viewPr: "Ver PR"
      },
      knowledge: {
        kind: {
          document: "Documentos del proyecto",
          code: "Repositorio",
          folder: "Carpeta"
        },
        notIndexed: "Aún sin indexar",
        counts: "{{files}} · {{passages}}",
        justNow: "hace un momento",
        indexed: "Indexado {{when}}",
        leftover: {
          title: "Carpetas anteriores",
          kind: "Ya no están abiertas",
          detail:
            "Archivos de carpetas que ya no usa ningún chat abierto. Se pueden seguir buscando."
        },
        summary: {
          storage: "Tamaño del índice: {{size}}",
          embedded: "Búsqueda por significado: {{done}} de {{total}} fragmentos",
          embeddedOff: "La búsqueda por significado está desactivada en {{device}}"
        },
        actions: {
          rebuild: "Reconstruir índice",
          clear: "Eliminar índice",
          failed: "No ha funcionado. Inténtalo de nuevo."
        },
        confirm: {
          rebuild: {
            title: "¿Reconstruir el índice?",
            message:
              "Mokun elimina el índice actual y vuelve a leer todas las carpetas. Puede tardar; hasta entonces la búsqueda puede encontrar menos.",
            confirm: "Reconstruir"
          },
          clear: {
            title: "¿Eliminar el índice?",
            message:
              "Mokun elimina todo lo indexado y libera el espacio en disco. La indexación permanece en pausa hasta que la reanudes.",
            confirm: "Eliminar"
          }
        },
        activity: {
          pausedHint: "La indexación permanece en pausa hasta que la reanudes.",
          paused: "La indexación está en pausa",
          indexing: "Indexando…",
          searchable: "{{searchable}} de {{total}} archivos ya se pueden buscar.",
          looking: "Revisando las carpetas…"
        },
        files_one: "{{formatted}} archivo",
        files_many: "{{formatted}} de archivos",
        files_other: "{{formatted}} archivos",
        passages_one: "{{formatted}} fragmento",
        passages_many: "{{formatted}} de fragmentos",
        passages_other: "{{formatted}} fragmentos",
        minutesAgo_one: "hace {{count}} min",
        minutesAgo_many: "hace {{count}} min",
        minutesAgo_other: "hace {{count}} min",
        hoursAgo_one: "hace {{count}} h",
        hoursAgo_many: "hace {{count}} h",
        hoursAgo_other: "hace {{count}} h",
        daysAgo_one: "hace {{count}} día",
        daysAgo_many: "hace {{count}} de días",
        daysAgo_other: "hace {{count}} días"
      },
      mcpStatus: {
        connected: "Conectado",
        disabled: "Desactivado en los ajustes de conectores",
        notConnected: "Sin conexión",
        toolsConnected_one: "{{count}} herramienta · Conectado",
        toolsConnected_many: "{{count}} de herramientas · Conectado",
        toolsConnected_other: "{{count}} herramientas · Conectado",
        toolsNotConnected_one: "{{count}} herramienta · Sin conexión",
        toolsNotConnected_many: "{{count}} de herramientas · Sin conexión",
        toolsNotConnected_other: "{{count}} herramientas · Sin conexión"
      },
      media: {
        noTranscript: "No hay transcripción.",
        missingOn:
          "Esta carpeta se transcribe en segundo plano; la transcripción aparecerá cuando termine.",
        missingOff:
          "Pregunta al agente por esta grabación y Mokun la transcribirá, o activa la transcripción para su carpeta."
      },
      office: {
        twin: "Diseño de Mokun",
        noPreview: "Sin vista previa",
        noPreviewHere: "Aquí no hay vista previa para este archivo.",
        pages_one: "{{count}} página",
        pages_many: "{{count}} de páginas",
        pages_other: "{{count}} páginas"
      },
      officePack: {
        cost: "Descarga de {{download}} · necesita unos {{disk}} en disco",
        unsupported:
          "No hay descarga para {{device}}. Instala LibreOffice tú mismo, por ejemplo desde los orígenes de paquetes de tu sistema, y vuelve a abrir los ajustes.",
        system: "Usa el LibreOffice instalado en {{device}}.",
        downloading: "Descargando… {{percent}} % de {{total}}",
        installed: "Instalado (LibreOffice {{version}}).",
        failed: "La última instalación falló: {{error}}",
        notInstalled: "No instalado."
      },
      permissionRules: {
        source: {
          managed: "Administrado",
          user: "Usuario",
          project: "Proyecto",
          local: "Local",
          claudeImport: "Claude Code",
          session: "Sesión"
        },
        decision: {
          deny: "Denegar",
          ask: "Preguntar",
          allow: "Permitir"
        },
        projectLocal: "Proyecto (local)",
        inSentence: {
          managed: "administrado",
          user: "de usuario",
          project: "del proyecto",
          local: "del proyecto (local)",
          claudeImport: "de Claude Code",
          session: "de sesión"
        },
        allowIgnored:
          "Las reglas de permiso del archivo {{layer}} se ignoran: un proyecto no puede concederse acceso a sí mismo. Añade las reglas de permiso en Usuario."
      },
      pet: {
        idle: "Relajado",
        thinking: "Pensando",
        working: "Trabajando",
        writing: "Escribiendo",
        waiting: "Necesita tu respuesta",
        failed: "Algo salió mal",
        celebrating: "Todo listo",
        sleeping: "Echando una siesta"
      },
      platform: {
        revealWindows: "Mostrar en el Explorador",
        deviceWindows: "este PC",
        revealLinux: "Mostrar en Archivos",
        deviceLinux: "este equipo",
        revealMac: "Mostrar en el Finder",
        deviceMac: "este Mac",
        myDeviceWindows: "mi PC",
        myDeviceLinux: "mi equipo",
        myDeviceMac: "mi Mac"
      },
      queue: {
        afterRun: "Se ejecuta después de la tarea actual",
        steering: "Enviando ya: el agente lo leerá en su siguiente paso",
        unsupported: "Este runtime no puede enviar ya los mensajes en cola",
        steerNow: "Enviar ya: el agente en ejecución lo recibirá en su siguiente paso",
        attachmentsAfterRun: "Los mensajes con adjuntos se ejecutan después de la tarea actual.",
        commandAfterRun: "Los comandos se ejecutan después de la tarea actual.",
        goalAfterRun: "Los mensajes /goal se ejecutan después de la tarea actual.",
        mcpAfterRun: "Los mensajes que añaden conectores se ejecutan después de la tarea actual.",
        notFound: "Ese mensaje ya salió de la cola.",
        failedReason: "No se pudo enviar ya el mensaje: {{reason}}",
        failed: "No se pudo enviar ya el mensaje."
      },
      table: {
        none: "Sin tabla",
        noTable: "Este archivo no contiene ninguna tabla.",
        defaultName: "Tabla",
        footer: "{{rows}} · {{columns}}",
        footerPartial: "{{rows}} · {{columns}} · se muestran las primeras {{shown}}",
        rows_one: "{{count}} fila",
        rows_many: "{{count}} de filas",
        rows_other: "{{count}} filas",
        columns_one: "{{count}} columna",
        columns_many: "{{count}} de columnas",
        columns_other: "{{count}} columnas"
      },
      thinking: {
        level: {
          off: "Desactivado",
          deep: "Profundo",
          on: "Activado",
          low: "Bajo",
          medium: "Medio",
          minimal: "Mínimo",
          auto: "Automático"
        },
        subtitle: {
          auto: "Mokun decide cuándo conviene razonar más a fondo",
          off: "Omite el razonamiento extendido para responder más rápido",
          deep: "Prefiere razonar a fondo antes de responder",
          on: "Mantener el razonamiento activado",
          light: "Razonamiento ligero",
          balanced: "Razonamiento equilibrado",
          provider: "Nivel de razonamiento del proveedor"
        }
      },
      transcription: {
        underMinute: "menos de un minuto",
        minutes: "{{minutes}} min",
        hours: "{{hours}} h",
        hoursMinutes: "{{hours}} h {{minutes}} min",
        summary: "{{files}} · {{duration}}",
        summaryAbout: "{{files}} · unos {{duration}}",
        stateOn: "Se transcriben en segundo plano para que su contenido se pueda buscar.",
        stateUnavailable:
          "No se pueden buscar: {{device}} no tiene reconocimiento de voz ({{reason}}).",
        unavailable: "no disponible",
        stateOff: "Aún no se pueden buscar. Solo se transcriben cuando abres una.",
        lessThanMinute: "menos de un minuto",
        about: "unos {{duration}}",
        confirm:
          "{{summary}}. La transcripción tarda {{time}} en {{device}} y se ejecuta en segundo plano; las grabaciones nuevas de esta carpeta también se transcriben. Las transcripciones se guardan en la caché de Mokun: tu carpeta no cambia. Puedes desactivarlo aquí cuando quieras.",
        recordings_one: "{{count}} grabación",
        recordings_many: "{{count}} de grabaciones",
        recordings_other: "{{count}} grabaciones",
        recordingsMore_one: "{{count}}+ grabación",
        recordingsMore_many: "{{count}}+ de grabaciones",
        recordingsMore_other: "{{count}}+ grabaciones"
      },
      unknownError: "Error desconocido",
      usage: {
        estimatedHint: "Estimado a partir de precios de lista: no lo informa el proveedor",
        estimated: "Estimado",
        estimatedSession: "Estimado (sesión)",
        reported: "Según el proveedor",
        reportedSession: "Según el proveedor (sesión)",
        tokenPair: "{{total}} ({{prompt}} de prompt + {{completion}} de respuesta)",
        incomplete: "Incompleto: algunos turnos no tienen datos de uso del proveedor"
      },
      zoom: {
        fit: "Ajustar"
      },
      setupImport: {
        imported_one: "Se importó {{count}} elemento",
        imported_many: "Se importaron {{count}} de elementos",
        imported_other: "Se importaron {{count}} elementos",
        withUnchanged_one: "{{base}}, {{count}} ya existía",
        withUnchanged_many: "{{base}}, {{count}} ya existían",
        withUnchanged_other: "{{base}}, {{count}} ya existían",
        withFailed_one: "{{base}}. {{count}} falló: {{error}}",
        withFailed_many: "{{base}}. {{count}} fallaron: {{error}}",
        withFailed_other: "{{base}}. {{count}} fallaron: {{error}}"
      }
    }
  },
  fr: {
    cancel: "Annuler",
    ok: "OK",
    about: {
      message: "Version {{version}}\n\nCodage et chat avec une IA locale pour {{os}}."
    },
    update: {
      ready: "Mokun {{version}} est prêt.",
      restart: "Redémarrer",
      dialogTitle: "Mokun {{version}} est prêt",
      whatsNew: "Nouveautés",
      later: "Plus tard",
      upToDate: "Mokun est à jour.",
      downloading: "Téléchargement de Mokun {{version}}…",
      failed: "Impossible de mettre à jour Mokun : {{reason}}"
    },
    launch: {
      chat: "Ouverture de Chat",
      chatDetail: "Préparation des chats enregistrés, des envois et des fichiers.",
      design: "Ouverture du design",
      designDetail: "Préparation des designs, des modèles et des fichiers.",
      codeDetail: "Démarrage du runtime local et préparation de ce projet."
    },
    modal: {
      settings: "Paramètres",
      customize: "Personnaliser"
    },
    ui: {
      closeDialog: "Fermer la boîte de dialogue",
      closeNamed: "Fermer {{label}}",
      closeTab: "Fermer l’onglet",
      default: "Par défaut"
    },
    pickers: {
      openFolder: "Ouvrir un dossier",
      workingFolder: "Choisissez un dossier de travail pour ce chat",
      designCodeProject: "Choisissez le projet de code pour ce design",
      readOnlyFolder: "Choisissez un dossier en lecture seule",
      document: "Choisissez un document",
      skillPackage: "Choisissez un paquet de skill",
      importData: "Importer les données Mokun",
      importSetup: "Importer une configuration Mokun",
      importAssistant: "Choisissez un export d’un autre assistant",
      assistantExportFilter: "Export d’assistant",
      exportSkill: "Exporter le skill",
      exportData: "Exporter les données Mokun",
      exportSetup: "Exporter la configuration Mokun",
      attachFiles: "Joindre des fichiers",
      uploadFile: "Choisissez un fichier à envoyer",
      uploadFiles: "Choisissez les fichiers à envoyer",
      skillFilter: "Paquet de skill",
      backupFilter: "Sauvegarde Mokun",
      setupFilter: "Configuration Mokun"
    },
    errors: {
      saveUnavailable: "Enregistrement indisponible",
      exportFailed: "Échec de l’exportation",
      replyNotSent: "Impossible d’envoyer la réponse.",
      viewNotLoaded: "Impossible de charger la vue.",
      toolCallRefused: "L’appel d’outil a été refusé.",
      noFileSelected: "Aucun fichier sélectionné",
      notConnected: "Non connecté",
      notConnectedRuntime: "Non connecté à un runtime",
      modelChange: "Échec du changement de modèle",
      attachmentsUploading: "Les pièces jointes sont encore en cours d’envoi",
      runtimeNotConnected: "Le runtime n’est pas connecté",
      filePicker: "Sélecteur de fichiers",
      filePickerUnavailable: "Sélecteur de fichiers indisponible",
      attachmentExpired: "Pièce jointe expirée",
      messageNotSent: "Impossible d’envoyer le message.",
      requestFailed: "La requête a échoué.",
      methodFailed: "Échec de {{method}}",
      promote: "Échec de l’ajout à la bibliothèque",
      remove: "Échec du retrait",
      noResponse: "Aucune réponse",
      taskStart: "Impossible de démarrer la tâche",
      taskRead: "Impossible de lire la tâche",
      kill: "Impossible d’arrêter",
      loadMemories: "Impossible de charger les souvenirs",
      clear: "Échec de l’effacement",
      loadSkills: "Impossible de charger les skills",
      listSkillFiles: "Impossible de lister les fichiers du skill",
      readSkillFile: "Impossible de lire le fichier du skill",
      search: "La recherche a échoué",
      loadProviders: "Impossible de charger les fournisseurs",
      loadMcpServers: "Impossible de charger les connecteurs",
      testServer: "Impossible de tester le connecteur",
      loadConnectors: "Impossible de charger les connecteurs",
      attach: "Échec de l’ajout",
      loadHooks: "Impossible de charger les hooks du projet",
      saveHooks: "Impossible d’enregistrer les hooks du projet",
      approveHooks: "Impossible d’approuver les hooks importés",
      loadPermissionRules: "Impossible de charger les règles d’autorisation",
      updatePermissionRules: "Impossible de mettre à jour les règles d’autorisation",
      loadSkillHookApprovals: "Impossible de charger les approbations des hooks de skills",
      revokeSkillHookApproval: "Impossible de révoquer l’approbation du hook du skill",
      actionNotStarted: "Impossible de lancer l’action.",
      taskNotStarted: "Impossible de démarrer la tâche.",
      suggestionNotDismissed: "Impossible d’ignorer la suggestion.",
      navigation: "La navigation a échoué.",
      elementSelection: "La sélection d’éléments n’est pas disponible.",
      pageAnswer: "La page n’a pas accepté la réponse.",
      uploadsNeedDesktop: "Les envois nécessitent l’application de bureau.",
      upload: "L’envoi a échoué.",
      listFiles: "Impossible de lister les fichiers",
      readFile: "Impossible de lire le fichier",
      save: "Échec de l’enregistrement",
      fileOperation: "L’opération sur le fichier a échoué"
    },
    design: {
      commentNotSaved: "Impossible d’enregistrer le commentaire.",
      defaultName: "Design",
      notImported: "« {{name}} » n’a pas été importé.",
      notImportedReason: "« {{name}} » n’a pas été importé : {{reason}}",
      systemNotRemoved: "Le système de design n’a pas été retiré.",
      systemNotRenamed: "Le système de design n’a pas été renommé.",
      notCreated: "Impossible de créer le design.",
      notSentWithBrief: "Non envoyé avec le brief : {{files}}",
      noPageShown: "Aucune page n’est affichée.",
      changeNotSaved: "Impossible d’enregistrer la modification.",
      handoffFailed: "Impossible de préparer les fichiers pour l’application.",
      markupNoPicture: "L’aperçu n’a pas encore d’image à annoter.",
      markupFailed: "Impossible de créer l’image annotée.",
      addedToSystems: "« {{title}} » fait partie de vos systèmes de design.",
      failure: "{{failure}}.",
      failureReason: "{{failure}} : {{reason}}",
      notRenamed: "Impossible de renommer le design",
      notDuplicated: "Impossible de dupliquer le design",
      notDeleted: "Impossible de supprimer le design",
      notSwitched: "Impossible de changer de design",
      starNotRemoved: "Impossible de retirer le design des favoris",
      notStarred: "Impossible d’ajouter le design aux favoris",
      notRepositoryHint:
        "« {{url}} » n’est pas un lien de dépôt. Collez son adresse, par exemple https://github.com/owner/repo.",
      sourcesNeedDesktop: "Les sources de design nécessitent l’application de bureau.",
      sourcesNotRead: "Les sources n’ont pas été lues.",
      runtimeOlder:
        "Ce runtime est plus ancien que l’application. Choisissez de nouveau les dossiers et fichiers, puis continuez.",
      systemNotCreated: "Le système de design n’a pas été créé.",
      pickAgain: "{{reason}} Choisissez de nouveau les dossiers et fichiers.",
      notRepository: "« {{url}} » n’est pas un lien de dépôt.",
      cannotFetchRepos: "Ce runtime ne peut pas encore récupérer de dépôts.",
      repositoryNotRead: "Le dépôt n’a pas été lu.",
      noReferences: "Le chat ne peut pas recevoir de références ici.",
      olderVersion: "Revenez d’abord à la version actuelle",
      pickRefusedShadow:
        "Cet élément ne peut pas être modifié ici : il se trouve dans un composant.",
      pickRefusedFrame:
        "Cet élément ne peut pas être modifié ici : il se trouve dans un cadre intégré.",
      saved: {
        pdf: "PDF enregistré sous « {{name}} ».",
        image: "Image enregistrée sous « {{name}} ».",
        html: "Fichier HTML enregistré sous « {{name}} ».",
        zip: "ZIP enregistré sous « {{name}} ».",
        pptx: "PowerPoint enregistré sous « {{name}} ».",
        gif: "GIF enregistré sous « {{name}} ».",
        video: "Vidéo enregistrée sous « {{name}} »."
      }
    },
    domain: {
      approval: {
        ask: {
          label: "Demander avant de modifier",
          help: "Demander avant chaque modification de fichier et chaque commande"
        },
        acceptEdits: {
          label: "Accepter les modifications",
          help: "Les modifications de fichiers s’appliquent ; les commandes et suppressions demandent toujours"
        },
        fullAuto: {
          label: "Entièrement automatique",
          help: "S’exécute sans demander ; les commandes signalées ou hors du bac à sable demandent toujours"
        },
        plan: {
          label: "Plan",
          help: "Lecture seule : l’agent examine et répond par un plan"
        }
      },
      artifactKind: {
        image: "Image",
        text: "Texte",
        code: "Code",
        spreadsheet: "Feuille de calcul",
        presentation: "Présentation",
        document: "Document",
        archive: "Archive",
        audio: "Audio",
        video: "Vidéo",
        data: "Données",
        folder: "Dossier",
        unknown: "Fichier",
        sizeUnknown: "Inconnue",
        bytes_one: "{{count}} octet",
        bytes_many: "{{count}} d’octets",
        bytes_other: "{{count}} octets"
      },
      artifacts: {
        userUpload: "Fichier envoyé",
        generatedFile: "Fichier généré",
        sessionDeliverables: "Livrables de la session",
        projectLibrary: "Bibliothèque du projet"
      },
      attachments: {
        uploadFailed: "Échec de l’envoi",
        pastedFile: "Fichier collé",
        tooLarge: "{{size}} dépasse la limite d’envoi de {{limit}}",
        nativeUnavailable: "Les pièces jointes natives ne sont pas disponibles",
        expired: "Pièce jointe expirée"
      },
      attention: {
        needsYou: "Mokun a besoin de vous",
        permission: "Autorisation",
        waitingAnswer: "En attente de votre réponse",
        backgroundChat: "Un chat en arrière-plan",
        chatNeedsApproval: "{{chat}} a besoin d’une approbation",
        chatWaitingAnswer: "{{chat}} attend votre réponse",
        responseReady: "Réponse prête.",
        stoppedEarly: "Arrêté avant la fin — ouvrez le chat pour continuer.",
        runFailed: "L’exécution a échoué."
      },
      browser: {
        newTab: "Nouvel onglet",
        agentAction: "Agent : {{label}}"
      },
      chat: {
        sendRejected: "Envoi refusé"
      },
      commands: {
        skill: "Skill",
        create: "Créer",
        analyze: "Analyser",
        code: "Code",
        other: "Autres"
      },
      connection: {
        ready: "Connecté",
        connecting: "Connexion…",
        reconnecting: "Reconnexion…",
        failed: "Impossible de joindre le runtime",
        incompatible: "La version du runtime ne correspond pas",
        stopped: "Runtime arrêté",
        none: "Non connecté",
        slowTitle: "Connexion au runtime toujours en cours",
        opening: "Ouverture de {{name}}…",
        detail: {
          slow: "Le runtime n’a pas encore répondu. Réessayez pour établir une nouvelle connexion.",
          failed:
            "La connexion au runtime Mokun a échoué. Réessayez, ou redémarrez Mokun si l’échec persiste.",
          incompatible:
            "L’application et le runtime ont des versions différentes, qui doivent correspondre. Mettez à jour ou réinstallez Mokun pour qu’ils aient la même version, puis réessayez.",
          stopped:
            "Ce chat ne peut pas continuer tant que le runtime n’est pas relancé. Réessayez pour vous connecter."
        }
      },
      cookies: {
        noResult: "Le runtime n’a renvoyé aucun résultat.",
        unavailable: "Les connexions du navigateur ne sont pas disponibles."
      },
      designExport: {
        recording: "Enregistrement… {{elapsed}} s",
        recordingOf: "Enregistrement… {{elapsed}} / {{duration}} s",
        encodingGif: "Encodage du GIF…",
        encodingVideo: "Encodage de la vidéo…"
      },
      designSystems: {
        yours: "Les vôtres",
        style: "Style"
      },
      diff: {
        withUndone: "{{base}} · {{undone}}",
        filesChanged_one: "{{count}} fichier modifié",
        filesChanged_many: "{{count}} de fichiers modifiés",
        filesChanged_other: "{{count}} fichiers modifiés",
        undone_one: "{{count}} annulé",
        undone_many: "{{count}} annulés",
        undone_other: "{{count}} annulés"
      },
      export: {
        tool: "Outil",
        you: "Vous",
        exportedFrom: "Exporté depuis Mokun — {{date}}"
      },
      fileChange: {
        noEarlier: "Aucune version antérieure.",
        comparedAsText: "comparé comme texte",
        cutShort: "diff tronqué"
      },
      folderIndexPlan: {
        title: "Indexer « {{folder}} » ?",
        intro:
          "Mokun lit les fichiers une seule fois pour que vous puissiez les rechercher et les interroger, puis garde l’index à jour.",
        measuring: "Mesure du dossier…",
        unavailable:
          "Le dossier n’a pas pu être mesuré. Vous pouvez quand même l’ajouter ; Mokun l’indexe en arrière-plan.",
        empty: "Aucun fichier à indexer pour le moment.",
        filesSize: "{{files}} · {{size}}",
        duration: "Durée estimée : {{duration}}",
        indexSize: "Taille estimée de l’index : {{size}}",
        cloudOnly_one: "{{formatted}} fichier n’existe que dans le cloud et n’est pas téléchargé.",
        cloudOnly_many:
          "{{formatted}} de fichiers n’existent que dans le cloud et ne sont pas téléchargés.",
        cloudOnly_other:
          "{{formatted}} fichiers n’existent que dans le cloud et ne sont pas téléchargés.",
        cloudFolder:
          "Ce dossier est synchronisé depuis le cloud. Seuls les fichiers déjà présents sur cet appareil sont indexés.",
        limit: "Seuls les {{max}} premiers fichiers sont indexés.",
        alreadyIndexed_one: "{{formatted}} fichier est déjà dans l’index.",
        alreadyIndexed_many: "{{formatted}} de fichiers sont déjà dans l’index.",
        alreadyIndexed_other: "{{formatted}} fichiers sont déjà dans l’index.",
        confirm: "Ajouter et indexer"
      },
      folderIndex: {
        status: {
          ready: "Index prêt",
          paused: "En pause"
        },
        eta: {
          seconds: "environ {{seconds}} s restantes",
          minutes: "environ {{minutes}} min restantes",
          hours: "environ {{hours}} h restantes",
          hoursMinutes: "environ {{hours}} h {{minutes}} min restantes"
        },
        duration: {
          seconds: "{{seconds}} s",
          minutesSeconds: "{{minutes}} min {{seconds}} s",
          withStart: "{{work}} + {{start}} de démarrage",
          startOnly: "{{start}} de démarrage"
        },
        why: {
          tail: "Rien ne quitte votre {{device}}. Vous pouvez déjà poser vos questions — les fichiers concernés sont préparés en priorité.",
          withTail: "{{reason}} {{tail}}",
          manyFiles:
            "Le dossier contient {{files}} fichiers ; chacun est lu une fois puis tenu à jour.",
          ocr_one:
            "{{files}} PDF est une image numérisée ({{pages}} pages pour l’instant). Mokun lit le texte de chaque page, environ {{perPage}} s par page.",
          ocr_many:
            "{{files}} PDF sont des images numérisées ({{pages}} pages pour l’instant). Mokun lit le texte de chaque page, environ {{perPage}} s par page.",
          ocr_other:
            "{{files}} PDF sont des images numérisées ({{pages}} pages pour l’instant). Mokun lit le texte de chaque page, environ {{perPage}} s par page.",
          largeFiles_one:
            "{{files}} fichier volumineux ({{mb}} Mo au total) prend plus de temps à lire.",
          largeFiles_many:
            "{{files}} de fichiers volumineux ({{mb}} Mo au total) prennent plus de temps à lire.",
          largeFiles_other:
            "{{files}} fichiers volumineux ({{mb}} Mo au total) prennent plus de temps à lire."
        },
        of: "{{searchable}} fichiers sur {{total}}",
        title: {
          ready: "{{folder}} est prêt",
          paused: "La préparation de {{folder}} est en pause",
          error: "{{folder}} n’a pas pu être entièrement préparé",
          preparing: "Préparation de {{folder}}"
        },
        subtitle: {
          alreadySearchable: "{{of}} sont déjà indexés.",
          searchable: "{{of}} sont indexés.",
          notPrepared: "Pas encore préparé.",
          looking: "Parcours du dossier…",
          allSearchable_one: "{{total}} fichier est indexé.",
          allSearchable_many: "Les {{total}} de fichiers sont indexés.",
          allSearchable_other: "Les {{total}} fichiers sont indexés."
        },
        stage: {
          scanning: "Recherche de fichiers",
          extracting: "Lecture du contenu",
          ocr: "Lecture des scans",
          embedding: "Compréhension du contenu"
        },
        count: {
          of: "{{done}} sur {{total}}",
          files_one: "{{formatted}} fichier",
          files_many: "{{formatted}} de fichiers",
          files_other: "{{formatted}} fichiers",
          pages_one: "{{formatted}} page",
          pages_many: "{{formatted}} de pages",
          pages_other: "{{formatted}} pages"
        },
        a11y: {
          percent: "{{folder}} : {{percent}} % indexé",
          ready: "{{folder}} : tous les fichiers sont indexés",
          paused: "{{folder}} : indexation en pause",
          errors_one: "{{folder}} : {{count}} fichier n’a pas pu être lu",
          errors_many: "{{folder}} : {{count}} de fichiers n’ont pas pu être lus",
          errors_other: "{{folder}} : {{count}} fichiers n’ont pas pu être lus"
        }
      },
      generation: {
        status: {
          compacting: "Compactage du contexte…",
          waitingProvider: "En attente du fournisseur…",
          prefill: "Prefill {{percent}} %",
          awaitingPermission: "En attente de votre approbation…",
          awaitingInput: "En attente de votre réponse…",
          failed: "Échec de la génération",
          failure: {
            modelUnloaded: {
              title: "Modèle déchargé",
              detail: "Chargez le modèle sélectionné chez le fournisseur, puis continuez."
            },
            outOfCredits: {
              title: "Crédits épuisés",
              detail:
                "Le fournisseur sélectionné n’a plus de solde de tokens. Rechargez le compte, puis continuez."
            },
            rateLimited: {
              title: "Limite de débit atteinte",
              detail:
                "Le fournisseur limite temporairement les requêtes. Patientez un instant, puis continuez."
            }
          },
          stopped: "Arrêté"
        },
        tool: {
          driveBrowser: "Pilotage du navigateur…",
          readCode: "Lecture du code…",
          read: "Lecture…",
          searchFiles: "Parcours des fichiers…",
          writeCode: "Écriture du code…",
          write: "Écriture…",
          editCode: "Modification du code…",
          edit: "Modification…",
          verify: "Vérification du projet…",
          checkArtifact: "Vérification du fichier…",
          check: "Vérification…",
          buildArtifact: "Création du fichier…",
          push: "Push de la branche…",
          commit: "Commit en cours…",
          git: "Travail avec git…",
          webSearch: "Recherche sur le web…",
          research: "Recherche en cours…",
          fetch: "Récupération…",
          useBrowser: "Utilisation du navigateur…",
          useTool: "Utilisation d’un outil…",
          runTools: "Exécution des outils…"
        },
        phrases: {
          chat: {
            p1: "Je rassemble mes idées…",
            p2: "J’y réfléchis sérieusement…",
            p3: "J’examine les possibilités…",
            p4: "Je retourne la question…",
            p5: "J’assemble les mots…",
            p6: "Je cherche le bon angle…",
            p7: "Je relie les points…",
            p8: "Je compose une réponse réfléchie…",
            p9: "Je pèse les points de vue…",
            p10: "Je laisse mijoter les idées…",
            p11: "J’explore cette question…",
            p12: "Je tourne et retourne tout ça…",
            p13: "J’examine la question sous tous les angles…",
            p14: "Je peaufine une bonne réponse…",
            p15: "J’assemble les pièces…",
            p16: "Je prépare quelque chose de bien…",
            p17: "Je remue la soupe d’idées…",
            p18: "Je démêle les idées…",
            p19: "Je fouille dans mes connaissances…",
            p20: "Je peaufine la réponse…",
            p21: "Je préchauffe le four à idées…",
            p22: "Je secoue la boule magique…",
            p23: "Je consulte les cristaux de la sagesse…",
            p24: "J’allume la bougie de la réflexion…",
            p25: "Je dépoussière les bonnes réponses…",
            p26: "J’ouvre une page blanche…",
            p27: "Je taille mon crayon…",
            p28: "Je feuillette mes notes mentales…",
            p29: "Je règle la fréquence créative…",
            p30: "Le jardin des idées fleurit…",
            p31: "Attendez, celle-là est bonne…",
            p32: "Ça m’enthousiasme…",
            p33: "Oh, j’ai des choses à dire là-dessus…",
            p34: "Voilà une question intéressante…",
            p35: "Laissez-moi y réfléchir correctement…",
            p36: "J’organise mon enthousiasme…",
            p37: "D’abord, une grande inspiration…",
            p38: "Je passe en mode concentration…",
            p39: "Chargement de la curiosité…",
            p40: "La patience est une vertu, paraît-il…",
            p41: "Je laisse émerger la réponse utile…",
            p42: "Je cherche la version la plus nette…",
            p43: "Je secoue ça doucement…",
            p44: "J’examine l’idée à la lumière…",
            p45: "J’arrange les pièces en silence…",
            p46: "Je cherche la forme qui tombe juste…",
            p47: "Je fais de la place pour les nuances…",
            p48: "Je choisis le chemin le plus utile…"
          },
          code: {
            p1: "Initialisation de la matrice de contexte…",
            p2: "Calibrage des capteurs de syntaxe…",
            p3: "Chargement de la toolchain neuronale…",
            p4: "Synchronisation des modules du runtime…",
            p5: "Compilation de bonnes ondes…",
            p6: "Analyse émotionnelle de la stack trace…",
            p7: "Construction d’une réalité temporaire…",
            p8: "Je réveille doucement le code source…",
            p9: "Injection de caféine dans le runtime…",
            p10: "Domptage du graphe de dépendances…",
            p11: "Négociation de l’ordre avec le chaos…",
            p12: "Tri attentionné des tokens…",
            p13: "L’AST murmure des optimisations…",
            p14: "Le CPU s’échauffe…",
            p15: "La mémoire se prépare…",
            p16: "Interrogatoire des exceptions…",
            p17: "Le système de build médite…",
            p18: "L’API répond lentement mais honnêtement…",
            p19: "Les modules se saluent poliment…",
            p20: "Le runtime enfile sa tenue de travail…",
            p21: "Le ramasse-miettes range en silence…",
            p22: "Les bits débattent d’architecture…",
            p23: "Le cache se souvient vaguement…",
            p24: "L’optimiseur se réveille à contrecœur…",
            p25: "Le code se socialise…",
            p26: "Les fonctions apprennent le travail d’équipe…",
            p27: "Cartographie de la jungle des dépendances…",
            p28: "Les imports trouvent un foyer…",
            p29: "Plan de build en examen de conscience…",
            p30: "Les tests cherchent un sens à leur vie…",
            p31: "Le pipeline CI démarre prudemment…",
            p32: "Le déploiement enfile son casque…",
            p33: "La prod a l’air soupçonneuse…",
            p34: "Les logs écrivent leur journal intime…",
            p35: "Refactorisation de la réalité…",
            p36: "git blame sur l’univers…",
            p37: "Résolution des conflits de merge avec le destin…",
            p38: "npm install patience…",
            p39: "Rebase sur de bonnes intentions…",
            p40: "Lint de vos pensées…",
            p41: "Mise en conteneur de la réponse…",
            p42: "Lancement des threads de travail…",
            p43: "En attente de la promesse de clarté…",
            p44: "J’hydrate le cache des réponses…",
            p45: "Récursion à travers les possibles…",
            p46: "Déballage prudent des optionnels…",
            p47: "Debounce des premières impressions…",
            p48: "Rechargement à chaud des neurones…",
            p49: "Patch de la cohérence…",
            p50: "Vérification des angles vifs…",
            p51: "Lissage de la branche rugueuse…",
            p52: "On laisse respirer le compilateur…",
            p53: "Inspection de la minuscule charnière…",
            p54: "Le modèle local se fait beau…"
          },
          creative: {
            p1: "J’invoque la muse…",
            p2: "Je trempe ma plume dans l’inspiration…",
            p3: "Les mots trouvent leur rythme…",
            p4: "Je laisse couler la créativité…",
            p5: "Je tisse les phrases…",
            p6: "Je rédige avec soin…"
          },
          explain: {
            p1: "Je cherche la façon la plus claire d’expliquer…",
            p2: "Je construis un pont vers l’intuition…",
            p3: "Je simplifie sans perdre la magie…",
            p4: "Je rends le complexe accessible…",
            p5: "Je choisis la bonne analogie…",
            p6: "Je traduis de l’expert vers l’humain…"
          },
          debug: {
            p1: "J’enfile ma casquette de détective…",
            p2: "Je suis la piste des miettes de pain…",
            p3: "J’interroge la stack trace…",
            p4: "Je réduis la liste des suspects…",
            p5: "Je reconstitue la scène du crime…",
            p6: "J’isole le fauteur de troubles…"
          },
          design: {
            p1: "Je dessine en pixels…",
            p2: "J’aligne tout joliment…",
            p3: "Je choisis la teinte parfaite…",
            p4: "Jusqu’à ce que ça sonne juste…",
            p5: "J’équilibre la forme et la fonction…",
            p6: "Je soigne les détails au pixel près…",
            p7: "J’apaise le bruit visuel…",
            p8: "Je cherche un rythme plus apaisé…",
            p9: "Je laisse l’interface souffler un peu…"
          },
          data: {
            p1: "Je fais parler les chiffres…",
            p2: "Je cherche des motifs dans le bruit…",
            p3: "Je laisse les données raconter leur histoire…",
            p4: "Je mets les enseignements en tableau…",
            p5: "Je fais tourner le tableur mental…",
            p6: "Je recoupe les indices…"
          },
          plan: {
            p1: "J’esquisse le plan…",
            p2: "Je pense en architecte…",
            p3: "Je cartographie le terrain…",
            p4: "Je pèse les compromis…",
            p5: "Je dessine d’abord la vue d’ensemble…",
            p6: "Je pose les fondations avec soin…"
          },
          communication: {
            p1: "Je cherche le ton juste…",
            p2: "Je rédige avec diplomatie…",
            p3: "J’équilibre chaleur et clarté…",
            p4: "Je choisis mes mots avec soin…",
            p5: "Je trouve la note juste…",
            p6: "Je compose avec attention…"
          },
          math: {
            p1: "Je pose la retenue…",
            p2: "Je déroule la logique…",
            p3: "Je résous étape par étape…",
            p4: "Je calcule de tête…",
            p5: "Je vérifie les calculs deux fois…",
            p6: "Je suis la piste de la preuve…"
          },
          test: {
            p1: "Je vérifie l’exactitude…",
            p2: "Je lance la suite de tests mentale…",
            p3: "Je vérifie les cas limites…",
            p4: "Je valide les hypothèses…",
            p5: "Je donne le feu vert à la logique…",
            p6: "Couverture : en réflexion…"
          },
          ai: {
            p1: "Je réfléchis à la réflexion…",
            p2: "Métacognition activée…",
            p3: "Activation des couches d’abstraction…",
            p4: "Les tokens s’alignent avec sens…",
            p5: "Les mécanismes d’attention se concentrent…",
            p6: "Inférence en cours…"
          }
        }
      },
      git: {
        commit: "Commit",
        commitPush: "Commit et push",
        createPr: "Créer une PR",
        createDraftPr: "Créer une PR brouillon",
        fixCi: "Réparer la CI",
        viewPr: "Voir la PR"
      },
      knowledge: {
        kind: {
          document: "Documents du projet",
          code: "Dépôt",
          folder: "Dossier"
        },
        notIndexed: "Pas encore indexé",
        counts: "{{files}} · {{passages}}",
        justNow: "à l’instant",
        indexed: "Indexé {{when}}",
        leftover: {
          title: "Dossiers précédents",
          kind: "Plus ouverts",
          detail:
            "Fichiers de dossiers qu’aucun chat ouvert n’utilise plus. Ils restent disponibles dans la recherche."
        },
        summary: {
          storage: "Taille de l’index : {{size}}",
          embedded: "Recherche par le sens : {{done}} sur {{total}} passages",
          embeddedOff: "La recherche par le sens est désactivée sur {{device}}"
        },
        actions: {
          rebuild: "Reconstruire l’index",
          clear: "Supprimer l’index",
          failed: "Cela n’a pas fonctionné. Réessayez."
        },
        confirm: {
          rebuild: {
            title: "Reconstruire l’index ?",
            message:
              "Mokun supprime l’index actuel et relit tous les dossiers. Cela peut prendre du temps ; d’ici là, la recherche peut trouver moins de résultats.",
            confirm: "Reconstruire"
          },
          clear: {
            title: "Supprimer l’index ?",
            message:
              "Mokun supprime tout ce qui a été indexé et libère l’espace disque. L’indexation reste en pause jusqu’à ce que vous la repreniez.",
            confirm: "Supprimer"
          }
        },
        activity: {
          pausedHint: "L’indexation reste en pause jusqu’à ce que vous la repreniez.",
          paused: "L’indexation est en pause",
          indexing: "Indexation…",
          searchable: "{{searchable}} sur {{total}} fichiers sont déjà indexés.",
          looking: "Parcours des dossiers…"
        },
        files_one: "{{formatted}} fichier",
        files_many: "{{formatted}} de fichiers",
        files_other: "{{formatted}} fichiers",
        passages_one: "{{formatted}} passage",
        passages_many: "{{formatted}} passages",
        passages_other: "{{formatted}} passages",
        minutesAgo_one: "il y a {{count}} min",
        minutesAgo_many: "il y a {{count}} min",
        minutesAgo_other: "il y a {{count}} min",
        hoursAgo_one: "il y a {{count}} h",
        hoursAgo_many: "il y a {{count}} h",
        hoursAgo_other: "il y a {{count}} h",
        daysAgo_one: "il y a {{count}} jour",
        daysAgo_many: "il y a {{count}} de jours",
        daysAgo_other: "il y a {{count}} jours"
      },
      mcpStatus: {
        connected: "Connecté",
        disabled: "Désactivé dans les paramètres des connecteurs",
        notConnected: "Non connecté",
        toolsConnected_one: "{{count}} outil · Connecté",
        toolsConnected_many: "{{count}} d’outils · Connecté",
        toolsConnected_other: "{{count}} outils · Connecté",
        toolsNotConnected_one: "{{count}} outil · Non connecté",
        toolsNotConnected_many: "{{count}} d’outils · Non connecté",
        toolsNotConnected_other: "{{count}} outils · Non connecté"
      },
      media: {
        noTranscript: "Aucune transcription.",
        missingOn:
          "Ce dossier est transcrit en arrière-plan ; la transcription apparaîtra une fois terminée.",
        missingOff:
          "Interrogez l’agent sur cet enregistrement et Mokun le transcrira, ou activez la transcription pour son dossier."
      },
      office: {
        twin: "Mise en page Mokun",
        noPreview: "Aucun aperçu",
        noPreviewHere: "Aucun aperçu disponible ici pour ce fichier.",
        pages_one: "{{count}} page",
        pages_many: "{{count}} de pages",
        pages_other: "{{count}} pages"
      },
      officePack: {
        cost: "Téléchargement de {{download}} · nécessite environ {{disk}} sur le disque",
        unsupported:
          "Aucun téléchargement pour {{device}}. Installez LibreOffice vous-même, par exemple depuis les sources de paquets de votre système, puis rouvrez les réglages.",
        system: "Utilise le LibreOffice installé sur {{device}}.",
        downloading: "Téléchargement… {{percent}} % de {{total}}",
        installed: "Installé (LibreOffice {{version}}).",
        failed: "La dernière installation a échoué : {{error}}",
        notInstalled: "Non installé."
      },
      permissionRules: {
        source: {
          managed: "Géré",
          user: "Utilisateur",
          project: "Projet",
          local: "Local",
          claudeImport: "Claude Code",
          session: "Session"
        },
        decision: {
          deny: "Refuser",
          ask: "Confirmer",
          allow: "Autoriser"
        },
        projectLocal: "Projet (local)",
        inSentence: {
          managed: "géré",
          user: "utilisateur",
          project: "de projet",
          local: "de projet (local)",
          claudeImport: "Claude Code",
          session: "de session"
        },
        allowIgnored:
          "Les règles d’autorisation du fichier {{layer}} sont ignorées — un projet ne peut pas s’accorder lui-même l’accès. Ajoutez plutôt les règles d’autorisation dans Utilisateur."
      },
      pet: {
        idle: "Détendu",
        thinking: "Réfléchit",
        working: "Travaille",
        writing: "Écrit",
        waiting: "Attend votre réponse",
        failed: "Un problème est survenu",
        celebrating: "Tout est fait",
        sleeping: "Fait la sieste"
      },
      platform: {
        revealWindows: "Afficher dans l’Explorateur",
        deviceWindows: "ce PC",
        revealLinux: "Afficher dans Fichiers",
        deviceLinux: "cet ordinateur",
        revealMac: "Afficher dans le Finder",
        deviceMac: "ce Mac",
        myDeviceWindows: "mon PC",
        myDeviceLinux: "mon ordinateur",
        myDeviceMac: "mon Mac"
      },
      queue: {
        afterRun: "S’exécute après la tâche en cours",
        steering: "Envoi immédiat — l’agent le lira à sa prochaine étape",
        unsupported: "Ce runtime ne peut pas envoyer maintenant les messages en file d’attente",
        steerNow: "Envoyer maintenant — transmettre ceci à l’agent en cours dès sa prochaine étape",
        attachmentsAfterRun:
          "Les messages avec pièces jointes s’exécutent après la tâche en cours.",
        commandAfterRun: "Les commandes s’exécutent après la tâche en cours.",
        goalAfterRun: "Les messages /goal s’exécutent après la tâche en cours.",
        mcpAfterRun:
          "Les messages qui ajoutent des connecteurs s’exécutent après la tâche en cours.",
        notFound: "Ce message a déjà quitté la file d’attente.",
        failedReason: "Impossible d’envoyer maintenant : {{reason}}",
        failed: "Impossible d’envoyer le message maintenant."
      },
      table: {
        none: "Aucun tableau",
        noTable: "Ce fichier ne contient aucun tableau.",
        defaultName: "Tableau",
        footer: "{{rows}} · {{columns}}",
        footerPartial: "{{rows}} · {{columns}} · {{shown}} premières affichées",
        rows_one: "{{count}} ligne",
        rows_many: "{{count}} de lignes",
        rows_other: "{{count}} lignes",
        columns_one: "{{count}} colonne",
        columns_many: "{{count}} de colonnes",
        columns_other: "{{count}} colonnes"
      },
      thinking: {
        level: {
          off: "Désactivée",
          deep: "Approfondie",
          on: "Activée",
          low: "Faible",
          medium: "Moyenne",
          minimal: "Minimale",
          auto: "Auto"
        },
        subtitle: {
          auto: "Mokun décide quand une réflexion plus poussée est utile",
          off: "Ignorer la réflexion approfondie pour des réponses plus rapides",
          deep: "Privilégier une réflexion approfondie avant de répondre",
          on: "Garder la réflexion activée",
          light: "Réflexion légère",
          balanced: "Réflexion équilibrée",
          provider: "Niveau de réflexion du fournisseur"
        }
      },
      transcription: {
        underMinute: "moins d’une minute",
        minutes: "{{minutes}} min",
        hours: "{{hours}} h",
        hoursMinutes: "{{hours}} h {{minutes}} min",
        summary: "{{files}} · {{duration}}",
        summaryAbout: "{{files}} · environ {{duration}}",
        stateOn:
          "Transcrits en arrière-plan pour que leur contenu soit disponible dans la recherche.",
        stateUnavailable: "Non indexés — {{device}} n’a pas de reconnaissance vocale ({{reason}}).",
        unavailable: "indisponible",
        stateOff: "Pas encore indexés. Ils ne sont transcrits que lorsque vous en ouvrez un.",
        lessThanMinute: "moins d’une minute",
        about: "environ {{duration}}",
        confirm:
          "{{summary}}. La transcription prend {{time}} sur {{device}} et s’exécute en arrière-plan ; les nouveaux enregistrements de ce dossier sont aussi transcrits. Les transcriptions sont conservées dans le cache de Mokun — votre dossier n’est pas modifié. Vous pouvez désactiver cette option ici à tout moment.",
        recordings_one: "{{count}} enregistrement",
        recordings_many: "{{count}} d’enregistrements",
        recordings_other: "{{count}} enregistrements",
        recordingsMore_one: "{{count}}+ enregistrement",
        recordingsMore_many: "{{count}}+ d’enregistrements",
        recordingsMore_other: "{{count}}+ enregistrements"
      },
      unknownError: "Erreur inconnue",
      usage: {
        estimatedHint: "Estimé à partir des prix catalogue — non communiqué par le fournisseur",
        estimated: "Estimé",
        estimatedSession: "Estimé (session)",
        reported: "Communiqué par le fournisseur",
        reportedSession: "Communiqué par le fournisseur (session)",
        tokenPair: "{{total}} ({{prompt}} de prompt + {{completion}} de réponse)",
        incomplete: "Incomplet — certains tours n’ont pas de données d’utilisation du fournisseur"
      },
      zoom: {
        fit: "Ajuster"
      },
      setupImport: {
        imported_one: "{{count}} élément importé",
        imported_many: "{{count}} d’éléments importés",
        imported_other: "{{count}} éléments importés",
        withUnchanged_one: "{{base}}, {{count}} déjà présent",
        withUnchanged_many: "{{base}}, {{count}} déjà présents",
        withUnchanged_other: "{{base}}, {{count}} déjà présents",
        withFailed_one: "{{base}}. {{count}} échec — {{error}}",
        withFailed_many: "{{base}}. {{count}} d’échecs — {{error}}",
        withFailed_other: "{{base}}. {{count}} échecs — {{error}}"
      }
    }
  },
  "zh-Hans": {
    cancel: "取消",
    ok: "确定",
    about: {
      message: "版本 {{version}}\n\n适用于 {{os}} 的本地 AI 编程与聊天。"
    },
    update: {
      ready: "Mokun {{version}} 已准备就绪。",
      restart: "重新启动",
      dialogTitle: "Mokun {{version}} 已准备就绪",
      whatsNew: "新功能",
      later: "稍后",
      upToDate: "Mokun 已是最新版本。",
      downloading: "正在下载 Mokun {{version}}…",
      failed: "无法更新 Mokun：{{reason}}"
    },
    launch: {
      chat: "正在打开聊天",
      chatDetail: "正在准备已保存的聊天、上传内容和文件。",
      design: "正在打开设计",
      designDetail: "正在准备设计、模板和文件。",
      codeDetail: "正在启动本地运行时并准备此项目。"
    },
    modal: {
      settings: "设置",
      customize: "自定义"
    },
    ui: {
      closeDialog: "关闭对话框",
      closeNamed: "关闭 {{label}}",
      closeTab: "关闭标签页",
      default: "默认"
    },
    pickers: {
      openFolder: "打开文件夹",
      workingFolder: "为此聊天选择工作文件夹",
      designCodeProject: "为此设计选择代码项目",
      readOnlyFolder: "选择只读文件夹",
      document: "选择文档",
      skillPackage: "选择技能包",
      importData: "导入 Mokun 数据",
      importSetup: "导入 Mokun 配置",
      importAssistant: "选择其他助手的导出文件",
      assistantExportFilter: "助手导出文件",
      exportSkill: "导出技能",
      exportData: "导出 Mokun 数据",
      exportSetup: "导出 Mokun 配置",
      attachFiles: "附加文件",
      uploadFile: "选择要上传的文件",
      uploadFiles: "选择要上传的文件",
      skillFilter: "技能包",
      backupFilter: "Mokun 备份",
      setupFilter: "Mokun 配置"
    },
    errors: {
      saveUnavailable: "无法保存",
      exportFailed: "导出失败",
      replyNotSent: "无法发送回复。",
      viewNotLoaded: "无法加载视图。",
      toolCallRefused: "工具调用被拒绝。",
      noFileSelected: "未选择文件",
      notConnected: "未连接",
      notConnectedRuntime: "未连接到运行时",
      modelChange: "切换模型失败",
      attachmentsUploading: "附件仍在上传",
      runtimeNotConnected: "运行时未连接",
      filePicker: "文件选择器",
      filePickerUnavailable: "文件选择器不可用",
      attachmentExpired: "附件已过期",
      messageNotSent: "无法发送消息。",
      requestFailed: "请求失败。",
      methodFailed: "{{method}} 失败",
      promote: "加入资料库失败",
      remove: "移除失败",
      noResponse: "无响应",
      taskStart: "任务启动失败",
      taskRead: "读取任务失败",
      kill: "终止失败",
      loadMemories: "无法加载记忆",
      clear: "清除失败",
      loadSkills: "无法加载技能",
      listSkillFiles: "无法列出技能文件",
      readSkillFile: "无法读取技能文件",
      search: "搜索失败",
      loadProviders: "无法加载提供商",
      loadMcpServers: "无法加载连接器",
      testServer: "无法测试连接器",
      loadConnectors: "无法加载连接器",
      attach: "附加失败",
      loadHooks: "无法加载项目钩子",
      saveHooks: "无法保存项目钩子",
      approveHooks: "无法批准导入的钩子",
      loadPermissionRules: "无法加载权限规则",
      updatePermissionRules: "无法更新权限规则",
      loadSkillHookApprovals: "无法加载技能钩子的批准记录",
      revokeSkillHookApproval: "无法撤销技能钩子的批准",
      actionNotStarted: "无法启动该操作。",
      taskNotStarted: "无法启动该任务。",
      suggestionNotDismissed: "无法忽略该建议。",
      navigation: "导航失败。",
      elementSelection: "元素选择不可用。",
      pageAnswer: "页面未接受该回答。",
      uploadsNeedDesktop: "上传需要桌面应用。",
      upload: "上传失败。",
      listFiles: "无法列出文件",
      readFile: "无法读取文件",
      save: "保存失败",
      fileOperation: "文件操作失败"
    },
    design: {
      commentNotSaved: "无法保存评论。",
      defaultName: "设计",
      notImported: "未导入“{{name}}”。",
      notImportedReason: "未导入“{{name}}”：{{reason}}",
      systemNotRemoved: "未移除该设计系统。",
      systemNotRenamed: "未重命名该设计系统。",
      notCreated: "无法创建该设计。",
      notSentWithBrief: "未随设计需求发送：{{files}}",
      noPageShown: "当前未显示页面。",
      changeNotSaved: "无法保存更改。",
      handoffFailed: "无法准备应用所需的文件。",
      markupNoPicture: "预览中还没有可标注的图片。",
      markupFailed: "无法生成标注后的图片。",
      addedToSystems: "“{{title}}”已加入你的设计系统。",
      failure: "{{failure}}。",
      failureReason: "{{failure}}：{{reason}}",
      notRenamed: "无法重命名该设计",
      notDuplicated: "无法创建该设计的副本",
      notDeleted: "无法删除该设计",
      notSwitched: "无法切换设计",
      starNotRemoved: "无法取消星标",
      notStarred: "无法为该设计加星标",
      notRepositoryHint:
        "“{{url}}”不是仓库链接。请粘贴其地址，例如 https://github.com/owner/repo。",
      sourcesNeedDesktop: "设计来源需要桌面应用。",
      sourcesNotRead: "未读取这些来源。",
      runtimeOlder: "此运行时比应用旧。请重新选择文件夹和文件，然后继续。",
      systemNotCreated: "未创建该设计系统。",
      pickAgain: "{{reason}} 请重新选择文件夹和文件。",
      notRepository: "“{{url}}”不是仓库链接。",
      cannotFetchRepos: "此运行时暂不支持获取仓库。",
      repositoryNotRead: "未读取该仓库。",
      noReferences: "此处的聊天无法接收引用。",
      olderVersion: "请先回到当前版本",
      pickRefusedShadow: "此元素无法在此处编辑：它位于组件内部。",
      pickRefusedFrame: "此元素无法在此处编辑：它位于嵌入的框架内。",
      saved: {
        pdf: "已将 PDF 保存为“{{name}}”。",
        image: "已将图片保存为“{{name}}”。",
        html: "已将 HTML 文件保存为“{{name}}”。",
        zip: "已将 ZIP 保存为“{{name}}”。",
        pptx: "已将 PowerPoint 保存为“{{name}}”。",
        gif: "已将 GIF 保存为“{{name}}”。",
        video: "已将视频保存为“{{name}}”。"
      }
    },
    domain: {
      approval: {
        ask: {
          label: "编辑前询问",
          help: "每次编辑文件或运行命令前都询问"
        },
        acceptEdits: {
          label: "接受编辑",
          help: "文件编辑直接执行；命令和删除仍会询问"
        },
        fullAuto: {
          label: "全自动",
          help: "无需询问直接运行；被标记或未沙盒化的命令仍会询问"
        },
        plan: {
          label: "计划",
          help: "只读：智能体会调查并给出计划"
        }
      },
      artifactKind: {
        image: "图片",
        text: "文本",
        code: "代码",
        spreadsheet: "电子表格",
        presentation: "演示文稿",
        document: "文档",
        archive: "压缩包",
        audio: "音频",
        video: "视频",
        data: "数据",
        folder: "文件夹",
        unknown: "文件",
        sizeUnknown: "未知",
        bytes_other: "{{count}} 字节"
      },
      artifacts: {
        userUpload: "用户上传",
        generatedFile: "生成的文件",
        sessionDeliverables: "聊天文件",
        projectLibrary: "项目资料库"
      },
      attachments: {
        uploadFailed: "上传失败",
        pastedFile: "粘贴的文件",
        tooLarge: "{{size}} 超出了 {{limit}} 的上传上限",
        nativeUnavailable: "原生附件不可用",
        expired: "附件已过期"
      },
      attention: {
        needsYou: "Mokun 需要你",
        permission: "权限",
        waitingAnswer: "正在等待你的回答",
        backgroundChat: "一个后台聊天",
        chatNeedsApproval: "{{chat}} 需要批准",
        chatWaitingAnswer: "{{chat}} 正在等待你的回答",
        responseReady: "回复已就绪。",
        stoppedEarly: "在完成前已停止——打开聊天以继续。",
        runFailed: "运行失败。"
      },
      browser: {
        newTab: "新标签页",
        agentAction: "智能体：{{label}}"
      },
      chat: {
        sendRejected: "发送被拒绝"
      },
      commands: {
        skill: "技能",
        create: "创建",
        analyze: "分析",
        code: "代码",
        other: "其他"
      },
      connection: {
        ready: "已连接",
        connecting: "正在连接…",
        reconnecting: "正在重新连接…",
        failed: "无法连接到运行时",
        incompatible: "运行时版本不匹配",
        stopped: "运行时已停止",
        none: "未连接",
        slowTitle: "仍在连接运行时",
        opening: "正在打开 {{name}}…",
        detail: {
          slow: "运行时尚未响应。重试即可建立新连接。",
          failed: "与 Mokun 运行时的连接失败。请重试；如果仍然失败，请重启 Mokun。",
          incompatible:
            "应用和运行时的版本不同，二者必须一致。请更新或重新安装 Mokun，使两者版本相同，然后重试。",
          stopped: "在运行时重新运行之前，此聊天无法继续。请重试连接。"
        }
      },
      cookies: {
        noResult: "运行时未返回结果。",
        unavailable: "浏览器登录信息不可用。"
      },
      designExport: {
        recording: "正在录制… {{elapsed}} 秒",
        recordingOf: "正在录制… {{elapsed}} / {{duration}} 秒",
        encodingGif: "正在编码 GIF…",
        encodingVideo: "正在编码视频…"
      },
      designSystems: {
        yours: "你的",
        style: "风格"
      },
      diff: {
        withUndone: "{{base}} · {{undone}}",
        filesChanged_other: "{{count}} 个文件已更改",
        undone_other: "已撤销 {{count}} 个"
      },
      export: {
        tool: "工具",
        you: "你",
        exportedFrom: "导出自 Mokun——{{date}}"
      },
      fileChange: {
        noEarlier: "没有更早的版本。",
        comparedAsText: "按文本比较",
        cutShort: "差异已截断"
      },
      folderIndexPlan: {
        title: "要为“{{folder}}”建立索引吗？",
        intro: "Mokun 会先读取一遍文件，让你可以搜索并就其内容提问，之后保持索引更新。",
        measuring: "正在统计文件夹大小…",
        unavailable: "无法统计该文件夹的大小。你仍然可以添加它；Mokun 会在后台为其建立索引。",
        empty: "尚未找到可建立索引的文件。",
        filesSize: "{{files}} · {{size}}",
        duration: "预计用时：{{duration}}",
        indexSize: "预计索引大小：{{size}}",
        cloudOnly_other: "{{formatted}} 个文件仅存在于云端，不会下载。",
        cloudFolder: "此文件夹从云端同步。只会为已在本设备上的文件建立索引。",
        limit: "只会为前 {{max}} 个文件建立索引。",
        alreadyIndexed_other: "{{formatted}} 个文件已在索引中。",
        confirm: "添加并索引"
      },
      folderIndex: {
        status: {
          ready: "索引已就绪",
          paused: "已暂停"
        },
        eta: {
          seconds: "剩余约 {{seconds}} 秒",
          minutes: "剩余约 {{minutes}} 分钟",
          hours: "剩余约 {{hours}} 小时",
          hoursMinutes: "剩余约 {{hours}} 小时 {{minutes}} 分钟"
        },
        duration: {
          seconds: "{{seconds}} 秒",
          minutesSeconds: "{{minutes}} 分 {{seconds}} 秒",
          withStart: "{{work}} + 启动 {{start}}",
          startOnly: "启动 {{start}}"
        },
        why: {
          tail: "所有内容都不会离开你的{{device}}。你现在就可以提问——你问到的文件会优先处理。",
          withTail: "{{reason}}{{tail}}",
          manyFiles: "该文件夹包含 {{files}} 个文件；每个文件读取一次，之后保持更新。",
          ocr_other:
            "{{files}} 个 PDF 是扫描图片（目前共 {{pages}} 页）。Mokun 会读取每页上的文字，每页约 {{perPage}} 秒。",
          largeFiles_other: "{{files}} 个大文件（共 {{mb}} MB）需要更长时间读取。"
        },
        of: "{{total}} 个文件中的 {{searchable}} 个",
        title: {
          ready: "{{folder}} 已就绪",
          paused: "{{folder}} 的准备已暂停",
          error: "{{folder}} 未能完全准备好",
          preparing: "正在准备 {{folder}}"
        },
        subtitle: {
          alreadySearchable: "{{of}}已可搜索。",
          searchable: "{{of}}可搜索。",
          notPrepared: "尚未准备。",
          looking: "正在浏览文件夹…",
          allSearchable_other: "全部 {{total}} 个文件均可搜索。"
        },
        stage: {
          scanning: "正在查找文件",
          extracting: "正在读取内容",
          ocr: "正在读取扫描件",
          embedding: "理解内容"
        },
        count: {
          of: "{{done}} / {{total}}",
          files_other: "{{formatted}} 个文件",
          pages_other: "{{formatted}} 页"
        },
        a11y: {
          percent: "{{folder}}：{{percent}}% 可搜索",
          ready: "{{folder}}：所有文件均可搜索",
          paused: "{{folder}}：索引已暂停",
          errors_other: "{{folder}}：{{count}} 个文件无法读取"
        }
      },
      generation: {
        status: {
          compacting: "正在压缩上下文…",
          waitingProvider: "正在等待提供商…",
          prefill: "预填充 {{percent}}%",
          awaitingPermission: "正在等待你的批准…",
          awaitingInput: "正在等待你的输入…",
          failed: "生成失败",
          failure: {
            modelUnloaded: {
              title: "模型已卸载",
              detail: "请在提供商中加载所选模型，然后继续。"
            },
            outOfCredits: {
              title: "额度已用完",
              detail: "所选提供商的 token 余额已用完。请为账户充值后继续。"
            },
            rateLimited: {
              title: "已达速率限制",
              detail: "提供商正在临时限制请求。请稍等片刻，然后继续。"
            }
          },
          stopped: "已停止"
        },
        tool: {
          driveBrowser: "正在操控浏览器…",
          readCode: "正在阅读代码…",
          read: "正在阅读…",
          searchFiles: "正在查看文件…",
          writeCode: "正在编写代码…",
          write: "正在写入…",
          editCode: "正在编辑代码…",
          edit: "正在编辑…",
          verify: "正在验证项目…",
          checkArtifact: "正在检查文件…",
          check: "正在检查…",
          buildArtifact: "正在构建文件…",
          push: "正在推送分支…",
          commit: "正在提交…",
          git: "正在使用 git…",
          webSearch: "正在搜索网页…",
          research: "正在调研…",
          fetch: "正在获取…",
          useBrowser: "正在使用浏览器…",
          useTool: "正在使用工具…",
          runTools: "正在运行工具…"
        },
        phrases: {
          chat: {
            p1: "正在整理思路…",
            p2: "正在认真思考…",
            p3: "正在考虑各种可能…",
            p4: "正在反复琢磨…",
            p5: "正在组织语言…",
            p6: "正在寻找合适的角度…",
            p7: "正在串联线索…",
            p8: "正在构思一个周到的回复…",
            p9: "正在权衡不同观点…",
            p10: "让想法慢慢酝酿…",
            p11: "正在探究这个问题…",
            p12: "正在脑中反复推敲…",
            p13: "正在从各个角度审视…",
            p14: "正在打磨一个好答案…",
            p15: "正在拼凑碎片…",
            p16: "正在酝酿好东西…",
            p17: "正在搅拌思维浓汤…",
            p18: "正在理清思路…",
            p19: "正在知识库里翻找…",
            p20: "正在润色回复…",
            p21: "正在预热创意烤箱…",
            p22: "正在摇晃魔法八号球…",
            p23: "正在请教智慧水晶…",
            p24: "正在点亮思考之烛…",
            p25: "正在给好答案掸掸灰…",
            p26: "正在翻开新的一页…",
            p27: "正在削铅笔…",
            p28: "正在翻阅脑中的笔记…",
            p29: "正在调准创意频率…",
            p30: "创意花园正在绽放…",
            p31: "等等，这个有意思…",
            p32: "我对这个越来越兴奋了…",
            p33: "哦，关于这个我有想法…",
            p34: "这是个有趣的问题…",
            p35: "让我好好想一想…",
            p36: "正在整理我的热情…",
            p37: "先深呼吸一下…",
            p38: "正在进入专注模式…",
            p39: "正在加载好奇心…",
            p40: "都说耐心是美德…",
            p41: "让有用的答案浮现…",
            p42: "正在提炼精简版本…",
            p43: "轻轻摇一摇看看…",
            p44: "正把这个想法举到光下细看…",
            p45: "正在悄悄排列碎片…",
            p46: "正在寻找恰到好处的形态…",
            p47: "为细微之处留出空间…",
            p48: "正在选择最有帮助的路径…"
          },
          code: {
            p1: "正在初始化上下文矩阵…",
            p2: "正在校准语法传感器…",
            p3: "正在加载神经工具链…",
            p4: "正在同步运行时模块…",
            p5: "正在编译好心情…",
            p6: "正在带着感情解析堆栈跟踪…",
            p7: "正在构建临时现实…",
            p8: "正在轻轻唤醒源代码…",
            p9: "正在给运行时注入咖啡因…",
            p10: "正在驯服依赖图…",
            p11: "正在与混乱谈判秩序…",
            p12: "正在细心整理 token…",
            p13: "AST 正在低语优化建议…",
            p14: "CPU 正在做热身运动…",
            p15: "内存正在做准备…",
            p16: "正在面试异常…",
            p17: "构建系统正在冥想…",
            p18: "API 回复虽慢但诚实…",
            p19: "模块们正在礼貌地互相问候…",
            p20: "运行时正在换上工作服…",
            p21: "垃圾回收器正在悄悄打扫…",
            p22: "比特们正在争论架构…",
            p23: "缓存隐约记得…",
            p24: "优化器不情愿地醒来…",
            p25: "代码正在学习社交…",
            p26: "函数们正在学习团队合作…",
            p27: "正在绘制依赖丛林地图…",
            p28: "import 们正在找新家…",
            p29: "构建计划正在接受道德审查…",
            p30: "测试们正在寻找人生意义…",
            p31: "CI 流水线谨慎启动中…",
            p32: "部署正在戴上安全帽…",
            p33: "生产环境看起来很可疑…",
            p34: "日志正在写日记…",
            p35: "正在重构现实…",
            p36: "正在对宇宙执行 git blame…",
            p37: "正在与命运解决合并冲突…",
            p38: "npm install 耐心…",
            p39: "正在基于美好愿望 rebase…",
            p40: "正在给你的想法跑 lint…",
            p41: "正在把答案装进容器…",
            p42: "正在启动工作线程…",
            p43: "正在 await 清晰的 Promise…",
            p44: "正在填充回答缓存…",
            p45: "正在递归遍历各种可能…",
            p46: "正在小心解包 Optional…",
            p47: "正在给第一印象防抖…",
            p48: "正在热重载脑细胞…",
            p49: "正在给连贯性打补丁…",
            p50: "正在检查锋利的边角…",
            p51: "正在打磨粗糙的分支…",
            p52: "让编译器喘口气…",
            p53: "正在检查那个小小的铰链…",
            p54: "正在让本地模型看起来更高级…"
          },
          creative: {
            p1: "正在召唤缪斯…",
            p2: "正在把笔蘸进灵感里…",
            p3: "文字正在找到节奏…",
            p4: "让创意自由流淌…",
            p5: "正在编织句子…",
            p6: "正在用心撰写…"
          },
          explain: {
            p1: "正在寻找最清晰的解释方式…",
            p2: "正在搭建通往直觉的桥梁…",
            p3: "化繁为简，不失魔力…",
            p4: "让复杂变得亲切…",
            p5: "正在挑选合适的类比…",
            p6: "正在把专家语言翻译成人话…"
          },
          debug: {
            p1: "戴上侦探帽…",
            p2: "正在顺着面包屑寻找线索…",
            p3: "正在审问堆栈跟踪…",
            p4: "正在缩小嫌疑范围…",
            p5: "正在还原案发现场…",
            p6: "正在隔离捣乱分子…"
          },
          design: {
            p1: "正在用像素勾勒…",
            p2: "正在把一切对齐得漂漂亮亮…",
            p3: "正在挑选完美的色调…",
            p4: "调到恰到好处…",
            p5: "正在平衡形式与功能…",
            p6: "正在把细节做到像素级完美…",
            p7: "正在减少视觉噪音…",
            p8: "正在寻找更从容的节奏…",
            p9: "让界面轻轻舒一口气…"
          },
          data: {
            p1: "正在处理数字…",
            p2: "正在从噪声中寻找规律…",
            p3: "让数据讲述自己的故事…",
            p4: "正在把洞察整理成表…",
            p5: "正在运行脑内电子表格…",
            p6: "正在比对证据…"
          },
          plan: {
            p1: "正在绘制蓝图…",
            p2: "正在以架构思维思考…",
            p3: "正在勘测地形…",
            p4: "正在权衡取舍…",
            p5: "先勾勒全局…",
            p6: "正在细心打地基…"
          },
          communication: {
            p1: "正在寻找合适的语气…",
            p2: "正在委婉措辞…",
            p3: "正在平衡温度与清晰…",
            p4: "正在斟酌措辞…",
            p5: "正在拿捏分寸…",
            p6: "正在用心措辞…"
          },
          math: {
            p1: "进一位…",
            p2: "正在梳理逻辑…",
            p3: "正在一步步求解…",
            p4: "正在心算…",
            p5: "正在复核计算…",
            p6: "正在顺着证据追踪…"
          },
          test: {
            p1: "正在断言正确性…",
            p2: "正在运行脑内测试套件…",
            p3: "正在检查边界情况…",
            p4: "正在验证假设…",
            p5: "正在为逻辑开绿灯…",
            p6: "覆盖率：思考中…"
          },
          ai: {
            p1: "正在思考思考本身…",
            p2: "元认知已启动…",
            p3: "抽象层正在激活…",
            p4: "token 正在有意义地排列…",
            p5: "注意力机制正在聚焦…",
            p6: "正在推理…"
          }
        }
      },
      git: {
        commit: "提交",
        commitPush: "提交并推送",
        createPr: "创建 PR",
        createDraftPr: "创建草稿 PR",
        fixCi: "修复 CI",
        viewPr: "查看 PR"
      },
      knowledge: {
        kind: {
          document: "项目文档",
          code: "仓库",
          folder: "文件夹"
        },
        notIndexed: "尚未索引",
        counts: "{{files}} · {{passages}}",
        justNow: "刚刚",
        indexed: "{{when}}已索引",
        leftover: {
          title: "之前的文件夹",
          kind: "已不再打开",
          detail: "来自已无打开聊天使用的文件夹的文件。它们仍可搜索。"
        },
        summary: {
          storage: "索引大小：{{size}}",
          embedded: "语义搜索：{{done}} / {{total}} 个段落",
          embeddedOff: "{{device}}上的语义搜索已关闭"
        },
        actions: {
          rebuild: "重建索引",
          clear: "删除索引",
          failed: "操作未成功，请重试。"
        },
        confirm: {
          rebuild: {
            title: "重建索引？",
            message:
              "Mokun 会删除当前索引并重新读取所有文件夹。这可能需要一些时间，在此之前搜索可能找到的内容较少。",
            confirm: "重建"
          },
          clear: {
            title: "删除索引？",
            message:
              "Mokun 会删除所有已建立的索引并释放磁盘空间。在你恢复之前，索引会一直保持暂停。",
            confirm: "删除"
          }
        },
        activity: {
          pausedHint: "索引会一直暂停，直到你恢复。",
          paused: "索引已暂停",
          indexing: "正在索引…",
          searchable: "{{total}} 个文件中已有 {{searchable}} 个可搜索。",
          looking: "正在浏览文件夹…"
        },
        files_other: "{{formatted}} 个文件",
        passages_other: "{{formatted}} 个段落",
        minutesAgo_other: "{{count}} 分钟前",
        hoursAgo_other: "{{count}} 小时前",
        daysAgo_other: "{{count}} 天前"
      },
      mcpStatus: {
        connected: "已连接",
        disabled: "已在连接器设置中停用",
        notConnected: "未连接",
        toolsConnected_other: "{{count}} 个工具 · 已连接",
        toolsNotConnected_other: "{{count}} 个工具 · 未连接"
      },
      media: {
        noTranscript: "没有转写稿。",
        missingOn: "此文件夹正在后台转写；完成后会显示转写稿。",
        missingOff: "向智能体询问这段录音，Mokun 就会转写它；也可以为其所在文件夹开启转写。"
      },
      office: {
        twin: "Mokun 版式",
        noPreview: "无预览",
        noPreviewHere: "此处无法预览该文件。",
        pages_other: "{{count}} 页"
      },
      officePack: {
        cost: "下载 {{download}} · 约需 {{disk}} 磁盘空间",
        unsupported:
          "{{device}}没有可下载的版本。请自行安装 LibreOffice，例如通过系统的软件包源，然后重新打开设置。",
        system: "使用{{device}}上已安装的 LibreOffice。",
        downloading: "正在下载… {{total}} 的 {{percent}}%",
        installed: "已安装（LibreOffice {{version}}）。",
        failed: "上次安装失败：{{error}}",
        notInstalled: "未安装。"
      },
      permissionRules: {
        source: {
          managed: "托管",
          user: "用户",
          project: "项目",
          local: "本地",
          claudeImport: "Claude Code",
          session: "会话"
        },
        decision: {
          deny: "拒绝",
          ask: "询问",
          allow: "允许"
        },
        projectLocal: "项目（本地）",
        inSentence: {
          managed: "托管",
          user: "用户",
          project: "项目",
          local: "项目（本地）",
          claudeImport: "Claude Code",
          session: "会话"
        },
        allowIgnored:
          "{{layer}}文件中的允许规则会被忽略——项目不能给自己授予访问权限。请改为在“用户”中添加允许规则。"
      },
      pet: {
        idle: "放松中",
        thinking: "思考中",
        working: "工作中",
        writing: "写作中",
        waiting: "需要你的输入",
        failed: "出了点问题",
        celebrating: "全部完成",
        sleeping: "打盹中"
      },
      platform: {
        revealWindows: "在资源管理器中显示",
        deviceWindows: "这台电脑",
        revealLinux: "在“文件”中显示",
        deviceLinux: "这台电脑",
        revealMac: "在访达中显示",
        deviceMac: "这台 Mac",
        myDeviceWindows: "我的 PC",
        myDeviceLinux: "我的计算机",
        myDeviceMac: "我的 Mac"
      },
      queue: {
        afterRun: "在当前任务之后运行",
        steering: "正在立即发送——智能体会在下一步读取",
        unsupported: "此运行时无法立即发送排队中的消息",
        steerNow: "立即发送——在下一步送达正在运行的智能体",
        attachmentsAfterRun: "带附件的消息会在当前任务之后运行。",
        commandAfterRun: "命令会在当前任务完成后运行。",
        goalAfterRun: "/goal 消息会在当前任务之后运行。",
        mcpAfterRun: "添加连接器的消息会在当前任务之后运行。",
        notFound: "该消息已离开队列。",
        failedReason: "无法立即发送：{{reason}}",
        failed: "无法立即发送该消息。"
      },
      table: {
        none: "无表格",
        noTable: "此文件不包含表格。",
        defaultName: "表格",
        footer: "{{rows}} · {{columns}}",
        footerPartial: "{{rows}} · {{columns}} · 显示前 {{shown}} 行",
        rows_other: "{{count}} 行",
        columns_other: "{{count}} 列"
      },
      thinking: {
        level: {
          off: "关",
          deep: "深度",
          on: "开",
          low: "低",
          medium: "中",
          minimal: "最少",
          auto: "自动"
        },
        subtitle: {
          auto: "由 Mokun 决定何时需要更深入的推理",
          off: "跳过扩展推理，回复更快",
          deep: "回答前优先充分推理",
          on: "保持思考开启",
          light: "轻度推理",
          balanced: "均衡推理",
          provider: "提供商的思考级别"
        }
      },
      transcription: {
        underMinute: "不到一分钟",
        minutes: "{{minutes}} 分钟",
        hours: "{{hours}} 小时",
        hoursMinutes: "{{hours}} 小时 {{minutes}} 分钟",
        summary: "{{files}} · {{duration}}",
        summaryAbout: "{{files}} · 约 {{duration}}",
        stateOn: "在后台转写，以便搜索其中的内容。",
        stateUnavailable: "无法搜索——{{device}}不支持语音识别（{{reason}}）。",
        unavailable: "不可用",
        stateOff: "尚不可搜索。只有在你打开某个录音时才会转写。",
        lessThanMinute: "不到一分钟",
        about: "约 {{duration}}",
        confirm:
          "{{summary}}。在{{device}}上转写需要 {{time}}，并在后台运行；此文件夹中的新录音也会被转写。转写稿保存在 Mokun 的缓存中——你的文件夹不会被更改。你可以随时在这里关闭此功能。",
        recordings_other: "{{count}} 段录音",
        recordingsMore_other: "{{count}}+ 段录音"
      },
      unknownError: "未知错误",
      usage: {
        estimatedHint: "根据标价估算——并非提供商报告",
        estimated: "估算",
        estimatedSession: "估算（会话）",
        reported: "提供商报告",
        reportedSession: "提供商报告（会话）",
        tokenPair: "{{total}}（提示 {{prompt}} + 补全 {{completion}}）",
        incomplete: "不完整——部分轮次没有提供商用量数据"
      },
      zoom: {
        fit: "适应窗口"
      },
      setupImport: {
        imported_other: "已导入 {{count}} 项",
        withUnchanged_other: "{{base}}，{{count}} 项已存在",
        withFailed_other: "{{base}}。{{count}} 项失败——{{error}}"
      }
    }
  },
  ja: {
    cancel: "キャンセル",
    ok: "OK",
    about: {
      message: "バージョン {{version}}\n\n{{os}} 向けのローカル AI によるコーディングとチャット。"
    },
    update: {
      ready: "Mokun {{version}} の準備ができました。",
      restart: "再起動",
      dialogTitle: "Mokun {{version}} の準備ができました",
      whatsNew: "新機能",
      later: "あとで",
      upToDate: "Mokun は最新です。",
      downloading: "Mokun {{version}} をダウンロード中…",
      failed: "Mokun をアップデートできませんでした：{{reason}}"
    },
    launch: {
      chat: "チャットを開いています",
      chatDetail: "保存済みのチャット、アップロード、ファイルを準備しています。",
      design: "デザインを開いています",
      designDetail: "デザイン、テンプレート、ファイルを準備しています。",
      codeDetail: "ローカルランタイムを起動し、このプロジェクトを準備しています。"
    },
    modal: {
      settings: "設定",
      customize: "カスタマイズ"
    },
    ui: {
      closeDialog: "ダイアログを閉じる",
      closeNamed: "{{label}} を閉じる",
      closeTab: "タブを閉じる",
      default: "デフォルト"
    },
    pickers: {
      openFolder: "フォルダを開く",
      workingFolder: "このチャットの作業フォルダを選択",
      designCodeProject: "このデザインのコードプロジェクトを選択",
      readOnlyFolder: "読み取り専用フォルダを選択",
      document: "ドキュメントを選択",
      skillPackage: "スキルパッケージを選択",
      importData: "Mokun のデータを読み込む",
      importSetup: "Mokun のセットアップを読み込む",
      importAssistant: "他のアシスタントから書き出したファイルを選択",
      assistantExportFilter: "アシスタントの書き出しファイル",
      exportSkill: "スキルを書き出す",
      exportData: "Mokun のデータを書き出す",
      exportSetup: "Mokun のセットアップを書き出す",
      attachFiles: "ファイルを添付",
      uploadFile: "アップロードするファイルを選択",
      uploadFiles: "アップロードするファイルを選択",
      skillFilter: "スキルパッケージ",
      backupFilter: "Mokun バックアップ",
      setupFilter: "Mokun 設定"
    },
    errors: {
      saveUnavailable: "保存できません",
      exportFailed: "書き出しに失敗しました",
      replyNotSent: "返信を送信できませんでした。",
      viewNotLoaded: "ビューを読み込めませんでした。",
      toolCallRefused: "ツールの呼び出しは拒否されました。",
      noFileSelected: "ファイルが選択されていません",
      notConnected: "未接続",
      notConnectedRuntime: "ランタイムに接続されていません",
      modelChange: "モデルを変更できませんでした",
      attachmentsUploading: "添付ファイルをまだアップロード中です",
      runtimeNotConnected: "ランタイムが接続されていません",
      filePicker: "ファイル選択",
      filePickerUnavailable: "ファイル選択を利用できません",
      attachmentExpired: "添付ファイルの有効期限が切れました",
      messageNotSent: "メッセージを送信できませんでした。",
      requestFailed: "リクエストに失敗しました。",
      methodFailed: "{{method}} に失敗しました",
      promote: "ライブラリへの追加に失敗しました",
      remove: "削除に失敗しました",
      noResponse: "応答がありません",
      taskStart: "タスクを開始できませんでした",
      taskRead: "タスクを読み取れませんでした",
      kill: "強制終了に失敗しました",
      loadMemories: "メモリを読み込めませんでした",
      clear: "消去に失敗しました",
      loadSkills: "スキルを読み込めませんでした",
      listSkillFiles: "スキルのファイルの一覧を取得できませんでした",
      readSkillFile: "スキルのファイルを読み取れませんでした",
      search: "検索に失敗しました",
      loadProviders: "プロバイダを読み込めませんでした",
      loadMcpServers: "コネクタを読み込めませんでした",
      testServer: "コネクタをテストできませんでした",
      loadConnectors: "コネクタを読み込めませんでした",
      attach: "添付に失敗しました",
      loadHooks: "プロジェクトのフックを読み込めませんでした",
      saveHooks: "プロジェクトのフックを保存できませんでした",
      approveHooks: "読み込んだフックを承認できませんでした",
      loadPermissionRules: "許可ルールを読み込めませんでした",
      updatePermissionRules: "許可ルールを更新できませんでした",
      loadSkillHookApprovals: "スキルフックの承認を読み込めませんでした",
      revokeSkillHookApproval: "スキルフックの承認を取り消せませんでした",
      actionNotStarted: "操作を開始できませんでした。",
      taskNotStarted: "タスクを開始できませんでした。",
      suggestionNotDismissed: "提案を閉じられませんでした。",
      navigation: "移動に失敗しました。",
      elementSelection: "要素の選択は利用できません。",
      pageAnswer: "ページが回答を受け付けませんでした。",
      uploadsNeedDesktop: "アップロードにはデスクトップアプリが必要です。",
      upload: "アップロードに失敗しました。",
      listFiles: "ファイルの一覧を取得できませんでした",
      readFile: "ファイルを読み込めませんでした",
      save: "保存に失敗しました",
      fileOperation: "ファイル操作に失敗しました"
    },
    design: {
      commentNotSaved: "コメントを保存できませんでした。",
      defaultName: "デザイン",
      notImported: "「{{name}}」は読み込まれませんでした。",
      notImportedReason: "「{{name}}」は読み込まれませんでした：{{reason}}",
      systemNotRemoved: "デザインシステムは削除されませんでした。",
      systemNotRenamed: "デザインシステムの名前は変更されませんでした。",
      notCreated: "デザインを作成できませんでした。",
      notSentWithBrief: "依頼内容と一緒に送信されなかったもの：{{files}}",
      noPageShown: "ページが表示されていません。",
      changeNotSaved: "変更を保存できませんでした。",
      handoffFailed: "アプリ用のファイルを準備できませんでした。",
      markupNoPicture: "プレビューにはまだ書き込める画像がありません。",
      markupFailed: "書き込み済みの画像を作成できませんでした。",
      addedToSystems: "「{{title}}」をデザインシステムに追加しました。",
      failure: "{{failure}}。",
      failureReason: "{{failure}}：{{reason}}",
      notRenamed: "デザインの名前を変更できませんでした",
      notDuplicated: "デザインを複製できませんでした",
      notDeleted: "デザインを削除できませんでした",
      notSwitched: "デザインを切り替えられませんでした",
      starNotRemoved: "スターを外せませんでした",
      notStarred: "デザインにスターを付けられませんでした",
      notRepositoryHint:
        "「{{url}}」はリポジトリのリンクではありません。https://github.com/owner/repo のようなアドレスを貼り付けてください。",
      sourcesNeedDesktop: "デザインソースにはデスクトップアプリが必要です。",
      sourcesNotRead: "ソースは読み込まれませんでした。",
      runtimeOlder:
        "このランタイムはアプリより古いバージョンです。フォルダとファイルを選び直してから続けてください。",
      systemNotCreated: "デザインシステムは作成されませんでした。",
      pickAgain: "{{reason}} フォルダとファイルを選び直してください。",
      notRepository: "「{{url}}」はリポジトリのリンクではありません。",
      cannotFetchRepos: "このランタイムはまだリポジトリを取得できません。",
      repositoryNotRead: "リポジトリは読み込まれませんでした。",
      noReferences: "ここではチャットに参照を追加できません。",
      olderVersion: "先に現在のバージョンに戻ってください",
      pickRefusedShadow: "この要素はここでは編集できません。コンポーネント内にあります。",
      pickRefusedFrame: "この要素はここでは編集できません。埋め込みフレーム内にあります。",
      saved: {
        pdf: "PDF を「{{name}}」として保存しました。",
        image: "画像を「{{name}}」として保存しました。",
        html: "HTML ファイルを「{{name}}」として保存しました。",
        zip: "ZIP を「{{name}}」として保存しました。",
        pptx: "PowerPoint を「{{name}}」として保存しました。",
        gif: "GIF を「{{name}}」として保存しました。",
        video: "動画を「{{name}}」として保存しました。"
      }
    },
    domain: {
      approval: {
        ask: {
          label: "編集前に確認",
          help: "ファイルの編集やコマンドの前に毎回確認します"
        },
        acceptEdits: {
          label: "編集を許可",
          help: "ファイルの編集は実行し、コマンドと削除は確認します"
        },
        fullAuto: {
          label: "全自動",
          help: "確認せずに実行します。フラグ付きやサンドボックス外のコマンドは確認します"
        },
        plan: {
          label: "プラン",
          help: "読み取り専用：エージェントが調査してプランを返します"
        }
      },
      artifactKind: {
        image: "画像",
        text: "テキスト",
        code: "コード",
        spreadsheet: "スプレッドシート",
        presentation: "プレゼンテーション",
        document: "ドキュメント",
        archive: "アーカイブ",
        audio: "オーディオ",
        video: "ビデオ",
        data: "データ",
        folder: "フォルダ",
        unknown: "ファイル",
        sizeUnknown: "不明",
        bytes_other: "{{count}} バイト"
      },
      artifacts: {
        userUpload: "アップロードしたファイル",
        generatedFile: "生成されたファイル",
        sessionDeliverables: "セッションのファイル",
        projectLibrary: "プロジェクトライブラリ"
      },
      attachments: {
        uploadFailed: "アップロードに失敗しました",
        pastedFile: "貼り付けたファイル",
        tooLarge: "{{size}} はアップロード上限の {{limit}} を超えています",
        nativeUnavailable: "ネイティブの添付ファイルは利用できません",
        expired: "添付ファイルの有効期限が切れました"
      },
      attention: {
        needsYou: "Mokun が待っています",
        permission: "許可",
        waitingAnswer: "回答を待っています",
        backgroundChat: "バックグラウンドのチャット",
        chatNeedsApproval: "{{chat}} で承認が必要です",
        chatWaitingAnswer: "{{chat}} が回答を待っています",
        responseReady: "応答の準備ができました。",
        stoppedEarly: "完了前に停止しました。続けるにはチャットを開いてください。",
        runFailed: "実行に失敗しました。"
      },
      browser: {
        newTab: "新しいタブ",
        agentAction: "エージェント：{{label}}"
      },
      chat: {
        sendRejected: "送信が拒否されました"
      },
      commands: {
        skill: "スキル",
        create: "作成",
        analyze: "分析",
        code: "コード",
        other: "その他"
      },
      connection: {
        ready: "接続済み",
        connecting: "接続中…",
        reconnecting: "再接続中…",
        failed: "ランタイムに接続できません",
        incompatible: "ランタイムのバージョンが一致しません",
        stopped: "ランタイムが停止しました",
        none: "未接続",
        slowTitle: "ランタイムに接続しています",
        opening: "{{name}} を開いています…",
        detail: {
          slow: "ランタイムからまだ応答がありません。再試行すると新しい接続を開始します。",
          failed:
            "Mokun ランタイムへの接続に失敗しました。再試行し、それでも失敗する場合は Mokun を再起動してください。",
          incompatible:
            "アプリとランタイムのバージョンが異なります。両方を同じバージョンにする必要があります。Mokun をアップデートまたは再インストールしてから再試行してください。",
          stopped:
            "ランタイムが再び動くまで、このチャットは続けられません。再試行して接続してください。"
        }
      },
      cookies: {
        noResult: "ランタイムから結果が返されませんでした。",
        unavailable: "ブラウザのサインイン情報は利用できません。"
      },
      designExport: {
        recording: "録画中… {{elapsed}} 秒",
        recordingOf: "録画中… {{elapsed}} / {{duration}} 秒",
        encodingGif: "GIF をエンコード中…",
        encodingVideo: "動画をエンコード中…"
      },
      designSystems: {
        yours: "マイシステム",
        style: "スタイル"
      },
      diff: {
        withUndone: "{{base}} · {{undone}}",
        filesChanged_other: "{{count}} 個のファイルを変更",
        undone_other: "{{count}} 件を取り消し"
      },
      export: {
        tool: "ツール",
        you: "あなた",
        exportedFrom: "Mokun から書き出し：{{date}}"
      },
      fileChange: {
        noEarlier: "以前のバージョンはありません。",
        comparedAsText: "テキストとして比較",
        cutShort: "差分は途中まで"
      },
      folderIndexPlan: {
        title: "「{{folder}}」をインデックスしますか？",
        intro:
          "Mokun はファイルを一度読み込み、検索や質問に使えるようにしたうえで、インデックスを最新の状態に保ちます。",
        measuring: "フォルダを計測しています…",
        unavailable:
          "フォルダを計測できませんでした。そのまま追加することもできます。Mokun がバックグラウンドでインデックスします。",
        empty: "インデックスできるファイルはまだ見つかっていません。",
        filesSize: "{{files}} · {{size}}",
        duration: "推定所要時間：{{duration}}",
        indexSize: "推定インデックスサイズ：{{size}}",
        cloudOnly_other:
          "{{formatted}} 個のファイルはクラウド上にしかないため、ダウンロードされません。",
        cloudFolder:
          "このフォルダはクラウドから同期されています。このコンピュータにすでにあるファイルだけがインデックスされます。",
        limit: "最初の {{max}} 個のファイルだけがインデックスされます。",
        alreadyIndexed_other: "{{formatted}} 個のファイルはすでにインデックスに入っています。",
        confirm: "追加してインデックスを作成"
      },
      folderIndex: {
        status: {
          ready: "インデックス作成完了",
          paused: "一時停止中"
        },
        eta: {
          seconds: "残り約 {{seconds}} 秒",
          minutes: "残り約 {{minutes}} 分",
          hours: "残り約 {{hours}} 時間",
          hoursMinutes: "残り約 {{hours}} 時間 {{minutes}} 分"
        },
        duration: {
          seconds: "{{seconds}} 秒",
          minutesSeconds: "{{minutes}} 分 {{seconds}} 秒",
          withStart: "{{work}} + 起動 {{start}}",
          startOnly: "起動 {{start}}"
        },
        why: {
          tail: "データが {{device}} の外に出ることはありません。すでに質問できます。質問したファイルから先に準備します。",
          withTail: "{{reason}}{{tail}}",
          manyFiles:
            "このフォルダには {{files}} 個のファイルがあります。各ファイルは一度読み込まれ、その後は最新の状態に保たれます。",
          ocr_other:
            "{{files}} 個の PDF はスキャン画像です（現在 {{pages}} ページ）。Mokun が各ページの文字を読み取ります。1 ページあたり約 {{perPage}} 秒です。",
          largeFiles_other:
            "{{files}} 個の大きなファイル（合計 {{mb}} MB）は読み込みに時間がかかります。"
        },
        of: "{{total}} 個中 {{searchable}} 個のファイル",
        title: {
          ready: "{{folder}} の準備ができました",
          paused: "{{folder}} の準備は一時停止中です",
          error: "{{folder}} を完全には準備できませんでした",
          preparing: "{{folder}} を準備しています"
        },
        subtitle: {
          alreadySearchable: "{{of}} はすでに検索できます。",
          searchable: "{{of}} を検索できます。",
          notPrepared: "まだ準備されていません。",
          looking: "フォルダを確認しています…",
          allSearchable_other: "{{total}} 個すべてのファイルを検索できます。"
        },
        stage: {
          scanning: "ファイルを検索中",
          extracting: "内容を読む",
          ocr: "スキャンを読む",
          embedding: "内容を理解する"
        },
        count: {
          of: "{{done}} / {{total}}",
          files_other: "{{formatted}} 個のファイル",
          pages_other: "{{formatted}} ページ"
        },
        a11y: {
          percent: "{{folder}}：{{percent}}% 検索可能",
          ready: "{{folder}}：すべてのファイルを検索可能",
          paused: "{{folder}}：インデックス作成を一時停止中",
          errors_other: "{{folder}}：{{count}} 個のファイルを読み取れませんでした"
        }
      },
      generation: {
        status: {
          compacting: "コンテキストを圧縮中…",
          waitingProvider: "プロバイダを待っています…",
          prefill: "プリフィル {{percent}}%",
          awaitingPermission: "承認を待っています…",
          awaitingInput: "入力を待っています…",
          failed: "生成に失敗しました",
          failure: {
            modelUnloaded: {
              title: "モデルをアンロードしました",
              detail: "選択したモデルをプロバイダで読み込んでから続行してください。"
            },
            outOfCredits: {
              title: "クレジット切れ",
              detail:
                "選択したプロバイダのトークン残高がありません。アカウントにチャージしてから続けてください。"
            },
            rateLimited: {
              title: "レート制限中",
              detail:
                "プロバイダが一時的にリクエストを制限しています。しばらく待ってから続けてください。"
            }
          },
          stopped: "停止しました"
        },
        tool: {
          driveBrowser: "ブラウザを操作中…",
          readCode: "コードを読んでいます…",
          read: "読んでいます…",
          searchFiles: "ファイルを確認しています…",
          writeCode: "コードを書いています…",
          write: "書いています…",
          editCode: "コードを編集中…",
          edit: "編集中…",
          verify: "プロジェクトを検証しています…",
          checkArtifact: "ファイルを確認しています…",
          check: "確認中…",
          buildArtifact: "ファイルを作成しています…",
          push: "ブランチをプッシュしています…",
          commit: "コミットしています…",
          git: "git で作業しています…",
          webSearch: "Web を検索しています…",
          research: "調査しています…",
          fetch: "取得中…",
          useBrowser: "ブラウザを使用しています…",
          useTool: "ツールを使用しています…",
          runTools: "ツールを実行しています…"
        },
        phrases: {
          chat: {
            p1: "考えをまとめています…",
            p2: "じっくり考えています…",
            p3: "可能性を検討しています…",
            p4: "思いをめぐらせています…",
            p5: "言葉を組み立てています…",
            p6: "ちょうどいい切り口を探しています…",
            p7: "点と点をつないでいます…",
            p8: "丁寧な返事を書いています…",
            p9: "いろいろな視点を比べています…",
            p10: "アイデアをじっくり煮込んでいます…",
            p11: "その問いを探っています…",
            p12: "頭の中で転がしています…",
            p13: "あらゆる角度から眺めています…",
            p14: "良い答えを練っています…",
            p15: "ピースを組み合わせています…",
            p16: "いいものを仕込んでいます…",
            p17: "思考のスープをかき混ぜています…",
            p18: "アイデアをほどいています…",
            p19: "知識の引き出しを探っています…",
            p20: "返事を磨いています…",
            p21: "アイデアのオーブンを予熱しています…",
            p22: "魔法の 8 ボールを振っています…",
            p23: "知恵の水晶にたずねています…",
            p24: "思考のろうそくを灯しています…",
            p25: "とっておきの答えのほこりを払っています…",
            p26: "新しいページを開いています…",
            p27: "鉛筆を削っています…",
            p28: "頭の中のメモをめくっています…",
            p29: "創造の周波数を合わせています…",
            p30: "アイデアの庭が花盛りです…",
            p31: "ちょっと待って、これは面白い…",
            p32: "ワクワクしてきました…",
            p33: "おっと、これには言いたいことがあります…",
            p34: "これは面白い問いですね…",
            p35: "しっかり考えさせてください…",
            p36: "熱意を整理しています…",
            p37: "まずは深呼吸…",
            p38: "集中モードに入っています…",
            p39: "好奇心を読み込んでいます…",
            p40: "忍耐は美徳と言いますから…",
            p41: "役立つ答えが浮かぶのを待っています…",
            p42: "キレのある言い方を探しています…",
            p43: "そっと揺さぶっています…",
            p44: "考えを光にかざしています…",
            p45: "ピースを静かに並べています…",
            p46: "しっくりくる形を探しています…",
            p47: "ニュアンスの余地をつくっています…",
            p48: "いちばん役立つ道を選んでいます…"
          },
          code: {
            p1: "コンテキスト行列を初期化中…",
            p2: "構文センサーを調整中…",
            p3: "ニューラルツールチェーンを読み込み中…",
            p4: "ランタイムモジュールを同期中…",
            p5: "いい感じのバイブスをコンパイル中…",
            p6: "スタックトレースを感情的にパース中…",
            p7: "一時的な現実をビルド中…",
            p8: "ソースコードをそっと起こしています…",
            p9: "ランタイムにカフェインを注入中…",
            p10: "依存関係グラフを手なずけ中…",
            p11: "混沌と秩序を交渉中…",
            p12: "トークンを丁寧に並べ替え中…",
            p13: "AST が最適化をささやいています…",
            p14: "CPU が準備運動中…",
            p15: "メモリが身支度中…",
            p16: "例外に事情聴取中…",
            p17: "ビルドシステムが瞑想中…",
            p18: "API は遅いけれど正直に応答中…",
            p19: "モジュールたちが礼儀正しくあいさつ中…",
            p20: "ランタイムが作業着に着替え中…",
            p21: "ガベージコレクタが静かに片付け中…",
            p22: "ビットたちがアーキテクチャを議論中…",
            p23: "キャッシュがうっすら思い出し中…",
            p24: "オプティマイザがしぶしぶ起床中…",
            p25: "コードが社会性を学習中…",
            p26: "関数たちがチームワークを学んでいます…",
            p27: "依存関係のジャングルを地図化中…",
            p28: "import たちが居場所を探し中…",
            p29: "ビルド計画を倫理審査中…",
            p30: "テストたちが生きる意味を探し中…",
            p31: "CI パイプラインが慎重に起動中…",
            p32: "デプロイがヘルメットを装着中…",
            p33: "本番環境の様子がどうも怪しい…",
            p34: "ログが日記をつけています…",
            p35: "現実をリファクタリング中…",
            p36: "宇宙に git blame 中…",
            p37: "運命とのマージコンフリクトを解決中…",
            p38: "npm install 忍耐…",
            p39: "善意の上に rebase 中…",
            p40: "考えを lint 中…",
            p41: "答えをコンテナ化中…",
            p42: "ワーカースレッドを起動中…",
            p43: "明快さという Promise を await 中…",
            p44: "応答キャッシュを満たしています…",
            p45: "可能性を再帰的に探索中…",
            p46: "Optional を慎重にアンラップ中…",
            p47: "第一印象をデバウンス中…",
            p48: "脳細胞をホットリロード中…",
            p49: "一貫性にパッチを適用中…",
            p50: "とがった角をチェック中…",
            p51: "荒れたブランチをならし中…",
            p52: "コンパイラにひと息ついてもらい中…",
            p53: "小さな蝶番を点検中…",
            p54: "ローカルモデルをおしゃれに見せ中…"
          },
          creative: {
            p1: "ミューズを呼んでいます…",
            p2: "ペンをひらめきに浸しています…",
            p3: "言葉がリズムを見つけつつあります…",
            p4: "創造力を流れるままに…",
            p5: "文章を織り上げています…",
            p6: "丁寧に下書きしています…"
          },
          explain: {
            p1: "いちばん分かりやすい説明を探しています…",
            p2: "直感への橋を架けています…",
            p3: "魔法を失わずにシンプルにしています…",
            p4: "複雑なことを親しみやすくしています…",
            p5: "ぴったりのたとえを選んでいます…",
            p6: "専門家の言葉を人の言葉に翻訳しています…"
          },
          debug: {
            p1: "探偵帽をかぶっています…",
            p2: "パンくずの跡をたどっています…",
            p3: "スタックトレースを尋問しています…",
            p4: "容疑者を絞り込んでいます…",
            p5: "犯行現場を再現しています…",
            p6: "トラブルメーカーを隔離しています…"
          },
          design: {
            p1: "ピクセルでスケッチしています…",
            p2: "きれいに整列させています…",
            p3: "完璧な色合いを選んでいます…",
            p4: "ちょうどいい感じに整えています…",
            p5: "形と機能のバランスを取っています…",
            p6: "細部をピクセル単位で仕上げています…",
            p7: "視覚的なノイズを抑えています…",
            p8: "落ち着いたリズムを探っています…",
            p9: "インターフェースにひと息つかせています…"
          },
          data: {
            p1: "数字を処理しています…",
            p2: "ノイズの中からパターンを探しています…",
            p3: "データに物語を語らせています…",
            p4: "知見を表にまとめています…",
            p5: "頭の中のスプレッドシートを回しています…",
            p6: "証拠を突き合わせています…"
          },
          plan: {
            p1: "設計図を描いています…",
            p2: "アーキテクトの目で考えています…",
            p3: "地形を調べています…",
            p4: "トレードオフを検討しています…",
            p5: "まず全体像を描いています…",
            p6: "土台を丁寧に固めています…"
          },
          communication: {
            p1: "ちょうどいいトーンを探しています…",
            p2: "角が立たないように書いています…",
            p3: "温かさと明快さのバランスを取っています…",
            p4: "言葉を慎重に選んでいます…",
            p5: "心に響く言い方を探しています…",
            p6: "じっくり言葉を選んでいます…"
          },
          math: {
            p1: "繰り上がりを処理しています…",
            p2: "論理をたどっています…",
            p3: "一歩ずつ解いています…",
            p4: "暗算しています…",
            p5: "計算を二重チェックしています…",
            p6: "証拠の足跡をたどっています…"
          },
          test: {
            p1: "正しさをアサートしています…",
            p2: "頭の中でテストスイートを実行しています…",
            p3: "エッジケースを確認しています…",
            p4: "前提を検証しています…",
            p5: "ロジックにゴーサインを出しています…",
            p6: "カバレッジ：思考中…"
          },
          ai: {
            p1: "考えることについて考えています…",
            p2: "メタ認知、起動…",
            p3: "抽象化レイヤーを有効化しています…",
            p4: "トークンが意味のある並びになっています…",
            p5: "アテンション機構が焦点を合わせています…",
            p6: "推論中…"
          }
        }
      },
      git: {
        commit: "コミット",
        commitPush: "コミットしてプッシュ",
        createPr: "PR を作成",
        createDraftPr: "ドラフト PR を作成",
        fixCi: "CI を修正",
        viewPr: "PR を表示"
      },
      knowledge: {
        kind: {
          document: "プロジェクトのドキュメント",
          code: "リポジトリ",
          folder: "フォルダ"
        },
        notIndexed: "未インデックス",
        counts: "{{files}} · {{passages}}",
        justNow: "たった今",
        indexed: "インデックス作成：{{when}}",
        leftover: {
          title: "以前のフォルダ",
          kind: "現在は開いていません",
          detail:
            "開いているチャットで使われなくなったフォルダのファイルです。引き続き検索できます。"
        },
        summary: {
          storage: "インデックスのサイズ：{{size}}",
          embedded: "意味検索：{{done}} / {{total}} 個の段落",
          embeddedOff: "{{device}}では意味検索がオフです"
        },
        actions: {
          rebuild: "インデックスを再構築",
          clear: "インデックスを削除",
          failed: "うまくいきませんでした。もう一度お試しください。"
        },
        confirm: {
          rebuild: {
            title: "インデックスを再構築しますか？",
            message:
              "Mokun は現在のインデックスを削除し、すべてのフォルダを読み直します。時間がかかることがあり、完了するまで検索で見つかる内容が少なくなる場合があります。",
            confirm: "再構築"
          },
          clear: {
            title: "インデックスを削除しますか？",
            message:
              "Mokun はインデックスされた内容をすべて削除し、ディスク容量を解放します。再開するまでインデックスは一時停止のままです。",
            confirm: "削除"
          }
        },
        activity: {
          pausedHint: "再開するまでインデックスは一時停止のままです。",
          paused: "インデックス作成は一時停止中です",
          indexing: "インデックス作成中…",
          searchable: "{{total}} 個中 {{searchable}} 個のファイルがすでに検索できます。",
          looking: "フォルダを確認しています…"
        },
        files_other: "{{formatted}} 個のファイル",
        passages_other: "{{formatted}} 個の段落",
        minutesAgo_other: "{{count}} 分前",
        hoursAgo_other: "{{count}} 時間前",
        daysAgo_other: "{{count}} 日前"
      },
      mcpStatus: {
        connected: "接続済み",
        disabled: "コネクタ設定で無効",
        notConnected: "未接続",
        toolsConnected_other: "{{count}} 個のツール · 接続済み",
        toolsNotConnected_other: "{{count}} 個のツール · 未接続"
      },
      media: {
        noTranscript: "文字起こしはありません。",
        missingOn: "このフォルダはバックグラウンドで文字起こし中です。完了すると表示されます。",
        missingOff:
          "この録音についてエージェントに尋ねると Mokun が文字起こしします。フォルダの文字起こしをオンにすることもできます。"
      },
      office: {
        twin: "Mokun レイアウト",
        noPreview: "プレビューなし",
        noPreviewHere: "このファイルはここではプレビューできません。",
        pages_other: "{{count}} ページ"
      },
      officePack: {
        cost: "ダウンロード {{download}} · 約 {{disk}} のディスク容量が必要",
        unsupported:
          "{{device}}にはダウンロードがありません。LibreOffice をご自身でインストールしてください（例：システムのパッケージソースから）。その後、設定を開き直してください。",
        system: "{{device}}にインストールされている LibreOffice を使用します。",
        downloading: "ダウンロード中… {{total}} の {{percent}}%",
        installed: "インストール済み（LibreOffice {{version}}）。",
        failed: "前回のインストールに失敗しました：{{error}}",
        notInstalled: "インストールされていません。"
      },
      permissionRules: {
        source: {
          managed: "管理対象",
          user: "ユーザ",
          project: "プロジェクト",
          local: "ローカル",
          claudeImport: "Claude Code",
          session: "セッション"
        },
        decision: {
          deny: "拒否",
          ask: "確認",
          allow: "許可"
        },
        projectLocal: "プロジェクト（ローカル）",
        inSentence: {
          managed: "管理対象の",
          user: "ユーザの",
          project: "プロジェクトの",
          local: "プロジェクト（ローカル）の",
          claudeImport: "Claude Code の",
          session: "セッションの"
        },
        allowIgnored:
          "{{layer}} ファイルの許可ルールは無視されます。プロジェクトは自分自身にアクセス権を与えられません。許可ルールは「ユーザ」に追加してください。"
      },
      pet: {
        idle: "のんびり中",
        thinking: "考え中",
        working: "作業中",
        writing: "執筆中",
        waiting: "入力が必要",
        failed: "問題が発生しました",
        celebrating: "完了しました",
        sleeping: "お昼寝中"
      },
      platform: {
        revealWindows: "エクスプローラで表示",
        deviceWindows: "この PC",
        revealLinux: "ファイルで表示",
        deviceLinux: "このコンピュータ",
        revealMac: "Finder で表示",
        deviceMac: "この Mac",
        myDeviceWindows: "PC",
        myDeviceLinux: "コンピュータ",
        myDeviceMac: "Mac"
      },
      queue: {
        afterRun: "現在のタスクの後に実行",
        steering: "今すぐ送信中。エージェントが次のステップで読み取ります",
        unsupported: "このランタイムは送信待ちのメッセージを今すぐ送信できません",
        steerNow: "今すぐ送信：実行中のエージェントに次のステップで送信",
        attachmentsAfterRun: "添付ファイル付きのメッセージは現在のタスクの後に実行されます。",
        commandAfterRun: "コマンドは現在のタスクの後に実行されます。",
        goalAfterRun: "/goal メッセージは現在のタスクの後に実行されます。",
        mcpAfterRun: "コネクタを追加するメッセージは現在のタスクの後に実行されます。",
        notFound: "そのメッセージはすでに送信待ちから外れています。",
        failedReason: "今すぐ送信できませんでした：{{reason}}",
        failed: "メッセージを今すぐ送信できませんでした。"
      },
      table: {
        none: "表なし",
        noTable: "このファイルには表がありません。",
        defaultName: "表",
        footer: "{{rows}} · {{columns}}",
        footerPartial: "{{rows}} · {{columns}} · 先頭 {{shown}} 行を表示",
        rows_other: "{{count}} 行",
        columns_other: "{{count}} 列"
      },
      thinking: {
        level: {
          off: "オフ",
          deep: "じっくり",
          on: "オン",
          low: "低",
          medium: "中",
          minimal: "最小",
          auto: "自動"
        },
        subtitle: {
          auto: "より深い推論が役立つときを Mokun が判断します",
          off: "拡張推論を省いて素早く応答する",
          deep: "回答前にじっくり推論する",
          on: "思考を有効のままにする",
          light: "軽めの推論",
          balanced: "バランスの取れた推論",
          provider: "プロバイダの思考レベル"
        }
      },
      transcription: {
        underMinute: "1 分未満",
        minutes: "{{minutes}} 分",
        hours: "{{hours}} 時間",
        hoursMinutes: "{{hours}} 時間 {{minutes}} 分",
        summary: "{{files}} · {{duration}}",
        summaryAbout: "{{files}} · 約 {{duration}}",
        stateOn: "内容を検索できるよう、バックグラウンドで文字起こしします。",
        stateUnavailable: "検索できません。{{device}}には音声認識がありません（{{reason}}）。",
        unavailable: "利用不可",
        stateOff: "まだ検索できません。開いたときにだけ文字起こしされます。",
        lessThanMinute: "1 分未満",
        about: "約 {{duration}}",
        confirm:
          "{{summary}}。{{device}}での文字起こしには {{time}} かかり、バックグラウンドで実行されます。このフォルダの新しい録音も文字起こしされます。文字起こしは Mokun のキャッシュに保存され、フォルダは変更されません。ここでいつでもオフにできます。",
        recordings_other: "{{count}} 件の録音",
        recordingsMore_other: "{{count}} 件以上の録音"
      },
      unknownError: "不明なエラー",
      usage: {
        estimatedHint: "定価からの推定：プロバイダの報告値ではありません",
        estimated: "推定",
        estimatedSession: "推定（セッション）",
        reported: "プロバイダ報告値",
        reportedSession: "プロバイダ報告値（セッション）",
        tokenPair: "{{total}}（プロンプト {{prompt}} + 応答 {{completion}}）",
        incomplete: "不完全：一部のターンにプロバイダの使用量がありません"
      },
      zoom: {
        fit: "全体表示"
      },
      setupImport: {
        imported_other: "{{count}} 件を読み込みました",
        withUnchanged_other: "{{base}}、{{count}} 件は既存",
        withFailed_other: "{{base}}。{{count}} 件が失敗しました：{{error}}"
      }
    }
  }
};
