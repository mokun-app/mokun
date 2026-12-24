import AppKit
import MokunGUIKit
import SwiftUI

// MARK: - Prose Router (native markdown + optional KaTeX)

struct MarkdownProseView: View {
    let text: String
    /// nil = the role's rhythm (`MokunType.answerLineSpacing`, or
    /// `secondaryLineSpacing` under `markdownPreferUiFont`) — the same token the
    /// flow runs read, so prose leaves no second, hard-coded spacing.
    let lineSpacingScale: CGFloat?
    let font: Font?
    let foreground: Color?
    @Environment(\.chatFontSize) private var fontSize
    @Environment(\.colorScheme) private var colorScheme
    @Environment(\.markdownProseForeground) private var inheritedForeground
    @Environment(\.markdownPreferUiFont) private var preferUiFont
    @Environment(\.markdownBodyFace) private var bodyFace

    init(
        _ text: String,
        lineSpacingScale: CGFloat? = nil,
        font: Font? = nil,
        foreground: Color? = nil
    ) {
        self.text = text
        self.lineSpacingScale = lineSpacingScale
        self.font = font
        self.foreground = foreground
    }

    var body: some View {
        if InlineMarkdown.containsInlineMath(text), WebPreviewAssets.isBundled {
            KaTeXProseWebView(
                text: text,
                theme: .current(colorScheme),
                fontSize: resolvedPointSize,
                face: font == nil ? bodyFace : .serif
            )
            .frame(maxWidth: .infinity, alignment: .leading)
        } else {
            InlineMarkdown(
                text,
                lineSpacingScale: lineSpacingScale
                    ?? (preferUiFont ? MokunType.secondaryLineSpacing : MokunType.answerLineSpacing),
                font: resolvedFont,
                foreground: foreground ?? inheritedForeground
            )
        }
    }

    private var resolvedFont: Font {
        font ?? MokunTheme.bodyFont(fontSize, face: bodyFace)
    }

    private var resolvedPointSize: CGFloat {
        if font == nil { return bodyFace.bodyPoints(chatPoints: fontSize) }
        return Swift.max(11, fontSize)
    }
}

private struct KaTeXProseWebView: View {
    let text: String
    let theme: PreviewTheme
    let fontSize: CGFloat
    var face: ProseFace = .serif

    @State private var contentHeight: CGFloat = 0

    var body: some View {
        MarkdownWebView(
            html: WebPreviewHTML.proseWithMath(text, theme: theme, fontSize: fontSize, face: face),
            autoHeight: true,
            onContentHeight: { contentHeight = $0 }
        )
        .frame(height: contentHeight > 0 ? contentHeight : estimateHeight)
    }

    /// Until the page is measured: its source lines, wrapping unknown.
    private var estimateHeight: CGFloat {
        let lines = CGFloat(text.components(separatedBy: "\n").count)
        return Swift.max(24, lines * (fontSize * 1.5) + 8)
    }
}

// MARK: - Inline Markdown (AttributedString)

struct InlineMarkdown: View {
    private nonisolated static let inlineMathRegex = try? NSRegularExpression(
        pattern: #"(?<!\$)\$(?!\$)([^\$\n]+?)\$(?!\$)"#
    )
    let text: String
    let lineSpacingScale: CGFloat
    private let textFont: Font?
    private let textForeground: Color?

    init(
        _ text: String,
        lineSpacingScale: CGFloat = 0.35,
        font: Font? = nil,
        foreground: Color? = nil
    ) {
        self.text = text.contains("<") ? InlineMarkdown.normalizeInlineHTML(text) : text
        self.lineSpacingScale = lineSpacingScale
        self.textFont = font
        self.textForeground = foreground
    }
    @Environment(\.chatFontSize) private var fontSize
    @Environment(\.markdownProseItalic) private var proseItalic
    @Environment(\.markdownBodyFace) private var bodyFace
    @Environment(\.markdownPreferUiFont) private var preferUiFont
    @Environment(\.proseFace) private var proseFace
    @Environment(\.markdownCitationSources) private var citationSources
    @Environment(\.markdownLiveContent) private var isLiveContent

    var body: some View {
        let spacing = fontSize * lineSpacingScale
        let resolvedFont = textFont ?? MokunTheme.bodyFont(fontSize, face: bodyFace)
        let baselineFontSize = fontSize
        let baselineItalic = proseItalic
        let baselineFace = bodyFace
        if containsCitationChip {
            // SwiftUI `Text` cannot paint `NSTextAttachment` round chips.
            MarkdownFlowRun(
                items: [.init(block: .prose(text), dividerBefore: false)],
                lineSpacingScale: lineSpacingScale,
                foreground: textForeground
            )
            .alignmentGuide(.firstTextBaseline) { _ in
                Self.appKitFirstLineBaselineOffset(
                    fontSize: baselineFontSize,
                    italic: baselineItalic,
                    face: baselineFace
                )
            }
        } else if let attributed = tintedAttributed {
            Text(attributed)
                .font(resolvedFont)
                .foregroundStyle(textForeground ?? MokunTheme.ink)
                .lineSpacing(spacing)
                .textSelection(.enabled)
                .environment(\.openURL, OpenURLAction { url in
                    ChatLinkOpenPolicy.open(url)
                    return .handled
                })
                .markdownProseItalic(proseItalic)
        } else {
            Text(text)
                .font(resolvedFont)
                .foregroundStyle(textForeground ?? MokunTheme.ink)
                .lineSpacing(spacing)
                .textSelection(.enabled)
                .environment(\.openURL, OpenURLAction { url in
                    ChatLinkOpenPolicy.open(url)
                    return .handled
                })
                .markdownProseItalic(proseItalic)
        }
    }

    private var containsCitationChip: Bool {
        Self.containsCitationChip(text, citationSources: citationSources)
    }

    private var tintedAttributed: AttributedString? {
        guard Self.requiresAttributedMarkdown(for: text, hasCitationSources: !citationSources.isEmpty) else {
            return nil
        }
        // Every parent body re-runs this; the result depends only on the text,
        // the inline-code size and the citation set, so finished prose parses once.
        guard !isLiveContent else { return buildTintedAttributed() }
        return InlineMarkdownTintCache.value(text: text, fontSize: codeReference, citationSources: citationSources) {
            buildTintedAttributed()
        }
    }

    /// The answer text inline code sits in; thinking and tool chrome keep the chat size.
    private var codeReference: CGFloat {
        preferUiFont ? fontSize : proseFace.bodyPoints(chatPoints: fontSize)
    }

    private func buildTintedAttributed() -> AttributedString? {
        guard var attributed = try? AttributedString(
            markdown: text,
            options: .init(
                interpretedSyntax: .inlineOnlyPreservingWhitespace,
                failurePolicy: .returnPartiallyParsedIfPossible
            )
        ) else { return nil }
        for run in attributed.runs {
            if run.inlinePresentationIntent?.contains(.code) == true {
                attributed[run.range].foregroundColor = MokunTheme.nsInk
                attributed[run.range].backgroundColor = MokunTheme.nsInlineCodeFill
                attributed[run.range].font = MokunType.glyph(MokunType.inlineCodeSize(codeReference), design: .monospaced)
            }
            if run.inlinePresentationIntent?.contains(.strikethrough) == true {
                attributed[run.range].strikethroughStyle = .single
            }
        }

        var citationRuns: [(range: Range<AttributedString.Index>, number: Int, url: URL)] = []
        for run in attributed.runs {
            guard let url = run.link else { continue }
            let label = String(attributed[run.range].characters)
            if let number = CitationInlineChip.number(
                fromLinkLabel: label,
                url: url,
                sources: citationSources
            ) {
                citationRuns.append((run.range, number, url))
            }
        }
        for (range, number, url) in citationRuns.reversed() {
            CitationInlineChip.applyChipStyle(
                to: &attributed,
                range: range,
                number: number,
                url: url,
                fontSize: fontSize
            )
        }

        for run in attributed.runs {
            guard let url = run.link else { continue }
            let label = String(attributed[run.range].characters)
            if CitationInlineChip.number(fromLinkLabel: label, url: url, sources: citationSources) != nil {
                continue
            }
            attributed[run.range].foregroundColor = MokunTheme.nsAccent
            attributed[run.range].underlineStyle = .single
        }
        return attributed
    }

    /// Plain streaming prose can be painted directly by SwiftUI. Avoid running
    /// Foundation's markdown parser on every reveal frame unless syntax or
    /// citation links can actually require attributed styling.
    nonisolated static func requiresAttributedMarkdown(for text: String, hasCitationSources: Bool) -> Bool {
        if hasCitationSources { return true }
        return text.contains("://") || text.contains { "*_`[$<~".contains($0) }
    }

    /// `NSViewRepresentable` prose does not expose a text baseline; list markers need this guide.
    nonisolated static func appKitFirstLineBaselineOffset(
        fontSize: CGFloat,
        italic: Bool = false,
        face: ProseFace = .serif
    ) -> CGFloat {
        let base = MokunTheme.bodyNSFont(size: fontSize, face: face)
        let font: NSFont
        if italic {
            let descriptor = base.fontDescriptor.withSymbolicTraits(.italic)
            font = NSFont(descriptor: descriptor, size: base.pointSize) ?? base
        } else {
            font = base
        }
        return ceil(font.ascender)
    }

    /// True when a link in `text` renders as a numbered citation chip.
    static func containsCitationChip(_ text: String, citationSources: [MessageCitation]) -> Bool {
        guard !citationSources.isEmpty,
              let attributed = try? AttributedString(
                  markdown: text,
                  options: .init(
                      interpretedSyntax: .inlineOnlyPreservingWhitespace,
                      failurePolicy: .returnPartiallyParsedIfPossible
                  )
              ) else { return false }
        return attributed.runs.contains { run in
            guard let url = run.link else { return false }
            let label = String(attributed[run.range].characters)
            return CitationInlineChip.number(fromLinkLabel: label, url: url, sources: citationSources) != nil
        }
    }

    nonisolated static func applyCitationLinks(to input: String, citations: [MessageCitation]) -> String {
        ChatCitationFormatter.applyExplicitCitationLinks(to: input, citations: citations)
    }

    nonisolated static func prepareCitationDisplayText(to input: String, citations: [MessageCitation]) -> String {
        ChatCitationFormatter.markdownWithInlineCitations(input, citations: citations)
    }

    nonisolated static func containsInlineMath(_ source: String) -> Bool {
        guard source.contains("$"), let regex = inlineMathRegex else {
            return false
        }
        // `$` inside a code span is literal (`$HOME`, `"$CLAUDE_SKILL_DIR"`): two
        // shell variables on one line must not route the prose to KaTeX.
        let text = removingInlineCodeSpans(source)
        guard text.contains("$") else { return false }
        let ns = text as NSString
        var search = NSRange(location: 0, length: ns.length)
        while search.location < ns.length {
            guard let match = regex.firstMatch(in: text, range: search) else { break }
            let inner = ns.substring(with: match.range(at: 1))
            if looksLikeInlineMath(inner) {
                return true
            }
            let next = match.range.location + max(match.range.length, 1)
            search = NSRange(location: next, length: ns.length - next)
        }
        return false
    }

    private nonisolated static let inlineCodeSpanRegex = try? NSRegularExpression(
        pattern: #"(?<!`)(`+)(?!`)[\s\S]*?(?<!`)\1(?!`)"#
    )

    /// CommonMark code spans (matching backtick runs) replaced by a space.
    nonisolated static func removingInlineCodeSpans(_ text: String) -> String {
        guard text.contains("`"), let regex = inlineCodeSpanRegex else { return text }
        return regex.stringByReplacingMatches(
            in: text,
            range: NSRange(location: 0, length: (text as NSString).length),
            withTemplate: " "
        )
    }

    private nonisolated static let currencyLikeRegex = try? NSRegularExpression(pattern: #"^[\d.,]+(/[A-Za-z]+)?$"#)
    private nonisolated static let mathSyntaxRegex = try? NSRegularExpression(pattern: #"[=\\^_{}\[\]+\-*/]|\\[a-zA-Z]"#)

    private nonisolated static func matches(_ regex: NSRegularExpression?, in text: String) -> Bool {
        regex?.firstMatch(in: text, range: NSRange(location: 0, length: (text as NSString).length)) != nil
    }

    /// Reject currency/pricing (`$5/M`, `$30`) so prose stays on the native renderer.
    nonisolated static func looksLikeInlineMath(_ inner: String) -> Bool {
        let trimmed = inner.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else { return false }

        if trimmed.first?.isASCII == true, trimmed.first?.isNumber == true {
            return false
        }
        if matches(currencyLikeRegex, in: trimmed) {
            return false
        }
        if matches(mathSyntaxRegex, in: trimmed) {
            return true
        }
        if trimmed.count == 1, let character = trimmed.first, character.isLetter {
            return true
        }
        return false
    }

    // Compiled once: prose normalisation runs on every streamed update.
    private nonisolated static let lineBreakTagRegex = try? NSRegularExpression(pattern: #"<br\s*/?>"#, options: [.caseInsensitive])
    private nonisolated static let spanTagRegex = try? NSRegularExpression(pattern: #"</?span[^>]*>"#, options: [.caseInsensitive])
    private nonisolated static let superscriptTagRegex = try? NSRegularExpression(pattern: #"<sup[^>]*>([\s\S]*?)</sup>"#, options: [.caseInsensitive])
    private nonisolated static let subscriptTagRegex = try? NSRegularExpression(pattern: #"<sub[^>]*>([\s\S]*?)</sub>"#, options: [.caseInsensitive])

    static func normalizeInlineHTML(_ input: String) -> String {
        guard input.utf8.contains(UInt8(ascii: "<")) else { return input }
        var result = input
        if let regex = lineBreakTagRegex {
            result = regex.stringByReplacingMatches(in: result, range: NSRange(location: 0, length: (result as NSString).length), withTemplate: "\n")
        }
        result = replaceTag(superscriptTagRegex, in: result) { superscript($0) }
        result = replaceTag(subscriptTagRegex, in: result) { subscriptText($0) }
        if let regex = spanTagRegex {
            result = regex.stringByReplacingMatches(in: result, range: NSRange(location: 0, length: (result as NSString).length), withTemplate: "")
        }
        return result
    }

    private static func replaceTag(_ regex: NSRegularExpression?, in input: String, transform: (String) -> String) -> String {
        guard let regex else { return input }
        let ns = input as NSString
        let matches = regex.matches(in: input, range: NSRange(location: 0, length: ns.length)).reversed()
        var output = input
        for match in matches {
            guard match.range(at: 1).location != NSNotFound else { continue }
            let content = ns.substring(with: match.range(at: 1))
            if let range = Range(match.range, in: output) {
                output.replaceSubrange(range, with: transform(content))
            }
        }
        return output
    }

    private static func superscript(_ text: String) -> String {
        let map: [Character: Character] = [
            "0": "⁰", "1": "¹", "2": "²", "3": "³", "4": "⁴", "5": "⁵", "6": "⁶", "7": "⁷", "8": "⁸", "9": "⁹",
            "+": "⁺", "-": "⁻", "=": "⁼", "(": "⁽", ")": "⁾", "n": "ⁿ", "i": "ⁱ"
        ]
        return String(text.map { map[$0] ?? $0 })
    }

    private static func subscriptText(_ text: String) -> String {
        let map: [Character: Character] = [
            "0": "₀", "1": "₁", "2": "₂", "3": "₃", "4": "₄", "5": "₅", "6": "₆", "7": "₇", "8": "₈", "9": "₉",
            "+": "₊", "-": "₋", "=": "₌", "(": "₍", ")": "₎", "a": "ₐ", "e": "ₑ", "h": "ₕ", "i": "ᵢ", "j": "ⱼ", "k": "ₖ", "l": "ₗ", "m": "ₘ", "n": "ₙ", "o": "ₒ", "p": "ₚ", "r": "ᵣ", "s": "ₛ", "t": "ₜ", "u": "ᵤ", "v": "ᵥ", "x": "ₓ"
        ]
        return String(text.map { map[$0] ?? $0 })
    }
}
