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
    case memorySearch
    case design
    case storage
    case danger
    /// Code workspaces only: the panes the Settings window's "This project" group held.
    case subAgents
    case shell
    case docsync

    var id: String { rawValue }

    var tab: ProjectHomeTab {
        switch self {
        case .instructions, .sources, .memories: return .knowledge
        case .general, .mcp, .skills, .memorySearch, .design, .storage, .danger, .subAgents, .shell, .docsync:
            return .settings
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
        case .memorySearch: return String(localized: "Memory & search")
        case .design: return String(localized: "Design")
        case .storage: return String(localized: "Storage")
        case .danger: return String(localized: "Danger zone")
        case .subAgents: return CustomizePane.subAgents.title
        case .shell: return String(localized: "Shell & security")
        case .docsync: return CustomizePane.docsync.title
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
        case .memorySearch: return "magnifyingglass"
        case .design: return "paintpalette"
        case .storage: return "internaldrive"
        case .danger: return "exclamationmark.triangle"
        case .subAgents: return CustomizePane.subAgents.systemImage
        case .shell: return CustomizePane.security.systemImage
        case .docsync: return CustomizePane.docsync.systemImage
        }
    }

    /// Where a project pane of the retired "This project" settings group lives now; no pane (the "Project
    /// Settings…" entry) lands on General, and so do the panes a chat project never had.
    static func section(for pane: CustomizePane?, kind: ProjectKind = .chat) -> ProjectHomeSection {
        switch pane {
        case .memory, .index: return .memorySearch
        case .mcp: return .mcp
        case .skills: return .skills
        case .subAgents: return kind == .code ? .subAgents : .general
        case .security: return kind == .code ? .shell : .general
        case .docsync: return kind == .code ? .docsync : .general
        case nil: return .general
        }
    }

    /// The sections of `tab` in `kind`'s home. A code workspace has no storage of its own and nothing to delete.
    static func sections(of tab: ProjectHomeTab, for kind: ProjectKind) -> [ProjectHomeSection] {
        switch (tab, kind) {
        case (.knowledge, _): return [.instructions, .sources, .memories]
        case (.settings, .chat): return [.general, .mcp, .skills, .memorySearch, .design, .storage, .danger]
        case (.settings, .code): return [.general, .mcp, .skills, .memorySearch, .subAgents, .shell, .docsync]
        default: return []
        }
    }
}

extension ProjectHomeTab {
    /// The sections the tab's left list offers in a chat project's home; empty for the tabs that are one page.
    var sections: [ProjectHomeSection] { sections(for: .chat) }

    func sections(for kind: ProjectKind) -> [ProjectHomeSection] {
        ProjectHomeSection.sections(of: self, for: kind)
    }

    var defaultSection: ProjectHomeSection? { sections.first }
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
