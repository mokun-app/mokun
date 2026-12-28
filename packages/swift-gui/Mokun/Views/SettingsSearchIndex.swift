import Foundation

/// A per-project row found from Settings search; lands on its pane in the
/// project group, or on Shell & security for the project's shell rules.
struct CustomizeSearchHit: Identifiable, Hashable {
    let id: String
    let pane: CustomizePane
    let title: String
    let subtitle: String?
    /// A setting a chat project has not got.
    var isCodeOnly = false

    var landing: SettingsLanding { .project(pane) }

    var searchBlob: String {
        [title, subtitle, pane.title, pane.rawValue, "project"].compactMap { $0 }.joined(separator: " ").lowercased()
    }
}

/// One searchable settings row (label + keywords) mapped to a category.
struct SettingsSearchHit: Identifiable, Hashable {
    let id: String
    let category: SettingsCategory
    let title: String
    let subtitle: String?
    /// The row label the title is read from; nil for rows titled by another owner.
    let label: SettingsRowLabel?

    init(id: String, category: SettingsCategory, title: String, subtitle: String?) {
        self.id = id
        self.category = category
        self.title = title
        self.subtitle = subtitle
        label = nil
    }

    init(id: String, category: SettingsCategory, label: SettingsRowLabel, subtitle: String?) {
        self.id = id
        self.category = category
        title = label.title
        self.subtitle = subtitle
        self.label = label
    }

    var landing: SettingsLanding { .app(category) }

    var searchBlob: String {
        [title, subtitle, category.title].compactMap { $0 }.joined(separator: " ").lowercased()
    }
}

enum SettingsSearchIndex {
    /// Full row catalog for in-pane search (macOS Settings–style). A row's title
    /// is its `SettingsRowLabel`, the same value the pane draws.
    static let rows: [SettingsSearchHit] = [
        // General
        .init(id: "general.language", category: .general, label: .language, subtitle: String(localized: "The language of Mokun’s menus, settings and messages")),
        .init(id: "general.notifications", category: .general, label: .notifications, subtitle: String(localized: "Off, important or all")),
        .init(id: "general.loginItem", category: .general, label: .openAtLogin, subtitle: String(localized: "Keeps scheduled automations running in the menu bar")),
        .init(id: "general.terminalCommand", category: .general, label: .terminalCommand, subtitle: nil),
        .init(id: "general.updates", category: .general, label: .automaticUpdates, subtitle: String(localized: "Updates")),
        .init(id: "general.welcome", category: .general, label: .showWelcome, subtitle: String(localized: "Onboarding")),

        // Providers
        .init(id: "providers.keys", category: .providers, title: String(localized: "API keys"), subtitle: String(localized: "Provider credentials")),
        .init(id: "providers.default", category: .providers, title: String(localized: "Default model"), subtitle: String(localized: "Used by every chat")),
        .init(id: "providers.custom", category: .providers, title: String(localized: "Custom endpoint"), subtitle: String(localized: "OpenAI-compatible server")),
        .init(id: "providers.localModels", category: .providers, title: String(localized: "Find models"), subtitle: String(localized: "Search Hugging Face, runs on this Mac")),
        .init(id: "providers.localModelsFolder", category: .providers, title: String(localized: "Where models are kept"), subtitle: String(localized: "Folder for downloaded models")),

        // Memory & search
        .init(id: "memory.chats", category: .memory, title: String(localized: "Use memory in general chats"), subtitle: nil),
        .init(id: "memory.auto", category: .memory, title: String(localized: "Remember automatically"), subtitle: nil),
        .init(id: "memory.search", category: .memory, title: String(localized: "Search documents"), subtitle: nil),
        .init(id: "memory.onDeviceModels", category: .memory, label: .searchByMeaning, subtitle: String(localized: "On-device search models, semantic recall, reranker")),

        // Personalization
        .init(id: "personalization.length", category: .personalization, label: .length, subtitle: String(localized: "Brief, balanced or thorough answers")),
        .init(id: "personalization.tone", category: .personalization, label: .tone, subtitle: String(localized: "Playful, warm or neutral")),
        .init(id: "personalization.structure", category: .personalization, label: .headingsAndLists, subtitle: String(localized: "Structure longer answers")),
        .init(id: "personalization.emoji", category: .personalization, label: .emoji, subtitle: String(localized: "Allow emoji in answers")),
        .init(id: "personalization.language", category: .personalization, label: .language, subtitle: String(localized: "Follow my language or a fixed one")),
        .init(id: "personalization.name", category: .personalization, label: .preferredName, subtitle: nil),
        .init(id: "personalization.about", category: .personalization, label: .aboutYou, subtitle: nil),
        .init(id: "personalization.instructions", category: .personalization, label: .responseInstructions, subtitle: nil),
        .init(id: "personalization.terse", category: .personalization, label: .terseAnswers, subtitle: String(localized: "Experimental")),

        // Appearance
        .init(id: "appearance.theme", category: .appearance, label: .theme, subtitle: String(localized: "System, Light, Dark")),
        .init(id: "appearance.font", category: .appearance, label: .textSize, subtitle: nil),
        .init(id: "appearance.tokenCounts", category: .appearance, label: .tokenUsage, subtitle: nil),
        .init(id: "appearance.reveal", category: .appearance, label: .answersAppear, subtitle: nil),
        .init(id: "appearance.toolSteps", category: .appearance, label: .toolSteps, subtitle: nil),
        .init(id: "appearance.pet", category: .appearance, label: .deskPet, subtitle: String(localized: "Animated coffee cup companion")),

        // Chats & attachments
        .init(id: "chats.folder", category: .chats, label: .chatFolder, subtitle: nil),
        .init(id: "chats.imageSize", category: .chats, label: .largestImage, subtitle: nil),
        .init(id: "chats.designEverywhere", category: .chats, label: .designEverywhere, subtitle: nil),
        .init(id: "chats.defaultDesignSystem", category: .chats, label: .defaultDesignSystem, subtitle: String(localized: "Colors, type and components new designs start from")),

        // Web
        .init(id: "web.engine", category: .webSearch, label: .searchWith, subtitle: "Exa, DuckDuckGo, Brave, SearXNG"),
        .init(id: "web.apiKey", category: .webSearch, label: .apiKey, subtitle: "Exa, Brave"),
        .init(id: "web.searxng", category: .webSearch, label: .serverURL, subtitle: "SearXNG"),
        .init(id: "web.openPages", category: .webSearch, label: .openPages, subtitle: nil),
        .init(id: "web.developerMode", category: .webSearch, label: .developerMode, subtitle: nil),
        .init(id: "web.bundledBrowser", category: .webSearch, label: .bundledBrowser, subtitle: String(localized: "Chrome / Playwright research browser")),
        .init(id: "web.browserEngine", category: .webSearch, label: .browserSearchEngine, subtitle: nil),
        .init(id: "web.places", category: .webSearch, label: .placesOnline, subtitle: nil),

        // Shell
        .init(id: "shell.sandbox", category: .shell, label: .sandbox, subtitle: nil),
        .init(id: "shell.internet", category: .shell, label: .internetAccess, subtitle: nil),
        .init(id: "shell.localServers", category: .shell, label: .localServers, subtitle: nil),
        .init(id: "shell.allowlist", category: .shell, label: .alwaysAllowed, subtitle: String(localized: "Allowlist")),
        .init(id: "shell.permissionRules", category: .shell, label: .permissionRules, subtitle: String(localized: "Allow, ask and deny files")),
        .init(id: "shell.runEveryCommand", category: .shell, label: .runEveryCommand, subtitle: nil),

        // Voice
        .init(id: "voice.mic", category: .voice, label: .microphone, subtitle: nil),
        .init(id: "voice.lang", category: .voice, label: .language, subtitle: nil),
        .init(id: "voice.output", category: .voice, label: .output, subtitle: nil),

        // Import data
        .init(id: "dataImport.start", category: .dataImport, label: .importFromAssistant, subtitle: String(localized: "ChatGPT · Claude · Gemini · Copilot · any other")),

        // Backup
        .init(id: "backup.password", category: .backup, label: .protectBackup, subtitle: nil),
        .init(id: "backup.export", category: .backup, label: .backUpAndRestore, subtitle: String(localized: "Zip backup")),
        .init(id: "backup.import", category: .backup, label: .importAndReplace, subtitle: nil),
        .init(id: "backup.settingsFile", category: .backup, label: .moveSettings, subtitle: String(localized: "Backup JSON")),

        // Companion
        .init(id: "companion.enable", category: .companion, label: .allowCompanion, subtitle: String(localized: "QR pairing")),
        .init(id: "companion.port", category: .companion, label: .port, subtitle: nil)
    ] + keyboardRows + [
        // Advanced
        .init(id: "adv.context.auto", category: .advanced, label: .matchModelContext, subtitle: nil),
        .init(id: "adv.context.tokens", category: .advanced, label: .contextSize, subtitle: String(localized: "Prompt window size")),
        .init(id: "adv.context.buffer", category: .advanced, label: .answerRoom, subtitle: String(localized: "Reserved context percent")),
        .init(id: "adv.timeout", category: .advanced, label: .requestTimeout, subtitle: String(localized: "Reliability")),
        .init(id: "adv.retries", category: .advanced, label: .retries, subtitle: nil),
        .init(id: "adv.poolSlots", category: .advanced, label: .projectsKeptReady, subtitle: String(localized: "Background projects")),
        .init(id: "adv.budget", category: .advanced, title: String(localized: "Task budget"), subtitle: String(localized: "Token usage, time and cost (list-price estimate) of the last request")),
        .init(id: "adv.harness", category: .advanced, label: .forDevelopers, subtitle: String(localized: "Counters")),
        .init(id: "adv.toon", category: .advanced, label: .compactToolData, subtitle: String(localized: "Experimental")),
        .init(id: "adv.rebuildIndex", category: .advanced, label: .rebuildIndex, subtitle: String(localized: "From manifests on disk")),
        .init(id: "adv.reset", category: .advanced, label: .resetSettings, subtitle: nil)
    ]

    /// One row per shortcut, titled as the Keyboard pane titles it.
    private static let keyboardRows: [SettingsSearchHit] = MokunHotKeyID.allCases.map {
        SettingsSearchHit(id: "keyboard.\($0.rawValue)", category: .keyboard, title: $0.title, subtitle: String(localized: "Hotkey"))
    }

    /// Per-project settings of the Code tab and of an open design live in the window's project group; search
    /// finds them next to the app-wide rows and opens the right pane.
    static let customizeRows: [CustomizeSearchHit] = [
        .init(id: "customize.memory.auto", pane: .memory, title: String(localized: "Remember automatically"), subtitle: String(localized: "Auto memory extraction")),
        .init(id: "customize.index.search", pane: .index, title: String(localized: "Search documents"), subtitle: String(localized: "Document index, working folders")),
        .init(id: "customize.index.rerank", pane: .index, title: String(localized: "Sharper search everywhere"), subtitle: String(localized: "On-device reranker")),
        .init(id: "customize.security.sandbox", pane: .security, title: SettingsRowLabel.sandbox.title, subtitle: SettingsRowLabel.internetAccess.title),
        .init(id: "customize.security.alwaysAllowed", pane: .security, title: SettingsRowLabel.alwaysAllowed.title, subtitle: String(localized: "Allowlist")),
        .init(id: "customize.security.rules", pane: .security, title: SettingsRowLabel.permissionRules.title, subtitle: nil, isCodeOnly: true),
        .init(id: "customize.security.hooks", pane: .security, title: String(localized: "Hooks"), subtitle: String(localized: "hooks.json"), isCodeOnly: true),
        .init(id: "customize.security.npm", pane: .security, title: String(localized: "Block npm install scripts"), subtitle: String(localized: "Supply chain, new dependencies"), isCodeOnly: true),
        .init(id: "customize.mcp", pane: .mcp, title: String(localized: "Connectors"), subtitle: String(localized: "Use connectors in this project")),
        .init(id: "customize.skills", pane: .skills, title: String(localized: "Skills"), subtitle: String(localized: "Use skills in this project")),
        .init(id: "customize.docsync", pane: .docsync, title: CustomizePane.docsync.title, subtitle: String(localized: "Library docs for the project stack"))
    ]

    static func customizeHits(matching query: String, for mode: MokunSurfaceMode) -> [CustomizeSearchHit] {
        let panes = CustomizePane.panes(for: mode)
        let tokens = searchTokens(query)
        guard !tokens.isEmpty else { return [] }
        return customizeRows.filter { hit in
            panes.contains(hit.pane) && (mode == .code || !hit.isCodeOnly) && tokens.allSatisfy { hit.searchBlob.contains($0) }
        }
    }

    static func searchTokens(_ query: String) -> [String] {
        query.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
            .split(whereSeparator: { $0.isWhitespace }).map(String.init)
    }

    static func hits(matching query: String) -> [SettingsSearchHit] {
        let tokens = searchTokens(query)
        guard !tokens.isEmpty else { return [] }
        return rows.filter { hit in
            let blob = hit.searchBlob
            // Also match category search terms
            let catTerms = hit.category.searchTerms.joined(separator: " ")
            let haystack = blob + " " + catTerms.lowercased()
            return tokens.allSatisfy { haystack.contains($0) }
        }
    }

    static func categories(matching query: String) -> [SettingsCategory] {
        let q = query.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !q.isEmpty else { return SettingsCategory.allCases }
        var ordered: [SettingsCategory] = []
        var seen = Set<SettingsCategory>()
        for hit in hits(matching: q) {
            if seen.insert(hit.category).inserted {
                ordered.append(hit.category)
            }
        }
        // Also include categories that match title/terms even without a row hit
        for category in SettingsCategory.allCases where category.matches(query: q) {
            if seen.insert(category).inserted {
                ordered.append(category)
            }
        }
        return ordered
    }
}


/// The label of every settings row Settings search lands on. The panes draw
/// `title` and the search index lists `title`, so a renamed row renames its
/// search entry with it.
enum SettingsRowLabel: CaseIterable {
    case length, tone, headingsAndLists, emoji, language, preferredName, aboutYou, responseInstructions
    case matchModelContext, contextSize, answerRoom
    case theme, textSize, tokenUsage, answersAppear, toolSteps, deskPet, placesOnline
    case chatFolder, largestImage, notifications, openAtLogin, terminalCommand, designEverywhere, defaultDesignSystem
    case searchWith, apiKey, serverURL, openPages, developerMode, browserSearchEngine
    case sandbox, internetAccess, localServers, alwaysAllowed, permissionRules, runEveryCommand
    case microphone, output
    case importFromAssistant
    case protectBackup, backUpAndRestore, importAndReplace, rebuildIndex
    case allowCompanion, port
    case bundledBrowser
    case requestTimeout, automaticUpdates, showWelcome, retries, projectsKeptReady, searchByMeaning, forDevelopers, terseAnswers, compactToolData, moveSettings, resetSettings

    var title: String {
        switch self {
        case .length: return String(localized: "Length")
        case .tone: return String(localized: "Tone")
        case .headingsAndLists: return String(localized: "Headings and lists")
        case .emoji: return String(localized: "Emoji")
        case .language: return String(localized: "Language")
        case .preferredName: return String(localized: "What should Mokun call you?")
        case .aboutYou: return String(localized: "What should Mokun know about you?")
        case .responseInstructions: return String(localized: "How should Mokun respond?")
        case .matchModelContext: return String(localized: "Match the model automatically")
        case .contextSize: return String(localized: "Context size")
        case .answerRoom: return String(localized: "Room kept for the answer")
        case .theme: return String(localized: "Theme")
        case .textSize: return String(localized: "Text size")
        case .tokenUsage: return String(localized: "Show token usage")
        case .answersAppear: return String(localized: "Answers appear")
        case .toolSteps: return String(localized: "Tool steps")
        case .deskPet: return String(localized: "Desk pet")
        case .placesOnline: return String(localized: "Look up places online")
        case .chatFolder: return String(localized: "Chat folder")
        case .largestImage: return String(localized: "Largest image")
        case .notifications: return String(localized: "Notifications")
        case .automaticUpdates: return String(localized: "Check for updates automatically")
        case .openAtLogin: return String(localized: "Open Mokun at login")
        case .terminalCommand: return String(localized: "“mokun” command in the terminal")
        case .designEverywhere: return String(localized: "Design quality in every chat")
        case .defaultDesignSystem: return String(localized: "Default design system")
        case .searchWith: return String(localized: "Search with")
        case .apiKey: return String(localized: "API key")
        case .serverURL: return String(localized: "Server URL")
        case .openPages: return String(localized: "Open pages")
        case .developerMode: return String(localized: "Developer mode")
        case .browserSearchEngine: return String(localized: "Search engine")
        case .sandbox: return String(localized: "Sandbox")
        case .internetAccess: return String(localized: "Internet access")
        case .localServers: return String(localized: "Local servers")
        case .alwaysAllowed: return String(localized: "Always allowed")
        case .permissionRules: return String(localized: "Permission rules")
        case .runEveryCommand: return String(localized: "Run every command without asking")
        case .microphone: return String(localized: "Microphone")
        case .output: return String(localized: "Output")
        case .protectBackup: return String(localized: "Protect with a password")
        case .backUpAndRestore: return String(localized: "Back up and restore")
        case .importFromAssistant: return String(localized: "Import from another assistant")
        case .importAndReplace: return String(localized: "Import and replace")
        case .rebuildIndex: return String(localized: "Rebuild index")
        case .allowCompanion: return String(localized: "Allow companion app")
        case .port: return String(localized: "Port")
        case .bundledBrowser: return String(localized: "Bundled browser")
        case .requestTimeout: return String(localized: "Wait for an answer up to")
        case .retries: return String(localized: "Retries after an error")
        case .projectsKeptReady: return String(localized: "Projects kept ready")
        case .searchByMeaning: return String(localized: "Search by meaning")
        case .forDevelopers: return String(localized: "For developers")
        case .terseAnswers: return String(localized: "Terse answers")
        case .compactToolData: return String(localized: "Compact tool data")
        case .moveSettings: return String(localized: "Move settings to another Mac")
        case .showWelcome: return String(localized: "Show welcome again")
        case .resetSettings: return String(localized: "Reset settings to defaults")
        }
    }
}
