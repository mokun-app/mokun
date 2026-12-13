import MokunGUIKit
import SwiftUI
import AppKit

/// The Overview tab (Chat and Code), a table of contents of the conversation:
/// Plan, Files and Sources as collapsible sections with their counts. Selecting
/// a file drills into its detail. The sections live in `Overview*Section.swift`.
/// `state` is the displayed (focused) session.
struct ChatOverviewPanel: View {
    @Environment(MokunAPIService.self) private var apiService
    @Environment(ChatCanvasStore.self) private var canvasStore
    @Environment(ChatFilesStore.self) private var chatFiles
    @Environment(ChatProjectStore.self) private var chatProjects
    @Environment(MokunAppState.self) private var appState
    @Environment(OverviewDisclosureStore.self) private var disclosure
    @State private var selectedArtifactId: InspectorArtifact.ID?
    @State private var pendingDeletion: InspectorArtifact?

    private var state: AgentState? { apiService.currentState }
    private var sessionId: String? { state?.sessionId }
    private var catalog: ChatFileCatalog { chatFiles.catalog(for: apiService) }
    private var allFiles: [InspectorArtifact] { catalog.all }
    private var todos: [TodoItem] { state?.todos ?? [] }
    private var sources: [MessageCitation] { ChatOverviewSources.collect(from: state?.messages ?? []) }

    private var canvasPinnedPath: String? {
        guard canvasStore.isOpen(for: sessionId), let pin = canvasStore.pinPath(for: sessionId) else { return nil }
        return Self.standardized(pin)
    }

    private var selectedArtifact: InspectorArtifact? {
        guard let selectedArtifactId else { return nil }
        return allFiles.first { $0.id == selectedArtifactId }
    }

    var body: some View {
        Group {
            if let artifact = selectedArtifact {
                OverviewArtifactDetail(
                    artifact: artifact,
                    sessionId: sessionId,
                    isShownInCanvas: canvasPinnedPath == Self.standardized(artifact.path),
                    keepAction: keepAction(for: artifact),
                    contextAction: contextAction(for: artifact),
                    onBack: { withAnimation(MokunMotion.standard) { selectedArtifactId = nil } }
                )
            } else {
                overview
            }
        }
        .onChange(of: sessionId) { _, _ in
            selectedArtifactId = nil
            pendingDeletion = nil
        }
        .keptFileDeleteAlert($pendingDeletion, name: \.keptEntryName) { delete($0) }
        .onReceive(NotificationCenter.default.publisher(for: .mokunRevealChatDeliverable)) { note in
            guard let path = note.userInfo?["path"] as? String else { return }
            let key = Self.standardized(path)
            selectedArtifactId = allFiles.first { Self.standardized($0.path) == key }?.id
        }
    }

    // MARK: - Overview

    private var overview: some View {
        let sources = self.sources
        let shown: [OverviewSection] = [
            todos.isEmpty ? nil : .plan,
            catalog.chatFiles.isEmpty ? nil : .files,
            sources.isEmpty ? nil : .sources
        ].compactMap { $0 }
        return ScrollView {
            Group {
                if shown.isEmpty {
                    OverviewEmptyHero()
                } else {
                    MokunPanelStack {
                        ForEach(shown, id: \.self) { section in
                            MokunPanelSection { sectionBody(section, sources: sources) }
                        }
                    }
                }
            }
            .id(sessionId)
            .padding(.horizontal, 14)
            .padding(.top, 8)
            .padding(.bottom, 16)
            .frame(maxWidth: .infinity, alignment: .leading)
        }
    }

    @ViewBuilder
    private func sectionBody(_ section: OverviewSection, sources: [MessageCitation]) -> some View {
        switch section {
        case .plan:
            OverviewPlanSection(todos: todos, isGenerating: state?.generating == true, isOpen: isOpen(.plan)) {
                toggle(.plan)
            }
        case .files:
            OverviewFilesSection(
                catalog: catalog,
                designSessionId: sessionId?.nilIfEmpty,
                isChatSurface: appState.surfaceMode.capabilities.showsChatProjects,
                keptTarget: saveTarget,
                isOpen: isOpen(.files),
                onToggle: { toggle(.files) },
                badge: badge(for:),
                keepAction: keepAction(for:),
                onOpen: open,
                onShowKept: showKept
            )
        case .sources:
            OverviewSourcesSection(sources: sources, isOpen: isOpen(.sources)) { toggle(.sources) }
        }
    }

    private func isOpen(_ section: OverviewSection) -> Bool { disclosure.isOpen(section, in: sessionId) }

    private func toggle(_ section: OverviewSection) {
        withAnimation(MokunMotion.standard) { disclosure.toggle(section, in: sessionId) }
    }

    // MARK: - Files

    private func badge(for artifact: InspectorArtifact) -> String? {
        if let pinned = canvasPinnedPath, Self.standardized(artifact.path) == pinned { return String(localized: "In Canvas") }
        return nil
    }

    private func open(_ artifact: InspectorArtifact) {
        if CanvasRenderer.canOpen(path: artifact.path) {
            NotificationCenter.default.post(
                name: .mokunPinCanvasArtifact,
                object: nil,
                userInfo: ["path": artifact.path, "sessionId": sessionId ?? ""]
            )
        }
        withAnimation(MokunMotion.standard) { selectedArtifactId = artifact.id }
    }

    // MARK: Save and delete

    private var saveTarget: FileSaveTarget { FileSaveTarget(project: chatProjects.activeProject) }

    private func keepAction(for artifact: InspectorArtifact) -> ArtifactKeepAction? {
        let busy = chatFiles.pendingActionRef != nil
        if artifact.isKept {
            return ArtifactKeepAction(kind: .delete, target: saveTarget, isEnabled: !busy) { pendingDeletion = artifact }
        }
        if artifact.canKeep {
            return ArtifactKeepAction(kind: .keep, target: saveTarget, isEnabled: !busy) { keep(artifact) }
        }
        return nil
    }

    private func contextAction(for artifact: InspectorArtifact) -> ArtifactContextAction? {
        guard appState.surfaceMode.capabilities.showsChatProjects, let project = chatProjects.activeProject,
              !project.isSharedChatSpace else { return nil }
        let busy = chatFiles.pendingActionRef != nil
        if artifact.isKept {
            let value = !artifact.inContext
            return ArtifactContextAction(kind: value ? .add : .remove, isEnabled: !busy) {
                Task { await changeContext(await chatFiles.setInContext(artifact, projectId: project.id, value), value ? String(localized: "Added to context.") : String(localized: "Removed from context.")) }
            }
        }
        guard artifact.canKeep else { return nil }
        let sessionId = sessionId
        return ArtifactContextAction(kind: .keepAndAdd, isEnabled: !busy) {
            Task {
                let error = await chatFiles.keepAndAddToContext(artifact, sessionId: sessionId, projectId: project.id)
                await changeContext(error, String(localized: "Saved and added to context."))
            }
        }
    }

    private func changeContext(_ error: String?, _ success: String) async {
        appState.showToast(error ?? success, isError: error != nil)
        await chatProjects.refresh()
    }

    private func keep(_ artifact: InspectorArtifact) {
        let sessionId = sessionId
        Task {
            if let error = await chatFiles.keep(artifact, sessionId: sessionId) {
                appState.showToast(error, isError: true)
                return
            }
            appState.showToast(saveTarget.savedToast, isError: false)
            // The file now lives in the project: an open detail follows it.
            if selectedArtifactId == artifact.id, let kept = chatFiles.lastKeep {
                selectedArtifactId = Self.standardized(kept.absolutePath)
            }
        }
    }

    private func delete(_ artifact: InspectorArtifact) {
        let sessionId = sessionId
        pendingDeletion = nil
        Task {
            if let error = await chatFiles.deleteKept(artifact, sessionId: sessionId) {
                appState.showToast(error, isError: true)
                return
            }
            guard let deletedId = chatFiles.lastDeletedId, let projectId = chatProjects.activeProject?.id else { return }
            appState.showToast(
                String(localized: "Deleted “\(artifact.keptEntryName)”"), isError: false, actionTitle: String(localized: "Undo")
            ) { undoDelete(deletedId: deletedId, projectId: projectId) }
        }
    }

    private func undoDelete(deletedId: String, projectId: String) {
        Task {
            do {
                let restored = try await apiService.restoreDeletedProjectFile(projectId: projectId, id: deletedId)
                chatFiles.reload()
                appState.showToast(
                    restored.renamed
                        ? String(localized: "Restored as “\(restored.name)” — the old name was taken.")
                        : String(localized: "Restored."),
                    isError: false
                )
            } catch {
                appState.showToast(error.localizedDescription, isError: true)
            }
        }
    }

    /// The project home's Files tab, limited to what this chat kept.
    private func showKept() {
        guard let sessionId, let projectId = chatProjects.activeProject?.id else { return }
        appState.showKeptFiles(ofChat: sessionId, inProject: projectId)
    }

    static func standardized(_ path: String) -> String {
        URL(fileURLWithPath: path).standardizedFileURL.path
    }
}
