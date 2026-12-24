// PendingWrites.swift

import Foundation
import MokunGUIKit
import WebKit

/// Something whose last edit is written a moment later: a quitting app has to wait for it.
@MainActor
protocol PendingWriter: AnyObject {
    var owesWrite: Bool { get }
    /// Writes what is owed; returns once the write was answered.
    func settleWrites() async
}

/// Every place that saves without a save step, so the app can reach the ones that still owe a write when it quits.
@MainActor
enum PendingWrites {
    /// How long a quitting app waits for the last write: one round trip to the local runtime; a write that
    /// takes longer is given up rather than blocking the quit.
    /// @provenance cap
    static let quitDeadline: Duration = .seconds(3)

    private static let writers = NSHashTable<AnyObject>.weakObjects()

    /// Held weakly: a writer that is gone owes nothing.
    static func register(_ writer: any PendingWriter) { writers.add(writer) }

    private static var owing: [any PendingWriter] {
        writers.allObjects.compactMap { $0 as? any PendingWriter }.filter(\.owesWrite)
    }

    static var any: Bool { !owing.isEmpty }

    /// Writes what everyone owes; returns when it is written or `deadline` has passed, whichever is first.
    static func settleAll(within deadline: Duration = quitDeadline) async {
        let (finished, signal) = AsyncStream<Void>.makeStream()
        let writes = owing.map { writer in Task { await writer.settleWrites() } }
        Task {
            for write in writes { await write.value }
            signal.yield()
        }
        let timeout = Task {
            try? await Task.sleep(for: deadline)
            signal.yield()
        }
        for await _ in finished { break }
        timeout.cancel()
    }
}

extension DesignEditStore: PendingWriter {
    var owesWrite: Bool { hasChanges || pendingWrites > 0 }
    func settleWrites() async { await flush() }
}

extension DeckNotesStore: PendingWriter {
    func settleWrites() async { await flushAndWait() }
}

extension EmailDraftModel: PendingWriter {
    var owesWrite: Bool { hasUnsavedEdits }
    func settleWrites() async { _ = await flush() }
}

extension WhiteboardWebView: PendingWriter {
    /// Only the page knows whether a field is open; asking it costs one call.
    var owesWrite: Bool { true }

    func settleWrites() async {
        _ = try? await callAsyncJavaScript(WhiteboardHostPolicy.flushScript, contentWorld: .page)
    }
}
