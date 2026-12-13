import Foundation

/// The recognizer can report an utterance's words again after they were handed on (a late final
/// for the same audio). Words that repeat the last hand-over, or a piece of it, shortly after it
/// are that report, not a new turn.
public enum TalkRepeatGuard {
    /// How long after a hand-over the recognizer may still report its audio: its final arrives
    /// within about a second of the stillness that ended the utterance.
    /// @provenance design
    public static let window: Duration = .seconds(4)

    public static func isEcho(_ text: String, of last: String, after elapsed: Duration) -> Bool {
        guard elapsed < window else { return false }
        let new = normalized(text)
        let previous = normalized(last)
        guard !new.isEmpty else { return false }
        return new == previous || previous.hasSuffix(new) || previous.hasPrefix(new)
    }

    private static func normalized(_ text: String) -> String {
        text.lowercased()
            .unicodeScalars.filter { $0.properties.isAlphabetic || $0.properties.numericType != nil }
            .map(String.init).joined()
    }
}
