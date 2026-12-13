import XCTest
@testable import MokunGUIKit

final class CitationMarkersTests: XCTestCase {
    private let urls: [String?] = ["https://one.example/a", nil, "https://three.example/c"]

    func testMarkersBecomeLinksToTheirSource() {
        XCTAssertEqual(
            CitationMarkers.linked("Costs fell [1], demand rose [S3].", urls: urls),
            "Costs fell [1](<https://one.example/a>), demand rose [3](<https://three.example/c>)."
        )
    }

    func testMarkersWithoutAnOpenableSourceStayAsWritten() {
        let text = "Local file [2], unknown [9], index x[1], nested [[1]], link [1](https://x.example)."
        XCTAssertEqual(CitationMarkers.linked(text, urls: urls), text)
        XCTAssertEqual(CitationMarkers.linked("Fact [1].", urls: []), "Fact [1].")
    }

    func testMarkersPastEightResolve() {
        let many: [String?] = (1...12).map { "https://s\($0).example" }
        XCTAssertEqual(CitationMarkers.linked("Late [12]", urls: many), "Late [12](<https://s12.example>)")
    }

    func testCodeKeepsItsMarkers() {
        let text = "See `a[1]` and [1].\n```\nlet x = [1]\n```"
        XCTAssertEqual(
            CitationMarkers.linked(text, urls: urls),
            "See `a[1]` and [1](<https://one.example/a>).\n```\nlet x = [1]\n```"
        )
    }
}
