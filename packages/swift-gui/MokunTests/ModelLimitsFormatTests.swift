import XCTest
@testable import Mokun

final class ModelLimitsFormatTests: XCTestCase {
    func testTypedGarbageNeverReachesInt() {
        for raw in ["inf", "-inf", "nan", "1e400", "1e30", "99999999999999999999k", "99999999999999999999", "infm"] {
            XCTAssertNil(ModelLimitsFormat.parse(raw), raw)
        }
    }

    func testTheSmallestWindowIs1024Tokens() {
        XCTAssertEqual(ModelLimitsFormat.parse("1024"), 1_024)
        XCTAssertNil(ModelLimitsFormat.parse("1023"))
        XCTAssertNil(ModelLimitsFormat.parse("0k"))
        XCTAssertNil(ModelLimitsFormat.parse("-5k"))
        XCTAssertNil(ModelLimitsFormat.parse("0"))
    }

    func testSuffixesAreCaseAndWhitespaceTolerantButOnlyDotDecimals() {
        XCTAssertEqual(ModelLimitsFormat.parse("200K"), 200_000)
        XCTAssertEqual(ModelLimitsFormat.parse(" 1m "), 1_000_000)
        XCTAssertEqual(ModelLimitsFormat.parse("1.5m"), 1_500_000)
        XCTAssertNil(ModelLimitsFormat.parse("1,5m"))
        XCTAssertNil(ModelLimitsFormat.parse("k"))
    }

    func testFormatRoundTripsWhatItParses() {
        for raw in ["1m", "250k", "131072"] {
            XCTAssertEqual(ModelLimitsFormat.format(ModelLimitsFormat.parse(raw)), raw, raw)
        }
    }
}
