import MokunGUIKit
import SwiftUI

/// The branch's commits: a searchable list and, beside it or in a narrow column in its place, the commit
/// that is open. It shows what happened; nothing here rewrites it.
struct CommitHistoryView: View {
    @State private var model: CommitHistoryModel
    @State private var width: CGFloat = 0
    @State private var hasSearched = false
    @FocusState private var searchFocused: Bool
    @Environment(\.scenePhase) private var scenePhase

    /// List and commit side by side from here on; narrower, the diff would break every line.
    private static let splitMinimumWidth: CGFloat = 520

    init(git: any CommitHistoryReading) {
        _model = State(initialValue: CommitHistoryModel(git: git))
    }

    private var isSplit: Bool { width >= Self.splitMinimumWidth }
    private var open: HistoryCommit? { model.selected ?? (isSplit ? model.page?.commits.first : nil) }

    var body: some View {
        content
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            .onGeometryChange(for: CGFloat.self) { $0.size.width } action: { width = $0 }
            .task(id: model.query) {
                if hasSearched { try? await Task.sleep(for: CommitHistoryModel.searchDelay) }
                hasSearched = true
                guard !Task.isCancelled else { return }
                await model.reload()
            }
            .task(id: scenePhase) {
                while scenePhase == .active, !Task.isCancelled {
                    try? await Task.sleep(for: .seconds(WorkspaceGitStatusLoader.pollInterval))
                    guard !Task.isCancelled else { return }
                    await model.reload()
                }
            }
    }

    @ViewBuilder
    private var content: some View {
        if let page = model.page {
            if !page.repo {
                MokunEmptyState(title: "Not a git repository", systemImage: "exclamationmark.triangle")
            } else if page.commits.isEmpty, model.query.isEmpty {
                MokunEmptyState(title: "No commits yet", systemImage: "checkmark.seal")
            } else {
                HStack(spacing: 0) {
                    if isSplit || open == nil {
                        list.frame(width: isSplit ? (width * 5 / 13).rounded() : nil)
                    }
                    if isSplit { MokunDivider(axis: .vertical) }
                    if let open {
                        CommitDetailView(commit: open, model: model, onBack: isSplit ? nil : { model.selected = nil })
                            .id(open.id)
                    } else if isSplit {
                        Spacer(minLength: 0)
                    }
                }
            }
        } else if model.failed {
            PaneFailure(message: String(localized: "The commits could not be read.")) { Task { await model.reload() } }
        } else {
            InspectorLoadingState(text: String(localized: "Reading the commits…"))
        }
    }

    private var list: some View {
        VStack(spacing: 0) {
            ExplorerSearchField(
                filter: $model.query, prompt: "Search message, name or ID", isSearching: false,
                focus: $searchFocused, onSubmit: {}, onDownArrow: { false }
            )
            .padding(.top, 10)
            ScrollView {
                LazyVStack(alignment: .leading, spacing: 2) {
                    if model.groups.isEmpty {
                        Text("No commit matches").padding(8)
                    }
                    ForEach(model.groups) { group in
                        if let title = group.title {
                            Text(title)
                                .padding(.horizontal, 8)
                                .padding(.top, 8)
                                .accessibilityAddTraits(.isHeader)
                        }
                        ForEach(group.commits) { commit in
                            CommitRow(commit: commit, isOpen: commit.id == open?.id) { model.selected = commit }
                        }
                    }
                    if model.page?.more == true {
                        Button("Show more") { model.loadMore() }
                            .buttonStyle(MokunSecondaryButtonStyle(size: .compact))
                            .padding(8)
                    }
                }
                .font(MokunType.chrome(MokunType.caption, weight: .medium))
                .foregroundStyle(MokunTheme.inkMuted)
                .padding(.horizontal, 6)
                .padding(.bottom, 8)
            }
        }
    }
}

private struct CommitRow: View {
    let commit: HistoryCommit
    let isOpen: Bool
    let onOpen: () -> Void
    @State private var isHovering = false

    var body: some View {
        Button(action: onOpen) {
            VStack(alignment: .leading, spacing: 1) {
                Text(commit.title)
                    .font(MokunType.chrome(MokunType.bodySmall, weight: .semibold))
                    .foregroundStyle(MokunTheme.ink)
                Text(verbatim: "\(commit.author) · \(LibraryDates.relative(commit.time))")
                    .font(MokunType.chrome(MokunType.caption))
                    .foregroundStyle(MokunTheme.inkMuted)
            }
            .lineLimit(1)
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(8)
            .background(
                RoundedRectangle(cornerRadius: MokunRadius.row, style: .continuous)
                    .fill(isHovering || isOpen ? MokunTheme.panelMuted.opacity(MokunOpacity.strong) : Color.clear)
            )
            .contentShape(RoundedRectangle(cornerRadius: MokunRadius.row, style: .continuous))
        }
        .buttonStyle(.plain)
        .onHover { isHovering = $0 }
        .animation(MokunMotion.quick, value: isHovering)
        .help(commit.title)
        .accessibilityAddTraits(isOpen ? .isSelected : [])
    }
}

/// One commit: who made it when, what can be done with it, and its files with their lines.
private struct CommitDetailView: View {
    let commit: HistoryCommit
    let model: CommitHistoryModel
    /// Present where the commit stands in the list's place.
    let onBack: (() -> Void)?
    @State private var detail: HistoryDetail?
    @State private var previews: [String: ToolDiffPreviewData] = [:]
    @State private var failed = false
    @State private var collapsed: Set<String> = []
    @State private var copied = false
    @State private var asksToUndo = false

    var body: some View {
        ScrollView {
            LazyVStack(alignment: .leading, spacing: 8) {
                if let onBack {
                    Button("All commits", action: onBack)
                        .buttonStyle(MokunSecondaryButtonStyle(size: .compact))
                }
                heading
                actions
                if let refusal = model.refusal { ChangesFailure(text: refusal) }
                if failed { ChangesFailure(text: String(localized: "The commits could not be read.")) }
                ForEach(detail?.files ?? []) { file in card(file) }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(ChangesPanel.inset)
        }
        .task { await load() }
        .mokunAlert("Undo this commit?", action: .commitUndo, isPresented: $asksToUndo) {
            Button("Undo commit", role: .destructive) {
                asksToUndo = false
                Task { await model.undo(commit) }
            }
            Button("Cancel", role: .cancel) { asksToUndo = false }
        } message: {
            Text("A new commit takes back “\(commit.title)”. The commit itself stays in the history.")
        }
    }

    private func load() async {
        let answer = await model.detail(of: commit)
        guard !Task.isCancelled else { return }
        for file in answer?.files ?? [] {
            previews[file.path] = ToolDiffPreviewData.parse(toolName: file.path, text: "", structuredDiff: file.patch)
        }
        detail = answer
        failed = answer == nil
    }

    private var heading: some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(commit.title)
                .font(MokunType.chrome(MokunType.sectionTitle, weight: .semibold))
                .foregroundStyle(MokunTheme.ink)
                .accessibilityAddTraits(.isHeader)
            Text(verbatim: "\(commit.author) · \(LibraryDates.relative(commit.time)) · \(commit.shortId)")
                .font(MokunType.chrome(MokunType.caption))
                .foregroundStyle(MokunTheme.inkMuted)
                .help(Date(timeIntervalSince1970: commit.time / 1000).formatted(date: .long, time: .shortened))
            if let body = detail?.body, !body.isEmpty {
                Text(body)
                    .font(MokunType.chrome(MokunType.bodySmall))
                    .foregroundStyle(MokunTheme.inkSecondary)
                    .padding(.top, 4)
            }
        }
        .textSelection(.enabled)
        .fixedSize(horizontal: false, vertical: true)
    }

    private var actions: some View {
        FlowLayout(spacing: 8) {
            Button("Ask about this") { ask() }
                .disabled(detail == nil)
            Button(copied ? String(localized: "Copied") : String(localized: "Copy ID")) { copy() }
            Button("Undo in a new commit") { asksToUndo = true }
                .disabled(model.isUndoing)
        }
        .buttonStyle(MokunSecondaryButtonStyle(size: .compact))
    }

    private func card(_ file: HistoryFile) -> some View {
        ChangedFileCard(
            path: file.path, previews: previews[file.path].map { [$0] } ?? [], chat: nil,
            emptyNote: file.tooLarge == true ? "Too large to show here." : nil,
            isExpanded: Binding(
                get: { !collapsed.contains(file.path) },
                set: { if $0 { collapsed.remove(file.path) } else { collapsed.insert(file.path) } }
            )
        ) {
            DiffStatBadges(additions: file.insertions, deletions: file.deletions)
        }
    }

    /// Hands the commit to the composer; nothing is sent.
    private func ask() {
        guard let detail else { return }
        let label = String(localized: "Commit \(commit.shortId)")
        NotificationCenter.default.post(
            name: .mokunAttachDroppedContent, object: AttachmentImport(text: detail.about, label: label)
        )
        NotificationCenter.default.post(name: .mokunFocusChatComposer, object: nil)
    }

    private func copy() {
        NSPasteboard.general.clearContents()
        NSPasteboard.general.setString(commit.id, forType: .string)
        copied = true
        Task {
            try? await Task.sleep(for: .seconds(1.5))
            copied = false
        }
    }
}
