import Foundation
import SwiftUI
import MokunGUIKit

// Tool-output previews (diff / read / web), the phone's views of what
// packages/swift-gui …/{ToolDiffPreview,ToolReadPreview,ToolWebPreview}.swift draws.
// The diff parser is the Kit's. `MokunTheme`/`MokunType` resolve through the RailCompat shim.

// MARK: - Diff preview

/// A diff on the phone: one column, removed lines then added ones under each hunk's header, every line
/// wrapping in place. Side by side columns would scroll sideways and cut lines on a phone's width.
struct ToolDiffPreview: View {
    let preview: ToolDiffPreviewData
    var showsChromeHeader: Bool = true

    var body: some View {
        VStack(alignment: .leading, spacing: CompanionSpace.s6) {
            if showsChromeHeader {
                HStack(spacing: CompanionSpace.s6) {
                    Image(systemName: "arrow.left.arrow.right")
                        .companionFont(MokunType.railGlyph)
                        .foregroundStyle(MokunTheme.inkMuted)
                    Text(preview.path)
                        .companionFont(MokunType.railTitle)
                        .foregroundStyle(MokunTheme.inkMuted)
                        .lineLimit(1)
                        .truncationMode(.middle)
                    DiffStatBadges(additions: preview.additions, deletions: preview.deletions)
                    Spacer(minLength: 0)
                }
            }
            ForEach(preview.hunks) { hunk in
                ToolDiffHunkView(hunk: hunk)
            }
        }
        .padding(.vertical, showsChromeHeader ? 4 : 0)
    }
}

private struct ToolDiffHunkView: View {
    let hunk: ToolDiffHunk
    @ScaledMetric(relativeTo: .caption) private var numberWidth: CGFloat = 28

    var body: some View {
        VStack(alignment: .leading, spacing: CompanionSpace.s0) {
            Text(hunk.header)
                .companionFont(MokunType.mono(MokunType.railDetailSize, weight: .medium))
                .foregroundStyle(MokunTheme.inkMuted)
                .lineLimit(1)
                .truncationMode(.tail)
                .padding(.horizontal, CompanionSpace.s10)
                .padding(.vertical, CompanionSpace.s6)
            ForEach(hunk.unifiedLines) { entry in
                let line = entry.line
                HStack(alignment: .firstTextBaseline, spacing: CompanionSpace.s8) {
                    Text(line.number.formatted(.number.grouping(.never)))
                        .companionFont(MokunType.railMono)
                        .foregroundStyle(MokunTheme.inkMuted)
                        .frame(width: numberWidth, alignment: .trailing)
                    Text(line.text.isEmpty ? " " : line.text)
                        .companionFont(MokunType.railMono)
                        .foregroundStyle(foreground(line.kind))
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .fixedSize(horizontal: false, vertical: true)
                }
                .padding(.horizontal, CompanionSpace.s10)
                .padding(.vertical, CompanionSpace.s2)
                // Straight edges: a changed line is a band across the block, not a pill.
                .background(Rectangle().fill(background(line.kind)))
                .accessibilityElement(children: .combine)
                .accessibilityLabel(accessibilityLabel(line))
            }
        }
        .padding(.bottom, CompanionSpace.s6)
        .background(Rectangle().fill(CompanionTheme.panelMuted))
        .textSelection(.enabled)
    }

    private func background(_ kind: ToolDiffLine.Kind) -> Color {
        switch kind {
        case .removed: MokunTheme.danger.opacity(CompanionOpacity.tint)
        case .added: MokunTheme.success.opacity(CompanionOpacity.tint)
        case .context: .clear
        }
    }

    private func foreground(_ kind: ToolDiffLine.Kind) -> Color {
        switch kind {
        case .removed: MokunTheme.danger
        case .added: MokunTheme.success
        case .context: MokunTheme.inkSecondary
        }
    }

    private func accessibilityLabel(_ line: ToolDiffLine) -> String {
        switch line.kind {
        case .removed: String(localized: "Removed line \(line.number): \(line.text)")
        case .added: String(localized: "Added line \(line.number): \(line.text)")
        case .context: "\(line.number): \(line.text)"
        }
    }
}

struct ToolDiffParseKey: Hashable {
    let toolName: String?
    let text: String
    let structuredDiff: String?
}

/// Recent parses, oldest dropped first: row bodies ask on every re-evaluation, a streaming tick included.
final class ToolDiffParseCache: @unchecked Sendable {
    static let shared = ToolDiffParseCache()

    /// Diffs held at once: the open step bodies of a few turns.
    /// @provenance design
    static let capacity = 32

    private let lock = NSLock()
    private var entries: [ToolDiffParseKey: [ToolDiffPreviewData]] = [:]
    private var order: [ToolDiffParseKey] = []

    /// One preview per file the call's diff changes; empty when it carries none.
    func previews(toolName: String?, text: String, structuredDiff: String?) -> [ToolDiffPreviewData] {
        value(for: ToolDiffParseKey(toolName: toolName, text: text, structuredDiff: structuredDiff)) {
            ToolDiffPreviewData.parseAll(toolName: toolName, text: text, structuredDiff: structuredDiff)
        }
    }

    func value(for key: ToolDiffParseKey, make: () -> [ToolDiffPreviewData]) -> [ToolDiffPreviewData] {
        lock.lock()
        if let hit = entries[key] { lock.unlock(); return hit }
        lock.unlock()
        let made = make()
        lock.lock()
        defer { lock.unlock() }
        if !entries.keys.contains(key) {
            entries[key] = made
            order.append(key)
            if order.count > Self.capacity { entries.removeValue(forKey: order.removeFirst()) }
        }
        return made
    }
}
