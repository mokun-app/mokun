import SwiftUI

/// The Settings tab, one section at a time — General (name, look, pin, working folder), MCP servers, Skills, Memory &
/// search, Design, Storage and, last, the Danger zone. Every switch of the project lives here; the
/// Knowledge tab shows only content.
struct ProjectHomeSettingsTab: View {
    let project: ChatProject
    let model: ProjectHomeModel
    let knowledge: KnowledgeIndexViewModel
    /// The panes speak for this project, so the Index view reads its own.
    let scopeIsBound: Bool
    let canDelete: Bool
    let onArchive: () -> Void
    let onDelete: () -> Void

    @Environment(ChatProjectStore.self) private var chatProjects

    var body: some View {
        ProjectSettingsHost { settings in
            ProjectHomeSectionPage(tab: .settings, projectId: project.id) { section in
                sectionBody(section, settings)
            }
        }
    }

    @ViewBuilder
    private func sectionBody(_ section: ProjectHomeSection, _ settings: SettingsViewModel?) -> some View {
        switch section {
        case .general: SettingsPage { general }
        case .mcp:
            VStack(spacing: 0) {
                switches(settings) { ProjectMcpSettings(model: $0) }
                MCPView().gatedBySwitch(settings?.settings?.mcpEnabled ?? true)
            }
        case .skills:
            VStack(spacing: 0) {
                switches(settings) { ProjectSkillsSettings(model: $0) }
                SkillsView().gatedBySwitch(settings?.settings?.skillsEnabled ?? true)
            }
        case .memorySearch: SettingsPage { memorySearch(settings) }
        case .design: SettingsPage { design }
        case .storage: SettingsPage { storage }
        case .danger: SettingsPage { dangerZone }
        case .instructions, .sources, .memories, .subAgents, .shell, .docsync: EmptyView()
        }
    }

    /// The switch card above a pane's own list, as the Settings window stacks them.
    @ViewBuilder
    private func switches<Card: View>(_ settings: SettingsViewModel?, @ViewBuilder card: @escaping (SettingsViewModel) -> Card) -> some View {
        if let settings {
            SettingsPage(scrolls: false) { card(settings) }
        } else {
            MokunSpinner().frame(maxWidth: .infinity).padding(.vertical, 16)
        }
    }

    // MARK: General

    private var general: some View {
        @Bindable var model = model
        return settingsSection(String(localized: "General")) {
            SettingsRow(title: String(localized: "Name")) {
                ProjectTextField(String(localized: "Project name"), text: $model.name)
                    .frame(width: SettingsMetrics.fieldWidth)
            }
            SettingsRow(title: String(localized: "Look")) {
                ProjectLookButton(
                    selectedIcon: PhosphorIcons.displayId(for: project),
                    selectedColor: project.color,
                    onSelectIcon: { model.selectIcon($0) },
                    onSelectColor: { model.selectColor($0) }
                )
            }
            SettingsToggleRow(
                title: String(localized: "Pin to top"),
                isOn: Binding(get: { project.isPinned }, set: { _ in model.togglePinned() })
            )
            ProjectWorkingFolderRow(project: project)
        }
    }

    // MARK: Memory & search

    @ViewBuilder
    private func memorySearch(_ settings: SettingsViewModel?) -> some View {
        if let settings {
            ProjectMemorySettings(model: settings)
            ProjectLinkedMemorySection(project: project, linkable: linkable, model: model)
            ProjectIndexSettings(model: settings)
        } else {
            MokunSpinner()
        }
        if scopeIsBound {
            KnowledgeIndexView(viewModel: knowledge, embedded: true)
        }
    }

    private var linkable: [ChatProject] {
        chatProjects.chatTabProjects.filter { $0.id != project.id && !$0.isSharedChatSpace }
    }

    // MARK: Design

    private var design: some View {
        settingsSection(ProjectHomeSection.design.title) {
            ProjectDesignSystemSection(project: project, onSelect: { model.selectDesignSystem($0) })
        }
    }

    // MARK: Storage

    private var storage: some View {
        settingsSection(String(localized: "Storage")) {
            ProjectFolderRow(
                detail: storageDetail,
                onReveal: { NSWorkspace.shared.activateFileViewerSelecting([project.rootURL]) },
                onCopyPath: copyPath
            )
        }
    }

    private func copyPath() {
        NSPasteboard.general.clearContents()
        NSPasteboard.general.setString(project.rootPath, forType: .string)
    }

    private var storageDetail: String {
        let path = KnowledgeIndexPresentation.abbreviate(project.rootPath, home: NSHomeDirectory())
        guard project.storageBytes > 0 else { return path }
        return "\(ByteCountFormatter.string(fromByteCount: project.storageBytes, countStyle: .file)) · \(path)"
    }

    // MARK: Danger zone

    private var dangerZone: some View {
        settingsDangerZone {
            SettingsRow(
                title: String(localized: "Archive project"),
                detail: String(localized: "Hides the project and pauses its automations. Nothing is deleted.")
            ) {
                Button("Archive", action: onArchive)
                    .buttonStyle(MokunSecondaryButtonStyle())
            }
            SettingsRow(title: String(localized: "Delete project"), detail: deleteDetail) {
                Button("Delete", action: onDelete)
                    .buttonStyle(MokunDangerButtonStyle())
                    .disabled(!canDelete)
            }
        }
    }

    private var deleteDetail: String? {
        canDelete ? nil : String(localized: "You must have at least one project")
    }
}

/// The project folder's row of a home's settings: Reveal in Finder and Copy Path, with where it is unless the
/// page header already says it.
struct ProjectFolderRow: View {
    let detail: String?
    let onReveal: () -> Void
    let onCopyPath: () -> Void

    var body: some View {
        SettingsRow(title: String(localized: "Project folder"), detail: detail) {
            HStack(spacing: 8) {
                Button("Reveal in Finder", action: onReveal).buttonStyle(MokunSecondaryButtonStyle())
                Button("Copy path", action: onCopyPath).buttonStyle(MokunSecondaryButtonStyle())
            }
        }
    }
}
