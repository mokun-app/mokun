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
