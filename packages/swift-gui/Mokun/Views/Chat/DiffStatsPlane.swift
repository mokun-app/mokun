import Foundation

/// Which write rows Review can hydrate into hunk trees, on demand.
enum DiffStatsPlane {
    /// Message ids whose heavy `diff` / text can produce a Review-sheet hunk tree.
    struct HydrationSource: Hashable, Identifiable {
        var id: String { messageId }
        let messageId: String
        let toolName: String?
        let pathHint: String?
    }

    /// The trimmed file a write-tool message touches, nil when the message is no
    /// write tool; an empty path means a write whose target the wire omitted.
    static func writeTarget(of msg: StoreMessage) -> String? {
        guard msg.isTool || msg.toolName != nil else { return nil }
        guard msg.presentation?.countsInDiff == true else { return nil }
        return (msg.presentation?.targetPath ?? msg.presentation?.subtitle)?
            .trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
    }

    /// The hydration source for `msg` when it is a write tool. Every write of a file counts: the
    /// first alone would show a draft a later one replaced.
    static func hydrationSource(for msg: StoreMessage) -> HydrationSource? {
        guard let path = writeTarget(of: msg) else { return nil }
        return HydrationSource(messageId: msg.id, toolName: msg.toolName, pathHint: path.isEmpty ? nil : path)
    }

    /// Write-tool messages in `(lower, upper)` order that Review can hydrate on demand.
    static func hydrationSources(
        in messages: [StoreMessage],
        lowerOrder: Int,
        upperOrder: Int
    ) -> [HydrationSource] {
        messages
            .filter { $0.order > lowerOrder && $0.order < upperOrder && $0.audience != .control }
            .compactMap(hydrationSource(for:))
    }
}
