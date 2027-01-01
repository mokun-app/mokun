import Foundation

/// The chrome words of a run row and its rounds, shared by the Mac and the Companion.
public enum RailRunLabels {
    public static func edits(_ count: Int) -> String {
        String(localized: "\(count) edits", bundle: .module, comment: "Rail run: number of edits in a run or round")
    }

    public static func searches(_ count: Int) -> String {
        String(localized: "\(count) searches", bundle: .module, comment: "Rail run round: number of reads and searches")
    }

    public static func retries(_ count: Int) -> String {
        String(
            localized: "\(count) failed first, then worked", bundle: .module,
            comment: "Rail: failed steps that a later step retried with success, under the row that followed"
        )
    }

    public static var checkedInBrowser: String {
        String(
            localized: "Checked in browser", bundle: .module,
            comment: "Rail run round: the round ended with a successful check in the browser"
        )
    }

    public static var checked: String {
        String(
            localized: "Checked", bundle: .module,
            comment: "Rail run round: the round ended with a successful check (a verify tool, not the browser)"
        )
    }

    /// How a checked round names its check: in the browser when one of its steps used it.
    public static func checkLabel<Step: RailSnapshot>(_ steps: [Step]) -> String {
        steps.contains { $0.asRailStep.icon == .browser } ? checkedInBrowser : checked
    }

    /// "5 edits · 1 search": what a round did besides the thoughts and the check.
    public static func roundSummary(_ round: TurnGroup.Run.Round) -> String {
        var parts: [String] = []
        if round.edits > 0 { parts.append(edits(round.edits)) }
        if round.lookups > 0 { parts.append(searches(round.lookups)) }
        return parts.joined(separator: " · ")
    }
}
