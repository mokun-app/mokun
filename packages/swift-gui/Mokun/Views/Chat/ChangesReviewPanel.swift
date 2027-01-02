import MokunGUIKit
import SwiftUI

/// The changes in the shell's companion slot: a paper card beside the chat, so the answer stays in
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
        ChangesPanel(chat: chat) { changes.close(in: chat) }
            .id(chat)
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

/// One place for changes: what the last answer did, everything not committed yet, and the branch's commits.
struct ChangesPanel: View {
    let chat: String?
    let onClose: () -> Void
    @Environment(\.chatFontSize) private var fontSize
    @Environment(MokunAPIService.self) private var apiService
    @Environment(MokunAppState.self) private var appState
    @Environment(ChangesReviewStore.self) private var changes
    @Environment(WorkspaceChangesModel.self) private var workspace
    @AppStorage(MokunDefaultsKey.chatDiffPrefersSideBySide) private var prefersSideBySide = MokunDefaultsKey.Default.chatDiffPrefersSideBySide
    @State private var collapsed: Set<String> = []
    @State private var width: CGFloat = 0

    static let inset: CGFloat = 12

    private var isCode: Bool { appState.surfaceMode.capabilities.showsCodeTools }
    private var scope: ChangesReviewStore.Scope { isCode ? changes.scope(for: chat) : .answer }
    private var review: ChangesReviewStore.Review? { changes.review(for: chat) }

    /// Two columns of a file's diff fit the panel (its own inset and the file card's off).
    private var sideBySideFits: Bool { width - 4 * Self.inset >= ToolDiffMetrics.sideBySideMinWidth }

    private var paths: [String] {
        switch scope {
        case .answer: review?.summary.files.map(\.path) ?? []
        case .uncommitted: workspace.files.map(\.path)
        case .commits: []
        }
    }

    var body: some View {
        VStack(spacing: 0) {
            header
            if scope == .answer, changes.showsEarlier(in: chat) { earlierNote }
            MokunDivider()
            switch scope {
            case .answer:
                if let review {
                    AnswerChanges(review: review, chat: chat, expanded: expandedBinding).id(review.id)
                } else {
                    MokunEmptyState(title: "No changes in this chat yet", systemImage: "checkmark.seal")
                        .frame(maxWidth: .infinity, maxHeight: .infinity)
                }
            case .uncommitted:
                UncommittedChanges(chat: chat, expanded: expandedBinding)
            case .commits:
                CommitHistoryView(git: apiService)
            }
        }
        .background(MokunTheme.windowBackground)
        .onGeometryChange(for: CGFloat.self) { $0.size.width } action: { width = $0 }
        .onChange(of: scope) { collapsed = [] }
    }

    private var header: some View {
        HStack(alignment: .center, spacing: 12) {
            VStack(alignment: .leading, spacing: 2) {
                Text("Changes")
                    .font(MokunType.chrome(MokunType.sectionTitle, weight: .semibold))
                    .foregroundStyle(MokunTheme.ink)
                    .fixedSize()
                // The switch keeps its place: a narrow column drops the count.
                ViewThatFits(in: .horizontal) {
                    counts
                    Color.clear.frame(width: 0, height: 0)
                }
            }
            Spacer(minLength: 8)
            if paths.count > 1 {
                MokunToolbarButton(
                    systemImage: collapsed.isEmpty ? "arrow.down.right.and.arrow.up.left" : "arrow.up.left.and.arrow.down.right",
                    help: collapsed.isEmpty ? LocalizedStringResource("Collapse all") : LocalizedStringResource("Expand all")
                ) {
                    withAnimation(MokunMotion.standard) { collapsed = collapsed.isEmpty ? Set(paths) : [] }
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
            if isCode { scopeSwitch }
            MokunToolbarButton(systemImage: "xmark", help: "Close", action: onClose)
        }
        .padding(16)
    }

    private var scopeSwitch: some View {
        MokunSegmentedControl(
            segments: [
                .init(value: .answer, title: "Last answer", help: "What the last answer changed"),
                .init(value: .uncommitted, title: "Uncommitted", help: "Everything not committed yet"),
                .init(value: .commits, title: "Commits", help: "The commits of this branch")
            ],
            selection: scope,
            accessibilityLabel: "Changes"
        ) { changes.show($0, in: chat) }
    }

    @ViewBuilder
    private var counts: some View {
        if scope == .uncommitted {
            if !workspace.files.isEmpty {
                countLine(
                    Text(DiffApplyPlane.headerTitle(visibleCount: workspace.files.count, revertedCount: 0)),
                    additions: workspace.insertions, deletions: workspace.deletions
                )
            }
        } else if scope == .answer, let review {
            let standing = review.applyModel.visibleFiles(in: review.summary)
            countLine(
                Text(DiffApplyPlane.headerTitle(
                    visibleCount: standing.count, revertedCount: review.summary.files.count - standing.count,
                    stashedCount: review.summary.files.count { review.applyModel.stashedPaths.contains($0.path) }
                )),
                additions: standing.reduce(0) { $0 + $1.additions },
                deletions: standing.reduce(0) { $0 + $1.deletions }
            )
        }
    }

    private func countLine(_ title: Text, additions: Int, deletions: Int) -> some View {
        HStack(spacing: 8) {
            title
                .lineLimit(1)
                .font(MokunType.chatCaption(fontSize))
                .foregroundStyle(MokunTheme.inkMuted)
            DiffStatBadges(additions: additions, deletions: deletions)
        }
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

/// Per-file review of one answer: Keep (implicit), Undo and Redo via checkpoint, Open in Editor, and comments on lines.
///
/// The whole-turn "Restore checkpoint" also rewinds the transcript, which is the
/// wrong tool when the agent got four files right and one wrong. Undo here
/// touches exactly one file and leaves the conversation alone.
private struct AnswerChanges: View {
    let review: ChangesReviewStore.Review
    let chat: String?
    let expanded: (String) -> Binding<Bool>
    @Bindable private var applyModel: DiffApplyViewModel
    /// The file to stand at while the diffs above it still load; the first own scroll lets go of it.
    @State private var anchor: String?
    @Environment(\.chatFontSize) private var fontSize
    @Environment(MokunAPIService.self) private var apiService

    init(review: ChangesReviewStore.Review, chat: String?, expanded: @escaping (String) -> Binding<Bool>) {
        self.review = review
        self.chat = chat
        self.expanded = expanded
        applyModel = review.applyModel
        _anchor = State(initialValue: review.focus)
    }

    private var changedFiles: Binding<[String]?> {
        Binding(get: { applyModel.asksAbout?.changed }, set: { if $0 == nil { applyModel.asksAbout = nil } })
    }

    var body: some View {
        ScrollViewReader { proxy in
            ScrollView {
                LazyVStack(alignment: .leading, spacing: 8) {
                    status
                    ForEach(review.summary.files) { file in
                        AnswerFileCard(file: file, chat: chat, applyModel: applyModel, isExpanded: expanded(file.path))
                            .id(file.path)
                    }
                    let attributed = Set(review.summary.files.map(\.path))
                    ForEach(applyModel.diffPreviews.filter { !attributed.contains($0.path) }) { preview in
                        ToolDiffPreview(preview: preview, showsChromeHeader: true, showsLayoutToggle: false)
                    }
                }
                .padding(ChangesPanel.inset)
            }
            .onAppear { if let anchor { proxy.scrollTo(anchor, anchor: .top) } }
            .onScrollGeometryChange(for: CGFloat.self, of: \.contentSize.height) { _, _ in
                if let anchor { proxy.scrollTo(anchor, anchor: .top) }
            }
            .onScrollPhaseChange { _, phase in if phase == .tracking || phase == .interacting { anchor = nil } }
        }
        .changedFilesAlert(files: changedFiles, offersKeep: false) { answer in
            guard let question = applyModel.asksAbout else { return }
            applyModel.put(question.move, file: question.file, onChanged: answer, apiService: apiService)
        }
        .task { applyModel.hydrateDiffsIfNeeded(of: review.summary.files, apiService: apiService) }
        .loadsUndoneFiles(applyModel)
        .onDisappear { applyModel.cancelPendingWork() }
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
        if let failure = applyModel.failure { ChangesFailure(text: failure) }
    }
}
