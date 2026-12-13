// DesignGeneratingSourceFlow.swift
// How the code panel moves between two updates of the streamed source: the
// newly arrived text is typed out over the time until the next update, and
// the lines scroll up smoothly as it reaches a new line. Pure: the view
// advances it when a new source arrives and asks for a frame at a time.

import Foundation

struct DesignGeneratingSourceFlow: Equatable {
    typealias Line = DesignGeneratingSourceLines.Line
    typealias Token = DesignGeneratingSourceTokens.Token

    struct Row: Equatable {
        let number: Int
        /// The part of the line typed so far, tinted.
        let tokens: [Token]
        /// Rows above the newest row's resting place: 0 at the bottom, negative while the row slides in.
        let lift: Double
        let alpha: Double
    }

    struct Frame: Equatable {
        let rows: [Row]
        /// Where the caret sits: its row's lift and the column after the last typed character.
        let caret: (lift: Double, column: Int)?
        /// Characters of the page typed so far, counting from its start.
        let typedChars: Int
        /// Whether new text is still being typed.
        let isTyping: Bool
        /// 0 → 1 as the panel first appears.
        let appear: Double

        static func == (lhs: Frame, rhs: Frame) -> Bool {
            lhs.rows == rhs.rows && lhs.typedChars == rhs.typedChars && lhs.isTyping == rhs.isTyping
                && lhs.appear == rhs.appear && lhs.caret?.lift == rhs.caret?.lift && lhs.caret?.column == rhs.caret?.column
        }
    }

    /// Typing speed when updates give no pace: the runtime's reload interval.
    static let defaultTypingDuration = DesignDraftPreview.minReloadInterval
    /// Characters of an unseen tail typed out when it first arrives.
    private static let introChars = 500.0
    /// Typed characters over which a new line slides into place.
    private static let slideChars = 14.0
    private static let maxRows = 48

    private(set) var tail = ""
    private(set) var chars = 0
    private(set) var lastNumber = 1
    private(set) var lines: [Line] = []
    private(set) var tokens: [[Token]] = []
    private var typedFrom = 0.0
    private var arrival = 0.0
    private var firstSeen = 0.0
    private var typingDuration = defaultTypingDuration

    var isEmpty: Bool { lines.isEmpty }

    /// Takes a newer source; `time` is the caller's clock in seconds.
    mutating func advance(to source: DesignDraftSource, at time: TimeInterval) {
        guard source.chars != chars || source.tail != tail else { return }
        let appended = source.chars - chars
        let continues = !lines.isEmpty && appended > 0 && appended <= source.tail.count
        if continues {
            typingDuration = max(0.4, min(1.5, time - arrival))
            typedFrom = typedChars(at: time)
            lastNumber += source.tail.suffix(appended).filter { $0 == "\n" }.count
        } else {
            if lines.isEmpty { firstSeen = time }
            typingDuration = Self.defaultTypingDuration
            typedFrom = Double(source.chars) - min(Double(source.tail.count), Self.introChars)
            lastNumber = DesignGeneratingSourceLines.visible(tail: source.tail, chars: source.chars, limit: 1).last?.number ?? 1
        }
        arrival = time
        tail = source.tail
        chars = source.chars
        lines = DesignGeneratingSourceLines.visible(tail: tail, chars: chars, limit: Self.maxRows, lastNumber: lastNumber)
        tokens = lines.map { DesignGeneratingSourceTokens.tokenize($0.text) }
    }

    /// Characters of the page typed by `time`, counting from its start.
    func typedChars(at time: TimeInterval) -> Double {
        let progress = max(0, min(1, (time - arrival) / typingDuration))
        return typedFrom + (Double(chars) - typedFrom) * progress
    }

    func frame(at time: TimeInterval) -> Frame {
        let typedTail = max(0, min(Double(tail.count), typedChars(at: time) - Double(chars - tail.count)))
        let scrolled = lines.enumerated().map { position, line -> (row: Double, appear: Double) in
            (Double(line.number), Self.smooth((typedTail - Double(line.startOffset)) / max(1, min(Self.slideChars, Double(line.text.count)))))
        }
        let scroll = Double((lines.first?.number ?? 1) - 1) + scrolled.reduce(0) { $0 + $1.appear }
        var rows: [Row] = []
        var caret: (lift: Double, column: Int)?
        for (position, line) in lines.enumerated() where scrolled[position].appear > 0 {
            let typed = Int(max(0, min(Double(line.text.count), typedTail - Double(line.startOffset))))
            let lift = scroll - scrolled[position].row
            rows.append(Row(number: line.number, tokens: DesignGeneratingSourceTokens.truncate(tokens[position], to: typed), lift: lift, alpha: scrolled[position].appear))
            caret = (lift, typed)
        }
        return Frame(
            rows: rows, caret: caret, typedChars: Int(typedChars(at: time)),
            isTyping: time - arrival < typingDuration, appear: Self.smooth((time - firstSeen) / 0.5)
        )
    }

    private static func smooth(_ x: Double) -> Double {
        let t = max(0, min(1, x))
        return t * t * (3 - 2 * t)
    }
}
