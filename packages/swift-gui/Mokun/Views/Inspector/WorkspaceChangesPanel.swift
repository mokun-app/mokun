import SwiftUI
import AppKit
import Combine

/// Changes tab (Code only): the workspace's git working tree as a full-width file list;
/// selecting a file drills into its diff (back returns to the list) — the
/// same list → detail flow as the chat Overview, so the diff gets the whole
/// inspector width instead of a cramped side-by-side split.
struct WorkspaceChangesPanel: View {
    let workspaceRoot: String?

    @Environment(MokunAPIService.self) private var apiService
    @Environment(\.scenePhase) private var scenePhase
    @State private var isLoading = false
    @State private var files: [DiffFile] = []
    /// `revision` of `files`, sent back so an unchanged tree skips the patches; nil until this project answered.
    @State private var revision: String?
    /// The drilled-in file; nil shows the list.
    @State private var selectedFileId: DiffFile.ID?
    @State private var errorMessage: String?
    /// A failed discard: shown over the list and the detail alike, until the next action.
    @State private var actionError: String?
    /// Newest refresh wins: an older one finishing late never writes its list.
    @State private var refreshSlot = LatestTaskSlot()
    @State private var pendingDiscard: DiffDiscardRequest?

    private let refreshTimer = Timer.publish(every: WorkspaceGitStatusLoader.pollInterval, on: .main, in: .common).autoconnect()

    private var selectedFile: DiffFile? {
        files.first { $0.id == selectedFileId }
    }

    var body: some View {
        Group {
            if let file = selectedFile {
                detail(for: file)
            } else {
                listPane
            }
        }
        .task(id: workspaceRoot ?? "") {
            files = []
            selectedFileId = nil
            revision = nil
            errorMessage = nil
            actionError = nil
            refresh()
        }
        .onDisappear {
            refreshSlot.cancel()
            isLoading = false
        }
        .onReceive(refreshTimer) { _ in
            guard scenePhase == .active else { return }
            refresh(silent: true)
        }
        .onChange(of: apiService.workspace.gitStrip) { refresh(silent: true) }
        .onChange(of: scenePhase) { _, phase in
            guard phase == .active else { return }
            refresh(silent: true)
        }
        .mokunAlert("Discard Changes?", action: .changesDiscard, isPresented: discardAlertBinding, presenting: pendingDiscard) { request in
            Button("Discard", role: .destructive) {
                Task { await discard(request) }
            }
            Button("Cancel", role: .cancel) {
                pendingDiscard = nil
            }
        } message: { request in
            Text(request.message)
        }
    }

    // MARK: - List

    private var listPane: some View {
        VStack(spacing: 0) {
            MokunPaneHeader {
                if !files.isEmpty {
                    Text("\(files.count) changed files")
                    DiffCountsLabel(
                        insertions: files.reduce(0) { $0 + $1.insertions },
                        deletions: files.reduce(0) { $0 + $1.deletions }
                    )
                }
            } actions: {
                if errorMessage == nil {
                    MokunToolbarButton(systemImage: "arrow.clockwise", help: "Refresh git status") {
                        refresh()
                    }
                    .disabled(isLoading)
                }
            }
            MokunDivider(strength: .section)
            actionErrorBanner

            if let errorMessage {
                errorState(errorMessage)
            } else if revision == nil {
                InspectorLoadingState(text: String(localized: "Checking project changes"))
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
            } else if files.isEmpty {
                MokunEmptyState(title: "No local changes", systemImage: "checkmark.seal")
                .frame(maxWidth: .infinity, maxHeight: .infinity)
            } else {
                ScrollView {
                    LazyVStack(spacing: 2) {
                        ForEach(files) { file in
                            DiffFileRow(file: file) { select(file.id) }
                        }
                    }
                    .padding(.horizontal, 6)
                    .padding(.vertical, 8)
                }
            }
        }
        .transition(.opacity)
    }

    /// What went wrong in one sentence and the way on: the button asks again when there is a project to ask about.
    private func errorState(_ message: String) -> some View {
        VStack(spacing: 10) {
            MokunSymbolImage(name: "exclamationmark.triangle", pointSize: MokunIconSize.large, weight: .medium)
                .foregroundStyle(MokunTheme.inkMuted)
            Text(message)
                .font(MokunType.chrome(MokunType.body))
                .foregroundStyle(MokunTheme.inkSecondary)
                .multilineTextAlignment(.center)
            if workspaceRoot?.isEmpty == false {
                Button("Try again") { refresh() }
                    .buttonStyle(MokunSecondaryButtonStyle())
                    .disabled(isLoading)
            }
        }
        .padding(16)
        .frame(maxWidth: .infinity, maxHeight: .infinity)
    }

    // MARK: - Detail

    private func detail(for file: DiffFile) -> some View {
        VStack(spacing: 0) {
            HStack(spacing: 2) {
                Button {
                    select(nil)
                } label: {
                    HStack(spacing: 4) {
                        MokunSymbolImage(name: "chevron.left", pointSize: MokunType.caption, weight: .semibold)
                        Text("Changes")
                            .font(MokunType.chrome(MokunType.label, weight: .semibold))
                    }
                    .foregroundStyle(MokunTheme.accent)
                    .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .help("Back to all changes")
                .accessibilityLabel("Back to all changes")
                Spacer(minLength: 8)
                MokunToolbarButton(systemImage: "arrow.up.forward.app", help: "Open") { openFile(file.path) }
                MokunToolbarButton(systemImage: "doc.on.doc", help: "Copy patch") { copy(file.patch) }
                MokunToolbarSeparator()
                Button {
                    pendingDiscard = .file(file)
                } label: {
                    MokunSymbolImage(name: "trash", pointSize: MokunIconSize.control, weight: .semibold)
                        .foregroundStyle(MokunTheme.danger.opacity(MokunOpacity.nearSolid))
                }
                .buttonStyle(MokunIconButtonStyle())
                .focusable(false)
                .help("Discard file")
                .accessibilityLabel("Discard file")
            }
            .padding(.leading, MokunHeaderMetrics.paneLeadingInset)
            .padding(.trailing, MokunHeaderMetrics.paneTrailingInset)
            .frame(height: MokunHeaderMetrics.paneHeight)
            MokunDivider(strength: .section)
            actionErrorBanner

            ScrollView {
                DiffFileDetail(file: file) { hunk in
                    pendingDiscard = .hunk(file: file, hunk: hunk)
                }
                .padding(14)
            }
        }
        .transition(.move(edge: .trailing).combined(with: .opacity))
    }

    @ViewBuilder
    private var actionErrorBanner: some View {
        if let actionError {
            Text(actionError)
                .font(MokunType.chrome(MokunType.caption, weight: .medium))
                .foregroundStyle(MokunTheme.danger)
                .frame(maxWidth: .infinity, alignment: .leading)
                .padding(.horizontal, 14)
                .padding(.vertical, 6)
        }
    }

    private func select(_ id: DiffFile.ID?) {
        withAnimation(MokunMotion.standard) { selectedFileId = id }
    }

    private var discardAlertBinding: Binding<Bool> {
        Binding(
            get: { pendingDiscard != nil },
            set: { if !$0 { pendingDiscard = nil } }
        )
    }

    private func refresh(silent: Bool = false) {
        guard let workspaceRoot, !workspaceRoot.isEmpty else {
            refreshSlot.cancel()
            files = []
            revision = nil
            selectedFileId = nil
            errorMessage = String(localized: "Open a project first.")
            return
        }
        // A background tick never stacks on a refresh that is still running.
        if silent && refreshSlot.isRunning { return }

        isLoading = true
        refreshSlot.start({ isCurrent in
            do {
                // nil: the runtime answered `unchanged`, the list on screen is current.
                let loaded = try await DiffLoader.load(
                    apiService: apiService,
                    ifRevisionNot: revision
                )
                guard isCurrent(), workspaceRoot == self.workspaceRoot else { return }
                errorMessage = nil
                if let loaded, loaded.repo == false {
                    revision = nil
                    files = []
                    selectedFileId = nil
                    errorMessage = String(localized: "Not a git repository", comment: "Inspector Changes slot tooltip and empty state")
                } else if let loaded {
                    revision = loaded.revision
                    if !Self.sameChanges(files, loaded.files) { files = loaded.files }
                    // A drilled-in file that is no longer changed returns to the list.
                    if let selectedFileId, !loaded.files.contains(where: { $0.id == selectedFileId }) {
                        select(nil)
                    }
                }
            } catch {
                guard isCurrent() else { return }
                // A transient failure keeps the list on screen and asks again at the next tick.
                if files.isEmpty { errorMessage = String(localized: "Couldn\u{2019}t load the changes.") }
            }
        }, finally: { isLoading = false })
    }

    /// `DiffLine` ids are fresh per decode, so whole-value equality never holds;
    /// the patch carries everything else.
    private static func sameChanges(_ current: [DiffFile], _ loaded: [DiffFile]) -> Bool {
        current.count == loaded.count && zip(current, loaded).allSatisfy {
            $0.id == $1.id && $0.status == $1.status && $0.patch == $1.patch
                && $0.insertions == $1.insertions && $0.deletions == $1.deletions
        }
    }

    private func copy(_ value: String) {
        NSPasteboard.general.clearContents()
        NSPasteboard.general.setString(value, forType: .string)
    }

    private func openFile(_ path: String) {
        guard let workspaceRoot else { return }
        NSWorkspace.shared.open(URL(fileURLWithPath: path, relativeTo: URL(fileURLWithPath: workspaceRoot)))
    }

    @MainActor
    private func discard(_ request: DiffDiscardRequest) async {
        pendingDiscard = nil
        guard workspaceRoot != nil else { return }
        actionError = nil

        do {
            switch request {
            case .file(let file):
                try await DiffLoader.discardFile(apiService: apiService, file)
            case .hunk(let file, let hunk):
                try await DiffLoader.discardHunk(apiService: apiService, hunk, in: file)
            }
            refresh()
        } catch {
            actionError = String(localized: "Could not discard changes.")
        }
    }
}

private enum DiffDiscardRequest: Identifiable {
    case file(DiffFile)
    case hunk(file: DiffFile, hunk: DiffHunk)

    var id: String {
        switch self {
        case .file(let file): return "file-\(file.id)"
        case .hunk(let file, let hunk): return "hunk-\(file.id)-\(hunk.id)"
        }
    }

    var message: String {
        switch self {
        case .file(let file):
            return String(localized: "This will discard local changes in \(file.path).")
        case .hunk(let file, _):
            return String(localized: "This will reverse this hunk in \(file.path).")
        }
    }
}

struct DiffFile: Identifiable, Hashable {
    let id: String
    let path: String
    let status: String
    let patch: String
    let hunks: [DiffHunk]
    let insertions: Int
    let deletions: Int
    let isUntracked: Bool

    var fileName: String { URL(fileURLWithPath: path).lastPathComponent }

    /// The folder part of the path; nil for a file at the project root, where the name says it all.
    var folder: String? { (path as NSString).deletingLastPathComponent.nilIfEmpty }
}

struct DiffHunk: Identifiable, Hashable {
    let id: String
    let header: String
    let lines: [DiffLine]

    var patchBody: String {
        ([header] + lines.map(\.raw)).joined(separator: "\n") + "\n"
    }
}

struct DiffLine: Identifiable, Hashable {
    enum Kind {
        case added
        case removed
        case context
        case metadata
    }

    let id = UUID()
    let raw: String
    let kind: Kind
}

private enum DiffLoader {
    /// nil when the runtime answered `unchanged` for `ifRevisionNot`.
    static func load(
        apiService: MokunAPIService,
        ifRevisionNot: String?
    ) async throws -> (files: [DiffFile], revision: String?, repo: Bool?)? {
        switch try await apiService.loadWorkspaceGitChanges(ifRevisionNot: ifRevisionNot) {
        case .unchanged:
            return nil
        case .changed(let files, let revision, let repo):
            return (files.map(mapFile), revision, repo)
        }
    }

    static func discardFile(apiService: MokunAPIService, _ file: DiffFile) async throws {
        let ok = try await apiService.discardWorkspaceGitFile(
            path: file.path,
            isUntracked: file.isUntracked
        )
        guard ok else { throw NSError(domain: "MokunDiffDiscard", code: 1) }
    }

    static func discardHunk(apiService: MokunAPIService, _ hunk: DiffHunk, in file: DiffFile) async throws {
        guard !file.isUntracked else { return }
        let ok = try await apiService.discardWorkspaceGitHunk(
            path: file.path,
            patchBody: hunk.patchBody
        )
        guard ok else { throw NSError(domain: "MokunDiffDiscard", code: 1) }
    }

    private static func mapFile(_ dto: MokunAPIService.WorkspaceDiffFileDTO) -> DiffFile {
        DiffFile(
            id: dto.id,
            path: dto.path,
            status: dto.status,
            patch: dto.patch,
            hunks: dto.hunks.map(mapHunk),
            insertions: dto.insertions,
            deletions: dto.deletions,
            isUntracked: dto.isUntracked
        )
    }

    private static func mapHunk(_ dto: MokunAPIService.WorkspaceDiffHunkDTO) -> DiffHunk {
        DiffHunk(
            id: dto.id,
            header: dto.header,
            lines: dto.lines.map(mapLine)
        )
    }

    private static func mapLine(_ dto: MokunAPIService.WorkspaceDiffLineDTO) -> DiffLine {
        DiffLine(raw: dto.raw, kind: mapLineKind(dto.kind))
    }

    private static func mapLineKind(_ raw: String) -> DiffLine.Kind {
        switch raw {
        case "added": return .added
        case "removed": return .removed
        case "metadata": return .metadata
        default: return .context
        }
    }
}

/// One changed file, full inspector width: status chip, name over its
/// folder (none at the project root), +/− counts and a drill-in chevron.
private struct DiffFileRow: View {
    let file: DiffFile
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
                MokunSymbolImage(name: "chevron.right", pointSize: MokunIconSize.chevron, weight: .bold)
                    .foregroundStyle(MokunTheme.inkMuted.opacity(isHovering ? 1 : 0.6))
            }
            .padding(.horizontal, 8)
            .padding(.vertical, 8)
            .background(
                RoundedRectangle(cornerRadius: MokunRadius.row, style: .continuous)
                    .fill(isHovering ? MokunTheme.panelMuted.opacity(MokunOpacity.strong) : Color.clear)
            )
            .contentShape(RoundedRectangle(cornerRadius: MokunRadius.row, style: .continuous))
        }
        .buttonStyle(.plain)
        .onHover { isHovering = $0 }
        .animation(MokunMotion.quick, value: isHovering)
        .help(file.path)
        .accessibilityLabel("Show changes in \(file.path)")
    }
}

/// The file's kind glyph (`ArtifactFileKind.glyph`) on its git tint: the
/// status itself is the letter capsule (`DiffStatusBadge`), never the raw
/// porcelain code.
private struct DiffStatusChip: View {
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
private struct DiffStatusBadge: View {
    let status: String

    var body: some View {
        let parsed = GitPathStatus(porcelainPrefix: status)
        Text(parsed.badge.nilIfEmpty ?? "?")
            .font(MokunType.mono(MokunType.badge, weight: .bold))
            .foregroundStyle(parsed.color)
            .frame(minWidth: 12)
    }
}

private struct DiffCountsLabel: View {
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

private struct DiffFileDetail: View {
    let file: DiffFile
    let onDiscardHunk: (DiffHunk) -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            HStack(spacing: 10) {
                DiffStatusChip(status: file.status, fileName: file.fileName)
                VStack(alignment: .leading, spacing: 1) {
                    Text(file.fileName)
                        .font(MokunType.chrome(MokunType.body, weight: .semibold))
                        .foregroundStyle(MokunTheme.ink)
                        .lineLimit(1)
                        .truncationMode(.middle)
                    if let folder = file.folder {
                        Text(folder)
                            .font(MokunType.mono(MokunType.monoCaption))
                            .foregroundStyle(MokunTheme.inkMuted)
                            .lineLimit(2)
                            .truncationMode(.middle)
                            .textSelection(.enabled)
                    }
                }
                Spacer(minLength: 6)
                DiffCountsLabel(insertions: file.insertions, deletions: file.deletions)
                DiffStatusBadge(status: file.status)
            }

            if file.hunks.isEmpty {
                MokunEmptyState(systemImage: "doc", title: "No hunk preview", text: "Binary or untracked file without textual diff.")
            } else {
                ForEach(file.hunks) { hunk in
                    DiffHunkView(hunk: hunk, canDiscard: !file.isUntracked) {
                        onDiscardHunk(hunk)
                    }
                }
            }
        }
    }
}

private struct DiffHunkView: View {
    let hunk: DiffHunk
    let canDiscard: Bool
    let onDiscard: () -> Void

    var body: some View {
        let shape = RoundedRectangle(cornerRadius: MokunRadius.row, style: .continuous)
        VStack(alignment: .leading, spacing: 0) {
            HStack(spacing: 8) {
                Text(hunk.header)
                    .font(MokunType.mono(MokunType.monoCaption, weight: .semibold))
                    .foregroundStyle(MokunTheme.inkSecondary)
                    .lineLimit(1)
                    .truncationMode(.middle)
                Spacer()
                if canDiscard {
                    Button(action: onDiscard) {
                        MokunSymbolImage(name: "arrow.uturn.backward", pointSize: MokunIconSize.inline, weight: .semibold)
                            .foregroundStyle(MokunTheme.danger.opacity(MokunOpacity.nearSolid))
                    }
                    .buttonStyle(MokunIconButtonStyle(size: 22, cornerRadius: MokunRadius.segment))
                    .focusable(false)
                    .help("Discard this hunk")
                    .accessibilityLabel("Discard this hunk")
                }
            }
            .padding(.leading, 10)
            .padding(.trailing, 4)
            .frame(minHeight: 32)
            .background(MokunTheme.panelMuted.opacity(MokunOpacity.dimmed))

            ScrollView(.horizontal, showsIndicators: true) {
                VStack(alignment: .leading, spacing: 0) {
                    ForEach(hunk.lines) { line in
                        Text(line.raw.isEmpty ? " " : line.raw)
                            .font(MokunType.mono(MokunType.monoCaption))
                            .foregroundStyle(color(for: line.kind))
                            .frame(maxWidth: .infinity, alignment: .leading)
                            .padding(.vertical, 1)
                            .background(background(for: line.kind))
                    }
                }
                .padding(8)
            }
        }
        .background(MokunTheme.panelBackground.opacity(MokunOpacity.strong), in: shape)
        .clipShape(shape)
        .overlay(shape.stroke(MokunTheme.borderSoft.opacity(MokunOpacity.strong), lineWidth: 1))
    }

    private func color(for kind: DiffLine.Kind) -> Color {
        switch kind {
        case .added: return MokunTheme.success.opacity(MokunOpacity.nearSolid)
        case .removed: return MokunTheme.danger.opacity(MokunOpacity.nearSolid)
        case .metadata: return MokunTheme.inkMuted
        case .context: return MokunTheme.inkSecondary
        }
    }

    private func background(for kind: DiffLine.Kind) -> Color {
        switch kind {
        case .added: return MokunTheme.success.opacity(MokunOpacity.hoverFill)
        case .removed: return MokunTheme.danger.opacity(MokunOpacity.hoverFill)
        case .metadata, .context: return Color.clear
        }
    }
}
