// Models/MokunModels+ApprovalMode.swift
// Session approval mode (runtime `permissions/approval-mode.ts`): how much the
// agent may do in this chat without a dialog. The runtime owns the semantics;
// the Mac only renders the current mode, switches it via `setApprovalMode`,
// and offers "Approve plan" when a plan-mode answer is waiting.

import Foundation

enum ApprovalMode: String, CaseIterable, Codable, Identifiable {
    /// File edits ask too.
    case ask
    /// Default: in-workspace edits and sandboxed commands run; flagged or
    /// unsandboxed commands and other risky actions ask.
    case acceptEdits = "accept-edits"
    /// Medium-risk calls run without a dialog; destructive / secret shell still asks.
    case fullAuto = "full-auto"
    /// Read-only: every mutating call is refused, the model answers with a plan.
    case plan

    static let runtimeDefault: ApprovalMode = .acceptEdits

    var id: String { rawValue }

    /// The mode Shift+Tab goes to; the same round in every client. Full auto is not in it: nobody stops
    /// the questions by a key press too many, only by choosing it.
    var next: ApprovalMode {
        switch self {
        case .acceptEdits: return .plan
        case .plan: return .ask
        case .ask, .fullAuto: return .acceptEdits
        }
    }

    /// Missing (older runtime) or unknown (newer runtime) values fall back to
    /// the runtime default instead of dropping the whole state snapshot.
    static func decode(_ raw: String?) -> ApprovalMode {
        raw.flatMap(ApprovalMode.init(rawValue:)) ?? runtimeDefault
    }

    var title: String {
        switch self {
        case .ask: return String(localized: "Ask before edits")
        case .acceptEdits: return String(localized: "Accept edits")
        case .fullAuto: return String(localized: "Full auto")
        case .plan: return String(localized: "Plan", comment: "Approval mode name")
        }
    }

    var subtitle: String {
        switch self {
        case .ask: return String(localized: "Every file edit asks for approval first")
        case .acceptEdits: return String(localized: "File edits, deletes and sandboxed commands run; riskier actions ask")
        case .fullAuto: return String(localized: "Runs without dialogs; destructive or secret commands still ask")
        case .plan: return String(localized: "Read-only — the agent answers with a plan, changes nothing")
        }
    }

    var systemImage: String {
        switch self {
        case .ask: return "hand.raised"
        case .acceptEdits: return "checkmark.shield"
        case .fullAuto: return "bolt"
        case .plan: return "list.bullet.clipboard"
        }
    }
}

/// The plan card's decision, sent through the runtime-owned `resolvePlanApproval`.
enum PlanApprovalDecision: String, Sendable {
    case approve
    case requestChanges = "request_changes"
}

/// Which plan card may be answered. The runtime retires older marks and drops
/// them with the mode, but a snapshot or an old transcript can still carry
/// them: the card shows on the newest marked turn, in plan mode, only.
enum PlanApprovalVisibility {
    static func answerableMessageId(in messages: [StoreMessage], approvalMode: ApprovalMode) -> String? {
        guard approvalMode == .plan else { return nil }
        return messages.last(where: { $0.planApproval == true })?.id
    }

    static func isAnswerable(
        messageId: String,
        in messages: [StoreMessage],
        approvalMode: ApprovalMode
    ) -> Bool {
        answerableMessageId(in: messages, approvalMode: approvalMode) == messageId
    }
}

/// One step of a plan awaiting approval (runtime `contracts/store-message.ts`).
struct PlanStep: Codable, Hashable, Identifiable {
    let id: String
    let title: String
}
