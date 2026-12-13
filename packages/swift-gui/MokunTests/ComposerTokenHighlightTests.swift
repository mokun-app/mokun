import XCTest
@testable import Mokun

/// Client half of `contracts/composer-highlight.json`; Tauri's
/// `composer-highlight.test.ts` asserts the same cases.
final class ComposerTokenHighlightTests: XCTestCase {
    private struct Contract: Decodable {
        let cases: [Case]
    }

    private struct Case: Decodable {
        let name: String
        let text: String
        let tokens: [Token]
    }

    private struct Token: Decodable {
        let kind: ComposerTokenHighlight.Kind
        let start: Int
        let length: Int
    }

    private func contract() throws -> Contract {
        // MokunTests/… → packages/swift-gui → packages → repo root
        var root = URL(fileURLWithPath: #filePath)
            .deletingLastPathComponent()  // MokunTests
            .deletingLastPathComponent()  // swift-gui
            .deletingLastPathComponent()  // packages
            .deletingLastPathComponent()  // repo root
        root.appendPathComponent("contracts/composer-highlight.json")
        return try JSONDecoder().decode(Contract.self, from: Data(contentsOf: root))
    }

    func testTokensMatchTheSharedContract() throws {
        let contract = try contract()
        XCTAssertFalse(contract.cases.isEmpty)
        for testCase in contract.cases {
            let expected = testCase.tokens.map {
                ComposerTokenHighlight(kind: $0.kind, range: NSRange(location: $0.start, length: $0.length))
            }
            XCTAssertEqual(
                ComposerTokenHighlight.tokens(in: testCase.text),
                expected,
                testCase.name
            )
        }
    }

    @MainActor
    func testApplyTintsTokensAndResetsTypingAttributes() {
        let textView = NSTextView()
        textView.string = "/review #a.md ok"
        ComposerTokenHighlight.apply(to: textView)
        let storage = textView.textStorage!
        XCTAssertEqual(storage.attribute(.foregroundColor, at: 0, effectiveRange: nil) as? NSColor, MokunTheme.editorText, "the command's chip shows it")
        XCTAssertEqual(storage.attribute(.foregroundColor, at: 8, effectiveRange: nil) as? NSColor, MokunTheme.nsAccent)
        XCTAssertEqual(storage.attribute(.foregroundColor, at: 14, effectiveRange: nil) as? NSColor, MokunTheme.editorText)
        XCTAssertNil(storage.attribute(.backgroundColor, at: 14, effectiveRange: nil))
        XCTAssertEqual(textView.typingAttributes[.foregroundColor] as? NSColor, MokunTheme.editorText)
    }

    // MARK: - Quoted form `#"path with spaces"` (contract cases mirrored here)

    private func fileTokens(_ text: String) -> [NSRange] {
        ComposerTokenHighlight.tokens(in: text).map(\.range)
    }

    func testQuotedReferenceSpansHashThroughClosingQuote() {
        XCTAssertEqual(
            fileTokens("open #\"Kunden/Nordlicht GmbH/Angebot.docx\" now"),
            [NSRange(location: 5, length: 37)]
        )
    }

    func testUnclosedQuoteFallsBackToThePlainRun() {
        XCTAssertEqual(fileTokens("#\"a b"), [NSRange(location: 0, length: 3)])
        XCTAssertEqual(fileTokens("#\"a b\nc\" d"), [NSRange(location: 0, length: 3)], "a quote on the next line does not close it")
        XCTAssertEqual(fileTokens("#\"\" x"), [NSRange(location: 0, length: 3)], "an empty pair holds no path")
    }

    func testQuotedAndPlainReferencesShareOneDraft() {
        XCTAssertEqual(
            fileTokens("see #\"x y\" and #z.md"),
            [NSRange(location: 4, length: 6), NSRange(location: 15, length: 5)]
        )
    }

    func testQuotedReferenceOffsetsStayUTF16() {
        // The emoji is two UTF-16 units; the token starts after it.
        XCTAssertEqual(fileTokens("📎 #\"é ü.md\""), [NSRange(location: 3, length: 9)])
    }

    func testFileTokenQuotesOnlyWhatNeedsIt() {
        XCTAssertEqual(ComposerTokenHighlight.fileToken(for: "docs/a.md"), "#docs/a.md")
        XCTAssertEqual(ComposerTokenHighlight.fileToken(for: "Nordlicht GmbH/a b.md"), "#\"Nordlicht GmbH/a b.md\"")
        XCTAssertEqual(ComposerTokenHighlight.fileToken(for: "say \"hi\" now.md"), "#say \"hi\" now.md", "no way to quote a quote")
        let draft = "x " + ComposerTokenHighlight.fileToken(for: "Nordlicht GmbH/a b.md") + " y"
        XCTAssertEqual(fileTokens(draft).first?.length, 24, "the quoted token reads back as one reference")
    }
}
