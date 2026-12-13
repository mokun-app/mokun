import Foundation

/// A page of the Settings window: an app-wide category, or a pane of the open
/// project (the window's second sidebar group).
enum SettingsDestination: Hashable {
    case app(SettingsCategory)
    case project(CustomizePane)

    var title: String {
        switch self {
        case .app(let category): return category.title
        case .project(let pane): return pane.title
        }
    }

    var systemImage: String {
        switch self {
        case .app(let category): return category.systemImage
        case .project(let pane): return pane.systemImage
        }
    }
}

/// Which level of a concept that exists at both levels a page shows.
enum SettingsScope: String, CaseIterable, Identifiable {
    case allProjects
    case thisProject

    var id: String { rawValue }

    var title: String {
        switch self {
        case .allProjects: return String(localized: "All projects", comment: "Settings scope switch: the app-wide level")
        case .thisProject: return String(localized: "This project", comment: "Settings scope switch and sidebar group: the open project's level")
        }
    }
}

/// Where the Settings window opens: a page and, on a paired page, its segment.
struct SettingsLanding: Equatable {
    var destination: SettingsDestination
    var scope: SettingsScope

    static func app(_ category: SettingsCategory) -> SettingsLanding {
        SettingsLanding(destination: .app(category), scope: .allProjects)
    }

    /// A project pane lands on its own page, or on the "This project" segment
    /// of the app category it is paired with.
    static func project(_ pane: CustomizePane) -> SettingsLanding {
        if let category = SettingsPairs.category(for: pane) {
            return SettingsLanding(destination: .app(category), scope: .thisProject)
        }
        return SettingsLanding(destination: .project(pane), scope: .thisProject)
    }
}

extension SettingsLanding {
    /// The page the user last left, when `mode` still offers it; nil = the window's first page.
    static func resumed(_ last: SettingsLanding?, mode: MokunSurfaceMode) -> SettingsLanding? {
        guard let last else { return nil }
        switch last.destination {
        case .project(let pane):
            return CustomizePane.panes(for: mode).contains(pane) ? last : nil
        case .app(let category):
            let paired = SettingsPairs.offeredPane(for: category, mode: mode) != nil
            return paired ? last : SettingsLanding(destination: last.destination, scope: .allProjects)
        }
    }
}

/// Concepts decided at both levels: one category whose page has an
/// "All projects" | "This project" switch. The project-level pane is that
/// category's second segment and has no entry of its own in the project group.
enum SettingsPairs {
    static let pairs: [(category: SettingsCategory, pane: CustomizePane)] = [
        (.shell, .security)
    ]

    static func pane(for category: SettingsCategory) -> CustomizePane? {
        pairs.first { $0.category == category }?.pane
    }

    static func category(for pane: CustomizePane) -> SettingsCategory? {
        pairs.first { $0.pane == pane }?.category
    }

    /// The paired pane when `mode` offers it in the window: only then does the category's page get its switch.
    /// No surface does: a code workspace's Shell & Security sits on its home, a chat project has none.
    static func offeredPane(for category: SettingsCategory, mode: MokunSurfaceMode) -> CustomizePane? {
        nil
    }
}

/// The project group of the sidebar: which panes it lists, what it is called,
/// and which project it speaks for.
enum SettingsProjectGroup {
    /// The panes the Settings window lists for the open project: an open design's only. A chat project's and a
    /// code workspace's panes sit on their homes, without those folded into an app category.
    static func panes(for mode: MokunSurfaceMode, onDesignTab: Bool = false) -> [CustomizePane] {
        guard onDesignTab else { return [] }
        return CustomizePane.panes(for: mode).filter { SettingsPairs.category(for: $0) == nil }
    }

    /// "Project Settings…" entry points: the group's first pane.
    static func firstLanding(for mode: MokunSurfaceMode, onDesignTab: Bool = false) -> SettingsLanding? {
        panes(for: mode, onDesignTab: onDesignTab).first.map(SettingsLanding.project)
    }

    static func label(projectName: String?) -> String {
        projectName.map { String(localized: "This project · \($0)", comment: "Settings sidebar group of the open project; the argument is its name") }
            ?? SettingsScope.thisProject.title
    }

    /// The Design tab's open design speaks for itself; Chat names its project;
    /// Code names the workspace folder.
    static func projectName(
        mode: MokunSurfaceMode,
        openDesign: String?,
        chatProject: String?,
        workspaceRoot: String?
    ) -> String? {
        let name: String?
        switch mode {
        case .chat: name = openDesign ?? chatProject
        case .code: name = workspaceRoot.flatMap { $0.isEmpty ? nil : URL(fileURLWithPath: $0).lastPathComponent }
        }
        return name.flatMap { $0.isEmpty ? nil : $0 }
    }
}
