import XCTest
@testable import MokunGUIKit

final class BoundedLRUCacheTests: XCTestCase {
    func testEvictsTheLeastRecentlyUsedEntry() {
        var cache = BoundedLRUCache<String, Int>(capacity: 2)
        cache.insert(1, for: "a")
        cache.insert(2, for: "b")
        cache.insert(3, for: "c")
        XCTAssertNil(cache.peek("a"))
        XCTAssertEqual(cache.peek("b"), 2)
        XCTAssertEqual(cache.count, 2)
    }

    func testReadingKeepsAnEntryAlive() {
        var cache = BoundedLRUCache<String, Int>(capacity: 2)
        cache.insert(1, for: "a")
        cache.insert(2, for: "b")
        XCTAssertEqual(cache.value(for: "a"), 1)
        cache.insert(3, for: "c")
        XCTAssertEqual(cache.peek("a"), 1)
        XCTAssertNil(cache.peek("b"))
    }

    func testReinsertingReplacesWithoutGrowing() {
        var cache = BoundedLRUCache<String, Int>(capacity: 2)
        cache.insert(1, for: "a")
        cache.insert(9, for: "a")
        XCTAssertEqual(cache.count, 1)
        XCTAssertEqual(cache.peek("a"), 9)
    }

    func testCapacityIsAtLeastOne() {
        var cache = BoundedLRUCache<String, Int>(capacity: 0)
        cache.insert(1, for: "a")
        cache.insert(2, for: "b")
        XCTAssertEqual(cache.count, 1)
        XCTAssertEqual(cache.peek("b"), 2)
    }
}
