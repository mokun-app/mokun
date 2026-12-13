import Foundation
import MokunGUIKit

/// Diff-Stats Plane — open/rail vs expand fidelity for write-tool +/− chips.
///
/// Policy lives in `MokunGUIKit.DiffStatsPlane`. This wrapper binds app types
/// (`StoreMessage`, `MessagePresentation`, `ToolDiffPreviewData`) to that plane.
enum DiffStatsPlane {
    /// Message ids whose heavy `diff` / text can produce a Review-sheet hunk tree.
    struct HydrationSource: Hashable, Identifiable {
        var id: String { messageId }
        let messageId: String
        let toolName: String?
        let pathHint: String?
    }

    /// Badge counts for the activity rail and turn collapse — no text walk when deferred.
    static func resolveRailStats(
        toolName: String?,
        text: String,
        textDeferred: Bool?,
        presentation: MessagePresentation
    ) -> (additions: Int?, deletions: Int?) {
        MokunGUIKit.DiffStatsPlane.resolveRailStats(
            toolName: toolName,
            textDeferred: textDeferred,
            presentationAdditions: presentation.additions,
            presentationDeletions: presentation.deletions,
            iconIsWrite: presentation.icon == .write,
            legacyLineCounts: {
                ToolDiffPreviewData.lineCounts(
                    toolName: toolName,
                    text: text,
                    structuredDiff: presentation.diff
                )
            }
        )
    }

    static func resolveRailStats(
        for message: StoreMessage,
        presentation: MessagePresentation
    ) -> (additions: Int?, deletions: Int?) {
        resolveRailStats(
            toolName: message.toolName,
            text: message.text,
            textDeferred: message.textDeferred,
            presentation: presentation
        )
    }

    /// The trimmed file a write-tool message touches, nil when the message is no
    /// write tool; an empty path means a write whose target the wire omitted.
    static func writeTarget(of msg: StoreMessage) -> String? {
        guard msg.isTool || msg.toolName != nil else { return nil }
        let isWrite =
            MokunGUIKit.DiffStatsPlane.isDiffStatTool(msg.toolName)
            || msg.presentation?.icon == .write
        guard isWrite else { return nil }
        return (msg.presentation?.targetPath ?? msg.presentation?.subtitle)?
            .trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
    }

    /// The hydration source for `msg` when it is a write tool whose path is new;
    /// pathless writes always count, repeated paths hydrate once.
    static func hydrationSource(for msg: StoreMessage, seenPaths: inout Set<String>) -> HydrationSource? {
        guard let path = writeTarget(of: msg) else { return nil }
        if !path.isEmpty, !seenPaths.insert(path).inserted { return nil }
        return HydrationSource(messageId: msg.id, toolName: msg.toolName, pathHint: path.isEmpty ? nil : path)
    }

    /// Write-tool messages in `(lower, upper)` order that Review can hydrate on demand.
    static func hydrationSources(
        in messages: [StoreMessage],
        lowerOrder: Int,
        upperOrder: Int
    ) -> [HydrationSource] {
        var sources: [HydrationSource] = []
        var seenPaths = Set<String>()
        for msg in messages where msg.order > lowerOrder && msg.order < upperOrder {
            if let source = hydrationSource(for: msg, seenPaths: &seenPaths) { sources.append(source) }
        }
        return sources
    }
}
