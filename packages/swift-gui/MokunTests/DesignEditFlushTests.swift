import XCTest
@testable import Mokun

/// Edit mode has no save step: drafts show at once and are written as one batch when the user rests, the
/// selection ends or changes, or the page does; ⌘Z with unwritten drafts drops them.
@MainActor
final class DesignEditFlushTests: XCTestCase {
    private func anchor(_ selector: String = "h1") -> DesignPinAnchor {
        DesignPinAnchor(
            selector: selector, label: "Heading", rect: DesignPreviewRect(x: 0, y: 0, width: 100, height: 40),
            viewportWidth: 1280, viewportHeight: 800
        )
    }

    private func store(settle: Duration = .seconds(60)) -> (DesignEditStore, DesignClientFake) {
        let client = DesignClientFake()
        let edits = DesignEditStore()
        edits.client = client
        edits.settle = settle
        edits.setPage(sessionId: "s1", ref: "artifacts/a/a.html")
        return (edits, client)
    }

    private func writes(_ client: DesignClientFake) -> [DesignEditRequest] {
        client.edited.filter { !$0.preview }.map(\.edit)
    }

    func testAStepperBurstBecomesOneWriteWhenTheUserRests() async throws {
        let (edits, client) = store(settle: .milliseconds(60))
        edits.begin(DesignEditTarget(anchor: anchor(), text: "Hello", style: ["font-size": "16px"]))
        edits.setStyle("font-size", "17px")
        edits.setStyle("font-size", "18px")
        edits.setStyle("font-size", "19px")
        XCTAssertTrue(writes(client).isEmpty, "nothing is written while the user is still going")
        for _ in 0..<400 where writes(client).isEmpty { try await Task.sleep(for: .milliseconds(10)) }
        for _ in 0..<50 where edits.isSaving { await Task.yield() }
        XCTAssertEqual(writes(client), [.style(selector: "h1", props: ["font-size": "19px"])])
        XCTAssertFalse(edits.hasChanges)
        XCTAssertEqual(edits.mode, .editing, "the session stays open on the written values")
        XCTAssertEqual(edits.styleValue("font-size"), "19px")
    }

    func testTheAppWaitsForWhatIsPendingBeforeItQuits() async {
        let (edits, client) = store()
        edits.begin(DesignEditTarget(anchor: anchor(), text: "Hello", style: [:]))
        XCTAssertFalse(edits.hasChanges)
        edits.draftText = "Hi"
        XCTAssertTrue(DesignEditStore.anyPending, "a draft still owes the page a write")
        await DesignEditStore.flushAll()
        XCTAssertEqual(writes(client), [.text(from: "Hello", to: "Hi", selector: "h1")])
        XCTAssertFalse(edits.hasChanges)
    }

    func testAFlushWritesEveryPendingDraftInOneBatchInOrder() async {
        let (edits, client) = store()
        client.pageTokens = [DesignToken(name: "--accent", value: "#d9480f", kind: .color, edited: false)]
        edits.begin(DesignEditTarget(anchor: anchor(), text: "Hello", style: ["color": "#000000"]))
        for _ in 0..<40 where edits.tokens.isEmpty { await Task.yield() }
        edits.setToken("--accent", "#111111")
        edits.draftText = "Hi"
        edits.setStyle("color", "#ff0000")
        edits.setStyle("color", "#000000")
        edits.setStyle("font-weight", "700")
        await edits.flush()
        XCTAssertEqual(writes(client), [
            .style(selector: "h1", props: ["font-weight": "700"]),
            .text(from: "Hello", to: "Hi", selector: "h1"),
            .tokens(["--accent": "#111111"])
        ], "a draft that went back to the page's value is no change")
        await edits.flush()
        XCTAssertEqual(writes(client).count, 3, "nothing pending, nothing written")
    }

    func testChangesMadeAfterAFlushNameTheTextTheLastWriteLeft() async {
        let (edits, client) = store()
        edits.begin(DesignEditTarget(anchor: anchor(), text: "Hello", style: [:]))
        edits.draftText = "Hi"
        await edits.flush()
        edits.draftText = "Hey"
        await edits.flush()
        XCTAssertEqual(writes(client), [
            .text(from: "Hello", to: "Hi", selector: "h1"),
            .text(from: "Hi", to: "Hey", selector: "h1")
        ])
    }

    func testRunsAreWrittenAsOneEntryPerTextNode() async {
        let (edits, client) = store()
        let target = DesignEditTarget(anchor: anchor("h3"), text: nil, style: [:], runs: ["Ada:", " wrote it"])
        edits.begin(target)
        edits.adoptInlineText(selector: "h3", text: "Ada B.: wrote it", runs: ["Ada B.:", " wrote it"])
        XCTAssertEqual(edits.draftRuns, ["Ada B.:", " wrote it"])
        edits.adoptInlineText(selector: "h3", text: "x", runs: ["only one"])
        XCTAssertEqual(edits.draftRuns?.count, 2, "a report that lost a node is not adopted")
        await edits.flush()
        XCTAssertEqual(writes(client), [.textRuns(selector: "h3", from: ["Ada:", " wrote it"], to: ["Ada B.:", " wrote it"])])
    }

    func testPickingAnotherElementHandsTheFirstOnesChangesToTheWriter() async {
        let (edits, client) = store()
        edits.begin(DesignEditTarget(anchor: anchor("h1"), text: "Hello", style: [:]))
        edits.setStyle("color", "#ff0000")
        edits.begin(DesignEditTarget(anchor: anchor("p"), text: "Body", style: [:]))
        XCTAssertFalse(edits.hasChanges, "the new session starts clean")
        XCTAssertEqual(edits.target?.anchor.selector, "p")
        await edits.flush()
        XCTAssertEqual(writes(client), [.style(selector: "h1", props: ["color": "#ff0000"])])
    }

    func testEndingTheSessionAndChangingThePageWriteWhatIsPending() async {
        let (edits, client) = store()
        edits.begin(DesignEditTarget(anchor: anchor(), text: "Hello", style: [:]))
        edits.setStyle("color", "#ff0000")
        edits.end()
        XCTAssertEqual(edits.mode, .off)
        await edits.flush()
        XCTAssertEqual(writes(client), [.style(selector: "h1", props: ["color": "#ff0000"])])

        edits.begin(DesignEditTarget(anchor: anchor(), text: "Hello", style: [:]))
        edits.setStyle("color", "#00ff00")
        edits.setPage(sessionId: "s1", ref: "artifacts/b/b.html")
        XCTAssertEqual(edits.mode, .off)
        await edits.flush()
        XCTAssertEqual(writes(client).count, 2, "the other page's change went to the page it was made on")
    }

    func testUndoWithUnwrittenDraftsTakesThemBackAndKeepsWhatWasWritten() async {
        let (edits, client) = store()
        edits.begin(DesignEditTarget(anchor: anchor(), text: "Hello", style: ["font-size": "16px"]))
        edits.setStyle("font-size", "20px")
        await edits.flush()
        edits.setStyle("font-size", "30px")
        edits.setStyle("color", "#ff0000")
        edits.draftText = "Hi"
        XCTAssertTrue(edits.hasChanges)
        edits.dropPending()
        XCTAssertFalse(edits.hasChanges)
        XCTAssertEqual(edits.styleValue("font-size"), "20px", "back to what the page has now")
        XCTAssertNil(edits.draftStyle["color"].flatMap { $0 == "#ff0000" ? $0 : nil })
        XCTAssertEqual(edits.draftText, "Hello")
        XCTAssertEqual(edits.mode, .editing)
        await edits.flush()
        XCTAssertEqual(writes(client).count, 1, "nothing more is written")
    }

    func testAFailedWriteLeavesTheChangePendingAndSaysWhy() async {
        let (edits, client) = store()
        edits.begin(DesignEditTarget(anchor: anchor(), text: "Hello", style: [:]))
        edits.setStyle("color", "#ff0000")
        client.editFailure = "The page could not be changed."
        await edits.flush()
        XCTAssertTrue(edits.hasChanges)
        XCTAssertNotNil(edits.error)
    }

    func testDeclaredControlsAreWrittenOncePerChange() async {
        let (edits, client) = store()
        client.pageTweaks = [
            DesignTweak(
                id: "density", label: "Density", kind: .range, cssVariable: "--d", attribute: nil, min: 0, max: 10, step: 1,
                unit: "", options: [], value: .number(3)
            )
        ]
        await edits.startTweaks()
        XCTAssertEqual(edits.mode, .tweaking)
        edits.setTweak(edits.tweaks[0], .number(7))
        await edits.flush()
        XCTAssertEqual(writes(client), [.tweak(id: "density", value: .number(7))])
        XCTAssertFalse(edits.hasChanges)
    }
}
