import AppKit
import MokunGUIKit
import QuickLook
import SwiftUI

/// Claude-style inline presentation of files an assistant turn just created.
/// Files the Canvas renders (`CanvasRenderer`) Open in its column; other files
/// Open in the default app. A chat page the runtime lists export formats for
/// offers Share (the Canvas's menu: "Save as file", then "Keep working in
/// Mokun" with Open in Design) in place of Download.
struct ChatCreatedFileCards: View {
    let files: [ChatCreatedFile]

    var body: some View {
        if files.isEmpty {
            EmptyView()
        } else {
            VStack(spacing: 8) {
                ForEach(files) { file in
                    if file.isSkill {
                        ChatSkillCard(file: file)
                    } else {
                        ChatArtifactCard(file: file)
                    }
                }
            }
            .padding(.top, 4)
        }
    }
}

// MARK: - Shared card chrome

/// Card actions stay on one line: the labeled row when its labels fit beside
/// a readable name, else secondary buttons go icon-only and the name
/// truncates — never a wrapped label (the chat counterpart of
/// `InspectorActionRow`).
private struct ChatFileCardShell<Trailing: View>: View {
    let iconName: String
    let title: String
    let subtitle: String
    /// The file is kept in the project: a chip beside the kind.
    var isKept = false
    var savedTitle = FileSaveTarget.project.stateTitle
    @ViewBuilder var trailing: (_ compact: Bool) -> Trailing

    /// Name width the labeled row must leave before it is chosen.
    private static var readableTitleWidth: CGFloat { 140 }
    /// The same for the icon-only row; narrower than this the actions move beneath the title.
    private static var compactTitleWidth: CGFloat { 96 }

    var body: some View {
        ViewThatFits(in: .horizontal) {
            row(compact: false)
            row(compact: true)
            stacked
        }
        .padding(10)
        .background(
            RoundedRectangle(cornerRadius: MokunRadius.popover, style: .continuous)
                .fill(MokunTheme.panelBackground.opacity(MokunOpacity.nearSolid))
                .overlay(
                    RoundedRectangle(cornerRadius: MokunRadius.popover, style: .continuous)
                        .stroke(MokunTheme.borderSoft.opacity(MokunOpacity.nearSolid), lineWidth: 1)
                )
        )
    }

    private func row(compact: Bool) -> some View {
        HStack(spacing: 12) {
            iconTile
            titleBlock
                .frame(idealWidth: compact ? Self.compactTitleWidth : Self.readableTitleWidth, alignment: .leading)
            Spacer(minLength: 8)
            HStack(spacing: 6) { trailing(compact) }
        }
    }

    /// A column too narrow for the compact row: the title keeps the full width, the actions sit beneath it.
    private var stacked: some View {
        VStack(alignment: .leading, spacing: 8) {
            HStack(spacing: 12) {
                iconTile
                titleBlock
                Spacer(minLength: 0)
            }
            HStack(spacing: 6) { trailing(true) }
        }
    }

    private var iconTile: some View {
        ZStack {
            RoundedRectangle(cornerRadius: MokunRadius.tile, style: .continuous)
                .fill(MokunTheme.accent.opacity(MokunOpacity.tint))
            Image(systemName: iconName)
                .font(MokunType.glyph(MokunIconSize.toolbar, weight: .semibold))
                .foregroundStyle(MokunTheme.accent)
                .accessibilityHidden(true)
        }
        .frame(width: 40, height: 40)
    }

    private var titleBlock: some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(title)
                .font(MokunTheme.chromeFont(MokunType.body, weight: .semibold))
                .foregroundStyle(MokunTheme.ink)
                .lineLimit(1)
                .truncationMode(.middle)
            HStack(spacing: 6) {
                Text(subtitle)
                    .font(MokunTheme.chromeFont(MokunType.caption, weight: .medium))
                    .foregroundStyle(MokunTheme.inkMuted)
                    .lineLimit(1)
                if isKept {
                    MokunChip(size: .compact) { Text(verbatim: savedTitle) }
                }
            }
        }
    }
}

private struct ChatCardButton: View {
    let title: String
    let systemImage: String
    var prominent: Bool = false
    /// Set by `ChatFileCardShell` when the labeled row does not fit; the
    /// prominent primary action keeps its label.
    var compact = false
    let action: () -> Void

    private var iconOnly: Bool { compact && !prominent }

    var body: some View {
        Button(action: action) {
            HStack(spacing: 6) {
                MokunSymbolImage(name: systemImage, pointSize: MokunIconSize.tiny, weight: .semibold)
                if !iconOnly {
                    Text(title)
                        .font(MokunTheme.chromeFont(MokunType.caption, weight: .semibold))
                        .lineLimit(1)
                        .fixedSize()
                }
            }
            .foregroundStyle(prominent ? MokunTheme.onAccent : MokunTheme.inkSecondary)
            .padding(.horizontal, iconOnly ? 0 : 11)
            .frame(width: iconOnly ? 28 : nil, height: 28)
            .background(
                Capsule()
                    .fill(prominent ? MokunTheme.accentFill : MokunTheme.panelMuted.opacity(MokunOpacity.strong))
                    .overlay(
                        Capsule()
                            .stroke(
                                prominent ? Color.clear : MokunTheme.borderSoft.opacity(MokunOpacity.strong),
                                lineWidth: 1
                            )
                    )
            )
        }
        .buttonStyle(.plain)
        .fixedSize()
        .help(title)
        .accessibilityLabel(title)
    }
}

// MARK: - Artifact card

private struct ChatArtifactCard: View {
    let file: ChatCreatedFile
    @Environment(MokunAppState.self) private var appState
    @Environment(MokunAPIService.self) private var apiService
    @Environment(ChatCanvasStore.self) private var canvasStore
    @Environment(\.chatSessionFacts) private var session
    @Environment(ChatProjectStore.self) private var chatProjects
    @AppStorage(MokunDefaultsKey.rightInspectorSelectedTab) private var inspectorTabRaw = MokunDefaultsKey.Default.rightInspectorSelectedTab
    @State private var quickLookURL: URL?
    @Environment(DesignTabStore.self) private var designStore: DesignTabStore?
    @Environment(ChatFilesStore.self) private var chatFiles: ChatFilesStore?
    @State private var revisions = ChatPageRevisionStore()
    @State private var exporter = ChatCanvasExporter()
    @State private var isShareOpen = false

    /// The runtime's own ref form of the page (`ChatFileRoots`); a file outside the chat's folders has none.
    private var chatRef: String? {
        guard file.isHTMLPage else { return nil }
        return ChatFileRoots(projectRoot: session.workspaceRoot, sessionId: apiService.displayedSessionId)
            .ref(forAbsolutePath: file.path)
    }

    /// The chat's ref of the page, when the runtime says it can go to Design: a page by the previews' listing,
    /// a PowerPoint file by the file listing (`listChatFiles` `canOpenInDesign`), which has no preview page.
    private var designRef: String? {
        if file.isPresentation {
            return chatFiles?.catalog(for: apiService.currentState).canvasFiles
                .first { $0.path == file.path && $0.canOpenInDesign }?.ref
        }
        guard let ref = chatRef else { return nil }
        return revisions.canOpenInDesign(sessionId: apiService.displayedSessionId, ref: ref) ? ref : nil
    }

    /// The file in the chat's catalog: its ref says whether it sits in the chat or is kept in the project.
    private var catalogEntry: InspectorArtifact? {
        chatFiles?.catalog(for: apiService).all.first { $0.path == file.path }
    }

    /// The chat made it and it is still in the chat: Keep is offered.
    private var canKeep: Bool { !isInUserFolder && catalogEntry?.canKeep == true }

    /// The page and its formats once the runtime's listing has named them; nil: a plain Download.
    private var share: (target: DesignActionTarget, formats: [DesignExportFormat])? {
        guard !isInUserFolder, let sessionId = apiService.displayedSessionId, let ref = chatRef,
              let formats = revisions.exports(sessionId: sessionId, ref: ref), !formats.isEmpty else { return nil }
        return (DesignActionTarget(sessionId: sessionId, ref: ref), formats)
    }

    /// Written into the user's working folder (not the Mokun chat store): the file
    /// already lives where the user keeps it — reveal it instead of downloading a copy.
    private var isInUserFolder: Bool {
        let root = session.workspaceRoot
        guard !root.isEmpty else { return false }
        let standardizedRoot = ChatDeliverablePolicy.standardizedAbsolutePath(root)
        return !ChatDeliverablePolicy.standardizedAbsolutePath(file.path).hasPrefix(standardizedRoot + "/")
    }

    var body: some View {
        ChatFileCardShell(
            iconName: file.iconName,
            title: file.displayName,
            subtitle: isInUserFolder ? "\(file.kindLabel) · \(file.url.deletingLastPathComponent().lastPathComponent)" : file.kindLabel,
            isKept: catalogEntry?.isKept == true,
            savedTitle: saveTarget.stateTitle
        ) { compact in
            if isInUserFolder {
                ChatCardButton(title: String(localized: "Show in Finder"), systemImage: "folder", compact: compact) {
                    NSWorkspace.shared.activateFileViewerSelecting([file.url])
                }
            } else if let share {
                ChatCardButton(title: MokunAction.designShare.text(), systemImage: MokunAction.designShare.symbol, compact: compact) {
                    isShareOpen.toggle()
                }
                .popover(isPresented: $isShareOpen, arrowEdge: .bottom) { sharePanel(share) }
            } else {
                ChatCardButton(title: String(localized: "Download"), systemImage: "square.and.arrow.down", compact: compact) {
                    ChatCreatedFileActions.download(file, appState: appState)
                }
            }
            if canKeep, let artifact = catalogEntry {
                ChatCardButton(title: saveTarget.actionTitle, systemImage: "tray.and.arrow.down", compact: compact) {
                    keep(artifact)
                }
            }
            if !opensInCanvas {
                ChatCardButton(title: String(localized: "Preview"), systemImage: "eye", compact: compact) {
                    quickLookURL = file.url
                }
            }
            if file.isHTMLPage {
                ChatCardButton(title: String(localized: "Browser"), systemImage: "safari", compact: compact) {
                    // The runtime's own ref form (`ChatFileRoots`); a file outside the chat's folders has none.
                    let ref = ChatFileRoots(projectRoot: session.workspaceRoot, sessionId: apiService.displayedSessionId)
                        .ref(forAbsolutePath: file.path)
                    ArtifactWindowManager.openInBrowser(pagePath: file.path, ref: ref, api: apiService) {
                        // The policy-carrying copy, never the raw file: a `file://` page has no CSP headers.
                        let page = InspectorArtifact(id: file.path, path: file.path, source: file.kindLabel, origin: .generated)
                        if !NSWorkspace.shared.open(ArtifactWindowManager.browserTarget(for: page)) {
                            appState.showToast(String(localized: "Couldn't open \(file.displayName)"), isError: true)
                        }
                    }
                }
            }
            if share == nil, let ref = designRef, let sessionId = apiService.displayedSessionId {
                ChatCardButton(title: MokunAction.designOpen.text(), systemImage: MokunAction.designOpen.symbol, compact: compact) {
                    designStore?.openInDesignRequest = OpenInDesignRequest(
                        name: file.displayName, source: .chatPage(sessionId: sessionId, ref: ref))
                }
            }
            ChatCardButton(title: String(localized: "Open"), systemImage: openIcon, prominent: true) {
                if opensInCanvas {
                    // Whatever the Canvas renders (skill output included) opens there.
                    canvasStore.open(path: file.path, sessionId: apiService.displayedSessionId)
                } else {
                    ChatCreatedFileActions.openWithDefaultApp(file, appState: appState) {
                        revealInInspector()
                    }
                }
            }
        }
        .quickLookPreview($quickLookURL)
        .task(id: apiService.displayedSessionId) {
            if file.isHTMLPage { await revisions.refresh(sessionId: apiService.displayedSessionId, using: apiService) }
        }
        .onAppear { exporter.shown = share?.target }
        .onChange(of: share?.target) { _, target in exporter.shown = target }
        .onChange(of: exporter.notice?.text) { _, text in
            guard let text else { return }
            appState.showToast(text, isError: false)
            exporter.dismissNotice()
        }
        .onChange(of: exporter.error) { _, error in
            guard let error else { return }
            appState.showToast(error, isError: true)
            exporter.dismissError()
        }
    }

    private var saveTarget: FileSaveTarget { FileSaveTarget(project: chatProjects.activeProject) }

    private func keep(_ artifact: InspectorArtifact) {
        let sessionId = apiService.displayedSessionId
        Task {
            if let error = await chatFiles?.keep(artifact, sessionId: sessionId) {
                appState.showToast(error, isError: true)
            } else {
                appState.showToast(saveTarget.savedToast, isError: false)
            }
        }
    }

    /// The Canvas's Share menu for this page: its formats, then Open in Design.
    private func sharePanel(_ share: (target: DesignActionTarget, formats: [DesignExportFormat])) -> some View {
        ComposerPopoverScaffold(title: String(localized: "Share \(file.displayName)"), width: 300) {
            VStack(alignment: .leading, spacing: 2) {
                DesignShareGroupHeader("Save as file")
                DesignExportRows(
                    formats: share.formats,
                    recordingDuration: $exporter.recordingDuration,
                    isDisabled: exporter.isExporting,
                    lock: nil
                ) { format in
                    isShareOpen = false
                    exporter.export(format, of: share.target, device: canvasStore.device(for: share.target.sessionId), using: apiService)
                }
                if let ref = designRef {
                    MokunDivider().padding(.vertical, 4)
                    DesignShareGroupHeader("Keep working in Mokun")
                    ComposerPickerRow(selected: false, icon: MokunAction.designOpen.symbol, title: MokunAction.designOpen.text()) {
                        isShareOpen = false
                        designStore?.openInDesignRequest = OpenInDesignRequest(
                            name: file.displayName, source: .chatPage(sessionId: share.target.sessionId, ref: ref))
                    }
                }
            }
        }
    }

    private var opensInCanvas: Bool { CanvasRenderer.canOpen(path: file.path) }

    private var openIcon: String {
        opensInCanvas ? "macwindow" : "arrow.up.right.square"
    }

    /// Fallback when no app opens the file: select it in the chat's file list.
    private func revealInInspector() {
        // An open Folder tab shows a file of its folder in place; any other tab moves to the surface's default slot.
        let inOpenFolderTab = InspectorTab.stored(inspectorTabRaw) == .folder
            && apiService.scope?.workingFolder.flatMap { ExplorerTreeModel.relativePath(of: file.path, under: $0) } != nil
        if !inOpenFolderTab {
            inspectorTabRaw = InspectorTab.defaultTab(for: appState.surfaceMode).rawValue
        }
        NotificationCenter.default.post(
            name: .mokunRevealChatDeliverable,
            object: nil,
            userInfo: ["path": file.path]
        )
    }
}

// MARK: - Skill card

private struct ChatSkillCard: View {
    let file: ChatCreatedFile
    @Environment(MokunAPIService.self) private var apiService
    @Environment(MokunAppState.self) private var appState
    @Environment(ChatProjectStore.self) private var chatProjects
    @State private var isInstalling = false

    var body: some View {
        ChatFileCardShell(
            iconName: MokunSymbol.skill,
            title: skillTitle,
            subtitle: String(localized: "Skill")
        ) { compact in
            ChatCardButton(title: String(localized: "Download"), systemImage: "square.and.arrow.down", compact: compact) {
                ChatCreatedFileActions.download(file, appState: appState)
            }
            MokunMenuButton {
                Button {
                    install(scope: "global")
                } label: {
                    Label("All chats", systemImage: "globe")
                }
                Button {
                    install(scope: "project")
                } label: {
                    Label(projectScopeLabel, systemImage: "folder")
                }
            } label: {
                HStack(spacing: 6) {
                    Image(systemName: isInstalling ? "hourglass" : "plus.circle")
                        .font(MokunType.glyph(MokunIconSize.inline, weight: .semibold))
                        .accessibilityHidden(true)
                    Text("Add to Mokun")
                        .font(MokunTheme.chromeFont(MokunType.caption, weight: .semibold))
                }
                .foregroundStyle(MokunTheme.onAccent)
                .padding(.horizontal, 12)
                .frame(height: 32)
                .background(MokunAccentFill(shape: Capsule()))
            }
            .fixedSize()
            .disabled(isInstalling)
        }
    }

    private var skillTitle: String {
        let parent = file.url.deletingLastPathComponent().lastPathComponent
        if file.url.lastPathComponent.lowercased() == "skill.md", !parent.isEmpty {
            return parent
        }
        return file.displayName
    }

    private var projectScopeLabel: String {
        if let name = chatProjects.activeProject?.name, !name.isEmpty {
            return String(localized: "This project (\(name))")
        }
        return String(localized: "This project")
    }

    private func install(scope: String) {
        guard !isInstalling else { return }
        isInstalling = true
        Task {
            do {
                let result = try await apiService.installSkill(at: file.skillInstallPath, scope: scope)
                await MainActor.run {
                    isInstalling = false
                    if !result.success {
                        appState.showToast(String(localized: "Couldn't add skill — \(result.error ?? String(localized: "unknown error"))"), isError: true)
                    }
                }
            } catch {
                await MainActor.run {
                    isInstalling = false
                    appState.showToast(String(localized: "Couldn't add skill — \(error.localizedDescription)"), isError: true)
                }
            }
        }
    }
}

// MARK: - Shared actions

enum ChatCreatedFileActions {
    @MainActor
    static func download(_ file: ChatCreatedFile, appState: MokunAppState) {
        let isDirectory = (try? file.url.resourceValues(forKeys: [.isDirectoryKey]))?.isDirectory ?? false
        let panel = NSSavePanel()
        panel.nameFieldStringValue = isDirectory ? file.url.lastPathComponent : file.displayName
        panel.canCreateDirectories = true
        panel.title = String(localized: "Save \(file.displayName)")
        guard panel.runModal() == .OK, let destination = panel.url else { return }
        do {
            if FileManager.default.fileExists(atPath: destination.path) {
                try FileManager.default.removeItem(at: destination)
            }
            try FileManager.default.copyItem(at: file.url, to: destination)
        } catch {
            appState.showToast(String(localized: "Couldn't save — \(error.localizedDescription)"), isError: true)
        }
    }

    /// Open with the macOS default app (browser for HTML, Preview for images, etc.)
    /// and reveal the file in the chat inspector.
    @MainActor
    static func openWithDefaultApp(
        _ file: ChatCreatedFile,
        appState: MokunAppState,
        revealInInspector: () -> Void
    ) {
        revealInInspector()
        if !NSWorkspace.shared.open(file.url) {
            appState.showToast(String(localized: "Couldn't open \(file.displayName)"), isError: true)
        }
    }
}

extension Notification.Name {
    static let mokunRevealChatDeliverable = Notification.Name("mokunRevealChatDeliverable")
    static let mokunPinCanvasArtifact = Notification.Name("mokunPinCanvasArtifact")
}
