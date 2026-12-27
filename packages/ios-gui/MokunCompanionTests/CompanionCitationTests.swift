import MokunGUIKit
import SwiftUI
import XCTest
@testable import MokunCompanion

/// Research answers on the phone: the runtime's `[n]` markers become links to the sources the
/// answer carries, drawn as small raised accent numbers.
@MainActor
final class CompanionCitationTests: XCTestCase {
    func testCitationLinkIsARaisedAccentNumber() throws {
        let text = CitationMarkers.linked("Costs fell [1].", urls: ["https://one.example/a"])
        let out = MarkdownInline.render(text, base: 18, typeSize: .large)

        let citation = try XCTUnwrap(out.runs.first { $0.link != nil })
        XCTAssertEqual(String(out[citation.range].characters), "1")
        XCTAssertEqual(citation.link?.absoluteString, "https://one.example/a")
        XCTAssertGreaterThan(citation.baselineOffset ?? 0, 0)
    }

    func testOrdinaryLinksKeepTheirLook() throws {
        let out = MarkdownInline.render("Read [the report](https://one.example/a).", base: 18, typeSize: .large)
        let link = try XCTUnwrap(out.runs.first { $0.link != nil })
        XCTAssertNil(link.baselineOffset)
    }

    func testASourceThePhoneCannotOpenReadsAsItsNumber() {
        let out = MarkdownInline.render(
            "Held [2](<file:///invented/notes.md>), see [the tool](obsidian://open).", base: 18, typeSize: .large)
        XCTAssertEqual(String(out.characters), "Held [2], see the tool.")
        XCTAssertNil(out.runs.first { $0.link != nil })
    }
}
