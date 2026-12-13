import SwiftUI

/// What the companion tier lets the phone call. Mirrors `IPC_COMPANION_METHODS` (`method-risk-map.ts`) for the
/// methods behind a visible action; a code runtime's listener omits every chat-project method.
enum CompanionTier {
    static func allows(_ method: String, on surface: RuntimeSurface) -> Bool {
        !surface.isCode && chatSurfaceMethods.contains(method)
    }

    /// Not here, because the tier refuses them: `promoteChatArtifact` (Keep in project) and `moveSessionToProject`.
    private static let chatSurfaceMethods: Set<String> = [
        "listProjects", "getChatProject", "createChatProject", "updateChatProject", "deleteProject",
    ]
}

enum ProjectAction: Hashable {
    case edit, pin, unpin, archive, restore, delete
}

/// The actions a project row or page offers, in menu order: only those whose method the tier admits.
enum ProjectActionPolicy {
    static func actions(for project: ChatProjectGroup, on surface: RuntimeSurface) -> [ProjectAction] {
        var actions: [ProjectAction] = []
        if CompanionTier.allows("updateChatProject", on: surface) {
            actions = project.archived ? [.restore] : [.edit, project.pinned ? .unpin : .pin, .archive]
        }
        if CompanionTier.allows("deleteProject", on: surface), project.workspaceRoot != nil { actions.append(.delete) }
        return actions
    }
}

/// The sheet, the confirmation and the refusal a project action raises; the drawer shows them in one place.
@MainActor
final class ProjectActionModel: ObservableObject {
    @Published var editing: ChatProjectGroup?
    @Published var deleting: ChatProjectGroup?
    /// The runtime's own words when it refused an action.
    @Published var refusal: String?

    func perform(_ action: ProjectAction, on project: ChatProjectGroup, api: CompanionAPI) {
        switch action {
        case .edit: editing = project
        case .delete: deleting = project
        case .pin, .unpin:
            Haptics.success()
            Task { refusal = await api.updateProject(id: project.id, pinned: action == .pin) }
        case .archive, .restore:
            Haptics.selection()
            Task { refusal = await api.updateProject(id: project.id, archived: action == .archive) }
        }
    }

    static func title(_ action: ProjectAction) -> String {
        switch action {
        case .edit: return String(localized: "Edit project")
        case .pin: return String(localized: "Pin")
        case .unpin: return String(localized: "Unpin")
        case .archive: return String(localized: "Archive project")
        case .restore: return String(localized: "Restore")
        case .delete: return String(localized: "Delete project")
        }
    }

    static func symbol(_ action: ProjectAction) -> String {
        switch action {
        case .edit: return "pencil"
        case .pin: return "pin"
        case .unpin: return "pin.slash"
        case .archive: return "archivebox"
        case .restore: return "tray.and.arrow.up"
        case .delete: return "trash"
        }
    }
}

/// A project's menu entries: its row's long press and its page's menu.
struct ProjectActionButtons: View {
    let project: ChatProjectGroup
    @EnvironmentObject private var api: CompanionAPI
    @EnvironmentObject private var model: ProjectActionModel

    var body: some View {
        ForEach(ProjectActionPolicy.actions(for: project, on: api.surface), id: \.self) { action in
            Button(role: action == .delete ? .destructive : nil) {
                model.perform(action, on: project, api: api)
            } label: {
                Label(ProjectActionModel.title(action), systemImage: ProjectActionModel.symbol(action))
            }
        }
    }
}

/// Presents what `ProjectActionModel` raises.
struct ProjectActionsHost: ViewModifier {
    @ObservedObject var model: ProjectActionModel
    @EnvironmentObject private var api: CompanionAPI

    func body(content: Content) -> some View {
        content
            .sheet(item: $model.editing) { ProjectEditView(existing: $0) }
            .confirmationDialog(
                "Delete project?",
                isPresented: Binding(get: { model.deleting != nil }, set: { if !$0 { model.deleting = nil } }),
                titleVisibility: .visible
            ) {
                Button("Delete project and its chats", role: .destructive) {
                    Haptics.warning()
                    if let project = model.deleting, let root = project.workspaceRoot {
                        Task { await api.deleteProject(workspaceRoot: root, projectId: project.id) }
                    }
                    model.deleting = nil
                }
                Button("Cancel", role: .cancel) { model.deleting = nil }
            } message: {
                Text("This removes the project and every chat in it — files and all.")
            }
            .alert(
                "The project could not be changed",
                isPresented: Binding(get: { model.refusal != nil }, set: { if !$0 { model.refusal = nil } })
            ) {
                Button("OK", role: .cancel) { model.refusal = nil }
            } message: {
                Text(model.refusal ?? "")
            }
    }
}
