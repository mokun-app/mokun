import XCTest
@testable import Mokun

final class TodoContentCleaningTests: XCTestCase {
    func testListMarkersAndCheckboxesAreStripped() {
        XCTAssertEqual(cleanTodoContent("- item"), "item")
        XCTAssertEqual(cleanTodoContent("* item"), "item")
        XCTAssertEqual(cleanTodoContent("2) item"), "item")
        XCTAssertEqual(cleanTodoContent("[x] item"), "item")
        XCTAssertEqual(cleanTodoContent("[ ] item"), "item")
    }

    func testStatusWordsAreNeverStripped() {
        XCTAssertEqual(cleanTodoContent("Pending approval flow"), "Pending approval flow")
        XCTAssertEqual(cleanTodoContent("completed: Ship the release"), "completed: Ship the release")
        XCTAssertEqual(cleanTodoContent("- [x] 1. In progress report"), "In progress report")
    }

    func testTitlesInOtherLanguagesAreLeftAlone() {
        XCTAssertEqual(cleanTodoContent("Erledigt: Tests"), "Erledigt: Tests")
        XCTAssertEqual(cleanTodoContent("完了: テスト"), "完了: テスト")
    }

    func testCleaningIsIdempotent() {
        for raw in ["[x] item", "in_progress Build the canvas", "Erledigt: Tests", "plain title"] {
            let once = cleanTodoContent(raw)
            XCTAssertEqual(cleanTodoContent(once), once, raw)
        }
    }
}
