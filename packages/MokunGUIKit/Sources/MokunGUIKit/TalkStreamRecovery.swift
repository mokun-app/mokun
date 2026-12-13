import Foundation

/// Pure decisions of talk mode's stream connection: when a lost connection is worth another attempt,
/// and what the person is told when the runtime ends the session on its own.
public enum TalkStreamRecovery {
    /// How long the runtime keeps a talk session after its consumer disconnected.
    /// @provenance contract — `speech-stream.ts` reconnect grace.
    public static let graceWindow: Duration = .seconds(20)

    /// Kept free of the window for the last request to answer before the runtime lets go.
    /// @provenance design
    public static let safetyMargin: Duration = .seconds(4)

    /// First pause before a retry; every next one doubles.
    /// @provenance design
    public static let firstDelay: Duration = .milliseconds(400)

    /// The pause before attempt `attempt` (0-based) after the connection was lost `elapsed` ago;
    /// nil once another attempt could no longer land inside the grace window.
    public static func delay(beforeAttempt attempt: Int, elapsed: Duration) -> Duration? {
        let pause = firstDelay * Double(1 << min(attempt, 6))
        return elapsed + pause <= graceWindow - safetyMargin ? pause : nil
    }

    /// Whether the failure may heal by connecting again: the network, a server hiccup or a second
    /// consumer slot the runtime has not freed yet (409). A missing stream (404), a refused
    /// credential and another certificate never do. `httpStatus` is the platform's reading of
    /// `error` as an HTTP failure, nil when it is none.
    public static func isRetryable(_ error: Error, httpStatus: Int?) -> Bool {
        if let status = httpStatus { return status == 409 || status == 408 || status >= 500 }
        return error is URLError
    }

    /// The text for a session the runtime ended; nil for the endings the person asked for or expects.
    public static func endNotice(reason: String) -> String? {
        switch reason {
        case "done", "stopped", "cancelled": nil
        case "idle": String(localized: "Talk mode ended after a long silence.", bundle: .module)
        case "overflow": String(localized: "The voice could not keep up, so talk mode ended.", bundle: .module)
        case "unavailable": String(localized: "The voices are not available right now.", bundle: .module)
        default: String(localized: "Talk mode ended unexpectedly.", bundle: .module)
        }
    }
}
