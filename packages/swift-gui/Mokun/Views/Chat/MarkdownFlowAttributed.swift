// Chat/MarkdownFlowAttributed.swift
// Builds the attributed text of one flow run (see `MarkdownFlowSegments`):
// prose, headings, lists, quotes and rules become paragraphs of ONE string, so
// the text view can select across them. Layout that stacks would express
// is paragraph style here: block gaps are paragraph spacing, list
// markers sit on tab stops with a hanging indent, quote bars and rules are
// drawn by `MarkdownFlowLayoutManager` from the attributes below.
//
// Copy fidelity: list markers, citation chips, rules and paragraph breaks carry
// a `markdownFlowCopyText` box with the text a copy should produce, so ⌘C
// returns "• item" / "[3]" / blank lines instead of tabs and U+FFFC.

import AppKit
import MokunGUIKit
import SwiftUI

extension NSAttributedString.Key {
    static let markdownFlowCopyText = NSAttributedString.Key("mokun.markdownFlow.copyText")
    /// Int — number of enclosing blockquotes; the layout manager draws one bar per level.
    static let markdownFlowQuoteDepth = NSAttributedString.Key("mokun.markdownFlow.quoteDepth")
    static let markdownFlowRule = NSAttributedString.Key("mokun.markdownFlow.rule")
    /// NSColor — the pill fill behind an inline code span; the layout manager draws it.
    static let markdownFlowInlineCode = NSAttributedString.Key("mokun.markdownFlow.inlineCode")
}

/// Reference type on purpose: equal strings in adjacent ranges must not merge
/// into one attribute run, or a copy would emit the replacement only once.
final class MarkdownFlowCopyText: NSObject {
    let value: String
    init(_ value: String) { self.value = value }
}

struct MarkdownFlowStyle {
    struct Palette {
        let text: NSColor
        let heading: NSColor
        let quote: NSColor
        let muted: NSColor
        let accent: NSColor
        let success: NSColor
        let codeFill: NSColor
    }

    var fontSize: CGFloat
    /// Thinking / tool chrome: sans, one step under the answer.
    var preferUiFont = false
    /// The answer's face on this surface.
    var face = ProseFace.serif
    var italic = false
    var lineSpacingScale: CGFloat = 0.35
    var citations: [MessageCitation] = []
    var palette: Palette
    /// Everything above that changes the output, including the resolved colors.
    var cacheKey: String

    /// The answer text inline code sits in; thinking and tool chrome keep the chat size.
    var inlineCodeReferencePoints: CGFloat { preferUiFont ? fontSize : face.bodyPoints(chatPoints: fontSize) }

    var blockSpacing: CGFloat { MokunType.blockGap(chatPoints: Double(fontSize)) }
    var itemSpacing: CGFloat { MokunType.listItemGap(chatPoints: Double(fontSize)) }
}

@MainActor
enum MarkdownFlowAttributed {
    nonisolated static let quoteIndent: CGFloat = 13
    nonisolated static let quoteBarWidth: CGFloat = 3

    private static let cache: NSCache<NSString, NSAttributedString> = {
        let cache = NSCache<NSString, NSAttributedString>()
        cache.countLimit = 256
        return cache
    }()

    /// Live tails change every frame — caching them only evicts finished runs.
    static func content(
        _ items: [MarkdownFlowSegments.FlowItem],
        style: MarkdownFlowStyle,
        cached: Bool
    ) -> NSAttributedString {
        guard cached else { return build(items, style: style) }
        let key = (style.cacheKey + "\u{2}" + items.map(signature).joined(separator: "\u{3}")) as NSString
        if let hit = cache.object(forKey: key) { return hit }
        let built = build(items, style: style)
        cache.setObject(built, forKey: key)
        return built
    }

    static func build(_ items: [MarkdownFlowSegments.FlowItem], style: MarkdownFlowStyle) -> NSAttributedString {
        var writer = MarkdownFlowWriter(style: style)
        for item in items {
            if item.dividerBefore {
                writer.rule(depth: 0, indent: 0)
                writer.endBlock(gap: style.blockSpacing - 2)
            }
            writer.block(item.block, depth: 0, gap: style.blockSpacing)
        }
        return writer.finish()
    }

    nonisolated private static let blankLines = try? NSRegularExpression(pattern: "\\n[ \\t]*(?:\\n[ \\t]*)+")

    /// The paragraphs of one prose block: runs of blank lines separate them,
    /// single line breaks stay inside a paragraph.
    nonisolated static func paragraphs(of body: String) -> [String] {
        guard let blankLines else { return [body] }
        let text = body as NSString
        var out: [String] = []
        var start = 0
        for match in blankLines.matches(in: body, range: NSRange(location: 0, length: text.length)) {
            out.append(text.substring(with: NSRange(location: start, length: match.range.location - start)))
            start = NSMaxRange(match.range)
        }
        out.append(text.substring(from: start))
        return out.filter { !$0.trimmingCharacters(in: .whitespaces).isEmpty }
    }

    /// Plain text for the selected ranges with every copy box applied.
    nonisolated static func copyText(from storage: NSAttributedString, ranges: [NSRange]) -> String {
        let full = NSRange(location: 0, length: storage.length)
        let pieces = ranges
            .map { NSIntersectionRange($0, full) }
            .filter { $0.length > 0 }
            .sorted { $0.location < $1.location }
            .map { range -> String in
                var out = ""
                storage.enumerateAttribute(.markdownFlowCopyText, in: range) { value, subrange, _ in
                    if let box = value as? MarkdownFlowCopyText {
                        out += box.value
                    } else {
                        out += (storage.string as NSString).substring(with: subrange)
                    }
                }
                return out
                    .replacingOccurrences(of: "\u{2028}", with: "\n")
                    .replacingOccurrences(of: "\u{FFFC}", with: "")
            }
        return pieces.joined(separator: "\n")
    }

    /// UTF-16 length of the start both strings share, attributes included: the
    /// part of a streaming run an update leaves untouched. Copy boxes compare by
    /// value (their identity differs per build); other attachments by identity,
    /// so the prefix ends before the first one.
    nonisolated static func sharedPrefixLength(_ old: NSAttributedString, _ new: NSAttributedString) -> Int {
        let oldText = old.string as NSString
        let newText = new.string as NSString
        var shared = (oldText.commonPrefix(with: newText as String, options: .literal) as NSString).length
        for text in [oldText, newText] where shared < text.length {
            shared = min(shared, text.rangeOfComposedCharacterSequence(at: shared).location)
        }
        var location = 0
        while location < shared {
            let window = NSRange(location: location, length: shared - location)
            var oldRun = NSRange()
            var newRun = NSRange()
            let oldAttributes = old.attributes(at: location, longestEffectiveRange: &oldRun, in: window)
            let newAttributes = new.attributes(at: location, longestEffectiveRange: &newRun, in: window)
            guard attributesMatch(oldAttributes, newAttributes) else { return location }
            location += max(1, min(oldRun.length, newRun.length))
        }
        return shared
    }

    nonisolated private static func attributesMatch(
        _ old: [NSAttributedString.Key: Any],
        _ new: [NSAttributedString.Key: Any]
    ) -> Bool {
        var old = old
        var new = new
        let oldCopy = old.removeValue(forKey: .markdownFlowCopyText) as? MarkdownFlowCopyText
        let newCopy = new.removeValue(forKey: .markdownFlowCopyText) as? MarkdownFlowCopyText
        return oldCopy?.value == newCopy?.value && (old as NSDictionary).isEqual(new as NSDictionary)
    }

    /// Exact cache identity of a flow block (`Block.id` hashes the text).
    private static func signature(_ item: MarkdownFlowSegments.FlowItem) -> String {
        (item.dividerBefore ? "d" : "") + describe(item.block)
    }

    private static func describe(_ block: MarkdownText.Block) -> String {
        func items(_ list: [MarkdownText.ListItem]) -> String {
            list.map { "\($0.kind)\u{4}\($0.text)\u{5}\(items($0.children))\u{6}" }.joined()
        }
        switch block {
        case .prose(let text): return "p\u{1}" + text
        case .heading(let level, let text): return "h\(level)\u{1}" + text
        case .rule: return "r"
        case .bulletList(let list): return "b\u{1}" + items(list)
        case .numberedList(let list):
            return "n\u{1}" + list.map { "\($0.0)\u{7}" + items([$0.1]) }.joined()
        case .blockquote(let inner): return "q\u{1}" + inner.map(describe).joined(separator: "\u{8}") + "\u{9}"
        default: return "x\u{1}" + block.id
        }
    }
}

// MARK: - Writer

@MainActor
private struct MarkdownFlowWriter {
    private struct Paragraph {
        let text: NSMutableAttributedString
        let style: NSMutableParagraphStyle
        let depth: Int
        var isRule = false
        /// Copy text of the break after this paragraph.
        var breakCopy = "\n"
    }

    private let style: MarkdownFlowStyle
    private var paragraphs: [Paragraph] = []

    init(style: MarkdownFlowStyle) {
        self.style = style
    }

    private var baseFont: NSFont {
        // Secondary prose (thinking, tool chrome) sits one step under the
        // answer: optically one point smaller than the matching sans size.
        let plain = style.preferUiFont
            ? NSFont.systemFont(ofSize: MokunType.proseMatchedSansSize(Double(style.fontSize) - 1))
            : MokunTheme.bodyNSFont(size: style.fontSize, face: style.face)
        return style.italic ? MarkdownFlowInline.converted(plain, trait: .italicFontMask) : plain
    }

    mutating func block(_ block: MarkdownText.Block, depth: Int, gap: CGFloat) {
        let indent = CGFloat(depth) * MarkdownFlowAttributed.quoteIndent
        let color = depth > 0 ? style.palette.quote : style.palette.text
        switch block {
        case .prose(let text):
            let body = text.trimmingCharacters(in: .whitespacesAndNewlines)
            guard !body.isEmpty else { return }
            // A blank line starts a new paragraph. Left inside one paragraph it
            // would render as a full empty line on top of the block gap.
            let paragraphs = MarkdownFlowAttributed.paragraphs(of: body)
            for (index, paragraph) in paragraphs.enumerated() {
                append(inline(paragraph, font: baseFont, color: color), depth: depth, first: indent, head: indent)
                if index < paragraphs.count - 1 { endBlock(gap: gap) }
            }
        case .heading(let level, let text):
            let size: CGFloat = switch level {
            case 1: MokunType.chatSize(Double(style.fontSize), offset: 8, min: 22, max: 30)
            case 2: MokunType.chatSize(Double(style.fontSize), offset: 4, min: 18, max: 24)
            default: MokunType.chatSize(Double(style.fontSize), offset: 1, min: 15, max: 20)
            }
            let font = MokunTheme.serifNSFont(size: size, weight: .semibold)
            let headingColor = depth > 0 ? style.palette.quote : style.palette.heading
            append(inline(text, font: font, color: headingColor), depth: depth, first: indent, head: indent)
            paragraphs[paragraphs.count - 1].style.paragraphSpacingBefore = level == 1 ? 6 : 3
        case .rule:
            rule(depth: depth, indent: indent)
            endBlock(gap: gap + 2)
            return
        case .bulletList(let items):
            list(items.map { (Int?.none, $0) }, level: 0, depth: depth, indent: indent)
        case .numberedList(let items):
            list(items.map { (Optional($0.0), $0.1) }, level: 0, depth: depth, indent: indent)
        case .blockquote(let inner):
            for child in inner {
                self.block(child, depth: depth + 1, gap: gap)
            }
        case .code, .mermaid, .math, .image, .html, .details, .table, .footnotes:
            assertionFailure("island block reached the flow writer")
            return
        }
        endBlock(gap: gap)
    }

    mutating func rule(depth: Int, indent: CGFloat) {
        let text = NSMutableAttributedString(
            string: "\u{200B}",
            attributes: [
                .font: NSFont.systemFont(ofSize: 1),
                .markdownFlowCopyText: MarkdownFlowCopyText(""),
            ]
        )
        append(text, depth: depth, first: indent, head: indent)
        let last = paragraphs.count - 1
        paragraphs[last].isRule = true
        paragraphs[last].style.minimumLineHeight = 1
        paragraphs[last].style.maximumLineHeight = 1
        paragraphs[last].style.lineSpacing = 0
        paragraphs[last].style.paragraphSpacingBefore = 2
    }

    /// Gap and copied break after the block that just ended.
    mutating func endBlock(gap: CGFloat) {
        guard let last = paragraphs.indices.last else { return }
        paragraphs[last].style.paragraphSpacing = gap
        // A rule copies as the blank line the block break already produced.
        paragraphs[last].breakCopy = paragraphs[last].isRule ? "" : "\n\n"
    }

    private mutating func list(
        _ items: [(Int?, MarkdownText.ListItem)],
        level: Int,
        depth: Int,
        indent: CGFloat
    ) {
        let itemGap = style.itemSpacing
        let base = indent + CGFloat(level) * Self.listIndentStep
        let copyIndent = String(repeating: "  ", count: level)
        let font = baseFont
        for (number, item) in items {
            let checked = item.kind == .taskChecked
            let textColor = checked ? style.palette.muted : (depth > 0 ? style.palette.quote : style.palette.text)
            let line = NSMutableAttributedString()
            let tabs: [NSTextTab]
            let head: CGFloat
            if let number {
                head = base + 26
                tabs = [NSTextTab(textAlignment: .right, location: base + 20), NSTextTab(textAlignment: .left, location: head)]
                let markerFont = style.preferUiFont
                    ? NSFont.systemFont(ofSize: baseFont.pointSize, weight: .semibold)
                    : MokunTheme.bodyNSFont(size: style.fontSize, face: style.face, weight: .semibold)
                line.append(NSAttributedString(string: "\t\(number).\t", attributes: [
                    .font: markerFont,
                    .foregroundColor: style.palette.accent.withAlphaComponent(0.95),
                    .markdownFlowCopyText: MarkdownFlowCopyText("\(copyIndent)\(number). "),
                ]))
            } else if item.kind == .plain {
                head = base + 16
                tabs = [NSTextTab(textAlignment: .center, location: base + 5), NSTextTab(textAlignment: .left, location: head)]
                line.append(NSAttributedString(string: "\t•\t", attributes: [
                    .font: font,
                    .foregroundColor: style.palette.accent.withAlphaComponent(0.85),
                    .markdownFlowCopyText: MarkdownFlowCopyText("\(copyIndent)• "),
                ]))
            } else {
                head = base + 20
                tabs = [NSTextTab(textAlignment: .center, location: base + 7), NSTextTab(textAlignment: .left, location: head)]
                line.append(taskMarker(checked: checked, font: font, copy: "\(copyIndent)\(checked ? "☑" : "☐") "))
            }
            let body = inline(item.text, font: font, color: textColor)
            if checked {
                body.addAttributes(
                    [.strikethroughStyle: NSUnderlineStyle.single.rawValue, .strikethroughColor: style.palette.muted],
                    range: NSRange(location: 0, length: body.length)
                )
            }
            line.append(body)
            append(line, depth: depth, first: base, head: head, tabs: tabs)
            paragraphs[paragraphs.count - 1].style.paragraphSpacing = itemGap
            if !item.children.isEmpty {
                list(item.children.map { ($0.number, $0) }, level: level + 1, depth: depth, indent: indent)
                paragraphs[paragraphs.count - 1].style.paragraphSpacing = itemGap
            }
        }
    }

    private static let listIndentStep: CGFloat = 18

    private func taskMarker(checked: Bool, font: NSFont, copy: String) -> NSAttributedString {
        let color = checked ? style.palette.success : style.palette.muted
        // Palette layers of `checkmark.square.fill`: the check, then the square.
        let config = NSImage.SymbolConfiguration(pointSize: MokunIconSize.inline, weight: .regular)
            .applying(NSImage.SymbolConfiguration(paletteColors: checked ? [.white, color] : [color]))
        let symbol = NSImage(systemSymbolName: checked ? "checkmark.square.fill" : "square", accessibilityDescription: nil)?
            .withSymbolConfiguration(config)
        let marker = NSMutableAttributedString(string: "\t", attributes: [.font: font])
        if let symbol {
            let attachment = NSTextAttachment()
            attachment.image = symbol
            let size = symbol.size
            attachment.bounds = CGRect(x: 0, y: (font.capHeight - size.height) / 2, width: size.width, height: size.height)
            marker.append(NSAttributedString(attachment: attachment))
        } else {
            marker.append(NSAttributedString(string: checked ? "☑" : "☐", attributes: [.font: font, .foregroundColor: color]))
        }
        marker.append(NSAttributedString(string: "\t", attributes: [.font: font]))
        marker.addAttribute(.markdownFlowCopyText, value: MarkdownFlowCopyText(copy), range: NSRange(location: 0, length: marker.length))
        return marker
    }

    private func inline(_ text: String, font: NSFont, color: NSColor) -> NSMutableAttributedString {
        MarkdownFlowInline.attributed(text, font: font, color: color, style: style)
    }

    private mutating func append(
        _ text: NSMutableAttributedString,
        depth: Int,
        first: CGFloat,
        head: CGFloat,
        tabs: [NSTextTab] = []
    ) {
        let paragraph = NSMutableParagraphStyle()
        paragraph.lineSpacing = style.fontSize * style.lineSpacingScale
        paragraph.firstLineHeadIndent = first
        paragraph.headIndent = head
        paragraph.tabStops = tabs
        paragraphs.append(Paragraph(text: text, style: paragraph, depth: depth))
    }

    func finish() -> NSAttributedString {
        let out = NSMutableAttributedString()
        for (index, paragraph) in paragraphs.enumerated() {
            let start = out.length
            out.append(paragraph.text)
            let isLast = index == paragraphs.count - 1
            if isLast {
                // Trailing spacing would pad the run below its last line.
                paragraph.style.paragraphSpacing = 0
            } else {
                var attributes = paragraph.text.length > 0
                    ? paragraph.text.attributes(at: paragraph.text.length - 1, effectiveRange: nil)
                    : [:]
                attributes[.markdownFlowCopyText] = MarkdownFlowCopyText(paragraph.breakCopy)
                attributes[.link] = nil
                attributes[.attachment] = nil
                // A break that kept a trailing code span's pill would stretch it to the line end.
                attributes[.markdownFlowInlineCode] = nil
                attributes[.kern] = nil
                out.append(NSAttributedString(string: "\n", attributes: attributes))
            }
            let range = NSRange(location: start, length: out.length - start)
            out.addAttribute(.paragraphStyle, value: paragraph.style, range: range)
            if paragraph.depth > 0 {
                out.addAttribute(.markdownFlowQuoteDepth, value: paragraph.depth, range: range)
            }
            if paragraph.isRule {
                out.addAttribute(.markdownFlowRule, value: true, range: range)
            }
        }
        return out
    }
}
