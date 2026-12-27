import MokunGUIKit
import Foundation

// MARK: - Expand body (`MessagePresentation.detail`)

extension StepDetail {
    /// The facts the list does not already show as a record's name or address.
    var unlistedFacts: [StepDetailFact] {
        let listed = Set((list?.records ?? []).flatMap { [$0.title, $0.url].compactMap { $0 } })
        return (facts ?? []).filter { !listed.contains($0.value) }
    }

    /// Compact density keeps facts, checks and the failure; output blocks and pictures are dropped.
    var factsAndFailure: StepDetail? {
        let kept = StepDetail(facts: facts, checks: checks, list: list, findings: findings, failure: failure, failureTruncated: failureTruncated)
        return kept.hasFacts || kept.hasChecks || kept.list != nil || kept.hasFindings || kept.hasFailure ? kept : nil
    }
}

// MARK: - Turn tool row policy (single owner: collapsed vs expand)

/// What the expand panel renders. `.none` means the row is not expandable.
enum TurnToolExpandKind: Equatable {
    case none
    case thinking(full: String)
    case diff
    /// The runtime's typed body: failure, facts, checks, list, output, pictures. A running row opens
    /// the same body with its command and what it printed so far.
    case detail(StepDetail)
}

/// Collapsed rail line + expand eligibility — one plane for every tool/thought row.
struct TurnToolRowPolicy: Equatable {
    let collapsedDetail: String?
    let expandKind: TurnToolExpandKind

    var isExpandable: Bool {
        switch expandKind {
        case .none:
            return false
        case .thinking(let full):
            guard let collapsed = collapsedDetail?.trimmingCharacters(in: .whitespacesAndNewlines),
                  !collapsed.isEmpty else {
                return full.count > 96
            }
            return full.count > collapsed.count + 24
        case .diff, .detail:
            return true
        }
    }
}
