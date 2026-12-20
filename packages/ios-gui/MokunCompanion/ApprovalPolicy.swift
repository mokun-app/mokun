import Foundation

/// What the person decided on the card.
enum ApprovalDecision: Equatable {
    case deny
    case allowOnce
    case allow(PermissionAlwaysOption)
}

/// What came of an answer, for the one line the chat shows when it did not simply work.
enum ApprovalOutcome: Equatable {
    case answered
    /// The other answerer (the Mac) got there first; the card is already gone.
    case stale
    /// Allowed, but the remember step was refused, so it applies once.
    case allowedOnlyOnce
    case failed(reason: String)
}

/// How the card reads and which buttons it offers, derived from the parked ask alone.
struct ApprovalChoices: Equatable {
    enum Kind: Equatable {
        case command
        /// A dry run's question about one MCP tool: allow runs it for real, deny skips it.
        case dryRun
        /// The runtime refuses to run it (a secret write); there is no Allow at all.
        case refused
    }

    let kind: Kind
    let canAllow: Bool
    /// Safety-flagged: Deny is the emphasised button, Allow the destructive-role one.
    let denyIsDefault: Bool
    /// The scopes the runtime offered, in its order; none for a flagged call, a refusal, a dry run or a forced ask.
    let remember: [PermissionAlwaysOption]

    /// The one scope "Always" grants on the first tap; several open a menu of them (as on the Mac).
    var directRemember: PermissionAlwaysOption? { remember.count == 1 ? remember.first : nil }

    static func make(for ask: PendingPermission) -> ApprovalChoices {
        let level = ask.safetyLevel ?? ""
        let kind: Kind = level == "secret_write" ? .refused : (ask.dryRun != nil ? .dryRun : .command)
        return ApprovalChoices(
            kind: kind, canAllow: kind != .refused, denyIsDefault: ask.isSafetyFlagged,
            remember: ask.presentation?.alwaysOptions ?? [])
    }
}
