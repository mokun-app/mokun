// Models/MokunModels+AgentStateMerge.swift
// Snapshot reconciliation for AgentState, split out of MokunModels+AgentState.swift.

import MokunGUIKit
import Foundation

/// Reconciles an incoming full `AgentState` snapshot against the current one.
///
/// Class of concern: a reconnecting client must not let a fresh runtime's thin
/// post-restart snapshot blank a richer local transcript — but a deliberate
/// Same-process state change (clear, switch, trim) is always authoritative. The
/// signal is the runtime process id, not a message-count guess or a
/// restore-notice string match.
enum AgentStateMerge {
    /// True when the incoming snapshot comes from a *restarted* runtime that has
    /// not yet re-restored this session (thinner history for the same session).
    /// The caller then keeps the local messages and adopts every other (live)
    /// field from `incoming`.
    static func shouldKeepLocalTranscript(previous: AgentState, incoming: AgentState) -> Bool {
        let sessionChanged = previous.sessionId != incoming.sessionId
        let runtimeRestarted =
            previous.runtimeInstanceId != nil
            && incoming.runtimeInstanceId != nil
            && previous.runtimeInstanceId != incoming.runtimeInstanceId
        return runtimeRestarted
            && !sessionChanged
            && incoming.messages.count < previous.messages.count
    }

    /// Merge for an older page (`fetchOlderMessages`): keep the local transcript
    /// as the union, the newly received projection winning duplicate ids, so a
    /// page cannot discard the range the wire viewport carries. Full frames use
    /// `messagesApplyingFrame` instead — the runtime is authoritative for its
    /// window there, which a union would not honor.
    /// A page the local rows do not reach (`localReachesWindow`) stands
    /// alone: older paging continues from the oldest local order, so a hole
    /// between two ranges would never be refetched.
    ///
    /// Client-only optimistic user rows (`ChatInputOptimisticState`) share the
    /// wire id shape but are minted before the runtime commits — drop them once
    /// an authoritative row with the same order + text arrives.
    static func messagesPreservingExpandedOlder(
        previous: [StoreMessage],
        incoming: [StoreMessage]
    ) -> [StoreMessage] {
        // Older-page paging is a strict prepend. Preserve the already sorted
        // viewport without rebuilding a dictionary and sorting its full history.
        if let firstPrevious = previous.first,
           let lastIncoming = incoming.last,
           lastIncoming.order < firstPrevious.order,
           zip(previous, previous.dropFirst()).allSatisfy({ left, right in left.order <= right.order }),
           zip(incoming, incoming.dropFirst()).allSatisfy({ left, right in left.order <= right.order }) {
            let previousIds = Set(previous.map(\.id))
            if incoming.allSatisfy({ !previousIds.contains($0.id) }) {
                return incoming + previous
            }
        }
        let kept = localReachesWindow(local: previous, incoming: incoming) ? previous : []
        var byId: [String: StoreMessage] = [:]
        for message in kept { byId[message.id] = message }
        for message in incoming { byId[message.id] = message }
        let merged = byId.values.sorted { $0.order < $1.order }
        return reconcilingOptimisticUserPlaceholders(
            merged: merged,
            before: kept,
            authoritative: incoming
        )
    }

    /// Whether local rows older than a newest-window frame may stay: only when
    /// the local transcript reaches into the window (its newest order is inside
    /// the window, or a row is shared), so the union is contiguous. A frame
    /// without rows says nothing about the range and keeps local.
    static func localReachesWindow(local: [StoreMessage], incoming: [StoreMessage]) -> Bool {
        guard let windowStart = incoming.map(\.order).min() else { return true }
        if let localEnd = local.map(\.order).max(), localEnd >= windowStart { return true }
        let incomingIds = Set(incoming.map(\.id))
        return local.contains { incomingIds.contains($0.id) }
    }

    /// Strip optimistic user placeholders after an authoritative upsert (older
    /// page merge or `messagesDelta`). Placeholders end the transcript and are
    /// numbered `last.order + 1`, while the runtime's orders are monotonic but
    /// not consecutive, so a newly arrived user row of the same text at the
    /// placeholder's order or later replaces it. Each arrival replaces at most
    /// one placeholder, newest first; a user row followed by anything else is
    /// committed and never a placeholder.
    static func reconcilingOptimisticUserPlaceholders(
        merged: [StoreMessage],
        before: [StoreMessage],
        authoritative: [StoreMessage]
    ) -> [StoreMessage] {
        let beforeIds = Set(before.map(\.id))
        let authoritativeIds = Set(authoritative.map(\.id))
        var arrivals = authoritative
            .filter { $0.role == .user && !beforeIds.contains($0.id) }
            .sorted { $0.order < $1.order }
        guard !arrivals.isEmpty else { return merged }

        let candidates = before.reversed()
            .prefix(while: { $0.role == .user })
            .filter { !authoritativeIds.contains($0.id) }
        var dropIds = Set<String>()
        for candidate in candidates {
            guard let match = arrivals.firstIndex(where: {
                $0.order >= candidate.order && $0.text == candidate.text
            }) else { continue }
            arrivals.remove(at: match)
            dropIds.insert(candidate.id)
        }
        guard !dropIds.isEmpty else { return merged }
        return merged.filter { !dropIds.contains($0.id) }
    }

    /// The transcript after a full frame (also the one that settles an
    /// optimistic switch): the frame is authoritative from its first row on —
    /// rows the runtime deleted inside its window must not return — and rows
    /// strictly older than that stay from `local` (pages the user had expanded)
    /// when local reaches the frame; a stale local that does not touch it is
    /// dropped. A budget-fit frame can carry no rows while older ones exist; it
    /// keeps what is painted. Optimistic user rows the runtime has not committed
    /// yet survive after the window (`uncommittedUserRows`).
    static func messagesApplyingFrame(
        local: [StoreMessage],
        incoming: [StoreMessage],
        olderAvailable: Bool
    ) -> [StoreMessage] {
        guard let firstOrder = incoming.map(\.order).min() else {
            return olderAvailable ? local : []
        }
        guard localReachesWindow(local: local, incoming: incoming) else { return incoming }
        return local.filter { $0.order < firstOrder }
            + incoming
            + uncommittedUserRows(local: local, incoming: incoming)
    }

    /// Client-only optimistic user rows (`ChatInputOptimisticState`) that the
    /// frame is too early for: the user rows ending `local`, newer than every
    /// incoming row, that no *new* incoming user row with the same text has
    /// replaced. Anything else in the window the frame omitted was deleted.
    private static func uncommittedUserRows(
        local: [StoreMessage],
        incoming: [StoreMessage]
    ) -> [StoreMessage] {
        guard let newest = incoming.map(\.order).max() else { return [] }
        let localIds = Set(local.map(\.id))
        let incomingIds = Set(incoming.map(\.id))
        var committedTexts = incoming
            .filter { $0.role == .user && !localIds.contains($0.id) }
            .map(\.text)
        let tail = Array(local.reversed().prefix(while: { $0.role == .user }).reversed())
        return tail.filter { row in
            guard row.order > newest, !incomingIds.contains(row.id) else { return false }
            guard let match = committedTexts.firstIndex(of: row.text) else { return true }
            committedTexts.remove(at: match)
            return false
        }
    }

    /// Matches runtime `WIRE_MESSAGE_VIEWPORT` in `transcript-viewport.ts`.
    static let wireMessageViewport = 120

    /// Once the client exhausted older pages (`transcriptOlderAvailable == false`),
    /// viewport snapshots keep advertising `true` — do not re-arm the loader.
    /// A merge that dropped the local rows yields exactly the incoming rows
    /// (`mergedMessageCount == incoming.messages.count`), so the incoming flag wins.
    static func transcriptOlderAvailable(
        previous: AgentState,
        incoming: AgentState,
        mergedMessageCount: Int
    ) -> Bool {
        if previous.sessionId == incoming.sessionId,
           !previous.transcriptOlderAvailable,
           mergedMessageCount > incoming.messages.count {
            return false
        }
        return incoming.transcriptOlderAvailable
    }

    /// Patch path of the same rule. Default `false` (field missed on open) must
    /// still accept the first `true`. Exhausted `false` after prepends is a
    /// local transcript longer than one wire window.
    static func transcriptOlderAvailableApplyingPatch(
        previousFlag: Bool,
        incomingFlag: Bool,
        localMessageCount: Int
    ) -> Bool {
        if !incomingFlag { return false }
        if previousFlag { return true }
        return localMessageCount <= wireMessageViewport
    }
}

