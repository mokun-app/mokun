// Chat/MarkdownFlowText.swift
// Renders markdown as selection segments: each flow run is ONE AppKit text
// view, so a drag-selection spans paragraphs, headings and list items (SwiftUI
// `.textSelection` stops at every `Text`). Islands keep their block views.

import AppKit
import MokunGUIKit
import SwiftUI

/// Every markdown block list renders through this stack (message body, quote
/// and details contents) — the grouping lives in `MarkdownFlowSegments`.
struct MarkdownBlockStack: View {
    let blocks: [MarkdownText.Block]
    var sectionDividers = false
    @Environment(\.chatFontSize) private var fontSize

    /// The bundle does not change at runtime; `isBundled` stats two files.
    private static let inlineMathRenders = WebPreviewAssets.isBundled

    var body: some View {
        let segments = MarkdownFlowSegments.build(
            blocks,
            sectionDividers: sectionDividers,
            inlineMathRenders: Self.inlineMathRenders
        )
        if segments.count == 1, case .flow(let items) = segments[0] {
            MarkdownFlowRun(items: items)
        } else {
            VStack(alignment: .leading, spacing: MokunType.blockGap(chatPoints: fontSize)) {
                // Offset ids, not Block.id — two identical siblings hash to the
                // same id and ForEach behavior is undefined for duplicate ids.
                ForEach(Array(segments.enumerated()), id: \.offset) { _, segment in
                    switch segment {
                    case .flow(let items):
                        MarkdownFlowRun(items: items)
                    case .island(let block, let dividerBefore):
                        if dividerBefore {
                            MarkdownSectionDivider()
                        }
                        MarkdownBlockView(block: block)
                    }
                }
            }
        }
    }
}

/// One flow run, styled from the markdown environment.
struct MarkdownFlowRun: View {
    let items: [MarkdownFlowSegments.FlowItem]
    /// nil = the role's rhythm: answer prose vs. sans thinking / tool chrome.
    var lineSpacingScale: CGFloat? = nil
    var foreground: Color? = nil

    @Environment(\.chatFontSize) private var fontSize
    @Environment(\.colorScheme) private var colorScheme
    @Environment(\.markdownProseForeground) private var inheritedForeground
    @Environment(\.markdownProseItalic) private var proseItalic
    @Environment(\.markdownPreferUiFont) private var preferUiFont
    @Environment(\.proseFace) private var proseFace
    @Environment(\.markdownCitationSources) private var citationSources
    @Environment(\.markdownLiveContent) private var isLiveContent
    @Environment(\.transcriptFindNeedle) private var findNeedle

    var body: some View {
        let entry = MarkdownFlowPaletteCache.shared.entry(
            scheme: colorScheme,
            increasedContrast: MokunContrastPreference.shared.isIncreased,
            text: foreground ?? inheritedForeground
        )
        MarkdownFlowTextRepresentable(
            content: MarkdownFlowAttributed.content(items, style: makeStyle(entry), cached: !isLiveContent),
            decorationColor: entry.decoration,
            findNeedle: findNeedle
        )
    }

    private func makeStyle(_ entry: MarkdownFlowPaletteCache.Entry) -> MarkdownFlowStyle {
        let lineSpacing = lineSpacingScale
            ?? (preferUiFont ? MokunType.secondaryLineSpacing : MokunType.answerLineSpacing)
        let key = [
            "\(fontSize)", "\(preferUiFont)", "\(proseFace)", "\(proseItalic)", "\(lineSpacing)",
            entry.colorsKey, citationSources.map(\.url).joined(separator: "\u{1}"),
        ].joined(separator: "|")
        return MarkdownFlowStyle(
            fontSize: CGFloat(fontSize),
            preferUiFont: preferUiFont,
            face: proseFace,
            italic: proseItalic,
            lineSpacingScale: lineSpacing,
            citations: citationSources,
            palette: entry.palette,
            cacheKey: key
        )
    }
}

/// The flow palette resolved to static colors, once per (scheme, Increase
/// Contrast, text color). `foregroundStyle` opacity variants have no dynamic
/// `NSColor` and the style's cache key needs concrete values, but resolving
/// costs an `EnvironmentValues` and a `Color.resolve` per token, which a
/// streaming run paid on every frame. Contrast is part of the key, so a flip
/// needs no invalidation.
@MainActor
final class MarkdownFlowPaletteCache {
    struct Entry {
        let palette: MarkdownFlowStyle.Palette
        let decoration: NSColor
        /// The palette's colors as the style's cache key spells them.
        let colorsKey: String
    }

    private struct Key: Hashable {
        let scheme: ColorScheme
        let increasedContrast: Bool
        /// nil = the default ink.
        let text: Color?
    }

    static let shared = MarkdownFlowPaletteCache()

    /// Bounds the entries a stream of distinct `text` colors could add.
    private static let capacity = 64

    private let resolve: (Color, ColorScheme) -> NSColor
    private var entries: [Key: Entry] = [:]

    init(resolve: @escaping (Color, ColorScheme) -> NSColor = MarkdownFlowPaletteCache.resolveStatic) {
        self.resolve = resolve
    }

    func entry(scheme: ColorScheme, increasedContrast: Bool, text: Color?) -> Entry {
        let key = Key(scheme: scheme, increasedContrast: increasedContrast, text: text)
        if let hit = entries[key] { return hit }
        let palette = MarkdownFlowStyle.Palette(
            text: resolve(text ?? MokunTheme.ink, scheme),
            heading: resolve(MokunTheme.ink, scheme),
            quote: resolve(MokunTheme.inkSecondary, scheme),
            muted: resolve(MokunTheme.inkMuted, scheme),
            accent: resolve(MokunTheme.accent, scheme),
            success: resolve(MokunTheme.success, scheme),
            codeFill: resolve(MokunTheme.inlineCodeFill, scheme)
        )
        let colorsKey = [palette.text, palette.heading, palette.quote, palette.muted, palette.accent, palette.success, palette.codeFill]
            .map(\.description)
            .joined(separator: ",")
        let entry = Entry(palette: palette, decoration: resolve(MokunTheme.border, scheme), colorsKey: colorsKey)
        if entries.count >= Self.capacity { entries.removeAll(keepingCapacity: true) }
        entries[key] = entry
        return entry
    }

    nonisolated static func resolveStatic(_ color: Color, _ scheme: ColorScheme) -> NSColor {
        MokunTheme.resolvedSRGB(color, dark: scheme == .dark) ?? .black
    }
}

struct MarkdownFlowTextRepresentable: NSViewRepresentable {
    let content: NSAttributedString
    let decorationColor: NSColor
    var findNeedle = ""

    func makeNSView(context: Context) -> MarkdownFlowTextView {
        MarkdownFlowTextView()
    }

    func updateNSView(_ view: MarkdownFlowTextView, context: Context) {
        view.appearance = NSAppearance(named: context.environment.colorScheme == .dark ? .darkAqua : .aqua)
        view.setFlowContent(content, decorationColor: decorationColor)
        view.markFind(findNeedle)
    }

    func sizeThatFits(_ proposal: ProposedViewSize, nsView view: MarkdownFlowTextView, context: Context) -> CGSize? {
        let width = proposal.width.flatMap { $0.isFinite && $0 > 0 ? $0 : nil }
        return view.fittingSize(forWidth: width)
    }
}

// MARK: - Text view

final class MarkdownFlowTextView: NSTextView {
    private let decorations = MarkdownFlowLayoutManager()

    init() {
        let storage = NSTextStorage()
        let container = NSTextContainer(size: NSSize(width: 100, height: CGFloat.greatestFiniteMagnitude))
        container.lineFragmentPadding = 0
        container.widthTracksTextView = true
        decorations.addTextContainer(container)
        storage.addLayoutManager(decorations)
        super.init(frame: .zero, textContainer: container)
        isEditable = false
        isSelectable = true
        isRichText = true
        drawsBackground = false
        backgroundColor = .clear
        textContainerInset = .zero
        isVerticallyResizable = false
        isHorizontallyResizable = false
        linkTextAttributes = [.cursor: NSCursor.pointingHand]
    }

    @available(*, unavailable)
    required init?(coder: NSCoder) { nil }

    override init(frame frameRect: NSRect, textContainer container: NSTextContainer?) {
        super.init(frame: frameRect, textContainer: container)
    }

    /// Required so a drag-selection can be copied with ⌘C — otherwise Edit → Copy
    /// targets the chat input.
    override var acceptsFirstResponder: Bool { true }

    func setFlowContent(_ content: NSAttributedString, decorationColor: NSColor) {
        if decorations.decorationColor != decorationColor {
            decorations.decorationColor = decorationColor
            needsDisplay = true
        }
        guard let storage = textStorage, !storage.isEqual(to: content) else { return }
        // A streaming run grows at its end every frame: edit from the first
        // difference so TextKit lays out the changed tail, not the whole run.
        let selection = selectedRanges.map(\.rangeValue)
        let shared = MarkdownFlowAttributed.sharedPrefixLength(storage, content)
        if shared < storage.length || shared < content.length {
            storage.beginEditing()
            storage.replaceCharacters(
                in: NSRange(location: shared, length: storage.length - shared),
                with: content.attributedSubstring(from: NSRange(location: shared, length: content.length - shared))
            )
            storage.endEditing()
        }
        let kept = selection
            .map { NSIntersectionRange($0, NSRange(location: 0, length: storage.length)) }
            .filter { $0.length > 0 }
        if !kept.isEmpty {
            selectedRanges = kept.map { NSValue(range: $0) }
        }
    }

    func markFind(_ needle: String) {
        let marks = TranscriptFindHighlight.ranges(of: needle, in: needle.isEmpty ? "" : string)
        guard marks != decorations.findMarks else { return }
        decorations.findMarks = marks
        needsDisplay = true
    }

    func fittingSize(forWidth width: CGFloat?) -> CGSize {
        guard let container = textContainer, let layoutManager else { return .zero }
        let measureWidth = width ?? CGFloat.greatestFiniteMagnitude
        if container.size.width != measureWidth {
            container.size = NSSize(width: measureWidth, height: CGFloat.greatestFiniteMagnitude)
        }
        layoutManager.ensureLayout(for: container)
        let used = layoutManager.usedRect(for: container)
        // SwiftUI may probe several widths before settling on the frame it
        // already has; tracking only reacts to frame changes, so restore it.
        if bounds.width > 0, container.size.width != bounds.width {
            container.size = NSSize(width: bounds.width, height: CGFloat.greatestFiniteMagnitude)
        }
        return CGSize(width: width ?? ceil(used.width), height: ceil(used.height))
    }

    override func copy(_ sender: Any?) {
        guard let storage = textStorage else { return }
        let text = MarkdownFlowAttributed.copyText(from: storage, ranges: selectedRanges.map(\.rangeValue))
        guard !text.isEmpty else { return }
        ChatRichCopy.copy(item: ChatRichCopy.Item(html: nil, plainText: text))
    }

    override func clicked(onLink link: Any, at charIndex: Int) {
        let url = (link as? URL) ?? (link as? String).flatMap(URL.init(string:))
        guard let url else { return }
        ChatLinkOpenPolicy.open(url)
    }

    /// Without a selection the message's own context menu (Copy / Regenerate…)
    /// stays reachable on the text.
    override func rightMouseDown(with event: NSEvent) {
        if selectedRange().length == 0, let next = nextResponder {
            next.rightMouseDown(with: event)
        } else {
            super.rightMouseDown(with: event)
        }
    }

    /// One selection at a time across the transcript, as in a browser.
    override func resignFirstResponder() -> Bool {
        let resigned = super.resignFirstResponder()
        if resigned {
            setSelectedRange(NSRange(location: selectedRange().location, length: 0))
        }
        return resigned
    }
}

/// Draws quote bars and rules from the flow attributes (TextKit 1).
final class MarkdownFlowLayoutManager: NSLayoutManager {
    var decorationColor: NSColor = .clear
    var findMarks: [NSRange] = []

    override func drawBackground(forGlyphRange glyphsToShow: NSRange, at origin: NSPoint) {
        super.drawBackground(forGlyphRange: glyphsToShow, at: origin)
        guard let storage = textStorage, storage.length > 0 else { return }
        let full = NSRange(location: 0, length: storage.length)
        drawInlineCode(in: storage, range: full, origin: origin)
        drawRules(in: storage, range: full, origin: origin)
        drawQuoteBars(in: storage, range: full, origin: origin)
        // Over the code pills, which would cover a mark beneath them.
        drawFindMarks(findMarks, origin: origin)
    }

    /// One rounded pill per line fragment of each code span. The span's last
    /// glyph and the glyph before it carry a kern of the pill padding (set in
    /// `MarkdownFlowInline`), so the pill widens into reserved space.
    private func drawInlineCode(in storage: NSTextStorage, range: NSRange, origin: NSPoint) {
        storage.enumerateAttribute(.markdownFlowInlineCode, in: range) { value, subrange, _ in
            guard let fill = value as? NSColor else { return }
            let font = storage.attribute(.font, at: subrange.location, effectiveRange: nil) as? NSFont
            let padding = (font?.pointSize ?? 12) / MokunType.inlineCodeEm * MokunType.inlineCodePadEm
            fill.setFill()
            let glyphs = glyphRange(forCharacterRange: subrange, actualCharacterRange: nil)
            enumerateLineFragments(forGlyphRange: glyphs) { fragment, _, container, lineGlyphs, _ in
                let part = NSIntersectionRange(glyphs, lineGlyphs)
                guard part.length > 0 else { return }
                let bounds = self.boundingRect(forGlyphRange: part, in: container)
                let baseline = fragment.minY + self.location(forGlyphAt: part.location).y
                let ascent = font?.ascender ?? 10
                let descent = -(font?.descender ?? -3)
                let top = baseline - ascent - 1.5
                let height = ascent + descent + 3
                let startsRun = part.location == glyphs.location
                let left = startsRun ? max(bounds.minX - padding, 0) : bounds.minX
                let pill = NSRect(x: origin.x + left, y: origin.y + top, width: bounds.maxX - left, height: height)
                NSBezierPath(roundedRect: pill, xRadius: MokunType.inlineCodeRadius, yRadius: MokunType.inlineCodeRadius).fill()
            }
        }
    }

    private func drawRules(in storage: NSTextStorage, range: NSRange, origin: NSPoint) {
        guard let container = textContainers.first else { return }
        decorationColor.withAlphaComponent(0.58).setFill()
        storage.enumerateAttribute(.markdownFlowRule, in: range) { value, subrange, _ in
            guard value != nil else { return }
            let glyph = glyphIndexForCharacter(at: subrange.location)
            let used = lineFragmentUsedRect(forGlyphAt: glyph, effectiveRange: nil)
            let indent = (storage.attribute(.paragraphStyle, at: subrange.location, effectiveRange: nil)
                as? NSParagraphStyle)?.headIndent ?? 0
            NSRect(
                x: origin.x + indent,
                y: origin.y + used.midY,
                width: max(0, container.size.width - indent),
                height: 1
            ).fill()
        }
    }

    private func drawQuoteBars(in storage: NSTextStorage, range: NSRange, origin: NSPoint) {
        var runs: [(range: NSRange, depth: Int)] = []
        storage.enumerateAttribute(.markdownFlowQuoteDepth, in: range) { value, subrange, _ in
            if let depth = value as? Int, depth > 0 { runs.append((subrange, depth)) }
        }
        guard let maxDepth = runs.map(\.depth).max() else { return }
        decorationColor.setFill()
        for level in 1...maxDepth {
            // Merge adjacent runs at this level so the bar spans paragraph gaps.
            var spans: [NSRange] = []
            for run in runs where run.depth >= level {
                if let last = spans.last, NSMaxRange(last) == run.range.location {
                    spans[spans.count - 1] = NSUnionRange(last, run.range)
                } else {
                    spans.append(run.range)
                }
            }
            let x = origin.x + CGFloat(level - 1) * MarkdownFlowAttributed.quoteIndent
            for span in spans {
                let first = lineFragmentUsedRect(forGlyphAt: glyphIndexForCharacter(at: span.location), effectiveRange: nil)
                let last = lineFragmentUsedRect(
                    forGlyphAt: glyphIndexForCharacter(at: NSMaxRange(span) - 1),
                    effectiveRange: nil
                )
                let bar = NSRect(
                    x: x,
                    y: origin.y + first.minY,
                    width: MarkdownFlowAttributed.quoteBarWidth,
                    height: max(0, last.maxY - first.minY)
                )
                NSBezierPath(roundedRect: bar, xRadius: 1.5, yRadius: 1.5).fill()
            }
        }
    }
}
