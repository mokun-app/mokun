import MokunGUIKit
import SwiftUI

@main
struct CompanionApp: App {
    @StateObject private var hostStore = HostStore()
    @StateObject private var api = CompanionAPI()
    @StateObject private var mcpSelection = McpSelectionStore()
    @StateObject private var speech = CompanionSpeech()
    @Environment(\.scenePhase) private var scenePhase
    @AppStorage(CompanionPreferenceKey.appearance) private var appearance: AppearancePreference = .system

    var body: some Scene {
        WindowGroup {
            CompanionRootView()
            .tint(CompanionTheme.ink)
            .preferredColorScheme(appearance.colorScheme)
            .environmentObject(hostStore)
            .environmentObject(api)
            .environmentObject(mcpSelection)
            .environmentObject(speech)
            .environmentObject(speech.models)
            .task {
                api.onHostKind = { hostStore.setKind($1, for: $0) }
                api.onHostEndpoints = { hostStore.setAlternateURLs($1, for: $0) }
                // A share whose hand-over never reached a chat (the app was not opened) must not stay.
                if let inbox = SharedFileHandover.inbox() { SharedFileHandover.sweep(inbox: inbox, olderThan: 24 * 60 * 60) }
            }
            .onChange(of: scenePhase) { _, phase in
                if phase != .active { api.flushChatCache() }
                if phase == .background {
                    api.notifier.beginBackgroundWindow()
                    OfflineBackgroundRefresh.schedule()
                }
                if phase == .active { api.notifier.endBackgroundWindow() }
            }
            .onOpenURL { url in
                switch CompanionDeepLink.route(url) {
                case .share(let text, let batch): api.pendingShare = PendingShare(text: text, batch: batch)
                case .pair(let link): api.pendingPairing = PendingPairing(link: link)
                case nil: break
                }
            }
        }
        .backgroundTask(.appRefresh(OfflineBackgroundRefresh.identifier)) { [api, hostStore] in
            await OfflineBackgroundRefresh.run(api: api, hostStore: hostStore)
        }
    }
}
