import XCTest
@testable import Mokun

final class WorkspaceTextSearchTests: XCTestCase {
    func testALineIsShownWithoutItsIndentationAndKeepsItsMatches() throws {
        let json = """
        {"success": true, "matchCount": 1, "truncated": false, "files": [
          {"path": "src/tint.ts", "matches": [{"line": 12, "text": "    🎨 mix(mix)", "ranges": [[7, 10], [11, 14]]}]}
        ]}
        """
        let found = try JSONDecoder().decode(WorkspaceTextMatches.self, from: Data(json.utf8))
        let shown = try XCTUnwrap(found.files.first?.matches.first).shown
        XCTAssertEqual(shown.text, "🎨 mix(mix)")
        XCTAssertEqual(shown.positions, [3, 4, 5, 7, 8, 9])
        let utf16 = Array(shown.text.utf16)
        XCTAssertEqual(String(decoding: shown.positions.map { utf16[$0] }, as: UTF16.self), "mixmix")
    }
}
