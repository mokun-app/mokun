import Foundation
import XCTest
@testable import MokunGUIKit

/// Client half of `contracts/canvas-renderers.json`; Tauri's
/// `canvas-renderer.test.ts` asserts the same table and cases.
final class CanvasRendererContractTests: XCTestCase {
    private struct Contract: Decodable {
        let extensions: [String: [String]]
        let sourceExtras: [String]
        let cases: [Case]
    }

    private struct Case: Decodable {
        let path: String
        let renderer: String?
    }

    private func contract() throws -> Contract {
        let root = URL(fileURLWithPath: #filePath)
            .deletingLastPathComponent()  // MokunGUIKitTests
            .deletingLastPathComponent()  // Tests
            .deletingLastPathComponent()  // MokunGUIKit
            .deletingLastPathComponent()  // packages
            .deletingLastPathComponent()  // repo root
        let url = root.appendingPathComponent("contracts/canvas-renderers.json")
        return try JSONDecoder().decode(Contract.self, from: Data(contentsOf: url))
    }

    func testExtensionListsMatchTheSharedContract() throws {
        let contract = try contract()
        let local = Dictionary(uniqueKeysWithValues: CanvasRenderer.extensions.map { ($0.key.rawValue, $0.value) })
        XCTAssertEqual(local, contract.extensions.mapValues(Set.init))
        XCTAssertEqual(CanvasRenderer.sourceExtras, Set(contract.sourceExtras))
    }

    func testEveryContractCaseResolvesIdentically() throws {
        for item in try contract().cases {
            XCTAssertEqual(CanvasRenderer.resolve(path: item.path)?.rawValue, item.renderer, item.path)
        }
    }

    func testOnlyPagesMarkdownAndSvgOfferASourceView() {
        XCTAssertTrue(CanvasRenderer.offersSource(path: "/a/page.html"))
        XCTAssertTrue(CanvasRenderer.offersSource(path: "/a/notes.md"))
        XCTAssertTrue(CanvasRenderer.offersSource(path: "/a/logo.svg"))
        XCTAssertFalse(CanvasRenderer.offersSource(path: "/a/chart.png"))
        XCTAssertFalse(CanvasRenderer.offersSource(path: "/a/script.py"))
        XCTAssertFalse(CanvasRenderer.offersSource(path: "/a/report.pdf"))
    }
}
