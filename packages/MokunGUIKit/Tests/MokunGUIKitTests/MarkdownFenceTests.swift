import XCTest
@testable import MokunGUIKit

/// The one reading of a fence line, shared by the block parsers and the citation markers.
final class MarkdownFenceTests: XCTestCase {
    private func opening(_ line: String) -> MarkdownFence? { MarkdownFence.opening(line[...]) }

    private func closes(_ line: String, _ open: String) throws -> Bool {
        let fence = try XCTUnwrap(opening(open))
        return MarkdownFence(line[...])?.closes(fence) == true
    }

    func testARunOfThreeOrMoreBackticksOrTildesOpens() {
        XCTAssertEqual(opening("````md")?.length, 4)
        XCTAssertEqual(opening("````md").map { String($0.info) }, "md")
        XCTAssertEqual(opening("~~~ a`b")?.marker, "~")
        XCTAssertNil(opening("``"))
        XCTAssertNil(opening("text ```"))
        XCTAssertNil(opening("``` a`b"))
    }

    func testOnlyABareRunOfTheSameCharacterAndAtLeastTheSameLengthCloses() throws {
        XCTAssertTrue(try closes("````", "````md"))
        XCTAssertTrue(try closes("`````  ", "```"))
        XCTAssertFalse(try closes("```", "````md"))
        XCTAssertFalse(try closes("``` ts", "```ts"))
        XCTAssertFalse(try closes("```", "~~~"))
        XCTAssertFalse(try closes("~~~", "```"))
    }
}
