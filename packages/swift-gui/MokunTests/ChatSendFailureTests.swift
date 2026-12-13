import XCTest
@testable import Mokun

final class ChatSendFailureTests: XCTestCase {
    func testTransportTimeoutAndDroppedConnectionLeaveTheOutcomeUnknown() {
        XCTAssertEqual(ChatSendFailure.classify(URLError(.timedOut)), .outcomeUnknown)
        XCTAssertEqual(ChatSendFailure.classify(URLError(.networkConnectionLost)), .outcomeUnknown)
    }

    func testRuntimeDeadlineAnswerLeavesTheOutcomeUnknown() throws {
        let error = try XCTUnwrap(APIError.fromHTTP(status: 504, body: Data(#"{"error":"deadline"}"#.utf8)))
        XCTAssertEqual(ChatSendFailure.classify(error), .outcomeUnknown)
    }

    func testDeadlineWordingInAPlainServerErrorIsNotAnOutcome() {
        let error = APIError.serverError("it may still complete (outcome unknown)")
        XCTAssertEqual(ChatSendFailure.classify(error), .rejected)
    }

    func testDefiniteRefusalsAreRejected() {
        XCTAssertEqual(ChatSendFailure.classify(URLError(.cannotConnectToHost)), .rejected)
        XCTAssertEqual(ChatSendFailure.classify(APIError.serverError("attachment limit reached")), .rejected)
        XCTAssertEqual(ChatSendFailure.classify(APIError.unauthorized("bad token")), .rejected)
    }
}
