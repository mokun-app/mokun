import Foundation
import Observation

/// The displayed chat's files as the runtime lists them (`listChatFiles`), plus
/// Keep and Delete for them. One instance per window (environment); the
/// shell drives it with `update(_:provider:)` and the inspector, Overview and
/// Canvas read `catalog(for:)` for the session they display.
///
/// A response is only accepted for the session it was requested for: a late
/// listing of chat A never lands after the user switched to chat B.
@MainActor
@Observable
final class ChatFilesStore {
    /// What makes the listing stale: another session, a new transcript
    /// message, a disk change under the project (`workspaceFilesRevision`),
    /// or a (re)connected runtime.
    struct Trigger: Equatable {
        var sessionId: String?
        var projectRoot: String?
        var messageCount: Int
        var filesRevision: Int
        var isConnected: Bool
    }

    private(set) var listing: ChatFilesListing?
    private(set) var lastError: String?
    /// Ref of a keep / delete in flight (disables the action).
    private(set) var pendingActionRef: String?
    /// Where the last keep put its file, for a detail that follows the file into the project.
    private(set) var lastKeep: ChatFileKeep?
    /// Where the last delete put its entry (`deletedId`), for the "Undo" that follows it.
    private(set) var lastDeletedId: String?

    @ObservationIgnored private weak var provider: ChatFilesProviding?
    @ObservationIgnored private var trigger: Trigger?
    @ObservationIgnored private var reloadTask: Task<Void, Never>?
    @ObservationIgnored private let debounce: Duration

    init(debounce: Duration = MokunTiming.inputDebounce) {
        self.debounce = debounce
    }

    /// The listing only when it belongs to `sessionId`.
    func listing(for sessionId: String?) -> ChatFilesListing? {
        guard let sessionId, let listing, listing.sessionId == sessionId else { return nil }
        return listing
    }

    func hasListing(for sessionId: String?) -> Bool {
        listing(for: sessionId) != nil
    }

    /// Transcript + listing for the session `state` shows (never another session's listing).
    func catalog(for state: AgentState?) -> ChatFileCatalog {
        ArtifactCatalog.collect(from: state, listing: listing(for: state?.sessionId))
    }

    /// The displayed chat's catalog without a read of the whole state: the
    /// service rebuilds it only when the transcript facts or the listing moved.
    func catalog(for api: MokunAPIService) -> ChatFileCatalog {
        api.fileCatalog(listing: listing(for: api.displayedSessionId))
    }

    /// Reloads when the trigger changed: at once for a new session or a
    /// reconnect, debounced for transcript / disk churn during a run.
    func update(_ next: Trigger, provider: ChatFilesProviding) {
        self.provider = provider
        guard next != trigger else { return }
        let previous = trigger
        trigger = next
        guard next.isConnected, let sessionId = next.sessionId, !sessionId.isEmpty else {
            reloadTask?.cancel()
            reloadTask = nil
            return
        }
        let immediate = previous?.sessionId != sessionId
            || previous?.projectRoot != next.projectRoot
            || previous?.isConnected != true
        if immediate { lastError = nil }
        scheduleReload(sessionId: sessionId, debounced: !immediate)
    }

    /// Re-lists the current session now (after a library action).
    func reload() {
        guard let sessionId = trigger?.sessionId, !sessionId.isEmpty else { return }
        scheduleReload(sessionId: sessionId, debounced: false)
    }

    func cancelPendingWork() {
        reloadTask?.cancel()
        reloadTask = nil
    }

    private func scheduleReload(sessionId: String, debounced: Bool) {
        reloadTask?.cancel()
        guard let provider else { return }
        let delay = debounce
        reloadTask = Task { [weak self] in
            if debounced, delay > .zero {
                try? await Task.sleep(for: delay)
                guard !Task.isCancelled else { return }
            }
            do {
                let listing = try await provider.listChatFiles(sessionId: sessionId)
                self?.accept(listing, for: sessionId)
            } catch {
                self?.reject(error, for: sessionId)
            }
        }
    }

    private func isCurrent(_ sessionId: String) -> Bool {
        !Task.isCancelled && trigger?.sessionId == sessionId
    }

    private func accept(_ listing: ChatFilesListing, for sessionId: String) {
        guard isCurrent(sessionId), listing.sessionId == sessionId else { return }
        if self.listing != listing { self.listing = listing }
        lastError = nil
    }

    private func reject(_ error: Error, for sessionId: String) {
        guard isCurrent(sessionId) else { return }
        lastError = error.localizedDescription
    }

    /// Where files this chat kept used to be → where they are now; the timeline maps earlier turns' cards through it.
    func keptRedirects(for sessionId: String?) -> [String: String] {
        listing(for: sessionId)?.keptRedirects ?? [:]
    }

    // MARK: - Keep and delete

    /// Moves the artifact's folder into the project (`library/…`); the listing then names it once, as kept.
    /// Returns a user-facing error, nil on success.
    func keep(_ artifact: InspectorArtifact, sessionId: String?) async -> String? {
        guard let sessionId, !sessionId.isEmpty, let ref = artifact.ref, artifact.canKeep else {
            return String(localized: "Only files this chat made can be saved to the project.")
        }
        return await perform(ref: ref) { provider in
            lastKeep = try await provider.keepChatFile(sessionId: sessionId, path: ref)
        }
    }

    /// Deletes the kept file's whole folder (`library/<top>`) for every chat of the project.
    func deleteKept(_ artifact: InspectorArtifact, sessionId: String?) async -> String? {
        guard let sessionId, !sessionId.isEmpty, let unit = artifact.keptUnit else {
            return String(localized: "This file is not in the project.")
        }
        return await perform(ref: unit) { provider in
            lastDeletedId = try await provider.deleteChatLibraryEntry(sessionId: sessionId, path: unit).deletedId
        }
    }

    /// Marks a kept file In context, or takes it out; `projectId` is the project whose files these are.
    func setInContext(_ artifact: InspectorArtifact, projectId: String, _ value: Bool) async -> String? {
        guard let ref = artifact.ref, artifact.isKept else { return String(localized: "Save the file to the project first.") }
        return await perform(ref: ref) { provider in
            try await provider.setChatProjectFileInContext(projectId: projectId, ref: ref, inContext: value)
        }
    }

    /// Keeps a file of this chat and marks it In context, in that order, as one action.
    func keepAndAddToContext(_ artifact: InspectorArtifact, sessionId: String?, projectId: String) async -> String? {
        guard let sessionId, !sessionId.isEmpty, let ref = artifact.ref, artifact.canKeep else {
            return String(localized: "Only files this chat made can be saved to the project.")
        }
        return await perform(ref: ref) { provider in
            let keep = try await provider.keepChatFile(sessionId: sessionId, path: ref)
            lastKeep = keep
            try await provider.setChatProjectFileInContext(projectId: projectId, ref: keep.path, inContext: true)
        }
    }

    private func perform(
        ref: String,
        _ action: @MainActor (ChatFilesProviding) async throws -> Void
    ) async -> String? {
        guard pendingActionRef == nil else { return String(localized: "Another change to the files is still running.") }
        guard let provider else { return String(localized: "Mokun is not connected.") }
        pendingActionRef = ref
        defer { pendingActionRef = nil }
        do {
            try await action(provider)
            reload()
            return nil
        } catch APIError.serverError(let message) {
            return message
        } catch {
            return error.localizedDescription
        }
    }
}
