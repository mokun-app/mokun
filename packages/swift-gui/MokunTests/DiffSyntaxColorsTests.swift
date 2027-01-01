import AppKit
import MokunGUIKit
import SwiftUI
import XCTest
@testable import Mokun

final class DiffSyntaxColorsTests: XCTestCase {
    private func rows() -> [ToolDiffRow] {
        [
            ToolDiffRow(
                before: ToolDiffLine(number: 4, text: "/* a note", kind: .context),
                after: ToolDiffLine(number: 9, text: "/* a note", kind: .context)),
            ToolDiffRow(
                before: ToolDiffLine(number: 5, text: "return old */", kind: .removed),
                after: ToolDiffLine(number: 10, text: "*/ return 1;", kind: .added)),
        ]
    }

    private func color(_ text: AttributedString, _ word: String) -> NSColor? {
        let ns = NSAttributedString(text)
        return ns.attribute(.foregroundColor, at: (ns.string as NSString).range(of: word).location, effectiveRange: nil) as? NSColor
    }

    func testEachLineKeepsItsTextAndTheColorsOfItsOwnSide() async throws {
        let rows = rows()
        let colors = await DiffSyntaxColors.make(.init(rows: rows, language: "typescript", dark: false))
        let removed = try XCTUnwrap(colors.text(try XCTUnwrap(rows[1].before)))
        let added = try XCTUnwrap(colors.text(try XCTUnwrap(rows[1].after)))
        XCTAssertEqual(String(removed.characters), "return old */")
        XCTAssertEqual(String(added.characters), "*/ return 1;")
        XCTAssertEqual(color(removed, "return"), color(removed, "old"), "the comment opened a line above covers the line")
        XCTAssertNotEqual(color(added, "return"), color(added, "*/"))
        let opening = try XCTUnwrap(rows[0].before)
        XCTAssertEqual(colors.text(opening, side: .before).map { String($0.characters) }, "/* a note")
    }

    func testAnUnknownLanguageLeavesTheLinesPlain() async throws {
        let rows = rows()
        let colors = await DiffSyntaxColors.make(.init(rows: rows, language: "plaintext", dark: false))
        XCTAssertNil(colors.text(try XCTUnwrap(rows[1].after)))
    }

    func testAFileNameFindsEveryLanguageTheColorsKnow() {
        XCTAssertEqual(WorkspaceFileTreeBuilder.language(for: "src/cache.hpp"), "cpp")
        XCTAssertEqual(WorkspaceFileTreeBuilder.language(for: "lib/main.lua"), "lua")
        XCTAssertEqual(WorkspaceFileTreeBuilder.language(for: "notes.txt"), "plaintext")
    }
}
