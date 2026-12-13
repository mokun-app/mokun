import XCTest
@testable import Mokun

@MainActor
private final class MentionAPI: AgentsAPI {
    var requests: [(name: String, projectId: String?, extraText: String?)] = []
    private(set) var started: [AgentRunRequest] = []
    var failure: Error?

    func start(_ request: AgentRunRequest) async throws -> String {
        if let failure { throw failure }
        started.append(request)
        requests.append((request.name, request.projectId, request.extraText))
        return "run-1"
    }

    func listAgents() async throws -> [AgentSummary] { [] }
    func saveAgent(scope: AgentScope, definition: [String: Any]) async throws {}
    func deleteAgent(scope: AgentScope, name: String) async throws {}
    func runAgent(name: String, test: Bool, projectId: String?, extraText: String?) async throws -> String {
        if let failure { throw failure }
        requests.append((name, projectId, extraText))
        return "run-1"
    }
    func listAgentRuns(name: String) async throws -> [AgentRunInfo] { [] }
    func listAgentInbox(filter: AgentInboxFilter, limit: Int?) async throws -> [AgentInboxRun] { [] }
    func setAgentPaused(name: String, scope: AgentScope, projectId: String?, paused: Bool) async throws {}
    func setAgentsPaused(_ paused: Bool) async throws {}
    func addAgentGrant(name: String, scope: AgentScope, projectId: String?, rule: String) async throws {}
    func modelServingSlots(provider: String, model: String) async throws -> ModelServingSlotsInfo {
        ModelServingSlotsInfo(locality: "remote", slots: nil)
    }
    func runDigest(sessionId: String) async throws -> AgentRunDigest { AgentRunDigest(tools: [], steps: [], excerpt: nil) }
    func answerAgentPermission(sessionId: String, askId: String?, allowed: Bool) async throws {}
    func endAgentRun(sessionId: String) async throws {}
}

@MainActor
final class AgentMentionTests: XCTestCase {
    private let options = [
        AgentMentionOption(name: "morning", title: "Morning briefing"),
        AgentMentionOption(name: "inbox", title: "Handle new files"),
        AgentMentionOption(name: "textprofi", title: "Text editor")
    ]

    // MARK: Parsing

    func testQueryIsTheHandleWhileItIsStillBeingTyped() {
        XCTAssertEqual(AgentMention.query(in: "@"), "")
        XCTAssertEqual(AgentMention.query(in: "@mor"), "mor")
        XCTAssertNil(AgentMention.query(in: "@morning now"), "a space ends the handle")
        XCTAssertNil(AgentMention.query(in: "hello @mor"), "only a leading @ calls an agent")
        XCTAssertNil(AgentMention.query(in: "/help"))
    }

    func testSuggestionsRankHandlePrefixBeforeTitleWords() {
        XCTAssertEqual(AgentMention.suggestions(for: "", from: options).map(\.name), ["morning", "inbox", "textprofi"])
        XCTAssertEqual(AgentMention.suggestions(for: "mo", from: options).map(\.name), ["morning"])
        XCTAssertEqual(AgentMention.suggestions(for: "BRIEF", from: options).map(\.name), ["morning"], "title words match, case-insensitively")
        XCTAssertEqual(AgentMention.suggestions(for: "files", from: options).map(\.name), ["inbox"])
        XCTAssertEqual(AgentMention.suggestions(for: "zzz", from: options), [])
    }

    func testCompletionInsertsTheHandleAndASpace() {
        XCTAssertEqual(AgentMention.completion(for: options[0]), "@morning ")
    }

    func testParseSplitsHandleAndExtraText() {
        XCTAssertEqual(
            AgentMention.parse("@Morning  focus on the launch\nplease", known: options),
            AgentMention.Call(name: "morning", extraText: "focus on the launch\nplease")
        )
        XCTAssertEqual(AgentMention.parse("  @inbox", known: options), AgentMention.Call(name: "inbox", extraText: ""))
    }

    func testOtherTextIsNotACall() {
        XCTAssertNil(AgentMention.parse("@unknown do it", known: options), "an unknown handle is a normal message")
        XCTAssertNil(AgentMention.parse("ask @morning", known: options))
        XCTAssertNil(AgentMention.parse("@", known: options))
        XCTAssertNil(AgentMention.parse("@morning", known: []))
    }

    // MARK: Composer

    func testPaletteFollowsTheDraftAndAcceptingCompletesTheHandle() {
        let model = ChatInputViewModel()
        model.setMentionableAgents([AgentSummary(name: "morning", title: "Morning briefing")])
        model.inputText = "@mo"
        model.updateCommandPalette(for: "@mo")
        XCTAssertTrue(model.showAgentPalette)
        XCTAssertEqual(model.agentSuggestions.map(\.name), ["morning"])

        model.handleCommandEvent(.tabOrEnter)
        XCTAssertEqual(model.inputText, "@morning ")
        XCTAssertFalse(model.showAgentPalette)

        model.updateCommandPalette(for: "hello")
        XCTAssertFalse(model.showAgentPalette)
    }

    func testSendingAMentionStartsTheRunWithTheRestTheAttachmentsAndTheOriginChat() async throws {
        let api = MentionAPI()
        let model = ChatInputViewModel()
        model.setMentionableAgents([AgentSummary(name: "morning", title: "Morning briefing")])
        model.inputText = "@morning check the launch"
        let call = try XCTUnwrap(model.agentCall)

        let sessionId = try await model.startMention(call, projectId: "p1", attachments: ["a1", "a2"], fromSessionId: "chat-9", api: api)

        XCTAssertEqual(sessionId, "run-1")
        XCTAssertEqual(api.started.first?.attachments, ["a1", "a2"], "B6: the composer's files go to the run")
        XCTAssertEqual(api.started.first?.fromSessionId, "chat-9", "the runtime writes the started notice into this chat")
        XCTAssertEqual(api.started.first?.external, false)
        XCTAssertEqual(api.requests.count, 1)
        XCTAssertEqual(api.requests.first?.name, "morning")
        XCTAssertEqual(api.requests.first?.projectId, "p1")
        XCTAssertEqual(api.requests.first?.extraText, "check the launch")
        XCTAssertEqual(model.starting(call), AgentStarting(name: "morning", title: "Morning briefing"))
    }

    func testAFailedStartThrowsSoTheDraftCanBeRestored() async {
        let api = MentionAPI()
        api.failure = APIError.serverError("busy")
        let model = ChatInputViewModel()
        model.setMentionableAgents([AgentSummary(name: "morning", title: "Morning")])
        do {
            _ = try await model.startMention(.init(name: "morning", extraText: ""), projectId: nil, attachments: [], fromSessionId: nil, api: api)
            XCTFail("expected a throw")
        } catch {
            XCTAssertTrue(api.requests.isEmpty)
        }
    }

    // MARK: From a chat

    func testSeedTakesTheRuntimesFirstMessageToolNamesAndTheChatTitle() {
        let runtime = ChatAgentSeed(
            firstUserMessage: "  Summarize my open tickets  ",
            toolNames: ["linear_list_issues", "web_search", "linear_list_issues"]
        )
        let seed = AgentFromChat.seed(runtime, chatTitle: " Ticket digest ")
        XCTAssertEqual(seed, AgentDraftSeed(title: "Ticket digest", instruction: "Summarize my open tickets", tools: ["linear_list_issues", "web_search"]))
    }

    func testSeedNeedsAUserMessage() {
        XCTAssertNil(AgentFromChat.seed(ChatAgentSeed(firstUserMessage: nil, toolNames: ["web_search"]), chatTitle: "x"))
        XCTAssertNil(AgentFromChat.seed(ChatAgentSeed(firstUserMessage: "  ", toolNames: []), chatTitle: nil))
    }

    func testSeedDecodesTheWireShape() throws {
        let json = #"{"success":true,"firstUserMessage":"Do it","toolNames":["Read","Grep"]}"#
        let seed = try JSONDecoder().decode(ChatAgentSeed.self, from: Data(json.utf8))
        XCTAssertEqual(seed, ChatAgentSeed(firstUserMessage: "Do it", toolNames: ["Read", "Grep"]))
    }

    // MARK: Started notice

    private func notice(kind: String?, args: [String: NoticeArgValue]?, text: String = "Started agent “Brief”") -> StoreMessage {
        var message = StoreMessage(
            id: "n1", order: 3, role: .system, text: text, reasoning: nil, createdAt: 1_700_000_000,
            agentId: nil, toolName: nil, toolCallId: nil, toolCalls: nil, attachmentPaths: nil, documentAttachments: nil,
            isError: nil, checkpointRunId: nil, citations: nil, inlineWidget: nil
        )
        message.noticeKind = kind
        message.noticeArgs = args
        return message
    }

    func testStartedNoticeRowCarriesTheRuntimeSentenceAndTheRunChat() {
        let row = AgentStartedNotice.make(notice(kind: "agent_started", args: ["title": .string("Brief"), "sessionId": .string("run-7")]))
        XCTAssertEqual(row, AgentStartedNotice(text: "Started agent “Brief”", sessionId: "run-7"))
    }

    func testOtherNoticesAndOnesWithoutARunChatAreNoStartedRow() {
        XCTAssertNil(AgentStartedNotice.make(notice(kind: "context_compacted", args: ["sessionId": .string("x")])))
        XCTAssertNil(AgentStartedNotice.make(notice(kind: nil, args: nil)))
        XCTAssertNil(AgentStartedNotice.make(notice(kind: "agent_started", args: ["title": .string("Brief")])))
        XCTAssertNil(AgentStartedNotice.make(notice(kind: "agent_started", args: ["sessionId": .string("")])))
    }

    func testStartRequestCarriesAttachmentsOriginAndExternalFlag() {
        let request = AgentRunRequest(name: "brief", projectId: "p1", extraText: "now", external: true, attachments: ["a1", "a2"], fromSessionId: "chat-1")
        let params = request.params
        XCTAssertEqual(params["name"] as? String, "brief")
        XCTAssertEqual(params["external"] as? Bool, true)
        XCTAssertEqual(params["attachments"] as? [String], ["a1", "a2"])
        XCTAssertEqual(params["fromSessionId"] as? String, "chat-1")
        XCTAssertNil(params["test"])
        let plain = AgentRunRequest(name: "brief").params
        XCTAssertEqual(Set(plain.keys), ["name"], "nothing optional is sent when it is empty")
    }

    func testAgentsPageOpensANewAgentFromTheSeed() {
        let model = AgentsViewModel(api: MentionAPI())
        model.apply(intent: .new(AgentDraftSeed(title: "Digest", instruction: "Do the digest", tools: ["web_search"])))
        let draft = model.editor?.draft
        XCTAssertEqual(draft?.title, "Digest")
        XCTAssertEqual(draft?.prompt, "Do the digest")
        XCTAssertEqual(draft?.grants, ["web_search"])
        XCTAssertEqual(draft?.isNew, true)
    }
}
