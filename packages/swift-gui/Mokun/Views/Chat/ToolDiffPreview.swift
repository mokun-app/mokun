import SwiftUI
import MokunGUIKit

/// Inline diff for a tool row — Cursor-style Before/After (red/green) by default
/// when the pane is wide enough; unified otherwise. Toggle persists per preference.
struct ToolDiffPreview: View {
    let preview: ToolDiffPreviewData
    /// When embedded under a turn step, skip the icon+path header (already on the row).
    var showsChromeHeader: Bool = true
    /// False where the surrounding view owns the unified / side-by-side switch.
    var showsLayoutToggle: Bool = true
    /// A step in the transcript gives a side-by-side line two rows; a review shows every changed line whole.
    var truncatesLongLines: Bool = false
    @Environment(\.chatFontSize) private var fontSize
    @AppStorage(MokunDefaultsKey.chatDiffPrefersSideBySide) private var prefersSideBySide = MokunDefaultsKey.Default.chatDiffPrefersSideBySide
    @State private var availableWidth: CGFloat = 0
    @State private var visibleLineLimit = ToolDiffRenderWindow.initialLineCount

    /// Below this the two columns cannot both fit, so unified is used regardless.
    private var sideBySideFits: Bool { availableWidth >= ToolDiffMetrics.sideBySideMinWidth }
    private var usesSideBySide: Bool { prefersSideBySide && sideBySideFits }
    private var language: String { WorkspaceFileTreeBuilder.language(for: preview.path) }
    private var columnWidth: CGFloat {
        guard availableWidth > 0 else { return ToolDiffMetrics.fallbackColumnWidth }
        return max(ToolDiffMetrics.minColumnWidth, floor((availableWidth - 16) / 2))
    }

    var body: some View {
        // One column draws each removed and added line on its own, so it windows more lines than the paired rows.
        let lineCount = ToolDiffRenderWindow.lineCount(of: preview, unified: !usesSideBySide)
        let rowCounts = ToolDiffRenderWindow.rowCounts(for: preview.hunks, limit: visibleLineLimit, unified: !usesSideBySide)
        let remainingLineCount = max(0, lineCount - visibleLineLimit)

        VStack(alignment: .leading, spacing: 6) {
            if showsChromeHeader {
                HStack(spacing: 6) {
                    Image(systemName: "arrow.left.arrow.right")
                        .font(MokunType.glyph(MokunIconSize.chat(fontSize, offset: -4), weight: .medium))
                        .foregroundStyle(MokunTheme.inkMuted)
                        .accessibilityHidden(true)
                    Text(preview.path)
                        .font(MokunType.chatUi(fontSize))
                        .foregroundStyle(MokunTheme.inkMuted)
                        .lineLimit(1)
                        .truncationMode(.middle)
                    DiffStatBadges(additions: preview.additions, deletions: preview.deletions)
                    Spacer(minLength: 0)
                    if sideBySideFits && showsLayoutToggle { layoutToggle }
                }
            } else if sideBySideFits && showsLayoutToggle {
                HStack {
                    Spacer(minLength: 0)
                    layoutToggle
                }
            }

            Group {
                if usesSideBySide {
                    VStack(alignment: .leading, spacing: 8) {
                        ForEach(preview.hunks.indices, id: \.self) { index in
                            if rowCounts[index] > 0 {
                                ToolDiffHunkView(
                                    hunk: preview.hunks[index], rowCount: rowCounts[index], columnWidth: columnWidth,
                                    lineLimit: truncatesLongLines ? 2 : nil, language: language)
                            }
                        }
                    }
                    .padding(8)
                    .frame(maxWidth: .infinity, alignment: .leading)
                } else {
                    VStack(alignment: .leading, spacing: 8) {
                        ForEach(preview.hunks.indices, id: \.self) { index in
                            if rowCounts[index] > 0 {
                                ToolDiffUnifiedHunkView(
                                    hunk: preview.hunks[index], rowCount: rowCounts[index], language: language)
                            }
                        }
                    }
                    .padding(8)
                    .frame(maxWidth: .infinity, alignment: .leading)
                }
            }
            .background(MokunTheme.panelBackground.opacity(MokunOpacity.tintStrong), in: RoundedRectangle(cornerRadius: MokunRadius.row, style: .continuous))
            .overlay(
                RoundedRectangle(cornerRadius: MokunRadius.row, style: .continuous)
                    .stroke(MokunTheme.borderSoft.opacity(MokunOpacity.dimmed), lineWidth: 0.8)
            )
            .diffTextSelection()

            if remainingLineCount > 0 {
                Button {
                    visibleLineLimit = min(lineCount, visibleLineLimit * 2)
                } label: {
                    Label(
                        remainingLineCount <= visibleLineLimit
                            ? String(localized: "Show remaining \(remainingLineCount) lines")
                            : String(localized: "Show next \(visibleLineLimit) lines · \(remainingLineCount) remaining"),
                        systemImage: "chevron.down"
                    )
                    .font(MokunType.chatUi(fontSize))
                }
                .buttonStyle(.plain)
                .foregroundStyle(MokunTheme.inkMuted)
                .padding(.leading, 8)
                .accessibilityHint("Loads more lines from the complete diff preview")
            }
        }
        .padding(.vertical, showsChromeHeader ? 4 : 0)
        .onGeometryChange(for: CGFloat.self) { proxy in
            proxy.size.width
        } action: { width in
            availableWidth = width
        }
        .onChange(of: preview.id) { _, _ in
            visibleLineLimit = ToolDiffRenderWindow.initialLineCount
        }
    }

    private var layoutToggle: some View {
        Button {
            prefersSideBySide.toggle()
        } label: {
            Image(systemName: prefersSideBySide ? "rectangle.split.2x1" : "list.bullet")
                .font(MokunType.glyph(MokunIconSize.chat(fontSize, offset: -4), weight: .medium))
                .foregroundStyle(MokunTheme.inkMuted)
                .accessibilityHidden(true)
        }
        .buttonStyle(.plain)
        .help(prefersSideBySide ? String(localized: "Switch to inline diff") : String(localized: "Switch to side-by-side diff"))
        .accessibilityLabel(prefersSideBySide ? String(localized: "Inline diff") : String(localized: "Side-by-side diff"))
    }
}

enum ToolDiffMetrics {
    /// Two flexible columns — Cursor-like side-by-side once the chat pane can hold them.
    static let sideBySideMinWidth: CGFloat = 520
    static let minColumnWidth: CGFloat = 220
    static let fallbackColumnWidth: CGFloat = 280
}

/// Unified diff rows — wrap instead of truncating, so long lines stay readable
/// in a narrow pane without a horizontal scroller.
private struct ToolDiffUnifiedHunkView: View {
    let hunk: ToolDiffHunk
    let rowCount: Int
    let language: String
    @Environment(\.chatFontSize) private var fontSize
    @State private var colors = DiffSyntaxColors()

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            ToolDiffHunkHeader(hunk: hunk)

            ForEach(hunk.unifiedLines.prefix(rowCount)) { entry in
                HStack(alignment: .top, spacing: 6) {
                    Text(verbatim: "\(entry.line.number)")
                        .lineLimit(1)
                        .font(MokunType.chatMono(fontSize, offset: -4, min: MokunType.sectionLabel, max: MokunType.caption))
                        .foregroundStyle(MokunTheme.inkMuted.opacity(MokunOpacity.dimmed))
                        .frame(width: 34, alignment: .trailing)

                    Text(entry.marker)
                        .font(MokunType.chatMono(fontSize, offset: -4, min: MokunType.sectionLabel, max: MokunType.caption, weight: .semibold))
                        .foregroundStyle(foreground(entry.line))
                        .frame(width: 8, alignment: .leading)

                    (colors.text(entry.line).map { Text($0) } ?? Text(entry.line.text))
                        .font(MokunType.chatMono(fontSize, offset: -4, min: MokunType.sectionLabel, max: MokunType.caption))
                        .foregroundStyle(foreground(entry.line))
                        .fixedSize(horizontal: false, vertical: true)
                        .frame(maxWidth: .infinity, alignment: .leading)
                }
                .padding(.horizontal, 8)
                .padding(.vertical, 2)
                .frame(maxWidth: .infinity, alignment: .leading)
                .background(background(entry.line))
                .changeCommentTarget(entry.line)
                ChangeCommentSlot(lines: [entry.line])
            }
        }
        .clipShape(RoundedRectangle(cornerRadius: MokunRadius.toolbarButton, style: .continuous))
        .overlay(
            RoundedRectangle(cornerRadius: MokunRadius.toolbarButton, style: .continuous)
                .stroke(MokunTheme.borderSoft.opacity(MokunOpacity.dimmed), lineWidth: 0.8)
        )
        .diffSyntaxColors($colors, rows: Array(hunk.rows.prefix(rowCount)), language: language)
    }

    private func background(_ line: ToolDiffLine) -> Color {
        switch line.kind {
        case .removed: return MokunTheme.danger.opacity(MokunOpacity.tint)
        case .added: return MokunTheme.success.opacity(MokunOpacity.tint)
        case .context: return Color.clear
        }
    }

    private func foreground(_ line: ToolDiffLine) -> Color {
        switch line.kind {
        case .removed: return MokunTheme.danger.opacity(MokunOpacity.nearSolid)
        case .added: return MokunTheme.success.opacity(MokunOpacity.nearSolid)
        case .context: return MokunTheme.inkSecondary
        }
    }
}

private struct ToolDiffHunkView: View {
    let hunk: ToolDiffHunk
    let rowCount: Int
    let columnWidth: CGFloat
    let lineLimit: Int?
    let language: String
    @Environment(\.chatFontSize) private var fontSize
    @State private var colors = DiffSyntaxColors()

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            ToolDiffHunkHeader(hunk: hunk)

            HStack(spacing: 0) {
                columnTitle(String(localized: "Before"))
                columnTitle(String(localized: "After"))
            }

            ForEach(hunk.rows.prefix(rowCount)) { row in
                HStack(spacing: 0) {
                    ToolDiffCell(line: row.before, colored: row.before.flatMap { colors.text($0, side: .before) }, side: .before, columnWidth: columnWidth, lineLimit: lineLimit)
                        .changeCommentTarget(row.commentLine(at: row.before))
                    ToolDiffCell(line: row.after, colored: row.after.flatMap { colors.text($0, side: .after) }, side: .after, columnWidth: columnWidth, lineLimit: lineLimit)
                        .changeCommentTarget(row.after)
                }
                ChangeCommentSlot(lines: row.commentLines)
            }
        }
        .clipShape(RoundedRectangle(cornerRadius: MokunRadius.toolbarButton, style: .continuous))
        .overlay(
            RoundedRectangle(cornerRadius: MokunRadius.toolbarButton, style: .continuous)
                .stroke(MokunTheme.borderSoft.opacity(MokunOpacity.dimmed), lineWidth: 0.8)
        )
        .diffSyntaxColors($colors, rows: Array(hunk.rows.prefix(rowCount)), language: language)
    }

    private func columnTitle(_ text: String) -> some View {
        Text(text)
            .font(MokunType.chatChrome(fontSize, offset: -4, min: MokunType.sectionLabel, max: MokunType.caption, weight: .semibold))
            .foregroundStyle(MokunTheme.inkMuted)
            .padding(.horizontal, 8)
            .padding(.vertical, 6)
            .frame(width: columnWidth, alignment: .leading)
            .background(MokunTheme.panelMuted.opacity(MokunOpacity.dimmed))
    }
}

private struct ToolDiffCell: View {
    let line: ToolDiffLine?
    let colored: AttributedString?
    let side: DiffSyntaxColors.Side
    let columnWidth: CGFloat
    let lineLimit: Int?
    @Environment(\.chatFontSize) private var fontSize

    var body: some View {
        HStack(alignment: .firstTextBaseline, spacing: 6) {
            Text(line.map { "\($0.number)" } ?? "")
                .font(MokunType.chatMono(fontSize, offset: -4, min: MokunType.sectionLabel, max: MokunType.caption))
                .foregroundStyle(MokunTheme.inkMuted)
                .frame(width: 34, alignment: .trailing)

            (colored.map { Text($0) } ?? Text(line?.text ?? ""))
                .font(MokunType.chatMono(fontSize, offset: -4, min: MokunType.sectionLabel, max: MokunType.caption))
                .foregroundStyle(foreground)
                .lineLimit(lineLimit)
                .truncationMode(.tail)
                .fixedSize(horizontal: false, vertical: lineLimit == nil)
                .frame(maxWidth: .infinity, alignment: .leading)
        }
        .padding(.horizontal, 8)
        .padding(.vertical, 4)
        .frame(width: columnWidth, alignment: .leading)
        .background(background)
        .overlay(alignment: .trailing) {
            if side == .before {
                Rectangle()
                    .fill(MokunTheme.borderSoft.opacity(MokunOpacity.dimmed))
                    .frame(width: 1)
            }
        }
    }

    private var background: Color {
        guard let line else { return MokunTheme.panelBackground.opacity(MokunOpacity.tintStrong) }
        switch line.kind {
        case .removed:
            return MokunTheme.danger.opacity(MokunOpacity.tint)
        case .added:
            return MokunTheme.success.opacity(MokunOpacity.tint)
        case .context:
            return MokunTheme.panelBackground.opacity(MokunOpacity.faint)
        }
    }

    private var foreground: Color {
        guard let line else { return MokunTheme.inkMuted.opacity(MokunOpacity.tintStrong) }
        switch line.kind {
        case .removed:
            return MokunTheme.danger.opacity(MokunOpacity.nearSolid)
        case .added:
            return MokunTheme.success.opacity(MokunOpacity.nearSolid)
        case .context:
            return MokunTheme.inkSecondary
        }
    }
}

/// The file edit an approval asks about: every file's diff one after the other, scrolling past `maxHeight`
/// so the answers below stay in reach.
struct PermissionDiffBox: View {
    let files: [ToolDiffPreviewData]
    let maxHeight: CGFloat

    var body: some View {
        ClampedHeightLayout(maxHeight: maxHeight) {
            ScrollView(.vertical) {
                VStack(alignment: .leading, spacing: 8) {
                    ForEach(files) { ToolDiffPreview(preview: $0) }
                }
                .frame(maxWidth: .infinity, alignment: .leading)
            }
            .scrollBounceBehavior(.basedOnSize)
        }
    }
}

/// The last parsed ask: the card is redrawn far more often than its diff changes.
final class PermissionDiffMemo {
    private var last: (diff: String, files: [ToolDiffPreviewData])?

    func files(_ diff: String) -> [ToolDiffPreviewData] {
        if let last, last.diff == diff { return last.files }
        let files = PermissionCardContent.parse(diff)
        last = (diff, files)
        return files
    }
}

/// Takes one hunk of a diff back. Set around a diff whose hunks can be discarded.
struct DiffHunkDiscard {
    let discard: @MainActor @Sendable (ToolDiffHunk) -> Void
}

private struct DiffHunkDiscardKey: EnvironmentKey {
    static let defaultValue: DiffHunkDiscard? = nil
}

extension EnvironmentValues {
    var diffHunkDiscard: DiffHunkDiscard? {
        get { self[DiffHunkDiscardKey.self] }
        set { self[DiffHunkDiscardKey.self] = newValue }
    }
}

private struct ToolDiffHunkHeader: View {
    let hunk: ToolDiffHunk
    @Environment(\.chatFontSize) private var fontSize
    @Environment(\.diffHunkDiscard) private var discard

    var body: some View {
        HStack(spacing: 8) {
            Text(hunk.header)
                .font(MokunType.chatMono(fontSize, offset: -4, min: MokunType.sectionLabel, max: MokunType.caption, weight: .medium))
                .foregroundStyle(MokunTheme.accent.opacity(MokunOpacity.nearSolid))
                .padding(.vertical, 6)
                .frame(maxWidth: .infinity, alignment: .leading)
            if let discard {
                Button { discard.discard(hunk) } label: {
                    MokunSymbolImage(name: "arrow.uturn.backward", pointSize: MokunIconSize.inline, weight: .semibold)
                        .foregroundStyle(MokunTheme.danger.opacity(MokunOpacity.nearSolid))
                }
                .buttonStyle(MokunIconButtonStyle(size: 22, cornerRadius: MokunRadius.segment))
                .focusable(false)
                .help("Discard this hunk")
                .accessibilityLabel("Discard this hunk")
            }
        }
        .padding(.horizontal, 8)
        .background(MokunTheme.panelMuted.opacity(MokunOpacity.dimmed))
    }
}
