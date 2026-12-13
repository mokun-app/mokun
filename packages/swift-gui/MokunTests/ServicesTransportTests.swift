import XCTest
@testable import Mokun

final class ServicesTransportTests: XCTestCase {
    func testRejectedAuthDecodesTheRuntimeErrorEnvelope() {
        let body = Data(#"{"error":"Unauthorized"}"#.utf8)
        XCTAssertEqual(APIError.fromHTTP(status: 401, body: body), .unauthorized("Unauthorized"))
        let locked = Data(#"{"error":"Too many failed auth attempts"}"#.utf8)
        XCTAssertEqual(APIError.fromHTTP(status: 429, body: locked), .rateLimited("Too many failed auth attempts"))
    }

    func testInternalErrorKeepsTheStatusAndMessage() {
        let body = Data(#"{"error":"Internal error"}"#.utf8)
        XCTAssertEqual(APIError.fromHTTP(status: 500, body: body), .httpStatus(500, "Internal error"))
        XCTAssertEqual(
            APIError.fromHTTP(status: 502, body: Data("<html>".utf8)),
            .httpStatus(502, HTTPURLResponse.localizedString(forStatusCode: 502))
        )
    }

    func testADeadlineAnswerIsAnOutcomeUnknownNotAFailure() {
        let body = Data(#"{"id":"1","error":{"code":504,"message":"sendMessage exceeded its server deadline"}}"#.utf8)
        let error = APIError.fromHTTP(status: 504, body: body)
        XCTAssertTrue(error.map(APIError.isOutcomeUnknown) ?? false)
        XCTAssertTrue(APIError.isOutcomeUnknown(URLError(.timedOut)))
        XCTAssertFalse(APIError.isOutcomeUnknown(URLError(.cannotFindHost)))
        XCTAssertFalse(APIError.isOutcomeUnknown(APIError.serverError("no")))
    }

    func testAResendOfAnUnansweredSendReusesItsClientMessageId() {
        var ledger = UnknownSendLedger()
        let first = ledger.id(for: "hello", session: "s1")
        ledger.remember(id: first, text: "hello", session: "s1")
        XCTAssertEqual(ledger.id(for: "hello", session: "s1"), first)
        XCTAssertNotEqual(ledger.id(for: "hello again", session: "s1"), first)
        XCTAssertNotEqual(ledger.id(for: "hello", session: "s2"), first)
        ledger.settle(session: "s1")
        XCTAssertNotEqual(ledger.id(for: "hello", session: "s1"), first)
    }

    func testActionFailureEnvelopeStaysAServerError() {
        let body = Data(#"{"id":"1","error":{"code":413,"message":"Payload too large"}}"#.utf8)
        XCTAssertEqual(APIError.fromHTTP(status: 413, body: body), .serverError("Payload too large"))
    }

    func testSuccessStatusIsNotAnError() {
        XCTAssertNil(APIError.fromHTTP(status: 200, body: Data("{}".utf8)))
    }

    func testSendWithoutAResultObjectFails() {
        XCTAssertFalse(MokunAPIService.SendMessageResult.parse(nil).success)
        XCTAssertFalse(MokunAPIService.SendMessageResult.parse("ok").success)
        XCTAssertTrue(MokunAPIService.SendMessageResult.parse(["success": true, "queued": true]).queued)
    }
}
