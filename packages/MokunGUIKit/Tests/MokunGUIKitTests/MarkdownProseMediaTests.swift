import XCTest
@testable import MokunGUIKit

final class MarkdownProseMediaTests: XCTestCase {
    func testParagraphWithoutImageStaysOneTextSegment() {
        XCTAssertEqual(MarkdownProseMedia.split("Plain [link](a.md) text"), [.text("Plain [link](a.md) text")])
    }

    func testImagesSplitOutInSourceOrder() {
        XCTAssertEqual(
            MarkdownProseMedia.split("Before ![Chart](charts/q3.png \"Q3\") between ![](/tmp/b.jpg) after"),
            [
                .text("Before "), .image(alt: "Chart", url: "charts/q3.png"),
                .text(" between "), .image(alt: "", url: "/tmp/b.jpg"), .text(" after")
            ]
        )
    }

    func testLinkedImageKeepsOnlyTheImage() {
        XCTAssertEqual(
            MarkdownProseMedia.split("[![Badge](badge.svg)](https://example.com)"),
            [.image(alt: "Badge", url: "badge.svg")]
        )
    }
}
