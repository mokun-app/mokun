import SwiftUI

/// The main screen for a code chat (open or a draft): the chat view itself once the repo's runtime
/// answers, until then the calm state that says why not. The chat view runs on the code surface's own
/// client, injected as its `CompanionAPI`, so everything in it works unchanged.
struct CodeSurfaceHost: View {
    let project: CodeProject
    let target: ChatTarget
    let host: CompanionHost
    @EnvironmentObject private var api: CompanionAPI
    @EnvironmentObject private var store: CodeSurfaceStore

    var body: some View {
        CodeSurfaceBody(
            connection: store.connection(for: project, parent: api), host: host, target: target
        )
    }
}

private struct CodeSurfaceBody: View {
    @ObservedObject var connection: CodeSurfaceConnection
    let host: CompanionHost
    let target: ChatTarget
    @EnvironmentObject private var parent: CompanionAPI
    @EnvironmentObject private var hostStore: HostStore
    @Environment(\.scenePhase) private var scenePhase

    var body: some View {
        Group {
            if connection.phase == .live {
                live
            } else if let cached = offlineChat {
                offlineRead(cached)
            } else {
                state
            }
        }
        // Keyed by repo: moving from one code chat to another keeps this view, and the new repo's
        // connection must still start.
        .task(id: connection.project.projectId) { connection.connect(host: host, token: hostStore.token(for: host)) }
        .onChange(of: scenePhase) { _, phase in
            if phase == .active { Task { await connection.reconnectIfNeeded() } }
        }
    }

    /// A chat read without the Mac instead of the "starting" state that would never end: its copy while
    /// the Mac is not connected, and once the Mac fails to answer, a chat the phone holds no copy of too.
    private var offlineChat: SessionSummary? {
        guard parent.status != .connected, case .chat(let session) = target,
              parent.isUnreachable || ChatCache.hasTranscript(for: session.id) else { return nil }
        return session
    }

    private func offlineRead(_ session: SessionSummary) -> some View {
        ChatView(session: session.onRepo(connection.project))
            .id(target.viewId)
            .environmentObject(connection.api)
            .safeAreaInset(edge: .top, spacing: CompanionSpace.s0) {
                ConnectionCapsule(phase: .offline, lastSyncedAt: parent.lastSyncedAt)
            }
    }

    @ViewBuilder
    private var live: some View {
        switch target {
        case .draft(let draft):
            ChatView(
                session: ChatDraftPolicy.placeholder(for: draft, genericRoot: nil), draft: draft)
                .id(target.viewId)
                .environmentObject(connection.api)
        case .chat(let session):
            ChatView(session: session.onRepo(connection.project))
                .id(target.viewId)
                .environmentObject(connection.api)
        }
    }

    private var state: some View {
        CodeSurfaceStateView(project: connection.project.name, phase: connection.phase, kind: parent.hostKind) {
            connection.retry()
        }
        .toolbar {
            ToolbarItem(placement: .topBarLeading) { ShellMenuButton() }
                .sharedBackgroundVisibility(.hidden)
        }
        .toolbar {
            // A draft that is still waking can still be pointed elsewhere.
            if case .draft(let draft) = target {
                ToolbarItem(placement: .principal) { DraftProjectMenu(draft: draft) }
            }
        }
        .navigationTitle(connection.project.name)
        .navigationBarTitleDisplayMode(.inline)
        .companionBackground()
    }
}

/// Why a code chat is not on screen yet: starting, turned off on the computer, or could not start.
struct CodeSurfaceStateView: View {
    let project: String
    let phase: CodeSurfacePhase
    let kind: HostKind
    let retry: () -> Void

    var body: some View {
        switch phase {
        case .connecting, .starting, .live:
            VStack(spacing: CompanionSpace.s16) {
                ProgressView().controlSize(.large)
                Text("Starting on your \(kind.name)…")
                    .companionFont(CompanionTheme.prose(CompanionType.heading, weight: .semibold))
                    .foregroundStyle(CompanionTheme.ink)
                Text("\(project) is waking up. This can take a few seconds.")
                    .companionFont(CompanionTheme.chrome(CompanionType.label))
                    .foregroundStyle(CompanionTheme.inkSecondary)
                    .multilineTextAlignment(.center)
            }
            .padding(CompanionSpace.s24)
            .frame(maxWidth: .infinity, maxHeight: .infinity)
        case .disabled:
            CompanionEmptyState(
                title: Text("Code chats are turned off"), systemImage: "chevron.left.forwardslash.chevron.right",
                message: Text("Turn on “Allow code chats from your phone” in Settings › Companion app on your \(kind.name).")
            )
        case .couldNotStart:
            CompanionEmptyState(
                title: Text("Your \(kind.name) could not start it"), systemImage: "exclamationmark.triangle",
                message: Text("Open \(project) in Mokun on your \(kind.name), then try again.")
            ) {
                Button("Try again", action: retry).buttonStyle(.companionProminent)
            }
        case .unreachable:
            CompanionEmptyState(
                title: Text("Can't reach \(project)"), systemImage: "wifi.exclamationmark",
                message: Text("Check that your \(kind.name) is awake and connected, then try again.")
            ) {
                Button("Try again", action: retry).buttonStyle(.companionProminent)
            }
        }
    }
}
