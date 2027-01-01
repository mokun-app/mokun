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

/// Where the Settings window opens: a page.
struct SettingsLanding: Equatable {
    var destination: SettingsDestination

    static func app(_ category: SettingsCategory) -> SettingsLanding {
        SettingsLanding(destination: .app(category))
    }

    /// A project pane lands on its own page; the project's shell rules have no page in the window and open Shell & security.
    static func project(_ pane: CustomizePane) -> SettingsLanding {
        SettingsProjectGroup.isListed(pane)
            ? SettingsLanding(destination: .project(pane))
            : .app(.shell)
    }
}

extension SettingsLanding {
    /// The page the user last left, when `mode` still offers it; nil = the window's first page.
    static func resumed(_ last: SettingsLanding?, mode: MokunSurfaceMode) -> SettingsLanding? {
        guard let last else { return nil }
        guard case .project(let pane) = last.destination else { return last }
        return CustomizePane.panes(for: mode).contains(pane) ? last : nil
    }
}

/// The project group of the sidebar: which panes it lists, what it is called,
/// and which project it speaks for.
enum SettingsProjectGroup {
    /// The panes the Settings window lists for the open project: an open design's only. A chat project's and a
    /// code workspace's panes sit on their homes, without those folded into an app category.
    static func panes(for mode: MokunSurfaceMode, onDesignTab: Bool = false) -> [CustomizePane] {
        guard onDesignTab else { return [] }
        return CustomizePane.panes(for: mode).filter(isListed)
    }

    /// Every pane but Security, whose page is the app's Shell & security, and Hooks, which a design has none of.
    static func isListed(_ pane: CustomizePane) -> Bool { pane != .security && pane != .hooks }

    /// "Project Settings…" entry points: the group's first pane.
    static func firstLanding(for mode: MokunSurfaceMode, onDesignTab: Bool = false) -> SettingsLanding? {
        panes(for: mode, onDesignTab: onDesignTab).first.map(SettingsLanding.project)
    }

    static var thisProjectTitle: String {
        String(localized: "This project", comment: "Settings sidebar group: the open project's level")
    }

    static func label(projectName: String?) -> String {
        projectName.map { String(localized: "This project · \($0)", comment: "Settings sidebar group of the open project; the argument is its name") }
            ?? thisProjectTitle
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
