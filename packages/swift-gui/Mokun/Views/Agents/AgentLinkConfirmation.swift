// Agents/AgentLinkConfirmation.swift
// The first-time question of an agent link ("Allow links to start <agent>?") and
// the wiring of links to the runtime. Layout only; AgentLinkCoordinator decides.

import SwiftUI

struct AgentLinkConfirmation: ViewModifier {
    let appState: MokunAppState
    let apiService: MokunAPIService
    let runtimeManager: RuntimeManager
    let chatProjects: ChatProjectStore
    let background: AgentsBackgroundModel?

    private var coordinator: AgentLinkCoordinator { appState.agentLinks }

    func body(content: Content) -> some View {
        content
            .onAppear(perform: configure)
            .onChange(of: apiService.isConnected, initial: true) { _, connected in
                coordinator.isReady = connected
            }
            .mokunAlert(
                .verbatim(coordinator.pending.map { String(localized: "Allow links to start @\($0.name)?") } ?? ""),
                isPresented: Binding(
                    get: { coordinator.pending != nil },
                    set: { if !$0 { coordinator.cancel() } }
                ),
                presenting: coordinator.pending
            ) { _ in
                Button("Allow and start") { coordinator.confirm() }
                Button("Cancel", role: .cancel) {}
            } message: { link in
                VStack(alignment: .leading, spacing: 6) {
                    if let text = link.text {
                        Text("This link starts the automation with this text:")
                        Text(text).lineLimit(12)
                        Text("A link that brings text always asks first.")
                    } else {
                        Text("Links can then start this automation without asking, until its permissions, script or triggers change.")
                    }
                }
            }
    }

    /// The editor of an agent of another chat project opens after that project is switched to: the Agents page lists one project.
    private func openEditor(name: String, projectId: String?) {
        guard appState.surfaceMode.capabilities.showsChatProjects,
              let id = AgentEditorProject.switchTarget(agentProjectId: projectId, activeProjectId: chatProjects.activeProject?.id),
              let project = chatProjects.project(with: id), project.design == nil
        else { return appState.openAgents(.edit(name: name)) }
        appState.navigationGuard.run {
            appState.showChat()
            do {
                try ModeSwitchCoordinator.launchChatProject(
                    project,
                    appState: appState,
                    runtimeManager: runtimeManager,
                    chatProjects: chatProjects,
                    onComplete: { [appState] in appState.openAgents(.edit(name: name)) }
                )
            } catch {
                appState.showToast(error.localizedDescription, isError: true)
            }
        }
    }

    private func configure() {
        // Agents live in the chat runtime; in Code mode the app's own client talks to a runtime that holds none.
        coordinator.configure(runtime: { [weak background, weak apiService] in background?.agentActions() ?? (background == nil ? apiService : nil) })
        coordinator.onReviewTrust = { link in
            let text = String(localized: "@\(link.name) is not trusted yet, so a link cannot start it.")
            appState.showToast(text, isError: true, actionTitle: String(localized: "Review and trust")) {
                appState.openAgentEditor(name: link.name, projectId: link.runProjectId)
            }
        }
        appState.agentEditorOpener = { name, projectId in openEditor(name: name, projectId: projectId) }
        coordinator.onNotice = { text, isError, sessionId in
            guard let sessionId else {
                appState.showToast(text, isError: isError)
                return
            }
            appState.showToast(text, isError: isError, actionTitle: String(localized: "Open")) {
                SessionListViewModel.focusSession(id: sessionId, apiService: apiService, appState: appState)
            }
        }
    }
}
