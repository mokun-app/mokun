import XCTest
@testable import Mokun

final class McpSignInStatusTests: XCTestCase {
    private func decode(_ extra: String) throws -> McpServerInfo {
        let json = #"{"servers":[{"name":"notes","transport":"streamable-http","enabled":true\#(extra)}]}"#
        return try XCTUnwrap(McpServerInfo.decodeList(fromIpcResult: try XCTUnwrap(
            JSONSerialization.jsonObject(with: Data(json.utf8)) as? [String: Any])).first)
    }

    func testRowStatusFollowsTheRuntimesSignInFacts() throws {
        XCTAssertNil(try decode("").signInStatus, "an older runtime sends no fact")
        XCTAssertNil(try decode(#","needsSignIn":false"#).signInStatus)
        XCTAssertEqual(try decode(#","needsSignIn":true,"signInReason":"token_rejected""#).signInStatus, "Needs sign-in")
        XCTAssertEqual(try decode(#","needsSignIn":true"#).signInStatus, "Needs sign-in")
        XCTAssertEqual(try decode(#","needsSignIn":true,"signInReason":"key_store_locked""#).signInStatus, "Saved sign-in unavailable")
    }

    func testConnectFailureIsShownOnlyForAnEnabledServerThatNeverConnected() throws {
        let reason = "spawn notes-demo ENOENT"
        let failed = try decode(#","connected":false,"connectError":"spawn notes-demo ENOENT""#)
        XCTAssertEqual(failed.connectError, reason)
        XCTAssertTrue(failed.needsReconnect)
        XCTAssertEqual(failed.connectFailure, reason)

        XCTAssertNil(try decode("").connectError, "an older runtime sends no reason")
        XCTAssertNil(try decode(#","connected":false"#).connectFailure)
        XCTAssertNil(try decode(#","connected":true,"connectError":"stale""#).connectFailure)
        XCTAssertNil(try decode(#","connected":false,"needsSignIn":true,"connectError":"x""#).connectFailure)
        XCTAssertFalse(try decode(#","connected":false,"needsSignIn":true"#).needsReconnect)
    }
}
