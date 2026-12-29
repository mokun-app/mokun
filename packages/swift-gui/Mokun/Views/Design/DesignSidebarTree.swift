import SwiftUI

/// The sidebar's body on the Design tab, in both states: design folders with
/// their designs nested below, the loose designs after them. The open design
/// unfolds its own chats as a third, compact level. Folders and designs come
/// from the chat project index; chats from the served folder's session list.
struct DesignSidebarTree: View {
    @Environment(DesignTabStore.self) private var store
    @Environment(ChatProjectStore.self) private var chatProjects
    @Environment(MokunAppState.self) private var appState
    @Environment(RuntimeManager.self) private var runtimeManager
    @Environment(MokunAPIService.self) private var apiService
    @Environment(RecentProjectsStore.self) private var recentProjects
    @State private var chats = SessionListViewModel()
    /// Every design's chats, for the run marks of designs that are not open.
    @State private var designChats: [SessionSummary] = []
    @State private var renamedChat: SessionSummary?
    @State private var isRenaming = false
    @State private var folderPrompt: DesignFolderPrompt?
    @State private var systemFolderId: String?
    /// A design row held over a folder (its id) or over the loose section (`looseDropId`).
    @State private var designDrag = PointerDragModel<String, String>()

    private static let looseDropId = "loose"

    private var openProjectId: String? { store.openProject(in: chatProjects.projects)?.id }
    /// The served folder is the open design's: only then are `chats` its chats.
    private var servesOpenProject: Bool {
        guard let project = store.openProject(in: chatProjects.projects) else { return false }
        return DesignTabStore.isServing(workspaceRoot: apiService.scope?.workspaceRoot, projectRoot: project.rootPath)
    }

    private var activeDestination: ChatDestination? { appState.visibleChatDestination(designTab: true) }

    /// The Design tab shows no pages: its Archive row switches to the Chat tab's page.
    private var router: ChatHitRouter {
        ChatHitRouter(
            appState: appState,
            apiService: apiService,
            runtimeManager: runtimeManager,
            recentProjects: recentProjects,
            chatProjects: chatProjects,
            designStore: store
        )
    }

    var body: some View {
        let model = DesignSidebarModel.build(folders: chatProjects.designFolders, designs: chatProjects.projects)
        let marks = runMarks
        VStack(spacing: 0) {
            HStack(spacing: 4) {
                Button(action: { store.startDesign(inFolder: nil) }) {
                    NewChatRowLabel(title: LocalizedStringKey("New design"))
                }
                .buttonStyle(.plain)
                .accessibilityLabel("New design")
                MokunToolbarButton(
                    systemImage: "folder.badge.plus",
                    help: "New project — a group of designs with a shared design system",
                    action: { folderPrompt = .create }
                )
            }
            .padding(.horizontal, 12)
            .padding(.top, 12)
            .padding(.bottom, 2)

            SearchRowButton()
                .padding(.horizontal, 12)
                .padding(.bottom, 8)

            ScrollView {
                VStack(alignment: .leading, spacing: 4) {
                    ForEach(model.folders) { entry in
                        folderBlock(entry, marks: marks)
                    }
                    if !model.loose.isEmpty {
                        VStack(alignment: .leading, spacing: 4) {
                            if !model.folders.isEmpty {
                                Text("Loose designs")
                                    .font(MokunType.chrome(MokunType.sectionLabel, weight: .semibold))
                                    .foregroundStyle(designDrag.target == Self.looseDropId ? MokunTheme.accent : MokunTheme.inkMuted)
                                    .padding(.leading, DesignTreeMetrics.badgeX)
                                    .padding(.top, 14)
                                    .padding(.bottom, 0)
                            }
                            ForEach(model.loose) { design in
                                designBlock(design, rowLeft: 0, leading: DesignTreeMetrics.badgeX, fallbackColorId: nil, mark: marks[design.id])
                            }
                        }
                        .pointerDragTarget(Self.looseDropId, model: designDrag)
                    }
                    if apiService.isConnected {
                        ArchiveRowButton(isActive: false) {
                            router.showChatTab()
                            appState.presentArchive()
                        }
                        .padding(.top, 12)
                    }
                }
                .padding(.horizontal, 8)
                .padding(.bottom, 14)
                .frame(maxWidth: .infinity, alignment: .leading)
            }
        }
        .modifier(SessionListWiring(viewModel: chats, isActive: openProjectId != nil))
        .task(id: DesignSidebarAttention.reloadKey(activity: apiService.sessionActivity, unseen: apiService.unseenCompletions)) {
            guard apiService.isConnected else { return }
            if let rows = try? await apiService.listSessions(allProjects: true, includeDesigns: true) { designChats = rows }
        }
        .onChange(of: openProjectId, initial: true) { _, id in
            // The design that opens (here, from the start page, after a relaunch) is never hidden in a closed folder.
            if let folderId = model.folderId(containing: id) { store.folderView.setExpanded(folderId, true) }
        }
        .modifier(DesignFolderPrompts(prompt: $folderPrompt))
        .mokunAlert("Rename chat", isPresented: $isRenaming) {
            TextField("Name", text: $chats.renameText)
            Button("Rename") {
                if let renamedChat { chats.commitRename(renamedChat, apiService: apiService, appState: appState) }
            }
            Button("Cancel", role: .cancel) {}
        }
        .mokunAlert("Delete Conversation?", action: .designChatDelete, isPresented: $chats.showDeleteAlert, presenting: chats.deleteCandidate) { candidate in
            Button("Delete", role: .destructive) { chats.performDelete(candidate, apiService: apiService, appState: appState) }
            Button("Cancel", role: .cancel) {}
        } message: { candidate in
            Text("\"\(SessionListCatalog.displayTitle(for: candidate))\" will be permanently deleted.")
        }
    }

    // MARK: Folders

    /// The open design's chats come from its own list too: a chat just started is not in the other yet.
    private var runMarks: [String: DesignRunMark] {
        var marks = DesignSidebarAttention.marks(
            sessions: designChats, activity: apiService.sessionActivity, unseen: apiService.unseenCompletions,
            openSessionId: appState.selectedSessionId)
        if servesOpenProject, let id = openProjectId {
            let own = DesignRunMark(status: DesignTabStore.rolledUp(chats.rows.map(status(of:))))
            marks[id] = DesignRunMark.rollUp([marks[id] ?? DesignRunMark(), own])
        }
        return marks
    }

    private func folderBlock(_ entry: DesignTreeFolder, marks: [String: DesignRunMark]) -> some View {
        let isExpanded = store.folderView.isExpanded(entry.id)
        return VStack(alignment: .leading, spacing: 2) {
            DesignFolderRow(
                folder: entry.folder,
                designCount: entry.designs.count,
                isExpanded: isExpanded,
                onToggle: { withAnimation(MokunMotion.standard) { store.folderView.toggle(entry.id) } },
                onNewDesign: { store.startDesign(inFolder: entry.id) },
                onTogglePin: {
                    runtimeManager.runReporting(String(localized: "Could not pin the project")) {
                        try await chatProjects.toggleDesignFolderPinned(entry.folder)
                    }
                },
                onRename: { folderPrompt = .rename(entry.folder) },
                onDesignSystem: { systemFolderId = entry.id },
                onDelete: { folderPrompt = .delete(entry.folder) },
                isDropTarget: designDrag.target == entry.id,
                mark: isExpanded ? DesignRunMark() : DesignRunMark.rollUp(entry.designs.compactMap { marks[$0.id] })
            )
            .popover(isPresented: systemPanelBinding(entry.id), arrowEdge: .trailing) {
                DesignFolderSystemPanel(folder: entry.folder) { systemFolderId = nil }
                    .environment(store)
            }
            if isExpanded {
                VStack(alignment: .leading, spacing: 2) {
                    ForEach(entry.designs) { design in
                        designBlock(
                            design,
                            rowLeft: DesignTreeMetrics.designInset,
                            leading: DesignTreeMetrics.designPadding,
                            fallbackColorId: entry.folder.color,
                            mark: marks[design.id]
                        )
                    }
                    if entry.designs.isEmpty {
                        SidebarQuietActionRow(
                            title: String(localized: "New design"),
                            lead: DesignTreeMetrics.designInset + DesignTreeMetrics.designPadding
                        ) { store.startDesign(inFolder: entry.id) }
                    }
                }
                .background(alignment: .topLeading) { guide(x: DesignTreeMetrics.folderGuideX, trailing: guideTail(entry.designs)) }
                .transition(.opacity)
            }
        }
        .pointerDragTarget(entry.id, model: designDrag)
    }

    private func systemPanelBinding(_ folderId: String) -> Binding<Bool> {
        Binding(get: { systemFolderId == folderId }, set: { if !$0 && systemFolderId == folderId { systemFolderId = nil } })
    }

    /// A design row dropped on a folder (or the loose section) moves there.
    private func drop(_ design: ChatProject, at targetId: String) {
        let folderId = targetId == Self.looseDropId ? nil : targetId
        runtimeManager.runReporting(String(localized: "Could not move the design")) {
            try await chatProjects.moveDesign(design, toFolder: folderId)
            if let folderId { store.folderView.setExpanded(folderId, true) }
        }
    }

    /// How far above the block's bottom the folder's guide stops: at the middle of the last row.
    private func guideTail(_ designs: [ChatProject]) -> CGFloat {
        designs.last?.id == openProjectId
            ? DesignTreeMetrics.chatRowHeight / 2
            : DesignTreeMetrics.designRowHeight / 2
    }

    private func guide(x: CGFloat, trailing: CGFloat) -> some View {
        Rectangle()
            .fill(MokunTheme.borderSoft.opacity(MokunOpacity.nearSolid))
            .frame(width: 1)
            .padding(.leading, x)
            .padding(.bottom, trailing)
            .accessibilityHidden(true)
    }

    // MARK: Designs and their chats

    private func designBlock(
        _ design: ChatProject,
        rowLeft: CGFloat,
        leading: CGFloat,
        fallbackColorId: String?,
        mark: DesignRunMark?
    ) -> some View {
        let isOpen = design.id == openProjectId
        return VStack(alignment: .leading, spacing: 2) {
            DesignTreeDesignRow(
                project: design,
                caption: DesignTabStore.outputTypeCaption(design.design?.outputType, pack: store.pack),
                typeIconId: DesignTabStore.outputTypeIcon(design.design?.outputType, pack: store.pack),
                fallbackColorId: fallbackColorId,
                cover: store.catalogPreviews.covers[design.id],
                isSelected: isOpen,
                leading: leading,
                status: mark?.status ?? .idle,
                isDone: mark?.isDone == true
            ) { open(design) }
            .pointerDragSource(design.id, model: designDrag, accepts: { _ in true }, onDrop: { drop(design, at: $0) })
            .modifier(DesignProjectActions(project: design))
            if isOpen && servesOpenProject { chatBlock(rowLeft: rowLeft, leading: leading) }
        }
        .padding(.leading, rowLeft)
    }

    private func chatBlock(rowLeft: CGFloat, leading: CGFloat) -> some View {
        let nameX = DesignTreeMetrics.nameX(rowLeft: rowLeft, leading: leading)
        return VStack(alignment: .leading, spacing: 2) {
            ForEach(chats.rows) { session in
                DesignTreeChatRow(
                    session: session,
                    isSelected: activeDestination == nil && appState.selectedSessionId == session.id,
                    status: status(of: session),
                    onOpen: { chats.openSession(id: session.id, apiService: apiService, appState: appState) },
                    onRename: {
                        chats.startRename(session)
                        renamedChat = session
                        isRenaming = true
                    },
                    onTogglePin: {
                        chats.setPinned(session, pinned: !session.isPinned, apiService: apiService, appState: appState)
                    },
                    onArchive: { chats.setArchived(session, archived: true, apiService: apiService, appState: appState) },
                    onDelete: { chats.confirmDelete(session) }
                )
            }
            SidebarQuietActionRow(title: String(localized: "New chat"), lead: DesignTreeMetrics.chatPadding) {
                chats.createSession(apiService: apiService, appState: appState)
            }
        }
        .padding(.leading, nameX - DesignTreeMetrics.chatPadding - rowLeft)
        .background(alignment: .topLeading) {
            guide(x: leading + DesignTreeMetrics.coverSize.width / 2, trailing: DesignTreeMetrics.chatRowHeight / 2)
        }
        .animation(MokunMotion.standard, value: chats.rows.map(\.id))
    }

    private func status(of session: SessionSummary) -> SessionRowStatus {
        SessionRowStatus(apiService.sessionActivity[session.id])
    }

    private func open(_ design: ChatProject) {
        appState.navigationGuard.run {
            store.openDesignProject(design, appState: appState, runtimeManager: runtimeManager, chatProjects: chatProjects)
        }
    }
}

/// What the Design tab's sidebar header says: the open design and its folder,
/// else how much there is. Clicking an open design goes back to all designs.
struct DesignSidebarHeader: View {
    @Environment(DesignTabStore.self) private var store
    @Environment(ChatProjectStore.self) private var chatProjects
    @Environment(MokunAppState.self) private var appState

    var body: some View {
        let model = DesignSidebarModel.build(folders: chatProjects.designFolders, designs: chatProjects.projects)
        let open = store.openProject(in: chatProjects.projects)
        let folder = model.folderId(containing: open?.id).flatMap { id in model.folders.first { $0.id == id }?.folder }
        Button {
            appState.navigationGuard.run { store.open(nil) }
        } label: {
            HStack(spacing: 10) {
                ProjectIconBadge(
                    iconId: open.map { DesignTabStore.outputTypeIcon($0.design?.outputType, pack: store.pack) } ?? "palette",
                    colorId: open.flatMap { $0.color ?? folder?.color },
                    size: MokunControlSize.compactIcon,
                    glyphSize: MokunIconSize.control,
                    emphasized: true
                )
                VStack(alignment: .leading, spacing: 1) {
                    Text(open?.name ?? String(localized: "Designs"))
                        .font(MokunTheme.chromeFont(MokunType.body, weight: .semibold))
                        .foregroundStyle(MokunTheme.ink)
                        .lineLimit(1)
                    Text(subtitle(model: model, open: open, folder: folder))
                        .font(MokunTheme.chromeFont(MokunType.badge, weight: .medium))
                        .foregroundStyle(MokunTheme.inkMuted)
                        .lineLimit(1)
                }
                Spacer(minLength: 6)
                ConnectionStatusDot()
                    .frame(height: MokunControlSize.compactIcon, alignment: .center)
            }
            .padding(.horizontal, 10)
            .frame(height: SidebarMetrics.projectHeight)
            .background(SidebarSwitcherFill())
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .disabled(open == nil)
        .help(open == nil ? "" : String(localized: "All designs"))
        .accessibilityLabel(open.map { String(localized: "\($0.name), back to all designs") } ?? String(localized: "Designs"))
    }

    private func subtitle(model: DesignSidebarModel, open: ChatProject?, folder: DesignFolder?) -> String {
        guard let open else {
            return model.folders.isEmpty
                ? String(localized: "\(model.designCount) designs")
                : String(localized: "\(model.folders.count) projects · \(model.designCount) designs")
        }
        let type = DesignTabStore.outputTypeCaption(open.design?.outputType, pack: store.pack)
        return [folder?.name, type.isEmpty ? nil : type].compactMap { $0 }.joined(separator: " · ")
    }
}
