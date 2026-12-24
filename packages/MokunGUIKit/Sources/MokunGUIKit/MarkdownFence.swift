/// A fence line of an answer (Mac + Companion): a run of at least three backticks or tildes and
/// what follows it. The caller removes the line's indentation first; how much it tolerates is its own rule.
public struct MarkdownFence: Equatable {
    public let marker: Character
    public let length: Int
    public let info: Substring

    public init?(_ line: Substring) {
        guard let first = line.first, first == "`" || first == "~" else { return nil }
        let run = line.prefix { $0 == first }
        guard run.count >= 3 else { return nil }
        marker = first
        length = run.count
        info = line[run.endIndex...]
    }

    /// The line as an opening fence; a backtick run whose info string holds a backtick is inline code.
    public static func opening(_ line: Substring) -> MarkdownFence? {
        guard let fence = MarkdownFence(line), fence.marker != "`" || !fence.info.contains("`") else { return nil }
        return fence
    }

    /// Nothing but whitespace after the run: the shape of a closing line.
    public var isBare: Bool { info.allSatisfy(\.isWhitespace) }

    /// Shorter runs, the other character and lines with an info string are content of `opening`.
    public func closes(_ opening: MarkdownFence) -> Bool {
        marker == opening.marker && length >= opening.length && isBare
    }
}
