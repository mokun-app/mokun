import Foundation
import os

/// Session sidebar catalog rules — scope membership and recency order.
///
/// Class of concern: the visible list must never mix workspaces, order is
/// pinned first then last-activity (ChatGPT-style), archived chats leave it for
/// the Archive page (`session-list-filing.ts` owns both), and
/// neither may be re-derived per streaming
/// patch. Keeping the whole derivation here means the view cannot reintroduce
/// count-heuristics or unscoped caches, and `SessionCatalogInputs` gives the
/// view one Equatable trigger to recompute on instead of doing the work in
/// `body` at ~20 Hz while a response streams.
enum SessionListCatalog {
    /// Everything the row list depends on. Equatable so the view recomputes on
    /// change rather than on every republish of the live agent state.
    struct Inputs: Equatable {
        var workspaceRoot: String
        var liveSessionId: String
        /// Newest user-message timestamp (ms) of the live session, or nil before the first.
        var liveLatestUserTurnMillis: TimeInterval?
        /// Live chat has a real user/assistant turn (or is mid-run) — worth a row.
        var liveHasRealContent: Bool
    }

    /// Drop rows that belong to another workspace while a project-switch fetch
    /// is in flight. Unscoped rows are only kept when they are the live id.
    static func scoped(
        _ sessions: [SessionSummary],
        workspaceRoot: String?,
        liveSessionId: String?
    ) -> [SessionSummary] {
        guard let workspaceRoot, !workspaceRoot.isEmpty else { return sessions }
        let scope = standardizedRoot(workspaceRoot)
        return sessions.filter { session in
            if let root = session.workspaceRoot, !root.isEmpty {
                return standardizedRoot(root) == scope
            }
            return session.id == liveSessionId
        }
    }

    /// The rows the sidebar owns, in display order: scoped, completed with the
    /// live chat when the server list has not caught up, recency-sorted.
    static func rows(_ sessions: [SessionSummary], inputs: Inputs) -> [SessionSummary] {
        guard !inputs.liveSessionId.isEmpty else { return [] }
        let inScope = scoped(
            sessions,
            workspaceRoot: inputs.workspaceRoot,
            liveSessionId: inputs.liveSessionId
        )
        return liveAdjusted(inScope, inputs: inputs)
    }

    /// The unarchived rows of `sessions` with the live chat's own state applied: a row for it when the
    /// list has not caught up (`inputs.workspaceRoot` is its folder), its newest user turn as recency;
    /// then the sidebar order. Scope is the caller's business: the Chat tree passes every project's rows.
    static func liveAdjusted(_ sessions: [SessionSummary], inputs: Inputs) -> [SessionSummary] {
        // An archived live chat stays filed — never re-added as a synthetic row.
        let archivedIds = Set(sessions.filter(\.isArchived).map(\.id))
        var result = sessions.filter { !$0.isArchived }

        if inputs.liveHasRealContent,
           !inputs.liveSessionId.isEmpty,
           !archivedIds.contains(inputs.liveSessionId),
           !result.contains(where: { $0.id == inputs.liveSessionId }) {
            result.insert(
                SessionSummary(
                    id: inputs.liveSessionId,
                    title: nil,
                    updatedAt: inputs.liveLatestUserTurnMillis ?? SessionSummary.nowMillis,
                    messageCount: nil,
                    projectName: inputs.workspaceRoot.isEmpty
                        ? nil
                        : URL(fileURLWithPath: inputs.workspaceRoot).lastPathComponent,
                    workspaceRoot: inputs.workspaceRoot.isEmpty ? nil : inputs.workspaceRoot
                ),
                at: 0
            )
        }

        // Reflect the active chat's latest user turn immediately, before the debounced
        // disk save writes updatedAt. A chat you just messaged in rises to the top; a
        // run's own output does not move it, and merely selecting an old chat does not
        // either, because its newest user message is still old.
        if let liveLatest = inputs.liveLatestUserTurnMillis {
            result = result.map { row in
                guard row.id == inputs.liveSessionId else { return row }
                return row.touchingRecency(now: max(row.recencyMillis, liveLatest))
            }
        }

        return sortedForSidebar(result)
    }

    /// Archived chats of the served workspace in the loaded list, the number the Archive row shows.
    static func archivedCount(_ sessions: [SessionSummary], inputs: Inputs) -> Int {
        scoped(sessions, workspaceRoot: inputs.workspaceRoot, liveSessionId: inputs.liveSessionId)
            .filter(\.isArchived).count
    }

    /// The Archive row appears only when something is archived (a chat, or in Chat a project);
    /// while the Archive page is open it stays, so the page never strands the user.
    static func showsArchiveRow(isConnected: Bool, archivedCount: Int, isArchivePageOpen: Bool) -> Bool {
        isConnected && (archivedCount > 0 || isArchivePageOpen)
    }

    /// Pinned first, each group by recency — the runtime's comparator, applied
    /// here only so the live chat's not-yet-saved activity can lift its row.
    static func sortedForSidebar(_ sessions: [SessionSummary]) -> [SessionSummary] {
        let recency = SessionSummary.sortedByRecency(sessions)
        return recency.filter(\.isPinned) + recency.filter { !$0.isPinned }
    }

    /// Sidebar label — falls back to the placeholder and repairs legacy mojibake.
    static func displayTitle(for session: SessionSummary) -> String {
        (session.title?.nilIfEmpty ?? String(localized: "Untitled chat")).repairMojibakeIfNeeded()
    }

    /// `URL.standardizedFileURL` can touch the disk; the sidebar standardizes
    /// the same few roots for every session on every recompute (one per live
    /// message), so the answers are kept.
    static func standardizedRoot(_ path: String) -> String {
        if let hit = standardizedRoots.withLock({ $0[path] }) { return hit }
        let standardized = URL(fileURLWithPath: path).standardizedFileURL.path
        standardizedRoots.withLock { cache in
            if cache.count >= 1_024 { cache.removeAll(keepingCapacity: true) }
            cache[path] = standardized
        }
        return standardized
    }

    private static let standardizedRoots = OSAllocatedUnfairLock(initialState: [String: String]())
}
