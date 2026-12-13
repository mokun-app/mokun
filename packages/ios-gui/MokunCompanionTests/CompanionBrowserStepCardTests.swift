import XCTest
@testable import MokunCompanion

/// The browser step card on the rail, the chat-link decision and the dev-task notice.
final class CompanionBrowserStepCardTests: XCTestCase {
    private func steps(_ json: String) throws -> [TurnStepSnapshot] {
        try JSONDecoder().decode([TurnStepSnapshot].self, from: Data(json.utf8))
    }

    private let stretch = """
    [{"id":"s1","kind":"tool","phase":"completed","title":"Browser","summary":"","icon":"browser",
      "browser":{"url":"http://localhost:5173/","tabId":"t1","card":{
        "stepIds":["s1","s2"],"phase":"completed","count":2,"host":"localhost:5173",
        "title":"Browser · localhost:5173 · 2 steps",
        "steps":[{"stepId":"s1","label":"Opened page","phase":"completed"},
                 {"stepId":"s2","label":"Clicked Save","phase":"completed"}],
        "show":{"url":"http://localhost:5173/","tabId":"t1"}}}},
     {"id":"s2","kind":"tool","phase":"completed","title":"Browser","summary":"","icon":"browser",
      "browser":{"foldedInto":"s1"}},
     {"id":"s3","kind":"tool","phase":"running","title":"Browser","summary":"","icon":"browser",
      "browser":{"foldedInto":"s1"}}]
    """

    func testCardAndFoldMarkDecode() throws {
        let decoded = try steps(stretch)
        let card = try XCTUnwrap(decoded[0].browser?.card)
        XCTAssertEqual(card.count, 2)
        XCTAssertEqual(card.steps.map(\.label), ["Opened page", "Clicked Save"])
        XCTAssertEqual(card.show, BrowserPaneTarget(url: "http://localhost:5173/", tabId: "t1"))
        XCTAssertEqual(decoded[1].browser?.foldedInto, "s1")
        XCTAssertNil(decoded[1].browser?.card)
    }

    func testReshapedBrowserFactsReadAsAbsentNotAsADroppedStep() throws {
        let decoded = try steps("""
        [{"id":"s1","kind":"tool","phase":"completed","title":"Browser","summary":"","icon":"browser",
          "browser":{"url":"http://localhost/","card":{"count":"many"}}}]
        """)
        XCTAssertEqual(decoded.count, 1)
        XCTAssertEqual(decoded[0].browser?.url, "http://localhost/")
        XCTAssertNil(decoded[0].browser?.card)
    }

    func testFoldedStepsAreSkippedExceptWhileRunning() throws {
        let kept = droppingFoldedBrowserSteps(try steps(stretch))
        XCTAssertEqual(kept.map(\.id), ["s1", "s3"])
        let projected = railProjectionSteps(in: try steps(stretch), live: false)
        XCTAssertEqual(projected.map(\.id), ["s1"])
    }

    func testLinkOnDevOriginOpensInPane() throws {
        let url = try XCTUnwrap(URL(string: "http://localhost:5173/app"))
        XCTAssertEqual(ChatLinkRoute.decide(url: url, isDevOrigin: true), .openInPane("http://localhost:5173/app"))
        XCTAssertEqual(ChatLinkRoute.decide(url: url, isDevOrigin: false), .system)
    }

    func testOnlyWebLinksCanOpenInPane() throws {
        let file = try XCTUnwrap(URL(string: "file:///tmp/a.html"))
        let mail = try XCTUnwrap(URL(string: "mailto:a@example.test"))
        XCTAssertEqual(ChatLinkRoute.decide(url: file, isDevOrigin: true), .system)
        XCTAssertFalse(ChatLinkRoute.isWebLink(mail))
        XCTAssertTrue(ChatLinkRoute.isWebLink(try XCTUnwrap(URL(string: "https://example.test/"))))
    }

    func testDevOriginAnswerParsing() {
        XCTAssertTrue(parseDevOriginAnswer(Data(#"{"result":{"success":true,"origins":[],"isDevOrigin":true}}"#.utf8)))
        XCTAssertFalse(parseDevOriginAnswer(Data(#"{"result":{"success":true,"origins":[]}}"#.utf8)))
        XCTAssertFalse(parseDevOriginAnswer(Data(#"{"result":{"success":false,"isDevOrigin":true}}"#.utf8)))
        XCTAssertFalse(parseDevOriginAnswer(Data("nope".utf8)))
    }

    func testRequestNavigation() {
        XCTAssertEqual(BrowserPaneRequest.show(.init(url: "http://x/", tabId: "t2")).navigation?["tabId"] as? String, "t2")
        XCTAssertNil(BrowserPaneRequest.show(.init(url: "http://x/")).navigation)
        XCTAssertEqual(BrowserPaneRequest.navigate("http://x/").navigation?["url"] as? String, "http://x/")
    }

    func testLoadErrorCarriesTheDevTask() throws {
        let head = """
        {"frame":null,"state":{"url":"http://localhost:5173/","title":"","loading":false,
        "canGoBack":false,"canGoForward":false,"tabs":[],
        "loadError":{"url":"http://localhost:5173/","message":"refused","task":{
          "taskId":"k1","command":"npm run dev","status":"exited","exitCode":1,"log":["error: port in use","exit"]}}}}
        """
        var data = Data()
        var length = UInt32(Data(head.utf8).count).bigEndian
        data.append(Data(bytes: &length, count: 4))
        data.append(Data(head.utf8))
        let state = try XCTUnwrap(BrowserPaneFrameRead.decode(body: data)?.state)
        let task = try XCTUnwrap(state.loadError?.task)
        XCTAssertEqual(task.command, "npm run dev")
        XCTAssertFalse(task.running)
        XCTAssertEqual(task.exitCode, 1)
        XCTAssertEqual(task.log.last, "exit")
        XCTAssertEqual(BrowserPaneLoadTaskView(task: task).status, "Exit code 1")
    }

    func testReshapedTaskKeepsTheLoadError() throws {
        let error = try JSONDecoder().decode(
            BrowserPaneState.LoadError.self,
            from: Data(#"{"url":"u","message":"m","task":{"taskId":5}}"#.utf8))
        XCTAssertEqual(error.message, "m")
        XCTAssertNil(error.task)
    }
}
