import AppKit
import SwiftUI
import XCTest
@testable import Mokun

final class SyntaxHighlighterTests: XCTestCase {
    private func color(_ text: NSAttributedString, at index: Int) -> NSColor? {
        text.attribute(.foregroundColor, at: index, effectiveRange: nil) as? NSColor
    }

    func testKeywordsInsideStringsAndCommentsKeepTheirProtectedColor() throws {
        let code = "let s = \"if\" // for\nif"
        let attributed = try XCTUnwrap(SyntaxHighlighter.highlight(
            code: code, language: "swift", fontSize: 12, colorScheme: .light
        ))
        let text = NSAttributedString(attributed)
        XCTAssertEqual(color(text, at: 9), color(text, at: 8))
        XCTAssertEqual(color(text, at: 16), color(text, at: 13))
        XCTAssertNotEqual(color(text, at: 20), color(text, at: 9))
        XCTAssertNotEqual(color(text, at: 20), color(text, at: 16))
        XCTAssertEqual(color(text, at: 20), color(text, at: 0))
    }

    func testABackslashBeforeTheClosingBacktickEndsAGoRawString() throws {
        let code = "a := `x\\`\nfunc b() { return `y` }"
        let text = NSAttributedString(try XCTUnwrap(SyntaxHighlighter.highlight(
            code: code, language: "go", fontSize: 12, colorScheme: .light
        )))
        let keyword = (code as NSString).range(of: "func").location
        let string = (code as NSString).range(of: "`x").location
        XCTAssertNotEqual(color(text, at: keyword), color(text, at: string))
        XCTAssertEqual(color(text, at: (code as NSString).range(of: "`y").location), color(text, at: string))
    }

    func testRepeatedCallsReturnTheSameResult() {
        let code = "func f() { return 1 }"
        let first = SyntaxHighlighter.highlight(code: code, language: "swift", fontSize: 12, colorScheme: .dark)
        let second = SyntaxHighlighter.highlight(code: code, language: "swift", fontSize: 12, colorScheme: .dark)
        XCTAssertNotNil(first)
        XCTAssertEqual(first, second)
    }

    func testColorSchemeDoesNotShareCachedResults() {
        let code = "let x = 1"
        let light = SyntaxHighlighter.highlight(code: code, language: "swift", fontSize: 12, colorScheme: .light)
        let dark = SyntaxHighlighter.highlight(code: code, language: "swift", fontSize: 12, colorScheme: .dark)
        XCTAssertNotEqual(light, dark)
    }

    func testUnsupportedLanguageAndEmptyCodeYieldNil() {
        XCTAssertNil(SyntaxHighlighter.highlight(code: "x", language: "klingon", fontSize: 12, colorScheme: .light))
        XCTAssertNil(SyntaxHighlighter.highlight(code: "", language: "swift", fontSize: 12, colorScheme: .light))
    }

    func testHighlightIsOnlyServedForTheKeyItWasComputedFor() throws {
        let streamed = "let x = 1"
        let attributed = try XCTUnwrap(SyntaxHighlighter.highlight(
            code: streamed, language: "swift", fontSize: 12, colorScheme: .light
        ))
        let highlight = HighlightedCode(key: streamed, text: attributed)

        XCTAssertEqual(highlight.text(for: streamed), attributed)
        XCTAssertNil(highlight.text(for: streamed + "2"), "grown code must fall back to plain text")
        XCTAssertNil(highlight.text(for: "let y = 1"), "replaced code must not show old colors")
    }

    func testAQuoteInsideACommentOpensNoString() throws {
        for (language, code) in [
            ("typescript", "// there's more\nconst a = 'x'\ncall(a)\nconst b = 'y'"),
            ("python", "# there's more\na = 'x'\ncall(a)\nb = 'y'")
        ] {
            let text = NSAttributedString(try XCTUnwrap(SyntaxHighlighter.highlight(
                code: code, language: language, fontSize: 12, colorScheme: .light
            )))
            let string = color(text, at: (code as NSString).range(of: "'x'").location)
            XCTAssertEqual(color(text, at: (code as NSString).range(of: "'y'").location), string)
            XCTAssertNotEqual(color(text, at: (code as NSString).range(of: "(a)").location), string)
            XCTAssertNotEqual(color(text, at: (code as NSString).range(of: "more").location), string)
        }
    }

    func testCommentMarkersInsideStringsStayStrings() throws {
        let code = "let u = \"http://a.b\" // note"
        let text = NSAttributedString(try XCTUnwrap(SyntaxHighlighter.highlight(
            code: code, language: "swift", fontSize: 12, colorScheme: .light
        )))
        let slashes = (code as NSString).range(of: "//").location
        let string = (code as NSString).range(of: "\"http").location
        let trailing = (code as NSString).range(of: "// note").location
        XCTAssertEqual(color(text, at: slashes), color(text, at: string), "the // is part of the string")
        XCTAssertNotEqual(color(text, at: trailing), color(text, at: string), "the real comment keeps its own color")
    }
}
