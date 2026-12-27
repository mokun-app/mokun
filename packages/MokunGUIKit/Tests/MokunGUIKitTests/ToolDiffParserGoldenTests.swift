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

    func testAPlainHunkNumbersBothSides() throws {
        let preview = try parse(simple)
        XCTAssertEqual(preview.path, "garden/plan.txt")
        XCTAssertEqual(preview.hunks.map(\.header), ["@@ -1,3 +1,3 @@"])
        XCTAssertEqual(column(preview), [" 1 beans", "−2 peas", "+2 leeks", " 3 chard"])
        XCTAssertEqual([preview.additions, preview.deletions, preview.lineCount], [1, 1, 3])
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

    func testAGitHeaderEndsTheHunkAndItsHeaderLinesAreNoRows() throws {
        let diff = """
        diff --git a/one.txt b/one.txt
        index 1111111..2222222 100644
        --- a/one.txt
        +++ b/one.txt
        @@ -1 +1 @@
        -a
        +b
        diff --git a/two.txt b/two.txt
        index 3333333..4444444 100644
        --- a/two.txt
        +++ b/two.txt
        @@ -1 +1 @@
        -c
        +d
        """
        let preview = try parse(diff)
        XCTAssertEqual(column(preview), ["−1 a", "+1 b", "−1 c", "+1 d"])
    }

    func testAnAddedLineStartingWithPlusesIsContent() throws {
        let preview = try parse("--- a/c.c\n+++ b/c.c\n@@ -1 +1,2 @@\n int n;\n+++n;")
        XCTAssertEqual(column(preview), [" 1 int n;", "+2 ++n;"])
        XCTAssertEqual(preview.path, "c.c")
    }

    func testARemovedLineStartingWithDashesIsContent() throws {
        let preview = try parse("--- a/q.sql\n+++ b/q.sql\n@@ -1,2 +1 @@\n--- old note\n select 1;")
        XCTAssertEqual(column(preview), ["−1 -- old note", " 2 select 1;"])
        XCTAssertEqual(preview.deletions, 1)
    }

    func testCRLFEndsLines() throws {
        let preview = try parse(simple.replacingOccurrences(of: "\n", with: "\r\n"))
        XCTAssertEqual(preview.path, "garden/plan.txt")
        XCTAssertEqual(column(preview), [" 1 beans", "−2 peas", "+2 leeks", " 3 chard"])
    }

    func testADeletedFileKeepsTheFallbackPath() throws {
        let preview = try parse("--- a/old.txt\n+++ /dev/null\n@@ -1 +0,0 @@\n-gone")
        XCTAssertEqual(preview.path, "workspace_edit")
        XCTAssertEqual(column(preview), ["−1 gone"])
    }

    func testTheFirstNewFileHeaderNamesThePath() throws {
        let preview = try parse("+++ b/first.txt\t2026-01-01\n+++ b/second.txt\n@@ -0,0 +1 @@\n+x")
        XCTAssertEqual(preview.path, "first.txt")
    }

    func testOneColumnKeepsDiffOrder() throws {
        let preview = try parse("@@ -1,2 +1,2 @@\n-a\n+A\n-b\n+B")
        XCTAssertEqual(column(preview), ["−1 a", "+1 A", "−2 b", "+2 B"])
    }

    func testRemovedRunsPairWithTheAddedRunsThatFollow() throws {
        let hunk = try XCTUnwrap(parse("@@ -1,3 +1,3 @@\n-one\n-two\n-extra\n+uno\n+dos\n same").hunks.first)
        XCTAssertEqual(hunk.rows.map { $0.before?.text }, ["one", "two", "extra", "same"])
        XCTAssertEqual(hunk.rows.map { $0.after?.text }, ["uno", "dos", nil, "same"])
        XCTAssertEqual(hunk.unifiedLines.map(\.line.text), ["one", "two", "extra", "uno", "dos", "same"])
    }

    func testNoNewlineMarkersAddNoRow() throws {
        let preview = try parse("@@ -1 +1 @@\n-a\n\\ No newline at end of file\n+b\n\\ No newline at end of file")
        XCTAssertEqual(column(preview), ["−1 a", "+1 b"])
    }

    func testThePreviewIdFollowsTheContentNotItsLength() throws {
        let other = simple.replacingOccurrences(of: "leeks", with: "kales")
        XCTAssertEqual(simple.count, other.count)
        XCTAssertNotEqual(try parse(simple).id, try parse(other).id)
        XCTAssertEqual(try parse(simple), try parse(simple))
    }
}
