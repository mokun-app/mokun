import SwiftUI
import MokunGUIKit

/// Cursor-style “N Files Changed” card under the final assistant answer.
struct TurnFilesChangedCard: View {
    let turn: String
    let summary: TurnFilesChangedSummary
    let diffPreviews: [ToolDiffPreviewData]
    /// Write-tool message ids — Review hydrates hunks via `fetchMessageDetails`.
    var diffHydrationSources: [DiffStatsPlane.HydrationSource] = []
    /// Checkpoint run this turn wrote under — enables per-file undo in review.
    var checkpointRunId: String? = nil
    @Environment(\.chatFontSize) private var fontSize
    @Environment(MokunAPIService.self) private var apiService
    @Environment(ChangesReviewStore.self) private var changes: ChangesReviewStore?
    @State private var applyModel = DiffApplyViewModel()
    /// A command can change hundreds of files; the review lists them all.
    private static let listedFiles = 8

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
                Button("Review") { showReview() }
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
                    let listed = visibleFiles.count > Self.listedFiles + 1
                        ? Array(visibleFiles.prefix(Self.listedFiles)) : visibleFiles
                    ForEach(Array(listed.enumerated()), id: \.element.id) { index, file in
                        fileRow(file)
                        if index < visibleFiles.count - 1 {
                            Divider().opacity(MokunOpacity.faint).padding(.leading, 40)
                        }
                    }
                    if listed.count < visibleFiles.count { showAllRow }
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
        .loadsUndoneFiles(applyModel)
        .onChange(of: checkpointRunId) { configureModel() }
        .onChange(of: diffPreviews.map(\.id)) { configureModel() }
        .onChange(of: diffHydrationSources.map(\.messageId)) { configureModel() }
    }

    /// Opens the changes beside the chat, at `file` when one was clicked.
    private func showReview(at file: TurnFilesChangedFile? = nil) {
        changes?.open(
            ChangesReviewStore.Review(turn: turn, summary: summary, applyModel: applyModel, focus: file?.path),
            in: apiService.displayedSessionId
        )
    }

    private func configureModel() {
        applyModel.configure(
            checkpointRunId: checkpointRunId,
            seedPreviews: diffPreviews,
            hydrationSources: diffHydrationSources
        )
    }

    private var showAllRow: some View {
        Button { showReview() } label: {
            Text("Show all")
                .font(MokunType.chatCaption(fontSize))
                .foregroundStyle(MokunTheme.inkMuted)
                .frame(maxWidth: .infinity, alignment: .leading)
                .padding(.leading, 40)
                .padding(.vertical, 8)
                .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
    }

    private var headerTitle: String {
        DiffApplyPlane.headerTitle(
            visibleCount: visibleFiles.count,
            revertedCount: summary.files.count - visibleFiles.count,
            stashedCount: summary.files.count { applyModel.stashedPaths.contains($0.path) }
        )
    }

    private func fileRow(_ file: TurnFilesChangedFile) -> some View {
        HStack(spacing: 10) {
            Image(systemName: WorkspaceFileTreeBuilder.fileIcon(for: (file.path as NSString).lastPathComponent))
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
        .mokunTapAction { showReview(at: file) }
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
