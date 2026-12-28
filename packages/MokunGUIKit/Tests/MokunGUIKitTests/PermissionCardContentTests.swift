import XCTest
@testable import MokunGUIKit

final class PermissionCardContentTests: XCTestCase {
    private let oneFile = "--- a/notes/garden.md\n+++ b/notes/garden.md\n@@ -1,2 +1,2 @@\n # Garden\n-Plant tulips\n+Plant crocuses\n"
    private let newFile = "--- /dev/null\n+++ b/notes/seeds.txt\n@@ -0,0 +1 @@\n+basil\n"

    func testWithoutADiffTheTextPreviewStays() {
        for diff in [nil, ""] {
            XCTAssertEqual(PermissionCardContent.choose(isDryRun: false, hasFields: false, diff: diff), .preview)
        }
    }

    func testADiffReplacesThePreview() {
        guard case .diff(let files) = PermissionCardContent.choose(isDryRun: false, hasFields: false, diff: oneFile) else {
            return XCTFail("expected a diff")
        }
        XCTAssertEqual(files.map(\.path), ["notes/garden.md"])
        XCTAssertEqual(files.map(\.additions), [1])
        XCTAssertEqual(files.map(\.deletions), [1])
    }

    func testSeveralFilesComeOneAfterTheOther() {
        guard case .diff(let files) = PermissionCardContent.choose(isDryRun: false, hasFields: false, diff: oneFile + newFile) else {
            return XCTFail("expected a diff")
        }
        XCTAssertEqual(files.map(\.path), ["notes/garden.md", "notes/seeds.txt"])
        XCTAssertEqual(files.map(\.additions), [1, 1])
    }

    func testADiffWithoutAnyFileFallsBackToThePreview() {
        XCTAssertEqual(PermissionCardContent.choose(isDryRun: false, hasFields: false, diff: "no hunks here"), .preview)
    }

    func testADryRunAndAFormKeepTheirOwnBody() {
        XCTAssertEqual(PermissionCardContent.choose(isDryRun: true, hasFields: true, diff: oneFile), .dryRun)
        XCTAssertEqual(PermissionCardContent.choose(isDryRun: false, hasFields: true, diff: oneFile), .fields)
    }
}
