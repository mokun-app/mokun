import Foundation
import UIKit
import UserNotifications

/// Posts the local notifications `CompanionNotificationPlanner` decides on.
/// No push service backs this: notifications appear while the app holds its
/// connection to the Mac — in front, or in the short window iOS gives a
/// backgrounded app (`beginBackgroundWindow`). A run that ends while the
/// connection is closed is announced when the app reconnects (up to
/// `lookback` later), never while the app is suspended.
@MainActor
final class CompanionNotifier: NSObject, UNUserNotificationCenterDelegate {
    /// How long after a run ended a reconnecting phone still announces it.
    nonisolated static let lookback: TimeInterval = 15 * 60
    private static let notifiedKey = "mokun.companion.notifiedAgentRuns"
    private static let notifiedCap = 200

    /// Set when the user taps a notification; the list view opens that chat. A tap that arrives
    /// before this is set (a cold launch) waits and is delivered the moment it is.
    var onOpenSession: ((String) -> Void)? {
        didSet {
            guard let onOpenSession, let waiting = pendingOpen else { return }
            pendingOpen = nil
            onOpenSession(waiting)
        }
    }
    private var pendingOpen: String?

    private var previous: CompanionNotificationSnapshot?
    private var previousUnread: Int?
    private var agentSessionIds: Set<String> = []
    private var notified: [String]
    private var baselined: Bool
    private var inboxTask: Task<Void, Never>?
    private var backgroundTask: UIBackgroundTaskIdentifier = .invalid

    /// `ownsDelegate`: the app's one notifier answers banners and taps for the whole notification center.
    /// A second client (a code surface) only feeds observations; registering too would take the delegate
    /// away, and a tap would then miss the root client that opens the chat.
    init(ownsDelegate: Bool = true) {
        let stored = UserDefaults.standard.stringArray(forKey: Self.notifiedKey)
        notified = stored ?? []
        baselined = stored != nil
        super.init()
        if ownsDelegate { UNUserNotificationCenter.current().delegate = self }
    }

    /// Called after every state frame. `api` supplies the live facts the planner reads.
    func observe(_ api: CompanionAPI) {
        let next = CompanionNotificationSnapshot(state: api.state)
        let appActive = UIApplication.shared.applicationState == .active
        let level = NotificationPreference.stored.level(computerSetting: api.notificationLevelSetting)
        if let previous, previous != next {
            let plan = CompanionNotificationPlanner.plan(
                previous: previous, next: next,
                agentSessionIds: CompanionNotificationPlanner.runChatIds(sessions: api.sessions, inbox: agentSessionIds),
                level: level, appIsActive: appActive, displayedSessionId: api.onScreenSessionId,
                titleOf: { id in api.sessions.first { $0.id == id }?.title }
            )
            apply(plan)
        }
        let edgeEnded = previous.map { Self.runEnded(from: $0, to: next) } ?? false
        previous = next
        let unread = api.state.agentsStatus?.unreadCount
        let unreadChanged = previousUnread != nil && unread != previousUnread
        let first = previousUnread == nil && unread != nil
        previousUnread = unread
        if edgeEnded || unreadChanged || first { refreshInbox(api) }
    }

    /// A chat that stopped generating: its run chat may belong to an agent.
    nonisolated static func runEnded(
        from old: CompanionNotificationSnapshot, to new: CompanionNotificationSnapshot
    ) -> Bool {
        old.chats.contains { id, row in row.generating && new.chats[id]?.generating != true }
    }

    func forgetConnection() {
        previous = nil
        previousUnread = nil
    }

    // MARK: Agent run ends (results inbox)

    private func refreshInbox(_ api: CompanionAPI) {
        inboxTask?.cancel()
        inboxTask = Task { [weak self, weak api] in
            guard let api else { return }
            guard let runs = await api.listAgentInbox(filter: .all, limit: 40), !Task.isCancelled else { return }
            self?.announce(runs: runs, api: api)
        }
    }

    private func announce(runs: [CompanionAgentInboxRun], api: CompanionAPI) {
        agentSessionIds = Set(runs.map(\.sessionId)).union(api.state.agentsStatus?.waiting.map(\.sessionId) ?? [])
        guard baselined else {
            // First launch on this phone: what already ended is not news.
            baselined = true
            remember(runs.map(\.sessionId))
            return
        }
        let since = (Date().timeIntervalSince1970 - Self.lookback) * 1000
        let notices = CompanionNotificationPlanner.agentRunNotices(
            runs: runs, notified: Set(notified), since: since,
            level: NotificationPreference.stored.level(computerSetting: api.notificationLevelSetting),
            appIsActive: UIApplication.shared.applicationState == .active,
            displayedSessionId: api.onScreenSessionId
        )
        // Quiet and finished-without-news runs are settled too: remember every ended run.
        remember(runs.filter { $0.endedAt != nil }.map(\.sessionId))
        apply(CompanionNotificationPlanner.Plan(post: notices, clear: []))
    }

    private func remember(_ ids: [String]) {
        for id in ids where !notified.contains(id) { notified.append(id) }
        if notified.count > Self.notifiedCap { notified.removeFirst(notified.count - Self.notifiedCap) }
        UserDefaults.standard.set(notified, forKey: Self.notifiedKey)
    }

    // MARK: Posting

    private func apply(_ plan: CompanionNotificationPlanner.Plan) {
        let center = UNUserNotificationCenter.current()
        if !plan.clear.isEmpty {
            center.removeDeliveredNotifications(withIdentifiers: plan.clear)
            center.removePendingNotificationRequests(withIdentifiers: plan.clear)
        }
        for notice in plan.post {
            let content = UNMutableNotificationContent()
            content.title = notice.title
            content.body = notice.body
            content.sound = .default
            if let sessionId = notice.sessionId { content.userInfo = ["sessionId": sessionId] }
            center.add(UNNotificationRequest(identifier: notice.id, content: content, trigger: nil))
        }
    }

    /// The one place the system prompt is raised: the first message sent from this phone (a notification
    /// is useful once an answer can finish while the app is away) or the Settings row. iOS asks only while
    /// the status is undetermined, so a second call after any answer does nothing.
    func requestAuthorizationIfUseful(computerSetting: String?) {
        guard NotificationPreference.stored.level(computerSetting: computerSetting) != .off else { return }
        Task { await Self.requestPermissionIfUndetermined() }
    }

    static func requestPermissionIfUndetermined() async {
        let center = UNUserNotificationCenter.current()
        let status = await center.notificationSettings().authorizationStatus
        guard CompanionNotificationPlanner.shouldAskPermission(status) else { return }
        _ = try? await center.requestAuthorization(options: [.alert, .sound, .badge])
    }

    // MARK: Background window

    /// Keeps the socket open for the few seconds iOS grants after the app
    /// leaves the screen, so a run that ends right then still notifies.
    func beginBackgroundWindow() {
        guard backgroundTask == .invalid else { return }
        // iOS suspends the app when this handler returns: the task has to end before that, not on a later hop.
        backgroundTask = UIApplication.shared.beginBackgroundTask(withName: "mokun.companion.notify") { [weak self] in
            MainActor.assumeIsolated { self?.endBackgroundWindow() }
        }
    }

    func endBackgroundWindow() {
        guard backgroundTask != .invalid else { return }
        UIApplication.shared.endBackgroundTask(backgroundTask)
        backgroundTask = .invalid
    }

    private func openFromNotification(_ sessionId: String) {
        if let onOpenSession { onOpenSession(sessionId) } else { pendingOpen = sessionId }
    }

    // MARK: UNUserNotificationCenterDelegate

    // The completion-handler variants, answered on the thread the center calls in on: the async variants'
    // thunks call the handler from the cooperative pool, and UIKit's snapshot update behind it asserts the
    // main thread.

    /// A notification that arrives while the app is open still shows as a banner.
    nonisolated func userNotificationCenter(
        _ center: UNUserNotificationCenter, willPresent notification: UNNotification,
        withCompletionHandler completionHandler: @escaping (UNNotificationPresentationOptions) -> Void
    ) {
        completionHandler([.banner, .sound])
    }

    nonisolated func userNotificationCenter(
        _ center: UNUserNotificationCenter, didReceive response: UNNotificationResponse,
        withCompletionHandler completionHandler: @escaping () -> Void
    ) {
        let sessionId = response.notification.request.content.userInfo["sessionId"] as? String
        completionHandler()
        guard let sessionId else { return }
        Task { @MainActor in self.openFromNotification(sessionId) }
    }
}
