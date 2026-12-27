import SwiftUI
import MokunGUIKit

/// Cursor-style “N Files Changed” card under the final assistant answer.
struct TurnFilesChangedCard: View {
    let summary: TurnFilesChangedSummary
    let diffPreviews: [ToolDiffPreviewData]
    /// Write-tool message ids — Review hydrates hunks via `fetchMessageDetails`.
    var diffHydrationSources: [DiffStatsPlane.HydrationSource] = []
    /// Checkpoint run this turn wrote under — enables per-file undo in review.
    var checkpointRunId: String? = nil
    @Environment(\.chatFontSize) private var fontSize
    @State private var showReview = false
    @State private var applyModel = DiffApplyViewModel()

    private var visibleFiles: [TurnFilesChangedFile] {
        applyModel.visibleFiles(in: summary)
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            HStack(alignment: .center, spacing: 8) {
                Text(headerTitle)
                    .font(MokunType.chatCaption(fontSize, weight: .medium))
                    .foregroundStyle(MokunTheme.inkMuted)
                Spacer(minLength: 8)
                Button("Review") {
                    showReview = true
                }
                .buttonStyle(.plain)
                .font(MokunType.chatCaption(fontSize, weight: .medium))
                .foregroundStyle(MokunTheme.accent)
                .accessibilityLabel("Review file changes")
            }
            .padding(.horizontal, 12)
            .padding(.vertical, 10)

            if !visibleFiles.isEmpty {
                Divider().opacity(MokunOpacity.dimmed)
                VStack(spacing: 0) {
                    ForEach(Array(visibleFiles.enumerated()), id: \.element.id) { index, file in
                        fileRow(file)
                        if index < visibleFiles.count - 1 {
                            Divider().opacity(MokunOpacity.faint).padding(.leading, 40)
                        }
                    }
                }
            }
        }
        .background(
            RoundedRectangle(cornerRadius: MokunRadius.panel, style: .continuous)
                .fill(MokunTheme.panelBackground.opacity(MokunOpacity.nearSolid))
                .overlay(
                    RoundedRectangle(cornerRadius: MokunRadius.panel, style: .continuous)
                        .stroke(MokunTheme.borderSoft.opacity(MokunOpacity.nearSolid), lineWidth: 1)
                )
        )
        .padding(.top, 6)
        .onAppear(perform: configureModel)
        .onChange(of: checkpointRunId) { configureModel() }
        .onChange(of: diffPreviews.map(\.id)) { configureModel() }
        .onChange(of: diffHydrationSources.map(\.messageId)) { configureModel() }
        .mokunSheet(isPresented: $showReview) {
            TurnFilesChangedReviewSheet(summary: summary, applyModel: applyModel)
        }
    }

    private func configureModel() {
        applyModel.configure(
            checkpointRunId: checkpointRunId,
            seedPreviews: diffPreviews,
            hydrationSources: diffHydrationSources
        )
    }

    private var headerTitle: String {
        DiffApplyPlane.headerTitle(
            visibleCount: visibleFiles.count,
            revertedCount: applyModel.revertedPaths.count
        )
    }

    private func fileRow(_ file: TurnFilesChangedFile) -> some View {
        HStack(spacing: 10) {
            Image(systemName: WorkspaceFileTreeBuilder.fileIcon(for: file.displayName))
                .font(MokunType.glyph(MokunIconSize.control, weight: .semibold))
                .foregroundStyle(FileKindTint.color(forFileName: file.displayName))
                .frame(width: 18, alignment: .center)
                .accessibilityHidden(true)

            Text(file.displayName)
                .font(MokunType.chatCaption(fontSize))
                .foregroundStyle(MokunTheme.inkSecondary)
                .lineLimit(1)
                .truncationMode(.middle)

            Spacer(minLength: 8)

            DiffStatBadges(additions: file.additions, deletions: file.deletions)
        }
        .padding(.horizontal, 12)
        .padding(.vertical, 8)
        .mokunTapAction { showReview = true }
        .accessibilityElement(children: .combine)
        .accessibilityLabel("\(file.displayName), +\(file.additions) −\(file.deletions)")
        .accessibilityHint("Opens review of file changes")
    }

}

/// The file-kind tint table shared with Tauri through `contracts/categorical-tints.json`.
enum FileKindTint {
    static func color(forFileName fileName: String) -> Color {
        switch (fileName as NSString).pathExtension.lowercased() {
        case "swift": return MokunTheme.accent
        case "js", "jsx", "mjs", "cjs": return MokunTheme.warning
        default: return MokunTheme.inkMuted
        }
    }
}

/// Per-file review: Keep (implicit), Undo via checkpoint, Open in Editor.
///
/// The whole-turn "Restore checkpoint" also rewinds the transcript, which is the
/// wrong tool when the agent got four files right and one wrong. Undo here
/// touches exactly one file and leaves the conversation alone.
struct TurnFilesChangedReviewSheet: View {
    let summary: TurnFilesChangedSummary
    @Bindable var applyModel: DiffApplyViewModel
    @Environment(\.dismiss) private var dismiss
    @Environment(\.chatFontSize) private var fontSize
    @Environment(MokunAPIService.self) private var apiService
    @AppStorage(MokunDefaultsKey.chatDiffPrefersSideBySide) private var prefersSideBySide = MokunDefaultsKey.Default.chatDiffPrefersSideBySide
    @State private var expanded: Set<String>

    init(summary: TurnFilesChangedSummary, applyModel: DiffApplyViewModel) {
        self.summary = summary
        self.applyModel = applyModel
        _expanded = State(initialValue: summary.files.count == 1 ? Set(summary.files.map(\.path)) : [])
    }

    private var changedFiles: Binding<[String]?> {
        Binding(get: { applyModel.asksAbout?.changed }, set: { if $0 == nil { applyModel.asksAbout = nil } })
    }

    private var allExpanded: Bool {
        !summary.files.isEmpty && summary.files.allSatisfy { expanded.contains($0.path) }
    }

    var body: some View {
        VStack(spacing: 0) {
            header
            MokunDivider()
            ScrollView {
                LazyVStack(alignment: .leading, spacing: 8) {
                    status
                    ForEach(summary.files) { file in
                        FileReviewRow(
                            file: file,
                            applyModel: applyModel,
                            isExpanded: expandedBinding(file.path)
                        )
                    }
                    let attributed = Set(summary.files.map(\.path))
                    ForEach(applyModel.diffPreviews.filter { !attributed.contains($0.path) }) { preview in
                        ToolDiffPreview(preview: preview, showsChromeHeader: true, showsLayoutToggle: false)
                    }
                }
                .padding(16)
            }
        }
        .background(MokunTheme.windowBackground.ignoresSafeArea())
        .frame(minWidth: 720, idealWidth: 960, minHeight: 480, idealHeight: 640)
        .changedFilesAlert(files: changedFiles, offersKeep: false) { answer in
            guard let undo = applyModel.asksAbout else { return }
            applyModel.undo(file: undo.file, onChanged: answer, apiService: apiService)
        }
        .task { applyModel.hydrateDiffsIfNeeded(apiService: apiService) }
        .onDisappear { applyModel.cancelPendingWork() }
    }

    private var header: some View {
        HStack(alignment: .center, spacing: 12) {
            VStack(alignment: .leading, spacing: 2) {
                Text("Changes")
                    .font(MokunType.chrome(MokunType.sectionTitle, weight: .semibold))
                    .foregroundStyle(MokunTheme.ink)
                HStack(spacing: 8) {
                    Text(DiffApplyPlane.headerTitle(
                        visibleCount: applyModel.visibleFiles(in: summary).count,
                        revertedCount: applyModel.revertedPaths.count
                    ))
                    .font(MokunType.chatCaption(fontSize))
                    .foregroundStyle(MokunTheme.inkMuted)
                    DiffStatBadges(additions: summary.totalAdditions, deletions: summary.totalDeletions)
                }
            }
            Spacer(minLength: 8)
            if summary.files.count > 1 {
                MokunToolbarButton(
                    systemImage: allExpanded ? "arrow.down.right.and.arrow.up.left" : "arrow.up.left.and.arrow.down.right",
                    help: allExpanded ? LocalizedStringResource("Collapse all") : LocalizedStringResource("Expand all")
                ) {
                    withAnimation(MokunMotion.standard) {
                        expanded = allExpanded ? [] : Set(summary.files.map(\.path))
                    }
                }
            }
            MokunToolbarButton(
                systemImage: prefersSideBySide ? "rectangle.split.2x1" : "list.bullet",
                help: prefersSideBySide ? LocalizedStringResource("Switch to inline diff") : LocalizedStringResource("Switch to side-by-side diff")
            ) {
                prefersSideBySide.toggle()
            }
            MokunToolbarButton(systemImage: "xmark", help: "Close") { dismiss() }
                .keyboardShortcut(.cancelAction)
        }
        .padding(16)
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
            get: { expanded.contains(path) },
            set: { open in
                withAnimation(MokunMotion.standard) {
                    if open { expanded.insert(path) } else { expanded.remove(path) }
                }
            }
        )
    }
}

/// One collapsible file: header row with actions, diff built only while open.
private struct FileReviewRow: View {
    let file: TurnFilesChangedFile
    @Bindable var applyModel: DiffApplyViewModel
    @Binding var isExpanded: Bool
    @Environment(\.chatFontSize) private var fontSize
    @Environment(MokunAPIService.self) private var apiService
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
        } else {
            DiffStatBadges(additions: file.additions, deletions: file.deletions)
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
            if applyModel.hasCheckpoint {
                Button(applyModel.pendingPath == file.path ? String(localized: "Undoing…") : String(localized: "Undo")) {
                    applyModel.undo(file: file, apiService: apiService)
                }
                .buttonStyle(.plain)
                .font(MokunType.chatCaption(fontSize, weight: .medium))
                .foregroundStyle(MokunTheme.danger.opacity(MokunOpacity.nearSolid))
                .disabled(applyModel.pendingPath != nil)
                .help("Restore this file to its state before the turn — the conversation stays.")
                .accessibilityLabel("Undo changes to \(file.displayName)")
            }
        }
    }
}
