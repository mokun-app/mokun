import XCTest
@testable import MokunCompanion

/// The frame long poll body and the prompt shapes the pane view reads.
final class CompanionBrowserPaneDecodeTests: XCTestCase {
    private func body(head: String, image: [UInt8] = []) -> Data {
        let json = Data(head.utf8)
        var length = UInt32(json.count).bigEndian
        var data = Data(bytes: &length, count: 4)
        data.append(json)
        data.append(contentsOf: image)
        return data
    }

    func testStateWithoutFrameDecodesPromptsAndStatus() throws {
        let head = """
        {"frame":null,"state":{"url":"https://example.test/","title":"Example","loading":true,
        "canGoBack":true,"canGoForward":false,"viewport":{"width":390,"height":600},
        "tabs":[{"id":"t1","active":true,"crashed":true,"title":"","url":""}],
        "agentActing":true,"lastAction":{"actor":"agent","label":"Click Buy","at":1},
        "loadError":{"url":"x","message":"unreachable"},
        "prompt":{"id":"prompt-1","site":"example.test","kind":"auth","realm":"Staging"}}}
        """
        let read = try XCTUnwrap(BrowserPaneFrameRead.decode(body: body(head: head)))
        XCTAssertNil(read.frame)
        let state = try XCTUnwrap(read.state)
        XCTAssertTrue(state.loading && state.agentActing && state.activeTabCrashed)
        XCTAssertEqual(state.lastAction?.label, "Click Buy")
        XCTAssertEqual(state.loadError?.message, "unreachable")
        XCTAssertEqual(state.prompt?.kind, .auth(realm: "Staging"))
    }

    func testCertificateWarningDecodesWhatTheWarningShows() throws {
        let head = """
        {"frame":null,"state":{"url":"https://router.example.test/","title":"","loading":false,
        "canGoBack":false,"canGoForward":false,"tabs":[],
        "certificate":{"url":"https://router.example.test/","host":"router.example.test","kind":"untrusted",
        "code":"ERR_CERT_AUTHORITY_INVALID","canProceed":true}}}
        """
        let state = try XCTUnwrap(BrowserPaneFrameRead.decode(body: body(head: head))?.state)
        let certificate = try XCTUnwrap(state.certificate)
        XCTAssertEqual(certificate.host, "router.example.test")
        XCTAssertEqual(certificate.kind, "untrusted")
        XCTAssertEqual(certificate.code, "ERR_CERT_AUTHORITY_INVALID")
        XCTAssertTrue(certificate.canProceed)
    }

    func testNoPageIsANullState() throws {
        let read = try XCTUnwrap(BrowserPaneFrameRead.decode(body: body(head: #"{"frame":null,"state":null}"#)))
        XCTAssertNil(read.state)
    }

    func testSelectAndFilePrompts() throws {
        let select = #"{"id":"p","site":"s","kind":"select","options":[{"label":"A","disabled":false}],"selected":0}"#
        let file = #"{"id":"q","site":"s","kind":"file","multiple":false}"#
        let decoder = JSONDecoder()
        XCTAssertEqual(
            try decoder.decode(BrowserPaneState.Prompt.self, from: Data(select.utf8)).kind,
            .select(options: [.init(label: "A", disabled: false)], selected: 0))
        XCTAssertEqual(try decoder.decode(BrowserPaneState.Prompt.self, from: Data(file.utf8)).kind, .macOnly(file: true))
    }

    func testTruncatedBodyIsRejected() {
        XCTAssertNil(BrowserPaneFrameRead.decode(body: Data([0, 0, 1, 0, 123])))
    }

    func testActionReplyReadsSuccessAndRefusals() {
        XCTAssertTrue(BrowserPaneActionResult.parse(Data(#"{"id":"1","result":{"success":true}}"#.utf8)).success)
        XCTAssertEqual(
            BrowserPaneActionResult.parse(Data(#"{"id":"1","result":{"success":false,"error":"nope"}}"#.utf8)).reason, "nope")
        XCTAssertEqual(
            BrowserPaneActionResult.parse(Data(#"{"id":"1","error":{"code":403,"message":"denied"}}"#.utf8)).reason, "denied")
    }
}

/// The diagnostics hint reads counts from the companion projection of `browserPaneDevtools`.
final class CompanionBrowserPaneDiagnosticsTests: XCTestCase {
    private func reply(_ result: String) -> Data { Data(#"{"result":\#(result)}"#.utf8) }

    func testCountsAndCursor() {
        let data = reply(#"""
        {"success":true,"tabId":"t1","cursor":"t1.4","console":{"counts":{"error":2,"warning":1,"info":0,"debug":0,"total":3}},
        "network":{"counts":{"total":9,"failed":1,"pending":0}}}
        """#)
        XCTAssertEqual(
            BrowserPaneDiagnostics.parse(data),
            .counts(BrowserPaneDiagnostics(errors: 2, failedRequests: 1), cursor: "t1.4"))
    }

    func testUnchangedKeepsCounts() {
        XCTAssertEqual(
            BrowserPaneDiagnostics.parse(reply(#"{"success":true,"unchanged":true,"tabId":"t1","cursor":"t1.4"}"#)),
            .unchanged)
    }

    func testMissingCountsReadAsZeroAndRefusalFails() {
        guard case .counts(let counts, _) = BrowserPaneDiagnostics.parse(reply(#"{"success":true}"#)) else {
            return XCTFail("expected counts")
        }
        XCTAssertTrue(counts.isEmpty)
        XCTAssertEqual(BrowserPaneDiagnostics.parse(reply(#"{"success":false,"error":"x"}"#)), .failed)
        XCTAssertEqual(BrowserPaneDiagnostics.parse(Data("nope".utf8)), .failed)
    }
}
