import SwiftUI
import AppKit

/// The Chat tab's Library page: the files of every project — what their chats made and what they kept in them.
/// The runtime lists (`listProjectArtifacts`); the page owns the store, `LibraryBrowser` shows it. One project's
/// files are its home's Files tab.
struct LibraryPage: View {
    @Environment(MokunAPIService.self) private var apiService
    @Environment(\.projectArtifactsProvider) private var injectedProvider
    @State private var store = ProjectLibraryStore(scope: .all)

    /// The runtime ignores the project for the all-projects listing, so the open chat project is no trigger.
    private var trigger: ProjectLibraryStore.Trigger {
        ProjectLibraryStore.Trigger(
            projectId: nil,
            scope: .all,
            filesRevision: apiService.workspace.filesRevision,
            isConnected: apiService.isConnected
        )
    }

    var body: some View {
        ChatDestinationScaffold(title: String(localized: "Library")) {
            EmptyView()
        } content: {
            LibraryBrowser(store: store)
        }
        .onChange(of: trigger, initial: true) { _, next in store.update(next, provider: injectedProvider ?? apiService) }
        .onDisappear { store.cancelPendingWork() }
    }
}

/// Search, filters and the files of a `ProjectLibraryStore` as a list or a grid, with their actions (open, go
/// to chat, save, delete). The Library page and a project home's Files tab both show it.
struct LibraryBrowser: View {
    let store: ProjectLibraryStore
    /// The project that takes files dropped from Finder and added with "Add files…"; nil (the all-projects
    /// Library page) offers neither.
    var addsToProject: String? = nil

    @Environment(MokunAppState.self) var appState
    @Environment(MokunAPIService.self) var apiService
    @Environment(RuntimeManager.self) var runtimeManager
    @Environment(ChatProjectStore.self) var chatProjects
    @Environment(ChatCanvasStore.self) var canvasStore
    @AppStorage(MokunDefaultsKey.projectFilesViewMode) private var viewModeRaw = MokunDefaultsKey.Default.projectFilesViewMode
    @AppStorage(MokunDefaultsKey.projectFilesGroupByChat) private var groupByChat = MokunDefaultsKey.Default.projectFilesGroupByChat
    @State var pendingDeletion: ProjectArtifactEntry?
    @State var pendingPurge: DeletedProjectFile?
    @State private var isDropTargeted = false

    private var viewMode: ProjectFilesViewMode { .stored(viewModeRaw) }

    var body: some View {
        @Bindable var store = store
        VStack(alignment: .leading, spacing: 16) {
            toolbar(query: $store.query)
            if !store.projectChips.isEmpty { LibraryProjectFilter(store: store) }
            if store.differingCopies > 0 {
                Text("\(store.differingCopies) older copies differ from their chat’s version and were left as they are.")
                    .font(MokunType.chrome(MokunType.caption))
                    .foregroundStyle(MokunTheme.inkMuted)
            }
            content
            footer
        }
        .overlay { if isDropTargeted { LibraryDropHighlight() } }
        .modifier(LibraryFileDrop(isEnabled: addsToProject != nil, isTargeted: $isDropTargeted, onDrop: add))
        .keptFileDeleteAlert($pendingDeletion, name: { $0.inspectorArtifact.keptEntryName }) { delete($0) }
        .deletedFilePurgeAlert($pendingPurge) { purge($0) }
    }

    /// One row: search, the filter chips, the view options and Add files; two rows when the column is narrow.
    private func toolbar(query: Binding<String>) -> some View {
        ViewThatFits(in: .horizontal) {
            HStack(spacing: 10) {
                searchField(query: query).frame(minWidth: 160, maxWidth: .infinity)
                LibraryFilterRow(store: store, showsAllCount: addsToProject == nil)
                viewOptions
                addButton
            }
            VStack(alignment: .leading, spacing: 10) {
                HStack(spacing: 10) {
                    searchField(query: query)
                    viewOptions
                    addButton
                }
                LibraryFilterRow(store: store, showsAllCount: addsToProject == nil)
            }
        }
    }

    private func searchField(query: Binding<String>) -> some View {
        HStack(spacing: 8) {
            MokunSymbolImage(name: "magnifyingglass", pointSize: MokunIconSize.inline, weight: .semibold)
                .foregroundStyle(MokunTheme.inkMuted)
            TextField("Search files and chats", text: query)
                .textFieldStyle(.plain)
                .font(MokunType.chrome(MokunType.body))
        }
        .mokunTextFieldChrome(height: MokunControlSize.secondaryButton)
    }

    /// Group by chat and list / grid: reachable, but not part of the everyday row.
    private var viewOptions: some View {
        MokunToolbarMenu(systemImage: "slider.horizontal.3", help: "View options") {
            Button { viewModeRaw = ProjectFilesViewMode.list.rawValue } label: {
                if viewMode == .list { Label("List", systemImage: "checkmark") } else { Text("List") }
            }
            Button { viewModeRaw = ProjectFilesViewMode.grid.rawValue } label: {
                if viewMode == .grid { Label("Grid", systemImage: "checkmark") } else { Text("Grid") }
            }
            if viewMode == .list {
                Button { groupByChat.toggle() } label: {
                    if groupByChat { Label("Group by chat", systemImage: "checkmark") } else { Text("Group by chat") }
                }
            }
        }
    }

    @ViewBuilder
    private var addButton: some View {
        if addsToProject != nil {
            Button { pickFiles() } label: { Label("Add files…", systemImage: "plus") }
                .buttonStyle(MokunSecondaryButtonStyle())
                .disabled(store.isAdding)
                .help("Copy files or folders into this project")
        }
    }

    /// The one rule of the list, and the way to the recently deleted files.
    @ViewBuilder
    private var footer: some View {
        if !store.showsDeleted, !store.entries.isEmpty {
            HStack(alignment: .firstTextBaseline, spacing: 12) {
                HStack(alignment: .firstTextBaseline, spacing: 6) {
                    MokunSymbolImage(name: "info.circle", pointSize: MokunIconSize.inline, weight: .medium)
                        .accessibilityHidden(true)
                    Text("A file a chat made is deleted together with that chat. “Save to project” moves it here, where it stays.")
                        .fixedSize(horizontal: false, vertical: true)
                }
                Spacer(minLength: 8)
                if !store.deleted.isEmpty {
                    Button { store.showsDeleted = true } label: {
                        Text("Recently deleted · \(store.deleted.count.formatted())")
                    }
                    .buttonStyle(.plain)
                    .foregroundStyle(MokunTheme.inkSecondary)
                }
            }
            .font(MokunType.chrome(MokunType.caption))
            .foregroundStyle(MokunTheme.inkMuted)
        } else if store.showsDeleted {
            Button { store.showsDeleted = false } label: { Label("Back to files", systemImage: "chevron.left") }
                .buttonStyle(MokunSecondaryButtonStyle(size: .compact))
        }
    }

    @ViewBuilder
    private var content: some View {
        let visible = store.visibleEntries
        let titles = LibraryCatalog.chatTitles(in: store.entries)
        if store.showsDeleted {
            LibraryDeletedList(
                files: store.deleted,
                chatTitles: titles,
                isBusy: store.pendingActionRef != nil,
                onRestore: { restore($0) },
                onPurge: { pendingPurge = $0 }
            )
        } else if store.isLoading && store.entries.isEmpty {
            MokunListSkeleton(rows: 4, rowHeight: 44)
        } else if let error = store.lastError, store.entries.isEmpty {
            MokunEmptyState(title: "Couldn’t load the files", message: .verbatim(error), systemImage: "exclamationmark.triangle", scale: .panel) {
                Button("Retry") { store.reload() }
                    .buttonStyle(MokunSecondaryButtonStyle())
            }
        } else if store.entries.isEmpty {
            MokunEmptyState(
                title: "Nothing here yet",
                message: "Files your chats create show up here.",
                systemImage: "books.vertical",
                scale: .panel
            )
        } else if visible.isEmpty {
            emptyMatch
        } else {
            VStack(alignment: .leading, spacing: 16) {
                if viewMode == .list {
                    LibraryFileList(
                        entries: visible,
                        groups: groupByChat ? LibraryGrouping.byChat(visible, titles: titles) : nil,
                    ) { entry in
                        LibraryFileRow(
                            entry: entry,
                            detail: LibraryCatalog.detailLine(
                                of: entry, titles: titles, projectName: store.scope == .all ? store.projectName(entry.projectId) : nil
                            ),
                            target: target(of: entry),
                            keepAction: keepAction(for: entry),
                            contextAction: contextAction(for: entry),
                            canvasAction: canvasAction(for: entry),
                            chatAction: chatAction(for: entry),
                            open: { open(entry) }
                        )
                    }
                } else {
                    grid(visible)
                }
                if store.listing?.truncated == true {
                    Text("Showing the newest files only.")
                        .font(MokunType.chrome(MokunType.caption))
                        .foregroundStyle(MokunTheme.inkMuted)
                }
            }
        }
    }

    @ViewBuilder
    private var emptyMatch: some View {
        if !store.query.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
            MokunEmptyState(title: "No matches", message: "No files match “\(store.query)”.", systemImage: "magnifyingglass", scale: .panel)
        } else if store.kind == .kept && store.category == nil {
            MokunEmptyState(
                title: "Nothing in the project yet",
                message: "Save a chat’s file to the project to make it available to every chat in it.",
                systemImage: FileSaveTarget.actionSymbol,
                scale: .panel
            )
        } else {
            MokunEmptyState(title: "No matches", message: "No files match these filters.", systemImage: "line.3.horizontal.decrease", scale: .panel)
        }
    }

    private func grid(_ entries: [ProjectArtifactEntry]) -> some View {
        LazyVGrid(columns: [GridItem(.adaptive(minimum: 160), spacing: 12, alignment: .top)], alignment: .leading, spacing: 12) {
            ForEach(entries) { entry in
                ArtifactTile(
                    artifact: entry.inspectorArtifact,
                    badge: nil,
                    keepAction: keepAction(for: entry),
                    contextAction: contextAction(for: entry),
                    caption: caption(for: entry),
                    designSessionId: entry.sessionId,
                    canvasAction: canvasAction(for: entry),
                    chatAction: chatAction(for: entry),
                    action: { open(entry) }
                )
            }
        }
    }

    /// Where it came from; across projects, the project too.
    private func caption(for entry: ProjectArtifactEntry) -> String {
        let label = LibraryCatalog.originText(of: entry, titles: LibraryCatalog.chatTitles(in: store.entries)) ?? entry.fileName
        guard store.scope == .all, let project = store.projectName(entry.projectId) else { return label }
        return "\(project) · \(label)"
    }
}
