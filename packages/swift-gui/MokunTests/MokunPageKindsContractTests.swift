import Foundation
import XCTest
@testable import Mokun

/// Client half of `pageKinds` in `contracts/ui-actions.json`; Tauri's `ui-actions.test.ts` asserts the same table.
final class MokunPageKindsContractTests: XCTestCase {
    private struct Kind: Decodable {
        let tools: [String]
        let routes: [String: String]
    }

    private struct PageKinds: Decodable {
        let tools: [String]
        let kinds: [String: Kind]
    }

    private struct File: Decodable {
        let actions: [ActionId]
        let pageKinds: PageKinds
    }

    private struct ActionId: Decodable {
        let id: String
    }

    private func contract() throws -> File {
        var root = URL(fileURLWithPath: #filePath)
            .deletingLastPathComponent()  // MokunTests
            .deletingLastPathComponent()  // swift-gui
            .deletingLastPathComponent()  // packages
            .deletingLastPathComponent()  // repo root
        root.appendPathComponent("contracts/ui-actions.json")
        return try JSONDecoder().decode(File.self, from: Data(contentsOf: root))
    }

    func testToolsAndKindsMatchTheSharedContract() throws {
        let table = try contract().pageKinds
        XCTAssertEqual(MokunPageKind.Tool.allCases.map(\.rawValue), table.tools)
        XCTAssertEqual(Set(MokunPageKind.allCases.map(\.rawValue)), Set(table.kinds.keys))
    }

    func testEveryKindReadsTheContractsToolsAndRoutes() throws {
        for (id, entry) in try contract().pageKinds.kinds {
            guard let kind = MokunPageKind(rawValue: id) else {
                XCTFail("no Swift page kind for \(id)")
                continue
            }
            XCTAssertEqual(kind.tools.map(\.rawValue), entry.tools, "\(id) tools")
            XCTAssertEqual(
                Dictionary(uniqueKeysWithValues: kind.routes.map { ($0.key.rawValue, $0.value) }), entry.routes,
                "\(id) routes")
        }
    }

    func testEveryToolAKindLacksIsRoutedToAnActionExceptOpeningDesign() throws {
        let file = try contract()
        let known = Set(file.actions.map(\.id))
        for (id, kind) in file.pageKinds.kinds {
            let routable = file.pageKinds.tools.filter { !kind.tools.contains($0) && $0 != "openInDesign" && $0 != "compare" }
            XCTAssertEqual(Set(kind.routes.keys), Set(routable), id)
            XCTAssertTrue(kind.routes.values.allSatisfy(known.contains), id)
        }
    }

    func testAToolIsAnsweredByTheKindAndNothingBeforeItIsNamed() {
        XCTAssertTrue(MokunPageKind.has(.codeMockup, .edit))
        XCTAssertFalse(MokunPageKind.has(.codeMockup, .improve))
        XCTAssertFalse(MokunPageKind.has(.repoPage, .comment))
        XCTAssertFalse(MokunPageKind.has(.designPage, .openInDesign))
        XCTAssertTrue(MokunPageKind.has(.codeMockup, .compare))
        for kind in MokunPageKind.allCases where kind != .codeMockup { XCTAssertFalse(MokunPageKind.has(kind, .compare)) }
        XCTAssertEqual(MokunPageKind.Tool.allCases.filter { MokunPageKind.has(.officeFile, $0) }, [.openInDesign])
        for tool in MokunPageKind.Tool.allCases { XCTAssertFalse(MokunPageKind.has(nil, tool)) }
    }

    func testEachRoutedActionIsListedOnceAndNeverThePrimaryAgain() {
        XCTAssertEqual(
            MokunPageKind.routes(.repoPage), [MokunAction.designOpen.id, MokunAction.designImproveInDesign.id])
        XCTAssertEqual(
            MokunPageKind.routes(.repoPage, except: [MokunAction.designOpen.id]), [MokunAction.designImproveInDesign.id])
        XCTAssertEqual(MokunPageKind.routes(.codeMockup), [MokunAction.designImproveInDesign.id])
        XCTAssertEqual(MokunPageKind.routes(.chatPage), [])
        XCTAssertEqual(MokunPageKind.routes(.officeFile), [MokunAction.designOpen.id])
        XCTAssertEqual(MokunPageKind.routes(.officeFile, except: [MokunAction.designOpen.id]), [])
        XCTAssertEqual(MokunPageKind.routes(nil), [])
    }

    func testEveryRoutedActionIsOneOfTheActionTable() {
        for kind in MokunPageKind.allCases {
            for id in kind.routes.values { XCTAssertNotNil(MokunAction.named(id), "\(kind) routes to \(id)") }
        }
    }

    func testThePageFactsOfAnAnswerCarryTheKindAndTheWriteTime() {
        let answer: [String: Any] = ["success": true, "kind": "code.mockup", "modifiedAtMs": 1_700_000_000_123.0]
        XCTAssertEqual(
            CanvasPageFacts.decode(ref: "@fs/a/.mokun/mockups/x/y.html", answer),
            CanvasPageFacts(ref: "@fs/a/.mokun/mockups/x/y.html", kind: .codeMockup, modifiedAtMs: 1_700_000_000_123.0))
        XCTAssertNil(CanvasPageFacts.decode(ref: "a.html", ["success": false, "code": "page_not_found"]))
        XCTAssertNil(CanvasPageFacts.decode(ref: "a.html", ["success": true, "kind": "board.page", "modifiedAtMs": 1.0]))
        XCTAssertNil(CanvasPageFacts.decode(ref: "a.html", ["success": true, "kind": "repo.page"]))
        XCTAssertNil(CanvasPageFacts.decode(ref: "a.html", nil))
    }
}
