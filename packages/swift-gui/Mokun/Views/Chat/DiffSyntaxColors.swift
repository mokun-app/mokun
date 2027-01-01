import SwiftUI
import MokunGUIKit

/// The syntax colors of one hunk's lines. Each side is colored as one text, so a comment or string that
/// spans lines keeps its color within the hunk; whether a line was added or removed shows in its ground.
struct DiffSyntaxColors: Sendable {
    private var before: [Int: AttributedString] = [:]
    private var after: [Int: AttributedString] = [:]

    enum Side: Sendable {
        case before
        case after
    }

    func text(_ line: ToolDiffLine, side: Side? = nil) -> AttributedString? {
        let side = side ?? (line.kind == .removed ? .before : .after)
        return side == .before ? before[line.number] : after[line.number]
    }

    /// What the colors were computed for.
    struct Request: Hashable, Sendable {
        let rows: [ToolDiffRow]
        let language: String
        let dark: Bool
    }

    nonisolated static func make(_ request: Request) async -> DiffSyntaxColors {
        var colors = DiffSyntaxColors()
        colors.before = await lines(request.rows.compactMap(\.before), request)
        guard !Task.isCancelled else { return colors }
        colors.after = await lines(request.rows.compactMap(\.after), request)
        return colors
    }

    /// Empty for a language without colors: the lines then keep their plain drawing.
    private nonisolated static func lines(_ lines: [ToolDiffLine], _ request: Request) async -> [Int: AttributedString] {
        guard
            let text = await SyntaxHighlighter.highlightOffMain(
                code: lines.map(\.text).joined(separator: "\n"),
                language: request.language,
                fontSize: NSFont.systemFontSize,
                colorScheme: request.dark ? .dark : .light)
        else { return [:] }
        let scalars = text.unicodeScalars
        let pieces = scalars.split(separator: "\n", omittingEmptySubsequences: false)
        guard pieces.count == lines.count else { return [:] }
        return Dictionary(
            zip(lines, pieces).map { line, piece in
                var part = AttributedString(text[piece.startIndex..<piece.endIndex])
                // The row sets the size; a second font would change the line height.
                part.appKit.font = nil
                return (line.number, part)
            },
            uniquingKeysWith: { first, _ in first })
    }
}

extension View {
    /// Keeps `colors` in step with the rows on screen.
    func diffSyntaxColors(_ colors: Binding<DiffSyntaxColors>, rows: [ToolDiffRow], language: String) -> some View {
        modifier(DiffSyntaxColorsLoader(colors: colors, rows: rows, language: language))
    }
}

private struct DiffSyntaxColorsLoader: ViewModifier {
    @Binding var colors: DiffSyntaxColors
    let rows: [ToolDiffRow]
    let language: String
    @Environment(\.colorScheme) private var colorScheme

    func body(content: Content) -> some View {
        let request = DiffSyntaxColors.Request(rows: rows, language: language, dark: colorScheme == .dark)
        content.task(id: request) {
            let made = await DiffSyntaxColors.make(request)
            if !Task.isCancelled { colors = made }
        }
    }
}
