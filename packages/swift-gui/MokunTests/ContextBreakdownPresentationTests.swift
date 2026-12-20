import XCTest
@testable import Mokun

final class ContextBreakdownPresentationTests: XCTestCase {
    private func breakdown() -> ContextBreakdown {
        ContextBreakdown(totalTokens: 54_800, compactAtTokens: 102_400, parts: [
            .init(kind: "system", tokens: 4_100, items: [.init(key: "rules", tokens: 3_400), .init(key: "project", tokens: 700)]),
            .init(kind: "tools", tokens: 19_600, items: [
                .init(key: "builtin", tokens: 15_200, count: 41),
                .init(key: "mcp:notes", tokens: 3_100, count: 9),
                .init(key: "future-key", tokens: 1_300)
            ]),
            .init(kind: "hologram", tokens: 900),
            .init(kind: "conversation", tokens: 8_900, items: [.init(key: "summary", tokens: 0), .init(key: "user", tokens: 1_900, count: 6)]),
            .init(kind: "toolResults", tokens: 12_800, items: [
                .init(key: "tool:read_file", tokens: 6_100, count: 14),
                .init(key: "tool:shell", tokens: 3_900, count: 9),
                .init(key: "otherTools", tokens: 2_800, count: 3)
            ]),
            .init(kind: "attachments", tokens: 3_000, items: [.init(key: "images", tokens: 3_000, count: 2)])
        ])
    }

    private func presentation(context: Int = 54_800, window: Int = 128_000) throws -> ContextBreakdownPresentation {
        try XCTUnwrap(ContextBreakdownPresentation(breakdown(), contextTokens: context, windowTokens: window))
    }

    func testUnknownKindsAndKeysAreSkipped() throws {
        let view = try presentation()
        XCTAssertEqual(view.rows.map(\.id), ["system", "tools", "conversation", "toolResults", "attachments"])
        XCTAssertEqual(view.rows[1].items.map(\.id), ["builtin", "mcp:notes"])
        XCTAssertEqual(view.rows[2].items.map(\.id), ["user"], "a zero-token item has no row")
    }

    func testShareOfWindowAndFreeRemainder() throws {
        let view = try presentation()
        XCTAssertEqual(view.rows[1].windowShare, 19_600.0 / 128_000.0, accuracy: 1e-9)
        XCTAssertEqual(view.freeTokens, 128_000 - 54_800)
        XCTAssertEqual(ContextBreakdownPresentation.percentText(view.freeShare, locale: Locale(identifier: "en")), "57%")
    }

    func testCompactionPointAndTokensLeft() throws {
        let view = try presentation()
        XCTAssertEqual(view.compactShare, 0.8, accuracy: 1e-9)
        XCTAssertEqual(view.leftUntilCompaction, 102_400 - 54_800)
        XCTAssertEqual(try presentation(context: 110_000).leftUntilCompaction, 0)
    }

    func testToolItemsKeepTheirNameAndFoldedToolsCountNames() throws {
        let items = try presentation().rows[3].items
        XCTAssertEqual(items[0].label, "read_file")
        XCTAssertEqual(items[0].meta, "14×")
        XCTAssertEqual(items[2].meta, nil)
        XCTAssertEqual(items[2].label, "3 more")
    }

    func testPartMetaCountsOnlyWhatItNames() throws {
        let rows = try presentation().rows
        XCTAssertEqual(rows[1].meta, "50 tools")
        XCTAssertEqual(rows[3].meta, "23 calls", "only tool:* items are calls, not the folded rest")
        XCTAssertEqual(rows[4].meta, "2 images")
    }

    func testTinyPartReadsAsLessThanOnePercent() {
        let en = Locale(identifier: "en")
        XCTAssertEqual(ContextBreakdownPresentation.percentText(0.002, locale: en), "<1%")
        XCTAssertEqual(ContextBreakdownPresentation.percentText(0.43, locale: en), "43%")
        XCTAssertEqual(ContextBreakdownPresentation.percentText(0, locale: en), "0%")
        XCTAssertEqual(ContextBreakdownPresentation.percentText(0.43, locale: Locale(identifier: "de")), "43\u{00A0}%")
    }

    func testUnknownWindowYieldsNoPresentation() {
        XCTAssertNil(ContextBreakdownPresentation(breakdown(), contextTokens: 10, windowTokens: 0))
    }

    func testBreakdownDecodesLossilyFromTheWire() throws {
        let json = """
        {"totalTokens": 100, "compactAtTokens": 800, "parts": [
          {"kind": "system", "tokens": 60, "items": [{"key": "rules", "tokens": 60}, {"tokens": "bad"}]},
          {"tokens": 5}, {"kind": "tools", "tokens": 40}]}
        """
        let decoded = try JSONDecoder().decode(ContextBreakdown.self, from: Data(json.utf8))
        XCTAssertEqual(decoded.parts.map(\.kind), ["system", "tools"])
        XCTAssertEqual(decoded.parts[0].items.map(\.key), ["rules"])
    }

    @MainActor
    func testPatchSetsAndClearsTheBreakdown() throws {
        var state = try PreviewFixtures.decodeAgentState()
        let wire: [String: Any] = ["totalTokens": 10, "compactAtTokens": 90, "parts": [["kind": "system", "tokens": 10, "items": []]]]
        AgentStatePatchPlane.apply(["contextBreakdown": wire], to: &state)
        XCTAssertEqual(state.contextBreakdown?.totalTokens, 10)
        AgentStatePatchPlane.apply(["contextBreakdown": NSNull()], to: &state)
        XCTAssertNil(state.contextBreakdown)
    }
}
