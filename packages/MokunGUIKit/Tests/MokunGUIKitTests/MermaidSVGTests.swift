import XCTest
@testable import MokunGUIKit

final class MermaidSVGTests: XCTestCase {
    private let sample = """
    <svg id="mmd1" width="100%" xmlns="http://www.w3.org/2000/svg" viewBox="-50 -10 1050 618.5" \
    style="max-width: 1050px; background-color: transparent;" role="graphics-document document"><g/></svg>
    """

    func testNaturalSizeIsTheViewBox() {
        XCTAssertEqual(MermaidSVG.naturalSize(of: sample), MermaidSize(width: 1050, height: 618.5))
    }

    func testNaturalSizeFallsBackToPixelAttributes() {
        XCTAssertEqual(MermaidSVG.naturalSize(of: "<svg width=\"300px\" height=\"200\"></svg>"),
                       MermaidSize(width: 300, height: 200))
    }

    func testPercentWidthWithoutViewBoxHasNoSize() {
        XCTAssertNil(MermaidSVG.naturalSize(of: "<svg width=\"100%\" height=\"100%\"></svg>"))
        XCTAssertNil(MermaidSVG.naturalSize(of: "<p>not an svg</p>"))
        XCTAssertNil(MermaidSVG.naturalSize(of: "<svg viewBox=\"0 0 0 10\"></svg>"))
    }

    func testStandaloneGetsPixelSizeBackgroundAndNoMaxWidth() {
        let out = MermaidSVG.standalone(sample, background: "#f8f3e8")
        XCTAssertTrue(out.contains("width=\"1050\""))
        XCTAssertTrue(out.contains("height=\"618.50\""))
        XCTAssertFalse(out.contains("width=\"100%\""))
        XCTAssertFalse(out.contains("max-width"))
        XCTAssertTrue(out.contains("<rect x=\"-50\" y=\"-10\" width=\"1050\" height=\"618.50\" fill=\"#f8f3e8\"/>"))
        XCTAssertEqual(MermaidSVG.naturalSize(of: out), MermaidSize(width: 1050, height: 618.5))
    }

    func testStandaloneAddsTheNamespaceWhenMissing() {
        let out = MermaidSVG.standalone("<svg viewBox=\"0 0 10 20\"><g/></svg>", background: "#fff")
        XCTAssertTrue(out.contains("xmlns=\"http://www.w3.org/2000/svg\""))
        XCTAssertTrue(out.contains("width=\"10\""))
    }

    func testStandaloneLeavesAnUnsizedStringAlone() {
        XCTAssertEqual(MermaidSVG.standalone("<p>x</p>", background: "#fff"), "<p>x</p>")
    }
}
