import AppKit
import Foundation
import Observation

/// Turns the runtime's pushed state into OS notifications. It follows the state
/// by observation, not through a view, so it keeps posting after the last window
/// closed (a scheduled agent that waits for you is exactly that case). The
/// decisions live in `MokunUserNotification.actions`.
@MainActor
final class MokunNotificationRouter {
    private weak var api: MokunAPIService?
    /// The chat runtime's status as the background model follows it: in Code mode the only place a waiting agent ask shows.
    private weak var background: AgentsBackgroundModel?
    private var last = MokunUserNotification.Snapshot.empty
    private var runEnds = MokunUserNotification.RunEndTracker()
    private var resignObserver: NSObjectProtocol?

    func start(api: MokunAPIService, background: AgentsBackgroundModel? = nil) {
        guard self.api == nil else { return }
        self.api = api
        self.background = background
        last = snapshot()
        track()
        postRunEnds()
        resignObserver = NotificationCenter.default.addObserver(
            forName: NSApplication.didResignActiveNotification, object: nil, queue: .main
        ) { [weak self] _ in
            Task { @MainActor in
                guard let self else { return }
                self.route(previous: self.snapshot().withoutFocusedAsks, next: self.snapshot(), appIsActive: false)
            }
        }
    }

    private func snapshot() -> MokunUserNotification.Snapshot {
        var asks: [String: String] = [:]
        for item in api?.chromeState?.agentsStatus?.waiting ?? [] { asks[item.sessionId] = item.askId }
        return MokunUserNotification.Snapshot.from(
            state: api?.chromeState, liveChats: api?.sessionActivity, agentAsks: asks, waiting: background?.status?.waiting ?? []
        )
    }

    private func track() {
        withObservationTracking {
            _ = snapshot()
        } onChange: { [weak self] in
            Task { @MainActor in
                self?.handleChange()
                self?.track()
            }
        }
    }

    private func handleChange() {
        postRunEnds()
        let next = snapshot()
        guard next != last else { return }
        let previous = last
        last = next
        route(previous: previous, next: next, appIsActive: NSApp.isActive)
    }

    /// Settled agent runs of the chat runtime's status that the runtime says notify, whichever tab is in front.
    private func postRunEnds() {
        guard let api, let status = background?.status else { return }
        let fresh = runEnds.fresh(status.recentEnds)
        guard !fresh.isEmpty else { return }
        MokunUserNotification.deliver(MokunUserNotification.agentRunEndActions(
            fresh, level: .init(setting: api.cachedSettings?.notificationLevel), appIsActive: NSApp.isActive,
            focusedSessionId: api.currentState?.sessionId
        ))
    }

    private func route(previous: MokunUserNotification.Snapshot, next: MokunUserNotification.Snapshot, appIsActive: Bool) {
        guard let api else { return }
        let sessions = api.cachedSessions ?? []
        func origin(_ id: String) -> SessionRunOrigin? { sessions.first { $0.id == id }?.origin }
        let waitingTitles = Dictionary((background?.status?.waiting ?? []).map { ($0.sessionId, $0.title) }, uniquingKeysWith: { first, _ in first })
        MokunUserNotification.deliver(
            MokunUserNotification.actions(
                previous: previous,
                next: next,
                appIsActive: appIsActive,
                level: .init(setting: api.cachedSettings?.notificationLevel),
                titleOf: { id in sessions.first { $0.id == id }?.title ?? waitingTitles[id] },
                originOf: origin
            )
        )
    }
}
