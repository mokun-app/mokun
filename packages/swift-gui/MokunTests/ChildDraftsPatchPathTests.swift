import XCTest
@testable import Mokun

@MainActor
final class ChildDraftsPatchPathTests: XCTestCase {
    /// A sub-agent's page draft arrives as a `messagesDelta` upsert, never as a
    /// full state frame: `childDrafts` must follow the patch.
    func testChildDraftsFollowAMessagesDeltaPatch() throws {
        let api = MokunAPIService.shared
        let rows = PerfShape.manyRows120x600KB.messages(prefix: "drafts", seed: 3)
        let state = try PerfFixtures.stateJSON(sessionId: "drafts_a", messages: rows)
        api.currentState = try JSONDecoder()
            .decode(PerfStateEnvelope.self, from: Data(PerfFixtures.envelope("state", state).utf8)).data
        defer { api.currentState = nil }
        XCTAssertTrue(api.childDrafts.isEmpty)

        let step: [String: Any] = [
            "id": "st1", "toolName": "workspace_write", "title": "Write page", "icon": "write",
            "phase": "running", "startedAt": 1_700_000_100.0,
            "designDraft": ["ref": "pages/home.html", "revision": 2, "startedAt": 1_700_000_100.0, "visible": true, "chars": 640] as [String: Any]
        ]
        let run: [String: Any] = [
            "agentId": "ag1", "name": "Pages", "agentType": "general", "title": "Pages", "brief": "Draft pages",
            "status": "running", "startedAt": 1_700_000_090.0, "steps": [step]
        ]
        let patch: [String: Any] = ["messagesDelta": ["upsert": [
            PerfFixtures.message(id: "sub1", order: 9_000, role: "system", text: "sub-agent", extra: ["subAgentRun": run])
        ]]]
        api.applyPatchInPlace(AgentStatePatchPlane.predecoded(patch))

        XCTAssertEqual(api.childDrafts.map(\.ref), ["pages/home.html"])
    }
}
