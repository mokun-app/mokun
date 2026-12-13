import XCTest
@testable import Mokun

final class WorkspaceGitStatusTests: XCTestCase {
    private func z(_ entries: String...) -> String { entries.joined(separator: "\0") + "\0" }

    func testParsePorcelainMapsModifiedAndUntracked() {
        let map = WorkspaceGitStatusLoader.parsePorcelain(z(" M src/app.ts", "?? new-file.js", "A  staged.ts"))
        XCTAssertEqual(map["src/app.ts"], .modified)
        XCTAssertEqual(map["new-file.js"], .untracked)
        XCTAssertEqual(map["staged.ts"], .added)
    }

    func testParsePorcelainMapsConflictAndCombinedCodes() {
        let map = WorkspaceGitStatusLoader.parsePorcelain(
            z("UU merge.ts", "AU added-by-us.ts", "UD deleted-by-them.ts", "MM staged-and-edited.ts", "!! build/out.js", " T mode-change.sh")
        )
        XCTAssertEqual(map["merge.ts"], .conflict)
        XCTAssertEqual(map["added-by-us.ts"], .conflict)
        XCTAssertEqual(map["deleted-by-them.ts"], .conflict)
        XCTAssertEqual(map["staged-and-edited.ts"], .modified)
        XCTAssertEqual(map["build/out.js"], .ignored)
        XCTAssertEqual(map["mode-change.sh"], .unknown("T"))
    }

    func testEveryUnmergedPorcelainCodeIsAConflict() {
        for code in ["DD", "AU", "UD", "UA", "DU", "AA", "UU"] {
            XCTAssertEqual(GitPathStatus(porcelainPrefix: code), .conflict, code)
        }
        XCTAssertEqual(GitPathStatus(porcelainPrefix: "A "), .added)
        XCTAssertEqual(GitPathStatus(porcelainPrefix: " D"), .deleted)
    }

    func testParsePorcelainIgnoresBlankAndTruncatedEntries() {
        let map = WorkspaceGitStatusLoader.parsePorcelain("\0\0 M a.txt\0M\0\0?? b.txt\0")
        XCTAssertEqual(Set(map.keys), ["a.txt", "b.txt"])
        XCTAssertNil(map[""])
    }

    func testGitBadgeLabels() {
        XCTAssertEqual(GitPathStatus.modified.badge, "M")
        XCTAssertEqual(GitPathStatus.untracked.badge, "U")
    }

    func testParsePorcelainKeepsUmlautSpaceAndQuoteVerbatim() {
        let map = WorkspaceGitStatusLoader.parsePorcelain(
            z(" M docs/Übersicht größe.md", "?? it's \"quoted\".txt", " D plain.txt")
        )
        XCTAssertEqual(map["docs/Übersicht größe.md"], .modified)
        XCTAssertEqual(map["it's \"quoted\".txt"], .untracked)
        XCTAssertEqual(map["plain.txt"], .deleted)
    }

    func testParsePorcelainTakesRenameTargetAndSkipsItsSourceEntry() {
        let map = WorkspaceGitStatusLoader.parsePorcelain(
            z("R  new name -> odd.txt", "old name.txt", " M after.txt")
        )
        XCTAssertEqual(map["new name -> odd.txt"], .renamed)
        XCTAssertNil(map["old name.txt"])
        XCTAssertEqual(map["after.txt"], .modified)
    }

    func testInspectArgumentsCarryTheHostGitOverrides() {
        XCTAssertEqual(
            HostGit.inspectArguments(["status"]),
            ["-c", "core.fsmonitor=false", "-c", "core.hooksPath=/dev/null", "--no-optional-locks", "status"]
        )
    }

    func testInspectorProcessDrainsOutputLargerThanThePipeBuffer() async throws {
        let result = try await InspectorProcess.run(
            "/bin/sh",
            ["-c", "head -c 2000000 /dev/zero | tr '\\0' 'a'; head -c 300000 /dev/zero | tr '\\0' 'b' 1>&2"]
        )
        XCTAssertEqual(result.output.utf8.count, 2_000_000)
    }
}
