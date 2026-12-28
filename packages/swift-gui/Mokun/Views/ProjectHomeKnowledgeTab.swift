import SwiftUI

/// The Knowledge tab: what the project knows, one section at a time — the standing instructions, the sources
/// Mokun reads, and what it remembers. Content only: the switches behind them are on the Settings tab.
struct ProjectHomeKnowledgeTab: View {
    let project: ChatProject
    let model: ProjectHomeModel
    let memory: MemoryViewModel
    let knowledge: KnowledgeIndexViewModel
    /// The Files tab's store: Sources lists the files in context from the same listing.
    let library: ProjectLibraryStore
    /// The panes speak for this project, so the Memory and Index views read its own.
    let scopeIsBound: Bool

    @Environment(MokunAPIService.self) private var apiService
    @Environment(MokunAppState.self) private var appState

    var body: some View {
        ProjectHomeSectionPage(tab: .knowledge, projectId: project.id) { section in
            switch section {
            case .instructions: SettingsPage { instructions }
            case .sources: SettingsPage { sources }
            case .memories: memories
            default: EmptyView()
            }
        }
    }

    // MARK: Instructions

    private var instructions: some View {
        @Bindable var model = model
        return VStack(alignment: .leading, spacing: 8) {
            Text("Standing rules for every chat in this project — tone, language, format, what to always or never do.")
                .font(MokunType.chrome(MokunType.bodySmall))
                .foregroundStyle(MokunTheme.inkMuted)
                .fixedSize(horizontal: false, vertical: true)
                .padding(.horizontal, 4)
            ProjectTextEditor(title: String(localized: "Instructions"), text: $model.instructions, height: 160)
        }
    }

    // MARK: Sources

    private var sources: some View {
        VStack(alignment: .leading, spacing: 20) {
            ProjectContextFilesSection(project: project, model: model, library: library)
            ProjectReadOnlyPathsSection(project: project, model: model)
            if scopeIsBound {
                ProjectIndexStatusRow(
                    line: knowledge.status.map {
                        KnowledgeIndexPresentation.statusLine($0, progress: apiService.workspace.folderIndexProgress)
                    },
                    onOpenSettings: { appState.showProjectHomeSection(.memorySearch) }
                )
                KnowledgeIndexView(viewModel: knowledge, embedded: true)
            }
        }
    }

    // MARK: Memories

    /// The existing memory pane, at the section's full height; it scrolls its own list.
    @ViewBuilder
    private var memories: some View {
        if scopeIsBound {
            VStack(alignment: .leading, spacing: 0) {
                if autoMemoryIsOff {
                    ProjectMemoryOffNote { appState.showProjectHomeSection(.memorySearch) }
                        .padding(.horizontal, ShellModalMetrics.contentInset)
                        .padding(.bottom, 8)
                }
                MemoryView(viewModel: memory)
            }
        } else {
            MokunSpinner().frame(maxWidth: .infinity, maxHeight: .infinity)
        }
    }

    private var autoMemoryIsOff: Bool {
        apiService.cachedSettings(forProjectRoot: apiService.projectScopeRoot)?.autoMemoryEnabled == false
    }
}
