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
    /// The chat whose transcript was last asked of the computer for a phone that held no copy.
    @State private var fetchedCopy: String?
    /// What is typed in the chat on screen: the mark coming or going builds another chat view.
    @State private var typed = HeldComposerText()

    var body: some View {
        Group {
            if let chat = unavailableChat {
                unavailableRead(chat)
            } else if connection.phase == .live {
                live
            } else if let cached = offlineChat {
                offlineRead(cached)
            } else {
                state
            }
        }
        .environment(\.heldComposerText, typed)
        // Keyed by repo and chat availability: moving to another repo's chat keeps this view, and a folder
        // that comes back must still connect.
        .task(id: ConnectKey(
            projectId: connection.project.projectId, unavailableChatId: unavailableChat?.id,
            canFetch: unavailableChat != nil && parent.status == .connected)) {
            guard let chat = unavailableChat else {
                return connection.connect(host: host, token: hostStore.token(for: host))
            }
            // Its runtime cannot start: no connect and no wake. The chat runtime still reads the transcript.
            connection.suspend()
            if parent.status == .connected { await fetchCopy(of: chat.id) }
        }
        // Nothing announces a drive that was mounted again: the list is read while the chat waits for it.
        .task(id: RecheckKey(chatId: unavailableChat?.id, inFront: scenePhase == .active)) {
            guard unavailableChat != nil, scenePhase == .active else { return }
            var attempt = 0
            while !Task.isCancelled {
                attempt += 1
                try? await Task.sleep(for: .seconds(UnavailableFolderRecheck.delay(attempt: attempt)))
                guard !Task.isCancelled else { return }
                parent.recheckUnavailableChats()
            }
        }
        .onChange(of: scenePhase) { _, phase in
            if phase == .active { Task { await connection.reconnectIfNeeded() } }
        }
    }

    private struct RecheckKey: Equatable {
        let chatId: String?
        let inFront: Bool
    }

    private struct ConnectKey: Equatable {
        let projectId: String
        let unavailableChatId: String?
        let canFetch: Bool
    }

    private var unavailableChat: SessionSummary? {
        guard case .chat(let session) = target,
              SessionSummary.isUnavailable(session, in: parent.sessions) else { return nil }
        return session
    }

    private func fetchCopy(of sessionId: String) async {
        guard !ChatCache.hasTranscript(for: sessionId) else { return }
        let messages = await parent.peekSession(sessionId)
        ChatCache.saveAndWait(ChatCacheSnapshot(messages: messages, sessionId: sessionId))
        fetchedCopy = sessionId
    }

    /// The stored copy of a chat whose folder is not there; the chat view reads it once, so it appears only
    /// when there is one or none is to be had. Sending waits, as while the computer is out of reach.
    @ViewBuilder
    private func unavailableRead(_ session: SessionSummary) -> some View {
        if parent.status != .connected || fetchedCopy == session.id || ChatCache.hasTranscript(for: session.id) {
            ChatView(session: session.onRepo(connection.project))
                .id(target.viewId)
                .environmentObject(connection.api)
                .environment(\.chatFolderUnavailable, true)
                .safeAreaInset(edge: .top, spacing: CompanionSpace.s0) {
                    if parent.status != .connected {
                        ConnectionCapsule(phase: .offline, lastSyncedAt: parent.lastSyncedAt)
                    }
                }
        } else {
            ProgressView()
                .frame(maxWidth: .infinity, maxHeight: .infinity)
                .companionBackground()
                .toolbar {
                    ToolbarItem(placement: .topBarLeading) { ShellMenuButton() }
                        .sharedBackgroundVisibility(.hidden)
                }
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

/// The composer's text of one code chat, kept by the host while its chat view is built anew. One entry:
/// another chat's view drops it, so nothing carries from chat to chat.
@MainActor
final class HeldComposerText {
    private var held: (sessionId: String, text: String)?

    func hold(_ text: String, for sessionId: String) { held = (sessionId, text) }

    /// What a new view of `sessionId` starts with.
    func restore(for sessionId: String) -> String {
        if let held, held.sessionId == sessionId { return held.text }
        held = nil
        return ""
    }
}

private struct HeldComposerTextKey: EnvironmentKey {
    static let defaultValue: HeldComposerText? = nil
}

extension EnvironmentValues {
    /// Set by the code chat host; nil for every other chat.
    var heldComposerText: HeldComposerText? {
        get { self[HeldComposerTextKey.self] }
        set { self[HeldComposerTextKey.self] = newValue }
    }
}

/// Starts a composer with the text held for its chat and keeps the holder current. Does nothing without one.
struct KeepsTypedText: ViewModifier {
    @Binding var text: String
    let sessionId: String
    @Environment(\.heldComposerText) private var holder

    func body(content: Content) -> some View {
        content
            .onAppear {
                if let held = holder?.restore(for: sessionId), text.isEmpty { text = held }
            }
            .onChange(of: text) { _, typed in holder?.hold(typed, for: sessionId) }
    }
}

/// When the chat list is read again while a chat in it is marked unavailable and on screen.
enum UnavailableFolderRecheck {
    /// The pause before read number `attempt` (from 1): doubling from five seconds up to a minute.
    /// @provenance design
    static let pauses: [TimeInterval] = [5, 10, 20, 40, 60]

    static func delay(attempt: Int) -> TimeInterval { pauses[min(max(attempt, 1), pauses.count) - 1] }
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
