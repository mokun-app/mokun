// Chat/MarkdownFlowInline.swift
// Inline markdown (emphasis, code spans, links, citation chips) → AppKit
// attributes for flow runs. Same parser and citation numbering as the SwiftUI
// `InlineMarkdown` path; chips become `NSTextAttachment`s that copy as "[n]".

import AppKit

@MainActor
enum MarkdownFlowInline {
    static func attributed(
        _ source: String,
        font: NSFont,
        color: NSColor,
        style: MarkdownFlowStyle
    ) -> NSMutableAttributedString {
        let text = source.contains("<") ? InlineMarkdown.normalizeInlineHTML(source) : source
        let base: [NSAttributedString.Key: Any] = [.font: font, .foregroundColor: color]
        let out = NSMutableAttributedString()
        if InlineMarkdown.requiresAttributedMarkdown(for: text, hasCitationSources: !style.citations.isEmpty),
           let parsed = try? AttributedString(
               markdown: text,
               options: .init(
                   interpretedSyntax: .inlineOnlyPreservingWhitespace,
                   failurePolicy: .returnPartiallyParsedIfPossible
               )
           ) {
            for run in parsed.runs {
                out.append(piece(String(parsed[run.range].characters), run: run, font: font, color: color, style: style))
            }
        } else {
            out.append(NSAttributedString(string: text, attributes: base))
        }
        reservePillPadding(in: out, fontSize: style.fontSize)
        // Hard breaks inside a block stay lines of the same paragraph.
        out.mutableString.replaceOccurrences(
            of: "\n",
            with: "\u{2028}",
            range: NSRange(location: 0, length: out.length)
        )
        return out
    }

    /// The pill is wider than its glyphs: the span's last glyph and the glyph
    /// before it advance by the padding, so neighbours do not run into it.
    private static func reservePillPadding(in text: NSMutableAttributedString, fontSize: CGFloat) {
        let pad = fontSize * MokunType.inlineCodePadEm
        let plain = text.string as NSString
        text.enumerateAttribute(.markdownFlowInlineCode, in: NSRange(location: 0, length: text.length)) { value, range, _ in
            guard value != nil else { return }
            let last = plain.rangeOfComposedCharacterSequence(at: NSMaxRange(range) - 1)
            text.addAttribute(.kern, value: pad, range: last)
            if range.location > 0 {
                text.addAttribute(.kern, value: pad, range: plain.rangeOfComposedCharacterSequence(at: range.location - 1))
            }
        }
    }

    private static func piece(
        _ text: String,
        run: AttributedString.Runs.Run,
        font: NSFont,
        color: NSColor,
        style: MarkdownFlowStyle
    ) -> NSAttributedString {
        let intent = run.inlinePresentationIntent ?? []
        if let url = run.link,
           let number = CitationInlineChip.number(fromLinkLabel: text, url: url, sources: style.citations) {
            let chip = NSMutableAttributedString(
                attributedString: CitationInlineChip.attachmentAttributedString(number: number, url: url, fontSize: style.fontSize)
            )
            chip.addAttribute(.markdownFlowCopyText, value: MarkdownFlowCopyText("[\(number)]"), range: NSRange(location: 0, length: chip.length))
            return chip
        }
        var runFont = font
        if intent.contains(.stronglyEmphasized) { runFont = converted(runFont, trait: .boldFontMask) }
        if intent.contains(.emphasized) { runFont = converted(runFont, trait: .italicFontMask) }
        var attributes: [NSAttributedString.Key: Any] = [.font: runFont, .foregroundColor: color]
        if intent.contains(.code) {
            attributes[.font] = NSFont.monospacedSystemFont(
                ofSize: MokunType.inlineCodeSize(Double(style.inlineCodeReferencePoints)),
                weight: .regular
            )
            attributes[.markdownFlowInlineCode] = style.palette.codeFill
        }
        if intent.contains(.strikethrough) {
            attributes[.strikethroughStyle] = NSUnderlineStyle.single.rawValue
        }
        if let url = run.link {
            attributes[.link] = url
            attributes[.foregroundColor] = style.palette.accent
            attributes[.underlineStyle] = NSUnderlineStyle.single.rawValue
        }
        return NSAttributedString(string: text, attributes: attributes)
    }

    private struct Variant: Hashable {
        let font: NSFont
        let trait: UInt
    }

    /// Fonts are immutable and a run builds per frame while it streams, so the
    /// font manager's lookup runs once per (font, trait).
    private static var variants: [Variant: NSFont] = [:]

    static func converted(_ font: NSFont, trait: NSFontTraitMask) -> NSFont {
        let key = Variant(font: font, trait: trait.rawValue)
        if let hit = variants[key] { return hit }
        let made = NSFontManager.shared.convert(font, toHaveTrait: trait)
        variants[key] = made
        return made
    }
}
