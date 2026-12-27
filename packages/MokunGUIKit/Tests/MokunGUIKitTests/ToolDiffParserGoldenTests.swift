import MokunGUIKit
import XCTest

/// Golden output of the diff parser every client draws from.
final class ToolDiffParserGoldenTests: XCTestCase {
    private func parse(_ diff: String, tool: String = "workspace_edit") throws -> ToolDiffPreviewData {
        try XCTUnwrap(ToolDiffPreviewData.parse(toolName: tool, text: diff))
    }

    /// One column as `marker number text`.
    private func column(_ preview: ToolDiffPreviewData) -> [String] {
        preview.hunks.flatMap(\.unifiedLines).map { "\($0.marker)\($0.line.number) \($0.line.text)" }
    }

    private let simple = """
    --- a/garden/plan.txt
    +++ b/garden/plan.txt
    @@ -1,3 +1,3 @@
     beans
    -peas
    +leeks
     chard
    """

    private struct Fixture: Decodable {
        struct Case: Decodable {
            let name: String
            let diff: String
            let path: String
            let headers: [String]
            let column: [String]
            let rows: [[String?]]
            let additions: Int
            let deletions: Int
        }
        let cases: [Case]
    }

    /// The same cases the Tauri parser reads.
    func testSharedDiffCases() throws {
        let cases = try ContractFile.decode(Fixture.self, "unified-diff-cases.json").cases
        XCTAssertGreaterThanOrEqual(cases.count, 10)
        for expected in cases {
            let preview = try parse(expected.diff)
            XCTAssertEqual(preview.path, expected.path, expected.name)
            XCTAssertEqual(preview.hunks.map(\.header), expected.headers, expected.name)
            XCTAssertEqual(column(preview), expected.column, expected.name)
            XCTAssertEqual(
                preview.hunks.flatMap(\.rows).map { [$0.before?.text, $0.after?.text] }, expected.rows, expected.name)
            XCTAssertEqual([preview.additions, preview.deletions], [expected.additions, expected.deletions], expected.name)
        }
    }

    func testToolTextMayBeJSONCarryingTheDiff() throws {
        let json = #"{"path":"shed/tools.txt","diff":"@@ -1 +1 @@\n-rake\n+hoe"}"#
        let preview = try parse(json)
        XCTAssertEqual(preview.path, "shed/tools.txt")
        XCTAssertEqual(column(preview), ["−1 rake", "+1 hoe"])
    }

    func testTextWithoutHunksIsNoDiff() {
        XCTAssertNil(ToolDiffPreviewData.parse(toolName: "git_diff", text: "nothing changed"))
        XCTAssertTrue(ToolDiffPreviewData.parseAll(toolName: "git_diff", text: "nothing changed").isEmpty)
    }

    func testTheStructuredDiffWinsAndAnUnusableOneFallsBackToTheText() throws {
        let preferred = try XCTUnwrap(
            ToolDiffPreviewData.parse(toolName: "git_diff", text: "Edited.", structuredDiff: simple))
        XCTAssertEqual(preferred.path, "garden/plan.txt")
        let fallback = try XCTUnwrap(
            ToolDiffPreviewData.parse(toolName: "git_diff", text: simple, structuredDiff: "no hunks here"))
        XCTAssertEqual(fallback.path, "garden/plan.txt")
    }

    func testSeveralFilesParseIntoOnePreviewEach() throws {
        let joined = """
        --- a/one.txt
        +++ b/one.txt
        @@ -1 +1 @@
        -a
        +b
        --- a/two.txt
        +++ b/two.txt
        @@ -1 +1,2 @@
         c
        +d
        """
        let all = ToolDiffPreviewData.parseAll(toolName: "workspace_edit", text: "", structuredDiff: joined)
        XCTAssertEqual(all.map(\.path), ["one.txt", "two.txt"])
        XCTAssertEqual(all.map(\.additions), [1, 1])
        XCTAssertEqual(all.map(\.deletions), [1, 0])
    }

    func testThePreviewIdFollowsTheContentNotItsLength() throws {
        let other = simple.replacingOccurrences(of: "leeks", with: "kales")
        XCTAssertEqual(simple.count, other.count)
        XCTAssertNotEqual(try parse(simple).id, try parse(other).id)
        XCTAssertEqual(try parse(simple), try parse(simple))
    }
}
