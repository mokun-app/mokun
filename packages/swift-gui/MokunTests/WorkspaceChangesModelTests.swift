import XCTest
@testable import Mokun

final class WorkspaceChangesModelTests: XCTestCase {
    /// The runtime takes a hunk back by its text; the button sits on the drawn one. Both count alike.
    func testADrawnHunkFindsThePatchItDiscards() throws {
        let hunks = [["@@ -1,2 +1,2 @@", "-let a = 1", "+let a = 2", " keep"], ["@@ -9 +9,2 @@", " end", "+++i"]]
        let patch = "diff --git a/src/a.ts b/src/a.ts\n--- a/src/a.ts\n+++ b/src/a.ts\n"
            + hunks.map { $0.joined(separator: "\n") + "\n" }.joined()
        let dto: [String: Any] = [
            "id": "src/a.ts", "path": "src/a.ts", "status": " M", "patch": patch,
            "hunks": hunks.enumerated().map { index, lines in
                ["id": "hunk-\(index)", "header": lines[0],
                 "lines": lines.dropFirst().map { ["raw": $0, "kind": "context"] }] as [String: Any]
            },
            "insertions": 2, "deletions": 1, "isUntracked": false
        ]
        let file = DiffFile(try JSONDecoder().decode(
            MokunAPIService.WorkspaceDiffFileDTO.self, from: JSONSerialization.data(withJSONObject: dto)
        ))
        XCTAssertEqual(file.preview?.hunks.map(\.header), hunks.map { $0[0] })
        XCTAssertEqual(file.hunkPatches, hunks.map { $0.joined(separator: "\n") + "\n" })
        XCTAssertEqual(file.preview?.path, "src/a.ts")
    }
}
