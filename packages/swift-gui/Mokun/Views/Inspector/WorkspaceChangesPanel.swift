import Combine
import SwiftUI

/// The uncommitted files beside the chat (Code only). The list navigates: a click shows the file in the
/// changes column (`ChangesCompanionColumn`).
struct WorkspaceChangesPanel: View {
    let workspaceRoot: String?
    @Environment(MokunAPIService.self) private var apiService
    @Environment(WorkspaceChangesModel.self) private var model
    @Environment(ChangesReviewStore.self) private var changes

    var body: some View {
        let chat = apiService.displayedSessionId
        VStack(spacing: 0) {
            WorkspaceChangesHeader { changes.openCommits(in: chat) }
            MokunDivider(strength: .section)
            WorkspaceChangesContent {
                ScrollView {
                    LazyVStack(spacing: 2) {
                        ForEach(model.files) { file in
                            DiffFileRow(file: file, isSelected: changes.shownUncommitted(in: chat)?.path == file.path) {
                                changes.openUncommitted(at: file.path, in: chat)
                            }
                        }
                    }
                    .padding(.horizontal, 6)
                    .padding(.vertical, 8)
                }
            }
        }
        .followsWorkspaceChanges(workspaceRoot)
    }
}

/// The project home's Changes tab: the same files, each unfolding its diff in place.
struct WorkspaceChangesHomeTab: View {
    let workspaceRoot: String?
    @Environment(WorkspaceChangesModel.self) private var model
    @State private var expanded: Set<String> = []

    var body: some View {
        VStack(spacing: 0) {
            WorkspaceChangesHeader()
            MokunDivider(strength: .section)
            WorkspaceChangesContent {
                ScrollView {
                    UncommittedFileCards(chat: nil) { path in
                        Binding(get: { expanded.contains(path) }, set: { open in
                            withAnimation(MokunMotion.standard) {
                                if open { expanded.insert(path) } else { expanded.remove(path) }
                            }
                        })
                    }
                    .padding(12)
                }
            }
        }
        .followsWorkspaceChanges(workspaceRoot)
        .discardsWorkspaceChanges()
    }
}

/// "N changed files", their summed lines, the way to the commits and the refresh button.
private struct WorkspaceChangesHeader: View {
    /// Absent where no changes column stands beside the list.
    var showCommits: (() -> Void)?
    @Environment(MokunAPIService.self) private var apiService
    @Environment(WorkspaceChangesModel.self) private var model

    var body: some View {
        MokunPaneHeader {
            if !model.files.isEmpty {
                Text("\(model.files.count) changed files")
                DiffCountsLabel(insertions: model.insertions, deletions: model.deletions)
            }
        } actions: {
            if model.errorMessage == nil {
                if let showCommits {
                    MokunToolbarLabelButton(
                        title: "Commits", systemImage: "clock.arrow.circlepath",
                        help: "The commits of this branch", action: showCommits
                    )
                }
                MokunToolbarButton(systemImage: "arrow.clockwise", help: "Refresh git status") {
                    model.refresh(apiService: apiService)
                }
                .disabled(model.isLoading)
            }
        }
    }
}

/// The files, or what stands in for them while there are none to show.
struct WorkspaceChangesContent<Files: View>: View {
    @ViewBuilder let files: () -> Files
    @Environment(MokunAPIService.self) private var apiService
    @Environment(WorkspaceChangesModel.self) private var model

    var body: some View {
        Group {
            if let errorMessage = model.errorMessage {
                PaneFailure(message: errorMessage, retry: retry)
            } else if model.revision == nil {
                InspectorLoadingState(text: String(localized: "Checking project changes"))
            } else if model.files.isEmpty {
                MokunEmptyState(
                    title: "No local changes",
                    message: model.stashes > 0 ? "\(model.stashes) stashes keep work put aside" : nil,
                    systemImage: "checkmark.seal"
                )
            } else {
                files()
            }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
    }

    /// Asking again helps only when there is a project to ask about.
    private var retry: (() -> Void)? {
        guard model.workspaceRoot?.isEmpty == false else { return nil }
        return { model.refresh(apiService: apiService) }
    }
}

/// What went wrong in one sentence, and the way on.
struct PaneFailure: View {
    let message: String
    let retry: (() -> Void)?

    var body: some View {
        VStack(spacing: 10) {
            MokunSymbolImage(name: "exclamationmark.triangle", pointSize: MokunIconSize.large, weight: .medium)
                .foregroundStyle(MokunTheme.inkMuted)
            Text(message)
                .font(MokunType.chrome(MokunType.body))
                .foregroundStyle(MokunTheme.inkSecondary)
                .multilineTextAlignment(.center)
            if let retry {
                Button("Try again", action: retry)
                    .buttonStyle(MokunSecondaryButtonStyle())
            }
        }
        .padding(16)
    }
}

extension View {
    /// Keeps the shared list current while this view shows it.
    func followsWorkspaceChanges(_ root: String?) -> some View { modifier(WorkspaceChangesFollower(root: root)) }

    /// Asks before a discard one of its files wants.
    func discardsWorkspaceChanges() -> some View { modifier(WorkspaceChangesDiscard()) }
}

private struct WorkspaceChangesFollower: ViewModifier {
    let root: String?
    @Environment(MokunAPIService.self) private var apiService
    @Environment(WorkspaceChangesModel.self) private var model
    @Environment(MokunAppState.self) private var appState
    @Environment(\.scenePhase) private var scenePhase
    private let timer = Timer.publish(every: WorkspaceGitStatusLoader.pollInterval, on: .main, in: .common).autoconnect()

    func body(content: Content) -> some View {
        content
            .task(id: [root, chat]) { model.attach(root, chat: chat, apiService: apiService) }
            .onReceive(timer) { _ in reread() }
            .onChange(of: apiService.workspace.gitStrip) { model.refresh(silent: true, apiService: apiService) }
            .onChange(of: apiService.workspace.filesRevision) { model.refresh(silent: true, apiService: apiService) }
            .onChange(of: scenePhase) { reread() }
    }

    /// The project home speaks for the project folder, whatever chat is open behind it.
    private var chat: String? {
        appState.visibleProjectHomeId(designTab: false) == nil ? apiService.displayedSessionId : nil
    }

    private func reread() {
        guard scenePhase == .active else { return }
        model.refresh(silent: true, apiService: apiService)
    }
}

private struct WorkspaceChangesDiscard: ViewModifier {
    @Environment(MokunAPIService.self) private var apiService
    @Environment(WorkspaceChangesModel.self) private var model

    func body(content: Content) -> some View {
        let asks = Binding(get: { model.pendingDiscard != nil }, set: { if !$0 { model.pendingDiscard = nil } })
        content.mokunAlert("Discard Changes?", action: .changesDiscard, isPresented: asks, presenting: model.pendingDiscard) { request in
            Button("Discard", role: .destructive) {
                Task { await model.discard(request, apiService: apiService) }
            }
            Button("Cancel", role: .cancel) { model.pendingDiscard = nil }
        } message: { request in
            Text(request.message)
        }
    }
}

/// One changed file: status chip, name over its folder (none at the project root), +/− counts and status letter.
private struct DiffFileRow: View {
    let file: DiffFile
    let isSelected: Bool
    let onSelect: () -> Void
    @State private var isHovering = false

    var body: some View {
        Button(action: onSelect) {
            HStack(spacing: 10) {
                DiffStatusChip(status: file.status, fileName: file.fileName)
                VStack(alignment: .leading, spacing: 1) {
                    Text(file.fileName)
                        .font(MokunType.chrome(MokunType.bodySmall, weight: .semibold))
                        .foregroundStyle(MokunTheme.ink)
                    if let folder = file.folder {
                        Text(folder)
                            .font(MokunType.chrome(MokunType.caption))
                            .foregroundStyle(MokunTheme.inkMuted)
                    }
                }
                .lineLimit(1)
                .truncationMode(.middle)
                Spacer(minLength: 6)
                DiffCountsLabel(insertions: file.insertions, deletions: file.deletions)
                DiffStatusBadge(status: file.status)
            }
            .padding(8)
            .background(
                RoundedRectangle(cornerRadius: MokunRadius.row, style: .continuous)
                    .fill(isHovering || isSelected ? MokunTheme.panelMuted.opacity(MokunOpacity.strong) : Color.clear)
            )
            .contentShape(RoundedRectangle(cornerRadius: MokunRadius.row, style: .continuous))
        }
        .buttonStyle(.plain)
        .onHover { isHovering = $0 }
        .animation(MokunMotion.quick, value: isHovering)
        .help(file.path)
        .accessibilityLabel("Show changes in \(file.path)")
        .accessibilityAddTraits(isSelected ? .isSelected : [])
    }
}

/// The file's kind glyph (`ArtifactFileKind.glyph`) on its git tint: the
/// status itself is the letter capsule (`DiffStatusBadge`), never the raw
/// porcelain code.
struct DiffStatusChip: View {
    let status: String
    let fileName: String

    var body: some View {
        let tint = GitPathStatus(porcelainPrefix: status).color
        Image(systemName: WorkspaceFileTreeBuilder.fileIcon(for: fileName))
            .font(MokunType.glyph(MokunIconSize.control, weight: .medium))
            .foregroundStyle(tint)
            .frame(width: 24, height: 24)
            .background(tint.opacity(MokunOpacity.tint), in: RoundedRectangle(cornerRadius: MokunRadius.segment, style: .continuous))
            .accessibilityHidden(true)
    }
}

/// One-letter git status (`GitPathStatus.badge`) on its tint.
struct DiffStatusBadge: View {
    let status: String

    var body: some View {
        let parsed = GitPathStatus(porcelainPrefix: status)
        Text(parsed.badge.nilIfEmpty ?? "?")
            .font(MokunType.mono(MokunType.badge, weight: .bold))
            .foregroundStyle(parsed.color)
            .frame(minWidth: 12)
    }
}

struct DiffCountsLabel: View {
    let insertions: Int
    let deletions: Int

    var body: some View {
        HStack(spacing: 4) {
            Text("+\(insertions)").foregroundStyle(MokunTheme.success)
            Text("\u{2212}\(deletions)").foregroundStyle(MokunTheme.danger.opacity(MokunOpacity.nearSolid))
        }
        .font(MokunType.mono(MokunType.badge, weight: .semibold))
        .monospacedDigit()
        .fixedSize()
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("\(insertions) added, \(deletions) removed lines")
    }
}
