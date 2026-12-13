import XCTest
@testable import Mokun

/// Agent actions of the menu bar and notifications reach the chat runtime, and "Use template"
/// swaps the template's folder text for the picked folder.
@MainActor
final class ChatRuntimeAgentsTests: XCTestCase {
    private func client(_ answer: String = #"{"result":{"success":true,"sessionId":"s1"}}"#, record: @escaping (URLRequest) -> Void = { _ in }) -> ChatRuntimeAgents {
        ChatRuntimeAgents(port: 4321, token: "tok") { request in
            record(request)
            return Data(answer.utf8)
        }
    }

    private func body(_ request: URLRequest) throws -> [String: Any] {
        try XCTUnwrap(JSONSerialization.jsonObject(with: try XCTUnwrap(request.httpBody)) as? [String: Any])
    }

    func testAnAnswerIsPostedToTheChatRuntimeWithItsSession() async throws {
        var seen: URLRequest?
        let api = client { seen = $0 }
        try await api.answerAgentPermission(sessionId: "run-7", askId: "ask-1", allowed: true)
        let request = try XCTUnwrap(seen)
        XCTAssertEqual(request.url?.absoluteString, "http://127.0.0.1:4321/api/action")
        XCTAssertEqual(request.value(forHTTPHeaderField: "X-Mokun-Token"), "tok")
        let sent = try body(request)
        XCTAssertEqual(sent["method"] as? String, "resolvePermission")
        XCTAssertEqual(sent["sessionId"] as? String, "run-7")
        XCTAssertEqual((sent["params"] as? [String: Any])?["toolCallId"] as? String, "ask-1")
    }

    func testAnAllowWithoutAnAskIdIsRefusedBeforeItIsSent() async {
        let api = client(#"{"result":{"success":true}}"#)
        do {
            try await api.answerAgentPermission(sessionId: "s", askId: nil, allowed: true)
            XCTFail("missing id")
        } catch { XCTAssertEqual(error as? AgentAskError, .missingAskId) }
    }

    func testAStaleAnswerIsNamedAndARefusedStartThrows() async throws {
        let stale = client(#"{"result":{"success":false,"error":"stale_ask"}}"#)
        do {
            try await stale.answerAgentPermission(sessionId: "s", askId: "a", allowed: true)
            XCTFail("stale")
        } catch { XCTAssertTrue(error is AgentAskError) }
        let refused = client(#"{"result":{"success":false,"error":"no"}}"#)
        do {
            _ = try await refused.runAgent(name: "a", test: false, projectId: nil, extraText: nil)
            XCTFail("refused")
        } catch { XCTAssertTrue(error is AgentRunRefusal) }
        let started = try await client().runAgent(name: "a", test: false, projectId: "p", extraText: nil)
        XCTAssertEqual(started, "s1")
    }

    func testAnIpcErrorThrows() async {
        let api = client(#"{"error":{"code":-1,"message":"down"}}"#)
        do {
            try await api.setAgentsPaused(true)
            XCTFail("error")
        } catch { XCTAssertEqual((error as? APIError).map { "\($0)" }, "serverError(\"down\")") }
    }

    // MARK: Template folder

    private func template(grantFolder: String?) throws -> BundledAgentTemplate {
        var json: [String: Any] = [
            "id": "t", "handle": "t", "title": "T", "instruction": "do", "setup": ["folder"],
            "triggers": [["kind": "folder", "path": "~/Downloads", "pattern": "*.pdf"], ["kind": "schedule", "every": "day", "at": "08:00"]],
            "grants": ["Read(~/Downloads/**)", "Edit(library/**)"]
        ]
        if let grantFolder { json["grantFolder"] = grantFolder }
        return try JSONDecoder().decode(BundledAgentTemplate.self, from: JSONSerialization.data(withJSONObject: json))
    }

    func testThePickedFolderReplacesTheTemplatesFolderInTriggerAndGrant() throws {
        let t = try template(grantFolder: "~/Downloads")
        let seed = AgentTemplateCatalog.seed(t, folder: "~/Invoices")
        XCTAssertEqual(seed.grants, ["Read(~/Invoices/**)", "Edit(library/**)"])
        guard case .folder(let watched)? = seed.triggers.first else { return XCTFail("folder trigger") }
        XCTAssertEqual(watched.path, "~/Invoices")
        XCTAssertEqual(watched.pattern, "*.pdf")
    }

    func testWithoutAFolderOrPlaceholderTheSeedIsUntouched() throws {
        let t = try template(grantFolder: "~/Downloads")
        XCTAssertEqual(AgentTemplateCatalog.seed(t), AgentTemplateCatalog.seed(t, folder: nil))
        XCTAssertEqual(AgentTemplateCatalog.seed(t, folder: "").grants, t.grants)
        let plain = try template(grantFolder: nil)
        XCTAssertEqual(AgentTemplateCatalog.seed(plain, folder: "~/x").grants, plain.grants)
    }

    func testOnlyAFolderTemplateWithAPlaceholderAsksForAFolder() throws {
        XCTAssertTrue(AgentTemplateCatalog.cards([try template(grantFolder: "~/Downloads")])[0].choosesFolder)
        XCTAssertFalse(AgentTemplateCatalog.cards([try template(grantFolder: nil)])[0].choosesFolder)
        XCTAssertFalse(AgentTemplateCatalog.cards([try template(grantFolder: "~/Downloads")], showsTriggers: false)[0].choosesFolder)
    }
}
