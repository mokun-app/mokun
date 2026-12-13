import XCTest
@testable import Mokun

final class MarkdownFootnotesTests: XCTestCase {
    func testReferenceInsideAFourBacktickFenceStaysLiteral() {
        let input = """
        Intro[^a] text
        ````md
        keep [^a] here
        ```
        still [^a] inside
        ```
        ````
        [^a]: The note.
        """
        let result = MarkdownText.extractFootnotes(from: input)
        XCTAssertEqual(result.footnotes.map(\.id), ["a"])
        XCTAssertTrue(result.body.contains("Intro¹ text"))
        XCTAssertTrue(result.body.contains("keep [^a] here"))
        XCTAssertTrue(result.body.contains("still [^a] inside"))
    }

    func testNumbersAboveNineRenderAsWholeSuperscripts() {
        let definitions = (1...12).map { "[^\($0)]: Note \($0)." }.joined(separator: "\n")
        let result = MarkdownText.extractFootnotes(from: "First[^1], tenth[^10], twelfth[^12].\n\n" + definitions)
        XCTAssertEqual(result.footnotes.count, 12)
        XCTAssertTrue(result.body.hasPrefix("First¹, tenth¹⁰, twelfth¹²."), result.body)
    }

    func testReferenceWithoutDefinitionStaysLiteral() {
        let result = MarkdownText.extractFootnotes(from: "Known[^a] and unknown[^zz].\n\n[^a]: Defined.")
        XCTAssertTrue(result.body.hasPrefix("Known¹ and unknown[^zz]."), result.body)
    }

    func testTextWithoutDefinitionsIsReturnedUntouched() {
        let input = "Only a reference[^1] and no definition."
        let result = MarkdownText.extractFootnotes(from: input)
        XCTAssertEqual(result.body, input)
        XCTAssertTrue(result.footnotes.isEmpty)
    }
}
