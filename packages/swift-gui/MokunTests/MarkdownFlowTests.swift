import MokunGUIKit
import AppKit
import SwiftUI
import XCTest
@testable import Mokun

@MainActor
final class MarkdownFlowTests: XCTestCase {
    // MARK: Segments

    func testConsecutiveTextBlocksShareOneFlowRunAndCodeStaysAnIsland() {
        let blocks = MarkdownText.parseBlocks("""
        # Title

        Para one.

        - a
        - b

        ```swift
        let x = 1
        ```

        After.
        """)

        let segments = MarkdownFlowSegments.build(blocks, sectionDividers: false, inlineMathRenders: true)

        XCTAssertEqual(segments.count, 3)
        guard case .flow(let first) = segments[0] else { return XCTFail("Expected flow run first") }
        XCTAssertEqual(first.count, 3)
        guard case .island(.code, _) = segments[1] else { return XCTFail("Expected code island") }
        guard case .flow(let last) = segments[2] else { return XCTFail("Expected trailing flow run") }
        XCTAssertEqual(last.count, 1)
    }

    func testInlineMathKeepsTextBlockAnIslandOnlyWhileKaTeXRenders() {
        let blocks: [MarkdownText.Block] = [.prose("Energy is $E = mc^2$ here."), .prose("Plain.")]

        let withKaTeX = MarkdownFlowSegments.build(blocks, sectionDividers: false, inlineMathRenders: true)
        guard case .island(.prose, _) = withKaTeX.first else { return XCTFail("Math prose must stay an island") }
        XCTAssertEqual(withKaTeX.count, 2)

        let without = MarkdownFlowSegments.build(blocks, sectionDividers: false, inlineMathRenders: false)
        guard case .flow(let items) = without.first else { return XCTFail("Expected one flow run") }
        XCTAssertEqual(without.count, 1)
        XCTAssertEqual(items.count, 2)
    }

    func testQuoteJoinsTheFlowUnlessItHoldsAnIsland() {
        let textQuote = MarkdownText.Block.blockquote(blocks: [.prose("Quoted"), .bulletList(items: [.init(kind: .plain, text: "x")])])
        let codeQuote = MarkdownText.Block.blockquote(blocks: [.prose("Quoted"), .code(lang: "sh", code: "ls")])

        XCTAssertTrue(MarkdownFlowSegments.isFlow(textQuote, inlineMathRenders: true))
        XCTAssertFalse(MarkdownFlowSegments.isFlow(codeQuote, inlineMathRenders: true))
    }

    func testSectionDividerAndEmptyProseSurviveGrouping() {
        let blocks: [MarkdownText.Block] = [.prose("Intro"), .prose("   "), .heading(level: 2, text: "Section")]

        let segments = MarkdownFlowSegments.build(blocks, sectionDividers: true, inlineMathRenders: true)

        guard case .flow(let items) = segments.first else { return XCTFail("Expected flow run") }
        XCTAssertEqual(items.count, 2, "empty prose is dropped")
        XCTAssertFalse(items[0].dividerBefore)
        XCTAssertTrue(items[1].dividerBefore)
    }

    // MARK: Attributed text + copy

    func testRunCopiesAsReadableTextWithBlockBreaksAndBullets() {
        let text = build([.heading(level: 1, text: "Title"), .prose("Para one."), .bulletList(items: [
            .init(kind: .plain, text: "a"),
            .init(kind: .plain, text: "b"),
        ])])

        XCTAssertEqual(copyAll(text), "Title\n\nPara one.\n\n• a\n• b")
    }

    func testNestedNumberedAndTaskItemsCopyWithMarkersAndIndent() {
        let text = build([
            .numberedList(items: [
                (1, .init(kind: .plain, text: "one", children: [.init(kind: .plain, text: "child")])),
                (2, .init(kind: .plain, text: "two")),
            ]),
            .bulletList(items: [.init(kind: .taskChecked, text: "done"), .init(kind: .taskUnchecked, text: "open")]),
        ])

        XCTAssertEqual(copyAll(text), "1. one\n  • child\n2. two\n\n☑ done\n☐ open")
    }

    func testHardBreakStaysInsideTheParagraphAndCopiesAsNewline() {
        let text = build([.prose("line one\nline two")])

        XCTAssertTrue(text.string.contains("\u{2028}"))
        XCTAssertFalse(text.string.contains("\n"))
        XCTAssertEqual(copyAll(text), "line one\nline two")
    }

    func testRuleCopiesAsTheBlankLineBetweenBlocks() {
        let text = build([.prose("Above"), .rule, .prose("Below")])

        XCTAssertEqual(copyAll(text), "Above\n\nBelow")
        var ruleCount = 0
        text.enumerateAttribute(.markdownFlowRule, in: NSRange(location: 0, length: text.length)) { value, _, _ in
            if value != nil { ruleCount += 1 }
        }
        XCTAssertEqual(ruleCount, 1)
    }

    func testPartialSelectionCopiesOnlyTheSelectedText() {
        let text = build([.prose("Alpha beta"), .prose("Gamma delta")])
        let start = (text.string as NSString).range(of: "beta").location
        let end = NSMaxRange((text.string as NSString).range(of: "Gamma"))

        let copied = MarkdownFlowAttributed.copyText(from: text, ranges: [NSRange(location: start, length: end - start)])

        XCTAssertEqual(copied, "beta\n\nGamma")
    }

    func testCitationLinkBecomesChipThatCopiesAsItsNumber() {
        let citation = MessageCitation(url: "https://example.com/docs", title: "Docs", publishedAt: nil)
        let text = build([.prose("See [1](https://example.com/docs) now.")], citations: [citation])

        XCTAssertTrue(text.string.contains("\u{FFFC}"), "chip renders as an attachment")
        XCTAssertEqual(copyAll(text), "See [1] now.")
    }

    func testEmphasisAndCodeSpansKeepTheirFonts() {
        let text = build([.prose("plain **bold** and `code`")])
        let string = text.string as NSString

        let bold = text.attribute(.font, at: string.range(of: "bold").location, effectiveRange: nil) as? NSFont
        let code = text.attribute(.font, at: string.range(of: "code").location, effectiveRange: nil) as? NSFont
        let plain = text.attribute(.font, at: 0, effectiveRange: nil) as? NSFont

        XCTAssertTrue(bold.map { NSFontManager.shared.traits(of: $0).contains(.boldFontMask) } ?? false)
        XCTAssertFalse(plain.map { NSFontManager.shared.traits(of: $0).contains(.boldFontMask) } ?? true)
        XCTAssertTrue(code?.isFixedPitch ?? false)
    }

    func testQuoteParagraphsCarryTheirDepthAndIndent() {
        let text = build([.prose("Outside"), .blockquote(blocks: [.prose("Inside")])])
        let inside = (text.string as NSString).range(of: "Inside").location

        XCTAssertEqual(text.attribute(.markdownFlowQuoteDepth, at: inside, effectiveRange: nil) as? Int, 1)
        XCTAssertNil(text.attribute(.markdownFlowQuoteDepth, at: 0, effectiveRange: nil))
        let style = text.attribute(.paragraphStyle, at: inside, effectiveRange: nil) as? NSParagraphStyle
        XCTAssertEqual(style?.headIndent, MarkdownFlowAttributed.quoteIndent)
    }

    // MARK: Text view

    func testTextViewMeasuresTallerWhenNarrower() {
        let view = MarkdownFlowTextView()
        view.setFlowContent(build([.prose(String(repeating: "word ", count: 80))]), decorationColor: .gray)

        let wide = view.fittingSize(forWidth: 600)
        let narrow = view.fittingSize(forWidth: 200)

        XCTAssertGreaterThan(wide.height, 0)
        XCTAssertGreaterThan(narrow.height, wide.height)
        XCTAssertEqual(narrow.width, 200)
    }

    func testStreamingUpdateKeepsTheUserSelection() {
        let view = MarkdownFlowTextView()
        view.setFlowContent(build([.prose("First paragraph.")]), decorationColor: .gray)
        view.setSelectedRange(NSRange(location: 0, length: 5))

        view.setFlowContent(build([.prose("First paragraph."), .prose("Second arrives")]), decorationColor: .gray)

        XCTAssertEqual(view.selectedRange(), NSRange(location: 0, length: 5))
        XCTAssertTrue(view.string.hasSuffix("Second arrives"))
    }

    func testAppendingToAStreamedRunEditsOnlyTheSuffix() throws {
        let view = MarkdownFlowTextView()
        let storage = try XCTUnwrap(view.textStorage)
        let first = build([.prose("One"), .prose("Two grows **bold** and")])
        view.setFlowContent(first, decorationColor: .gray)
        let breakBox = storage.attribute(.markdownFlowCopyText, at: 3, effectiveRange: nil) as? MarkdownFlowCopyText
        XCTAssertNotNil(breakBox)
        let recorder = EditRecorder()
        storage.delegate = recorder

        let second = build([.prose("One"), .prose("Two grows **bold** and keeps going")])
        view.setFlowContent(second, decorationColor: .gray)

        XCTAssertEqual(recorder.edits.count, 1)
        let edit = try XCTUnwrap(recorder.edits.first)
        XCTAssertGreaterThanOrEqual(edit.location, "One\n".utf16.count)
        let kept = storage.attribute(.markdownFlowCopyText, at: 3, effectiveRange: nil) as? MarkdownFlowCopyText
        XCTAssertTrue(kept === breakBox, "the untouched prefix keeps its own attribute objects")
        assertSameContent(storage, second)
    }

    func testChangeInsideThePrefixStillYieldsTheNewContent() throws {
        let view = MarkdownFlowTextView()
        let storage = try XCTUnwrap(view.textStorage)
        view.setFlowContent(build([.prose("Alpha **beta** gamma")]), decorationColor: .gray)

        let next = build([.prose("Alpha beta **gamma** delta")])
        view.setFlowContent(next, decorationColor: .gray)

        assertSameContent(storage, next)
        let beta = (storage.string as NSString).range(of: "beta").location
        let font = storage.attribute(.font, at: beta, effectiveRange: nil) as? NSFont
        XCTAssertFalse(font.map { NSFontManager.shared.traits(of: $0).contains(.boldFontMask) } ?? true)
    }

    func testSharedPrefixStopsAtTheFirstChangedAttributeOrCharacter() {
        let bold = build([.prose("Alpha **beta** gamma")])
        let plain = build([.prose("Alpha beta gamma")])
        XCTAssertEqual(MarkdownFlowAttributed.sharedPrefixLength(bold, plain), 6)
        XCTAssertEqual(MarkdownFlowAttributed.sharedPrefixLength(plain, plain), plain.length)

        let grown = build([.prose("Alpha beta gamma delta")])
        XCTAssertEqual(MarkdownFlowAttributed.sharedPrefixLength(plain, grown), plain.length)

        XCTAssertEqual(
            MarkdownFlowAttributed.sharedPrefixLength(NSAttributedString(string: "x"), NSAttributedString(string: "y")),
            0
        )
        // Equal high surrogate, different low one: the cut may not split the pair.
        XCTAssertEqual(
            MarkdownFlowAttributed.sharedPrefixLength(NSAttributedString(string: "A😀"), NSAttributedString(string: "A😁")),
            1
        )
    }

    func testSelectionBeforeTheEditPointSurvivesAnAppend() throws {
        let view = MarkdownFlowTextView()
        view.setFlowContent(build([.prose("First paragraph."), .prose("Second")]), decorationColor: .gray)
        view.setSelectedRange(NSRange(location: 6, length: 9))

        view.setFlowContent(build([.prose("First paragraph."), .prose("Second arrives and grows")]), decorationColor: .gray)

        XCTAssertEqual(view.selectedRange(), NSRange(location: 6, length: 9))
        XCTAssertEqual((view.string as NSString).substring(with: view.selectedRange()), "paragraph")
    }

    func testFontVariantsAreCachedPerBaseFontAndTrait() {
        let base = NSFont.systemFont(ofSize: 14)
        let bold = MarkdownFlowInline.converted(base, trait: .boldFontMask)

        XCTAssertTrue(bold === MarkdownFlowInline.converted(NSFont.systemFont(ofSize: 14), trait: .boldFontMask))
        XCTAssertFalse(bold === MarkdownFlowInline.converted(base, trait: .italicFontMask))
        XCTAssertFalse(bold === MarkdownFlowInline.converted(NSFont.systemFont(ofSize: 15), trait: .boldFontMask))
    }

    // MARK: Hosted in SwiftUI (sizing is the representable's job)

    func testStreamingGrowthResizesTheHostedFlowView() throws {
        let model = HostedText(text: "Short start.", width: 400)
        let (window, host) = hostWindow(model)
        defer { window.orderOut(nil) }
        let view = try XCTUnwrap(Self.firstFlowView(in: host))
        let before = view.frame.height

        for step in 1...6 {
            model.text += " More streamed words arrive in chunk \(step) and keep wrapping the paragraph further."
            RunLoop.main.run(until: Date().addingTimeInterval(0.05))
        }
        model.text += "\n\n- bullet one\n- bullet two"
        RunLoop.main.run(until: Date().addingTimeInterval(0.3))

        XCTAssertGreaterThan(view.frame.height, before * 3)
        XCTAssertEqual(view.frame.height, view.fittingSize(forWidth: view.frame.width).height, accuracy: 1)
    }

    func testNarrowerColumnReflowsTheHostedFlowView() throws {
        let model = HostedText(text: String(repeating: "Wrapping words in a resizable column. ", count: 12), width: 600)
        let (window, host) = hostWindow(model)
        defer { window.orderOut(nil) }
        let view = try XCTUnwrap(Self.firstFlowView(in: host))
        let wide = view.frame.height

        model.width = 250
        RunLoop.main.run(until: Date().addingTimeInterval(0.3))

        XCTAssertEqual(view.frame.width, 250, accuracy: 1)
        XCTAssertEqual(view.textContainer?.size.width ?? 0, 250, accuracy: 1)
        XCTAssertEqual(view.frame.height, view.fittingSize(forWidth: 250).height, accuracy: 1)
        XCTAssertGreaterThan(view.frame.height, wide * 1.8)
    }

    // MARK: Rhythm, inline code

    func testBlankLineSplitsProseIntoParagraphsWithTheBlockGap() {
        let text = build([.prose("First.\n\nSecond.\n   \n\nThird line a\nstill third")])

        XCTAssertEqual(copyAll(text), "First.\n\nSecond.\n\nThird line a\nstill third")
        XCTAssertEqual(gaps(text), [10.5, 10.5, 0])
    }

    func testEveryBlockTransitionUsesOneGapAndListItemsTheirOwn() {
        let text = build([
            .prose("Intro."),
            .bulletList(items: [.init(kind: .plain, text: "a"), .init(kind: .plain, text: "b")]),
            .prose("Mid."),
            .numberedList(items: [(1, .init(kind: .plain, text: "x", children: [.init(kind: .plain, text: "y")])), (2, .init(kind: .plain, text: "z"))]),
            .prose("End."),
        ])
        let block = MokunType.blockGap(chatPoints: 14)
        let item = MokunType.listItemGap(chatPoints: 14)

        XCTAssertEqual(block, 10.5, accuracy: 0.001)
        XCTAssertEqual(item, 4.2, accuracy: 0.001)
        // intro | a b | mid | x y z | end
        XCTAssertEqual(gaps(text), [block, item, block, block, item, item, block, 0])
    }

    func testInlineCodeIsSmallerMonoWithPillFillAndInkText() {
        let text = build([.prose("use `code` here")])
        let at = (text.string as NSString).range(of: "code").location

        let font = text.attribute(.font, at: at, effectiveRange: nil) as? NSFont
        XCTAssertEqual(font?.pointSize ?? 0, 14 * 0.86, accuracy: 0.01)
        XCTAssertTrue(font?.isFixedPitch ?? false)
        XCTAssertEqual(text.attribute(.markdownFlowInlineCode, at: at, effectiveRange: nil) as? NSColor, .gray)
        XCTAssertEqual(text.attribute(.foregroundColor, at: at, effectiveRange: nil) as? NSColor, .textColor)
        XCTAssertEqual(copyAll(text), "use code here")
    }

    func testParagraphBreakAfterTrailingCodeCarriesNoPill() {
        let text = build([.prose("Name: `cfg-edit`\n\nImage: `alpine`")])
        let breakAt = (text.string as NSString).range(of: "\n").location
        XCTAssertNotEqual(breakAt, NSNotFound)
        XCTAssertNil(text.attribute(.markdownFlowInlineCode, at: breakAt, effectiveRange: nil))
        XCTAssertNil(text.attribute(.kern, at: breakAt, effectiveRange: nil))
    }

    // MARK: Helpers

    /// Paragraph spacing after each paragraph, in order.
    private func gaps(_ text: NSAttributedString) -> [CGFloat] {
        var out: [CGFloat] = []
        var location = 0
        while location < text.length {
            let style = text.attribute(.paragraphStyle, at: location, effectiveRange: nil) as? NSParagraphStyle
            out.append(style?.paragraphSpacing ?? 0)
            let rest = NSRange(location: location, length: text.length - location)
            let next = (text.string as NSString).range(of: "\n", range: rest)
            location = next.location == NSNotFound ? text.length : NSMaxRange(next)
        }
        return out
    }

    private func build(_ blocks: [MarkdownText.Block], citations: [MessageCitation] = []) -> NSAttributedString {
        let palette = MarkdownFlowStyle.Palette(
            text: .textColor, heading: .textColor, quote: .secondaryLabelColor,
            muted: .tertiaryLabelColor, accent: .orange, success: .green, codeFill: .gray
        )
        let style = MarkdownFlowStyle(fontSize: 14, citations: citations, palette: palette, cacheKey: "test")
        return MarkdownFlowAttributed.build(blocks.map { .init(block: $0, dividerBefore: false) }, style: style)
    }

    /// Same characters, fonts and paragraph styles as `expected`, character by character.
    private func assertSameContent(
        _ storage: NSAttributedString,
        _ expected: NSAttributedString,
        file: StaticString = #filePath,
        line: UInt = #line
    ) {
        XCTAssertEqual(storage.string, expected.string, file: file, line: line)
        XCTAssertEqual(copyAll(storage), copyAll(expected), file: file, line: line)
        guard storage.length == expected.length else { return }
        for index in 0..<storage.length {
            for key in [NSAttributedString.Key.font, .paragraphStyle, .foregroundColor] {
                let actual = storage.attribute(key, at: index, effectiveRange: nil) as? NSObject
                let wanted = expected.attribute(key, at: index, effectiveRange: nil) as? NSObject
                XCTAssertEqual(actual, wanted, "\(key.rawValue) differs at \(index)", file: file, line: line)
            }
        }
    }

    private func copyAll(_ text: NSAttributedString) -> String {
        MarkdownFlowAttributed.copyText(from: text, ranges: [NSRange(location: 0, length: text.length)])
    }

    private func hostWindow(_ model: HostedText) -> (NSWindow, NSView) {
        let host = NSHostingView(rootView: HostedMarkdown(model: model))
        let window = NSWindow(
            contentRect: NSRect(x: 0, y: 0, width: 700, height: 900),
            styleMask: [.titled],
            backing: .buffered,
            defer: false
        )
        window.contentView = host
        window.orderFrontRegardless()
        RunLoop.main.run(until: Date().addingTimeInterval(0.3))
        return (window, host)
    }

    private static func firstFlowView(in view: NSView) -> MarkdownFlowTextView? {
        if let flow = view as? MarkdownFlowTextView { return flow }
        return view.subviews.lazy.compactMap(firstFlowView(in:)).first
    }
}

/// Records the range each storage edit touched.
private final class EditRecorder: NSObject, NSTextStorageDelegate {
    private(set) var edits: [NSRange] = []

    func textStorage(
        _ textStorage: NSTextStorage,
        didProcessEditing editedMask: NSTextStorageEditActions,
        range editedRange: NSRange,
        changeInLength delta: Int
    ) {
        if editedMask.contains(.editedCharacters) { edits.append(editedRange) }
    }
}

@MainActor
private final class HostedText: ObservableObject {
    @Published var text: String
    @Published var width: CGFloat

    init(text: String, width: CGFloat) {
        self.text = text
        self.width = width
    }
}

private struct HostedMarkdown: View {
    @ObservedObject var model: HostedText

    var body: some View {
        MarkdownText(model.text, cachesParse: false)
            .fixedSize(horizontal: false, vertical: true)
            .frame(width: model.width, alignment: .topLeading)
    }
}

@MainActor
final class MarkdownFlowPaletteCacheTests: XCTestCase {
    /// A resolver that counts its calls and tints by the simulated contrast flag.
    private final class Resolver {
        var increased = false
        var calls = 0

        func callAsFunction(_ color: Color, _ scheme: ColorScheme) -> NSColor {
            calls += 1
            let base: CGFloat = scheme == .dark ? 0.8 : 0.2
            return NSColor(srgbRed: base, green: increased ? 1 : 0, blue: 0.5, alpha: 1)
        }
    }

    private func makeCache(_ resolver: Resolver) -> MarkdownFlowPaletteCache {
        MarkdownFlowPaletteCache(resolve: { resolver($0, $1) })
    }

    private func colors(_ entry: MarkdownFlowPaletteCache.Entry) -> [NSColor] {
        let palette = entry.palette
        return [palette.text, palette.heading, palette.quote, palette.muted, palette.accent, palette.success, entry.decoration]
    }

    func testEqualInputsHitTheCacheAndAreValueEqual() {
        let resolver = Resolver()
        let cache = makeCache(resolver)

        let first = cache.entry(scheme: .light, increasedContrast: false, text: nil)
        let resolvedOnce = resolver.calls
        let second = cache.entry(scheme: .light, increasedContrast: false, text: nil)

        XCTAssertEqual(resolver.calls, resolvedOnce)
        XCTAssertEqual(colors(first), colors(second))
        XCTAssertEqual(first.colorsKey, second.colorsKey)
    }

    func testSchemeAndContrastEachGetTheirOwnEntry() {
        let resolver = Resolver()
        let cache = makeCache(resolver)

        let light = cache.entry(scheme: .light, increasedContrast: false, text: nil)
        let dark = cache.entry(scheme: .dark, increasedContrast: false, text: nil)
        resolver.increased = true
        let lightIncreased = cache.entry(scheme: .light, increasedContrast: true, text: nil)

        XCTAssertNotEqual(light.colorsKey, dark.colorsKey)
        XCTAssertNotEqual(light.colorsKey, lightIncreased.colorsKey)
        XCTAssertNotEqual(colors(light), colors(lightIncreased))
        XCTAssertEqual(
            colors(cache.entry(scheme: .light, increasedContrast: false, text: nil)),
            colors(light)
        )
    }

    func testExplicitTextColorOnlyChangesTheTextSlot() {
        let resolver = Resolver()
        let cache = makeCache(resolver)

        let ink = cache.entry(scheme: .light, increasedContrast: false, text: nil)
        let muted = cache.entry(scheme: .light, increasedContrast: false, text: MokunTheme.inkMuted)

        XCTAssertEqual(ink.palette.heading, muted.palette.heading)
        XCTAssertEqual(ink.decoration, muted.decoration)
        XCTAssertEqual(
            cache.entry(scheme: .light, increasedContrast: false, text: MokunTheme.inkMuted).colorsKey,
            muted.colorsKey
        )
    }

    func testStaticResolveMatchesTheDirectResolution() {
        var environment = EnvironmentValues()
        environment.colorScheme = .dark
        let direct = MokunTheme.ink.resolve(in: environment)

        let value = MarkdownFlowPaletteCache.resolveStatic(MokunTheme.ink, .dark)

        XCTAssertEqual(value.redComponent, CGFloat(direct.red), accuracy: 1e-5)
        XCTAssertEqual(value.greenComponent, CGFloat(direct.green), accuracy: 1e-5)
        XCTAssertEqual(value.blueComponent, CGFloat(direct.blue), accuracy: 1e-5)
        XCTAssertEqual(value.alphaComponent, CGFloat(direct.opacity), accuracy: 1e-5)
    }
}

final class MokunContrastPreferenceTests: XCTestCase {
    private final class Switch: @unchecked Sendable {
        private let lock = NSLock()
        private var value = false
        var isOn: Bool {
            get { lock.withLock { value } }
            set { lock.withLock { value = newValue } }
        }
    }

    func testFlagFollowsTheReaderOnlyAfterTheChangeNotification() {
        let center = NotificationCenter()
        let source = Switch()
        let preference = MokunContrastPreference(center: center, read: { source.isOn })
        XCTAssertFalse(preference.isIncreased)

        source.isOn = true
        XCTAssertFalse(preference.isIncreased, "the cache is not re-read per access")

        center.post(name: NSWorkspace.accessibilityDisplayOptionsDidChangeNotification, object: nil)
        XCTAssertTrue(preference.isIncreased)

        source.isOn = false
        center.post(name: NSWorkspace.accessibilityDisplayOptionsDidChangeNotification, object: nil)
        XCTAssertFalse(preference.isIncreased)
    }

    func testInitialValueComesFromTheReader() {
        let preference = MokunContrastPreference(center: NotificationCenter(), read: { true })
        XCTAssertTrue(preference.isIncreased)
    }
}
