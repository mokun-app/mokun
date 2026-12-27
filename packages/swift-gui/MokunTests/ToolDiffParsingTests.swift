import XCTest
import MokunGUIKit
@testable import Mokun

final class ToolDiffParsingTests: XCTestCase {
    private func firstHunk(_ diff: String) -> ToolDiffHunk? {
        ToolDiffPreviewData.parse(toolName: "git_diff", text: diff)?.hunks.first
    }

    func testOmittedHunkCountsNumberLinesFromTheHeader() throws {
        let diff = """
        --- a/notes.txt
        +++ b/notes.txt
        @@ -5 +5,2 @@
        -old line
        +new line
        +second line
        """
        let hunk = try XCTUnwrap(firstHunk(diff))
        let numbers = hunk.unifiedLines.map { ($0.line.number, $0.line.kind) }
        XCTAssertEqual(numbers.map(\.0), [5, 5, 6])
        XCTAssertEqual(numbers.map(\.1), [.removed, .added, .added])
    }

    func testCRLFDiffLeavesNoCarriageReturnInLineText() throws {
        let diff = ["--- a/win.txt", "+++ b/win.txt", "@@ -1,2 +1,2 @@", " keep", "-old", "+new"].joined(separator: "\r\n")
        let hunk = try XCTUnwrap(firstHunk(diff))
        let texts = hunk.unifiedLines.map(\.line.text)
        XCTAssertEqual(texts, ["keep", "old", "new"])
        XCTAssertFalse(texts.contains { $0.contains("\r") })
    }

    func testNoNewlineMarkerAddsNoRow() throws {
        let diff = """
        --- a/a.txt
        +++ b/a.txt
        @@ -1 +1 @@
        -before
        \\ No newline at end of file
        +after
        \\ No newline at end of file
        """
        let hunk = try XCTUnwrap(firstHunk(diff))
        XCTAssertEqual(hunk.unifiedLines.map(\.line.text), ["before", "after"])
    }

    func testAContentLineThatLooksLikeAFileHeaderDoesNotMoveThePathOrSplitAHunk() throws {
        let diff = """
        diff --git a/one.c b/one.c
        --- a/one.c
        +++ b/one.c
        @@ -1,2 +1,3 @@
         int a;
        +++ b/other.c
        --- a/other.c
        diff --git a/two.c b/two.c
        --- a/two.c
        +++ b/two.c
        @@ -1 +1 @@
        -x
        +y
        """
        let preview = try XCTUnwrap(ToolDiffPreviewData.parse(toolName: "git_diff", text: diff))
        XCTAssertEqual(preview.path, "one.c")
        XCTAssertEqual(preview.hunks.count, 2)
        XCTAssertEqual(preview.hunks[0].unifiedLines.map(\.line.text), ["int a;", "++ b/other.c", "-- a/other.c"])
    }

    func testARailRowShowsOneBlockPerChangedFile() {
        let diff = [
            "diff --git a/notes/a.txt b/notes/a.txt", "--- a/notes/a.txt", "+++ b/notes/a.txt", "@@ -1 +1 @@", "-old", "+new",
            "diff --git a/notes/b.txt b/notes/b.txt", "--- a/notes/b.txt", "+++ b/notes/b.txt", "@@ -1 +1 @@", "-one", "+two"
        ].joined(separator: "\n")
        func key(eligible: Bool) -> TurnToolDiffPreviewCacheKey {
            TurnToolDiffPreviewCacheKey(
                stepID: "s1", messageID: nil, toolName: "workspace_edit", text: "", structuredDiff: diff, isEligible: eligible)
        }

        XCTAssertEqual(key(eligible: true).previews.map(\.path), ["notes/a.txt", "notes/b.txt"])
        XCTAssertEqual(key(eligible: true).previews.map(\.hunks.count), [1, 1])
        XCTAssertTrue(key(eligible: false).previews.isEmpty)
    }
}
