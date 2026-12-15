import Foundation

/// App-wide Settings panes (display order). What a project decides for itself
/// is the window's second group (`CustomizePane`); a concept decided at both
/// levels is one category here (`SettingsPairs`).
enum SettingsCategory: String, CaseIterable, Identifiable {
    case providers
    case personalization
    case skills
    case connectors
    case memory
    case context
    case appearance
    case chats
    case activeTools
    case webSearch
    case shell
    case voice
    case languageServers
    case dataImport
    case backup
    case companion
    case privacy
    case keyboard
    case advanced

    var id: String { rawValue }

    var title: String {
        switch self {
        case .providers: return String(localized: "Providers")
        case .personalization: return String(localized: "Personalization")
        case .skills: return String(localized: "Skills", comment: "Settings page")
        case .connectors: return String(localized: "Connectors", comment: "Settings page")
        case .memory: return String(localized: "Memory & search", comment: "Settings page")
        case .context: return String(localized: "Context")
        case .appearance: return String(localized: "Appearance")
        case .chats: return String(localized: "Chats & attachments")
        case .activeTools: return String(localized: "Active tools", comment: "Settings page")
        case .webSearch: return String(localized: "Web search")
        case .shell: return String(localized: "Shell & security", comment: "Customize pane")
        case .voice: return String(localized: "Voice")
        case .languageServers: return String(localized: "Language servers")
        case .dataImport: return String(localized: "Import data", comment: "Settings page")
        case .backup: return String(localized: "Backup")
        case .companion: return String(localized: "iOS Companion")
        case .privacy: return String(localized: "Privacy")
        case .keyboard: return String(localized: "Keyboard")
        case .advanced: return String(localized: "Advanced")
        }
    }

    /// One line under the pane title (Tauri `settings-categories.ts` `description`).
    var subtitle: String {
        switch self {
        case .providers: return String(localized: "Accounts, API keys and the models the composer offers.")
        case .personalization: return String(localized: "How Mokun answers, and what it should know about you. This adds to Mokun's own instructions; it never replaces them.")
        case .skills: return String(localized: "Ready-made know-how Mokun picks up for a task. Available in every chat; a project can add its own or turn them off.")
        case .connectors: return String(localized: "Apps and services Mokun can use, like your calendar, a database or your issue tracker. Available in every chat; a project can add its own or turn them off.")
        case .memory: return String(localized: "What Mokun remembers across your general chats and which documents it can search. Each project keeps its own.")
        case .context: return String(localized: "How much of a conversation the model can see at once.")
        case .appearance: return String(localized: "How chats look and how answers appear.")
        case .chats: return String(localized: "Where chats are kept, what a message may carry, and when Mokun tells you.")
        case .activeTools: return String(localized: "The tools every chat sends to the model. One you turn off stays reachable: Mokun loads it when a chat needs it.")
        case .webSearch: return String(localized: "How Mokun searches and reads the web when a question needs current information.")
        case .shell: return String(localized: "Shell commands that may run without asking, in every project.")
        case .voice: return String(localized: "Dictation and read-aloud audio.")
        case .languageServers: return String(localized: "Give Mokun the same code understanding your editor has.")
        case .dataImport: return String(localized: "Bring memories, chats and projects over from ChatGPT, Claude and other assistants.")
        case .backup: return String(localized: "Back up this Mac's Mokun data and share your setup.")
        case .companion: return String(localized: "Let the Mokun iPhone app connect to this Mac over your local network.")
        case .privacy: return String(localized: "What stays on your machine.")
        case .keyboard: return String(localized: "Click a shortcut, then press the new keys. Esc cancels; conflicts are blocked.")
        case .advanced: return String(localized: "Connection, on-device models, token savings and the settings file.")
        }
    }

    /// The line under the page title; a paired page speaks for the segment it shows.
    func subtitle(scope: SettingsScope) -> String {
        if scope == .thisProject, let pane = SettingsPairs.pane(for: self) { return pane.subtitle }
        return subtitle
    }

    var systemImage: String {
        switch self {
        case .providers: return "network"
        case .personalization: return "person.crop.circle"
        case .skills: return MokunSymbol.skill
        case .connectors: return MokunSymbol.mcp
        case .memory: return "brain"
        case .context: return "text.line.first.and.arrowtriangle.forward"
        case .appearance: return "paintbrush"
        case .chats: return "bubble.left.and.bubble.right"
        case .activeTools: return "wrench.and.screwdriver"
        case .webSearch: return "magnifyingglass"
        case .shell: return "lock.shield"
        case .voice: return "speaker.wave.2"
        case .languageServers: return "chevron.left.forwardslash.chevron.right"
        case .dataImport: return "square.and.arrow.down"
        case .backup: return "archivebox"
        case .companion: return "iphone"
        case .privacy: return "hand.raised"
        case .keyboard: return "keyboard"
        case .advanced: return "slider.horizontal.3"
        }
    }

    /// Category + in-pane row keywords for Settings search. English on purpose:
    /// titles match in the UI language, these keep English queries matching too.
    var searchTerms: [String] {
        switch self {
        case .providers:
            return [
                "provider", "api key", "credentials", "endpoint", "lm studio", "ollama",
                "openrouter", "anthropic", "openai", "gemini", "default model", "custom"
            ]
        case .personalization:
            return [
                "personalization", "answer style", "length", "tone", "emoji", "language",
                "about me", "instructions", "custom instructions", "memory", "onboarding"
            ]
        case .skills:
            return ["skill", "skills", "instructions", "scripts"]
        case .connectors:
            return ["mcp", "server", "connection", "connector", "tools", "integration"]
        case .memory:
            return ["memory", "remember", "memories", "index", "search", "documents", "knowledge"]
        case .context:
            return [
                "context", "messages", "tokens", "safety buffer", "context window",
                "history", "auto-detect"
            ]
        case .appearance:
            return [
                "theme", "appearance", "dark", "light", "system", "font",
                "chat font", "token counts", "reveal", "typewriter", "display", "pet"
            ]
        case .chats:
            return [
                "session", "auto save", "image", "attachment", "media", "upload",
                "office", "libreoffice", "word", "excel", "powerpoint", "preview", "rendering", "xls", "doc"
            ]
        case .activeTools:
            return [
                "tools", "active tools", "tool schemas", "prompt size", "tokens", "deferred", "load"
            ]
        case .webSearch:
            return [
                "web", "search", "exa", "brave", "searxng", "duckduckgo", "backend", "fetch"
            ]
        case .shell:
            return [
                "shell", "allowlist", "command", "prefix", "npm", "git",
                "approve", "permission", "rules", "deny", "security", "sandbox",
                "hooks", "supply chain", "network", "docker"
            ]
        case .languageServers:
            return [
                "lsp", "language server", "typescript", "tsserver", "pyright",
                "ruff", "rust-analyzer", "gopls", "references", "go to definition",
                "rename", "diagnostics", "intellisense"
            ]
        case .voice:
            return [
                "voice", "dictation", "microphone", "read aloud", "speech", "language"
            ]
        case .dataImport:
            return [
                "import", "chatgpt", "claude", "gemini", "copilot", "open webui", "librechat",
                "lm studio", "migrate", "move", "memories", "chats", "projects"
            ]
        case .backup:
            return ["backup", "export", "import", "zip", "restore", "rebuild index", "share setup", "mokun-setup"]
        case .companion:
            return ["ios", "companion", "iphone", "qr", "pairing", "port", "token"]
        case .privacy:
            return [
                "privacy", "telemetry", "local", "keychain", "secrets", "data",
                "offline", "codegraph", "app management", "chrome", "playwright"
            ]
        case .keyboard:
            return [
                "keyboard", "shortcut", "hotkey", "keybinding", "command",
                "new chat", "settings", "composer", "inspector", "terminal"
            ]
        case .advanced:
            return [
                "reset", "defaults", "advanced", "caveman", "toon", "experimental",
                "timeout", "retry", "harness", "diagnostics", "export", "import",
                "reliability"
            ]
        }
    }

    /// Skills and Connectors speak for the app, on every tab and whichever project is open behind the window
    /// (`ContentView.paneScope`): their switches and lists are the app's, a project only deviates from them.
    var speaksForApp: Bool { self == .skills || self == .connectors }

    /// Memory & search speaks for the shared space of the chats that belong to no project. The runtime that owns
    /// that space is the Chat tab's; the Code tab's runtime answers for its folder only.
    /// An import brings chats and projects to that tab, so Import data speaks for it too.
    var speaksForSharedSpace: Bool { self == .memory || self == .dataImport }

    /// The pages that fill the window beside the category list with their own header and body.
    var hasOwnColumn: Bool { speaksForApp || speaksForSharedSpace }

    /// The page a settings entry point without a project lands on: the pane's concept, memory by default.
    static func appPage(for pane: CustomizePane?) -> SettingsCategory {
        switch pane {
        case .skills: return .skills
        case .mcp: return .connectors
        default: return .memory
        }
    }

    func matches(query: String) -> Bool {
        let q = query.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !q.isEmpty else { return true }
        if title.localizedCaseInsensitiveContains(q) { return true }
        return searchTerms.contains { $0.localizedCaseInsensitiveContains(q) }
    }
}

/// What the Memory & search and Import data pages show. They edit what the chat runtime owns, so they are live only
/// while that runtime is the one the window talks to; on the Code tab each says where its content is instead.
enum SharedSpacePageAccess: Equatable {
    case live
    /// The Chat tab is up but its runtime is still coming up: the page shows its loading state.
    case starting
    case belongsToChat

    static func resolve(surfaceMode: MokunSurfaceMode, runtimeServesChat: Bool) -> SharedSpacePageAccess {
        guard surfaceMode == .chat else { return .belongsToChat }
        return runtimeServesChat ? .live : .starting
    }
}
