import XCTest
@testable import Mokun

/// What the selection bar holds per pick, the picked element as the chat's provisional context, the
/// page agent's `pageKey`, and the typing that arms itself again.
@MainActor
final class DesignChatReferenceTests: XCTestCase {
    private let anchorJSON: [String: Any] = [
        "selector": "#cta", "label": "button · Go",
        "rect": ["x": 1, "y": 2, "width": 3, "height": 4], "viewport": ["width": 800, "height": 600],
    ]

    private func target(text: String?) throws -> DesignEditTarget {
        DesignEditTarget(anchor: try XCTUnwrap(DesignPinAnchor.decode(anchorJSON)), text: text, style: [:])
    }

    private func pick() throws -> DesignPreviewPick {
        try XCTUnwrap(DesignPreviewAgentFixture.pick(purpose: "edit"))
    }

    // MARK: Bar contents

    func testTheBarsGripsFollowTheKindOfTheElement() throws {
        let text = DesignSelectionBarContent.of(picked: try target(text: "Go"), collectedCount: 0, isTyping: false)
        XCTAssertEqual(text, .element(grips: [.size, .weight, .color, .alignment], hint: .editText))
        let box = DesignSelectionBarContent.of(picked: try target(text: nil), collectedCount: 0, isTyping: false)
        XCTAssertEqual(box, .element(grips: [.background, .radius, .padding], hint: nil))
    }

    func testTheEditHintHidesWhileTypingAndSeveralElementsReplaceTheElementBar() throws {
        let typing = DesignSelectionBarContent.of(picked: try target(text: "Go"), collectedCount: 0, isTyping: true)
        XCTAssertEqual(typing, .element(grips: [.size, .weight, .color, .alignment], hint: nil))
        let several = DesignSelectionBarContent.of(picked: nil, collectedCount: 3, isTyping: false)
        XCTAssertEqual(several, .collection(count: 3))
        XCTAssertNil(DesignSelectionBarContent.of(picked: nil, collectedCount: 0, isTyping: false), "no pick, no bar")
    }

    func testTheBarsCollectionSitsAlongTheBottomWhenTheAgentReportsNoBox() {
        let origin = DesignSelectionBarPlacement.bottom(bar: CGSize(width: 300, height: 40), bounds: CGSize(width: 1000, height: 800))
        XCTAssertEqual(origin.x, 350)
        XCTAssertEqual(origin.y, 800 - 40 - DesignSelectionBarPlacement.gap * 2)
    }

    // MARK: The chat's provisional reference

    func testThePickIsTheChatsContextAndANewPickReplacesIt() throws {
        let select = DesignSelectStore()
        select.preview = DesignPreviewHost()
        XCTAssertNil(select.chatReference)
        select.take(try pick())
        XCTAssertEqual(select.chatReference?.selector, "#cta")
        select.close()
        XCTAssertNil(select.chatReference, "it disappears when the pick ends")
        select.start()
        select.collect(try pick())
        XCTAssertNotNil(select.chatReference, "a collection is context too")
    }

    func testARemovedChipStaysAwayForThatPickOnly() throws {
        let select = DesignSelectStore()
        select.preview = DesignPreviewHost()
        select.take(try pick())
        select.dismissChatReference()
        XCTAssertNil(select.chatReference)
        select.take(try pick())
        XCTAssertNil(select.chatReference, "the same pick again stays dismissed")
        select.close()
        select.take(try pick())
        XCTAssertNotNil(select.chatReference, "a later pick starts with its chip")
    }

    func testOnlyEditModeCarriesTheReference() throws {
        let select = DesignSelectStore()
        select.preview = DesignPreviewHost()
        select.take(try pick())
        select.setArmed(true)
        select.setPageMode(.operate)
        XCTAssertNil(select.chatReference, "a mode change ends the pick, and Operate has no reference")
    }

    func testTheChipNamesTheElementAndHowManyCameWithIt() throws {
        let page = DesignPreviewPage(sessionId: "s1", ref: "artifacts/a/index.html", absolutePath: "/p/a", title: "Home", modifiedAt: 1)
        let reference = DesignChatReference(pick: try pick(), page: page, sessionId: "s1")
        XCTAssertEqual(reference.chip.selector, "#cta")
        XCTAssertEqual(reference.chip.tag, "button")
        XCTAssertEqual(reference.chip.url, "artifacts/a/index.html")
    }

    func testOnlyTheComposerOfThePagesChatShowsTheChip() throws {
        let store = DesignTabStore(defaults: DesignTestDefaults())
        store.open("site")
        let page = DesignPreviewPage(sessionId: "s2", ref: "artifacts/a/a.html", absolutePath: "/p/a.html", title: nil, modifiedAt: 10)
        store.units = [DesignPreviewUnit(sessionId: "s2", unit: "artifacts/a", modifiedAt: 10, pages: [page], exports: nil)]
        store.selectedPageId = page.id
        store.select.take(try pick())
        XCTAssertEqual(store.chatReference(forChat: "s2")?.sessionId, "s2")
        XCTAssertNil(store.chatReference(forChat: "s1"), "another chat's composer shows nothing")
        XCTAssertNil(store.chatReference(forChat: nil))
    }

    // MARK: pageKey

    func testPageKeyDecodesTheContractsExampleAndNamesAPageMode() throws {
        let messages = try DesignPreviewAgentFixture.load()["agentToHost"] as? [[String: Any]] ?? []
        let examples = messages.filter { $0["type"] as? String == "pageKey" }
        XCTAssertFalse(examples.isEmpty)
        for example in examples {
            guard case .pageKey(let letter) = DesignPreviewAgentMessage.decode(example) else { return XCTFail("pageKey") }
            XCTAssertEqual(DesignPageMode.pressed(letter, hasModifiers: false), .edit)
        }
        XCTAssertNil(DesignPreviewAgentMessage.decode(["type": "pageKey", "key": "vv"]))
        XCTAssertNil(DesignPreviewAgentMessage.decode(["type": "pageKey", "key": "V"]))
    }

    func testAPageKeyRoutesThroughThePageModeAndUnknownLettersDoNothing() {
        let host = DesignPreviewHost()
        var modes: [DesignPageMode] = []
        host.onPageMode = { modes.append($0) }
        host.pageKey("c")
        host.pageKey("b")
        host.pageKey("x")
        XCTAssertEqual(modes, [.comment, .operate])

        let select = DesignSelectStore()
        select.preview = host
        host.onPageMode = { select.setPageMode($0) }
        host.pageKey("c")
        XCTAssertEqual(select.pageMode, .comment)
    }

    // MARK: Typing arms itself again

    func testEnterOrTabEndingTheTypingArmsTheStillPickedElementAgain() async throws {
        let transport = KeyTransport()
        let host = DesignPreviewHost()
        host.transport = transport
        host.show(DesignPreviewTarget(sessionId: "s1", ref: "artifacts/a/index.html", version: nil, modifiedAt: 1, runtimeInstance: "r1"))
        host.receive(.ready(url: "", title: "A", scroll: .zero, viewport: .zero))
        let edits = DesignEditStore()
        edits.preview = host
        edits.begin(try target(text: "Go"))
        XCTAssertEqual(host.textEditing?.selector, "#cta", "a pick arms its text element")
        XCTAssertFalse(edits.isTyping)
        edits.adoptInlineText(selector: "#cta", text: "Go now")
        XCTAssertTrue(edits.isTyping)

        host.onTextDone = { }
        host.receive(.textDone(selector: "#cta"))
        XCTAssertNil(host.textEditing, "the host ends the typing")
        transport.sent = []
        await edits.finishTyping()
        XCTAssertFalse(edits.isTyping)
        XCTAssertEqual(host.textEditing?.text, "Go now", "armed again with what was typed")
        let armed = transport.sent.filter { $0["type"] as? String == "setTextEditing" }
        XCTAssertEqual(armed.last?["selector"] as? String, "#cta")
    }
}

@MainActor
private final class KeyTransport: DesignPreviewTransport {
    var sent: [[String: Any]] = []

    func deliver(_ message: [String: Any]) { sent.append(message) }
}
