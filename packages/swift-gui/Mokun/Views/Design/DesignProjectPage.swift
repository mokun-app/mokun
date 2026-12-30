import AppKit
import UniformTypeIdentifiers
import SwiftUI

extension EnvironmentValues {
    /// The chat column belongs to an open design project (its empty state asks for context).
    @Entry var designProjectChat = false
}

/// Above the chat: the way back to all designs, then the open design's name; its menu switches
/// between the design's chats and starts a new one.
struct DesignProjectHeader: View {
    @Environment(DesignTabStore.self) private var store
    @Environment(ChatProjectStore.self) private var chatProjects
    @Environment(MokunAPIService.self) private var apiService
    @Environment(MokunAppState.self) private var appState
    @State private var sessions = SessionListViewModel()
    @State private var isMenuOpen = false

    private struct ListKey: Equatable {
        let connected: Bool
        let sessionId: String?
        let updates: Int
    }

    /// The runtime serves this design's folder, so its chats are this design's
    /// (during a switch it still serves the design left behind).
    private func serves(_ project: ChatProject) -> Bool {
        apiService.isConnected
            && DesignTabStore.isServing(workspaceRoot: apiService.scope?.workspaceRoot, projectRoot: project.rootPath)
    }

    var body: some View {
        if let project = store.openProject(in: chatProjects.projects) {
            MokunPaneHeader {
                Button { appState.navigationGuard.run { store.open(nil) } } label: {
                    HStack(spacing: 4) {
                        MokunSymbolImage(name: MokunAction.designBack.symbol, pointSize: MokunIconSize.inline, weight: .semibold)
                        Text("Designs")
                            .font(MokunType.chrome(MokunType.label, weight: .semibold))
                    }
                }
                .buttonStyle(MokunSecondaryButtonStyle(size: .medium))
                .help(MokunAction.designBack.text())
                .keyboardShortcut(MokunFixedShortcut.designBack.keyboardShortcut)
                Button { isMenuOpen.toggle() } label: {
                    HStack(spacing: 8) {
                        ProjectIconBadge(
                            iconId: PhosphorIcons.displayId(for: project),
                            colorId: project.color,
                            size: 24,
                            glyphSize: 12
                        )
                        Text(project.name)
                            .font(MokunType.chrome(MokunType.body, weight: .semibold))
                            .foregroundStyle(MokunTheme.ink)
                            .lineLimit(1)
                            .truncationMode(.tail)
                        MokunSymbolImage(name: "chevron.down", pointSize: MokunIconSize.chevron, weight: .bold)
                            .foregroundStyle(MokunTheme.inkMuted)
                    }
                    .padding(.horizontal, 6)
                    .frame(height: MokunControlSize.compactPill)
                    .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .help("\(project.name) — switch chat")
                .popover(isPresented: $isMenuOpen, arrowEdge: .bottom) { menu(project) }
            } actions: {
                MokunToolbarButton(
                    systemImage: "square.and.pencil",
                    help: .verbatim(serves(project) ? String(localized: "New chat in this design") : String(localized: "Opening this design…"))
                ) {
                    sessions.createSession(apiService: apiService, appState: appState)
                }
                .disabled(!serves(project))
            }
            // As tall as the preview bar beside it, so both rows share one centre line.
            .frame(height: ChatCanvasChromeMetrics.headerHeight)
            .task(id: ListKey(
                connected: apiService.isConnected,
                sessionId: apiService.displayedSessionId,
                updates: apiService.sessionListUpdateCount
            )) {
                guard apiService.isConnected else { return }
                await sessions.loadSessions(apiService: apiService, force: true)
            }
        }
    }

    private func menu(_ project: ChatProject) -> some View {
        let isServed = serves(project)
        let chats = isServed ? Array(sessions.sessions.filter { !$0.isArchived }.prefix(12)) : []
        return ComposerPopoverScaffold(title: String(localized: "Chats in \(project.name)"), width: 300) {
            VStack(alignment: .leading, spacing: 2) {
                if !isServed {
                    Text("Opening this design…")
                        .font(MokunType.chrome(MokunType.caption))
                        .foregroundStyle(MokunTheme.inkMuted)
                        .padding(8)
                }
                ForEach(chats) { chat in
                    ComposerPickerRow(
                        selected: chat.id == apiService.displayedSessionId,
                        icon: "bubble.left",
                        title: SessionListCatalog.displayTitle(for: chat),
                        subtitle: Self.updated(chat)
                    ) {
                        isMenuOpen = false
                        sessions.openSession(id: chat.id, apiService: apiService, appState: appState)
                    }
                }
                if isServed {
                    ComposerPickerRow(selected: false, icon: "plus", title: String(localized: "New chat")) {
                        isMenuOpen = false
                        sessions.createSession(apiService: apiService, appState: appState)
                    }
                }
                Divider().padding(.vertical, 4)
                ComposerPickerRow(selected: false, icon: "square.grid.2x2", title: String(localized: "All designs")) {
                    isMenuOpen = false
                    appState.navigationGuard.run { store.open(nil) }
                }
            }
        }
    }

    /// The runtime sends milliseconds since the epoch.
    private static func updated(_ chat: SessionSummary) -> String {
        Date(timeIntervalSince1970: chat.updatedAt / 1_000).formatted(.relative(presentation: .named))
    }
}

/// The empty chat of a design project. While the brief is on its way (this
/// client just created the design) or a run is active, the brief shows as
/// the first message; otherwise "Start with context" — its design
/// system, a Figma file (imported as its system), a screenshot for the
/// composer, or code the agent may read: a folder on this Mac, a GitHub
/// repository or a website (the project's read-only paths). Nothing is sent until the user writes.
struct DesignStartWithContext: View {
    @Environment(DesignTabStore.self) private var store
    @Environment(ChatProjectStore.self) private var chatProjects
    @Environment(MokunAPIService.self) private var apiService
    @State private var isSystemMenuOpen = false
    @State private var isGitHubOpen = false
    /// Asks before a picked codebase folder joins the document index.
    @State private var folderConfirm = FolderIndexConfirmationModel()

    var body: some View {
        if let brief = store.pendingBrief(for: store.openProjectId) {
            DesignBriefEcho(brief: brief)
        } else if apiService.currentState?.generating == true {
            EmptyView()
        } else if let project = store.openProject(in: chatProjects.projects) {
            VStack(spacing: 14) {
                VStack(spacing: 6) {
                    Text("Start with context")
                        .mokunText(.headline)
                        .foregroundStyle(MokunTheme.ink)
                    Text("Designs grounded in real context turn out better: your design system, a Figma file, a screenshot, or the code it should match.")
                        .font(MokunType.chrome(MokunType.caption))
                        .foregroundStyle(MokunTheme.inkSecondary)
                        .multilineTextAlignment(.center)
                        .fixedSize(horizontal: false, vertical: true)
                }
                VStack(spacing: 8) {
                    Button { isSystemMenuOpen.toggle() } label: {
                        DesignComposerChipLabel(value: systemLabel(project), systemImage: "swatchpalette", fillsWidth: true)
                    }
                    .buttonStyle(.plain)
                    .help("Choose the colors, type and components this design follows")
                    .popover(isPresented: $isSystemMenuOpen, arrowEdge: .trailing) {
                        DesignSystemSwitchPanel(project: project, projects: chatProjects, showsTemplates: false) {
                            isSystemMenuOpen = false
                        }
                        .environment(store)
                    }
                    Button { pickFigma(project) } label: {
                        DesignComposerChipLabel(value: String(localized: "Figma file"), systemImage: "square.on.circle", fillsWidth: true)
                    }
                    .buttonStyle(.plain)
                    .disabled(store.isImporting)
                    .help("Use a .fig file as this design's system — read on this Mac, never uploaded")
                    Button(action: attachScreenshot) {
                        DesignComposerChipLabel(value: String(localized: "Screenshot"), systemImage: "photo", fillsWidth: true)
                    }
                    .buttonStyle(.plain)
                    .help("Attach a screenshot to your next message")
                    Button { addCodebase(project) } label: {
                        DesignComposerChipLabel(value: String(localized: "Codebase"), systemImage: "folder", fillsWidth: true)
                    }
                    .buttonStyle(.plain)
                    .help("Let the agent read a code folder (read-only) so the design matches it")
                    Button { isGitHubOpen.toggle() } label: {
                        DesignComposerChipLabel(
                            value: store.isFetchingSource ? String(localized: "Reading the link…") : String(localized: "Link a repository or website"),
                            systemImage: "arrow.down.circle",
                            fillsWidth: true
                        )
                    }
                    .buttonStyle(.plain)
                    .disabled(store.isFetchingSource)
                    .help("Let the agent read a GitHub repository (fetched with your own git sign-in) or a website")
                    .popover(isPresented: $isGitHubOpen, arrowEdge: .trailing) {
                        DesignGitHubSourcePopover(project: project) { isGitHubOpen = false }
                            .environment(store)
                    }
                }
                .frame(maxWidth: 240)
                if let error = store.contextError, !isGitHubOpen {
                    Text(error)
                        .font(MokunType.chrome(MokunType.caption))
                        .foregroundStyle(MokunTheme.danger)
                        .multilineTextAlignment(.center)
                        .fixedSize(horizontal: false, vertical: true)
                }
                let folders = project.readOnlyPaths.filter(\.enabled)
                if !folders.isEmpty {
                    Text("Reads \(folders.map(\.label).joined(separator: ", "))")
                        .font(MokunType.chrome(MokunType.caption))
                        .foregroundStyle(MokunTheme.inkMuted)
                        .lineLimit(2)
                        .multilineTextAlignment(.center)
                        .help(folders.map(\.path).joined(separator: "\n"))
                }
            }
            .padding(.horizontal, 12)
            .frame(maxWidth: .infinity)
            .folderIndexConfirmation(folderConfirm)
        }
    }

    private func systemLabel(_ project: ChatProject) -> String {
        let current = DesignSystemSwitchPanel.current(in: store.pack, project.design)
        return current.map { String(localized: "Design system · \($0.title)") } ?? String(localized: "Design system")
    }

    private func pickFigma(_ project: ChatProject) {
        let panel = NSOpenPanel()
        panel.title = String(localized: "Use a Figma file")
        panel.message = String(localized: "In Figma, File › Save local copy… saves a .fig file.")
        panel.canChooseDirectories = false
        panel.allowsMultipleSelection = false
        panel.allowedContentTypes = UTType(filenameExtension: "fig").map { [$0] } ?? []
        panel.begin { response in
            guard response == .OK, let url = panel.url else { return }
            Task { await store.useFigmaFile(url, for: project, projects: chatProjects) }
        }
    }

    /// The screenshot joins the composer like a dropped file (the attachment plane admits it).
    private func attachScreenshot() {
        let panel = NSOpenPanel()
        panel.title = String(localized: "Attach a screenshot")
        panel.canChooseDirectories = false
        panel.canChooseFiles = true
        panel.allowsMultipleSelection = true
        panel.allowedContentTypes = [.image]
        panel.begin { response in
            guard response == .OK else { return }
            let imported = ChatAttachmentSupport.importFileURLs(panel.urls)
            guard !imported.isEmpty else { return }
            NotificationCenter.default.post(name: .mokunAttachDroppedContent, object: imported)
            NotificationCenter.default.post(name: .mokunFocusChatComposer, object: nil)
        }
    }

    private func addCodebase(_ project: ChatProject) {
        let panel = NSOpenPanel()
        panel.title = String(localized: "Add a codebase")
        panel.message = String(localized: "Mokun may read this folder while it designs. It never writes there.")
        panel.prompt = String(localized: "Add")
        panel.canChooseDirectories = true
        panel.canChooseFiles = false
        panel.allowsMultipleSelection = false
        panel.begin { response in
            guard response == .OK, let url = panel.url else { return }
            Task {
                guard await folderConfirm.confirm(path: url.standardizedFileURL.path, planner: apiService) else { return }
                await store.addCodebaseFolder(url, to: project, projects: chatProjects)
            }
        }
    }
}

/// "Link a repository or website": fetched or captured by the runtime into a folder the design may read.
struct DesignGitHubSourcePopover: View {
    let project: ChatProject
    let onDone: () -> Void

    @Environment(DesignTabStore.self) private var store
    @Environment(ChatProjectStore.self) private var chatProjects
    @State private var text = ""
    @FocusState private var focused: Bool

    var body: some View {
        let trimmed = text.trimmingCharacters(in: .whitespacesAndNewlines)
        ComposerPopoverScaffold(title: String(localized: "Link a repository or website"), width: 340) {
            VStack(alignment: .leading, spacing: 8) {
                HStack(spacing: 6) {
                    TextField("Repository or website", text: $text, prompt: Text(verbatim: "https://github.com/owner/repo"))
                        .mokunTextFieldChrome(height: MokunControlSize.secondaryButton)
                        .focused($focused)
                        .onSubmit(add)
                        .accessibilityLabel("Repository or website")
                    Button(store.isFetchingSource ? String(localized: "Fetching…") : String(localized: "Add"), action: add)
                        .buttonStyle(MokunPrimaryButtonStyle())
                        .disabled(trimmed.isEmpty || store.isFetchingSource)
                }
                if let error = store.contextError {
                    Text(error)
                        .font(MokunType.chrome(MokunType.caption))
                        .foregroundStyle(MokunTheme.danger)
                        .fixedSize(horizontal: false, vertical: true)
                }
                Text("A repository is fetched with your own git sign-in, a website is captured once. The agent reads it, never writes there.")
                    .font(MokunType.chrome(MokunType.caption))
                    .foregroundStyle(MokunTheme.inkMuted)
                    .fixedSize(horizontal: false, vertical: true)
            }
        }
        .mokunFocusOnAppear { focused = true }
    }

    private func add() {
        let link = text
        Task {
            if await store.addSourceLink(link, to: project, projects: chatProjects) { onDone() }
        }
    }
}

/// The brief as the chat's first message until the runtime has sent it:
/// the same user row the transcript draws, so nothing jumps when it arrives.
struct DesignBriefEcho: View {
    let brief: String

    var body: some View {
        let message = StoreMessage(
            id: "design-brief-echo",
            order: 1,
            role: .user,
            text: brief,
            reasoning: nil,
            createdAt: Date().timeIntervalSince1970,
            agentId: "main",
            toolName: nil,
            toolCallId: nil,
            toolCalls: nil,
            attachmentPaths: nil,
            documentAttachments: nil,
            isError: nil,
            checkpointRunId: nil,
            citations: nil,
            inlineWidget: nil
        )
        // Not a stored message yet: no Edit / Fork until the runtime has it.
        UserRow(
            presentation: UserMessagePresentation(message: message, footerTimestamp: ""),
            isGenerating: true
        )
            .frame(maxWidth: .infinity, alignment: .trailing)
            .accessibilityLabel("Your brief: \(brief)")
    }
}
