import Foundation

/// The wait between polls of a runtime state: it grows toward `ceiling` while the poll answers nothing new or
/// fails, resets when a poll changed something, and says when a run of failures should end the poll.
struct PollBackoff: Equatable {
    let start: Duration
    let ceiling: Duration
    let failureLimit: Int
    private(set) var wait: Duration
    private(set) var failures = 0

    init(start: Duration, ceiling: Duration, failureLimit: Int) {
        self.start = start
        self.ceiling = ceiling
        self.failureLimit = failureLimit
        self.wait = start
    }

    /// A poll answered; `progressed` says it brought news, which returns to the short interval.
    mutating func answered(progressed: Bool = false) {
        failures = 0
        wait = progressed ? start : min(wait * 2, ceiling)
    }

    /// A poll failed; true once `failureLimit` failures came in a row.
    mutating func failed() -> Bool {
        failures += 1
        wait = min(wait * 2, ceiling)
        return failures >= failureLimit
    }
}
