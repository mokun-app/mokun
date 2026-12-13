import SwiftUI

/// The Settings window's second sidebar group: the open project's panes, and
/// the segment switch of a concept decided at both levels (`SettingsPairs`).
extension SettingsView {
    /// The name the sidebar header shows for the open project; nil when none is open.
    var projectName: String? {
        let design = designStore.flatMap { store in
            store.clientSurface(for: appState.surfaceMode) == .design
                ? store.openProject(in: chatProjects.projects)?.name
                : nil
        }
        return SettingsProjectGroup.projectName(
            mode: appState.surfaceMode,
            openDesign: design,
            chatProject: chatProjects.activeProject?.name,
            workspaceRoot: apiService.scope?.workspaceRoot ?? runtimeManager.currentWorkspace?.path
        )
    }

    /// The Design tab is a Chat-mode surface that still lists its open design's panes.
    var onDesignTab: Bool {
        designStore?.clientSurface(for: appState.surfaceMode) == .design
    }

    /// The panes the window's project group lists: an open design's; a project's own sit on its home.
    var projectGroupPanes: [CustomizePane] {
        SettingsProjectGroup.panes(for: appState.surfaceMode, onDesignTab: onDesignTab)
    }

    var scopeLine: String {
        projectName.map { String(localized: "Only for \($0).") } ?? String(localized: "Only for the open project.")
    }

    /// Every page the compact picker offers, app group first.
    var compactDestinations: [SettingsDestination] {
        SettingsCategory.allCases.map(SettingsDestination.app)
            + (projectName == nil ? [] : projectGroupPanes.map(SettingsDestination.project))
    }

    /// The group's panes; while searching only those with a hit. Without an open project the header stays with a note.
    @ViewBuilder
    var projectGroupRows: some View {
        let panes = projectGroupPanes
        let shown = isSearching ? panes.filter { pane in projectHits.contains { $0.pane == pane } } : panes
        if !panes.isEmpty, !isSearching || !shown.isEmpty {
            ShellModalSidebarGroupLabel(title: SettingsProjectGroup.label(projectName: projectName), topInset: 14)
            if projectName == nil {
                Text("Open a project to see its settings.")
                    .font(MokunType.chrome(MokunType.bodySmall))
                    .foregroundStyle(MokunTheme.inkMuted)
                    .fixedSize(horizontal: false, vertical: true)
                    .padding(.horizontal, 12)
            } else {
                ForEach(shown, id: \.self) { pane in
                    ShellModalSidebarRow(
                        title: pane.title,
                        systemImage: pane.systemImage,
                        isSelected: destination == .project(pane),
                        badgeCount: isSearching ? projectHits.filter { $0.pane == pane }.count : 0
                    ) {
                        land(on: .project(pane))
                    }
                }
            }
        }
    }

    /// "All projects" | "This project" at the top of a paired page.
    var scopeSwitch: some View {
        MokunSegmentedControl(
            segments: SettingsScope.allCases.map { option in
                .init(value: option, title: .verbatim(option.title), help: .verbatim(scopeHelp(option)))
            },
            selection: scope,
            scale: .settings,
            accessibilityLabel: .verbatim(String(localized: "Applies to"))
        ) { scope = $0 }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(.horizontal, 4)
    }

    private func scopeHelp(_ option: SettingsScope) -> String {
        switch option {
        case .allProjects: return String(localized: "In every project.")
        case .thisProject: return scopeLine
        }
    }

    /// A paired category: the app level or the project level, as the switch says.
    @ViewBuilder
    func shellPairContent(_ settings: AppSettings) -> some View {
        switch SettingsPairs.offeredPane(for: .shell, mode: appState.surfaceMode) == nil ? .allProjects : scope {
        case .allProjects:
            allowedCommandsSection(settings)
            PermissionRulesSection()
        case .thisProject:
            if projectName == nil {
                projectEmptyNote
            } else {
                projectContent(.security, settings: settings)
            }
        }
    }

    var projectEmptyNote: some View {
        Text("Open a project to see its settings.")
            .font(MokunType.chrome(MokunType.body))
            .foregroundStyle(MokunTheme.inkMuted)
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(.horizontal, 4)
    }

    /// A pane of the project group under its header; the pane's own list sits below its toggles.
    func projectPaneColumn(_ pane: CustomizePane, settings: AppSettings) -> some View {
        VStack(spacing: 0) {
            MokunPageHeader(
                title: pane.title,
                subtitle: String(localized: "\(pane.subtitle). \(scopeLine)", comment: "Project pane header: pane description, then which project it applies to")
            )
            if projectName == nil {
                projectEmptyNote
                    .padding(.horizontal, ShellModalMetrics.contentInset)
                Spacer(minLength: 0)
            } else {
                VStack(spacing: 0) {
                    projectLayout(pane, settings: settings)
                    projectResourceView(pane)
                }
                .id(pane)
                // The reading width Settings pages use, so panes line up across the sidebar.
                .frame(maxWidth: SettingsMetrics.pageMaxWidth + 2 * ShellModalMetrics.contentInset, maxHeight: .infinity)
                .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .leading)
            }
        }
    }

    /// One pane of the project group on its own: a code workspace's home shows it as a Settings section.
    func embeddedProjectPane(_ pane: CustomizePane, settings: AppSettings) -> some View {
        VStack(spacing: 0) {
            projectLayout(pane, settings: settings)
            projectResourceView(pane)
        }
        .id(pane)
    }

    @ViewBuilder
    private func projectResourceView(_ pane: CustomizePane) -> some View {
        switch pane {
        case .memory: MemoryView()
        case .index: KnowledgeIndexView()
        case .mcp: MCPView()
        case .skills: SkillsView()
        case .docsync: DocSyncView()
        case .subAgents, .security: EmptyView()
        }
    }
}
