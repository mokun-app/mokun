import SwiftUI

/// The Skills, Connectors, Memory & search and Import data pages. Skills and Connectors hold the app's switches and lists on
/// every tab; Memory & search and Import data hold the shared space of the chats that belong to no project. `ContentView.paneScope`
/// binds the panes to that level while one of these pages is up.
extension SettingsView {
    func ownColumn(_ category: SettingsCategory) -> some View {
        let access = category.speaksForApp ? .live : SharedSpacePageAccess.resolve(
            surfaceMode: appState.surfaceMode,
            runtimeServesChat: MokunAppPaths.isChatWorkspace(runtimeManager.currentWorkspace)
        )
        return VStack(spacing: 0) {
            // On the Code tab the note below already says what the page is about.
            MokunPageHeader(title: category.title, subtitle: access == .belongsToChat ? nil : category.subtitle)
            // App-wide, so it shows whatever the rest of the page says; a live page carries it in its own scroll.
            if category == .memory, access != .live { onDeviceSearchSection }
            Group {
                switch access {
                case .live: ownBody(category)
                case .starting:
                    MokunListSkeleton(rows: 4, rowHeight: 56)
                        .padding(.horizontal, ShellModalMetrics.contentInset)
                        .padding(.top, 12)
                        .frame(maxHeight: .infinity, alignment: .top)
                case .belongsToChat:
                    if category == .dataImport { ImportGoesToChatNote() } else { codeProjectMemoryNote }
                }
            }
            .id(category)
            .frame(maxHeight: .infinity)
        }
        // The reading width Settings pages use: title, subtitle, cards, toolbar and lists share one column.
        .frame(maxWidth: SettingsMetrics.pageMaxWidth + 2 * ShellModalMetrics.contentInset, maxHeight: .infinity)
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .leading)
        .overlay(alignment: .topTrailing) { statusOverlay }
    }

    private var onDeviceSearchSection: some View {
        SettingsPage(scrolls: false) {
            settingsSection(
                String(localized: "On-device search models"),
                subtitle: String(localized: "Small models on this Mac that search by meaning. Applies to every project.")
            ) {
                SettingsToggleRow(
                    title: SettingsRowLabel.searchByMeaning.title,
                    detail: String(localized: "Finds memories and document passages that mean the same thing, not just matching words, and double-checks searches in working folders. Turn off to save up to about 3 GB of memory; search then matches words only."),
                    isOn: binding(\.semanticMemoryEnabled)
                )
            }
        }
    }

    private var codeProjectMemoryNote: some View {
        VStack(alignment: .leading, spacing: 12) {
            Text("A code project keeps its own memory.")
                .font(MokunType.chrome(MokunType.body))
                .foregroundStyle(MokunTheme.inkMuted)
            if appState.lastCodeWorkspacePath != nil {
                Button("Open project memory") { appState.presentCustomize(.memory) }
                .buttonStyle(MokunSecondaryButtonStyle())
            }
        }
        .padding(.horizontal, ShellModalMetrics.contentInset)
        .padding(.top, 8)
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
    }

    @ViewBuilder
    private func ownBody(_ category: SettingsCategory) -> some View {
        switch category {
        case .skills:
            VStack(spacing: 0) {
                SettingsPage(scrolls: false) { ProjectSkillsSettings(model: viewModel, level: .app) }
                SkillsView().gatedBySwitch(viewModel.settings?.skillsEnabled ?? true)
            }
        case .connectors:
            VStack(spacing: 0) {
                SettingsPage(scrolls: false) { ProjectMcpSettings(model: viewModel, level: .app) }
                MCPView().gatedBySwitch(viewModel.settings?.mcpEnabled ?? true)
            }
        case .memory:
            ScrollView {
                VStack(alignment: .leading, spacing: 0) {
                    onDeviceSearchSection
                    SettingsPage(scrolls: false) { ProjectMemorySettings(model: viewModel, sharedSpace: true) }
                    // The switch above says it is off; the list would only say so a second time.
                    if !MemoryViewModel.isOffInSharedSpace(apiService) {
                        MemoryView().frame(height: 420)
                    }
                    SettingsPage(scrolls: false) {
                        ProjectIndexSettings(model: viewModel, sharedSpace: true)
                        KnowledgeIndexView(embedded: true, sharedSpace: true)
                    }
                }
                .padding(.bottom, 24)
            }
        case .dataImport:
            SettingsPage { ImportedFromAssistantsSection() }
        default:
            EmptyView()
        }
    }
}
