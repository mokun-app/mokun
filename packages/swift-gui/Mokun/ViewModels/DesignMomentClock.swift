// DesignMomentClock.swift
// The clock of the Design preview's paint moments (`reportDesignTiming`): the
// wait between a user's action and the preview showing its result, one
// stopwatch for every moment (edit, undo / redo, quick edit, draft) instead of
// one per feature. A moment starts when the action does and ends at the next
// `ready` of a load the host opened after that — the page agent's own "this
// document is up" signal (`DesignPreviewHost.receive`). The runtime records the
// row on the chat's trace split by serving class (`design/design-moments.ts`);
// this only measures what the runtime cannot see.
//
// Fire and forget: nothing the UI does waits on a report, and a lost one is
// lost. A moment is reported only for the displayed live chat — the one `live`
// names when it starts and when it ends. One that never paints within
// `patience` is reported `failed`. Mirrors Tauri `app/design-moment-clock.ts`.

import Foundation

/// The moments only the client sees (`CLIENT_DESIGN_MOMENTS` of the runtime).
enum DesignPaintMoment: String, Equatable {
    case draftPainted = "draft_painted"
    case refinePainted = "refine_painted"
    case editPainted = "edit_painted"
    case historyPainted = "history_painted"
}

/// What `reportDesignTiming` takes.
struct DesignMomentReport: Equatable {
    enum Outcome: String, Equatable { case ok, failed }

    let moment: DesignPaintMoment
    let durationMs: Int
    let variant: String?
    let outcome: Outcome

    var wireParams: [String: Any] {
        var params: [String: Any] = ["moment": moment.rawValue, "durationMs": durationMs, "outcome": outcome.rawValue]
        if let variant { params["variant"] = variant }
        return params
    }
}

/// A moment under way; settling twice is a no-op.
@MainActor
struct DesignMomentTicket {
    fileprivate let id: Int
    fileprivate weak var clock: DesignMomentClock?

    /// The preview never showed the result (a refusal, an error).
    func failed() { clock?.settle(id, as: .failed) }

    /// Nothing is to be reported: the action was handed elsewhere, or no longer applies.
    func drop() { clock?.settle(id, as: .dropped) }
}

@MainActor
final class DesignMomentClock {
    typealias Send = @MainActor (_ sessionId: String, _ report: DesignMomentReport) -> Void
    /// Runs `fire` after `after` seconds; the returned task cancels the wait.
    typealias Schedule = @MainActor (_ after: TimeInterval, _ fire: @escaping @MainActor () -> Void) -> Task<Void, Never>

    fileprivate enum Settled { case painted, failed, dropped }

    private struct Waiting {
        let moment: DesignPaintMoment
        let sessionId: String
        let scope: String
        let variant: String?
        let startedAt: TimeInterval
        let timer: Task<Void, Never>
    }

    /// The displayed live chat.
    var live: @MainActor () -> String? = { nil }
    var send: Send = { _, _ in }
    /// How long a result may take to show before the moment is `failed`.
    let patience: TimeInterval

    private let now: @MainActor () -> TimeInterval
    private let schedule: Schedule
    private var waiting: [Int: Waiting] = [:]
    private var nextId = 0

    init(
        patience: TimeInterval,
        now: @escaping @MainActor () -> TimeInterval = { DesignMomentClock.uptime() },
        schedule: @escaping Schedule = { DesignMomentClock.sleepThenFire($0, $1) }
    ) {
        self.patience = patience
        self.now = now
        self.schedule = schedule
    }

    /// The monotonic time loads and moments are stamped with.
    static func uptime() -> TimeInterval { ProcessInfo.processInfo.systemUptime }

    /// Starts a moment; nil when `sessionId` is not the displayed chat, or — `coalesce` — one of this
    /// kind and scope already waits for the same paint (a second one would only measure the first's).
    @discardableResult
    func begin(
        _ moment: DesignPaintMoment, sessionId: String, scope: String, variant: String? = nil, coalesce: Bool = false
    ) -> DesignMomentTicket? {
        guard live() == sessionId else { return nil }
        if coalesce, waiting.values.contains(where: { $0.moment == moment && $0.scope == scope }) { return nil }
        nextId += 1
        let id = nextId
        let timer = schedule(patience) { [weak self] in self?.settle(id, as: .failed) }
        waiting[id] = Waiting(
            moment: moment, sessionId: sessionId, scope: scope, variant: variant, startedAt: now(), timer: timer
        )
        return DesignMomentTicket(id: id, clock: self)
    }

    /// The host heard `ready` for a load it opened at `openedAt` (`uptime`) of the page `scope`.
    func painted(openedAt: TimeInterval, scope: String) {
        for (id, entry) in waiting where entry.scope == scope && entry.startedAt <= openedAt {
            settle(id, as: .painted)
        }
    }

    /// Drops everything waiting (a project opened or closed).
    func reset() {
        for id in Array(waiting.keys) { settle(id, as: .dropped) }
    }

    fileprivate func settle(_ id: Int, as how: Settled) {
        guard let entry = waiting.removeValue(forKey: id) else { return }
        entry.timer.cancel()
        guard how != .dropped, live() == entry.sessionId else { return }
        let elapsed = max(0, now() - entry.startedAt)
        send(entry.sessionId, DesignMomentReport(
            moment: entry.moment, durationMs: Int((elapsed * 1_000).rounded()), variant: entry.variant,
            outcome: how == .painted ? .ok : .failed
        ))
    }

    private static func sleepThenFire(_ seconds: TimeInterval, _ fire: @escaping @MainActor () -> Void) -> Task<Void, Never> {
        Task { @MainActor in
            try? await Task.sleep(for: .seconds(seconds))
            guard !Task.isCancelled else { return }
            fire()
        }
    }
}
