import SwiftUI
import XCTest
@testable import Mokun

/// One style change for every element like the picked one: what is asked, what "All" writes, and when
/// the style reaches only the picked element again.
@MainActor
final class DesignAlikeTests: XCTestCase {
    private let others = ["#a", "#b", "#c"]

    private func target(_ selector: String = "#a") -> DesignEditTarget {
        DesignEditTarget(
            anchor: DesignPinAnchor(
                selector: selector, label: "Card", rect: DesignPreviewRect(x: 0, y: 0, width: 100, height: 40),
                viewportWidth: 1280, viewportHeight: 800
            ),
            text: "Basic", style: ["color": "#000000", "font-size": "12px"]
        )
    }

    private func picked() async -> (DesignEditStore, DesignClientFake) {
        let client = DesignClientFake()
        client.alikeAnswer = DesignAlikeElements(selectors: others, kept: 1, own: ["font-size": "12px"])
        let edits = DesignEditStore()
        edits.client = client
        edits.settle = .seconds(60)
        edits.setPage(sessionId: "s1", ref: "artifacts/a/a.html")
        edits.begin(target())
        await until { edits.alike.found != nil }
        return (edits, client)
    }

    private func until(_ done: () -> Bool) async {
        for _ in 0..<400 where !done() { await Task.yield() }
    }

    private func writes(_ client: DesignClientFake) -> [DesignEditRequest] {
        client.edited.filter { !$0.preview }.map(\.edit)
    }

    private func all(_ props: [String: String]) -> DesignEditRequest {
        .alikeStyle(selector: "#a", props: props, previous: ["font-size": "12px"])
    }

    func testAPickListsWithoutChangesAndAsksAgainWithThemAndItsOwnValues() async {
        let (edits, client) = await picked()
        XCTAssertNil(client.alikeAsked.first?.props)
        XCTAssertNil(client.alikeAsked.first?.previous)
        XCTAssertTrue(edits.alike.isOffered)
        XCTAssertEqual(edits.alike.outlined, [], "nothing is outlined before the choice is pointed at")

        edits.setStyle("color", "#ff0000")
        await until { client.alikeAsked.count == 2 }
        XCTAssertEqual(client.alikeAsked.last?.props, ["color": "#ff0000"])
        XCTAssertEqual(client.alikeAsked.last?.previous, ["font-size": "12px"])
        edits.peekAlike(true)
        XCTAssertEqual(edits.alike.outlined, ["#b", "#c"])
        edits.peekAlike(false)
        XCTAssertEqual(edits.alike.outlined, [])
    }

    func testNothingIsOfferedWithoutAnotherElement() async {
        let (edits, client) = await picked()
        client.alikeAnswer = DesignAlikeElements(selectors: ["#z"])
        edits.begin(target("#z"))
        await until { edits.alike.found != nil }
        XCTAssertFalse(edits.alike.isOffered)
    }

    func testTooManyOfAKindSaysWhy() async {
        let (edits, client) = await picked()
        client.alikeFailure = DesignFailure(["code": "edit_alike_too_many", "error": "Too many."], fallback: "")
        edits.begin(target("#b"))
        await until { edits.alike.found != nil }
        XCTAssertEqual(edits.alike.found?.refusal, "Too many.")
        XCTAssertTrue(edits.alike.isOffered)
    }

    func testAllWritesEveryChangeSinceThePick() async {
        let (edits, client) = await picked()
        edits.setStyle("color", "#ff0000")
        await edits.flush()
        edits.setAlikeAll(true)
        XCTAssertTrue(edits.hasChanges, "the others still owe the changes already made")
        await edits.flush()
        edits.setStyle("font-size", "20px")
        await edits.flush()
        XCTAssertEqual(writes(client), [
            .style(selector: "#a", props: ["color": "#ff0000"]),
            all(["color": "#ff0000"]),
            all(["color": "#ff0000", "font-size": "20px"])
        ])
        XCTAssertFalse(edits.hasChanges)
        XCTAssertTrue(client.edited.filter(\.preview).last?.edit.isAlike == true)
        XCTAssertEqual(edits.alike.outlined, ["#b", "#c"])
    }

    func testSwitchingBackWritesWhatIsPendingForAll() async {
        let (edits, client) = await picked()
        edits.setAlikeAll(true)
        edits.setStyle("color", "#ff0000")
        edits.setAlikeAll(false)
        await edits.flush()
        edits.setStyle("font-size", "20px")
        await edits.flush()
        XCTAssertEqual(writes(client), [
            all(["color": "#ff0000"]),
            .style(selector: "#a", props: ["font-size": "20px"])
        ])
    }

    func testAnotherPickWritesForAllAndStartsAtOnlyThisOne() async {
        let (edits, client) = await picked()
        edits.setAlikeAll(true)
        edits.setStyle("color", "#ff0000")
        edits.begin(target("#b"))
        XCTAssertFalse(edits.alike.all)
        await edits.flush()
        XCTAssertEqual(writes(client), [all(["color": "#ff0000"])])
    }

    func testUndoOfUnwrittenChangesReturnsToOnlyThisOne() async {
        let (edits, client) = await picked()
        edits.setStyle("color", "#ff0000")
        await edits.flush()
        edits.setAlikeAll(true)
        edits.takeBackPending()
        XCTAssertFalse(edits.alike.all)
        XCTAssertFalse(edits.hasChanges)
        XCTAssertEqual(edits.styleValue("color"), "#ff0000", "what was written stays")
        XCTAssertEqual(edits.alike.outlined, [])
        await edits.flush()
        XCTAssertEqual(writes(client).count, 1)
    }

    func testALateAnswerIsDropped() async {
        let (edits, client) = await picked()
        client.holdsAlike = true
        client.alikeAnswer = DesignAlikeElements(selectors: ["#b", "#late"])
        edits.begin(target("#b"))
        await until { client.alikeAsked.count == 2 }
        client.alikeAnswer = DesignAlikeElements(selectors: ["#c", "#other"])
        edits.begin(target("#c"))
        await until { client.alikeAsked.count == 3 }
        client.holdsAlike = false
        await until { edits.alike.found != nil }
        for _ in 0..<50 { await Task.yield() }
        XCTAssertEqual(edits.alike.found?.selectors, ["#c", "#other"])
    }

    func testGesturesStayOnThePickedElement() async {
        let (edits, _) = await picked()
        edits.setAlikeAll(true)
        let gesture = DesignDirectEdit(edit: ["kind": "style", "selector": "#a", "props": ["width": "10px"]], selection: [])
        XCTAssertFalse(edits.scoped(.direct(gesture)).isAlike)
    }

    func testPictures() async throws {
        for (name, kept, all) in [("alike-only", 0, false), ("alike-all", 0, true), ("alike-kept", 2, true)] {
            let edits = DesignEditStore()
            edits.alike.found = DesignAlikeElements(selectors: ["#a", "#b", "#c", "#d"], kept: kept)
            edits.alike.all = all
            try await renderVisualSnapshot(name, size: CGSize(width: 300, height: 120), DesignAlikeScopeView(store: edits).padding(14))
        }
    }
}
