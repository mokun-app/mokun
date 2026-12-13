import MokunGUIKit
import XCTest

/// Every row of a table shares one width per column, sized from the longest cell and bounded per
/// screen, so a phone wraps a long cell instead of drawing one endless line.
final class MarkdownTableLayoutTests: XCTestCase {
    private let headers = ["Model", "Price", "Battery"]
    private let rows = [
        ["Laptop 13", "1.199 €", "18 h video, 15 h web in the maker's own test"],
        ["Laptop 15", "1.499 €", "18 h"]
    ]

    func testALongCellIsCappedByTheNarrowBounds() {
        let layout = MarkdownTableLayout(headers: headers, rows: rows, fontSize: 16, bounds: .narrow)
        XCTAssertEqual(layout.colCount, 3)
        XCTAssertEqual(layout.naturalWidths[2], TableColumnBounds.narrow.prose.upperBound)
        XCTAssertEqual(layout.naturalWidths[1], TableColumnBounds.narrow.prose.lowerBound)
        XCTAssertGreaterThan(
            MarkdownTableLayout(headers: headers, rows: rows, fontSize: 16).naturalWidths[2],
            layout.naturalWidths[2])
    }

    func testATableThatFitsSharesTheSpareWidthOverItsColumns() {
        let layout = MarkdownTableLayout(headers: ["A", "B"], rows: [["x", "y"]], fontSize: 16, bounds: .narrow)
        XCTAssertFalse(layout.needsHorizontalScroll(containerWidth: 360))
        let widths = layout.resolvedWidths(for: 360)
        XCTAssertEqual(widths.reduce(0, +), 358, accuracy: 0.5)
        XCTAssertEqual(widths[0], widths[1], accuracy: 0.5)
    }

    func testAWideTableScrollsAtItsNaturalWidths() {
        let layout = MarkdownTableLayout(headers: headers, rows: rows, fontSize: 16, bounds: .narrow)
        XCTAssertTrue(layout.needsHorizontalScroll(containerWidth: 300))
        XCTAssertEqual(layout.resolvedWidths(for: 300), layout.naturalWidths)
    }

    func testRaggedRowsCountTheirWidestRow() {
        let layout = MarkdownTableLayout(headers: ["A"], rows: [["x", "y", "z"]], fontSize: 16, bounds: .narrow)
        XCTAssertEqual(layout.colCount, 3)
    }

    func testAColumnOfPathsIsAPathColumn() {
        let layout = MarkdownTableLayout(
            headers: ["File", "Note"], rows: [["src/app/main.swift", "entry"], ["config.json", "settings"]],
            fontSize: 16, bounds: .narrow)
        XCTAssertTrue(layout.isPath(0))
        XCTAssertFalse(layout.isPath(1))
    }

    func testATableSlightlyTooWideShrinksItsLongColumnInsteadOfScrolling() throws {
        let layout = MarkdownTableLayout(headers: headers, rows: rows, fontSize: 15, bounds: .narrow)
        XCTAssertTrue(layout.needsHorizontalScroll(containerWidth: 360))
        let widths = try XCTUnwrap(layout.fittedWidths(for: 360))
        XCTAssertEqual(widths.reduce(0, +), 358, accuracy: 0.5)
        XCTAssertLessThan(widths[2], layout.naturalWidths[2])
        for (width, minimum) in zip(widths, layout.minimumWidths) { XCTAssertGreaterThanOrEqual(width + 0.5, minimum) }
    }

    func testTooManyColumnsStillScroll() {
        let wide = Array(repeating: "Somewhat longer heading", count: 6)
        let layout = MarkdownTableLayout(headers: wide, rows: [wide], fontSize: 15, bounds: .narrow)
        XCTAssertNil(layout.fittedWidths(for: 360))
    }

    func testALongWordSetsTheFloorOfItsColumn() {
        let layout = MarkdownTableLayout(
            headers: ["Term", "Note"], rows: [["Akkulaufzeit", "a much longer note about the battery"]],
            fontSize: 15, bounds: .narrow)
        XCTAssertEqual(layout.minimumWidths[0], layout.naturalWidths[0])
        XCTAssertLessThan(layout.minimumWidths[1], layout.naturalWidths[1])
    }

    func testAMeasuredWordIsNeverCutBelowItsDrawnWidth() {
        // A face wider than the estimate: the floor follows the measurement.
        let layout = MarkdownTableLayout(
            headers: ["Model", "Note"], rows: [["MacBook Pro", "a long note about the battery life"]],
            fontSize: 15, bounds: .narrow, measure: { CGFloat($0.count) * 10 })
        XCTAssertEqual(layout.minimumWidths[0], 7 * 10 + TableColumnBounds.narrow.cellPadding + 2)
    }

    func testAVeryLongWordDoesNotForceTheTableToScroll() throws {
        let layout = MarkdownTableLayout(
            headers: ["Model", "Price", "Battery"],
            rows: [["Laptop 13", "1.199 €", "Akkulaufzeitmessungsverfahrensbeschreibung and more words here"]],
            fontSize: 15, bounds: .narrow, measure: { CGFloat($0.count) * 8.5 })
        XCTAssertEqual(layout.minimumWidths[2], TableColumnBounds.narrow.prose.upperBound / 2)
        XCTAssertNotNil(layout.fittedWidths(for: 360))
    }
}

