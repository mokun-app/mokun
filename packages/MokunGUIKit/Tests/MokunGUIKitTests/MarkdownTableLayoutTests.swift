import MokunGUIKit
import XCTest

/// Every row of a table shares one width per column, sized from the longest cell and bounded per
/// screen, so a phone wraps a long cell instead of drawing one endless line. The cases are
/// `tableBounds`, `tableLayouts` and `tableText` of `contracts/markdown-blocks.json`.
final class MarkdownTableLayoutTests: XCTestCase {
    private struct Contract: Decodable {
        struct Range: Decodable {
            let prose: [Double]
            let path: [Double]
            let cellPadding: Double
        }
        struct Container: Decodable {
            let width: Double
            let needsScroll: Bool
            let fitted: [Double]?
            let resolved: [Double]
        }
        struct Layout: Decodable {
            let name: String
            let headers: [String]
            let rows: [[String]]
            let fontSize: Double
            let bounds: String
            let measurePerChar: Double?
            let colCount: Int
            let pathColumns: [Bool]
            let naturalWidths: [Double]
            let naturalTotal: Double
            let minimumWidths: [Double]
            let containers: [Container]
        }
        struct Text: Decodable {
            let text: String
            let stripped: String
            let pathLike: Bool
            let containsLink: Bool
        }
        let tableBounds: [String: Range]
        let tableLayouts: [Layout]
        let tableText: [Text]
    }

    private func loadContract() throws -> Contract {
        // MokunGUIKitTests → Tests → MokunGUIKit → packages → repo root
        let url = URL(fileURLWithPath: #filePath)
            .deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent()
            .deletingLastPathComponent().deletingLastPathComponent()
            .appendingPathComponent("contracts/markdown-blocks.json")
        return try JSONDecoder().decode(Contract.self, from: Data(contentsOf: url))
    }

    private func assertWidths(_ actual: [CGFloat], _ expected: [Double], _ message: String) {
        XCTAssertEqual(actual.count, expected.count, message)
        for (value, want) in zip(actual, expected) { XCTAssertEqual(Double(value), want, accuracy: 0.001, message) }
    }

    func testTheBoundsAreTheContractsOnes() throws {
        let contract = try loadContract()
        for (name, bounds) in [("wide", TableColumnBounds.wide), ("narrow", .narrow)] {
            let want = try XCTUnwrap(contract.tableBounds[name])
            XCTAssertEqual([bounds.prose.lowerBound, bounds.prose.upperBound].map(Double.init), want.prose, name)
            XCTAssertEqual([bounds.path.lowerBound, bounds.path.upperBound].map(Double.init), want.path, name)
            XCTAssertEqual(Double(bounds.cellPadding), want.cellPadding, name)
        }
    }

    func testEveryLayoutCaseOfTheContract() throws {
        let layouts = try loadContract().tableLayouts
        XCTAssertFalse(layouts.isEmpty)
        for item in layouts {
            let measure: ((String) -> CGFloat)? = item.measurePerChar.map { per in { CGFloat($0.count) * CGFloat(per) } }
            let layout = MarkdownTableLayout(
                headers: item.headers, rows: item.rows, fontSize: CGFloat(item.fontSize),
                bounds: item.bounds == "narrow" ? .narrow : .wide, measure: measure)
            XCTAssertEqual(layout.colCount, item.colCount, item.name)
            XCTAssertEqual(layout.pathColumns, item.pathColumns, item.name)
            assertWidths(layout.naturalWidths, item.naturalWidths, item.name)
            XCTAssertEqual(Double(layout.naturalTotal), item.naturalTotal, accuracy: 0.001, item.name)
            assertWidths(layout.minimumWidths, item.minimumWidths, item.name)
            for container in item.containers {
                let label = "\(item.name) at \(container.width)"
                let width = CGFloat(container.width)
                XCTAssertEqual(layout.needsHorizontalScroll(containerWidth: width), container.needsScroll, label)
                assertWidths(layout.resolvedWidths(for: width), container.resolved, label)
                if let want = container.fitted {
                    assertWidths(try XCTUnwrap(layout.fittedWidths(for: width), label), want, label)
                } else {
                    XCTAssertNil(layout.fittedWidths(for: width), label)
                }
            }
        }
    }

    func testEveryCellTextCaseOfTheContract() throws {
        for item in try loadContract().tableText {
            XCTAssertEqual(MarkdownTableText.stripInlineMarkdown(item.text), item.stripped, item.text)
            XCTAssertEqual(MarkdownTableText.isPathLike(item.text), item.pathLike, item.text)
            XCTAssertEqual(MarkdownTableText.containsLink(item.text), item.containsLink, item.text)
        }
    }
}
