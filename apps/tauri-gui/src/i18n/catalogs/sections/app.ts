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
    settings: "Settings"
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
    approveHooks: "Failed to allow the hooks",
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
      video: "Saved the video as “{{name}}”.",
      sound: "Saved the sound as “{{name}}”."
    }
  },
  domain: {
    approval: {
      ask: {
        label: "Ask before edits",
        help: "Ask before file edits and commands that may change files"
      },
      acceptEdits: {
        label: "Accept edits",
        help: "File edits, deletes and sandboxed commands run; riskier actions ask"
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
      pullRequestReady: "#{{number}} is ready to merge.",
      pullRequestConflict: "#{{number}} needs you. It conflicts with its base branch.",
      pullRequestStuck: "#{{number}} needs you. Failed again after a fix: {{checks}}",
      stoppedEarly: "Stopped before finishing — open the chat to continue.",
      runFailed: "The run failed."
    },
    browser: {
      newTab: "New tab"
    },
    chat: {
      sendRejected: "Send rejected"
    },
    commands: {
      recent: "Recently used",
      skills: "Your skills",
      commands: "Commands",
      connections: "Connections"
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
        asleep: "Start it to send messages and run tools.",
        slow: "The runtime hasn't answered yet. Retry to start a new connection.",
        failed:
          "The connection to the Mokun runtime failed. Retry, or restart Mokun if it keeps failing.",
        incompatible:
          "The app and the runtime are different versions and need to match. Update or reinstall Mokun so both are the same version, then retry.",
        stopped: "This chat can't continue until the runtime runs again. Retry to connect.",
        otherVersion:
          "Another Mokun client with a different version serves this folder. Close it, or update both, then try again.",
        otherWithoutSandbox:
          "Another Mokun client has this folder open without the required command sandbox. Close it, then try again.",
        otherSilent:
          "Another Mokun client serves this folder but does not answer. Close it, then try again."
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
        loadingModel: "Loading the model…",
        waitingForModel: "Waiting for another chat to finish…",
        prefill: "Prefill {{percent}}%",
        awaitingPermission: "Waiting for your approval…",
        awaitingInput: "Waiting for your input…",
        failed: "Generation failed",
        stopped: "Stopped"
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
          p39: "Patience is a virtue they say…",
          p40: "Letting the useful answer surface…",
          p41: "Finding the crisp version…",
          p42: "Giving this a gentle shake…",
          p43: "Holding the thought up to the light…",
          p44: "Arranging the pieces quietly…",
          p45: "Looking for the satisfying shape…",
          p46: "Making room for nuance…",
          p47: "Choosing the helpful path…"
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
          p54: "Making the local model look fancy…",
          p55: "Loading curiosity…",
          p56: "Interrogating the stack trace…"
        },
        creative: {
          p1: "Summoning the muse…",
          p2: "Dipping pen in inspiration…",
          p3: "Words are finding their rhythm…",
          p4: "Letting creativity flow…",
          p5: "Weaving sentences together…",
          p6: "Drafting with care…",
          p7: "Trying an unexpected angle…",
          p8: "Sketching in broad strokes first…",
          p9: "Catching a spark before it fades…",
          p10: "Listening for the cadence…",
          p11: "Leaving room for a pleasant surprise…",
          p12: "Polishing the opening line…",
          p13: "Mixing familiar notes in a new way…",
          p14: "Editing out the clichés…"
        },
        explain: {
          p1: "Finding the clearest way to explain…",
          p2: "Building an intuition bridge…",
          p3: "Simplifying without losing the magic…",
          p4: "Making the complex feel friendly…",
          p5: "Choosing the right analogy…",
          p6: "Translating from expert to human…",
          p7: "Starting from the part that clicks…",
          p8: "Peeling away the jargon…",
          p9: "Picking an example that sticks…",
          p10: "Showing the why before the how…",
          p11: "Lining up the pieces in order…",
          p12: "Turning abstraction into a picture…",
          p13: "Keeping it crisp, not watered down…",
          p14: "Checking what a fresh eye needs…",
          p15: "Drawing the short path to “aha”…"
        },
        debug: {
          p1: "Putting on detective hat…",
          p2: "Following the trail of breadcrumbs…",
          p3: "Narrowing down suspects…",
          p4: "Reproducing the crime scene…",
          p5: "Isolating the troublemaker…",
          p6: "Checking the usual suspects…",
          p7: "Reading between the stack frames…",
          p8: "Dusting for subtle fingerprints…",
          p9: "Asking the bug what it wants…",
          p10: "Tracing the silent assumption…",
          p11: "Checking where state went sideways…",
          p12: "Turning on the workbench lamp…",
          p13: "Comparing what ran with what we meant…",
          p14: "Listening for the faint rattle…",
          p15: "Following the thread to its knot…"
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
          p9: "Giving the interface a small exhale…",
          p10: "Giving the type room to breathe…",
          p11: "Checking contrast and hierarchy…",
          p12: "Trimming anything that shouts…",
          p13: "Lining up the invisible grid…",
          p14: "Letting whitespace do the heavy lifting…",
          p15: "Tuning the micro-details…",
          p16: "Making the focal point unmistakable…"
        },
        performance: {
          p1: "Profiling the thought process…",
          p2: "Optimizing for clarity…",
          p3: "Reducing cognitive overhead…",
          p4: "Finding the hot path…",
          p5: "Trimming unnecessary cycles…",
          p6: "Caching the insight…",
          p7: "Measuring before optimizing…",
          p8: "Hunting down hidden allocations…",
          p9: "Checking what runs on every frame…",
          p10: "Spotting the real bottleneck…",
          p11: "Skipping work that is already done…",
          p12: "Shaving off the milliseconds…",
          p13: "Keeping the fast path lean…",
          p14: "Watching memory stay calm…"
        },
        data: {
          p1: "Crunching the numbers…",
          p2: "Finding patterns in the noise…",
          p3: "Letting the data tell its story…",
          p4: "Tabulating insights…",
          p5: "Running the mental spreadsheet…",
          p6: "Correlating the evidence…",
          p7: "Checking the outliers twice…",
          p8: "Separating signal from static…",
          p9: "Lining up the columns…",
          p10: "Checking whether the trend holds…",
          p11: "Turning rows into takeaways…",
          p12: "Watching out for skewed averages…",
          p13: "Grouping what belongs together…",
          p14: "Sanity-checking the totals…",
          p15: "Reading the shape of the curve…"
        },
        plan: {
          p1: "Sketching the blueprint…",
          p2: "Thinking architecturally…",
          p3: "Mapping the territory…",
          p4: "Considering trade-offs…",
          p5: "Drawing the big picture first…",
          p6: "Laying foundations carefully…",
          p7: "Ordering the steps cleanly…",
          p8: "Checking what depends on what…",
          p9: "Measuring twice before cutting…",
          p10: "Spotting the tricky corners early…",
          p11: "Keeping the first milestone small…",
          p12: "Sorting must-haves from nice-to-haves…",
          p13: "Checking the exit ramps…",
          p14: "Turning a big ask into clear moves…",
          p15: "Looking two turns ahead…"
        },
        communication: {
          p1: "Finding the right tone…",
          p2: "Drafting diplomatically…",
          p3: "Balancing warmth and clarity…",
          p4: "Choosing words with care…",
          p5: "Striking the right chord…",
          p6: "Composing thoughtfully…",
          p7: "Reading it out loud mentally…",
          p8: "Keeping it clear and kind…",
          p9: "Making the ask easy to answer…",
          p10: "Trimming filler words…",
          p11: "Putting the main point up front…",
          p12: "Checking how it lands…",
          p13: "Softening the sharp edges…",
          p14: "Keeping it brief and respectful…"
        },
        math: {
          p1: "Carrying the one…",
          p2: "Working through the logic…",
          p3: "Solving step by step…",
          p4: "Running mental calculations…",
          p5: "Checking the math twice…",
          p6: "Following the proof trail…",
          p7: "Keeping track of the minus signs…",
          p8: "Checking the units…",
          p9: "Simplifying the fraction…",
          p10: "Testing the boundary values…",
          p11: "Writing out the neat derivation…",
          p12: "Canceling out the extra terms…",
          p13: "Verifying the order of magnitude…",
          p14: "Closing the loop on the proof…"
        },
        recipe: {
          p1: "Preheating the idea oven…",
          p2: "Measuring ingredients carefully…",
          p3: "Letting the flavors mingle…",
          p4: "Tasting as we go…",
          p5: "Following the recipe of intuition…",
          p6: "Seasoning to perfection…",
          p7: "Checking what is in the pantry…",
          p8: "Balancing sweet, salty, and bright…",
          p9: "Timing the steps so nothing burns…",
          p10: "Keeping the prep tidy…",
          p11: "Tasting for a pinch of acid…",
          p12: "Letting it rest a moment…",
          p13: "Picking the simplest pan for the job…",
          p14: "Plating the instructions clearly…"
        },
        travel: {
          p1: "Unfolding the map…",
          p2: "Charting the course…",
          p3: "Exploring possibilities…",
          p4: "Packing ideas for the journey…",
          p5: "Checking all the routes…",
          p6: "Finding the scenic path…",
          p7: "Checking transfer times…",
          p8: "Leaving breathing room in the itinerary…",
          p9: "Looking for the neighborhood gems…",
          p10: "Grouping stops so you walk less…",
          p11: "Checking opening days and seasons…",
          p12: "Keeping a rainy-day backup handy…",
          p13: "Comparing train and flight times…",
          p14: "Pinning the stops on the map…"
        },
        health: {
          p1: "Taking a mindful breath…",
          p2: "Centering the response…",
          p3: "Stretching toward an answer…",
          p4: "Finding balance…",
          p5: "Listening to the body of evidence…",
          p6: "Flowing through ideas…",
          p7: "Keeping the pace sustainable…",
          p8: "Focusing on small, steady habits…",
          p9: "Checking recovery as well as effort…",
          p10: "Grounding advice in clear evidence…",
          p11: "Keeping it practical for real days…",
          p12: "Checking what fits your routine…",
          p13: "Listening for the gentle next step…",
          p14: "Clearing away the hype…"
        },
        music: {
          p1: "Finding the right tempo…",
          p2: "Harmonizing ideas…",
          p3: "Tuning into the right frequency…",
          p4: "Composing the answer…",
          p5: "Building to the chorus…",
          p6: "Mixing the tracks of thought…",
          p7: "Listening for the groove…",
          p8: "Checking the chord progression…",
          p9: "Letting the melody breathe…",
          p10: "Balancing bass and treble…",
          p11: "Counting in: one, two, three…",
          p12: "Warming up the instruments…",
          p13: "Finding the hook that stays…",
          p14: "Setting the dynamics…"
        },
        test: {
          p1: "Asserting correctness…",
          p2: "Running mental test suite…",
          p3: "Checking edge cases…",
          p4: "Verifying assumptions…",
          p5: "Green-lighting the logic…",
          p6: "Coverage: thinking…",
          p7: "Trying the empty input first…",
          p8: "Poking the off-by-one corners…",
          p9: "Checking that failures fail loudly…",
          p10: "Making sure nothing broke nearby…",
          p11: "Testing the path nobody expects…",
          p12: "Checking the happy path and the rainy one…",
          p13: "Keeping assertions sharp…",
          p14: "Re-running to be sure it is not luck…"
        },
        ai: {
          p1: "Thinking about thinking…",
          p2: "Meta-cognition engaged…",
          p3: "Layers of abstraction activating…",
          p4: "Tokens aligning meaningfully…",
          p5: "Attention mechanisms focusing…",
          p6: "Inference in progress…",
          p7: "Weighing the next token carefully…",
          p8: "Keeping context sharp…",
          p9: "Checking grounding before replying…",
          p10: "Letting the context window breathe…",
          p11: "Aligning intent with output…",
          p12: "Separating signal from probability…",
          p13: "Keeping the reasoning chain tidy…",
          p14: "Checking that the answer actually helps…"
        }
      }
    },
    git: {
      commit: "Commit",
      commitPush: "Commit and push",
      createPr: "Create PR",
      createDraftPr: "Create draft PR",
      fixCi: "Fix CI",
      viewPr: "View PR",
      rebaseUnfinished: "Rebase not finished",
      mergeUnfinished: "Merge not finished",
      cherryPickUnfinished: "Cherry-pick not finished",
      revertUnfinished: "Revert not finished",
      conflicts_one: "{{count}} conflict",
      conflicts_other: "{{count}} conflicts",
      rebaseFirst: "Finish or abort the rebase first."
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
      }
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
      deviceMac: "this Mac"
    },
    queue: {
      afterRun: "Runs after the current task",
      steering: "Received. Mokun reads it when the current step is done.",
      unsupported: "This runtime cannot send queued messages right away",
      steerNow: "Send now — Mokun takes this in after its current step",
      attachmentsAfterRun: "Messages with attachments run after the current task.",
      commandAfterRun: "Commands run after the current task.",
      goalAfterRun: "/goal messages run after the current task.",
      mcpAfterRun: "Messages that add connectors run after the current task.",
      notFound: "That message already left the queue.",
      failedReason: "Could not send it now: {{reason}}",
      failed: "Could not send the message now."
    },
    notebook: {
      unreadable: "This notebook cannot be shown."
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
      settings: "Einstellungen"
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
      approveHooks: "Hooks konnten nicht erlaubt werden",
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
        video: "Video als „{{name}}“ gespeichert.",
        sound: "Ton als „{{name}}“ gespeichert."
      }
    },
    domain: {
      approval: {
        ask: {
          label: "Vor Änderungen fragen",
          help: "Vor Dateiänderungen und Befehlen fragen, die Dateien ändern können"
        },
        acceptEdits: {
          label: "Änderungen annehmen",
          help: "Dateiänderungen, Löschungen und Befehle in der Sandbox laufen; riskantere Aktionen fragen nach"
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
        pullRequestReady: "#{{number}} kann gemergt werden.",
        pullRequestConflict:
          "#{{number}} braucht dich. Er steht im Konflikt mit seinem Basis-Branch.",
        pullRequestStuck:
          "#{{number}} braucht dich. Nach einer Korrektur erneut fehlgeschlagen: {{checks}}",
        stoppedEarly: "Vor dem Abschluss gestoppt – öffne den Chat, um fortzufahren.",
        runFailed: "Der Lauf ist fehlgeschlagen."
      },
      browser: {
        newTab: "Neuer Tab"
      },
      chat: {
        sendRejected: "Senden abgelehnt"
      },
      commands: {
        recent: "Zuletzt benutzt",
        skills: "Deine Skills",
        commands: "Befehle",
        connections: "Verbindungen"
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
          asleep: "Starte das Projekt, um Nachrichten zu senden und Tools auszuführen.",
          slow: "Die Runtime hat noch nicht geantwortet. Versuche es erneut, um eine neue Verbindung aufzubauen.",
          failed:
            "Die Verbindung zur Mokun-Runtime ist fehlgeschlagen. Versuche es erneut oder starte Mokun neu, wenn es weiter fehlschlägt.",
          incompatible:
            "App und Runtime haben unterschiedliche Versionen, müssen aber übereinstimmen. Aktualisiere oder installiere Mokun neu, damit beide dieselbe Version haben, und versuche es dann erneut.",
          stopped:
            "Dieser Chat kann erst weitergehen, wenn die Runtime wieder läuft. Versuche erneut, dich zu verbinden.",
          otherVersion:
            "Ein anderer Mokun-Client in einer anderen Version nutzt diesen Ordner. Schließe ihn oder aktualisiere beide und versuche es erneut.",
          otherWithoutSandbox:
            "Ein anderer Mokun-Client hat diesen Ordner ohne die erforderliche Befehls-Sandbox geöffnet. Schließe ihn und versuche es erneut.",
          otherSilent:
            "Ein anderer Mokun-Client nutzt diesen Ordner, antwortet aber nicht. Schließe ihn und versuche es erneut."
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
          loadingModel: "Modell wird geladen…",
          waitingForModel: "Wartet, bis ein anderer Chat fertig ist…",
          prefill: "Prefill {{percent}} %",
          awaitingPermission: "Wartet auf deine Freigabe…",
          awaitingInput: "Wartet auf deine Eingabe…",
          failed: "Erzeugung fehlgeschlagen",
          stopped: "Gestoppt"
        },
        phrases: {
          chat: {
            p1: "Sammle Gedanken…",
            p2: "Denke das in Ruhe durch…",
            p3: "Wäge die Möglichkeiten ab…",
            p4: "Lasse mir das durch den Kopf gehen…",
            p5: "Formuliere die Antwort…",
            p6: "Suche den besten Blickwinkel…",
            p7: "Verbinde die Punkte…",
            p8: "Schreibe eine durchdachte Antwort…",
            p9: "Wäge verschiedene Sichtweisen ab…",
            p10: "Lasse die Ideen kurz ziehen…",
            p11: "Gehe der Frage auf den Grund…",
            p12: "Drehe und wende den Gedanken…",
            p13: "Schaue mir alle Seiten an…",
            p14: "Feile an einer guten Antwort…",
            p15: "Setze das Puzzle zusammen…",
            p16: "Da braut sich was Gutes zusammen…",
            p17: "Rühre die Ideen ordentlich durch…",
            p18: "Entwirre die Gedanken…",
            p19: "Stöbere im Wissensschatz…",
            p20: "Gebe der Antwort den letzten Schliff…",
            p21: "Bringe die Ideen auf Betriebstemperatur…",
            p22: "Befrage die Kristallkugel…",
            p23: "Ziehe ein kleines Orakel zu Rate…",
            p24: "Zünde die Denkerkerze an…",
            p25: "Hole die besten Antworten hervor…",
            p26: "Schlage eine frische Seite auf…",
            p27: "Spitze den Bleistift an…",
            p28: "Blättere durch meine Notizen…",
            p29: "Stelle mich auf die richtige Wellenlänge ein…",
            p30: "Die ersten Ideen sprießen schon…",
            p31: "Moment, die Frage ist richtig gut…",
            p32: "Das wird spannend…",
            p33: "Oh, dazu fällt mir einiges ein…",
            p34: "Spannende Frage…",
            p35: "Lasse mir kurz Zeit für eine saubere Antwort…",
            p36: "Bringe meine Ideen in Reih und Glied…",
            p37: "Einmal tief durchatmen…",
            p38: "Blende alles andere aus…",
            p39: "Gut Ding will Weile haben…",
            p40: "Schäle den wirklich hilfreichen Kern heraus…",
            p41: "Bringe es auf den Punkt…",
            p42: "Rüttle die Gedanken kurz wach…",
            p43: "Halte den Gedanken kurz ans Licht…",
            p44: "Ordne alles in Ruhe…",
            p45: "Suche die stimmigste Form…",
            p46: "Lasse Platz für die feinen Zwischentöne…",
            p47: "Wähle den Weg, der dich am weitesten bringt…"
          },
          code: {
            p1: "Initialisiere Kontext-Matrix…",
            p2: "Kalibriere Syntax-Sensoren…",
            p3: "Lade neuronale Toolchain…",
            p4: "Synchronisiere Runtime-Module…",
            p5: "Kompiliere gute Laune…",
            p6: "Lese den Stacktrace mit Gefühl…",
            p7: "Baue eine kleine Test-Realität…",
            p8: "Wecke den Quellcode sanft auf…",
            p9: "Versorge die Runtime mit Koffein…",
            p10: "Zähme den Abhängigkeitsgraphen…",
            p11: "Verhandle Ordnung aus dem Chaos…",
            p12: "Sortiere Token mit Sorgfalt…",
            p13: "Flüstere dem Syntaxbaum Optimierungen zu…",
            p14: "Die CPU dehnt sich schon mal warm…",
            p15: "Der Arbeitsspeicher macht sich bereit…",
            p16: "Befrage die Exceptions…",
            p17: "Das Build-System meditiert kurz…",
            p18: "Die API antwortet gemächlich, aber ehrlich…",
            p19: "Die Module begrüßen sich höflich…",
            p20: "Die Runtime krempelt die Ärmel hoch…",
            p21: "Der Garbage Collector räumt leise auf…",
            p22: "Die Bits diskutieren über Architektur…",
            p23: "Der Cache erinnert sich dunkel…",
            p24: "Der Optimizer streckt sich noch kurz…",
            p25: "Der Code gewöhnt sich an Gesellschaft…",
            p26: "Die Funktionen üben Teamwork…",
            p27: "Kartiere den Abhängigkeitsdschungel…",
            p28: "Die Imports suchen ihren Platz…",
            p29: "Prüfe den Build-Plan auf Herz und Nieren…",
            p30: "Die Tests suchen nach dem tieferen Sinn…",
            p31: "Die CI-Pipeline tastet sich vor…",
            p32: "Das Deployment setzt schon mal den Helm auf…",
            p33: "Produktion schaut etwas misstrauisch…",
            p34: "Die Logs führen fleißig Tagebuch…",
            p35: "Refaktorisiere die Wirklichkeit…",
            p36: "Frage git blame fürs Universum…",
            p37: "Löse Merge-Konflikte mit dem Schicksal…",
            p38: "npm install geduld…",
            p39: "Rebase auf gute Vorsätze…",
            p40: "Jage den Linter über die Gedanken…",
            p41: "Verpacke die Antwort im Container…",
            p42: "Starte ein paar Worker-Threads…",
            p43: "Warte mit await auf Klarheit…",
            p44: "Befülle den Antwort-Cache…",
            p45: "Gehe die Möglichkeiten rekursiv durch…",
            p46: "Packe Optionals vorsichtig aus…",
            p47: "Entprelle den ersten Eindruck…",
            p48: "Gehirnzellen im Hot-Reload…",
            p49: "Patche die Stimmigkeit…",
            p50: "Prüfe die kniffligen Randfälle…",
            p51: "Glätte den holprigen Branch…",
            p52: "Gönne dem Compiler kurz Luft…",
            p53: "Prüfe das kleine Scharnier im Detail…",
            p54: "Hole das Beste aus dem lokalen Modell raus…",
            p55: "Lade Neugier nach…",
            p56: "Nehme den Stacktrace ins Kreuzverhör…"
          },
          creative: {
            p1: "Rufe die Muse herbei…",
            p2: "Tauche die Feder in frische Tinte…",
            p3: "Die Sätze finden ihren Rhythmus…",
            p4: "Lasse der Kreativität freien Lauf…",
            p5: "Verwebe die Sätze sauber miteinander…",
            p6: "Entwerfe mit Sorgfalt…",
            p7: "Probiere einen unerwarteten Blickwinkel…",
            p8: "Skizziere erst in groben Strichen…",
            p9: "Fange einen Funken ein…",
            p10: "Lausche auf den Sprachrhythmus…",
            p11: "Lasse Raum für eine gute Überraschung…",
            p12: "Feile am ersten Satz…",
            p13: "Kombiniere Vertrautes neu…",
            p14: "Streiche die Klischees…"
          },
          explain: {
            p1: "Suche die verständlichste Erklärung…",
            p2: "Schlage eine Brücke zum Aha-Moment…",
            p3: "Mache es einfach, ohne das Wesentliche zu verlieren…",
            p4: "Mache Komplexes leicht verdaulich…",
            p5: "Suche den passenden Vergleich…",
            p6: "Übersetze aus dem Fachchinesisch…",
            p7: "Beginne dort, wo es Klick macht…",
            p8: "Schäle den Fachjargon ab…",
            p9: "Wähle ein Beispiel, das hängen bleibt…",
            p10: "Zeige erst das Warum, dann das Wie…",
            p11: "Lege die Bausteine der Reihe nach hin…",
            p12: "Mache aus Theorie ein klares Bild…",
            p13: "Halte es knapp, ohne zu verwässern…",
            p14: "Prüfe, was ein frischer Blick braucht…",
            p15: "Zeichne den kurzen Weg zum Aha-Moment…"
          },
          debug: {
            p1: "Setze die Detektivmütze auf…",
            p2: "Folge der Spur…",
            p3: "Grenze die Ursachen ein…",
            p4: "Stelle den Ablauf Schritt für Schritt nach…",
            p5: "Kreise den Störenfried ein…",
            p6: "Prüfe die üblichen Verdächtigen…",
            p7: "Lese zwischen den Stack-Frames…",
            p8: "Suche nach feinen Spuren…",
            p9: "Frage den Bug, was er will…",
            p10: "Prüfe die versteckten Annahmen…",
            p11: "Prüfe, wo der Zustand abgebogen ist…",
            p12: "Knipse die Werkbanklampe an…",
            p13: "Vergleiche Ablauf und Absicht…",
            p14: "Lausche nach dem leisen Klappern…",
            p15: "Folge dem Faden bis zum Knoten…"
          },
          design: {
            p1: "Skizziere in Pixeln…",
            p2: "Richte alles stimmig aus…",
            p3: "Suche den perfekten Farbton…",
            p4: "Feile am Gesamteindruck…",
            p5: "Bringe Form und Funktion in Balance…",
            p6: "Schleife die Details auf den Pixel genau…",
            p7: "Bringe Ruhe ins Layout…",
            p8: "Suche einen ruhigeren Rhythmus…",
            p9: "Gebe dem Layout Luft zum Atmen…",
            p10: "Gebe der Schrift Raum zum Atmen…",
            p11: "Prüfe Kontrast und Hierarchie…",
            p12: "Streiche alles, was zu laut ist…",
            p13: "Richte das unsichtbare Raster aus…",
            p14: "Lasse den Weißraum wirken…",
            p15: "Feile an den feinen Details…",
            p16: "Mache den Fokus unverkennbar…"
          },
          performance: {
            p1: "Messe den Denkprozess durch…",
            p2: "Optimiere auf maximale Klarheit…",
            p3: "Streiche unnötigen Ballast…",
            p4: "Suche den schnellsten Pfad…",
            p5: "Spare unnötige Ehrenrunden…",
            p6: "Lege die Erkenntnis im Cache ab…",
            p7: "Messe zuerst, bevor ich optimiere…",
            p8: "Suche nach versteckten Allokationen…",
            p9: "Prüfe, was in jedem Frame läuft…",
            p10: "Finde den echten Flaschenhals…",
            p11: "Spare mir Arbeit, die schon erledigt ist…",
            p12: "Feile an den Millisekunden…",
            p13: "Halte den schnellen Pfad schlank…",
            p14: "Achte darauf, dass der Speicher ruhig bleibt…"
          },
          data: {
            p1: "Rechne die Zahlen durch…",
            p2: "Suche Muster im Rauschen…",
            p3: "Lasse die Zahlen sprechen…",
            p4: "Stelle die Ergebnisse sauber zusammen…",
            p5: "Rechne die Tabelle im Kopf durch…",
            p6: "Gleiche die Fakten miteinander ab…",
            p7: "Prüfe die Ausreißer doppelt…",
            p8: "Trenne Signal von Rauschen…",
            p9: "Richte die Spalten sauber aus…",
            p10: "Prüfe, ob der Trend standhält…",
            p11: "Mache aus Zeilen klare Erkenntnisse…",
            p12: "Achte auf verzerrte Durchschnitte…",
            p13: "Gruppiere, was zusammengehört…",
            p14: "Prüfe die Summen auf Plausibilität…",
            p15: "Lese den Verlauf der Kurve…"
          },
          plan: {
            p1: "Skizziere den Fahrplan…",
            p2: "Denke an die große Struktur…",
            p3: "Verschaffe mir einen Überblick…",
            p4: "Wäge Vor- und Nachteile ab…",
            p5: "Zeichne erst das große Bild…",
            p6: "Lege ein solides Fundament…",
            p7: "Bringe die Schritte in eine klare Reihenfolge…",
            p8: "Prüfe, was wovon abhängt…",
            p9: "Prüfe zweimal, bevor es losgeht…",
            p10: "Erkenne die kniffligen Ecken früh…",
            p11: "Halte den ersten Meilenstein schlank…",
            p12: "Trenne Pflicht von Kür…",
            p13: "Prüfe die Ausweichmöglichkeiten…",
            p14: "Zerlege das Große in klare Schritte…",
            p15: "Denke zwei Züge voraus…"
          },
          communication: {
            p1: "Treffe den richtigen Ton…",
            p2: "Formuliere mit Fingerspitzengefühl…",
            p3: "Verbinde Klarheit mit Wärme…",
            p4: "Wähle die Worte mit Bedacht…",
            p5: "Treffe genau den richtigen Punkt…",
            p6: "Formuliere in aller Ruhe…",
            p7: "Lese es im Kopf einmal laut vor…",
            p8: "Halte es klar und freundlich…",
            p9: "Formuliere die Bitte leicht beantwortbar…",
            p10: "Streiche Füllwörter…",
            p11: "Stelle die Kernaussage nach vorn…",
            p12: "Prüfe, wie es beim Gegenüber ankommt…",
            p13: "Glätte die harten Kanten…",
            p14: "Halte es kurz und wertschätzend…"
          },
          math: {
            p1: "Eins im Sinn…",
            p2: "Gehe die Logik sauber durch…",
            p3: "Löse Schritt für Schritt…",
            p4: "Rechne kurz im Kopf nach…",
            p5: "Rechne sicherheitshalber zweimal nach…",
            p6: "Prüfe den Beweisweg…",
            p7: "Behalte die Vorzeichen im Blick…",
            p8: "Prüfe die Einheiten…",
            p9: "Kürze den Bruch…",
            p10: "Prüfe die Grenzwerte…",
            p11: "Schreibe die Herleitung sauber auf…",
            p12: "Streiche überflüssige Terme weg…",
            p13: "Prüfe die Größenordnung…",
            p14: "Schließe den Beweis sauber ab…"
          },
          recipe: {
            p1: "Heize schon mal vor…",
            p2: "Messe die Zutaten genau ab…",
            p3: "Lasse die Aromen kurz ziehen…",
            p4: "Schmecke zwischendurch ab…",
            p5: "Koche nach Bauchgefühl…",
            p6: "Schmecke perfekt ab…",
            p7: "Schaue, was im Vorratsschrank steht…",
            p8: "Balanciere Süße, Salz und Frische…",
            p9: "Stimme das Timing ab, damit nichts anbrennt…",
            p10: "Halte die Vorbereitung übersichtlich…",
            p11: "Prüfe, ob ein Spritzer Säure fehlt…",
            p12: "Lasse es kurz durchziehen…",
            p13: "Wähle die einfachste Pfanne dafür…",
            p14: "Richte die Schritte appetitlich an…"
          },
          travel: {
            p1: "Falte die Karte auf…",
            p2: "Stecke die Route ab…",
            p3: "Lote die Möglichkeiten aus…",
            p4: "Packe gute Ideen ein…",
            p5: "Prüfe alle Wege…",
            p6: "Suche den schönsten Weg…",
            p7: "Prüfe die Umsteigezeiten…",
            p8: "Lasse Luft im Reiseplan…",
            p9: "Suche nach den kleinen Viertel-Tipps…",
            p10: "Gruppiere Stopps für kurze Wege…",
            p11: "Prüfe Öffnungszeiten und Saison…",
            p12: "Halte eine Regenwetter-Alternative bereit…",
            p13: "Vergleiche Bahn- und Flugzeiten…",
            p14: "Stecke die Stationen auf der Karte ab…"
          },
          health: {
            p1: "Atme bewusst durch…",
            p2: "Bringe die Antwort ins Gleichgewicht…",
            p3: "Strecke mich nach der besten Antwort…",
            p4: "Suche die richtige Balance…",
            p5: "Höre aufmerksam auf die Faktenlage…",
            p6: "Lasse die Gedanken fließen…",
            p7: "Achte auf ein machbares Tempo…",
            p8: "Setze auf kleine, verlässliche Gewohnheiten…",
            p9: "Denke an Erholung genauso wie an Einsatz…",
            p10: "Stütze die Hinweise auf klare Belege…",
            p11: "Halte es alltagstauglich…",
            p12: "Prüfe, was in deinen Alltag passt…",
            p13: "Suche nach dem stimmigen nächsten Schritt…",
            p14: "Räume mit Mythen auf…"
          },
          music: {
            p1: "Suche das passende Tempo…",
            p2: "Stimme die Ideen aufeinander ab…",
            p3: "Stimme mich fein ein…",
            p4: "Komponiere die Antwort…",
            p5: "Steuere auf den Kern zu…",
            p6: "Mische die Gedankenspuren ab…",
            p7: "Spüre dem Groove nach…",
            p8: "Prüfe die Akkordfolge…",
            p9: "Lasse die Melodie atmen…",
            p10: "Stimme Bass und Höhen ab…",
            p11: "Zähle ein: eins, zwei, drei…",
            p12: "Stimme die Instrumente…",
            p13: "Suche die Melodie, die bleibt…",
            p14: "Feile an der Dynamik…"
          },
          test: {
            p1: "Prüfe auf Korrektheit…",
            p2: "Lasse die Tests im Kopf laufen…",
            p3: "Prüfe die Grenzfälle…",
            p4: "Prüfe die Annahmen…",
            p5: "Prüfe, ob alles auf Grün steht…",
            p6: "Abdeckung: denke nach…",
            p7: "Teste zuerst die leere Eingabe…",
            p8: "Klopfe die Off-by-one-Ecken ab…",
            p9: "Prüfe, ob Fehler klar gemeldet werden…",
            p10: "Stelle sicher, dass nebenan nichts bricht…",
            p11: "Teste den Pfad, mit dem niemand rechnet…",
            p12: "Prüfe den Idealfall und den Ernstfall…",
            p13: "Halte die Prüfungen präzise…",
            p14: "Prüfe erneut, damit es kein Zufall ist…"
          },
          ai: {
            p1: "Denke übers Denken nach…",
            p2: "Metakognition läuft…",
            p3: "Abstraktionsebenen fahren hoch…",
            p4: "Token reihen sich sinnvoll aneinander…",
            p5: "Attention-Schichten fokussieren…",
            p6: "Inferenz läuft…",
            p7: "Wäge das nächste Token sorgfältig ab…",
            p8: "Halte den Kontext scharf…",
            p9: "Prüfe die Faktenbasis vor der Antwort…",
            p10: "Lasse das Kontextfenster durchatmen…",
            p11: "Stimme Absicht und Ausgabe ab…",
            p12: "Trenne Substanz von bloßer Wahrscheinlichkeit…",
            p13: "Halte die Gedankenkette sauber…",
            p14: "Prüfe, ob die Antwort wirklich weiterhilft…"
          }
        }
      },
      git: {
        commit: "Commit",
        commitPush: "Commit und Push",
        createPr: "PR erstellen",
        createDraftPr: "Entwurfs-PR erstellen",
        fixCi: "CI reparieren",
        viewPr: "PR anzeigen",
        rebaseUnfinished: "Rebase nicht abgeschlossen",
        mergeUnfinished: "Merge nicht abgeschlossen",
        cherryPickUnfinished: "Cherry-Pick nicht abgeschlossen",
        revertUnfinished: "Revert nicht abgeschlossen",
        conflicts_one: "{{count}} Konflikt",
        conflicts_other: "{{count}} Konflikte",
        rebaseFirst: "Schließe den Rebase zuerst ab oder brich ihn ab."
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
          "Frage den Agenten nach dieser Aufnahme, dann transkribiert Mokun sie – oder schalte die Transkription für ihren Ordner ein."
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
          "Auf {{device}} gibt es keinen Download. Installiere LibreOffice selbst, zum Beispiel aus den Paketquellen deines Systems, und öffne die Einstellungen erneut.",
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
        }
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
        deviceMac: "diesem Mac"
      },
      queue: {
        afterRun: "Läuft nach der aktuellen Aufgabe",
        steering: "Angekommen. Mokun liest es, sobald der aktuelle Schritt fertig ist.",
        unsupported: "Diese Runtime kann wartende Nachrichten nicht jetzt berücksichtigen",
        steerNow: "Jetzt berücksichtigen – Mokun liest es nach dem aktuellen Schritt",
        attachmentsAfterRun: "Nachrichten mit Anhängen laufen nach der aktuellen Aufgabe.",
        commandAfterRun: "Befehle laufen nach der aktuellen Aufgabe.",
        goalAfterRun: "/goal-Nachrichten laufen nach der aktuellen Aufgabe.",
        mcpAfterRun: "Nachrichten, die Connectors hinzufügen, laufen nach der aktuellen Aufgabe.",
        notFound: "Diese Nachricht ist nicht mehr in der Warteschlange.",
        failedReason: "Nicht berücksichtigt: {{reason}}",
        failed: "Die Nachricht konnte nicht jetzt berücksichtigt werden."
      },
      notebook: {
        unreadable: "Dieses Notizbuch lässt sich nicht anzeigen."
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
      settings: "Ajustes"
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
      approveHooks: "No se pudieron permitir los hooks",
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
        video: "Video guardado como «{{name}}».",
        sound: "Sonido guardado como «{{name}}»."
      }
    },
    domain: {
      approval: {
        ask: {
          label: "Preguntar antes de editar",
          help: "Preguntar antes de editar archivos o ejecutar comandos que puedan cambiarlos"
        },
        acceptEdits: {
          label: "Aceptar ediciones",
          help: "Las ediciones, las eliminaciones y los comandos en la sandbox se ejecutan; las acciones más arriesgadas piden confirmación"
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
        pullRequestReady: "#{{number}} está listo para fusionarse.",
        pullRequestConflict: "#{{number}} te necesita. Tiene conflictos con su rama base.",
        pullRequestStuck:
          "#{{number}} te necesita. Volvió a fallar tras una corrección: {{checks}}",
        stoppedEarly: "Se detuvo antes de terminar: abre el chat para continuar.",
        runFailed: "La ejecución falló."
      },
      browser: {
        newTab: "Nueva pestaña"
      },
      chat: {
        sendRejected: "Envío rechazado"
      },
      commands: {
        recent: "Usados hace poco",
        skills: "Tus skills",
        commands: "Comandos",
        connections: "Conexiones"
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
          asleep: "Inícialo para enviar mensajes y usar herramientas.",
          slow: "El runtime aún no ha respondido. Reintenta para iniciar una nueva conexión.",
          failed:
            "Falló la conexión con el runtime de Mokun. Reintenta o reinicia Mokun si sigue fallando.",
          incompatible:
            "La app y el runtime tienen versiones distintas y deben coincidir. Actualiza o reinstala Mokun para que ambos tengan la misma versión y vuelve a intentarlo.",
          stopped:
            "Este chat no puede continuar hasta que el runtime vuelva a ejecutarse. Reintenta para conectar.",
          otherVersion:
            "Otro cliente de Mokun con una versión distinta está usando esta carpeta. Ciérralo o actualiza ambos e inténtalo de nuevo.",
          otherWithoutSandbox:
            "Otro cliente de Mokun tiene abierta esta carpeta sin la sandbox de comandos obligatoria. Ciérralo e inténtalo de nuevo.",
          otherSilent:
            "Otro cliente de Mokun está usando esta carpeta, pero no responde. Ciérralo e inténtalo de nuevo."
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
          loadingModel: "Cargando el modelo…",
          waitingForModel: "Esperando a que termine otro chat…",
          prefill: "Prefill {{percent}} %",
          awaitingPermission: "Esperando tu aprobación…",
          awaitingInput: "Esperando tu respuesta…",
          failed: "Error de generación",
          stopped: "Detenido"
        },
        phrases: {
          chat: {
            p1: "Ordenando ideas…",
            p2: "Analizándolo con calma…",
            p3: "Explorando opciones…",
            p4: "Dándole unas vueltas…",
            p5: "Dando forma a las palabras…",
            p6: "Buscando el mejor enfoque…",
            p7: "Atando cabos…",
            p8: "Preparando una respuesta bien pensada…",
            p9: "Sopesando puntos de vista…",
            p10: "Dejando madurar las ideas…",
            p11: "Indagando en tu pregunta…",
            p12: "Mirándolo desde distintos lados…",
            p13: "Revisándolo desde todos los ángulos…",
            p14: "Puliendo una buena respuesta…",
            p15: "Armando el rompecabezas…",
            p16: "Preparando algo bueno…",
            p17: "Mezclando buenas ideas…",
            p18: "Desenredando ideas…",
            p19: "Rebuscando entre lo que sé…",
            p20: "Dándole los últimos retoques…",
            p21: "Poniendo las ideas a punto…",
            p22: "Consultando la bola de cristal…",
            p23: "Consultando al oráculo…",
            p24: "Encendiendo la chispa de las ideas…",
            p25: "Desempolvando las mejores respuestas…",
            p26: "Abriendo una página en blanco…",
            p27: "Sacando punta al lápiz…",
            p28: "Hojear notas mentales…",
            p29: "Sintonizando la frecuencia creativa…",
            p30: "Ya empiezan a brotar las ideas…",
            p31: "Un segundo, esta pregunta está muy buena…",
            p32: "Esto se pone interesante…",
            p33: "Uy, sobre esto tengo varias ideas…",
            p34: "Interesante planteamiento…",
            p35: "Déjame pensarlo como se merece…",
            p36: "Poniendo orden a tanto entusiasmo…",
            p37: "Respirando hondo antes de empezar…",
            p38: "Entrando en plena concentración…",
            p39: "Lo bueno se hace esperar…",
            p40: "Dejando salir lo más útil…",
            p41: "Buscando la versión más clara y directa…",
            p42: "Agitando un poco las ideas…",
            p43: "Mirando la idea a contraluz…",
            p44: "Colocando cada pieza en su sitio…",
            p45: "Buscando la forma que mejor encaje…",
            p46: "Dejando espacio para los matices…",
            p47: "Eligiendo el camino más útil…"
          },
          code: {
            p1: "Inicializando matriz de contexto…",
            p2: "Calibrando sensores de sintaxis…",
            p3: "Cargando toolchain neuronal…",
            p4: "Sincronizando módulos del runtime…",
            p5: "Compilando buena vibra…",
            p6: "Leyendo el stack trace con empatía…",
            p7: "Construyendo una realidad temporal…",
            p8: "Despertando al código fuente…",
            p9: "Inyectando cafeína al runtime…",
            p10: "Domando el grafo de dependencias…",
            p11: "Negociando orden en medio del caos…",
            p12: "Ordenando tokens con cuidado…",
            p13: "Susurrando optimizaciones al AST…",
            p14: "La CPU está haciendo calentamiento…",
            p15: "La memoria se está preparando…",
            p16: "Interrogando a las excepciones…",
            p17: "El sistema de build está meditando…",
            p18: "La API responde despacio, pero con sinceridad…",
            p19: "Los módulos se saludan con cortesía…",
            p20: "El runtime se arremanga para trabajar…",
            p21: "El recolector de basura ordena en silencio…",
            p22: "Los bits debaten sobre arquitectura…",
            p23: "La caché recuerda vagamente…",
            p24: "El optimizador despierta poco a poco…",
            p25: "El código está aprendiendo a convivir…",
            p26: "Las funciones practican trabajo en equipo…",
            p27: "Trazando el mapa de la jungla de dependencias…",
            p28: "Los imports están encontrando su lugar…",
            p29: "Revisando el plan de build a conciencia…",
            p30: "Los tests buscan su razón de ser…",
            p31: "La pipeline de CI arranca con cautela…",
            p32: "El despliegue se está poniendo el casco…",
            p33: "Producción mira de reojo con sospecha…",
            p34: "Los logs escriben su diario…",
            p35: "Refactorizando la realidad…",
            p36: "Haciendo git blame al universo…",
            p37: "Resolviendo conflictos de merge con el destino…",
            p38: "npm install paciencia…",
            p39: "Haciendo rebase sobre buenas intenciones…",
            p40: "Pasando el linter a las ideas…",
            p41: "Empaquetando la respuesta en un contenedor…",
            p42: "Lanzando hilos de trabajo…",
            p43: "Haciendo await a la promesa de claridad…",
            p44: "Hidratando la caché de respuestas…",
            p45: "Recorriendo posibilidades de forma recursiva…",
            p46: "Desempaquetando opcionales con cuidado…",
            p47: "Aplicando debounce a la primera impresión…",
            p48: "Recargando neuronas en caliente…",
            p49: "Afinando la coherencia…",
            p50: "Revisando las aristas…",
            p51: "Puliendo una rama rebelde…",
            p52: "Dejando respirar al compilador…",
            p53: "Inspeccionando el detalle clave…",
            p54: "Sacándole brillo al modelo local…",
            p55: "Cargando curiosidad…",
            p56: "Interrogando al stack trace…"
          },
          creative: {
            p1: "Invocando a las musas…",
            p2: "Mojando la pluma en inspiración…",
            p3: "Las palabras están encontrando su ritmo…",
            p4: "Dejando fluir la creatividad…",
            p5: "Tejiendo las frases con cuidado…",
            p6: "Redactando con esmero…",
            p7: "Probando un enfoque inesperado…",
            p8: "Bocetando primero a grandes rasgos…",
            p9: "Atrapando una buena chispa…",
            p10: "Buscando la cadencia justa…",
            p11: "Dejando espacio para una buena sorpresa…",
            p12: "Puliendo la primera frase…",
            p13: "Combinando lo conocido de una forma nueva…",
            p14: "Quitando los clichés…"
          },
          explain: {
            p1: "Buscando la forma más clara de explicarlo…",
            p2: "Tendiendo un puente hacia lo esencial…",
            p3: "Simplificando sin perder lo importante…",
            p4: "Haciendo accesible lo complejo…",
            p5: "Eligiendo la mejor analogía…",
            p6: "Traduciendo de jerga técnica a lenguaje claro…",
            p7: "Empezando por la parte que más aclara…",
            p8: "Quitando la jerga innecesaria…",
            p9: "Eligiendo un ejemplo fácil de recordar…",
            p10: "Mostrando el porqué antes del cómo…",
            p11: "Colocando las piezas en orden…",
            p12: "Convirtiendo lo abstracto en una imagen clara…",
            p13: "Manteniéndolo claro sin perder rigor…",
            p14: "Pensando en qué ayuda a verlo por primera vez…",
            p15: "Trazando el camino corto hacia la idea clave…"
          },
          debug: {
            p1: "Poniéndome la lupa de detective…",
            p2: "Siguiendo el rastro de pistas…",
            p3: "Reduciendo la lista de sospechosos…",
            p4: "Reconstruyendo lo ocurrido…",
            p5: "Aislando al causante del problema…",
            p6: "Revisando a los sospechosos habituales…",
            p7: "Leyendo entre líneas del stack…",
            p8: "Buscando huellas sutiles…",
            p9: "Preguntándole al bug qué quiere…",
            p10: "Rastreando la suposición oculta…",
            p11: "Rastreando dónde se desvió el estado…",
            p12: "Encendiendo la lámpara de trabajo…",
            p13: "Comparando lo que pasó con lo esperado…",
            p14: "Escuchando de dónde viene el ruido…",
            p15: "Siguiendo el hilo hasta el nudo…"
          },
          design: {
            p1: "Bocetando en píxeles…",
            p2: "Alineando cada detalle…",
            p3: "Eligiendo el tono ideal…",
            p4: "Ajustando hasta que se sienta perfecto…",
            p5: "Equilibrando forma y función…",
            p6: "Puliendo cada detalle al píxel…",
            p7: "Limpiando el ruido visual…",
            p8: "Buscando un ritmo más sereno…",
            p9: "Dándole un respiro a la interfaz…",
            p10: "Dándole aire a la tipografía…",
            p11: "Revisando contraste y jerarquía…",
            p12: "Quitando todo lo que sobra…",
            p13: "Ajustando la cuadrícula invisible…",
            p14: "Dejando que el espacio en blanco trabaje…",
            p15: "Afinando los pequeños detalles…",
            p16: "Dejando claro el punto focal…"
          },
          performance: {
            p1: "Perfilando el proceso…",
            p2: "Optimizando para mayor claridad…",
            p3: "Quitando peso innecesario…",
            p4: "Buscando la ruta crítica…",
            p5: "Recortando pasos innecesarios…",
            p6: "Guardando la clave en caché…",
            p7: "Midiendo antes de optimizar…",
            p8: "Buscando asignaciones ocultas…",
            p9: "Revisando qué se ejecuta en cada fotograma…",
            p10: "Localizando el verdadero cuello de botella…",
            p11: "Evitando repetir trabajo ya hecho…",
            p12: "Recortando milisegundos…",
            p13: "Manteniendo ligera la ruta rápida…",
            p14: "Vigilando que la memoria se mantenga estable…"
          },
          data: {
            p1: "Procesando los números…",
            p2: "Buscando patrones entre los datos…",
            p3: "Dejando que los datos hablen…",
            p4: "Organizando los hallazgos…",
            p5: "Haciendo las cuentas en mente…",
            p6: "Cruzando los datos…",
            p7: "Revisando dos veces los valores atípicos…",
            p8: "Separando la señal del ruido…",
            p9: "Alineando las columnas…",
            p10: "Comprobando si la tendencia se sostiene…",
            p11: "Convirtiendo filas en conclusiones…",
            p12: "Cuidando que los promedios no engañen…",
            p13: "Agrupando lo que va junto…",
            p14: "Verificando que los totales cuadren…",
            p15: "Leyendo la forma de la curva…"
          },
          plan: {
            p1: "Trazando el plan…",
            p2: "Pensando en la estructura general…",
            p3: "Reconociendo el terreno…",
            p4: "Evaluando ventajas y compromisos…",
            p5: "Viendo primero el panorama completo…",
            p6: "Sentando bien las bases…",
            p7: "Ordenando los pasos con claridad…",
            p8: "Revisando qué depende de qué…",
            p9: "Midiendo bien antes de empezar…",
            p10: "Detectando los puntos delicados a tiempo…",
            p11: "Manteniendo pequeño el primer hito…",
            p12: "Separando lo esencial de lo opcional…",
            p13: "Revisando las salidas de respaldo…",
            p14: "Convirtiendo una gran tarea en pasos claros…",
            p15: "Pensando dos pasos adelante…"
          },
          communication: {
            p1: "Buscando el tono adecuado…",
            p2: "Redactando con tacto…",
            p3: "Equilibrando cercanía y claridad…",
            p4: "Eligiendo cada palabra con cuidado…",
            p5: "Dando en la tecla adecuada…",
            p6: "Escribiendo con cuidado…",
            p7: "Leyéndolo en voz alta mentalmente…",
            p8: "Manteniéndolo claro y amable…",
            p9: "Haciendo la petición fácil de responder…",
            p10: "Quitando palabras de relleno…",
            p11: "Poniendo lo importante al principio…",
            p12: "Viendo cómo se recibe el mensaje…",
            p13: "Suavizando las aristas…",
            p14: "Manteniéndolo breve y considerado…"
          },
          math: {
            p1: "Llevando una…",
            p2: "Siguiendo la lógica paso a paso…",
            p3: "Resolviendo paso a paso…",
            p4: "Haciendo el cálculo mental…",
            p5: "Revisando las cuentas dos veces…",
            p6: "Siguiendo la demostración…",
            p7: "Cuidando los signos negativos…",
            p8: "Comprobando las unidades…",
            p9: "Simplificando la fracción…",
            p10: "Probando los valores límite…",
            p11: "Desarrollando el paso a paso…",
            p12: "Cancelando términos redundantes…",
            p13: "Comprobando el orden de magnitud…",
            p14: "Cerrando la demostración…"
          },
          recipe: {
            p1: "Poniendo todo a punto…",
            p2: "Midiendo bien cada ingrediente…",
            p3: "Dejando que se integren los sabores…",
            p4: "Probando sobre la marcha…",
            p5: "Siguiendo el instinto en la cocina…",
            p6: "Dándole el punto justo…",
            p7: "Revisando qué hay en la despensa…",
            p8: "Equilibrando sabores…",
            p9: "Calculando los tiempos para que nada se pase…",
            p10: "Manteniendo la preparación ordenada…",
            p11: "Probando si le falta un toque cítrico…",
            p12: "Dejándolo reposar un momento…",
            p13: "Eligiendo la forma más sencilla de cocinarlo…",
            p14: "Presentando los pasos con claridad…"
          },
          travel: {
            p1: "Desplegando el mapa…",
            p2: "Trazando la ruta…",
            p3: "Explorando posibilidades…",
            p4: "Preparando ideas para el camino…",
            p5: "Revisando todos los caminos…",
            p6: "Buscando el camino más bonito…",
            p7: "Revisando los tiempos de conexión…",
            p8: "Dejando respiro en el itinerario…",
            p9: "Buscando rincones con encanto…",
            p10: "Agrupando paradas para caminar menos…",
            p11: "Revisando horarios y temporada…",
            p12: "Guardando un plan B por si llueve…",
            p13: "Comparando opciones de traslado…",
            p14: "Marcando las paradas en el mapa…"
          },
          health: {
            p1: "Tomando un respiro con calma…",
            p2: "Centrando bien la respuesta…",
            p3: "Acercándome a una buena respuesta…",
            p4: "Buscando el equilibrio…",
            p5: "Atendiendo bien a los hechos…",
            p6: "Dejando fluir las ideas…",
            p7: "Buscando un ritmo sostenible…",
            p8: "Apostando por hábitos pequeños y constantes…",
            p9: "Equilibrando esfuerzo y descanso…",
            p10: "Basando las ideas en evidencia clara…",
            p11: "Adaptándolo a días reales…",
            p12: "Viendo qué encaja con tu rutina…",
            p13: "Buscando el siguiente paso más sensato…",
            p14: "Dejando fuera las modas pasajeras…"
          },
          music: {
            p1: "Buscando el ritmo justo…",
            p2: "Armonizando las ideas…",
            p3: "Afinando la sintonía…",
            p4: "Componiendo la respuesta…",
            p5: "Llegando al estribillo…",
            p6: "Mezclando las pistas de ideas…",
            p7: "Buscando el groove…",
            p8: "Revisando la progresión de acordes…",
            p9: "Dejando respirar la melodía…",
            p10: "Equilibrando graves y agudos…",
            p11: "Marcando el compás: un, dos, tres…",
            p12: "Afinando los instrumentos…",
            p13: "Buscando el giro que engancha…",
            p14: "Ajustando los matices…"
          },
          test: {
            p1: "Verificando que todo cuadre…",
            p2: "Ejecutando pruebas mentales…",
            p3: "Revisando casos límite…",
            p4: "Comprobando las suposiciones…",
            p5: "Dando luz verde a la lógica…",
            p6: "Cobertura: pensando…",
            p7: "Probando primero la entrada vacía…",
            p8: "Revisando los errores por uno…",
            p9: "Comprobando que los fallos avisen con claridad…",
            p10: "Comprobando que nada alrededor se rompa…",
            p11: "Probando el camino que nadie espera…",
            p12: "Probando el caso ideal y el difícil…",
            p13: "Afinando las aserciones…",
            p14: "Repitiendo para confirmar que no fue suerte…"
          },
          ai: {
            p1: "Pensando sobre cómo pensar…",
            p2: "Metacognición en marcha…",
            p3: "Activando capas de abstracción…",
            p4: "Alineando tokens con sentido…",
            p5: "Enfocando la atención del modelo…",
            p6: "Inferencia en curso…",
            p7: "Ponderando con cuidado el siguiente token…",
            p8: "Manteniendo el contexto bien enfocado…",
            p9: "Comprobando el respaldo antes de responder…",
            p10: "Dejando respirar la ventana de contexto…",
            p11: "Alineando intención y respuesta…",
            p12: "Separando lo sólido de lo probable…",
            p13: "Manteniendo ordenada la cadena de razonamiento…",
            p14: "Comprobando que la respuesta realmente ayude…"
          }
        }
      },
      git: {
        commit: "Commit",
        commitPush: "Commit y push",
        createPr: "Crear PR",
        createDraftPr: "Crear PR en borrador",
        fixCi: "Arreglar la CI",
        viewPr: "Ver PR",
        rebaseUnfinished: "Rebase sin terminar",
        mergeUnfinished: "Merge sin terminar",
        cherryPickUnfinished: "Cherry-pick sin terminar",
        revertUnfinished: "Revert sin terminar",
        conflicts_one: "{{count}} conflicto",
        conflicts_many: "{{count}} de conflictos",
        conflicts_other: "{{count}} conflictos",
        rebaseFirst: "Termina o cancela primero el rebase."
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
          failed: "No funcionó. Inténtalo de nuevo."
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
        }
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
        deviceMac: "este Mac"
      },
      queue: {
        afterRun: "Se ejecuta después de la tarea actual",
        steering: "Recibido. Mokun lo leerá cuando termine el paso actual.",
        unsupported: "Este runtime no puede enviar ya los mensajes en cola",
        steerNow: "Atender ya: Mokun lo leerá al terminar el paso actual",
        attachmentsAfterRun: "Los mensajes con adjuntos se ejecutan después de la tarea actual.",
        commandAfterRun: "Los comandos se ejecutan después de la tarea actual.",
        goalAfterRun: "Los mensajes /goal se ejecutan después de la tarea actual.",
        mcpAfterRun: "Los mensajes que añaden conectores se ejecutan después de la tarea actual.",
        notFound: "Ese mensaje ya salió de la cola.",
        failedReason: "No se pudo enviar ya el mensaje: {{reason}}",
        failed: "No se pudo enviar ya el mensaje."
      },
      notebook: {
        unreadable: "Este cuaderno no se puede mostrar."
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
      settings: "Paramètres"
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
      approveHooks: "Impossible d’autoriser les hooks",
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
        video: "Vidéo enregistrée sous « {{name}} ».",
        sound: "Son enregistré sous «\u202f{{name}}\u202f»."
      }
    },
    domain: {
      approval: {
        ask: {
          label: "Demander avant de modifier",
          help: "Demander avant de modifier des fichiers ou de lancer une commande qui peut les modifier"
        },
        acceptEdits: {
          label: "Accepter les modifications",
          help: "Les modifications, les suppressions et les commandes en bac à sable s’exécutent ; les actions plus risquées demandent confirmation"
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
        pullRequestReady: "#{{number}} est prête à être fusionnée.",
        pullRequestConflict:
          "#{{number}} a besoin de vous. Elle est en conflit avec sa branche de base.",
        pullRequestStuck:
          "#{{number}} a besoin de vous. Nouvel échec après une correction : {{checks}}",
        stoppedEarly: "Arrêté avant la fin — ouvrez le chat pour continuer.",
        runFailed: "L’exécution a échoué."
      },
      browser: {
        newTab: "Nouvel onglet"
      },
      chat: {
        sendRejected: "Envoi refusé"
      },
      commands: {
        recent: "Utilisées récemment",
        skills: "Vos skills",
        commands: "Commandes",
        connections: "Connexions"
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
          asleep: "Démarrez-le pour envoyer des messages et lancer des outils.",
          slow: "Le runtime n’a pas encore répondu. Réessayez pour établir une nouvelle connexion.",
          failed:
            "La connexion au runtime Mokun a échoué. Réessayez, ou redémarrez Mokun si l’échec persiste.",
          incompatible:
            "L’application et le runtime ont des versions différentes, qui doivent correspondre. Mettez à jour ou réinstallez Mokun pour qu’ils aient la même version, puis réessayez.",
          stopped:
            "Ce chat ne peut pas continuer tant que le runtime n’est pas relancé. Réessayez pour vous connecter.",
          otherVersion:
            "Un autre client Mokun d’une version différente utilise ce dossier. Fermez-le ou mettez les deux à jour, puis réessayez.",
          otherWithoutSandbox:
            "Un autre client Mokun a ouvert ce dossier sans le bac à sable requis pour les commandes. Fermez-le, puis réessayez.",
          otherSilent:
            "Un autre client Mokun utilise ce dossier, mais ne répond pas. Fermez-le, puis réessayez."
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
          loadingModel: "Chargement du modèle…",
          waitingForModel: "En attente de la fin d’un autre chat…",
          prefill: "Prefill {{percent}} %",
          awaitingPermission: "En attente de votre approbation…",
          awaitingInput: "En attente de votre réponse…",
          failed: "Échec de la génération",
          stopped: "Arrêté"
        },
        phrases: {
          chat: {
            p1: "Mise en ordre des idées…",
            p2: "Réflexion en cours…",
            p3: "Exploration des pistes…",
            p4: "Mûrissement de la réponse…",
            p5: "Rédaction en cours…",
            p6: "Recherche du bon angle…",
            p7: "Mise en relation des pièces…",
            p8: "Préparation d’une réponse soignée…",
            p9: "Comparaison des points de vue…",
            p10: "Les idées mijotent doucement…",
            p11: "Exploration de la question…",
            p12: "Un tour complet de la question…",
            p13: "Examen sous tous les angles…",
            p14: "Élaboration d’une réponse claire…",
            p15: "Assemblage des pièces…",
            p16: "Quelque chose de bon se prépare…",
            p17: "Bouillonnement d’idées…",
            p18: "Démêlage des idées…",
            p19: "Plongée dans les connaissances…",
            p20: "Peaufinage de la réponse…",
            p21: "Les idées montent en température…",
            p22: "Consultation de la boule de cristal…",
            p23: "Petit coup d’œil à l’oracle…",
            p24: "Allumage de la lanterne…",
            p25: "Dépoussiérage des meilleures réponses…",
            p26: "Ouverture d’une nouvelle page…",
            p27: "Taillage du crayon…",
            p28: "Feuilletage des notes mentales…",
            p29: "Réglage sur la bonne longueur d’onde…",
            p30: "Les idées commencent à éclore…",
            p31: "Un instant, la question est excellente…",
            p32: "Sujet passionnant en vue…",
            p33: "Oh, voilà qui inspire bien des idées…",
            p34: "Question très intéressante…",
            p35: "Un instant pour bien y réfléchir…",
            p36: "Canalisation de l’enthousiasme…",
            p37: "Une grande inspiration…",
            p38: "Concentration maximale…",
            p39: "Patience, cela vaut le détour…",
            p40: "Recherche de l’essentiel…",
            p41: "Recherche de la formulation la plus nette…",
            p42: "Un petit coup de pouce aux idées…",
            p43: "Examen de l’idée sous une autre lumière…",
            p44: "Mise en place tranquille des éléments…",
            p45: "Recherche de la forme la plus juste…",
            p46: "Attention portée aux nuances…",
            p47: "Choix de la piste la plus utile…"
          },
          code: {
            p1: "Initialisation de la matrice de contexte…",
            p2: "Calibrage des capteurs de syntaxe…",
            p3: "Chargement de la chaîne d’outils…",
            p4: "Synchronisation des modules du runtime…",
            p5: "Compilation de bonnes ondes…",
            p6: "Analyse sensible de la stack trace…",
            p7: "Construction d’une réalité provisoire…",
            p8: "Réveil en douceur du code source…",
            p9: "Injection de caféine dans le runtime…",
            p10: "Domptage du graphe de dépendances…",
            p11: "Négociation de l’ordre face au chaos…",
            p12: "Tri soigneux des tokens…",
            p13: "L’AST murmure quelques optimisations…",
            p14: "Le processeur s’échauffe…",
            p15: "La mémoire se met en place…",
            p16: "Audition des exceptions…",
            p17: "Le système de build médite un instant…",
            p18: "L’API répond lentement, mais honnêtement…",
            p19: "Les modules se saluent poliment…",
            p20: "Le runtime retrousse ses manches…",
            p21: "Le ramasse-miettes range en silence…",
            p22: "Les bits débattent d’architecture…",
            p23: "Le cache a un vague souvenir…",
            p24: "L’optimiseur sort doucement de sa sieste…",
            p25: "Le code apprend les bonnes manières…",
            p26: "Les fonctions apprennent le travail d’équipe…",
            p27: "Cartographie de la jungle des dépendances…",
            p28: "Les imports trouvent leur place…",
            p29: "Examen de conscience du plan de build…",
            p30: "Les tests cherchent leur vocation…",
            p31: "Le pipeline CI démarre prudemment…",
            p32: "Le déploiement enfile son casque…",
            p33: "La production observe d’un œil méfiant…",
            p34: "Les journaux tiennent leur carnet de bord…",
            p35: "Refactorisation de la réalité…",
            p36: "Un petit git blame sur l’univers…",
            p37: "Résolution des conflits de fusion avec le destin…",
            p38: "npm install patience…",
            p39: "Rebase sur de bonnes intentions…",
            p40: "Passage du linter sur les idées…",
            p41: "Mise en conteneur de la réponse…",
            p42: "Lancement des threads de travail…",
            p43: "Un await sur la promesse de clarté…",
            p44: "Hydratation du cache de réponse…",
            p45: "Exploration récursive des pistes…",
            p46: "Déballage prudent des optionnels…",
            p47: "Filtrage de la première impression…",
            p48: "Rechargement à chaud des neurones…",
            p49: "Ajustement de la cohérence…",
            p50: "Vérification des angles vifs…",
            p51: "Lissage de la branche…",
            p52: "Un instant de répit pour le compilateur…",
            p53: "Vérification du petit détail qui change tout…",
            p54: "Le modèle local se met sur son trente-et-un…",
            p55: "Chargement de la curiosité…",
            p56: "Interrogatoire de la stack trace…"
          },
          creative: {
            p1: "Appel à la muse…",
            p2: "La plume cherche l’inspiration…",
            p3: "Les mots trouvent leur rythme…",
            p4: "Libre cours à la créativité…",
            p5: "Tissage des phrases…",
            p6: "Rédaction soignée…",
            p7: "Exploration d’un angle inattendu…",
            p8: "Esquisse à grands traits…",
            p9: "Capture d’une étincelle d’idée…",
            p10: "Recherche de la bonne cadence…",
            p11: "Place à une bonne surprise…",
            p12: "Peaufinage de la phrase d’ouverture…",
            p13: "Nouvelle variation sur un thème connu…",
            p14: "Chasse aux clichés…"
          },
          explain: {
            p1: "Recherche de l’explication la plus claire…",
            p2: "Construction d’un raccourci vers l’essentiel…",
            p3: "Simplification sans perdre la subtilité…",
            p4: "Rendre le complexe plus abordable…",
            p5: "Choix de la bonne analogie…",
            p6: "Traduction du jargon en français clair…",
            p7: "Départ par le point qui éclaire tout…",
            p8: "Allègement du jargon…",
            p9: "Choix d’un exemple marquant…",
            p10: "Le pourquoi avant le comment…",
            p11: "Mise en ordre des explications…",
            p12: "Mise en image des concepts…",
            p13: "Clarté sans rien simplifier à l’excès…",
            p14: "Mise à la place d’un regard neuf…",
            p15: "Raccourci vers le déclic…"
          },
          debug: {
            p1: "Sortie de la loupe de détective…",
            p2: "Remontée de la piste…",
            p3: "Tri des pistes probables…",
            p4: "Reconstitution du scénario…",
            p5: "Identification du coupable…",
            p6: "Vérification des suspects habituels…",
            p7: "Lecture entre les lignes de la pile…",
            p8: "Recherche d’indices subtils…",
            p9: "Discussion sérieuse avec le bug…",
            p10: "Recherche de l’hypothèse silencieuse…",
            p11: "Recherche du moment où l’état a dévié…",
            p12: "Allumage de la lampe d’atelier…",
            p13: "Comparaison entre l’intention et le résultat…",
            p14: "À l’écoute du moindre grincement…",
            p15: "Suivi du fil jusqu’au nœud…"
          },
          design: {
            p1: "Esquisse au pixel près…",
            p2: "Alignement soigné des éléments…",
            p3: "Choix de la nuance idéale…",
            p4: "Ajustement pour que tout sonne juste…",
            p5: "Équilibre entre forme et fonction…",
            p6: "Finition au pixel près…",
            p7: "Allègement du bruit visuel…",
            p8: "Recherche d’un rythme plus apaisé…",
            p9: "Un peu d’air pour l’interface…",
            p10: "Un peu d’espace pour la typographie…",
            p11: "Vérification du contraste et de la hiérarchie…",
            p12: "Suppression du superflu visuel…",
            p13: "Alignement sur la grille…",
            p14: "Place aux espaces blancs…",
            p15: "Réglage des micro-détails…",
            p16: "Mise en valeur du point focal…"
          },
          performance: {
            p1: "Profilage de la réflexion…",
            p2: "Optimisation de la clarté…",
            p3: "Réduction du superflu…",
            p4: "Recherche du chemin critique…",
            p5: "Suppression des détours inutiles…",
            p6: "Mise en cache de l’essentiel…",
            p7: "Mesure avant optimisation…",
            p8: "Chasse aux allocations cachées…",
            p9: "Vérification de ce qui tourne à chaque image…",
            p10: "Identification du vrai goulot d’étranglement…",
            p11: "Évitement du travail déjà fait…",
            p12: "Chasse aux millisecondes…",
            p13: "Allègement du chemin critique…",
            p14: "Surveillance de l’empreinte mémoire…"
          },
          data: {
            p1: "Traitement des chiffres…",
            p2: "Détection de tendances dans les données…",
            p3: "Lecture de ce que racontent les données…",
            p4: "Synthèse des constats…",
            p5: "Calcul mental en cours…",
            p6: "Recoupement des éléments…",
            p7: "Double vérification des valeurs atypiques…",
            p8: "Tri entre le signal et le bruit…",
            p9: "Alignement des colonnes…",
            p10: "Vérification de la tendance…",
            p11: "Synthèse des chiffres en constats…",
            p12: "Vigilance sur les moyennes biaisées…",
            p13: "Regroupement des données proches…",
            p14: "Contrôle de cohérence des totaux…",
            p15: "Lecture de la courbe…"
          },
          plan: {
            p1: "Esquisse du plan…",
            p2: "Réflexion sur la structure d’ensemble…",
            p3: "Repérage du terrain…",
            p4: "Arbitrage des compromis…",
            p5: "Vue d’ensemble avant les détails…",
            p6: "Mise en place de bases solides…",
            p7: "Mise en ordre des étapes…",
            p8: "Vérification des dépendances…",
            p9: "Vérification avant de trancher…",
            p10: "Repérage des points délicats…",
            p11: "Découpage d’une première étape légère…",
            p12: "Tri entre l’essentiel et le bonus…",
            p13: "Vérification des plans de repli…",
            p14: "Découpage du projet en actions claires…",
            p15: "Deux coups d’avance…"
          },
          communication: {
            p1: "Recherche du ton juste…",
            p2: "Rédaction tout en nuance…",
            p3: "Équilibre entre chaleur et clarté…",
            p4: "Choix attentif des mots…",
            p5: "Recherche de la note juste…",
            p6: "Composition attentive…",
            p7: "Relecture mentale à voix haute…",
            p8: "Clarté et bienveillance…",
            p9: "Formulation d’une demande simple à traiter…",
            p10: "Suppression des mots superflus…",
            p11: "L’essentiel dès les premières lignes…",
            p12: "Vérification du ressenti…",
            p13: "Adoucissement des angles…",
            p14: "Concision et courtoisie…"
          },
          math: {
            p1: "Retenue en tête…",
            p2: "Déroulé logique en cours…",
            p3: "Résolution étape par étape…",
            p4: "Petit calcul mental…",
            p5: "Double vérification des calculs…",
            p6: "Vérification de la démonstration…",
            p7: "Surveillance des signes moins…",
            p8: "Vérification des unités…",
            p9: "Simplification de la fraction…",
            p10: "Test des cas limites…",
            p11: "Mise au propre de la démonstration…",
            p12: "Élimination des termes superflus…",
            p13: "Contrôle de l’ordre de grandeur…",
            p14: "Bouclage de la démonstration…"
          },
          recipe: {
            p1: "Préparation en cuisine…",
            p2: "Dosage précis des ingrédients…",
            p3: "Les saveurs se mélangent…",
            p4: "Petite dégustation en cours de route…",
            p5: "Recette au feeling…",
            p6: "Assaisonnement au point…",
            p7: "Coup d’œil dans le garde-manger…",
            p8: "Équilibre des saveurs…",
            p9: "Synchronisation des cuissons…",
            p10: "Organisation de la mise en place…",
            p11: "Une pointe d’acidité pour relever le tout…",
            p12: "Un petit temps de repos…",
            p13: "Choix de la méthode la plus simple…",
            p14: "Mise en page des étapes de cuisine…"
          },
          travel: {
            p1: "Dépliage de la carte…",
            p2: "Tracé de l’itinéraire…",
            p3: "Exploration des options…",
            p4: "Mise en valise des bonnes idées…",
            p5: "Vérification de tous les itinéraires…",
            p6: "Recherche du plus beau détour…",
            p7: "Vérification des correspondances…",
            p8: "Ajout de marge dans l’itinéraire…",
            p9: "Recherche de bonnes adresses locales…",
            p10: "Regroupement des étapes par quartier…",
            p11: "Vérification des horaires et de la saison…",
            p12: "Préparation d’une option en cas de pluie…",
            p13: "Comparaison des temps de trajet…",
            p14: "Repérage des étapes sur la carte…"
          },
          health: {
            p1: "Une respiration posée…",
            p2: "Recentrage de la réponse…",
            p3: "En chemin vers la bonne réponse…",
            p4: "Recherche du juste équilibre…",
            p5: "À l’écoute des faits…",
            p6: "Les idées s’enchaînent naturellement…",
            p7: "Recherche d’un rythme durable…",
            p8: "Priorité aux petites habitudes durables…",
            p9: "Équilibre entre effort et récupération…",
            p10: "Appui sur des données fiables…",
            p11: "Adaptation au rythme du quotidien…",
            p12: "Ajustement à votre quotidien…",
            p13: "Recherche d’une prochaine étape douce…",
            p14: "Tri loin des effets de mode…"
          },
          music: {
            p1: "Recherche du bon tempo…",
            p2: "Mise en harmonie des idées…",
            p3: "Accordage sur la bonne fréquence…",
            p4: "Composition de la réponse…",
            p5: "Montée vers le refrain…",
            p6: "Mixage des pistes de réflexion…",
            p7: "Recherche du bon groove…",
            p8: "Vérification de la suite d’accords…",
            p9: "Place à la mélodie…",
            p10: "Équilibre entre basses et aigus…",
            p11: "Décompte : un, deux, trois…",
            p12: "Accordage des instruments…",
            p13: "Recherche du motif qui reste en tête…",
            p14: "Réglage des nuances…"
          },
          test: {
            p1: "Vérification de l’exactitude…",
            p2: "Exécution des tests mentaux…",
            p3: "Vérification des cas limites…",
            p4: "Vérification des hypothèses…",
            p5: "Validation de la logique…",
            p6: "Couverture : réflexion en cours…",
            p7: "Test de l’entrée vide d’abord…",
            p8: "Vérification des décalages d’un cran…",
            p9: "Vérification que les erreurs remontent bien…",
            p10: "Vérification qu’aucun effet de bord ne casse…",
            p11: "Test du scénario inattendu…",
            p12: "Test du cas idéal et des cas difficiles…",
            p13: "Affûtage des assertions…",
            p14: "Nouvelle passe pour écarter le hasard…"
          },
          ai: {
            p1: "Réflexion sur la réflexion…",
            p2: "Métacognition activée…",
            p3: "Activation des couches d’abstraction…",
            p4: "Alignement des tokens…",
            p5: "Focalisation de l’attention…",
            p6: "Inférence en cours…",
            p7: "Choix attentif du prochain token…",
            p8: "Maintien d’un contexte précis…",
            p9: "Vérification des appuis avant de répondre…",
            p10: "Un peu d’air pour la fenêtre de contexte…",
            p11: "Alignement entre l’intention et la réponse…",
            p12: "Tri entre le solide et le probable…",
            p13: "Mise au propre du raisonnement…",
            p14: "Vérification de l’utilité de la réponse…"
          }
        }
      },
      git: {
        commit: "Commit",
        commitPush: "Commit et push",
        createPr: "Créer une PR",
        createDraftPr: "Créer une PR brouillon",
        fixCi: "Réparer la CI",
        viewPr: "Voir la PR",
        rebaseUnfinished: "Rebase non terminé",
        mergeUnfinished: "Merge non terminé",
        cherryPickUnfinished: "Cherry-pick non terminé",
        revertUnfinished: "Revert non terminé",
        conflicts_one: "{{count}} conflit",
        conflicts_many: "{{count}} de conflits",
        conflicts_other: "{{count}} conflits",
        rebaseFirst: "Terminez ou annulez d’abord le rebase."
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
          "Aucun téléchargement pour {{device}}. Installez LibreOffice vous-même, par exemple depuis les sources de paquets de votre système, puis rouvrez les paramètres.",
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
        }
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
        deviceMac: "ce Mac"
      },
      queue: {
        afterRun: "S’exécute après la tâche en cours",
        steering: "Reçu. Mokun le lira dès que l’étape en cours sera terminée.",
        unsupported: "Ce runtime ne peut pas envoyer maintenant les messages en file d’attente",
        steerNow: "Prendre en compte : Mokun le lira après l’étape en cours",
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
      notebook: {
        unreadable: "Ce carnet ne peut pas être affiché."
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
      settings: "设置"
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
      approveHooks: "无法允许钩子",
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
        video: "已将视频保存为“{{name}}”。",
        sound: "已将声音保存为“{{name}}”。"
      }
    },
    domain: {
      approval: {
        ask: {
          label: "编辑前询问",
          help: "编辑文件或运行可能更改文件的命令前询问"
        },
        acceptEdits: {
          label: "接受编辑",
          help: "文件编辑、删除和沙盒内命令直接执行；风险更高的操作会询问"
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
        pullRequestReady: "#{{number}} 可以合并了。",
        pullRequestConflict: "#{{number}} 需要你处理。它与基础分支有冲突。",
        pullRequestStuck: "#{{number}} 需要你处理。修复后再次失败：{{checks}}",
        stoppedEarly: "在完成前已停止——打开聊天以继续。",
        runFailed: "运行失败。"
      },
      browser: {
        newTab: "新标签页"
      },
      chat: {
        sendRejected: "发送被拒绝"
      },
      commands: {
        recent: "最近使用",
        skills: "你的技能",
        commands: "命令",
        connections: "连接"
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
          asleep: "启动后即可发送消息和运行工具。",
          slow: "运行时尚未响应。重试即可建立新连接。",
          failed: "与 Mokun 运行时的连接失败。请重试；如果仍然失败，请重启 Mokun。",
          incompatible:
            "应用和运行时的版本不同，二者必须一致。请更新或重新安装 Mokun，使两者版本相同，然后重试。",
          stopped: "在运行时重新运行之前，此聊天无法继续。请重试连接。",
          otherVersion:
            "另一个版本不同的 Mokun 客户端正在使用此文件夹。请将其关闭或将两者都更新，然后重试。",
          otherWithoutSandbox:
            "另一个 Mokun 客户端打开了此文件夹，但没有启用必需的命令沙盒。请将其关闭，然后重试。",
          otherSilent: "另一个 Mokun 客户端正在使用此文件夹，但没有响应。请将其关闭，然后重试。"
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
          tail: "数据不会离开你的{{device}}。你现在就可以提问——你问到的文件会优先处理。",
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
          loadingModel: "正在加载模型…",
          waitingForModel: "正在等待另一个聊天完成…",
          prefill: "预填充 {{percent}}%",
          awaitingPermission: "正在等待你的批准…",
          awaitingInput: "正在等待你的输入…",
          failed: "生成失败",
          stopped: "已停止"
        },
        phrases: {
          chat: {
            p1: "正在整理思路…",
            p2: "正在仔细琢磨…",
            p3: "正在权衡各种可能…",
            p4: "正在反复推敲…",
            p5: "正在斟酌措辞…",
            p6: "正在找最合适的切入点…",
            p7: "正在把线索串起来…",
            p8: "正在认真组织回复…",
            p9: "正在权衡不同角度…",
            p10: "让想法慢慢发酵…",
            p11: "正在深入探究这个问题…",
            p12: "正在心里反复掂量…",
            p13: "正在从各个角度审视…",
            p14: "正在打磨一份好回答…",
            p15: "正在拼合思路…",
            p16: "正在酝酿一份好答案…",
            p17: "正在把想法搅匀理顺…",
            p18: "正在理清头绪…",
            p19: "正在知识库里翻找…",
            p20: "正在润色回复…",
            p21: "灵感正在升温…",
            p22: "掐指一算中…",
            p23: "求支灵感上上签…",
            p24: "点亮思考的小灯…",
            p25: "正在翻出压箱底的好答案…",
            p26: "翻开崭新的一页…",
            p27: "削好铅笔准备落笔…",
            p28: "正在翻阅脑海中的笔记…",
            p29: "正在调到灵感频道…",
            p30: "好点子正在冒芽…",
            p31: "稍等，这个问题很有意思…",
            p32: "越想越有意思了…",
            p33: "嗯，关于这个我有不少想法…",
            p34: "这个问题挺有意思…",
            p35: "让我好好想一想…",
            p36: "先把冒出来的点子归归类…",
            p37: "先深吸一口气…",
            p38: "进入专注状态…",
            p39: "好饭不怕晚，马上就好…",
            p40: "正在提炼最实用的答案…",
            p41: "正在精炼成最干脆的版本…",
            p42: "换个角度晃一晃思路…",
            p43: "把想法拎出来细细端详…",
            p44: "静静理顺每一块拼图…",
            p45: "正在寻找最舒服的表达…",
            p46: "照顾到细节与分寸…",
            p47: "正在挑一条最帮得上忙的思路…"
          },
          code: {
            p1: "正在初始化上下文矩阵…",
            p2: "正在校准语法传感器…",
            p3: "正在加载神经工具链…",
            p4: "正在同步运行时模块…",
            p5: "正在编译好心情…",
            p6: "正在带点感情解读堆栈日志…",
            p7: "正在构建临时沙盘…",
            p8: "轻轻唤醒源代码…",
            p9: "正在给运行时续杯咖啡…",
            p10: "正在驯服依赖关系图…",
            p11: "正在从混沌中理出秩序…",
            p12: "正在小心排列每个 token…",
            p13: "AST 正在悄悄支招优化…",
            p14: "CPU 正在热身拉伸…",
            p15: "内存已做好热身…",
            p16: "正在逐一盘问异常信息…",
            p17: "构建系统正在静心打坐…",
            p18: "API 虽慢，但很诚实…",
            p19: "各个模块正在礼貌打招呼…",
            p20: "运行时正在挽起袖子…",
            p21: "垃圾回收器正在悄悄收拾…",
            p22: "比特们正在讨论架构方案…",
            p23: "缓存好像有点印象…",
            p24: "优化器正慢悠悠醒来…",
            p25: "代码们正在互相熟悉…",
            p26: "函数们正在磨合配合…",
            p27: "正在勘探依赖丛林…",
            p28: "正在帮各个 import 找好归宿…",
            p29: "正在反复审视构建方案…",
            p30: "测试用例正在寻找人生意义…",
            p31: "CI 流水线正在谨慎启动…",
            p32: "部署流程已戴好安全帽…",
            p33: "生产环境正一脸警惕地看着…",
            p34: "日志正在认真写日记…",
            p35: "正在重构现实…",
            p36: "正在对宇宙执行 git blame…",
            p37: "正在解决和命运的合并冲突…",
            p38: "npm install 耐心…",
            p39: "正在往美好愿望上 rebase…",
            p40: "正在给思路跑一遍 lint…",
            p41: "正在把答案装进容器…",
            p42: "正在拉起工作线程…",
            p43: "正在 await 清晰的 Promise…",
            p44: "正在预热响应缓存…",
            p45: "正在递归探索各种可能…",
            p46: "正在小心解包可选值…",
            p47: "正在给第一印象做防抖…",
            p48: "脑细胞热更新中…",
            p49: "正在给逻辑打补丁…",
            p50: "正在检查容易踩坑的边角…",
            p51: "正在把毛糙的分支理顺…",
            p52: "让编译器喘口气…",
            p53: "正在检查最关键的小衔接…",
            p54: "正在让本地模型大显身手…",
            p55: "好奇心加载中…",
            p56: "正在盘查堆栈日志…"
          },
          creative: {
            p1: "正在召唤灵感…",
            p2: "提笔蘸点灵感…",
            p3: "字句正在找到节奏…",
            p4: "让创意自由流淌…",
            p5: "正在把句子织得更顺…",
            p6: "正在用心起草…",
            p7: "正在试一个意想不到的角度…",
            p8: "正在先勾勒大轮廓…",
            p9: "正在趁灵感还在赶紧记下…",
            p10: "正在揣摩行文节奏…",
            p11: "正在留一点恰到好处的惊喜…",
            p12: "正在打磨开篇第一句…",
            p13: "正在把熟悉元素换种组合…",
            p14: "正在删掉陈词滥调…"
          },
          explain: {
            p1: "正在找最容易懂的讲法…",
            p2: "正在搭一座直通理解的小桥…",
            p3: "化繁为简，又不丢精髓…",
            p4: "把复杂的事讲得平易近人…",
            p5: "正在挑一个最贴切的比喻…",
            p6: "正在把行话翻译成大白话…",
            p7: "正在从最容易懂的地方切入…",
            p8: "正在剥离多余术语…",
            p9: "正在挑一个好记的例子…",
            p10: "正在先讲清原因再讲做法…",
            p11: "正在按顺序理清知识点…",
            p12: "正在把抽象概念说得具象些…",
            p13: "正在做到精炼而不失重点…",
            p14: "正在换个初学者的视角检查…",
            p15: "正在铺一条直达“原来如此”的路…"
          },
          debug: {
            p1: "戴上侦探帽排查中…",
            p2: "正在顺藤摸瓜…",
            p3: "正在缩小排查范围…",
            p4: "正在还原现场…",
            p5: "正在锁定问题根源…",
            p6: "正在排查常见嫌疑点…",
            p7: "正在细读调用栈的字里行间…",
            p8: "正在寻找细微线索…",
            p9: "正在问问这个 bug 到底想干嘛…",
            p10: "正在顺藤摸瓜找隐含假设…",
            p11: "正在查状态是从哪一步跑偏的…",
            p12: "正在打开检修灯细看…",
            p13: "正在对照预期和实际执行…",
            p14: "正在听清细微的异响来源…",
            p15: "正在顺着线头找死结…"
          },
          design: {
            p1: "正在像素级勾勒…",
            p2: "正在对齐每一处细节…",
            p3: "正在挑最衬的色调…",
            p4: "正在调到恰到好处…",
            p5: "正在平衡美观与实用…",
            p6: "正在精雕细琢每一像素…",
            p7: "正在精简多余的视觉干扰…",
            p8: "正在找更舒展的版面节奏…",
            p9: "给界面留出一点呼吸感…",
            p10: "正在给排版留出呼吸空间…",
            p11: "正在推敲对比度与层级…",
            p12: "正在去掉喧宾夺主的元素…",
            p13: "正在对齐隐形网格…",
            p14: "正在让留白发挥作用…",
            p15: "正在打磨细微质感…",
            p16: "正在让视觉焦点一眼可见…"
          },
          performance: {
            p1: "正在给思考过程做性能分析…",
            p2: "正在优化清晰度…",
            p3: "正在去掉多余的冗余…",
            p4: "正在定位关键路径…",
            p5: "正在精简多余循环…",
            p6: "正在缓存关键洞察…",
            p7: "正在先测量再优化…",
            p8: "正在排查隐蔽的内存分配…",
            p9: "正在查每一帧都在跑什么…",
            p10: "正在锁定真正的瓶颈…",
            p11: "正在省去重复计算…",
            p12: "正在一点点抠出毫秒级耗时…",
            p13: "正在让主路径保持轻快…",
            p14: "正在留意内存占用是否平稳…"
          },
          data: {
            p1: "正在核算数据…",
            p2: "正在从数据里找规律…",
            p3: "让数据自己说话…",
            p4: "正在归整关键发现…",
            p5: "正在心里飞速拉表核算…",
            p6: "正在交叉印证依据…",
            p7: "正在复核异常值…",
            p8: "正在从杂音里筛出信号…",
            p9: "正在把数据列对齐理顺…",
            p10: "正在核对趋势是否站得住脚…",
            p11: "正在把一行行数据变成结论…",
            p12: "正在留意均值有没有被拉偏…",
            p13: "正在把同类数据归到一起…",
            p14: "正在核对总数是否合理…",
            p15: "正在观察曲线的走势…"
          },
          plan: {
            p1: "正在勾画蓝图…",
            p2: "正在梳理整体架构…",
            p3: "正在摸清全貌…",
            p4: "正在权衡利弊取舍…",
            p5: "先搭起全局框架…",
            p6: "正在稳稳打好基础…",
            p7: "正在理清先后步骤…",
            p8: "正在梳理各项依赖关系…",
            p9: "正在仔细推敲方案…",
            p10: "正在提前标出棘手环节…",
            p11: "正在把第一步拆得更轻巧…",
            p12: "正在区分核心项和加分项…",
            p13: "正在预留稳妥的回退方案…",
            p14: "正在把大目标拆成清晰动作…",
            p15: "正在往前多看两步…"
          },
          communication: {
            p1: "正在拿捏最合适的语气…",
            p2: "正在斟酌得体的措辞…",
            p3: "兼顾温度与清晰度…",
            p4: "正在字斟句酌…",
            p5: "正在寻找最贴心的表达…",
            p6: "正在细细斟酌…",
            p7: "正在心里默读一遍顺不顺口…",
            p8: "正在兼顾清晰和礼貌…",
            p9: "正在让对方更容易回复…",
            p10: "正在删掉多余客套话…",
            p11: "正在把重点放到最前面…",
            p12: "正在琢磨对方读起来的感受…",
            p13: "正在把生硬的语气磨圆润些…",
            p14: "正在做到简短又得体…"
          },
          math: {
            p1: "满十进一中…",
            p2: "正在顺着逻辑一步步推…",
            p3: "正在一步步求解…",
            p4: "正在心里飞快验算…",
            p5: "再复核一遍计算…",
            p6: "正在沿着推导思路验证…",
            p7: "正在盯紧每一个负号…",
            p8: "正在核对单位有没有搞混…",
            p9: "正在把式子化简干净…",
            p10: "正在代入边界值验算…",
            p11: "正在把推导过程理顺…",
            p12: "正在消去多余的项…",
            p13: "正在检查数量级对不对…",
            p14: "正在把证明的最后一环扣上…"
          },
          recipe: {
            p1: "正在热锅备料…",
            p2: "正在拿捏火候和配比…",
            p3: "让风味慢慢融合…",
            p4: "边调边尝咸淡…",
            p5: "跟着直觉掌勺中…",
            p6: "正在做最后的点睛调味…",
            p7: "正在看看手头有哪些食材…",
            p8: "正在拿捏酸甜咸鲜的平衡…",
            p9: "正在算好火候和先后顺序…",
            p10: "正在把备菜步骤理清楚…",
            p11: "正在琢磨要不要来点提鲜…",
            p12: "正在让香味慢慢融合…",
            p13: "正在挑最省事的做法…",
            p14: "正在把步骤写得一目了然…"
          },
          travel: {
            p1: "正在展开地图…",
            p2: "正在规划路线…",
            p3: "正在探索更多可能…",
            p4: "正在把好点子装进行囊…",
            p5: "正在比对各条路线…",
            p6: "正在找风景最美的一条路…",
            p7: "正在核对换乘时间…",
            p8: "正在给行程留出松弛感…",
            p9: "正在搜罗小众宝藏去处…",
            p10: "正在把顺路的景点串成一线…",
            p11: "正在留意开放时间和季节…",
            p12: "正在顺手备一个雨天方案…",
            p13: "正在比较不同交通方式耗时…",
            p14: "正在把每一站标到地图上…"
          },
          health: {
            p1: "静心深呼吸…",
            p2: "正在找准回答的重心…",
            p3: "正在舒展思路…",
            p4: "正在寻找平衡点…",
            p5: "正在细听各方依据…",
            p6: "思路顺畅流动中…",
            p7: "正在找一个能长期坚持的节奏…",
            p8: "正在聚焦小而稳的日常习惯…",
            p9: "正在兼顾锻炼和恢复…",
            p10: "正在以可靠依据来梳理建议…",
            p11: "正在让方案贴合真实生活…",
            p12: "正在看怎样更契合你的作息…",
            p13: "正在找一个温和好上手的起步…",
            p14: "正在过滤掉夸张说法…"
          },
          music: {
            p1: "正在找准节奏…",
            p2: "正在让想法彼此呼应…",
            p3: "正在精准调频…",
            p4: "正在谱写回复…",
            p5: "正在铺垫到精彩部分…",
            p6: "正在把几条思路混音调匀…",
            p7: "正在找准律动感…",
            p8: "正在推敲和弦走向…",
            p9: "正在让旋律留出呼吸感…",
            p10: "正在调平低音和高音…",
            p11: "正在打拍子起头：一、二、三…",
            p12: "正在给乐器调音热身…",
            p13: "正在找一段过耳不忘的旋律…",
            p14: "正在拿捏强弱起伏…"
          },
          test: {
            p1: "正在断言验证正确性…",
            p2: "正在脑海里跑一遍测试套件…",
            p3: "正在排查边界情况…",
            p4: "正在核验前提假设…",
            p5: "正在确认逻辑一路绿灯…",
            p6: "覆盖率：思考中…",
            p7: "正在先拿空输入试一试…",
            p8: "正在敲打差一边界情况…",
            p9: "正在确认出错时能明确报出来…",
            p10: "正在确认周边功能没受波及…",
            p11: "正在测那条没人想到的路径…",
            p12: "正在把正常和异常路径都过一遍…",
            p13: "正在把断言写得精准些…",
            p14: "正在复测确认不是碰巧通过…"
          },
          ai: {
            p1: "正在思考“思考”本身…",
            p2: "元认知已就位…",
            p3: "抽象层逐级激活中…",
            p4: "token 正在有序就位…",
            p5: "注意力机制正在聚焦…",
            p6: "推理进行中…",
            p7: "正在仔细斟酌下一个 token…",
            p8: "正在把上下文聚焦清晰…",
            p9: "正在回复前核对依据…",
            p10: "正在让上下文窗口透透气…",
            p11: "正在让输出贴合你的意图…",
            p12: "正在挑有把握的，不靠猜…",
            p13: "正在把推理链条理干净…",
            p14: "正在检查回答是不是真能帮上忙…"
          }
        }
      },
      git: {
        commit: "提交",
        commitPush: "提交并推送",
        createPr: "创建 PR",
        createDraftPr: "创建草稿 PR",
        fixCi: "修复 CI",
        viewPr: "查看 PR",
        rebaseUnfinished: "变基未完成",
        mergeUnfinished: "合并未完成",
        cherryPickUnfinished: "拣选未完成",
        revertUnfinished: "还原未完成",
        conflicts_other: "{{count}} 个冲突",
        rebaseFirst: "请先完成或中止变基。"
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
        }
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
        deviceMac: "这台 Mac"
      },
      queue: {
        afterRun: "在当前任务之后运行",
        steering: "已收到。当前步骤完成后，Mokun 会读取。",
        unsupported: "此运行时无法立即发送排队中的消息",
        steerNow: "立即处理——当前步骤完成后 Mokun 会读取",
        attachmentsAfterRun: "带附件的消息会在当前任务之后运行。",
        commandAfterRun: "命令会在当前任务完成后运行。",
        goalAfterRun: "/goal 消息会在当前任务之后运行。",
        mcpAfterRun: "添加连接器的消息会在当前任务之后运行。",
        notFound: "该消息已离开队列。",
        failedReason: "无法立即发送：{{reason}}",
        failed: "无法立即发送该消息。"
      },
      notebook: {
        unreadable: "无法显示此笔记本。"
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
      settings: "設定"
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
      approveHooks: "フックを許可できませんでした",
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
        video: "動画を「{{name}}」として保存しました。",
        sound: "音声を「{{name}}」として保存しました。"
      }
    },
    domain: {
      approval: {
        ask: {
          label: "編集前に確認",
          help: "ファイルの編集や、ファイルを変更しうるコマンドの前に確認します"
        },
        acceptEdits: {
          label: "編集を許可",
          help: "編集、削除、サンドボックス内のコマンドは実行し、リスクの高い操作は確認します"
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
        pullRequestReady: "#{{number}} はマージできます。",
        pullRequestConflict: "#{{number}} の確認が必要です。ベースブランチと競合しています。",
        pullRequestStuck: "#{{number}} の確認が必要です。修正後に再び失敗：{{checks}}",
        stoppedEarly: "完了前に停止しました。続けるにはチャットを開いてください。",
        runFailed: "実行に失敗しました。"
      },
      browser: {
        newTab: "新しいタブ"
      },
      chat: {
        sendRejected: "送信が拒否されました"
      },
      commands: {
        recent: "最近使ったもの",
        skills: "マイスキル",
        commands: "コマンド",
        connections: "接続"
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
          asleep: "開始すると、メッセージの送信とツールの実行ができます。",
          slow: "ランタイムからまだ応答がありません。再試行すると新しい接続を開始します。",
          failed:
            "Mokun ランタイムへの接続に失敗しました。再試行し、それでも失敗する場合は Mokun を再起動してください。",
          incompatible:
            "アプリとランタイムのバージョンが異なります。両方を同じバージョンにする必要があります。Mokun をアップデートまたは再インストールしてから再試行してください。",
          stopped:
            "ランタイムが再び動くまで、このチャットは続けられません。再試行して接続してください。",
          otherVersion:
            "バージョンの異なる別の Mokun クライアントがこのフォルダを使用しています。そのクライアントを終了するか、両方をアップデートしてから、もう一度お試しください。",
          otherWithoutSandbox:
            "別の Mokun クライアントが、必須のコマンド用サンドボックスなしでこのフォルダを開いています。そのクライアントを終了してから、もう一度お試しください。",
          otherSilent:
            "別の Mokun クライアントがこのフォルダを使用していますが、応答がありません。そのクライアントを終了してから、もう一度お試しください。"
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
          loadingModel: "モデルを読み込み中…",
          waitingForModel: "別のチャットの完了を待っています…",
          prefill: "プリフィル {{percent}}%",
          awaitingPermission: "承認を待っています…",
          awaitingInput: "入力を待っています…",
          failed: "生成に失敗しました",
          stopped: "停止しました"
        },
        phrases: {
          chat: {
            p1: "考えをまとめ中…",
            p2: "じっくり考え中…",
            p3: "いくつかの案を検討中…",
            p4: "あれこれ思案中…",
            p5: "言葉を紡ぎ中…",
            p6: "ちょうどいい切り口を探し中…",
            p7: "点と点をつなぎ中…",
            p8: "ていねいに回答を組み立て中…",
            p9: "多角的に見比べ中…",
            p10: "アイデアを温め中…",
            p11: "問いを深掘り中…",
            p12: "頭の中でじっくり吟味中…",
            p13: "あらゆる角度から確認中…",
            p14: "納得のいく答えを作成中…",
            p15: "パズルを組み立て中…",
            p16: "いい答えをじっくり抽出中…",
            p17: "アイデアをかき混ぜ中…",
            p18: "絡まった考えをほぐし中…",
            p19: "知識の引き出しを探し中…",
            p20: "回答を仕上げ中…",
            p21: "アイデアが温まってきました…",
            p22: "水晶玉をのぞき中…",
            p23: "おみくじを引き中…",
            p24: "ひらめきの灯りをともし中…",
            p25: "とっておきの答えを取り出し中…",
            p26: "新しいページを開き中…",
            p27: "鉛筆を削り中…",
            p28: "頭の中のメモをめくり中…",
            p29: "発想のチャンネルを合わせ中…",
            p30: "アイデアが芽吹いてきました…",
            p31: "ちょっと待ってください、いい質問です…",
            p32: "わくわくしながら考え中…",
            p33: "おっ、いろいろ浮かんできました…",
            p34: "なかなか興味深いテーマです…",
            p35: "しっかり考えを整理中…",
            p36: "あふれるアイデアを整理中…",
            p37: "まずはひと呼吸…",
            p38: "集中スイッチを入れ中…",
            p39: "急がば回れ、ていねいに考え中…",
            p40: "本当に役立つ答えを絞り込み中…",
            p41: "すっきり伝わる表現を探し中…",
            p42: "頭の中を軽くゆさぶり中…",
            p43: "考えを光にかざして確かめ中…",
            p44: "静かにパーツを並べ替え中…",
            p45: "しっくりくる形を探し中…",
            p46: "細かなニュアンスも大切に検討中…",
            p47: "いちばん役に立つ道筋を選択中…"
          },
          code: {
            p1: "コンテキストマトリクスを初期化中…",
            p2: "構文センサをキャリブレーション中…",
            p3: "ツールチェーンを読み込み中…",
            p4: "ランタイムモジュールを同期中…",
            p5: "いい流れをコンパイル中…",
            p6: "スタックトレースの気持ちを読み取り中…",
            p7: "仮の現実をビルド中…",
            p8: "ソースコードをそっと起こし中…",
            p9: "ランタイムにカフェインを補給中…",
            p10: "依存関係グラフを手なずけ中…",
            p11: "カオスから秩序を交渉中…",
            p12: "トークンをていねいに並べ中…",
            p13: "AST が最適化をささやき中…",
            p14: "CPU が準備運動中…",
            p15: "メモリが準備中…",
            p16: "例外に事情聴取中…",
            p17: "ビルドシステムが瞑想中…",
            p18: "API がゆっくり正直に応答中…",
            p19: "モジュール同士が礼儀正しく挨拶中…",
            p20: "ランタイムが腕まくり中…",
            p21: "ガベージコレクタが静かに片付け中…",
            p22: "ビットたちがアーキテクチャを議論中…",
            p23: "キャッシュがうっすら思い出し中…",
            p24: "オプティマイザが重い腰を上げ中…",
            p25: "コードたちが顔合わせ中…",
            p26: "関数たちがチームワークを練習中…",
            p27: "依存関係のジャングルを測量中…",
            p28: "import 文の居場所を整理中…",
            p29: "ビルド計画をじっくり吟味中…",
            p30: "テストが自分の使命を探し中…",
            p31: "CI パイプラインが慎重に起動中…",
            p32: "デプロイがヘルメットを装着中…",
            p33: "本番環境がじっと見守り中…",
            p34: "ログが日記をつけ中…",
            p35: "現実をリファクタリング中…",
            p36: "宇宙に git blame を実行中…",
            p37: "運命とのマージ競合を解消中…",
            p38: "npm install 忍耐…",
            p39: "善意のブランチに rebase 中…",
            p40: "アイデアに lint をかけ中…",
            p41: "回答をコンテナに梱包中…",
            p42: "ワーカースレッドを起動中…",
            p43: "明快さという Promise を await 中…",
            p44: "応答キャッシュを準備中…",
            p45: "可能性を再帰的に探索中…",
            p46: "オプショナルを慎重にアンラップ中…",
            p47: "第一印象をデバウンス中…",
            p48: "脳細胞をホットリロード中…",
            p49: "整合性にパッチを当て中…",
            p50: "引っかかりそうな角を確認中…",
            p51: "荒削りなブランチを整え中…",
            p52: "コンパイラにひと息つかせ中…",
            p53: "肝心なつなぎ目を点検中…",
            p54: "ローカルモデルの底力を引き出し中…",
            p55: "好奇心をロード中…",
            p56: "スタックトレースを徹底調査中…"
          },
          creative: {
            p1: "ひらめきの女神を呼び中…",
            p2: "ペン先にひらめきを乗せ中…",
            p3: "言葉が心地よいリズムを探し中…",
            p4: "発想を広げ中…",
            p5: "文章をていねいに織り上げ中…",
            p6: "ていねいに下書き中…",
            p7: "ちょっと意外な切り口を試案中…",
            p8: "まずは大まかにスケッチ中…",
            p9: "ひらめきを形にし中…",
            p10: "言葉のリズムを確かめ中…",
            p11: "ちょっとした遊び心を混ぜ中…",
            p12: "書き出しのひと言を磨き中…",
            p13: "おなじみの要素を新しく組み合わせ中…",
            p14: "ありきたりな表現を削り中…"
          },
          explain: {
            p1: "いちばん分かりやすい伝え方を探し中…",
            p2: "すっと腑に落ちる道筋を組み立て中…",
            p3: "魅力を損なわず、分かりやすく整理中…",
            p4: "難しい話を親しみやすく言い換え中…",
            p5: "ぴったりな例えを探し中…",
            p6: "専門用語をかみ砕き中…",
            p7: "すっと腑に落ちる入口を探し中…",
            p8: "専門用語をかみ砕き中…",
            p9: "印象に残る例を選び中…",
            p10: "方法の前に理由を整理中…",
            p11: "要素を順を追って並べ中…",
            p12: "抽象的な話を図のように整理中…",
            p13: "本質を保ったまま簡潔にまとめ中…",
            p14: "初めて見る人の目線で確認中…",
            p15: "納得までの近道を組み立て中…"
          },
          debug: {
            p1: "名探偵モードで調査中…",
            p2: "手がかりをたどり中…",
            p3: "原因の候補を絞り込み中…",
            p4: "状況を再現して確認中…",
            p5: "原因を特定中…",
            p6: "よくある原因を確認中…",
            p7: "スタックフレームの行間を読み取り中…",
            p8: "かすかな手がかりを捜索中…",
            p9: "バグの言い分を聞き取り中…",
            p10: "隠れた前提をたどり中…",
            p11: "状態がずれた箇所を追跡中…",
            p12: "作業灯をつけて調査中…",
            p13: "意図と実際の動きを見比べ中…",
            p14: "小さな異音の出どころを探し中…",
            p15: "糸をたどって結び目を探し中…"
          },
          design: {
            p1: "ピクセル単位でスケッチ中…",
            p2: "バランスよく配置を整え中…",
            p3: "ちょうどいい色味を選び中…",
            p4: "心地よい手触りに仕上げ中…",
            p5: "見た目と使いやすさのバランスを調整中…",
            p6: "細部までぴたりと仕上げ中…",
            p7: "視覚的なごちゃつきを整理中…",
            p8: "落ち着いたリズムを探し中…",
            p9: "画面に心地よい余白を作り中…",
            p10: "文字まわりに余白を整え中…",
            p11: "コントラストと階層を確認中…",
            p12: "主張しすぎる要素を引き算中…",
            p13: "見えないグリッドに整列中…",
            p14: "余白のバランスを調整中…",
            p15: "細部の手触りを調整中…",
            p16: "視線の中心をはっきりさせ中…"
          },
          performance: {
            p1: "思考プロセスをプロファイリング中…",
            p2: "分かりやすさを最適化中…",
            p3: "余計な負荷をそぎ落とし中…",
            p4: "ホットパスを探索中…",
            p5: "ムダな工程をカット中…",
            p6: "気づきをキャッシュ中…",
            p7: "最適化の前に計測中…",
            p8: "隠れた負荷の元を探し中…",
            p9: "毎フレーム動く処理を確認中…",
            p10: "本当のボトルネックを特定中…",
            p11: "済んでいる処理の重複を省き中…",
            p12: "ミリ秒単位で無駄を削り中…",
            p13: "高速パスをスリムに保ち中…",
            p14: "RAM の使用量が落ち着くか確認中…"
          },
          data: {
            p1: "数値を集計中…",
            p2: "データの中から傾向を探し中…",
            p3: "データが語る流れを読み取り中…",
            p4: "分かったことを表に整理中…",
            p5: "頭の中で試算中…",
            p6: "事実関係を照らし合わせ中…",
            p7: "外れ値を念入りに確認中…",
            p8: "ノイズから傾向を取り出し中…",
            p9: "列をきれいに整列中…",
            p10: "傾向が本物か確かめ中…",
            p11: "行データから要点を抽出中…",
            p12: "平均値の偏りに注意して確認中…",
            p13: "関連する項目をグループ化中…",
            p14: "合計値が合うか確認中…",
            p15: "グラフの動きを読み取り中…"
          },
          plan: {
            p1: "設計図を描き中…",
            p2: "全体構造を設計中…",
            p3: "全体像を把握中…",
            p4: "メリットとトレードオフを比較中…",
            p5: "まずは全体像を整理中…",
            p6: "土台をしっかり固め中…",
            p7: "手順をきれいに並べ替え中…",
            p8: "依存関係を確認中…",
            p9: "始める前にもう一度確認中…",
            p10: "つまずきそうな箇所を先に確認中…",
            p11: "最初の区切りを小さく設計中…",
            p12: "必須事項と余力を仕分け中…",
            p13: "引き返せるルートを確認中…",
            p14: "大きな課題を明確な手順に分解中…",
            p15: "二手先を読み中…"
          },
          communication: {
            p1: "ちょうどいいトーンを探し中…",
            p2: "角の立たない表現を考え中…",
            p3: "温かさと分かりやすさを調整中…",
            p4: "言葉を慎重に選び中…",
            p5: "響く表現を探し中…",
            p6: "心を込めて文章を組み立て中…",
            p7: "心の中で声に出して読み返し中…",
            p8: "わかりやすく、やわらかく整え中…",
            p9: "相手が返事しやすい形に整え中…",
            p10: "余計な言葉を削ぎ落とし中…",
            p11: "要点を先頭にまとめ中…",
            p12: "伝わり方を確かめ中…",
            p13: "角が立たないように整え中…",
            p14: "簡潔で丁寧な表現に仕上げ中…"
          },
          math: {
            p1: "繰り上がりを計算中…",
            p2: "論理を順にたどり中…",
            p3: "ひとつずつ解き進め中…",
            p4: "暗算で確認中…",
            p5: "念のため二度検算中…",
            p6: "証明の筋道を確認中…",
            p7: "マイナス符号の見落としを確認中…",
            p8: "単位が合っているか確認中…",
            p9: "分数をすっきり約分中…",
            p10: "境界値で検算中…",
            p11: "導出をていねいに展開中…",
            p12: "余分な項を整理中…",
            p13: "桁が合っているか確認中…",
            p14: "証明の筋道を仕上げ中…"
          },
          recipe: {
            p1: "下ごしらえ中…",
            p2: "分量をきっちり計量中…",
            p3: "味をなじませ中…",
            p4: "味見しながら調整中…",
            p5: "直感のレシピで仕上げ中…",
            p6: "仕上げの味付け中…",
            p7: "食材の取り合わせを確認中…",
            p8: "味のバランスを整え中…",
            p9: "焦げないように段取りを調整中…",
            p10: "下ごしらえを手際よく整理中…",
            p11: "仕上げのひと工夫を考え中…",
            p12: "味がなじむのを待ち中…",
            p13: "洗い物が少なく済む手順を考え中…",
            p14: "作りやすい手順に盛り付け中…"
          },
          travel: {
            p1: "地図を広げ中…",
            p2: "ルートを描き中…",
            p3: "選択肢を探り中…",
            p4: "旅のアイデアを荷造り中…",
            p5: "あらゆるルートを確認中…",
            p6: "景色のいい道を探し中…",
            p7: "乗り継ぎ時間を確認中…",
            p8: "詰め込みすぎない行程に調整中…",
            p9: "地元らしい立ち寄り先を探し中…",
            p10: "移動が楽になるようルートを整理中…",
            p11: "営業日や季節の条件を確認中…",
            p12: "雨の日の代案も用意中…",
            p13: "移動手段と所要時間を見比べ中…",
            p14: "立ち寄り先を地図に並べ中…"
          },
          health: {
            p1: "深呼吸して整え中…",
            p2: "回答の軸を整え中…",
            p3: "よい答えへ向かって準備中…",
            p4: "バランスを整え中…",
            p5: "根拠をしっかり確かめ中…",
            p6: "アイデアをなめらかにつなぎ中…",
            p7: "無理なく続けられるペースを考え中…",
            p8: "小さく続けやすい習慣を整理中…",
            p9: "運動と休息のバランスを確認中…",
            p10: "確かな根拠をもとに整理中…",
            p11: "普段の生活に合う形に調整中…",
            p12: "毎日のリズムに合うか確認中…",
            p13: "負担の少ない次の一歩を探し中…",
            p14: "極端な情報を取り除き中…"
          },
          music: {
            p1: "心地よいテンポを探し中…",
            p2: "アイデアの調和を整え中…",
            p3: "周波数をぴったり合わせ中…",
            p4: "回答を組み立て中…",
            p5: "サビに向かって盛り上げ中…",
            p6: "考えのトラックをミックス中…",
            p7: "グルーヴ感を確かめ中…",
            p8: "コード進行を確認中…",
            p9: "メロディの間の取り方を調整中…",
            p10: "低音と高音のバランスを調整中…",
            p11: "ワン、ツー、スリーでカウント中…",
            p12: "楽器のチューニング中…",
            p13: "耳に残るフレーズを探し中…",
            p14: "強弱のニュアンスを整え中…"
          },
          test: {
            p1: "正しさをアサート中…",
            p2: "頭の中でテストスイートを実行中…",
            p3: "エッジケースを確認中…",
            p4: "前提条件を検証中…",
            p5: "ロジックがグリーンか確認中…",
            p6: "カバレッジ：思考中…",
            p7: "まずは空の入力から確認中…",
            p8: "境界の 1 ズレがないか確認中…",
            p9: "失敗時にわかりやすく検知できるか確認中…",
            p10: "周辺に影響が出ていないか確認中…",
            p11: "想定外のルートを試し中…",
            p12: "正常系と異常系の両方を確認中…",
            p13: "アサーションの精度を確かめ中…",
            p14: "まぐれでないか再確認中…"
          },
          ai: {
            p1: "思考について思考中…",
            p2: "メタ認知を起動中…",
            p3: "抽象化レイヤーを起動中…",
            p4: "トークンがきれいに整列中…",
            p5: "アテンションを集中させ中…",
            p6: "推論を実行中…",
            p7: "次のトークンを慎重に吟味中…",
            p8: "コンテキストの焦点を合わせ中…",
            p9: "根拠を確かめてから回答を組み立て中…",
            p10: "コンテキスト枠にゆとりを確保中…",
            p11: "意図と出力の向きをそろえ中…",
            p12: "それっぽさより確かさを選び中…",
            p13: "推論の筋道を整頓中…",
            p14: "ちゃんと役立つ答えになっているか確認中…"
          }
        }
      },
      git: {
        commit: "コミット",
        commitPush: "コミットしてプッシュ",
        createPr: "PR を作成",
        createDraftPr: "ドラフト PR を作成",
        fixCi: "CI を修正",
        viewPr: "PR を表示",
        rebaseUnfinished: "リベース未完了",
        mergeUnfinished: "マージ未完了",
        cherryPickUnfinished: "チェリーピック未完了",
        revertUnfinished: "リバート未完了",
        conflicts_other: "{{count}} 件の競合",
        rebaseFirst: "先にリベースを完了するか中止してください。"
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
          "{{device}}にはダウンロードがありません。LibreOffice を自分でインストールしてください（例：システムのパッケージソースから）。その後、設定を開き直してください。",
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
        }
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
        deviceMac: "この Mac"
      },
      queue: {
        afterRun: "現在のタスクの後に実行",
        steering: "受け付けました。現在のステップが終わり次第、Mokun が読みます。",
        unsupported: "このランタイムは送信待ちのメッセージを今すぐ送信できません",
        steerNow: "今すぐ反映：現在のステップの後に Mokun が読みます",
        attachmentsAfterRun: "添付ファイル付きのメッセージは現在のタスクの後に実行されます。",
        commandAfterRun: "コマンドは現在のタスクの後に実行されます。",
        goalAfterRun: "/goal メッセージは現在のタスクの後に実行されます。",
        mcpAfterRun: "コネクタを追加するメッセージは現在のタスクの後に実行されます。",
        notFound: "そのメッセージはすでに送信待ちから外れています。",
        failedReason: "今すぐ送信できませんでした：{{reason}}",
        failed: "メッセージを今すぐ送信できませんでした。"
      },
      notebook: {
        unreadable: "このノートは表示できません。"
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
