import SwiftUI

/// Slot rule per tab. Code: Folder · Changes · Sub-Agents · Background, always all four; Code has no Overview.
/// Chat: Overview · Folder · Sub-Agents, plus Background only while the session has background work;
/// Chat has no Changes slot. A fixed slot without content stays in place, dimmed and disabled.
enum InspectorTab: String, CaseIterable, Identifiable {
    /// Plan, the chat's files (deliverables) and sources.
    case overview = "Overview"
    /// The explorer of the folder the session works in: the workspace (Code) or the attached working folder (Chat).
    case folder = "Folder"
    case changes = "Changes"
    /// The sub-agents this session spawned, running and done.
    case agents = "Agents"
    /// The shell's background tasks.
    case background = "Background"

    var id: String { rawValue }

    var title: String {
        switch self {
        case .overview: return String(localized: "Overview")
        case .folder: return String(localized: "Folder")
        case .changes: return String(localized: "Uncommitted files")
        case .agents: return String(localized: "Sub-Agents")
        case .background:
            return String(localized: "inspector.tab.background", defaultValue: "Background", comment: "Name of the inspector slot that lists the shell's background tasks")
        }
    }

    var icon: String {
        switch self {
        case .overview: return "square.grid.2x2"
        case .folder:   return "folder"
        case .changes:  return "arrow.triangle.branch"
        case .agents:   return MokunSymbol.robot
        case .background: return "play.circle"
        }
    }

    /// Why the slot is disabled; Overview is always enabled.
    func disabledReason(mode: MokunSurfaceMode) -> String? {
        switch self {
        case .overview: return nil
        case .folder:
            return mode == .code ? String(localized: "No project") : String(localized: "No folder attached", comment: "Inspector Folder slot tooltip while the chat has no working folder")
        case .changes: return String(localized: "Not a git repository", comment: "Inspector Changes slot tooltip and empty state")
        case .agents: return String(localized: "No sub-agents in this chat yet", comment: "Inspector Sub-Agents slot tooltip while the chat spawned none")
        case .background: return String(localized: "No background tasks", comment: "Inspector Background slot tooltip while no task exists")
        }
    }

    /// The stored selection; "Files" and "Chat files" are the pre-unification names of Folder and Overview, "Run log" of Background.
    static func stored(_ raw: String) -> InspectorTab? {
        switch raw {
        case "Files": return .folder
        case "Chat files": return .overview
        case "Run log": return .background
        default: return InspectorTab(rawValue: raw)
        }
    }

    /// What shows when nothing was picked: Code opens on its Folder, Chat on its Overview.
    static func defaultTab(for mode: MokunSurfaceMode) -> InspectorTab {
        mode == .code ? .folder : .overview
    }

    /// The remembered slot while it is enabled, else the surface default (a slot the mode always shows).
    static func resolve(stored raw: String, mode: MokunSurfaceMode, enabled: Set<InspectorTab>) -> InspectorTab {
        if let picked = stored(raw), enabled.contains(picked) { return picked }
        return defaultTab(for: mode)
    }

    /// Chat has no git slot and shows Background only while there is background work; Code has no Overview.
    static func slotTabs(mode: MokunSurfaceMode, hasBackgroundTasks: Bool) -> [InspectorTab] {
        InspectorTab.allCases.filter { tab in
            switch tab {
            case .overview: return mode != .code
            case .changes: return mode == .code
            case .background: return mode == .code || hasBackgroundTasks
            default: return true
            }
        }
    }

    /// The canonical spelling of a stored pre-unification name, else nil. A pick that is merely not enabled yet
    /// is never rewritten: Changes and Background become available asynchronously after launch.
    static func migratedStored(_ raw: String) -> String? {
        guard let tab = stored(raw), tab.rawValue != raw else { return nil }
        return tab.rawValue
    }

    /// Code: the workspace root is set. Chat: a working folder is attached.
    static func folderAvailable(mode: MokunSurfaceMode, workspaceRoot: String?, workingFolder: String?) -> Bool {
        (mode == .code ? workspaceRoot : workingFolder)?.nilIfEmpty != nil
    }

    static func transcriptHasShellRows(_ messages: [StoreMessage]) -> Bool {
        messages.contains { message in
            guard message.isTool, let name = message.toolName?.lowercased() else { return false }
            return name.hasPrefix("shell_")
        }
    }
}

/// What decides which slots have content.
struct InspectorSlotFacts: Equatable {
    var mode: MokunSurfaceMode
    var folderAvailable = false
    /// The runtime's verdict (or the local probe) for the folder the Folder slot shows.
    var isGitRepository = false
    var hasSubAgents = false
    var runningSubAgents = 0
    var hasBackgroundTasks = false
    var runningBackgroundTasks = 0
}

struct InspectorSlot: Identifiable, Equatable {
    let tab: InspectorTab
    let isEnabled: Bool
    /// Running count shown on the slot (Sub-Agents, Background).
    let badge: Int
    let disabledReason: String?

    var id: String { tab.id }

    /// The slots of the mode, in their fixed order.
    static func all(_ facts: InspectorSlotFacts) -> [InspectorSlot] {
        InspectorTab.slotTabs(mode: facts.mode, hasBackgroundTasks: facts.hasBackgroundTasks).map { tab in
            let enabled: Bool
            let badge: Int
            switch tab {
            case .overview: (enabled, badge) = (true, 0)
            case .folder: (enabled, badge) = (facts.folderAvailable, 0)
            case .changes: (enabled, badge) = (facts.folderAvailable && facts.isGitRepository, 0)
            case .agents: (enabled, badge) = (facts.hasSubAgents, facts.runningSubAgents)
            case .background: (enabled, badge) = (facts.hasBackgroundTasks, facts.runningBackgroundTasks)
            }
            return InspectorSlot(
                tab: tab,
                isEnabled: enabled,
                badge: enabled ? badge : 0,
                disabledReason: enabled ? nil : tab.disabledReason(mode: facts.mode)
            )
        }
    }

    static func enabledTabs(_ slots: [InspectorSlot]) -> Set<InspectorTab> {
        Set(slots.filter(\.isEnabled).map(\.tab))
    }
}
