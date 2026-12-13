import XCTest
@testable import MokunGUIKit

final class DiffFileSplitTests: XCTestCase {
    private let first = "--- noten.py\n+++ noten.py\n@@ -1,2 +1,2 @@\n-a\n+b\n c"
    private let second = "--- test_noten.py\n+++ test_noten.py\n@@ -1 +1,2 @@\n x\n+y"

    func testSplitsAJoinedDiffIntoOneSectionPerFile() {
        let sections = DiffStatsPlane.splitDiffByFile("\(first)\n\n\(second)")
        XCTAssertEqual(sections.map(\.path), ["noten.py", "test_noten.py"])
        XCTAssertEqual(sections[0].diff, first)
        XCTAssertEqual(sections[1].diff, second)
    }

    func testADeletedDoubleDashLineIsContentNotAFileHeader() {
        let diff = "--- q.sql\n+++ q.sql\n@@ -1,3 +1,1 @@\n a\n--- note\n-++ sum\n+b"
        XCTAssertEqual(DiffStatsPlane.splitDiffByFile(diff).map(\.path), ["q.sql"])
    }

    func testACreatedFileIsNamedByItsTarget() {
        let created = "--- /dev/null\n+++ new.py\n@@ -0,0 +1,1 @@\n+x"
        XCTAssertEqual(DiffStatsPlane.splitDiffByFile(created).map(\.path), ["new.py"])
    }
}
