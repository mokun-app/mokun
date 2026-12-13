import Foundation

/// Archiving a chat project: it leaves the lists and its automations pause; nothing is deleted. The runtime owns
/// the rule (the shared space and design projects refuse with their own text), so a refusal reaches the person as thrown.
extension ChatProjectStore {
    /// Archived chat projects, the most recently archived first.
    var archivedProjects: [ChatProject] {
        allChatProjects.filter(\.isArchived).sorted { ($0.archivedAt ?? 0) > ($1.archivedAt ?? 0) }
    }

    /// Returns whether it was the Chat tab's project; the tab then falls back to the shared space.
    @discardableResult
    func archiveProject(_ project: ChatProject) async throws -> Bool {
        let wasActive = activeProjectId == project.id
        try await changeArchived(project, true)
        if wasActive, let fallback = activeProject { try? setActiveProject(fallback) }
        return wasActive
    }

    func restoreArchivedProject(_ project: ChatProject) async throws {
        try await changeArchived(project, false)
    }
}

/// The runtime's refusal of an archive change, in its own words.
struct ChatProjectArchiveRefusal: LocalizedError {
    let message: String
    var errorDescription: String? { message }
}

private extension ChatProjectStore {
    func changeArchived(_ project: ChatProject, _ value: Bool) async throws {
        do {
            try await update(project, ["archived": value])
        } catch APIError.serverError(let message) {
            throw ChatProjectArchiveRefusal(message: message)
        }
    }
}

/// Where the window goes when a project is archived.
enum ChatProjectArchiveTarget: Equatable {
    /// Nothing open belongs to the archived project.
    case stay
    /// The project's home or one of its chats is open: back to the shared Mokun Chat, the one chat space that
    /// belongs to no project and can never be archived.
    case sharedChat

    static func after(
        archiving projectId: String, activeProjectId: String?, openHomeId: String?, openChatProjectId: String?
    ) -> ChatProjectArchiveTarget {
        [activeProjectId, openHomeId, openChatProjectId].contains(projectId) ? .sharedChat : .stay
    }
}
