import AppKit
import SwiftUI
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

    func testAnUnknownKindIsSkippedAndAnUnknownKeyReadsOther() throws {
        let view = try presentation()
        XCTAssertEqual(view.rows.map(\.id), ["system", "tools", "conversation", "toolResults", "attachments"])
        XCTAssertEqual(view.rows[1].items.map(\.id), ["builtin", "mcp:notes", "future-key"])
        XCTAssertEqual(view.rows[1].items.last?.label, "Other")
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
    /// Every kind, item key and prefix of `contracts/context-breakdown.json` has a labelled row.
    func testEveryContractKindAndKeyIsWorded() throws {
        struct Contract: Decodable {
            let kinds: [String]
            let itemKeys: [String]
            let itemKeyPrefixes: [String]
        }
        var root = URL(fileURLWithPath: #filePath)
        for _ in 0..<4 { root.deleteLastPathComponent() }
        let data = try Data(contentsOf: root.appendingPathComponent("contracts/context-breakdown.json"))
        let contract = try JSONDecoder().decode(Contract.self, from: data)
        let keys = contract.itemKeys + contract.itemKeyPrefixes.map { $0 + "sample" }
        let items = (keys + ["newer"]).map { ContextBreakdown.Item(key: $0, tokens: 10, count: 2) }
        let parts = contract.kinds.map { ContextBreakdown.Part(kind: $0, tokens: 10 * items.count, items: items) }
        let view = try XCTUnwrap(ContextBreakdownPresentation(
            ContextBreakdown(totalTokens: 1, compactAtTokens: 1, parts: parts), contextTokens: 1, windowTokens: 100_000
        ))
        XCTAssertEqual(view.rows.map(\.id), contract.kinds)
        for row in view.rows {
            XCTAssertFalse(row.label.isEmpty, row.id)
            XCTAssertEqual(row.items.map(\.id), keys + ["newer"], row.id)
            XCTAssertEqual(row.items.filter { $0.label == "Other" }.map(\.id), ["newer"], row.id)
        }
    }

}

/// Opens the real context popover from its ring and expands parts while the count moves, as during a run.
/// The popover sizes its window to its content; an animated height change there looped AppKit's
/// constraint passes until it aborted the app. Opt-in (`TEST_RUNNER_MOKUN_WINDOW_TESTS=1`): it needs a
/// logged-in window server, which the CI runner's test host does not give a popover.
@MainActor
final class ComposerContextPopoverExpandTests: XCTestCase {
    override func setUpWithError() throws {
        try XCTSkipUnless(
            ProcessInfo.processInfo.environment["MOKUN_WINDOW_TESTS"] == "1",
            "Set TEST_RUNNER_MOKUN_WINDOW_TESTS=1 to open real windows and popovers"
        )
    }

    private func spin(_ seconds: Double) {
        RunLoop.main.run(until: Date().addingTimeInterval(seconds))
    }

    private func buttons(in element: Any) -> [NSObject] {
        guard let node = element as? NSObject else { return [] }
        var found: [NSObject] = []
        if (node.value(forKey: "accessibilityRole") as? NSAccessibility.Role) == .button { found.append(node) }
        for child in (node.value(forKey: "accessibilityChildren") as? [Any]) ?? [] { found += buttons(in: child) }
        return found
    }

    private func press(_ button: NSObject) {
        _ = button.perform(#selector(NSAccessibilityProtocol.accessibilityPerformPress))
    }

    private func label(_ button: NSObject) -> String { (button.value(forKey: "accessibilityLabel") as? String) ?? "" }

    func testExpandingPartsWhileTheCountMovesKeepsThePopoverOpen() throws {
        let api = MokunAPIService.shared
        var state = try PreviewFixtures.decodeAgentState()
        state.contextTokens = 41_700
        state.maxContextTokens = 160_000
        state.generating = true
        state.contextBreakdown = ContextBreakdown(totalTokens: 41_700, compactAtTokens: 144_000, parts: [
            .init(kind: "system", tokens: 9_890, items: [.init(key: "rules", tokens: 8_000), .init(key: "project", tokens: 1_890)]),
            .init(kind: "tools", tokens: 17_100, items: [
                .init(key: "builtin", tokens: 15_700, count: 44), .init(key: "mcp:notes", tokens: 1_340, count: 7)
            ]),
            .init(kind: "conversation", tokens: 26, items: [.init(key: "user", tokens: 26, count: 1)])
        ])
        let previousState = api.currentState
        api.currentState = state
        defer { api.currentState = previousState }

        let root = VStack {
            Spacer()
            ComposerContextRing(status: ComposerStatus(state), showsTokenCounts: true).padding(.bottom, 30)
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .environment(api)
        // The whole visible screen, ring at the bottom: the popover opens above it on any display size.
        let screen = try XCTUnwrap(NSScreen.main).visibleFrame
        let window = NSWindow(contentRect: screen, styleMask: [.borderless], backing: .buffered, defer: false)
        let host = NSHostingView(rootView: root)
        window.contentView = host
        window.isReleasedWhenClosed = false
        window.orderFrontRegardless()
        defer { window.close() }
        spin(1)

        let ring = try XCTUnwrap(buttons(in: host).first { label($0) == "Context" })
        press(ring)
        spin(1)
        let popover = try XCTUnwrap(NSApp.windows.first { String(describing: type(of: $0)).contains("Popover") && $0.isVisible })

        let parts = ["System prompt", "Tools"]
        for round in 0..<18 {
            let rows = buttons(in: try XCTUnwrap(popover.contentView))
            let part = parts[round % parts.count]
            press(try XCTUnwrap(rows.first { label($0).hasPrefix(part) }, "no row \(part) in \(rows.map(label))"))
            state.contextTokens += 120 + round * 37
            api.currentState = state
            spin(round.isMultiple(of: 3) ? 0.05 : 0.4)
        }
        XCTAssertTrue(popover.isVisible)
        press(ring)
        spin(0.5)
    }
}
