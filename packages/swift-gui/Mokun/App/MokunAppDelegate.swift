// MokunAppDelegate.swift

import SwiftUI
import UserNotifications

/// Handles app-level lifecycle events that SwiftUI's scenePhase doesn't cover,
/// specifically killing the runtime when the app quits or the last window closes.
class AppDelegate: NSObject, NSApplicationDelegate, UNUserNotificationCenterDelegate {
    /// Injected by MokunApp.onAppear so we can reach the RuntimeManager.
    var runtimeManager: RuntimeManager?
    var appState: MokunAppState?
    var apiService: MokunAPIService?
    var agents: AgentsBackgroundModel?
    var editorStore: WorkspaceEditorStore?
    /// Links that opened the app before its window injected the state.
    private var heldLinks: [URL] = []
    /// Opens a folder as the code project; set by the window (it holds the project stores).
    var openProjectFolder: ((URL) -> Void)?

    /// Hands the links that arrived first to the app state, once the window has injected it.
    @MainActor
    func flushHeldLinks() {
        guard let appState else { return }
        for url in heldLinks { route(url, appState: appState) }
        heldLinks = []
    }

    /// A folder opens as a project, a bundle file the Connectors page with its install card; anything else is an agent link.
    @MainActor
    private func route(_ url: URL, appState: MokunAppState) {
        if url.isFileURL, url.hasDirectoryPath, !McpBundleInstallModel.isBundleFile(url) {
            guard !appState.isOnboardingPresented else { return }
            openProjectFolder?(url)
            agents?.showMainWindow()
        } else if url.isFileURL, McpBundleInstallModel.isBundleFile(url) {
            appState.pendingMcpBundle = url
            appState.presentAppPage(.connectors)
            agents?.showMainWindow()
        } else {
            appState.agentLinks.receive(url)
        }
    }

    func applicationDidFinishLaunching(_ notification: Notification) {
        guard !MokunRuntimeEnvironment.isInert else { return }
        UNUserNotificationCenter.current().delegate = self
        MokunUserNotification.registerCategories()
    }

    func applicationShouldTerminate(_ sender: NSApplication) -> NSApplication.TerminateReply {
        var reply = editorStore?.quitReply() ?? .terminateNow
        if reply == .terminateNow, let loss = QuitConfirmation.loss(
            working: runtimeManager?.workUnderWay ?? false,
            running: runtimeManager?.runningWork ?? [],
            status: agents?.status,
            quitReason: QuitConfirmation.currentQuitReason()
        ), !QuitConfirmation.askToQuit(losing: loss) {
            reply = .terminateCancel
        }
        // The quit stands and an edit still owes its file a write: quit once it is written, or the wait ran out.
        if reply == .terminateNow, PendingWrites.any {
            Task { @MainActor in
                await PendingWrites.settleAll()
                sender.reply(toApplicationShouldTerminate: true)
            }
            return .terminateLater
        }
        // Closing the last window started this quit; cancelling it must not leave the app without a window.
        if reply == .terminateCancel, NSApp.windows.allSatisfy({ !$0.isVisible || $0.isMiniaturized }) {
            agents?.showMainWindow()
        }
        return reply
    }

    func applicationWillTerminate(_ notification: Notification) {
        // Synchronously kill ALL pooled runtimes and their children before exit.
        runtimeManager?.stopAll()
    }

    func applicationShouldTerminateAfterLastWindowClosed(_ sender: NSApplication) -> Bool {
        // Quit when the last window closes, so the runtime dies via applicationWillTerminate
        // — except while an agent has a schedule or folder trigger (the app stays in the menu
        // bar and the chat runtime keeps planning) or a task runs (it goes on; the Dock icon
        // brings the window back).
        guard let runtimeManager else { return true }
        return !(runtimeManager.agentsKeepAlive || runtimeManager.workUnderWay)
    }

    /// `mokun://agent/run?…` from another app, or from the Finder, the Dock or `open -a` a folder or an
    /// `.mcpb` file: handled here so no second window opens.
    func application(_ application: NSApplication, open urls: [URL]) {
        guard let appState else {
            heldLinks.append(contentsOf: urls)
            return
        }
        for url in urls { route(url, appState: appState) }
    }

    func applicationShouldHandleReopen(_ sender: NSApplication, hasVisibleWindows flag: Bool) -> Bool {
        guard !flag, let agents else { return true }
        agents.showMainWindow()
        return false
    }

    func userNotificationCenter(
        _ center: UNUserNotificationCenter,
        willPresent notification: UNNotification,
        withCompletionHandler completionHandler: @escaping (UNNotificationPresentationOptions) -> Void
    ) {
        // Routing already dropped the focused chat's events while frontmost;
        // what arrives here is about a background chat, so show it.
        completionHandler([.banner, .list, .sound])
    }

    func userNotificationCenter(
        _ center: UNUserNotificationCenter,
        didReceive response: UNNotificationResponse,
        withCompletionHandler completionHandler: @escaping () -> Void
    ) {
        let userInfo = response.notification.request.content.userInfo
        let sessionId = userInfo[MokunUserNotification.sessionIdKey] as? String
        let askId = userInfo[MokunUserNotification.askIdKey] as? String
        let blocked = MokunUserNotification.blockedAgent(in: userInfo)
        let appState = self.appState
        let apiService = self.apiService
        let agents = self.agents
        let choice = MokunUserNotification.agentChoice(forAction: response.actionIdentifier)
        completionHandler()
        Task { @MainActor in
            if let choice, let sessionId, let agents {
                agents.answer(sessionId: sessionId, askId: askId, choice)
            } else if let blocked {
                agents?.showMainWindow()
                appState?.openAgentEditor(name: blocked.name, projectId: blocked.projectId)
            } else {
                await MokunUserNotification.focusSession(sessionId, appState: appState, apiService: apiService)
            }
        }
    }
}

