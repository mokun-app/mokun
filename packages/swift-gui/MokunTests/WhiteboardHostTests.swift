import JavaScriptCore
import WebKit
import XCTest
@testable import Mokun

/// The Mac side of the shared whiteboard editor is only a host: request
/// decoding, the reply script, reload interception, and menu filtering.
@MainActor
final class WhiteboardHostTests: XCTestCase {
    func testDecodesPageRequests() throws {
        let request = try XCTUnwrap(WhiteboardHostRequest(body: #"{"id":"r7","type":"save","spec":{"title":"Retro"},"baseRevision":"abc"}"#))
        XCTAssertEqual(request.id, "r7")
        XCTAssertEqual(request.type, "save")
        XCTAssertEqual((request.payload["spec"] as? [String: Any])?["title"] as? String, "Retro")
        XCTAssertEqual(request.payload["baseRevision"] as? String, "abc")
        XCTAssertNil(WhiteboardHostRequest(body: "not json"))
        XCTAssertNil(WhiteboardHostRequest(body: #"{"id":"x"}"#), "a request needs a type")
    }

    func testReplyScriptIsValidJavaScript() throws {
        let script = try XCTUnwrap(WhiteboardHostPolicy.replyScript(
            id: "r\"1</script>",
            result: ["success": true, "spec": ["title": "A \"quoted\" \u{2028} title"]]
        ))
        let context = try XCTUnwrap(JSContext())
        var received: [String] = []
        let capture: @convention(block) (String, JSValue) -> Void = { id, value in
            received.append(id)
            received.append(value.forProperty("spec").forProperty("title").toString())
        }
        context.setObject(capture, forKeyedSubscript: "mokunWhiteboardHostReply" as NSString)
        context.evaluateScript("var window = this;")
        context.evaluateScript(script)
        XCTAssertEqual(received, ["r\"1</script>", "A \"quoted\" \u{2028} title"])
    }

    func testOnlyRequestsThatLeaveTheBoardNeedAClick() {
        XCTAssertTrue(WhiteboardHostPolicy.needsUserGesture("sendToChat"))
        XCTAssertTrue(WhiteboardHostPolicy.needsUserGesture("openExternal"))
        XCTAssertFalse(WhiteboardHostPolicy.needsUserGesture("save"))
        XCTAssertFalse(WhiteboardHostPolicy.needsUserGesture("load"))
    }

    func testReloadOfTheBoardIsIntercepted() {
        XCTAssertTrue(WhiteboardHostPolicy.interceptsReload(navigationType: .reload, hasBoard: true))
        XCTAssertFalse(WhiteboardHostPolicy.interceptsReload(navigationType: .other, hasBoard: true))
        XCTAssertFalse(WhiteboardHostPolicy.interceptsReload(navigationType: .reload, hasBoard: false))
    }

    func testNavigationMenuItemsAreFiltered() {
        XCTAssertTrue(WhiteboardHostPolicy.isNavigationItem("WKMenuItemIdentifierReload"))
        XCTAssertTrue(WhiteboardHostPolicy.isNavigationItem("WKMenuItemIdentifierOpenLinkInNewWindow"))
        XCTAssertFalse(WhiteboardHostPolicy.isNavigationItem("WKMenuItemIdentifierCopy"))
        XCTAssertFalse(WhiteboardHostPolicy.isNavigationItem(nil))
    }

    func testThemeScriptOnlyAcceptsHexAccents() {
        XCTAssertEqual(WhiteboardHostPolicy.themeScript(accent: "#12ab34"), ##"window.mokunWhiteboardTheme = { accent: "#12ab34" };"##)
        XCTAssertTrue(WhiteboardHostPolicy.themeScript(accent: "red\";alert(1)//").contains("#c27a36"))
        XCTAssertEqual(
            WhiteboardHostPolicy.labelsScript(hidePage: "Auf dem Board \"ausblenden\""),
            ##"window.mokunWhiteboardLabels = { hidePage: "Auf dem Board \"ausblenden\"" };"##
        )
    }

    func testPageRequestsOfADesignBoardAreDecodedAndAnsweredWithAUrl() throws {
        let ask = try XCTUnwrap(WhiteboardHostRequest(body: #"{"id":"r2","type":"pageThumbnail","page":"chat-1/artifacts/a/home.html","device":"phone"}"#))
        XCTAssertEqual(ask.type, "pageThumbnail")
        XCTAssertEqual(ask.payload["page"] as? String, "chat-1/artifacts/a/home.html")
        XCTAssertEqual(ask.payload["device"] as? String, "phone")
        let focus = try XCTUnwrap(WhiteboardHostRequest(body: #"{"id":"","type":"focusPage","page":"chat-1/artifacts/a/home.html","rect":{"x":10,"y":20.5,"width":300,"height":200}}"#))
        XCTAssertNil(focus.payload["device"], "a page element without a preset has no device")
        XCTAssertEqual(WhiteboardHostPolicy.tileRect(focus.payload["rect"]), CGRect(x: 10, y: 20.5, width: 300, height: 200))
        XCTAssertNil(WhiteboardHostPolicy.tileRect(["x": 1, "y": 2, "width": 0, "height": 5]), "an empty tile is no tile")
        XCTAssertNil(WhiteboardHostPolicy.tileRect("10,20"))

        let reply = WhiteboardHostPolicy.pictureReply(url: "data:image/jpeg;base64,QUJD")
        XCTAssertEqual(reply["success"] as? Bool, true)
        XCTAssertEqual(reply["url"] as? String, "data:image/jpeg;base64,QUJD")
        XCTAssertEqual(WhiteboardHostPolicy.pictureReply(url: nil)["success"] as? Bool, false)
        XCTAssertNil(WhiteboardHostPolicy.pictureReply(url: nil)["url"])
        XCTAssertNotNil(WhiteboardHostPolicy.replyScript(id: "r2", result: reply), "the reply travels as JSON")
    }

    func testTheFlushScriptCallsTheEditorsHookOnlyWhenItIsThere() throws {
        let context = try XCTUnwrap(JSContext())
        context.evaluateScript("var window = this; var calls = 0;")
        let run = "(async function () { \(WhiteboardHostPolicy.flushScript) })()"
        context.evaluateScript(run)
        XCTAssertNil(context.exception, "an editor without the hook ignores it")
        context.evaluateScript("window.mokunWhiteboardHostFlush = async function () { calls += 1; };")
        context.evaluateScript(run)
        XCTAssertEqual(context.evaluateScript("calls")?.toInt32(), 1)
    }

    func testThePagesChangedScriptCallsTheEditorsHookOnlyWhenItIsThere() throws {
        let context = try XCTUnwrap(JSContext())
        context.evaluateScript("var window = this; var calls = 0;")
        context.evaluateScript(WhiteboardHostPolicy.pagesChangedScript)
        XCTAssertEqual(context.evaluateScript("calls")?.toInt32(), 0, "an editor without the hook ignores it")
        context.evaluateScript("window.mokunWhiteboardHostPagesChanged = function () { calls += 1; };")
        context.evaluateScript(WhiteboardHostPolicy.pagesChangedScript)
        XCTAssertEqual(context.evaluateScript("calls")?.toInt32(), 1)
    }
}
