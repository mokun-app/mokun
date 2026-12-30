import MokunGUIKit
import SwiftUI

/// A turn's changes in the shell's companion slot: a paper card beside the chat, so the answer stays in
/// view while its files are read. Opening another surface of the slot puts it away; its comments stay.
struct ChangesCompanionColumn: View {
    let shellLayout: MainShellLayout
    let height: CGFloat
    @Binding var width: Double
    @Environment(MokunAPIService.self) private var apiService
    @Environment(ChangesReviewStore.self) private var changes
    @Environment(WorkspaceEditorStore.self) private var editorStore
    @Environment(ChatCanvasStore.self) private var canvasStore
    @Environment(BrowserPaneStore.self) private var browserStore

    var body: some View {
        let split = shellLayout.companion
        let chat = apiService.displayedSessionId
        Group {
            if let review = changes.review(for: chat) {
                ChangesReviewPanel(review: review, chat: chat) { changes.close(in: chat) }
                    .id(review.id)
            }
        }
        .shellFloatingCard(.paper)
        .padding(.horizontal, ShellCardMetrics.inset)
        .padding(.top, ShellCardMetrics.top)
        .padding(.bottom, ShellCardMetrics.inset + ShellCardMetrics.backDepthInset)
        .shellCompanionColumn(
            width: split.companionLayoutWidth,
            height: height,
            isShown: split.showsCompanion,
            handle: split.presentation == .split
                ? ShellColumnResizeHandle(
                    width: $width,
                    minimum: ShellCompanion.changes.minimumWidth,
                    maximum: shellLayout.companionDragMaximum(for: .changes),
                    standard: ShellCompanion.changes.standardWidth,
                    growth: .leading,
                    accessibilityLabel: String(localized: "Resize changes")
                ) : nil
        )
        .onChange(of: editorStore.openRevision) { changes.close(in: chat) }
        .onChange(of: canvasStore.pinPath(for: chat)) { _, path in
            if path != nil { changes.close(in: chat) }
        }
        .onChange(of: [canvasStore.isOpen(for: chat), browserStore.isOpen(for: chat)]) { _, open in
            if open.contains(true) { changes.close(in: chat) }
        }
    }
}

/// Per-file review: Keep (implicit), Undo and Redo via checkpoint, Open in Editor, and comments on lines.
///
/// The whole-turn "Restore checkpoint" also rewinds the transcript, which is the
/// wrong tool when the agent got four files right and one wrong. Undo here
/// touches exactly one file and leaves the conversation alone.
struct ChangesReviewPanel: View {
    let review: ChangesReviewStore.Review
    let chat: String?
    let onClose: () -> Void
    @Bindable private var applyModel: DiffApplyViewModel
    @Environment(\.chatFontSize) private var fontSize
    @Environment(MokunAPIService.self) private var apiService
    @Environment(ChangesReviewStore.self) private var changes
    @AppStorage(MokunDefaultsKey.chatDiffPrefersSideBySide) private var prefersSideBySide = MokunDefaultsKey.Default.chatDiffPrefersSideBySide
    @State private var collapsed: Set<String> = []
    @State private var width: CGFloat = 0

    private static let inset: CGFloat = 12

    init(review: ChangesReviewStore.Review, chat: String?, onClose: @escaping () -> Void) {
        self.review = review
        self.chat = chat
        self.onClose = onClose
        applyModel = review.applyModel
    }

    private var summary: TurnFilesChangedSummary { review.summary }

    /// Two columns of a file's diff fit the panel (its own inset and the file card's off).
    private var sideBySideFits: Bool { width - 4 * Self.inset >= ToolDiffMetrics.sideBySideMinWidth }

    private var changedFiles: Binding<[String]?> {
        Binding(get: { applyModel.asksAbout?.changed }, set: { if $0 == nil { applyModel.asksAbout = nil } })
    }

    var body: some View {
        VStack(spacing: 0) {
            header
            if changes.showsEarlier(in: chat) { earlierNote }
            MokunDivider()
            ScrollViewReader { proxy in
                ScrollView {
                    LazyVStack(alignment: .leading, spacing: 8) {
                        status
                        ForEach(summary.files) { file in
                            FileReviewRow(
                                file: file, chat: chat, applyModel: applyModel,
                                isExpanded: expandedBinding(file.path)
                            )
                            .id(file.path)
                        }
                        let attributed = Set(summary.files.map(\.path))
                        ForEach(applyModel.diffPreviews.filter { !attributed.contains($0.path) }) { preview in
                            ToolDiffPreview(preview: preview, showsChromeHeader: true, showsLayoutToggle: false)
                        }
                    }
                    .padding(Self.inset)
                }
                .onAppear { if let focus = review.focus { proxy.scrollTo(focus, anchor: .top) } }
            }
        }
        .background(MokunTheme.windowBackground)
        .onGeometryChange(for: CGFloat.self) { $0.size.width } action: { width = $0 }
        .changedFilesAlert(files: changedFiles, offersKeep: false) { answer in
            guard let question = applyModel.asksAbout else { return }
            applyModel.put(question.move, file: question.file, onChanged: answer, apiService: apiService)
        }
        .task {
            applyModel.hydrateDiffsIfNeeded(apiService: apiService)
            await applyModel.loadUndoneFiles(apiService: apiService)
        }
        .onDisappear { applyModel.cancelPendingWork() }
    }

    private var header: some View {
        let standing = applyModel.visibleFiles(in: summary)
        return HStack(alignment: .center, spacing: 12) {
            VStack(alignment: .leading, spacing: 2) {
                Text("Changes")
                    .font(MokunType.chrome(MokunType.sectionTitle, weight: .semibold))
                    .foregroundStyle(MokunTheme.ink)
                HStack(spacing: 8) {
                    Text(DiffApplyPlane.headerTitle(
                        visibleCount: standing.count,
                        revertedCount: applyModel.revertedPaths.count
                    ))
                    .font(MokunType.chatCaption(fontSize))
                    .foregroundStyle(MokunTheme.inkMuted)
                    DiffStatBadges(
                        additions: standing.reduce(0) { $0 + $1.additions },
                        deletions: standing.reduce(0) { $0 + $1.deletions }
                    )
                }
            }
            Spacer(minLength: 8)
            if summary.files.count > 1 {
                MokunToolbarButton(
                    systemImage: collapsed.isEmpty ? "arrow.down.right.and.arrow.up.left" : "arrow.up.left.and.arrow.down.right",
                    help: collapsed.isEmpty ? LocalizedStringResource("Collapse all") : LocalizedStringResource("Expand all")
                ) {
                    withAnimation(MokunMotion.standard) {
                        collapsed = collapsed.isEmpty ? Set(summary.files.map(\.path)) : []
                    }
                }
            }
            if sideBySideFits {
                MokunToolbarButton(
                    systemImage: prefersSideBySide ? "rectangle.split.2x1" : "list.bullet",
                    help: prefersSideBySide ? LocalizedStringResource("Switch to inline diff") : LocalizedStringResource("Switch to side-by-side diff")
                ) {
                    prefersSideBySide.toggle()
                }
            }
            MokunToolbarButton(systemImage: "xmark", help: "Close", action: onClose)
        }
        .padding(16)
    }

    private var earlierNote: some View {
        HStack(spacing: 8) {
            Text("From an earlier answer")
                .foregroundStyle(MokunTheme.inkMuted)
            Button("Show the latest") { changes.showLatest(in: chat) }
                .buttonStyle(.plain)
                .foregroundStyle(MokunTheme.accent)
            Spacer(minLength: 0)
        }
        .font(MokunType.chatCaption(fontSize, weight: .medium))
        .padding(.horizontal, 16)
        .padding(.bottom, 12)
    }

    @ViewBuilder
    private var status: some View {
        if applyModel.hydrating && applyModel.diffPreviews.isEmpty {
            HStack(spacing: 8) {
                MokunSpinner()
                Text("Loading diffs…")
                    .font(MokunType.chatCaption(fontSize))
                    .foregroundStyle(MokunTheme.inkMuted)
            }
            .padding(.horizontal, 4)
        }
        if let failure = applyModel.failure {
            Text(failure)
                .font(MokunType.chatCaption(fontSize, weight: .medium))
                .foregroundStyle(MokunTheme.danger.opacity(MokunOpacity.nearSolid))
                .padding(.horizontal, 4)
        }
    }

    private func expandedBinding(_ path: String) -> Binding<Bool> {
        Binding(
            get: { !collapsed.contains(path) },
            set: { open in
                withAnimation(MokunMotion.standard) {
                    if open { collapsed.remove(path) } else { collapsed.insert(path) }
                }
            }
        )
    }
}

/// One collapsible file: header row with actions, diff built only while open.
private struct FileReviewRow: View {
    let file: TurnFilesChangedFile
    let chat: String?
    @Bindable var applyModel: DiffApplyViewModel
    @Binding var isExpanded: Bool
    @Environment(\.chatFontSize) private var fontSize
    @Environment(MokunAPIService.self) private var apiService
    @Environment(MokunAppState.self) private var appState
    @Environment(ChangesReviewStore.self) private var changes
    @Environment(WorkspaceEditorStore.self) private var editorStore

    private var isReverted: Bool { applyModel.revertedPaths.contains(file.path) }
    private var directory: String {
        let dir = (file.path as NSString).deletingLastPathComponent
        return dir.isEmpty ? "" : dir + "/"
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            HStack(spacing: 10) {
                Button { isExpanded.toggle() } label: {
                    HStack(spacing: 8) {
                        Image(systemName: "chevron.right")
                            .font(MokunType.glyph(MokunIconSize.control, weight: .semibold))
                            .foregroundStyle(MokunTheme.inkMuted)
                            .rotationEffect(.degrees(isExpanded ? 90 : 0))
                            .frame(width: 12)
                            .opacity(isReverted ? 0 : 1)
                            .accessibilityHidden(true)
                        Image(systemName: WorkspaceFileTreeBuilder.fileIcon(for: file.displayName))
                            .font(MokunType.glyph(MokunIconSize.control, weight: .semibold))
                            .foregroundStyle(FileKindTint.color(forFileName: file.displayName))
                            .frame(width: 18)
                            .accessibilityHidden(true)
                        title
                        Spacer(minLength: 8)
                    }
                    .contentShape(Rectangle())
                }
                .buttonStyle(.mokunFocusablePlain(cornerRadius: MokunRadius.row))
                // An undone file has no diff left to show, so it offers no expansion.
                .disabled(isReverted)
                .accessibilityLabel(file.path)
                .accessibilityValue(isExpanded ? String(localized: "Expanded") : String(localized: "Collapsed"))
                actions
            }
            .padding(12)

            if isExpanded && !isReverted {
                VStack(alignment: .leading, spacing: 8) {
                    ForEach(applyModel.previews(for: file.path)) { preview in
                        ToolDiffPreview(preview: preview, showsChromeHeader: false, showsLayoutToggle: false)
                    }
                }
                .environment(\.changeCommenting, ChangeCommenting(store: changes, chat: chat, path: file.path))
                .padding(.horizontal, 12)
                .padding(.bottom, 12)
                .transition(.opacity)
            }
        }
        .background(
            RoundedRectangle(cornerRadius: MokunRadius.panel, style: .continuous)
                .fill(MokunTheme.panelBackground.opacity(isReverted ? MokunOpacity.dimmed : MokunOpacity.nearSolid))
        )
        .overlay(
            RoundedRectangle(cornerRadius: MokunRadius.panel, style: .continuous)
                .stroke(MokunTheme.borderSoft.opacity(MokunOpacity.dimmed), lineWidth: 0.8)
        )
        .clipShape(RoundedRectangle(cornerRadius: MokunRadius.panel, style: .continuous))
    }

    private var title: some View {
        HStack(spacing: 6) {
            Text(file.displayName)
                .font(MokunType.chatCaption(fontSize, weight: .semibold))
                .foregroundStyle(isReverted ? MokunTheme.inkMuted : MokunTheme.ink)
                .strikethrough(isReverted, color: MokunTheme.inkMuted)
                .lineLimit(1)
            if !directory.isEmpty {
                Text(directory)
                    .font(MokunType.chatCaption(fontSize))
                    .foregroundStyle(MokunTheme.inkMuted)
                    .lineLimit(1)
                    .truncationMode(.head)
            }
        }
    }

    @ViewBuilder
    private var actions: some View {
        if isReverted {
            Text("Undone")
                .font(MokunType.chrome(MokunType.badge, weight: .semibold))
                .foregroundStyle(MokunTheme.inkMuted)
            moveButton(.redo, title: applyModel.pendingPath == file.path ? String(localized: "Redoing…") : String(localized: "Redo"))
                .foregroundStyle(MokunTheme.accent)
                .help("Put the undone change back.")
                .accessibilityLabel("Redo changes to \(file.displayName)")
        } else {
            DiffStatBadges(additions: file.additions, deletions: file.deletions)
            if appState.surfaceMode.capabilities.showsCodeTools { openButton }
            if applyModel.hasCheckpoint {
                moveButton(.undo, title: applyModel.pendingPath == file.path ? String(localized: "Undoing…") : String(localized: "Undo"))
                    .foregroundStyle(MokunTheme.danger.opacity(MokunOpacity.nearSolid))
                    .help("Restore this file to its state before the turn — the conversation stays.")
                    .accessibilityLabel("Undo changes to \(file.displayName)")
            }
        }
    }

    private func moveButton(_ move: ChangedFileMove, title: String) -> some View {
        Button(title) { applyModel.put(move, file: file, apiService: apiService) }
            .buttonStyle(.plain)
            .font(MokunType.chatCaption(fontSize, weight: .medium))
            .disabled(applyModel.pendingPath != nil)
    }

    private var openButton: some View {
        Button("Open") {
            _ = applyModel.openInEditor(
                filePath: file.path,
                workspaceRoot: apiService.scope?.workspaceRoot,
                editorStore: editorStore
            )
        }
        .buttonStyle(.plain)
        .font(MokunType.chatCaption(fontSize, weight: .medium))
        .foregroundStyle(MokunTheme.accent)
        .help("Open this file in the Mokun editor")
        .accessibilityLabel("Open \(file.displayName) in editor")
    }
}
