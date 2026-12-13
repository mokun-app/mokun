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
        .sheet(item: $api.pendingPairing) { pending in
            AddHostView(link: pending.link)
        }
    }
}

/// A connected Mac: the chat with its drawer. A Mac that is connecting or unreachable shows its state with
/// the Mac picker.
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
            if hasConnected || api.status == .connected {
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
