// Chat/ComposerProjectTag.swift
// The first chip of the composer's context strip in a chat that belongs to a chat project: the project's badge
// and name. Its popover says what the project puts into this chat and leads to where each piece is edited.

import SwiftUI

struct ComposerProjectTag: View {
    let project: ChatProject
    let showsLabel: Bool
    let maxNameWidth: CGFloat

    @Environment(MokunAppState.self) private var appState
    @Environment(MokunAPIService.self) private var apiService
    @Environment(DesignTabStore.self) private var designStore: DesignTabStore?
    @State private var isOpen = false
    /// The move sheet needs a list to refresh; this one only serves the sheet.
    @State private var moveModel = ChatSessionMoveModel()
    @State private var moveList = SessionListViewModel(listsAllProjects: true)

    /// A Code workspace has no home, rows or moving: its chip only names the folder.
    private var isCodeWorkspace: Bool { appState.surfaceMode == .code }

    var body: some View {
        if isCodeWorkspace {
            chip
                .help(project.rootPath)
                .accessibilityLabel(Text(verbatim: project.name))
        } else {
            tag
        }
    }

    private var tag: some View {
        Button { isOpen.toggle() } label: { chip }
        .buttonStyle(.plain)
        .focusable(false)
        .help(showsLabel ? "" : String(localized: "\(project.name) is active"))
        .accessibilityLabel(String(localized: "\(project.name) is active"))
        .popover(isPresented: $isOpen, arrowEdge: .top) { popover }
        .chatSessionMoveSheet(model: moveModel, list: moveList)
        .task(id: isOpen) {
            // The design system's title comes from the Design catalog, which loads once per run.
            if isOpen, let designStore, designStore.pack.isEmpty { await designStore.loadPack() }
        }
    }

    private var chip: some View {
        MokunChip(tone: .neutral) {
            ProjectIconBadge(
                iconId: PhosphorIcons.displayId(for: project),
                colorId: project.color,
                size: MokunIconSize.inline + 2,
                glyphSize: MokunIconSize.tiny + 2
            )
            .accessibilityHidden(true)
            if showsLabel {
                Text(verbatim: project.name)
                    .lineLimit(1)
                    .truncationMode(.tail)
                    .frame(maxWidth: maxNameWidth, alignment: .leading)
            }
        }
    }

    // MARK: Popover

    private var rows: [ComposerProjectContext.Row] {
        let system = designStore?.pack.designSystems.first { ProjectDesignSystemSection.isCurrent($0, project) }?.title
        let memoryCount = apiService.cachedMemoryWorkspaceRoot == project.rootPath ? apiService.cachedMemoryStats?.total : nil
        return ComposerProjectContext.rows(
            project: project,
            settings: apiService.cachedSettings(forProjectRoot: project.rootPath),
            memoryCount: memoryCount,
            designSystemTitle: system
        )
    }

    private var popover: some View {
        ComposerProjectPopover(
            projectName: project.name,
            rows: rows,
            onOpen: { row in
                isOpen = false
                ProjectHomeNavigation.open(project, tab: row.section.tab, section: row.section, appState: appState)
            },
            onMove: {
                isOpen = false
                beginMove()
            }
        )
    }

    private func beginMove() {
        guard let sessionId = apiService.displayedSessionId else { return }
        let row = apiService.cachedSessions?.first { $0.id == sessionId }
            ?? SessionSummary(
                id: sessionId, title: nil, updatedAt: SessionSummary.nowMillis, messageCount: nil,
                projectName: project.name, workspaceRoot: project.rootPath, projectId: project.id
            )
        moveModel.begin(row, sourceProjectId: project.id)
    }
}

/// What the chip opens: the project is active, what it puts into this chat, and the way to move the chat.
struct ComposerProjectPopover: View {
    let projectName: String
    let rows: [ComposerProjectContext.Row]
    let onOpen: (ComposerProjectContext.Row) -> Void
    let onMove: () -> Void

    var body: some View {
        ComposerPopoverScaffold(title: String(localized: "\(projectName) is active"), width: 300) {
            VStack(alignment: .leading, spacing: 2) {
                ForEach(rows) { row in
                    ComposerMenuRow(icon: row.systemImage, title: row.title, subtitle: row.value, showsChevron: true) { onOpen(row) }
                }
                MokunDivider().padding(.vertical, 4)
                ComposerMenuRow(icon: "folder.badge.gearshape", title: String(localized: "Move chat…"), action: onMove)
            }
        }
    }
}
