// ViewModels/ComposerQueueViewModel.swift
// State + actions for the composer queue list (remove / edit / steer).
// The runtime owns the queue; this model only holds optimistic marks until the
// next state push confirms them, plus the inline-edit draft.

import Foundation
import Observation

@MainActor
@Observable
final class ComposerQueueViewModel {
    /// Steer pressed and not answered yet. From the answer on the item's own `steer` decides: a Stop
    /// takes it back while the item stays queued.
    private(set) var pendingSteerIds: Set<String> = []
    /// Remove pressed; hidden right away, restored if the runtime refuses.
    private(set) var pendingRemovalIds: Set<String> = []
    private(set) var editingId: String?
    var editDraft = ""
    /// Lets the edited message be sent again.
    private var release: (@MainActor () -> Void)?

    func rows(for queue: [ComposerQueueItem]) -> [ComposerQueueRowPresentation] {
        ComposerQueueRowPresentation.rows(
            queue: queue,
            hiddenIds: pendingRemovalIds,
            steeringIds: pendingSteerIds
        )
    }

    /// Drops optimistic marks (and an open edit) for items the runtime no
    /// longer lists — an item left for the transcript, a removal landed.
    func reconcile(with queue: [ComposerQueueItem]) {
        let live = Set(queue.map(\.id))
        pendingSteerIds.formIntersection(live)
        pendingRemovalIds.formIntersection(live)
        if let editingId, !live.contains(editingId) { cancelEdit() }
    }

    /// Returns a user-facing error message, or nil on success.
    func steer(_ id: String, client: any MokunAPIClient) async -> String? {
        guard !pendingSteerIds.contains(id) else { return nil }
        pendingSteerIds.insert(id)
        defer { pendingSteerIds.remove(id) }
        if editingId == id { cancelEdit() }
        do {
            let result = try await client.steerComposerQueue(id: id)
            guard result.success else {
                return ComposerQueueRowPresentation.steerFailureMessage(reason: result.reason)
            }
            return nil
        } catch {
            return String(localized: "Could not send it now — \(error.localizedDescription)")
        }
    }

    func remove(_ id: String, client: any MokunAPIClient) async -> String? {
        pendingRemovalIds.insert(id)
        if editingId == id { cancelEdit() }
        do {
            if try await client.clearComposerQueue(id: id) { return nil }
            pendingRemovalIds.remove(id)
            return String(localized: "Could not remove the queued message.")
        } catch {
            pendingRemovalIds.remove(id)
            return String(localized: "Could not remove the queued message — \(error.localizedDescription)")
        }
    }

    private var isCommittingEdit = false

    func beginEdit(_ item: ComposerQueueItem, client: any MokunAPIClient) {
        guard item.steer != true, !pendingSteerIds.contains(item.id), editingId != item.id else { return }
        release?()
        release = client.holdQueuedMessage(id: item.id)
        editingId = item.id
        editDraft = item.text
    }

    func cancelEdit() {
        release?()
        release = nil
        editingId = nil
        editDraft = ""
    }

    func commitEdit(client: any MokunAPIClient) async -> String? {
        guard let id = editingId, !isCommittingEdit else { return nil }
        let text = editDraft
        isCommittingEdit = true
        defer { isCommittingEdit = false }
        // The edit stays open until the runtime confirms, so a failure keeps the user's text.
        do {
            if try await client.updateComposerQueue(id: id, text: text) {
                if editingId == id { cancelEdit() }
                return nil
            }
            return String(localized: "Could not update the queued message.")
        } catch {
            return String(localized: "Could not update the queued message — \(error.localizedDescription)")
        }
    }
}
