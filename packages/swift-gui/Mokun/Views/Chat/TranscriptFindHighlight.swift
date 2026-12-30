import AppKit
import SwiftUI

extension EnvironmentValues {
    /// The words the open find bar looks for in the transcript; empty while it is closed.
    @Entry var transcriptFindNeedle = ""
}

/// Hands the find bar's words to every text of the transcript below it.
struct TranscriptFindNeedle: ViewModifier {
    let timeline: ChatTimelineViewModel

    func body(content: Content) -> some View {
        content.environment(\.transcriptFindNeedle, timeline.findPresented ? timeline.findNeedle : "")
    }
}

/// Marks each place where a shown text holds the find bar's words, matched as `TranscriptFind` matches messages.
enum TranscriptFindHighlight {
    static func ranges(of needle: String, in text: String) -> [NSRange] {
        guard !needle.isEmpty else { return [] }
        var found: [NSRange] = []
        var from = text.startIndex
        while let hit = text.range(of: needle, options: .caseInsensitive, range: from..<text.endIndex, locale: .current) {
            found.append(NSRange(hit, in: text))
            from = hit.upperBound
        }
        return found
    }

    /// `text` as written, marked while the find bar looks for something.
    static func text(_ text: String, needle: String) -> Text {
        needle.isEmpty ? Text(verbatim: text) : Text(marked(AttributedString(text), needle: needle))
    }

    static func marked(_ text: AttributedString, needle: String) -> AttributedString {
        guard !needle.isEmpty else { return text }
        var marked = text
        var from = text.startIndex
        while let hit = text[from...].range(of: needle, options: .caseInsensitive, locale: .current) {
            marked[hit].backgroundColor = MokunTheme.accentSoft
            from = hit.upperBound
        }
        return marked
    }
}

extension NSLayoutManager {
    /// Fills the background of `ranges`, one rounded piece per line.
    func drawFindMarks(_ ranges: [NSRange], origin: NSPoint) {
        guard let container = textContainers.first, let length = textStorage?.length else { return }
        NSColor(MokunTheme.accentSoft).setFill()
        for range in ranges where NSMaxRange(range) <= length {
            enumerateEnclosingRects(
                forGlyphRange: glyphRange(forCharacterRange: range, actualCharacterRange: nil),
                withinSelectedGlyphRange: NSRange(location: NSNotFound, length: 0),
                in: container
            ) { rect, _ in
                NSBezierPath(
                    roundedRect: rect.offsetBy(dx: origin.x, dy: origin.y),
                    xRadius: MokunType.inlineCodeRadius, yRadius: MokunType.inlineCodeRadius
                ).fill()
            }
        }
    }
}
