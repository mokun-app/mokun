// ComposerReferenceInbox.swift
// Where element references wait for a chat's composer. The runtime has
// already admitted each one as an ordinary attachment — the browser pane's
// element pick (`browserPanePick`) and the chat Canvas's Select
// (`admitCanvasElementReference`) deposit it here per chat; that chat's
// composer drains it into chips (`ChatInputView`). One app-wide owner,
// injected through the environment.

import Foundation
import Observation

/// Where admitted references go (the inbox; a recorder in tests).
@MainActor
protocol ComposerReferenceSink: AnyObject {
    func deliverReference(_ attachment: StoreAttachment, sessionId: String)
}

@MainActor
@Observable
final class ComposerReferenceInbox: ComposerReferenceSink {
    /// Bumps whenever a reference waits; the composer adopts on change.
    private(set) var revision = 0
    @ObservationIgnored private var waiting: [String: [StoreAttachment]] = [:]

    func deliverReference(_ attachment: StoreAttachment, sessionId: String) {
        guard !sessionId.isEmpty else { return }
        waiting[sessionId, default: []].append(attachment)
        revision += 1
    }

    /// The references waiting for this chat's composer, handed over once.
    func take(for sessionId: String?) -> [StoreAttachment] {
        guard let sessionId, let references = waiting.removeValue(forKey: sessionId) else { return [] }
        return references
    }
}
