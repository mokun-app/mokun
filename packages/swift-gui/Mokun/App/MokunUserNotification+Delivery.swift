// App/MokunUserNotification+Delivery.swift
// The one place that talks to `UNUserNotificationCenter`: categories with their buttons, and posting.

import Foundation
import UserNotifications

extension MokunUserNotification {
    static func registerCategories() {
        let hitl = UNNotificationCategory(
            identifier: hitlCategoryId,
            actions: [],
            intentIdentifiers: [],
            options: []
        )
        let agentWaiting = UNNotificationCategory(
            identifier: agentWaitingCategoryId,
            actions: [
                UNNotificationAction(identifier: agentOnceActionId, title: String(localized: "Only this time")),
                UNNotificationAction(identifier: agentAlwaysActionId, title: String(localized: "Always allow")),
                UNNotificationAction(identifier: agentEndActionId, title: String(localized: "End run"), options: [.destructive])
            ],
            intentIdentifiers: [],
            options: []
        )
        let agentWaitingOnce = UNNotificationCategory(
            identifier: agentWaitingOnceCategoryId,
            actions: [
                UNNotificationAction(identifier: agentOnceActionId, title: String(localized: "Only this time")),
                UNNotificationAction(identifier: agentEndActionId, title: String(localized: "End run"), options: [.destructive])
            ],
            intentIdentifiers: [],
            options: []
        )
        let agentWaitingDryRun = UNNotificationCategory(
            identifier: agentWaitingDryRunCategoryId,
            actions: [
                UNNotificationAction(identifier: agentOnceActionId, title: String(localized: "Run for real")),
                UNNotificationAction(identifier: agentSkipActionId, title: String(localized: "Skip"))
            ],
            intentIdentifiers: [],
            options: []
        )
        UNUserNotificationCenter.current().setNotificationCategories([hitl, agentWaiting, agentWaitingOnce, agentWaitingDryRun])
    }

    static func deliver(_ actions: [Action]) {
        guard !MokunRuntimeEnvironment.isInert else { return }
        let center = UNUserNotificationCenter.current()
        for action in actions {
            switch action {
            case .clear(let ids):
                center.removeDeliveredNotifications(withIdentifiers: ids)
                center.removePendingNotificationRequests(withIdentifiers: ids)
            case .post(let id, let title, let body, let sessionId):
                post(id: id, title: title, body: body, sessionId: sessionId, category: hitlCategoryId, center: center)
            case .postAgentBlocked(let id, let title, let body, let agent, let projectId):
                post(
                    id: id, title: title, body: body, sessionId: nil, userInfo: [agentNameKey: agent, agentProjectKey: projectId],
                    category: hitlCategoryId, center: center
                )
            case .postAgentWaiting(let id, let title, let body, let sessionId, let askId, let offersAlways, let dryRun):
                post(
                    id: id, title: title, body: body, sessionId: sessionId, askId: askId,
                    category: dryRun ? agentWaitingDryRunCategoryId : offersAlways ? agentWaitingCategoryId : agentWaitingOnceCategoryId,
                    center: center
                )
            }
        }
    }

    private static func post(id: String, title: String, body: String, sessionId: String?, askId: String? = nil, userInfo: [String: String] = [:], category: String, center: UNUserNotificationCenter) {
        let content = UNMutableNotificationContent()
        content.title = title
        content.body = body
        content.sound = .default
        content.categoryIdentifier = category
        content.userInfo = userInfo
        if let sessionId, !sessionId.isEmpty {
            content.userInfo = [sessionIdKey: sessionId]
            if let askId, !askId.isEmpty { content.userInfo[askIdKey] = askId }
        }
        center.add(UNNotificationRequest(identifier: id, content: content, trigger: nil))
    }

    /// A plain notice for a failure that happened with no window to show a toast in.
    static func postNotice(_ text: String) {
        guard !MokunRuntimeEnvironment.isInert else { return }
        post(id: "mokun.agent.notice.\(UUID().uuidString)", title: String(localized: "Mokun"), body: truncateBody(text), sessionId: nil,
             category: "", center: UNUserNotificationCenter.current())
    }
}
