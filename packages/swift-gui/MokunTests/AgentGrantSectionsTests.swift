import XCTest
@testable import Mokun

@MainActor
private final class GrantsAPI: AgentsAPI {
    var described = AgentGrantsDescription()
    var editResult = AgentGrantEditResult(success: true, grants: [])
    var editFailure: Error?
    private(set) var edits: [(grants: [String], change: [String: Any])] = []

    func describeGrants(_ grants: [String], saved: [String]?) async throws -> AgentGrantsDescription { described }
    func editGrants(_ grants: [String], change: AgentGrantChange) async throws -> AgentGrantEditResult {
        edits.append((grants, change.json))
        if let editFailure { throw editFailure }
        return editResult
    }

    func listAgents() async throws -> [AgentSummary] { [] }
    func saveAgent(scope: AgentScope, definition: [String: Any]) async throws {}
    func deleteAgent(scope: AgentScope, name: String) async throws {}
    func runAgent(name: String, test: Bool, projectId: String?, extraText: String?) async throws -> String { "s" }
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
final class AgentGrantSectionsTests: XCTestCase {
    private func decode(_ json: String) throws -> AgentGrantsDescription {
        try JSONDecoder().decode(AgentGrantsDescription.self, from: Data(json.utf8))
    }

    func testSectionsDecodeTheRuntimesRowsAndSkipWhatTheyCannotRead() throws {
        let row = { (id: String) in "\"rowId\":\"\(id)\",\"restore\":{\"kind\":\"addRules\",\"rules\":[\"\(id)\"]}" }
        let described = try decode("""
        {"summary":"S","items":[{"rule":"WebFetch(domain:a.org)","section":"web","family":"web_fetch","label":"L","unused":true}],
         "sections":{
          "connections":[{\(row("c1")),"server":"linear","label":"Linear","connected":true,"allTools":false,"unused":true,"rules":["mcp__linear__list"],
             "tools":[{"name":"list","label":"List","allowed":true,"hint":"reads"},{"name":"erase","label":"Erase","allowed":false,"hint":"destructive"},
                      {"name":"gone","label":"Gone","allowed":true},{"name":"odd","label":"Odd","allowed":false,"hint":"sideways"},{"label":"no name"}]},
            {"label":"no server"},{"server":"no id"}],
          "folders":[{\(row("f1")),"path":"/Users/me/Docs","label":"Docs","level":"delete","rules":["Read(//Users/me/Docs/**)"]}],
          "web":{"search":{\(row("search")),"rules":["WebSearch"]},
                 "sites":[{\(row("fetch:a.org")),"mode":"fetch","host":"a.org"},{\(row("browser:*")),"mode":"browser","unused":true}]},
          "commands":[{\(row("cmd")),"command":"git log:*","pattern":true,"rules":["Bash(git log:*)"],"unused":true}],
          "other":[{\(row("o1")),"rule":"Other(x)","label":"An other"}]}}
        """)
        let s = described.sections
        XCTAssertEqual(s.connections.map(\.server), ["linear"])
        XCTAssertTrue(s.connections[0].unused)
        XCTAssertEqual(s.connections[0].tools.map(\.name), ["list", "erase", "gone", "odd"])
        XCTAssertEqual(s.connections[0].tools.map(\.hint), [.reads, .destructive, nil, nil], "a hint only when the server said one this client knows")
        XCTAssertEqual(s.connections[0].allowedCount, 2)
        XCTAssertEqual(s.folders.first?.level, .delete)
        XCTAssertEqual(s.search?.id, "search")
        XCTAssertEqual(s.fetch.map(\.text), ["a.org"])
        XCTAssertEqual(s.browser.map(\.text), [nil], "a site without a host is any website")
        XCTAssertEqual(s.commands.map(\.pattern), [true])
        XCTAssertEqual(s.other.map(\.label), ["An other"])
        XCTAssertNil(described.diff)
        XCTAssertEqual(described.items.first?.unused, true)
    }

    func testAnAnswerWithoutSectionsDecodesToAnEmptyEditor() throws {
        let s = try decode(#"{"summary":"S","items":[]}"#).sections
        XCTAssertTrue(s.connections.isEmpty && s.folders.isEmpty && s.commands.isEmpty && s.other.isEmpty)
        XCTAssertNil(s.search)
    }

    func testUsageLineFollowsTheRuntimesVerdict() {
        let used = Date(timeIntervalSince1970: 1_000)
        XCTAssertEqual(AgentGrantUsage.status(unused: true, lastUsedAt: used), .unused)
        XCTAssertEqual(AgentGrantUsage.status(unused: false, lastUsedAt: used), .used(used))
        XCTAssertEqual(AgentGrantUsage.status(unused: false, lastUsedAt: nil), .neverUsed)
        XCTAssertEqual(AgentGrantUsage.lastUsed(of: ["a", "b"], in: ["a": 1_000_000, "b": 2_000_000]), Date(timeIntervalSince1970: 2_000))
    }

    func testEveryChangeIsSentAsTheRuntimeNamesIt() {
        XCTAssertEqual(AgentGrantChange.serverWide(server: "linear", on: true).json as NSDictionary,
                       ["kind": "serverWide", "server": "linear", "on": true])
        XCTAssertEqual(AgentGrantChange.removeServer(server: "linear").json as NSDictionary,
                       ["kind": "removeServer", "server": "linear"])
        XCTAssertEqual(AgentGrantChange.tool(server: "linear", tool: "list", allowed: false).json as NSDictionary,
                       ["kind": "tool", "server": "linear", "tool": "list", "allowed": false])
        XCTAssertEqual(AgentGrantChange.folder(path: "/x", level: nil).json as NSDictionary, ["kind": "folder", "path": "/x", "level": NSNull()])
        XCTAssertEqual(AgentGrantChange.domain(kind: .browser, text: nil, on: true).json as NSDictionary,
                       ["kind": "domain", "mode": "browser", "add": true])
        XCTAssertEqual(AgentGrantChange.command(text: "npm test:*", on: false).json as NSDictionary,
                       ["kind": "command", "text": "npm test:*", "add": false])
        XCTAssertEqual(AgentGrantChange.commandPattern(text: "git log *", on: true).json as NSDictionary,
                       ["kind": "commandPattern", "text": "git log *", "add": true])
        XCTAssertEqual(AgentGrantChange.removeRule("r").json as NSDictionary, ["kind": "removeRule", "rule": "r"])
    }

    func testTheEditorHandsEditsToTheRuntimeAndTakesItsGrantsBack() async {
        let api = GrantsAPI()
        api.editResult = AgentGrantEditResult(success: true, grants: ["mcp__linear__list"])
        api.described = AgentGrantsDescription(summary: "Reads Linear.", sections: AgentGrantSections())
        let editor = AgentEditorModel(api: api, draft: AgentDraft())
        let accepted = await editor.edit(.tool(server: "linear", tool: "list", allowed: true))
        XCTAssertTrue(accepted)
        XCTAssertEqual(editor.draft.grants, ["mcp__linear__list"], "no client grammar: the runtime's answer is the new value")
        XCTAssertEqual(api.edits.first?.change["kind"] as? String, "tool")
        await waitUntil("permission summary") { editor.permissions.summary == "Reads Linear." }
        XCTAssertEqual(editor.permissions.summary, "Reads Linear.")

        api.editResult = AgentGrantEditResult(success: false)
        let refused = await editor.edit(.domain(kind: .fetch, text: "not a site", on: true))
        XCTAssertFalse(refused)
        XCTAssertEqual(editor.draft.grants, ["mcp__linear__list"], "a refused change leaves the grants alone")
        XCTAssertEqual(api.edits.last?.grants, ["mcp__linear__list"], "edits build on each other")
        XCTAssertNotNil(editor.failure?.message, "a refusal says so instead of vanishing")
    }

    func testARefusedEditShowsTheRuntimesSentence() async {
        let api = GrantsAPI()
        api.editFailure = APIError.serverError("That site is not allowed.")
        let editor = AgentEditorModel(api: api, draft: AgentDraft())
        let accepted = await editor.edit(.domain(kind: .fetch, text: "localhost", on: true))
        XCTAssertFalse(accepted)
        XCTAssertEqual(editor.failure?.message, "That site is not allowed.")
        api.editFailure = nil
        let again = await editor.edit(.domain(kind: .fetch, text: "example.org", on: true))
        XCTAssertTrue(again)
        XCTAssertNil(editor.failure?.message, "a change that went through clears the old sentence")
    }

    func testAnOfferedConnectionOpensItsToolsAndGrantsNothingByItself() throws {
        let sections = try JSONDecoder().decode(AgentGrantSections.self, from: Data(#"""
        {"connections":[
          {"rowId":"connection:notes","restore":{"kind":"addRules","rules":[]},"server":"notes","label":"Notes","connected":true,"allTools":false,"rules":[],
           "tools":[{"name":"mcp_notes_list_pages","label":"List pages","allowed":false,"hint":"reads"}]},
          {"rowId":"connection:tickets","restore":{"kind":"addRules","rules":[]},"server":"tickets","label":"Tickets","connected":true,"allTools":false,"rules":[],"tools":[]},
          {"rowId":"connection:away","restore":{"kind":"addRules","rules":[]},"server":"away","label":"Away","connected":false,"allTools":false,"rules":[],"tools":[]},
          {"rowId":"connection:mail","restore":{"kind":"addRules","rules":[]},"server":"mail","label":"Mail","connected":true,"allTools":true,"rules":["mcp__mail"],"tools":[]}
        ]}
        """#.utf8))
        let editor = AgentEditorModel(api: GrantsAPI(), draft: AgentDraft())
        editor.permissions.sections = sections
        let offers = Dictionary(uniqueKeysWithValues: editor.grantOffers(diff: editor.grantDiff).map { ($0.id, $0) })
        for server in ["notes", "tickets"] {
            let offer = try XCTUnwrap(offers["connection|\(server)"])
            XCTAssertEqual(offer.listsToolsOf, server, "a click lists the tools; nothing is pre-ticked")
            XCTAssertNil(offer.change, "the click itself grants nothing")
        }
        XCTAssertNil(offers["connection|away"], "a server that is not connected is not offered")
        XCTAssertNil(offers["connection|mail"], "a granted server is a chip, not an offer")
    }

    func testAGrantedConnectionIsItsToolsOrTheServerWideRule() throws {
        let sections = try JSONDecoder().decode(AgentGrantSections.self, from: Data(#"""
        {"connections":[
          {"rowId":"connection:notes","restore":{"kind":"addRules","rules":[]},"server":"notes","label":"Notes","connected":true,"allTools":false,"rules":["mcp__notes__a","mcp__notes__b"],
           "tools":[{"name":"mcp_notes_a","label":"A","allowed":true},{"name":"mcp_notes_b","label":"B","allowed":true},{"name":"mcp_notes_c","label":"C","allowed":false}]},
          {"rowId":"connection:mail","restore":{"kind":"addRules","rules":[]},"server":"mail","label":"Mail","connected":true,"allTools":true,"rules":["mcp__mail"],"tools":[{"name":"mcp_mail_send","label":"Send","allowed":true}]}
        ]}
        """#.utf8))
        let items = AgentGrantDiff.make(draft: sections, changes: nil).items(in: .connections)
        XCTAssertEqual(items.map(\.toolScope), [.tools(2), .all])
        XCTAssertEqual(items.map { $0.removal.first?.json["kind"] as? String }, ["removeServer", "removeServer"])
        XCTAssertNil(items[0].access, "a connection has no access switch")
    }
}
