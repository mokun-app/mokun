import SwiftUI

/// The two confirmations a chat project's surfaces share: the Chat sidebar's tree and a project's home both
/// move chats between projects and delete projects through these, never through a copy.

extension ChatSessionMoveModel.Context {
    /// What one move touches, from the window's environment.
    @MainActor
    init(list: SessionListViewModel, apiService: MokunAPIService, appState: MokunAppState, chatProjects: ChatProjectStore) {
        self.init(
            projects: chatProjects.chatTabProjects,
            list: list,
            mover: apiService,
            apiService: apiService,
            appState: appState
        )
    }
}

/// The "Move to project…" sheet for `model`'s draft. `onMoved` gets the target project's id once the chat moved.
struct ChatSessionMoveHost: ViewModifier {
    @Bindable var model: ChatSessionMoveModel
    let list: SessionListViewModel
    var onMoved: (String) -> Void = { _ in }

    @Environment(MokunAPIService.self) private var apiService
    @Environment(MokunAppState.self) private var appState
    @Environment(ChatProjectStore.self) private var chatProjects

    func body(content: Content) -> some View {
        content.mokunSheet(item: $model.draft) { draft in
            ChatSessionMoveSheet(
                draft: draft,
                projects: chatProjects.chatTabProjects,
                isMoving: model.isMoving,
                failureText: model.failureText,
                onSelect: { model.draft?.targetProjectId = $0 },
                onCopyMemories: { model.draft?.copyMemories = $0 },
                onCancel: { model.cancel() },
                onMove: { confirm() }
            )
        }
    }

    private func confirm() {
        let targetId = model.draft?.targetProjectId
        let context = ChatSessionMoveModel.Context(list: list, apiService: apiService, appState: appState, chatProjects: chatProjects)
        Task {
            if await model.confirmDraft(context), let targetId { onMoved(targetId) }
        }
    }
}

/// "Delete project?" for `candidate`; confirming deletes it through the coordinator, which moves the Chat tab
/// on when it was the active one.
struct ChatProjectDeleteAlert: ViewModifier {
    @Binding var candidate: ChatProject?

    @Environment(MokunAppState.self) private var appState
    @Environment(RuntimeManager.self) private var runtimeManager
    @Environment(ChatProjectStore.self) private var chatProjects

    func body(content: Content) -> some View {
        content.mokunAlert(
            LocalizedStringResource("Delete \"\(candidate?.name ?? String(localized: "Project"))\"?"),
            action: .projectDelete,
            isPresented: Binding(get: { candidate != nil }, set: { if !$0 { candidate = nil } }),
            presenting: candidate
        ) { project in
            Button("Delete everything", role: .destructive) { delete(project) }
            Button("Cancel", role: .cancel) {}
        } message: { _ in
            Text("This will permanently delete the project, all its chats, documents, files, and memories. This cannot be undone.")
        }
    }

    private func delete(_ project: ChatProject) {
        Task {
            await ModeSwitchCoordinator.deleteChatProject(
                project, appState: appState, runtimeManager: runtimeManager, chatProjects: chatProjects
            )
        }
    }
}

extension View {
    func chatSessionMoveSheet(
        model: ChatSessionMoveModel,
        list: SessionListViewModel,
        onMoved: @escaping (String) -> Void = { _ in }
    ) -> some View {
        modifier(ChatSessionMoveHost(model: model, list: list, onMoved: onMoved))
    }

    func chatProjectDeleteAlert(_ candidate: Binding<ChatProject?>) -> some View {
        modifier(ChatProjectDeleteAlert(candidate: candidate))
    }
}
