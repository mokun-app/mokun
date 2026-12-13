import Foundation

/// A markdown block that finished streaming: parsed once, rendered once.
/// The `text` String instance never changes after creation, so SwiftUI's
/// attribute-graph equality check skips re-evaluating its subtree entirely.
struct FrozenStreamSegment: Identifiable, Equatable {
    let id: Int
    let text: String
}

/// Reveal state of one streamed channel (answer or reasoning), kept at
/// O(active tail) per frame:
///
///  - **Frozen prefix**: completed markdown blocks (a `\n\n` boundary outside
///    any code fence, a giant open fence, or a long top-level list) become
///    immutable `FrozenStreamSegment`s that parse and lay out exactly once.
///  - **O(1) bookkeeping**: progress is integer offsets into a `[Character]`
///    buffer; no `String.count` / `String.prefix` walks per frame.
///  - **Bounded retention** (optional): the oldest frozen segments are dropped
///    past a character budget, so a 100k-char live thought renders a window.
struct StreamFreezeBuffer {
    private(set) var chars: [Character] = []
    private(set) var revealedCount = 0
    private(set) var segments: [FrozenStreamSegment] = []
    private(set) var tail = ""
    /// True once retention dropped a frozen segment from `segments`.
    private(set) var omitsEarlier = false

    /// Kept alongside `chars` so cumulative updates take the append path
    /// without materializing a second full `[Character]`.
    private var text = ""
    private var frozenCount = 0
    private var nextSegmentId = 0
    /// Language of a code fence left open at the frozen boundary (mid-fence split).
    private var carriedFenceLang: String?
    private var revealedNewlineSinceFreeze = false
    private var retainedSegmentCharacters = 0
    private let retainedFrozenCharacters: Int?

    /// Open code fences longer than this are split mid-fence into a frozen
    /// segment (with synthetic ``` close/reopen) so the tail stays small.
    static let midFenceSplitChars = 3_000
    /// A top-level list with no blank line between items never reaches a
    /// `\n\n` boundary; past this size it freezes before an item instead.
    static let longBlockSplitChars = 3_000
    /// A split point closer than this to the last frozen offset would freeze a
    /// sliver; the split waits for a later newline or item break.
    static let minFrozenSegmentChars = 200

    init(retainedFrozenCharacters: Int? = nil) {
        self.retainedFrozenCharacters = retainedFrozenCharacters
    }

    var isEmpty: Bool { chars.isEmpty }
    var remaining: Int { chars.count - revealedCount }
    var isCaughtUp: Bool { revealedCount >= chars.count }

    /// Revealed text as displayed (copy / notify paths, not per frame).
    var visibleText: String {
        guard !segments.isEmpty else { return tail }
        return (segments.map(\.text) + (tail.isEmpty ? [] : [tail])).joined(separator: "\n\n")
    }

    mutating func reset() {
        self = StreamFreezeBuffer(retainedFrozenCharacters: retainedFrozenCharacters)
    }

    // MARK: - Target

    mutating func retarget(_ nextText: String) {
        if nextText == text { return }

        // The normal transport shape is cumulative append: allocate only the
        // new suffix. A byte-prefix match must also end on a grapheme boundary
        // (a combining mark appended to the last Character is a rewrite).
        if nextText.utf8.count > text.utf8.count, nextText.utf8.starts(with: text.utf8) {
            let joint = nextText.utf8.index(nextText.utf8.startIndex, offsetBy: text.utf8.count)
            if let boundary = String.Index(joint, within: nextText) {
                chars.append(contentsOf: nextText[boundary...])
                text = nextText
                return
            }
        }

        let nextChars = Array(nextText)
        let shared = sharedPrefixLength(chars, nextChars, upTo: revealedCount)
        chars = nextChars
        text = nextText

        if shared < revealedCount {
            if shared < frozenCount {
                // Rewrite reaches into frozen territory (rare). Rebuild from scratch;
                // the freeze pass re-consumes completed blocks immediately.
                segments = []
                frozenCount = 0
                nextSegmentId = 0
                carriedFenceLang = nil
                retainedSegmentCharacters = 0
                omitsEarlier = false
            }
            revealedCount = min(shared, nextChars.count)
            revealedNewlineSinceFreeze = true
            refreshTail()
        } else if revealedCount > nextChars.count {
            revealedCount = nextChars.count
            refreshTail()
        }
    }

    /// Compare only up to the revealed region — O(revealed) at network cadence.
    private func sharedPrefixLength(_ old: [Character], _ new: [Character], upTo limit: Int) -> Int {
        let bound = min(limit, min(old.count, new.count))
        var index = 0
        while index < bound, old[index] == new[index] { index += 1 }
        return index
    }

    // MARK: - Reveal

    mutating func revealAll() {
        reveal(upTo: chars.count)
    }

    mutating func reveal(upTo target: Int) {
        let newRevealed = min(chars.count, max(revealedCount, target))
        guard newRevealed != revealedCount else { return }
        if !revealedNewlineSinceFreeze {
            var index = revealedCount
            while index < newRevealed {
                if chars[index] == "\n" {
                    revealedNewlineSinceFreeze = true
                    break
                }
                index += 1
            }
        }
        revealedCount = newRevealed
        freezeCompletedBlocksIfNeeded()
        refreshTail()
    }

    private mutating func refreshTail() {
        var next = carriedFenceLang.map { "```\($0)\n" } ?? ""
        if frozenCount < revealedCount {
            next += String(chars[frozenCount..<revealedCount])
        }
        tail = next
    }

    // MARK: - Freezing

    /// Move completed blocks out of the live tail. Only runs after a newline was
    /// revealed; a single O(tail) scan finds the last safe boundary.
    private mutating func freezeCompletedBlocksIfNeeded() {
        guard revealedNewlineSinceFreeze, frozenCount < revealedCount else { return }
        revealedNewlineSinceFreeze = false

        var inFence = carriedFenceLang != nil
        var currentLang = carriedFenceLang ?? ""
        var atLineStart = frozenCount == 0 || chars[frozenCount - 1] == "\n"
        var lastSafeBoundary: Int?
        var lastNewline: Int?
        var lastListItemBreak: Int?
        // Only a retained (windowed) channel needs every boundary: a snap reveal
        // can freeze far more than the window in one pass.
        var safeBoundaries: [Int] = []

        var index = frozenCount
        while index < revealedCount {
            let char = chars[index]
            if atLineStart, char == "`", index + 2 < revealedCount,
               chars[index + 1] == "`", chars[index + 2] == "`" {
                if inFence {
                    inFence = false
                    currentLang = ""
                } else {
                    inFence = true
                    var langEnd = index + 3
                    var lang = ""
                    while langEnd < revealedCount, chars[langEnd] != "\n" {
                        lang.append(chars[langEnd])
                        langEnd += 1
                    }
                    currentLang = lang.trimmingCharacters(in: .whitespaces)
                }
            }
            if char == "\n" {
                lastNewline = index
                if !inFence, index + 1 < revealedCount, chars[index + 1] == "\n" {
                    lastSafeBoundary = index
                    if retainedFrozenCharacters != nil { safeBoundaries.append(index) }
                }
                if !inFence, startsTopLevelListItem(at: index + 1) {
                    lastListItemBreak = index
                }
            }
            atLineStart = char == "\n"
            index += 1
        }

        if let boundary = lastSafeBoundary {
            skipBeyondRetention(endingAt: boundary, boundaries: safeBoundaries)
            appendFrozenSegment(endingAt: boundary, syntheticClose: false)
            // Skip the blank-line run so the next tail starts at content.
            var resume = boundary
            while resume < revealedCount, chars[resume] == "\n" { resume += 1 }
            frozenCount = resume
            carriedFenceLang = nil
            return
        }

        // Giant open code fence: split it so the live tail stays small. The
        // synthetic close/reopen keeps both halves valid markdown.
        if inFence,
           revealedCount - frozenCount > Self.midFenceSplitChars,
           let newline = lastNewline,
           newline > frozenCount + Self.minFrozenSegmentChars {
            let lang = currentLang
            appendFrozenSegment(endingAt: newline, syntheticClose: true)
            frozenCount = newline + 1
            carriedFenceLang = lang
            return
        }

        // Long tight list: freeze before the last top-level item. Numbered items
        // keep their source numbers, so the split is invisible apart from spacing.
        if !inFence,
           carriedFenceLang == nil,
           revealedCount - frozenCount > Self.longBlockSplitChars,
           let itemBreak = lastListItemBreak,
           itemBreak > frozenCount + Self.minFrozenSegmentChars {
            appendFrozenSegment(endingAt: itemBreak, syntheticClose: false)
            frozenCount = itemBreak + 1
        }
    }

    /// Drop whole blocks that would fall out of the retention window anyway
    /// instead of freezing them first.
    private mutating func skipBeyondRetention(endingAt boundary: Int, boundaries: [Int]) {
        guard let budget = retainedFrozenCharacters, boundary - frozenCount > budget,
              let cut = boundaries.first(where: { $0 < boundary && boundary - $0 <= budget }) else { return }
        var resume = cut
        while resume < boundary, chars[resume] == "\n" { resume += 1 }
        frozenCount = resume
        carriedFenceLang = nil
        segments.removeAll()
        retainedSegmentCharacters = 0
        omitsEarlier = true
    }

    /// `- `, `* `, `+ ` or `12. ` / `12) ` at column 0, fully revealed.
    private func startsTopLevelListItem(at start: Int) -> Bool {
        guard start < revealedCount else { return false }
        let first = chars[start]
        if first == "-" || first == "*" || first == "+" {
            return start + 1 < revealedCount && chars[start + 1] == " "
        }
        var index = start
        while index < revealedCount, index - start < 4, chars[index].isASCII, chars[index].isNumber {
            index += 1
        }
        guard index > start, index + 1 < revealedCount else { return false }
        return (chars[index] == "." || chars[index] == ")") && chars[index + 1] == " "
    }

    private mutating func appendFrozenSegment(endingAt end: Int, syntheticClose: Bool) {
        var segmentText = carriedFenceLang.map { "```\($0)\n" } ?? ""
        segmentText += String(chars[frozenCount..<end])
        if syntheticClose {
            segmentText += "\n```"
        } else {
            // Trim only newlines: stripping leading spaces would break
            // 4-space-indented code blocks at a segment boundary.
            segmentText = segmentText.trimmingCharacters(in: CharacterSet(charactersIn: "\n"))
        }
        guard !segmentText.isEmpty else { return }
        segments.append(FrozenStreamSegment(id: nextSegmentId, text: segmentText))
        nextSegmentId += 1
        enforceRetention(adding: segmentText.count)
    }

    private mutating func enforceRetention(adding characters: Int) {
        guard let budget = retainedFrozenCharacters else { return }
        retainedSegmentCharacters += characters
        var drop = 0
        var retained = retainedSegmentCharacters
        while drop < segments.count - 1, retained > budget {
            retained -= segments[drop].text.count
            drop += 1
        }
        guard drop > 0 else { return }
        segments.removeFirst(drop)
        retainedSegmentCharacters = max(0, retained)
        omitsEarlier = true
    }
}
