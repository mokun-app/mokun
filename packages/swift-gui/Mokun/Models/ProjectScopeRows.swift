import Foundation

// What a project's Connectors and Skills lists show for one row: where it comes from and whether it runs here.
// The runtime sends `projectEnabled` (false iff this project switched the row off) and `scope` beside the
// row's own flag; a row at app scope carries neither switch and reads as on.

/// The origin label of a row in a project's list.
enum ProjectRowOrigin {
    case app
    case project

    var label: String {
        switch self {
        case .app: SurfaceModeCapabilities.mcpGlobalTitle
        case .project: SurfaceModeCapabilities.mcpScopeTitle
        }
    }
}

extension McpServerInfo {
    var origin: ProjectRowOrigin { scope == "project" ? .project : .app }

    /// Off in the app: a project cannot turn on what the app turned off.
    var isOffInApp: Bool { offInApp == true || (origin == .app && !enabled) }

    /// The position of the row's switch in a project: its own flag for a project server, this project's
    /// off-list for an app one.
    var projectSwitchOn: Bool {
        if isOffInApp { return false }
        if isReadOnly { return enabled && (projectEnabled ?? true) }
        switch origin {
        case .project: return enabled
        case .app: return projectEnabled ?? true
        }
    }

    /// Edit and delete belong to the file's own tool.
    var isReadOnly: Bool { readOnly == true }

    /// Whether the server runs where the list is shown.
    func isActive(inProject: Bool) -> Bool { inProject ? projectSwitchOn : enabled }

    /// This row after the user moved its switch in a project (optimistic copy).
    func settingProjectSwitch(_ on: Bool) -> McpServerInfo {
        var copy = self
        if origin == .project && !isReadOnly { copy.enabled = on } else { copy.projectEnabled = on }
        return copy
    }
}

extension SkillState {
    var origin: ProjectRowOrigin { scope == "project" ? .project : .app }
    var projectSwitchOn: Bool { projectEnabled ?? true }
}
