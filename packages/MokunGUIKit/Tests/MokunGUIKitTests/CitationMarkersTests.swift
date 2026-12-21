import XCTest
@testable import MokunGUIKit

/// An answer's citation markers as links, run over `citations` of `contracts/markdown-blocks.json`.
final class CitationMarkersTests: XCTestCase {
    private struct Contract: Decodable {
        struct Case: Decodable {
            let name: String
            let text: String
            let urls: [String?]
            let expected: String
        }
        struct Citations: Decodable {
            let pattern: String
            let cases: [Case]
        }
        let citations: Citations
    }

    private func loadContract() throws -> Contract {
        // MokunGUIKitTests → Tests → MokunGUIKit → packages → repo root
        let url = URL(fileURLWithPath: #filePath)
            .deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent()
            .deletingLastPathComponent().deletingLastPathComponent()
            .appendingPathComponent("contracts/markdown-blocks.json")
        return try JSONDecoder().decode(Contract.self, from: Data(contentsOf: url))
    }

    func testThePatternIsTheContractsOne() throws {
        XCTAssertEqual(CitationMarkers.pattern, try loadContract().citations.pattern)
    }

    func testEveryCitationCaseOfTheContract() throws {
        let cases = try loadContract().citations.cases
        XCTAssertFalse(cases.isEmpty)
        for citation in cases {
            XCTAssertEqual(CitationMarkers.linked(citation.text, urls: citation.urls), citation.expected, citation.name)
        }
    }
}
