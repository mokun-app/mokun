import XCTest

@testable import Mokun

/// The inspector's length fields, the element a script builds, and what a filed or queued comment says.
@MainActor
final class DesignInspectorFieldTests: XCTestCase {
    func testComputedLengthsShowAtMostOneDecimal() {
        XCTAssertEqual(DesignLengthInput.display("12.296875px"), "12.3px")
        XCTAssertEqual(DesignLengthInput.display("1.499083px 8px"), "1.5px 8px")
        XCTAssertEqual(DesignLengthInput.display("44px", bare: true), "44")
        XCTAssertEqual(DesignLengthInput.display("var(--gap)"), "var(--gap)")
    }

    func testABareNumberMeansTheShownUnit() {
        XCTAssertEqual(DesignLengthInput.css("8", current: "20px", property: "border-radius"), "8px")
        XCTAssertEqual(DesignLengthInput.css("2", current: "1.5em", property: "padding"), "2em")
        XCTAssertEqual(DesignLengthInput.css("8 16", current: "4px", property: "padding"), "8px 16px")
        XCTAssertEqual(DesignLengthInput.css("44", current: "37px", property: "font-size"), "44px")
        XCTAssertEqual(DesignLengthInput.css("-4", current: "0px", property: "margin"), "-4px")
        XCTAssertEqual(DesignLengthInput.css("auto", current: "0px", property: "margin"), "auto")
        XCTAssertEqual(DesignLengthInput.css("1,5rem", current: "4px", property: "gap"), "1.5rem")
    }

    func testAPartNobodyTouchedKeepsItsExactValue() {
        XCTAssertEqual(DesignLengthInput.css("12.3px 20px", current: "12.296875px 8px", property: "padding"), "12.296875px 20px")
    }

    func testAnythingElseIsRefused() {
        for typed in ["eight", "8pc", "-4", "1 2 3 4 5", "8;color:red", ""] {
            XCTAssertNil(DesignLengthInput.css(typed, current: "4px", property: "padding"), typed)
        }
        XCTAssertNil(DesignLengthInput.css("4000", current: "16px", property: "font-size"))
        XCTAssertNil(DesignLengthInput.css("8 8", current: "16px", property: "font-size"))
    }

    func testAScriptBuiltElementOffersNoGripsOnlyTheSentence() {
        let target = DesignEditTarget(
            anchor: DesignPinAnchor(
                selector: "#list > li", label: "li", rect: DesignPreviewRect(x: 0, y: 0, width: 10, height: 10),
                viewportWidth: 800, viewportHeight: 600),
            text: "Harbour", style: [:])
        XCTAssertEqual(
            DesignSelectionBarContent.of(picked: target, collectedCount: 0, isTyping: false, unreachable: true),
            .element(grips: [], hint: .builtByScript))
    }

    func testARefusalAtSelectionMarksTheElementAndOtherFailuresDoNot() async {
        let page = DesignActionTarget(sessionId: "s1", ref: "artifacts/a.html")
        let target = DesignEditTarget(
            anchor: DesignPinAnchor(
                selector: "#list > li", label: "li", rect: DesignPreviewRect(x: 0, y: 0, width: 10, height: 10),
                viewportWidth: 800, viewportHeight: 600),
            text: nil, style: ["display": "list-item"])
        for (code, marked) in [("edit_target_missing", true), ("page_not_found", false)] {
            let client = DesignClientFake()
            client.previewRefusal = DesignFailure(["code": code, "error": code], fallback: "")
            let reach = DesignElementReach()
            var refused = false
            reach.check(target, page: page, client: client) { refused = true }
            for _ in 0..<50 where !refused { await Task.yield() }
            XCTAssertEqual(refused, marked, code)
            XCTAssertEqual(reach.isUnreachable("#list > li"), marked, code)
        }
    }

    func testAQueuedOrWorkingNoteSaysWhich() throws {
        let pin = DesignPin(
            id: "c1",
            anchor: try XCTUnwrap(DesignPinAnchor.decode(["selector": "h1"])),
            text: "shorter", author: "user", resolved: false, sentAt: "2030-01-01T00:00:00Z", detached: false)
        XCTAssertEqual(DesignPinStatus(pin, queued: true), .queued)
        XCTAssertEqual(DesignPinStatus(pin, working: true), .working)
        XCTAssertNotEqual(DesignPinStatus.queued.label, DesignPinStatus.working.label)
        XCTAssertTrue(DesignPins.decode(["comments": [], "queued": true]).queued)
    }
}
