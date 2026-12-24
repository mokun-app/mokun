import Foundation
import SwiftUI

/// The repos the phone may open code chats in: the Code row and page of the drawer read it. Refreshed
/// when the shell appears, when the drawer opens and on pull to refresh; a Mac that cannot list code
/// projects (older, or the setting is off) reads as "none".
@MainActor
final class CodeCatalog: ObservableObject {
    @Published private(set) var reply = CodeProjectsReply()

    var projects: [CodeProject] { reply.projects }

    func project(id: String) -> CodeProject? { reply.projects.first { $0.projectId == id } }

    func refresh(using api: CompanionAPI) async {
        reply = await api.listCodeProjects()
    }
}

extension SessionSummary {
    /// A chat of a repo's code runtime (`kind: "code"`), opened on that repo's own surface.
    var isCode: Bool { kind == "code" }

    /// The repo this code chat belongs to; nil for any other chat.
    var codeProject: CodeProject? {
        guard isCode, let id = projectId, !id.isEmpty else { return nil }
        return CodeProject(projectId: id, name: projectName ?? String(localized: "Code"), live: false)
    }
}

extension SessionSummary {
    /// The chat as its repo's own runtime shows it: filed under that repo, so the header reads the repo
    /// name rather than the chat runtime's generic project.
    func onRepo(_ project: CodeProject) -> SessionSummary {
        var copy = SessionSummary(
            id: id, title: title, projectName: project.name, messageCount: messageCount, updatedAt: updatedAt,
            projectId: projectId ?? project.projectId, workspaceRoot: workspaceRoot, kind: kind ?? "code",
            projectIcon: projectIcon, projectColor: projectColor, projectPinned: projectPinned)
        copy.archivedAt = archivedAt
        copy.pinnedAt = pinnedAt
        copy.origin = origin
        copy.preview = preview
        copy.projectDesign = projectDesign
        copy.unavailable = unavailable
        return copy
    }

    /// What the chat's row and the open chat say while its folder is not there.
    static func folderUnavailableText(host: String) -> String {
        String(localized: "This chat’s folder is not available on your \(host) right now.")
    }

    /// Whether `chat` is unavailable now: the list's row decides, the one the chat was opened with only
    /// while the list does not hold it.
    static func isUnavailable(_ chat: SessionSummary, in list: [SessionSummary]) -> Bool {
        (list.first { $0.id == chat.id } ?? chat).isUnavailable
    }
}

private struct ChatFolderUnavailableKey: EnvironmentKey {
    static let defaultValue = false
}

extension EnvironmentValues {
    /// The chat on screen is a code chat whose folder the computer cannot reach right now.
    var chatFolderUnavailable: Bool {
        get { self[ChatFolderUnavailableKey.self] }
        set { self[ChatFolderUnavailableKey.self] = newValue }
    }
}
