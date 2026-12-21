import Foundation

/// A line of text replaced in place, split for the `slide` motion (`contracts/motion.json`): the words
/// equal at both ends stay put, the middle leaves and the new middle arrives. `prefix + leaving + suffix`
/// is the old text and `prefix + entering + suffix` the new one, exactly as written
/// (`contracts/text-morph.json`).
public struct TextMorphSplit: Equatable, Sendable {
    public let prefix: String
    public let leaving: String
    public let entering: String
    public let suffix: String

    public init(prefix: String, leaving: String, entering: String, suffix: String) {
        self.prefix = prefix
        self.leaving = leaving
        self.entering = entering
        self.suffix = suffix
    }

    /// Nothing moves: the old and the new text are the same.
    public var isUnchanged: Bool { leaving.isEmpty && entering.isEmpty }

    /// `keep` false swaps the whole line (a live line that settles, or the other way round).
    public static func split(from old: String, to new: String, keep: Bool = true) -> TextMorphSplit {
        if old == new { return TextMorphSplit(prefix: new, leaving: "", entering: "", suffix: "") }
        guard keep else { return TextMorphSplit(prefix: "", leaving: old, entering: new, suffix: "") }
        let before = tokens(old)
        let after = tokens(new)
        var head = 0
        while head < before.count, head < after.count, before[head] == after[head] { head += 1 }
        var tail = 0
        while tail < before.count - head, tail < after.count - head,
              before[before.count - 1 - tail] == after[after.count - 1 - tail] { tail += 1 }
        return TextMorphSplit(
            prefix: before[..<head].joined(),
            leaving: before[head..<(before.count - tail)].joined(),
            entering: after[head..<(after.count - tail)].joined(),
            suffix: before[(before.count - tail)...].joined()
        )
    }

    /// Runs of whitespace and runs of everything else, in order; joined they give the text back.
    static func tokens(_ text: String) -> [String] {
        var out: [String] = []
        var run = ""
        var runIsSpace = false
        for character in text {
            let isSpace = character.isWhitespace
            if !run.isEmpty, isSpace != runIsSpace {
                out.append(run)
                run = ""
            }
            run.append(character)
            runIsSpace = isSpace
        }
        if !run.isEmpty { out.append(run) }
        return out
    }
}
