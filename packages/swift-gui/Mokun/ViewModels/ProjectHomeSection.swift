import CoreGraphics
import Foundation

/// A section of a project home's Knowledge or Settings tab: the left list names them, the right column shows one.
/// Knowledge holds content only (what the project knows); every switch lives in Settings.
enum ProjectHomeSection: String, CaseIterable, Identifiable {
    case instructions
    case sources
    case memories
    case general
    case mcp
    case skills
    case hooks
    case memorySearch
    case shell

    var id: String { rawValue }

    var tab: ProjectHomeTab {
        switch self {
        case .instructions, .sources, .memories: return .knowledge
        case .general, .mcp, .skills, .hooks, .memorySearch, .shell: return .settings
        }
    }

    var title: String {
        switch self {
        case .instructions: return String(localized: "Instructions")
        case .sources: return String(localized: "Sources")
        case .memories: return String(localized: "Memories")
        case .general: return String(localized: "General")
        case .mcp: return String(localized: "Connectors")
        case .skills: return String(localized: "Skills")
        case .hooks: return String(localized: "Hooks")
        case .memorySearch: return String(localized: "Memory & search")
        case .shell: return String(localized: "Shell & security")
        }
    }

    /// The title of the card the section opens with, which the page leaves out (the list beside it says it): the
    /// Settings window's pane title where the section is one of its panes.
    var paneTitle: String { self == .mcp ? CustomizePane.mcp.title : title }

    /// The glyph of the Settings window's pane for the same concept where there is one.
    var systemImage: String {
        switch self {
        case .instructions: return "text.alignleft"
        case .sources: return CustomizePane.index.systemImage
        case .memories: return CustomizePane.memory.systemImage
        case .general: return "gearshape"
        case .mcp: return CustomizePane.mcp.systemImage
        case .skills: return CustomizePane.skills.systemImage
        case .hooks: return CustomizePane.hooks.systemImage
        case .memorySearch: return "magnifyingglass"
        case .shell: return CustomizePane.security.systemImage
        }
    }

    /// Where a project pane of the retired "This project" settings group lives now; no pane (the "Project
    /// Settings…" entry) lands on General, and so do the panes a chat project never had.
    static func section(for pane: CustomizePane?, kind: ProjectKind = .chat) -> ProjectHomeSection {
        switch pane {
        case .memory, .index: return .memorySearch
        case .mcp: return .mcp
        case .skills: return .skills
        case .hooks: return kind == .code ? .hooks : .general
        case .security: return .shell
        case .docsync: return kind == .code ? .memorySearch : .general
        case nil: return .general
        }
    }

    /// The switches of the section a project can take over from the app.
    var switchKeys: [SwitchKey] {
        switch self {
        case .mcp: return [.mcpEnabled]
        case .skills: return [.skillsEnabled]
        case .memorySearch: return [.autoMemoryEnabled, .projectKnowledgeEnabled, .projectRerankerEnabled]
        case .shell: return [.shellAutoApprove, .shellOsSandboxMode, .shellSandboxFullNetwork, .shellSandboxLocalServers]
        case .instructions, .sources, .memories, .general, .hooks: return []
        }
    }
}

extension ProjectHomeTab {
    /// The sections the tab's left list offers; empty for the tabs that are one page. Only a code project has hooks.
    func sections(for kind: ProjectKind) -> [ProjectHomeSection] {
        switch self {
        case .knowledge: return [.instructions, .sources, .memories]
        case .settings: return [.general, .mcp, .skills] + (kind == .code ? [.hooks] : []) + [.memorySearch, .shell]
        default: return []
        }
    }

    var defaultSection: ProjectHomeSection? { sections(for: .code).first }
}

/// The section each tab of each project's home shows. Kept in memory while the app runs — switching projects
/// or tabs and coming back finds the section where it was left — and never persisted.
struct ProjectHomeSectionMemory: Equatable {
    private var chosen: [Key: ProjectHomeSection] = [:]

    private struct Key: Hashable {
        let projectId: String
        let tab: ProjectHomeTab
    }

    /// The remembered section of `tab`, else its first; nil for a tab without sections.
    func section(of tab: ProjectHomeTab, in projectId: String) -> ProjectHomeSection? {
        chosen[Key(projectId: projectId, tab: tab)] ?? tab.defaultSection
    }

    mutating func select(_ section: ProjectHomeSection, in projectId: String) {
        chosen[Key(projectId: projectId, tab: section.tab)] = section
    }
}

/// Whether a tab's content area has the room for the section list beside the section.
enum ProjectHomeLayout {
    /// The Settings window's own threshold: below it its category list becomes a menu above the page.
    static let twoColumnMinimumWidth: CGFloat = 720

    static func showsSectionList(contentWidth: CGFloat) -> Bool {
        contentWidth >= twoColumnMinimumWidth
    }
}
