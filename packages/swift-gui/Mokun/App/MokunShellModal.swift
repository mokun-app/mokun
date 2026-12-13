// MokunShellModal.swift

import SwiftUI

enum ShellModal: Equatable {
    /// App-wide preferences and, in a second sidebar group, what the open project decides for itself.
    case settings
    /// One sub-agent run's details; the dialog resolves the run live from the
    /// transcript, so it keeps updating while the agent works.
    case subAgent(startMessageId: String)
    /// A design system being imported: what the runtime is doing, then done or why not.
    case designImport
    /// A picture shown large (`ShellImageLightbox`), by absolute file path.
    case image(path: String)
}

/// Panes of the Settings window's project group — per-project settings and resources.
enum CustomizePane: String, CaseIterable, Identifiable {
    case memory = "Memory"
    case index = "Index"
    case subAgents = "Sub-Agents"
    case mcp = "MCP"
    case skills = "Skills"
    case security = "Shell & security"
    case docsync = "DocSync"

    var id: String { rawValue }

    /// Display name; `rawValue` stays the identifier.
    var title: String {
        switch self {
        case .memory: return String(localized: "Memory", comment: "Customize pane")
        case .index: return String(localized: "Index", comment: "Customize pane: indexed folders")
        case .subAgents: return String(localized: "Sub-Agents", comment: "Customize pane")
        case .skills: return String(localized: "Skills", comment: "Customize pane")
        case .security: return String(localized: "Shell & security", comment: "Customize pane")
        case .docsync: return String(localized: "DocSync", comment: "Customize pane: library docs matching the project's stack")
        case .mcp: return String(localized: "Connectors", comment: "Customize pane")
        }
    }

    var systemImage: String {
        switch self {
        case .memory:    return "brain"
        case .index:     return "doc.text.magnifyingglass"
        case .subAgents: return "person.2"
        case .mcp:       return MokunSymbol.mcp
        case .skills:    return MokunSymbol.skill
        case .security:  return "lock.shield"
        case .docsync:   return "doc.text.fill"
        }
    }

    var subtitle: String {
        switch self {
        case .memory: return String(localized: "What Mokun remembers across chats")
        case .index: return String(localized: "Which folders Mokun can search and quote")
        case .subAgents: return String(localized: "Sub-agents for side tasks and parallel work")
        case .mcp: return String(localized: "Apps and services Mokun can use")
        case .skills: return String(localized: "Installed skills and what they may run")
        case .security: return String(localized: "What shell commands may do without asking")
        case .docsync: return String(localized: "Library docs matching this project's stack")
        }
    }

    static var codePanes: [CustomizePane] {
        [.memory, .index, .subAgents, .mcp, .skills, .security, .docsync]
    }

    /// The panes of a chat project, a design project and the shared space. A chat project shows them on its home's
    /// Knowledge and Settings tabs, the shared space on the Settings window's app pages; only an open design lists them in the Settings
    /// window (`SettingsProjectGroup`). No shell hooks, sub-agents or DocSync.
    static var chatPanes: [CustomizePane] {
        [.memory, .index, .mcp, .skills]
    }

    static func panes(for mode: MokunSurfaceMode) -> [CustomizePane] {
        mode.capabilities.customizePanes
    }
}

