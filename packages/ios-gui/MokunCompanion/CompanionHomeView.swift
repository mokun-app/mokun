import SwiftUI

/// The app root: the chat screen of the selected Mac, or the Mac list while none is selected.
struct CompanionRootView: View {
    @EnvironmentObject private var hostStore: HostStore
    @EnvironmentObject private var api: CompanionAPI

    var body: some View {
        Group {
            if let host = hostStore.selectedHost {
                CompanionHomeView(host: host).id(host.id)
            } else {
                NavigationStack { HostListView() }
            }
        }
        // The Mac on screen was removed: its socket and token go with it. Moving to another Mac is
        // `ensureConnected`'s job.
        .onChange(of: hostStore.selectedHost?.id) { _, id in
            if id == nil { api.disconnect() }
        }
        .sheet(item: $api.pendingPairing) { pending in
            AddHostView(link: pending.link)
        }
    }
}

/// When the chat shell stands without a live connection.
enum HomeShellPolicy {
    /// Once connected, and right away when the phone holds this Mac's chats: an absent Mac then shows as
    /// the chat's banner over its offline copy. A hard stop (pairing, certificate) keeps its own screen,
    /// since only acting on it helps.
    static func showsShell(
        hasConnected: Bool, status: CompanionAPI.ConnectionStatus, holdsOfflineCopy: Bool
    ) -> Bool {
        if hasConnected || status == .connected { return true }
        if case .failed = status { return false }
        return holdsOfflineCopy
    }
}

/// The chat with its drawer, live or from the phone's copy. A Mac the phone has never synced with shows
/// its connection state with the Mac picker.
struct CompanionHomeView: View {
    let host: CompanionHost
    @EnvironmentObject private var hostStore: HostStore
    @EnvironmentObject private var api: CompanionAPI
    @Environment(\.scenePhase) private var scenePhase
    /// Once the shell is up it stays: a dropped connection shows as the chat's banner, not as a new screen
    /// that would lose the draft.
    @State private var hasConnected = false

    var body: some View {
        Group {
            if HomeShellPolicy.showsShell(
                hasConnected: hasConnected, status: api.status,
                holdsOfflineCopy: !api.sessions.isEmpty || api.lastSyncedAt != nil) {
                ChatShellView(host: host)
            } else {
                connectionState
            }
        }
        .onAppear { if api.status == .connected { hasConnected = true } }
        .onChange(of: api.status) { _, status in if status == .connected { hasConnected = true } }
        .task { await api.ensureConnected(host: host, token: hostStore.token(for: host)) }
        .onChange(of: scenePhase) { _, phase in
            if phase == .active { Task { await api.reconnectIfNeeded() } }
        }
    }

    @ViewBuilder
    private var connectionState: some View {
        NavigationStack {
            Group {
                if case .failed(let message) = api.status {
                    CompanionEmptyState(
                        title: Text("Not connected"), systemImage: "wifi.exclamationmark", message: Text(message)
                    ) {
                        Button("Retry") {
                            Task { await api.connect(host: host, token: hostStore.token(for: host)) }
                        }
                        .buttonStyle(.companionProminent)
                    }
                } else {
                    VStack(spacing: CompanionSpace.s12) {
                        ProgressView("Connecting to \(host.name)…")
                        if api.isRetrying {
                            Text("Mokun isn't answering on \(host.name) yet. Trying again automatically…")
                                .companionFont(CompanionTheme.chrome(CompanionType.label))
                                .foregroundStyle(CompanionTheme.inkMuted)
                                .multilineTextAlignment(.center)
                            Button("Retry now") {
                                Task { await api.connect(host: host, token: hostStore.token(for: host)) }
                            }
                            .buttonStyle(.bordered)
                        }
                    }
                    .padding(.horizontal, CompanionSpace.s32)
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
                }
            }
            .companionBackground()
            .navigationTitle("Chats")
            .navigationBarTitleDisplayMode(.large)
            .toolbar { ToolbarItem(placement: .topBarTrailing) { MacPickerMenu(current: host) } }
        }
    }
}
