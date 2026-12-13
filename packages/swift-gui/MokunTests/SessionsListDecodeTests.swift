import XCTest
@testable import Mokun

@MainActor
final class SessionsListDecodeTests: XCTestCase {
    func testDecodesSessionsResultWithoutAnyCodableEnvelope() async throws {
        let json = """
        {
          "id": "req-1",
          "result": {
            "sessions": [
              {
                "id": "chat-a",
                "title": "Alpha notes",
                "updatedAt": 1000,
                "messageCount": 3,
                "projectName": "Alpha",
                "workspaceRoot": "/tmp/alpha",
                "gitBranch": null,
                "worktreePath": null,
                "archivedAt": null,
                "pinnedAt": null
              }
            ]
          }
        }
        """
        let sessions = try await MokunAPIService.shared.decodeSessionsResult(Data(json.utf8))
        XCTAssertEqual(sessions.count, 1)
        XCTAssertEqual(sessions.first?.id, "chat-a")
        XCTAssertEqual(sessions.first?.title, "Alpha notes")
        XCTAssertEqual(sessions.first?.messageCount, 3)
        XCTAssertEqual(sessions.first?.projectName, "Alpha")
    }

    func testMissingResultYieldsEmptyList() async throws {
        let sessions = try await MokunAPIService.shared.decodeSessionsResult(Data("{\"id\":\"req-2\"}".utf8))
        XCTAssertTrue(sessions.isEmpty)
    }

    func testErrorEnvelopeThrows() async {
        let json = #"{"id":"req-3","error":{"code":500,"message":"boom"}}"#
        do {
            _ = try await MokunAPIService.shared.decodeSessionsResult(Data(json.utf8))
            XCTFail("expected the error envelope to throw")
        } catch {
            // expected
        }
    }
}
