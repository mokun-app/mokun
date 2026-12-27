import MokunGUIKit
import Foundation

// MARK: - Runtime expand body (`MessagePresentation.detail`)

/// One labelled fact of a tool result, already in the UI language.
struct StepDetailFact: Codable, Hashable {
    let label: String
    let value: String
}

/// One verified check of a result (runtime `StepDetailCheck`); failed ones come first.
struct StepDetailCheck: Codable, Hashable {
    let label: String
    let passed: Bool
    /// The label is a selector or expression, drawn monospaced.
    var code: Bool? = nil
    /// Why a failed check failed, one line.
    var note: String? = nil
}

/// One record of a listed result: its name and a few readable values.
struct StepDetailRecord: Codable, Hashable {
    struct Field: Codable, Hashable {
        let label: String
        let value: String
    }

    let title: String
    var fields: [Field]? = nil
    /// A short excerpt of the page.
    var snippet: String? = nil
    /// The page this record opens: its title is a link, `site` (its host) sits quietly after it.
    var url: String? = nil
    var site: String? = nil
}

/// A result that lists records, read for people; `rawLabel` reveals the verbatim output.
struct StepDetailList: Codable, Hashable {
    let records: [StepDetailRecord]
    var moreLabel: String? = nil
    let rawLabel: String
}

/// Verbatim output cut to a preview; `fetchMessageDetails` returns it whole.
struct StepDetailOutput: Codable, Hashable {
    let preview: String
    let truncated: Bool
    var command: String? = nil
    var exitCode: Int? = nil
    /// Set when the output is verbatim data behind a control of its own, with or without a list.
    var rawLabel: String? = nil
}

/// What a finished tool row shows when it opens (runtime `StepDetail`).
struct StepDetail: Codable, Hashable {
    var facts: [StepDetailFact]? = nil
    var checks: [StepDetailCheck]? = nil
    var list: StepDetailList? = nil
    /// What a research run found, one line each.
    var findings: [String]? = nil
    var output: StepDetailOutput? = nil
    var failure: String? = nil
    var failureTruncated: Bool? = nil
    var images: [String]? = nil

    /// The failure's own first line: the row says what really went wrong, not a stock sentence. A run
    /// whose failed check says why carries no failure text: that check's reason is the line, after its
    /// label unless the label is code.
    var failureHeadline: String? {
        let line = failure?.split(whereSeparator: \.isNewline).first
            .map { $0.trimmingCharacters(in: .whitespaces) }
        if let line, !line.isEmpty { return line }
        guard let check = checks?.first(where: { !$0.passed && !($0.note ?? "").isEmpty }),
              let note = check.note else { return nil }
        return check.code == true ? note : "\(check.label): \(note)"
    }

    /// The raw control's label when the output sits behind it; `nil` when it is shown directly.
    var rawControlLabel: String? {
        StepDetailRawControl.label(
            hasOutput: output != nil,
            hasList: list != nil,
            outputRawLabel: output?.rawLabel,
            listRawLabel: list?.rawLabel
        )
    }

    var hasFacts: Bool { !(facts ?? []).isEmpty }
    var hasChecks: Bool { !(checks ?? []).isEmpty }
    var hasFailure: Bool { !(failure ?? "").isEmpty }
    var hasPictures: Bool { !(images ?? []).isEmpty }
    var hasFindings: Bool { !(findings ?? []).isEmpty }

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

    var hasBody: Bool { hasFacts || hasChecks || list != nil || hasFindings || hasFailure || output != nil || hasPictures }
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
