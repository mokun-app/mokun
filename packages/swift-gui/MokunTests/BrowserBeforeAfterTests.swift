import XCTest
@testable import Mokun

@MainActor
final class BrowserBeforeAfterTests: XCTestCase {
    private let png = BrowserFaviconTests.pixel.components(separatedBy: ",")[1]

    private func answer() -> [String: Any] {
        [
            "success": true, "appUrl": "http://localhost:5173/", "mockupPngBase64": png, "appPngBase64": png,
            "differences": [["subject": "button", "property": "backgroundColor", "mockup": "#111", "app": "#222"]],
            "beforeAt": 1_000_000.0, "device": "mobile",
        ]
    }

    func testTheAnswerIsTheCompareShapeWithWhenAndDevice() {
        guard case .compared(let compared, let at, let device) = BrowserBeforeAfterOutcome.decode(answer()) else {
            return XCTFail("expected a comparison")
        }
        XCTAssertEqual(compared.differences.count, 1)
        XCTAssertEqual(at, Date(timeIntervalSince1970: 1000))
        XCTAssertEqual(device, "mobile")
        XCTAssertTrue(compared.differences[0].beforeAfterLine.contains("before #111"))
        XCTAssertTrue(compared.differences[0].beforeAfterLine.contains("now #222"))
    }

    func testEachRefusalCodeHasItsOwnWords() {
        let codes = ["no_baseline", "no_page", "local_only", "compare_failed"]
        let words = codes.map {
            BrowserBeforeAfterOutcome.decode(["success": false, "code": $0, "error": "runtime text"])
        }
        var messages = Set<String>()
        for case .failed(let message) in words {
            XCTAssertNotEqual(message, "runtime text")
            messages.insert(message)
        }
        XCTAssertEqual(messages.count, 4)
        XCTAssertEqual(
            BrowserBeforeAfterOutcome.decode(["success": false, "code": "other", "error": "runtime text"]),
            .failed("runtime text"))
    }

    func testNoAnswerOrAMalformedOneFails() {
        guard case .failed = BrowserBeforeAfterOutcome.decode(nil) else { return XCTFail("nil must fail") }
        guard case .failed = BrowserBeforeAfterOutcome.decode(["success": true]) else { return XCTFail("partial must fail") }
    }

    func testTheModelEndsDoneOrFailed() async {
        final class Fake: BrowserBeforeAfterClient {
            let reply: Any?
            init(_ reply: Any?) { self.reply = reply }
            func browserPaneCompareBefore(sessionId: String?) async -> Any? { reply }
        }
        let model = BrowserBeforeAfterModel()
        await model.load(client: Fake(answer()), sessionId: "s")
        guard case .done = model.status else { return XCTFail("expected done") }
        await model.load(client: Fake(["success": false, "code": "no_page"]), sessionId: "s")
        guard case .failed = model.status else { return XCTFail("expected failed") }
        model.reset()
        XCTAssertEqual(model.status, .idle)
    }
}
