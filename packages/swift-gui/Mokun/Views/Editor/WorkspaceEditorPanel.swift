import AppKit
import SwiftUI

struct WorkspaceEditorPanel: View {
    @Environment(WorkspaceEditorStore.self) private var editorStore
    @Environment(WorkspaceExplorerStore.self) private var explorer
    @Environment(MokunAPIService.self) private var apiService
    @Environment(MokunAppState.self) private var appState

    @AppStorage(MokunDefaultsKey.workspaceEditorWrapLines) private var wrapLines = MokunDefaultsKey.Default.workspaceEditorWrapLines
    @State private var commands = WorkspaceEditorCommands()
    @State private var saveError: String?
    @State private var conflictTab: WorkspaceEditorTab?
    @State private var closeCandidate: WorkspaceEditorTab?
    @State private var reloadCandidate: WorkspaceEditorTab?
    @State private var goToLinePresented = false

    private var roots: [String] {
        apiService.scope.map { [$0.filesRoot, $0.workspaceRoot] } ?? []
    }

    var body: some View {
        VStack(spacing: 0) {
            topBar
            divider
            editorBody
        }
        // Fill comes from the paper card `EditorCompanionColumn` wraps it in.
        .background(shortcuts)
        // The store owns which workspace its tabs belong to; keep it pointed at
        // whatever the runtime is actually serving.
        .onAppear {
            editorStore.serve(roots)
            // A line asked for before this column was on screen raises no change here.
            applyPendingLineReveal()
            editorStore.refreshFromDisk()
        }
        .onChange(of: roots) { _, roots in
            editorStore.setActiveWorkspace(roots.first)
        }
        .onChange(of: apiService.workspace.filesRevision) { _, _ in
            editorStore.refreshFromDisk()
        }
        .onChange(of: editorStore.lineRevealSerial) { _, _ in applyPendingLineReveal() }
        .onChange(of: editorStore.activeTab?.isLoading) { _, _ in applyPendingLineReveal() }
        .task(id: saveError) {
            guard saveError != nil else { return }
            try? await Task.sleep(for: .seconds(6))
            if !Task.isCancelled { saveError = nil }
        }
        .mokunAlert(
            "Discard unsaved changes?", action: .editorDiscard,
            isPresented: Binding(
                get: { closeCandidate != nil },
                set: { if !$0 { closeCandidate = nil } }
            ),
            presenting: closeCandidate
        ) { tab in
            Button("Discard", role: .destructive) {
                editorStore.closeTab(tab.id)
                closeCandidate = nil
            }
            Button("Cancel", role: .cancel) { closeCandidate = nil }
        } message: { tab in
            Text("\(tab.fileName) has unsaved edits. Closing the tab throws them away.")
        }
        .mokunAlert(
            "File changed on disk", action: .editorConflict,
            isPresented: Binding(
                get: { conflictTab != nil },
                set: { if !$0 { conflictTab = nil } }
            ),
            presenting: conflictTab
        ) { tab in
            Button("Cancel", role: .cancel) { conflictTab = nil }
            Button("Reload from disk", role: .destructive) {
                editorStore.reloadFile(tab.id)
                conflictTab = nil
            }
            Button("Overwrite", role: .destructive) {
                conflictTab = nil
                performSave(tab, force: true)
            }
        } message: { tab in
            Text(
                "\(tab.fileName) was modified after you opened it — most likely by the "
                + "agent. Reload to see that version, or overwrite it with yours."
            )
        }
        .mokunAlert(
            "Discard unsaved changes?", action: .editorReload,
            isPresented: Binding(
                get: { reloadCandidate != nil },
                set: { if !$0 { reloadCandidate = nil } }
            ),
            presenting: reloadCandidate
        ) { tab in
            Button("Cancel", role: .cancel) { reloadCandidate = nil }
            Button("Reload from disk", role: .destructive) {
                editorStore.reloadFile(tab.id)
                reloadCandidate = nil
            }
        } message: { tab in
            Text("\(tab.fileName) has unsaved edits. Reloading replaces them with the file on disk.")
        }
    }

    // MARK: - Chrome

    /// Same height as the canvas header, so the editor card's divider lines
    /// up with the canvas / inspector dividers beside it.
    private var topBar: some View {
        HStack(spacing: 2) {
            EditorTabBar(tabs: editorStore.visibleTabs, activeTabId: editorStore.activeTabId, actions: tabActions)
            Spacer(minLength: 4)
            if let tab = editorStore.activeTab, tab.availableViewModes.count > 1 {
                MokunSegmentedControl(
                    segments: tab.availableViewModes.map {
                        .init(value: $0, systemImage: $0.systemImage, help: .verbatim($0.title))
                    },
                    selection: tab.viewMode
                ) { mode in
                    editorStore.setViewMode(mode, for: tab.id)
                }
                .padding(.trailing, 6)
            }
            moreMenu
            MokunToolbarSeparator()
            MokunToolbarButton(systemImage: "xmark", help: "Hide editor") {
                editorStore.isPanelVisible = false
            }
        }
        .padding(.trailing, 10)
        .frame(height: ChatCanvasChromeMetrics.headerHeight)
    }

    private var moreMenu: some View {
        MokunToolbarMenu(help: "Editor actions") {
            if let tab = editorStore.activeTab {
                Button("Save") { performSave(tab, force: false) }
                    .disabled(!tab.isDirty)
                Button("Reload from disk") { requestReload(tab) }
                    .disabled(tab.isLoading)
                Divider()
                Button("Find…") { commands.showFind() }.disabled(tab.kind != .text)
                Button("Find and replace…") { commands.showFind(replace: true) }.disabled(tab.kind != .text)
                Button("Go to line…") { presentGoToLine() }.disabled(tab.kind != .text)
                Button("Toggle line comment") { commands.toggleComment() }.disabled(tab.kind != .text)
                Toggle("Word wrap", isOn: $wrapLines)
                Divider()
                Button("Add to chat") { addSelectionToChat(tab.id) }
                    .disabled(tab.kind != .text || tab.selection.length == 0)
                Button("Show in the file list") { revealInExplorer(tab.relativePath) }
                Button("Reveal in Finder") {
                    guard let path = tab.absolutePath else { return }
                    NSWorkspace.shared.activateFileViewerSelecting([URL(fileURLWithPath: path)])
                }
                Button("Open in Default App") {
                    guard let path = tab.absolutePath else { return }
                    NSWorkspace.shared.open(URL(fileURLWithPath: path))
                }
                Divider()
            }
            Button("Close all tabs") { reportKept(editorStore.closeAllTabs()) }
        }
    }

    private var tabActions: EditorTabActions {
        EditorTabActions(
            select: { editorStore.selectTab($0.id) },
            pin: { editorStore.pinTab($0.id) },
            close: requestClose,
            closeOthers: { reportKept(editorStore.closeOtherTabs(than: $0.id)) },
            closeToTheRight: { reportKept(editorStore.closeTabsToTheRight(of: $0.id)) },
            closeSaved: { editorStore.closeSavedTabs() },
            closeAll: { reportKept(editorStore.closeAllTabs()) },
            revealInExplorer: { revealInExplorer($0.relativePath) }
        )
    }

    private var divider: some View { settingsDivider() }

    // MARK: - Body

    @ViewBuilder
    private var editorBody: some View {
        if let tab = editorStore.activeTab {
            VStack(spacing: 0) {
                HStack(spacing: 8) {
                    EditorBreadcrumb(relativePath: tab.relativePath, onRevealFolder: revealInExplorer)
                    if tab.isDirty {
                        Text("Unsaved")
                            .font(MokunType.chrome(MokunType.badge, weight: .semibold))
                            .foregroundStyle(MokunTheme.accent)
                            .padding(.horizontal, 6)
                            .padding(.vertical, 2)
                            .background(MokunTheme.accent.opacity(MokunOpacity.tint), in: Capsule())
                    }
                }
                .padding(.horizontal, 12)
                .frame(height: 32)
                .frame(maxWidth: .infinity, alignment: .leading)

                if tab.diskState != .inSync {
                    EditorDiskNotice(
                        tab: tab,
                        onReload: { editorStore.reloadFile(tab.id) },
                        onKeepMine: { editorStore.keepLocalVersion(of: tab.id) }
                    )
                }
                divider
                content(for: tab)
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
                if let saveError {
                    Text(saveError)
                        .font(MokunType.chrome(MokunType.caption, weight: .medium))
                        .foregroundStyle(MokunTheme.danger)
                        .padding(.horizontal, 12)
                        .padding(.vertical, 6)
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .background(MokunTheme.danger.opacity(MokunOpacity.hoverFill))
                }
                divider
                EditorStatusBar(
                    tab: tab, wrapLines: $wrapLines, goToLinePresented: $goToLinePresented,
                    onGoToLine: { commands.reveal($0...$0) }
                )
            }
        } else {
            MokunEmptyState(
                systemImage: "doc.text",
                title: "No file open",
                text: "Pick a file in the Explorer, or press ⌘P to go to a file."
            )
            .frame(maxWidth: .infinity, maxHeight: .infinity)
        }
    }

    @ViewBuilder
    private func content(for tab: WorkspaceEditorTab) -> some View {
        if tab.isLoading {
            InspectorLoadingState(text: String(localized: "Loading \(tab.fileName)…"))
                .frame(maxWidth: .infinity, maxHeight: .infinity)
        } else if tab.viewMode == .preview, tab.loadError == nil || tab.isBinary,
                  let renderer = tab.fileRenderer, let path = tab.absolutePath {
            EditorFilePreview(path: path, renderer: renderer, revision: tab.loadedModificationDate)
        } else if tab.kind == .binary || tab.kind == .tooLarge {
            EditorUnsupportedFileView(tab: tab)
        } else if tab.kind == .image {
            EditorImagePreview(path: tab.absolutePath, fileSize: tab.fileSize, revision: tab.loadedModificationDate)
        } else if let error = tab.loadError {
            MokunEmptyState(systemImage: "exclamationmark.triangle", title: "Could not open file", text: .verbatim(error))
                .frame(maxWidth: .infinity, maxHeight: .infinity)
        } else {
            switch tab.viewMode {
            case .code:
                codeEditor(for: tab)
            case .preview:
                preview(for: tab)
            case .split:
                HSplitView {
                    codeEditor(for: tab).frame(minWidth: 220)
                    preview(for: tab).frame(minWidth: 220)
                }
            }
        }
    }

    private func codeEditor(for tab: WorkspaceEditorTab) -> some View {
        WorkspaceCodeEditor(
            tabId: tab.id,
            text: Binding(
                get: { editorStore.tab(id: tab.id)?.content ?? "" },
                set: { editorStore.updateContent(for: tab.id, content: $0) }
            ),
            language: tab.language,
            indentation: tab.indentation,
            selection: tab.selection,
            wrapLines: wrapLines,
            openTabIds: Set(editorStore.tabs.map(\.id)),
            commands: commands,
            onSelectionChange: { editorStore.updateSelection(for: tab.id, selection: $0) },
            onAddToChat: { addSelectionToChat(tab.id) }
        )
    }

    private func addSelectionToChat(_ id: String) {
        guard let tab = editorStore.tab(id: id) else { return }
        ExplorerActions.mention(EditorTextCommands.mention(of: tab.selection, in: tab.content, path: tab.relativePath))
    }

    @ViewBuilder
    private func preview(for tab: WorkspaceEditorTab) -> some View {
        if (tab.relativePath as NSString).pathExtension.lowercased() == "svg" {
            EditorImagePreview(path: nil, svgSource: tab.content, fileSize: tab.fileSize)
        } else {
            EditorMarkdownPreview(content: tab.content)
        }
    }

    /// Hidden buttons carrying the editor's keyboard shortcuts.
    private var shortcuts: some View {
        Group {
            Button("") { if let tab = editorStore.activeTab { performSave(tab, force: false) } }
                .keyboardShortcut(MokunFixedShortcut.editorSave.keyboardShortcut)
            // With a file open the key closes that file, and the window only once none is left.
            Button("") { if let tab = editorStore.activeTab { requestClose(tab) } }
                .keyboardShortcut(MokunFixedShortcut.closeWindow.keyboardShortcut)
                .disabled(editorStore.activeTab == nil)
            Button("") { presentGoToLine() }
                .keyboardShortcut(MokunFixedShortcut.editorGoToLine.keyboardShortcut)
            Button("") { editorStore.selectAdjacentTab(offset: 1) }
                .keyboardShortcut(MokunFixedShortcut.editorNextTab.keyboardShortcut)
            Button("") { editorStore.selectAdjacentTab(offset: -1) }
                .keyboardShortcut(MokunFixedShortcut.editorPreviousTab.keyboardShortcut)
            Button("") { editorStore.selectAdjacentTab(offset: 1) }
                .keyboardShortcut(MokunFixedShortcut.editorNextTabBrackets.keyboardShortcut)
            Button("") { editorStore.selectAdjacentTab(offset: -1) }
                .keyboardShortcut(MokunFixedShortcut.editorPreviousTabBrackets.keyboardShortcut)
        }
        .mokunShortcutCarrier()
    }

    // MARK: - Actions

    private func requestClose(_ tab: WorkspaceEditorTab) {
        if tab.isDirty {
            closeCandidate = tab
        } else {
            editorStore.closeTab(tab.id)
        }
    }

    private func reportKept(_ kept: Int) {
        guard kept > 0 else { return }
        appState.showToast(String(localized: "Kept \(kept) tabs with unsaved changes open"), isError: false)
    }

    private func revealInExplorer(_ path: String) {
        NotificationCenter.default.post(name: .mokunShowExplorer, object: nil)
        explorer.reveal(path)
    }

    private func presentGoToLine() {
        guard editorStore.activeTab?.kind == .text else { return }
        goToLinePresented = true
    }

    private func applyPendingLineReveal() {
        guard let tab = editorStore.activeTab, !tab.isLoading,
              let lines = editorStore.consumeLineReveal(for: tab.id) else { return }
        if tab.viewMode == .preview { editorStore.setViewMode(.code, for: tab.id) }
        commands.reveal(lines, in: tab.id)
    }

    private func requestReload(_ tab: WorkspaceEditorTab) {
        if tab.isDirty {
            reloadCandidate = tab
        } else {
            editorStore.reloadFile(tab.id)
        }
    }

    private func performSave(_ tab: WorkspaceEditorTab, force: Bool) {
        guard tab.kind == .text else { return }
        Task {
            do {
                try await editorStore.saveFile(tabId: tab.id, force: force)
                saveError = nil
            } catch is WorkspaceEditorConflict {
                // Let the user choose instead of silently clobbering the agent's write.
                conflictTab = tab
            } catch {
                saveError = error.localizedDescription
            }
        }
    }
}

extension Notification.Name {
    /// Ask the inspector to show its Folder tab (reveal-in-explorer).
    static let mokunShowExplorer = Notification.Name("mokunShowExplorer")
}
