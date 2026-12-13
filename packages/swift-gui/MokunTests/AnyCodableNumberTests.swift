import XCTest
@testable import Mokun

final class AnyCodableNumberTests: XCTestCase {
    private func decode(_ json: String) throws -> [String: Any] {
        let wrapped = try JSONDecoder().decode(AnyCodable.self, from: Data(json.utf8))
        return try XCTUnwrap(wrapped.value as? [String: Any])
    }

    func testWholeNumberReadsAsIntAndAsDouble() throws {
        let object = try decode(#"{"at": 1700000000000}"#)
        XCTAssertEqual(object["at"] as? Int, 1_700_000_000_000)
        XCTAssertEqual(object["at"] as? Double, 1_700_000_000_000)
    }

    func testFractionIsADoubleOnly() throws {
        let object = try decode(#"{"zoom": 3.5}"#)
        XCTAssertEqual(object["zoom"] as? Double, 3.5)
        XCTAssertNil(object["zoom"] as? Int)
    }

    func testNumbersOutsideIntRangeStayReadable() throws {
        let object = try decode(#"{"huge": 1e20, "wide": 12345678901234567890}"#)
        XCTAssertEqual(object["huge"] as? Double, 1e20)
        XCTAssertNil(object["huge"] as? Int)
        XCTAssertEqual(object["wide"] as? Double, 12345678901234567890)
        XCTAssertNil(object["wide"] as? Int)
    }

    func testBoolStaysABoolAndNeverANumber() throws {
        let object = try decode(#"{"on": true, "one": 1}"#)
        XCTAssertEqual(object["on"] as? Bool, true)
        XCTAssertNil(object["on"] as? Int)
        XCTAssertEqual(object["one"] as? Int, 1)
    }

    func testNumbersRoundTripThroughEncode() throws {
        let wrapped = try JSONDecoder().decode(AnyCodable.self, from: Data(#"{"a": 1700000000000, "b": 3.5, "c": true}"#.utf8))
        let data = try JSONEncoder().encode(wrapped)
        let again = try XCTUnwrap(JSONDecoder().decode(AnyCodable.self, from: data).value as? [String: Any])
        XCTAssertEqual(again["a"] as? Int, 1_700_000_000_000)
        XCTAssertEqual(again["b"] as? Double, 3.5)
        XCTAssertEqual(again["c"] as? Bool, true)
    }

    func testInlineWidgetValueNeverTrapsOnHugeNumbers() throws {
        func text(_ json: String) throws -> String {
            try JSONDecoder().decode(InlineWidgetValue.self, from: Data(json.utf8)).text
        }
        XCTAssertEqual(try text("1700000000000"), "1700000000000")
        XCTAssertEqual(try text("12345678901234567890"), "12345678901234567890")
        XCTAssertEqual(try text("1e20"), "1e+20")
        XCTAssertEqual(try text("3.5"), "3.5")
        XCTAssertEqual(try text("2.0"), "2")
        XCTAssertEqual(try text("true"), "Yes")
    }

    func testEncodeKeepsBooleansAndRejectsNonJSONValues() throws {
        let data = try JSONEncoder().encode(AnyCodable(["flag": NSNumber(value: true), "n": NSNumber(value: 3)]))
        let object = try XCTUnwrap(JSONSerialization.jsonObject(with: data) as? [String: Any])
        XCTAssertEqual(object["flag"] as? Bool, true)
        XCTAssertEqual(String(data: data, encoding: .utf8)?.contains("\"n\":3"), true)
        XCTAssertThrowsError(try JSONEncoder().encode(AnyCodable(Date())))
    }
}
