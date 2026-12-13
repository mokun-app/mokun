import Foundation
import Observation

/// The files a chat owns when it is about to be deleted: the ones kept in the project stay, the others go with
/// the chat unless the user keeps them first. The sheet shows this list; a chat without files keeps the plain
/// confirmation.
@MainActor
@Observable
final class ChatDeleteFilesModel {
    /// One file of the chat as the user knows it (a folder of an artifact is one file).
    struct File: Identifiable, Equatable {
        /// `artifacts/<name>`, `library/<name>`, … — the unit the runtime moves or deletes as one.
        let id: String
        let name: String
        /// A file of the unit: its kind picks the icon, its ref is what Keep sends.
        let ref: String
        let sampleName: String
        var isKept: Bool
        var canKeep: Bool
    }

    enum Phase: Equatable {
        case idle
        case loading
        /// No files, or the runtime could not list them: today's plain confirmation.
        case plain
        case sheet
    }

    private(set) var phase: Phase = .idle
    private(set) var files: [File] = []
    private(set) var keepingId: String?
    private(set) var failure: String?

    @ObservationIgnored private var loadTask: Task<Void, Never>?

    var deletedCount: Int { files.filter { !$0.isKept }.count }

    /// "Delete chat and 3 files", or "Delete chat" when nothing goes with it.
    var deleteTitle: String {
        deletedCount == 0 ? String(localized: "Delete chat") : String(localized: "Delete chat and \(deletedCount) files")
    }

    func reset() {
        loadTask?.cancel()
        loadTask = nil
        phase = .idle
        files = []
        keepingId = nil
        failure = nil
    }

    func load(sessionId: String, provider: ChatFilesProviding) {
        reset()
        phase = .loading
        loadTask = Task { [weak self] in
            do {
                let listing = try await provider.listChatFiles(sessionId: sessionId)
                guard !Task.isCancelled else { return }
                let files = Self.files(of: listing)
                self?.files = files
                self?.phase = files.isEmpty ? .plain : .sheet
            } catch {
                guard !Task.isCancelled else { return }
                self?.phase = .plain
            }
        }
    }

    /// Moves the file into the project; its row then reads "Stays in the project".
    func keep(_ file: File, sessionId: String, provider: ChatFilesProviding) async {
        guard keepingId == nil, file.canKeep else { return }
        keepingId = file.id
        failure = nil
        defer { keepingId = nil }
        do {
            _ = try await provider.keepChatFile(sessionId: sessionId, path: file.ref)
            guard let index = files.firstIndex(where: { $0.id == file.id }) else { return }
            files[index].isKept = true
            files[index].canKeep = false
        } catch APIError.serverError(let message) {
            failure = message
        } catch {
            failure = error.localizedDescription
        }
    }

    // MARK: Pure

    /// `artifacts/<name>/…` is one file named `<name>`; a loose page is itself.
    static func unit(of ref: String) -> String {
        let segments = ref.split(separator: "/")
        return segments.count >= 3 ? segments.prefix(2).joined(separator: "/") : ref
    }

    /// The chat's files: its own `artifacts/`, `skill_output/` and `uploads/`, and what it kept in the project.
    /// Other chats' kept files are not its.
    static func files(of listing: ChatFilesListing) -> [File] {
        var order: [String] = []
        var byId: [String: File] = [:]
        for entry in listing.entries {
            if entry.isKept, entry.sourceSessionId != listing.sessionId { continue }
            let id = unit(of: entry.path)
            guard byId[id] == nil else { continue }
            order.append(id)
            byId[id] = File(
                id: id,
                name: (id as NSString).lastPathComponent,
                ref: entry.path,
                sampleName: (entry.path as NSString).lastPathComponent,
                isKept: entry.isKept,
                canKeep: !entry.isKept && (entry.path.hasPrefix("artifacts/") || entry.path.hasPrefix("skill_output/"))
            )
        }
        return order.compactMap { byId[$0] }
    }
}
