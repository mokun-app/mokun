import SwiftUI

/// The Chats tab of a code workspace's home: a greeting and the chat composer for this workspace, the
/// workspace's chats beside a short overview of what applies to it. Opening a chat goes through the same routing as the sidebar.
struct CodeHomeChatsTab: View {
    let root: String
    let name: String
    let chats: [SessionSummary]
    let list: SessionListViewModel
    let glance: CodeProjectHomeGlance
    let actions: CodeWorkspaceActions
    let keptCopies: KeptWorktreesModel

    @Environment(MokunAPIService.self) private var apiService
    @Environment(MokunAppState.self) private var appState
    @Environment(WorkspaceEditorStore.self) private var editorStore

    var body: some View {
        VStack(alignment: .leading, spacing: 32) {
            StartComposerBlock(
                target: ComposerStartTarget(
                    placeholder: String(localized: "Start a chat in \(name)"),
                    worktreeSource: root,
                    start: { [root, list, actions] request in
                        await actions.startChat(inRoot: root, list: list, firstMessage: request.text, request: request)
                    }
                )
            )
            ViewThatFits(in: .horizontal) {
                HStack(alignment: .top, spacing: 24) {
                    chatsColumn
                    glanceColumn.frame(width: ProjectHomeGlanceView.width)
                }
                VStack(alignment: .leading, spacing: 24) {
                    chatsColumn
                    glanceColumn
                }
            }
        }
    }

    private var chatsColumn: some View {
        chatList.frame(minWidth: 360, maxWidth: .infinity, alignment: .topLeading)
    }

    @ViewBuilder
    private var chatList: some View {
        if list.isLoading && chats.isEmpty {
            MokunListSkeleton(rows: 4, rowHeight: MokunControlSize.row)
        } else if chats.isEmpty {
            MokunEmptyState(compact: "No chats yet")
                .frame(maxWidth: .infinity, minHeight: MokunControlSize.row * 2, alignment: .center)
        } else {
            ProjectHomeChatGroups(chats: chats, scope: root) { row($0) }
        }
    }

    private func row(_ session: SessionSummary) -> some View {
        SessionListRow(
            session: session,
            isSelected: false,
            status: SessionRowStatus(apiService.sessionActivity[session.id]),
            isDone: apiService.unseenCompletions.contains(session.id),
            homeDetail: SessionRowHomeDetail(
                subtitle: ProjectHomeChatList.previewLine(session.preview, title: session.title), dateText: ProjectHomeChatList.dateText(millis: session.updatedAt),
                branch: session.gitBranch?.nilIfEmpty
            ),
            isRenaming: list.renamingId == session.id,
            renameText: Bindable(list).renameText,
            onTap: { actions.openChat(session, in: list) },
            onRenameCommit: { list.commitRename(session, apiService: apiService, appState: appState) },
            onRenameCancel: { list.renamingId = nil },
            onRenameStart: { list.startRename(session) },
            onDelete: { list.confirmDelete(session) },
            onTogglePin: { list.setPinned(session, pinned: !session.isPinned, apiService: apiService, appState: appState) },
            onToggleArchive: { list.setArchived(session, archived: true, apiService: apiService, appState: appState) },
            onMakeAgent: { list.makeAgent(from: session, apiService: apiService, appState: appState) },
            onDiscardWorktree: { list.worktreeDiscard.begin(session) }
        )
    }

    private var glanceColumn: some View {
        VStack(alignment: .leading, spacing: 16) {
            instructionsBlock
            if !glance.facts.isEmpty { contextBlock }
            KeptWorktreesBlock(model: keptCopies, projectRoot: root) { id in
                chats.first { $0.id == id }.map { $0.title?.nilIfEmpty ?? String(localized: "Untitled chat") }
            }
        }
    }

    private var instructionsBlock: some View {
        ProjectHomeGlanceBlock(title: String(localized: "Instructions")) {
            if glance.instructionFile != nil {
                Button("Edit") { openInstructionFile() }.buttonStyle(.plain).homeLinkStyle()
            }
        } content: {
            if let file = glance.instructionFile {
                Text(WorkspaceInstructionFile.preview(at: root, name: file)?.text ?? file)
                    .font(MokunType.chrome(MokunType.body))
                    .foregroundStyle(MokunTheme.inkSecondary)
                    .lineLimit(5)
                    .fixedSize(horizontal: false, vertical: true)
            } else {
                VStack(alignment: .leading, spacing: 10) {
                    Text("Tell Mokun how to work in this project: tone, formats, what to avoid.")
                        .font(MokunType.chrome(MokunType.body))
                        .foregroundStyle(MokunTheme.inkMuted)
                        .fixedSize(horizontal: false, vertical: true)
                    Button("Add instructions") { CodeInstructionFileOpener.create(root: root, actions: actions, editor: editorStore) }
                        .buttonStyle(MokunSecondaryButtonStyle(size: .compact))
                }
            }
        }
    }

    private var contextBlock: some View {
        ProjectHomeGlanceBlock(title: String(localized: "Context")) {
            EmptyView()
        } content: {
            VStack(spacing: 8) {
                ForEach(glance.facts, id: \.self) { factRow($0) }
            }
        }
    }

    @ViewBuilder
    private func factRow(_ fact: CodeProjectHomeGlance.Fact) -> some View {
        switch fact {
        case .index(let state):
            ProjectHomeKnowsRow(icon: "doc.text.magnifyingglass", label: String(localized: "Index"), value: indexValue(state))
        case .memories(let count):
            ProjectHomeKnowsRow(icon: "brain", label: String(localized: "Memory"), value: count.formatted())
        case .linkedFolders(let count):
            ProjectHomeKnowsRow(icon: "folder", label: String(localized: "Linked folders"), value: count.formatted())
        }
    }

    private func indexValue(_ state: ProjectHomeGlance.IndexState) -> String {
        switch state {
        case .off: return String(localized: "Off")
        case .files(let count): return String(localized: "\(count) files")
        case .failed: return String(localized: "Failed")
        }
    }

    private func openInstructionFile() {
        guard let file = glance.instructionFile else { return }
        CodeInstructionFileOpener.open(root: root, name: file, actions: actions, editor: editorStore)
    }
}

/// "Open in editor" for a workspace's instruction file: the attached workspace's editor, else the system's.
@MainActor
enum CodeInstructionFileOpener {
    static func open(root: String, name: String, actions: CodeWorkspaceActions, editor: WorkspaceEditorStore) {
        let isActive = actions.activeRoot.map { SessionListCatalog.standardizedRoot($0) } == SessionListCatalog.standardizedRoot(root)
        if isActive {
            editor.openFile(workspaceRoot: root, relativePath: name)
        } else {
            NSWorkspace.shared.open(URL(fileURLWithPath: root).appendingPathComponent(name))
        }
    }

    /// Creates an empty instruction file for a project without one and opens it.
    static func create(root: String, actions: CodeWorkspaceActions, editor: WorkspaceEditorStore) {
        let name = WorkspaceInstructionFile.candidates[0]
        let url = URL(fileURLWithPath: root).appendingPathComponent(name)
        if !FileManager.default.fileExists(atPath: url.path) {
            guard (try? Data().write(to: url)) != nil else { return }
        }
        open(root: root, name: name, actions: actions, editor: editor)
    }
}

/// The Knowledge tab of a code workspace's home: its instruction file, the sources Mokun reads and what it remembers.
struct CodeHomeKnowledgeTab: View {
    let root: String
    let name: String
    let scope: CodeHomeScope
    let memory: MemoryViewModel
    let knowledge: KnowledgeIndexViewModel
    let actions: CodeWorkspaceActions

    @Environment(MokunAPIService.self) private var apiService
    @Environment(MokunAppState.self) private var appState
    @Environment(WorkspaceEditorStore.self) private var editorStore

    var body: some View {
        ProjectHomeSectionPage(tab: .knowledge, projectId: root) { section in
            switch section {
            case .instructions: SettingsPage { instructions }
            case .sources: sources
            case .memories: memories
            default: EmptyView()
            }
        }
    }

    private var instructions: some View {
        VStack(alignment: .leading, spacing: 12) {
            if let file = WorkspaceInstructionFile.presentName(at: root) {
                HStack {
                    Text(file).font(MokunType.chrome(MokunType.body, weight: .semibold)).foregroundStyle(MokunTheme.ink)
                    Spacer()
                    Button("Open in editor") { CodeInstructionFileOpener.open(root: root, name: file, actions: actions, editor: editorStore) }
                        .buttonStyle(MokunSecondaryButtonStyle(size: .compact))
                }
                if let preview = WorkspaceInstructionFile.preview(at: root, name: file) {
                    Text(preview.text + (preview.isCut ? "\n…" : ""))
                        .font(MokunType.chrome(MokunType.body))
                        .foregroundStyle(MokunTheme.inkSecondary)
                        .textSelection(.enabled)
                        .padding(14)
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .homeCard()
                }
            } else {
                Text("Mokun reads AGENTS.md, CLAUDE.md, .cursorrules or mokun.md from the project folder — the first it finds. Rules in .cursor/rules, .clinerules and .github/instructions count too.")
                    .font(MokunType.chrome(MokunType.body))
                    .foregroundStyle(MokunTheme.inkSecondary)
                    .fixedSize(horizontal: false, vertical: true)
                Button("Add instructions") { CodeInstructionFileOpener.create(root: root, actions: actions, editor: editorStore) }
                    .buttonStyle(MokunSecondaryButtonStyle(size: .compact))
            }
        }
    }

    @ViewBuilder
    private var sources: some View {
        if scope == .attached {
            SettingsPage {
                VStack(alignment: .leading, spacing: 20) {
                    ProjectIndexStatusRow(
                        line: knowledge.status.map {
                            KnowledgeIndexPresentation.statusLine($0, progress: apiService.workspace.folderIndexProgress)
                        },
                        onOpenSettings: { appState.showProjectHomeSection(.memorySearch) }
                    )
                    KnowledgeIndexView(viewModel: knowledge, embedded: true)
                }
            }
        } else {
            CodeWorkspaceStartNotice(name: name, scope: scope) { Task { await actions.attach(root) } }
        }
    }

    @ViewBuilder
    private var memories: some View {
        if scope == .attached {
            MemoryView(viewModel: memory)
        } else {
            CodeWorkspaceStartNotice(name: name, scope: scope) { Task { await actions.attach(root) } }
        }
    }
}

/// The Settings tab of a code workspace's home. General is the folder itself and works asleep; every other
/// section is one of the existing panes and acts on the workspace's own runtime.
struct CodeHomeSettingsTab: View {
    let root: String
    let name: String
    let scope: CodeHomeScope
    let knowledge: KnowledgeIndexViewModel
    let actions: CodeWorkspaceActions

    @Environment(MokunAPIService.self) private var apiService

    var body: some View {
        ProjectHomeSectionPage(tab: .settings, projectId: root) { section in
            if section == .general {
                SettingsPage { general }
            } else if scope == .attached {
                pane(section)
            } else {
                CodeWorkspaceStartNotice(name: name, scope: scope) { Task { await actions.attach(root) } }
            }
        }
        // Who decides each switch, for the marks in the list.
        .task(id: scope) { if scope == .attached { _ = try? await apiService.listSkills() } }
    }

    private var general: some View {
        settingsSection(String(localized: "General")) {
            ProjectFolderRow(
                detail: nil,
                onReveal: { actions.reveal(root: root) },
                onCopyPath: { actions.copyPath(root: root) }
            )
        }
    }

    @ViewBuilder
    private func pane(_ section: ProjectHomeSection) -> some View {
        switch section {
        case .mcp: SettingsView(embeddedPane: .mcp)
        case .skills: SettingsView(embeddedPane: .skills)
        case .memorySearch:
            ProjectSettingsHost { settings in
                SettingsPage {
                    if let settings {
                        ProjectMemorySettings(model: settings)
                        ProjectIndexSettings(model: settings, index: knowledge)
                        ProjectDocSyncSettings(model: settings)
                    } else {
                        MokunSpinner()
                    }
                }
            }
        case .hooks: SettingsPage { ProjectHooksPage() }
        case .shell: SettingsPage { ShellSecurityPage(level: .code) }
        default: EmptyView()
        }
    }
}
