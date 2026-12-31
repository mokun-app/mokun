import SwiftUI

/// The window's one "New project" sheet (the sidebar's "+", ⌘K). A created project opens on its home.
struct NewChatProjectHost: ViewModifier {
    @Environment(MokunAppState.self) private var appState
    @Environment(RuntimeManager.self) private var runtimeManager
    @Environment(ChatProjectStore.self) private var chatProjects
    @State private var model = NewChatProjectModel()

    func body(content: Content) -> some View {
        content
            .mokunSheet(isPresented: Binding(
                get: { appState.isNewProjectPresented },
                set: { appState.isNewProjectPresented = $0 }
            )) {
                NewChatProjectSheet(
                    name: $model.name,
                    icon: $model.icon,
                    color: $model.color,
                    onCancel: { appState.isNewProjectPresented = false },
                    onCreate: create
                )
            }
            .onChange(of: appState.isNewProjectPresented) { _, isOpen in
                if isOpen { model.reset() }
            }
    }

    private func create() {
        guard !model.isCreating else { return }
        Task {
            do {
                let project = try await model.create(in: chatProjects)
                appState.isNewProjectPresented = false
                ProjectHomeNavigation.open(project, appState: appState)
            } catch {
                runtimeManager.errorMessage = String(localized: "Could not create chat project: \(error.localizedDescription)")
            }
        }
    }
}

/// "New chat" from the menu, ⌘N or the search. The sidebar's list takes it, so the new row shows at once; with the
/// sidebar hidden the window takes it.
@MainActor
final class NewChatCommand {
    private var isTaken = false

    static func send() {
        NotificationCenter.default.post(name: .mokunCreateNewChat, object: NewChatCommand())
    }

    /// True for the first taker only.
    func take() -> Bool {
        defer { isTaken = true }
        return !isTaken
    }

    /// In the Code tab before any workspace is open the chat runtime serves it, so a chat made here would land in
    /// the chat folder: that opens the start page instead.
    static func run(
        in sessions: SessionListViewModel, apiService: MokunAPIService, appState: MokunAppState, runtimeManager: RuntimeManager
    ) {
        if appState.surfaceMode == .code, MokunAppPaths.isChatWorkspace(runtimeManager.currentWorkspace) {
            return appState.showCodeStart()
        }
        sessions.createSession(apiService: apiService, appState: appState)
    }
}

/// Takes `NewChatCommand` when no session list is on screen.
struct NewChatCommandHost: ViewModifier {
    @Environment(MokunAPIService.self) private var apiService
    @Environment(MokunAppState.self) private var appState
    @Environment(RuntimeManager.self) private var runtimeManager
    /// The Design tab lists designs, never chats.
    let isEnabled: Bool

    func body(content: Content) -> some View {
        content.onReceive(NotificationCenter.default.publisher(for: .mokunCreateNewChat)) { note in
            guard isEnabled, let command = note.object as? NewChatCommand else { return }
            // Every receiver of the post has run before this task does.
            Task { @MainActor in
                guard command.take() else { return }
                NewChatCommand.run(
                    in: SessionListViewModel(), apiService: apiService, appState: appState, runtimeManager: runtimeManager
                )
            }
        }
    }
}
