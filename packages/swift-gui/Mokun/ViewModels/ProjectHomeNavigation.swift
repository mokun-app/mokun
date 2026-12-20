import Foundation
import Observation

/// Opening a chat project's home: the one path the sidebar row, ⌘K, "Project Settings…", a new project and
/// the composer's "open skills settings" share. The home reads its project by name (`ProjectPaneScope`), so
/// opening it leaves the open chat, the focused project and the runtime as they are.
@MainActor
enum ProjectHomeNavigation {
    /// The shared Mokun Chat space has no home: it is just shown as the chat.
    static func open(
        _ project: ChatProject,
        tab: ProjectHomeTab = .chats,
        section: ProjectHomeSection? = nil,
        appState: MokunAppState
    ) {
        guard !project.isSharedChatSpace, project.design == nil else { return }
        appState.navigationGuard.run {
            appState.dismissModal()
            appState.presentProjectHome(project.id, tab: tab, section: section)
        }
    }

    /// A settings entry point outside the home (composer menus, the privacy pane): the active project's home on
    /// the section its pane moved to, or the Settings page of the shared space.
    static func openSettings(pane: CustomizePane?, appState: MokunAppState, chatProjects: ChatProjectStore) {
        guard let project = chatProjects.activeProject, !project.isSharedChatSpace else {
            if let page = ChatDestination.appPage(for: pane) {
                appState.presentAppPage(page)
            } else {
                appState.presentSettings(.memory)
            }
            return
        }
        let section = ProjectHomeSection.section(for: pane)
        open(project, tab: section.tab, section: section, appState: appState)
    }
}

/// The "New project" sheet's fields and the create call.
@MainActor
@Observable
final class NewChatProjectModel {
    var name = ""
    var icon = PhosphorIcons.defaultId
    var color = ProjectPalette.defaultId
    private(set) var isCreating = false

    func reset() {
        name = ""
        icon = PhosphorIcons.defaultId
        color = ProjectPalette.defaultId
    }

    /// The created project; the Chat tab keeps the project it had (the home that opens reads it by name).
    func create(in store: ChatProjectStore) async throws -> ChatProject {
        isCreating = true
        defer { isCreating = false }
        return try await store.createProject(name: name, summary: "", icon: icon, color: color, select: false)
    }
}
