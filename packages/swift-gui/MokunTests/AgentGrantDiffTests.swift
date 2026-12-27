import XCTest
@testable import Mokun

final class AgentGrantDiffTests: XCTestCase {
    /// A row as the runtime sends it: an identity and the change that gives it back.
    private func restore(_ rules: [String]) -> AgentGrantRestore {
        let json: [String: Any] = ["kind": "addRules", "rules": rules]
        // swiftlint:disable:next force_try
        return try! JSONDecoder().decode(AgentGrantRestore.self, from: JSONSerialization.data(withJSONObject: json))
    }

    private func folder(_ path: String, _ level: AgentFolderLevel) -> AgentGrantSections.Folder {
        .init(rowId: "folder:\(path)", restore: restore(["Read(\(path))"]), path: path, label: path, level: level, rules: ["Read(\(path))"], unused: false)
    }

    private func connection(_ server: String, tools: [String] = []) -> AgentGrantSections.Connection {
        let rules = tools.map { "mcp__\(server)__\($0)" }
        return .init(
            rowId: "connection:\(server)", restore: restore(rules),
            server: server, label: server, connected: true, allTools: false,
            tools: tools.map { .init(name: $0, label: $0, allowed: true, hint: nil) },
            rules: rules, unused: false
        )
    }

    private func entry(_ id: String, text: String?, rules: [String] = []) -> AgentGrantEntry {
        AgentGrantEntry(id: id, text: text, label: text ?? "", rules: rules, unused: false, restore: restore(rules))
    }

    private func command(_ text: String) -> AgentGrantEntry { entry("command:\(text)", text: text, rules: ["Bash(\(text))"]) }

    private func diff(_ draft: AgentGrantSections, added: Set<String> = [], changed: Set<String> = [], removed: AgentGrantSections = AgentGrantSections()) -> AgentGrantDiff {
        AgentGrantDiff.make(draft: draft, changes: AgentGrantChanges(added: added, changed: changed, removed: removed))
    }

    func testAnAgentThatWasNeverSavedMarksNothing() {
        var draft = AgentGrantSections()
        draft.folders = [folder("/docs", .read)]
        let result = AgentGrantDiff.make(draft: draft, changes: nil)
        XCTAssertTrue(result.isEmpty)
        XCTAssertEqual(result.allowedCount, 1)
    }

    func testTheAllowedCountShowsOnlyWhenSomethingIsAllowed() {
        XCTAssertFalse(diff(AgentGrantSections()).showsAllowedCount)
        var held = AgentGrantSections()
        held.commands = [command("npm test")]
        XCTAssertTrue(diff(held).showsAllowedCount)
        XCTAssertFalse(diff(AgentGrantSections(), removed: held).showsAllowedCount, "a removed rule is not allowed any more")
    }

    func testTheInlineSiteEntryReadsUnlessTheUserChoseTheBrowser() {
        guard case .domain(let kind, let text, let on)? = AgentGrantChange.entry(in: .web, text: "example.com") else { return XCTFail("a site entry") }
        XCTAssertEqual(kind, .fetch)
        XCTAssertEqual(text, "example.com")
        XCTAssertTrue(on)
        guard case .domain(let browser, _, _)? = AgentGrantChange.entry(in: .web, web: .browser, text: "intranet.example.com") else { return XCTFail("a browser entry") }
        XCTAssertEqual(browser, .browser)
        guard case .command(let command, true)? = AgentGrantChange.entry(in: .commands, text: "npm test:*") else { return XCTFail("a command entry") }
        XCTAssertEqual(command, "npm test:*")
        XCTAssertEqual(AgentGrantChange.entry(in: .commands, placeholder: true, text: "git log *")?.json["kind"] as? String, "commandPattern")
        XCTAssertNil(AgentGrantChange.entry(in: .files, text: "x"))
    }

    func testTheRuntimesMarksAreDrawnAndRemovedRowsStayListedAfterTheHeldOnes() {
        var draft = AgentGrantSections()
        draft.folders = [folder("/new", .read), folder("/wider", .readWrite)]
        draft.commands = [command("npm test")]
        var removed = AgentGrantSections()
        removed.folders = [folder("/old", .read)]
        let result = diff(draft, added: ["folder:/new"], changed: ["folder:/wider"], removed: removed)
        XCTAssertEqual(result.added, 1)
        XCTAssertEqual(result.removed, 1)
        XCTAssertEqual(result.changed, 1)
        XCTAssertEqual(result.items(in: .files).map(\.status), [.added, .edited, .removed])
        XCTAssertEqual(result.items(in: .commands).map(\.status), [.unchanged])
        XCTAssertEqual(result.allowedCount, 3)
    }

    func testUndoSendsTheRuntimesRestoreAndRemovalNamesTheRows() throws {
        var saved = AgentGrantSections()
        saved.connections = [connection("vantic", tools: ["list", "get"])]
        saved.search = entry("search", text: nil, rules: ["WebSearch"])
        saved.fetch = [entry("fetch:*", text: nil, rules: ["WebFetch"])]
        let removed = diff(AgentGrantSections(), removed: saved).items
        XCTAssertEqual(removed.map(\.id), ["connection:vantic", "search", "fetch:*"])
        XCTAssertEqual(removed[0].restore.json["kind"] as? String, "addRules")
        XCTAssertEqual(removed[0].restore.json["rules"] as? [String], ["mcp__vantic__list", "mcp__vantic__get"])
        XCTAssertEqual(removed[0].removal.first?.json["kind"] as? String, "removeServer")
        XCTAssertEqual(removed[1].removal.first?.json["kind"] as? String, "webSearch")
        XCTAssertEqual(removed[2].removal.first?.json["rule"] as? String, "WebFetch")
    }

    func testAConnectionWithoutRulesIsNoChip() {
        var draft = AgentGrantSections()
        draft.connections = [connection("vantic")]
        XCTAssertTrue(diff(draft).items.isEmpty)
    }

    /// The runtime writes this file's expectation in `grant-sections.test.ts`.
    func testTheSharedVectorDrawsTheRuntimesDiff() throws {
        var root = URL(fileURLWithPath: #filePath)
        for _ in 0..<4 { root.deleteLastPathComponent() }
        let file = try Data(contentsOf: root.appendingPathComponent("contracts/agent-grant-diff.json"))
        struct Vector: Decodable { var description: AgentGrantsDescription }
        let described = try JSONDecoder().decode(Vector.self, from: file).description
        let result = AgentGrantDiff.make(draft: described.sections, changes: try XCTUnwrap(described.diff))
        XCTAssertEqual([result.added, result.changed, result.removed], [1, 1, 7])
        let gone = try XCTUnwrap(result.items.first { $0.id == "command:ls *" })
        XCTAssertEqual(gone.restore.json["rules"] as? [String], ["Bash(ls \\*)"])
    }

    func testTheSwitchMovesOnlyFolders() throws {
        var draft = AgentGrantSections()
        draft.folders = [folder("/a", .delete)]
        draft.commands = [command("git status")]
        let items = diff(draft).items
        XCTAssertEqual(items[0].access, .delete)
        XCTAssertEqual(items[0].setting(.readWrite)?.json["level"] as? String, "readWrite")
        XCTAssertEqual(items[0].setting(.delete)?.json["level"] as? String, "delete")
        XCTAssertEqual(items[0].setting(.read)?.json["level"] as? String, "read")
        XCTAssertNil(items[1].setting(.read))
    }

    func testGroupsFollowTheRuntimeSections() {
        XCTAssertEqual(AgentGrantGroup(section: "connections"), .connections)
        XCTAssertEqual(AgentGrantGroup(section: "files"), .files)
        XCTAssertEqual(AgentGrantGroup(section: "web"), .web)
        XCTAssertEqual(AgentGrantGroup(section: "other"), .commands, "other rules sit with the commands")
        XCTAssertEqual(AgentGrantGroup(section: ""), .commands)
    }
}
