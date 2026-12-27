import XCTest
@testable import Mokun

final class AgentGrantDiffTests: XCTestCase {
    private func folder(_ path: String, _ level: AgentFolderLevel) -> AgentGrantSections.Folder {
        .init(path: path, label: path, level: level, rules: ["Read(\(path))"], unused: false)
    }

    private func connection(_ server: String, tools: [String] = [], allTools: Bool = false) -> AgentGrantSections.Connection {
        let rules = allTools ? ["mcp__\(server)"] : tools.map { "mcp__\(server)__\($0)" }
        return .init(
            server: server, label: server, connected: true, allTools: allTools,
            tools: tools.map { .init(name: $0, label: $0, allowed: true, hint: nil) },
            rules: rules, unused: false
        )
    }

    private func entry(_ text: String, rules: [String] = []) -> AgentGrantEntry {
        AgentGrantEntry(text: text, label: text, rules: rules, unused: false)
    }

    private func diff(saved: AgentGrantSections?, draft: AgentGrantSections) -> AgentGrantDiff {
        AgentGrantDiff.make(saved: saved, draft: draft) { $0.text ?? "" }
    }

    func testAnAgentThatWasNeverSavedMarksNothing() {
        var draft = AgentGrantSections()
        draft.folders = [folder("/docs", .read)]
        let result = diff(saved: nil, draft: draft)
        XCTAssertTrue(result.isEmpty)
        XCTAssertEqual(result.allowedCount, 1)
    }

    func testTheAllowedCountShowsOnlyWhenSomethingIsAllowed() {
        XCTAssertFalse(diff(saved: nil, draft: AgentGrantSections()).showsAllowedCount)
        var draft = AgentGrantSections()
        draft.commands = [entry("npm test")]
        XCTAssertTrue(diff(saved: nil, draft: draft).showsAllowedCount)
        XCTAssertFalse(diff(saved: draft, draft: AgentGrantSections()).showsAllowedCount, "a removed rule is not allowed any more")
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

    func testARuleOnlyTheDraftHoldsIsAddedAndOneOnlyTheSavedHoldsIsRemovedButStaysListed() {
        var saved = AgentGrantSections()
        saved.folders = [folder("/old", .read)]
        saved.commands = [entry("npm test")]
        var draft = AgentGrantSections()
        draft.folders = [folder("/new", .read)]
        draft.commands = [entry("npm test")]
        let result = diff(saved: saved, draft: draft)
        XCTAssertEqual(result.added, 1)
        XCTAssertEqual(result.removed, 1)
        XCTAssertEqual(result.changed, 0)
        XCTAssertEqual(result.items(in: .files).map(\.status), [.added, .removed], "held rules first, dropped ones after")
        XCTAssertEqual(result.items(in: .commands).map(\.status), [.unchanged])
        XCTAssertEqual(result.allowedCount, 2, "a removed rule is not allowed any more")
    }

    func testAChangedAccessOrToolSetIsEditedAndTheSameIsNot() {
        var saved = AgentGrantSections()
        saved.folders = [folder("/a", .read), folder("/b", .readWrite)]
        saved.connections = [connection("vantic", tools: ["list"])]
        var draft = AgentGrantSections()
        draft.folders = [folder("/a", .readWrite), folder("/b", .readWrite)]
        draft.connections = [connection("vantic", allTools: true)]
        let result = diff(saved: saved, draft: draft)
        XCTAssertEqual(result.changed, 2, "a connection changes when its rules do")
        XCTAssertEqual(result.items(in: .files).map(\.status), [.edited, .unchanged])
        XCTAssertEqual(result.items(in: .connections).map(\.status), [.edited])
    }

    func testACommandThatBecomesAPlaceholderIsEditedAndUndoKeepsTheBreadth() throws {
        var saved = AgentGrantSections()
        saved.commands = [entry("ls *", rules: ["Bash(ls \\*)"])]
        var wide = entry("ls *", rules: ["Bash(ls \\*)", "Bash(ls *)"])
        wide.pattern = true
        var draft = AgentGrantSections()
        draft.commands = [wide]
        let widened = try XCTUnwrap(diff(saved: saved, draft: draft).items(in: .commands).first)
        XCTAssertEqual(widened.status, .edited)
        XCTAssertTrue(widened.pattern)
        XCTAssertEqual(widened.removal.map { $0.json["rule"] as? String }, ["Bash(ls \\*)", "Bash(ls *)"])
        let removed = try XCTUnwrap(diff(saved: draft, draft: AgentGrantSections()).items(in: .commands).first)
        XCTAssertEqual(removed.restore.json["rules"] as? [String], ["Bash(ls \\*)", "Bash(ls *)"])
    }

    func testAConnectionDroppedIsRemovedAndUndoPutsItsRulesBack() throws {
        var saved = AgentGrantSections()
        saved.connections = [connection("vantic", tools: ["list", "get"])]
        var draft = AgentGrantSections()
        draft.connections = [connection("vantic")]
        let removed = try XCTUnwrap(diff(saved: saved, draft: draft).items(in: .connections).first)
        XCTAssertEqual(removed.status, .removed)
        XCTAssertEqual(removed.restore.json["kind"] as? String, "addRules")
        XCTAssertEqual(removed.restore.json["rules"] as? [String], ["mcp__vantic__list", "mcp__vantic__get"])
        XCTAssertEqual(removed.removal.first?.json["kind"] as? String, "removeServer")
    }

    func testAConnectionWithoutRulesIsNoChip() {
        var draft = AgentGrantSections()
        draft.connections = [connection("vantic")]
        XCTAssertTrue(diff(saved: nil, draft: draft).items.isEmpty)
    }

    func testRestoreAndRemovalSpeakTheRulesTheRuntimeSent() throws {
        var saved = AgentGrantSections()
        saved.fetch = [entry("example.com", rules: ["WebFetch(domain:example.com)"])]
        saved.browser = [entry("wttr.in")]
        saved.searchOn = true
        let removed = diff(saved: saved, draft: AgentGrantSections()).items(in: .web)
        XCTAssertEqual(removed.count, 3)
        let fetch = try XCTUnwrap(removed.first { $0.id == "fetch|example.com" })
        XCTAssertEqual(fetch.restore.json["kind"] as? String, "addRules")
        XCTAssertEqual(fetch.removal.first?.json["rule"] as? String, "WebFetch(domain:example.com)")
        let browser = try XCTUnwrap(removed.first { $0.id == "browser|wttr.in" })
        XCTAssertEqual(browser.restore.json["kind"] as? String, "domain")
        XCTAssertEqual(browser.restore.json["add"] as? Bool, true)
        XCTAssertEqual(browser.removal.first?.json["add"] as? Bool, false)
        XCTAssertEqual(try XCTUnwrap(removed.first { $0.id == "search" }).restore.json["on"] as? Bool, true)
    }

    func testTheSwitchMovesOnlyFolders() throws {
        var draft = AgentGrantSections()
        draft.folders = [folder("/a", .delete)]
        draft.commands = [entry("git status")]
        let items = diff(saved: nil, draft: draft).items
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
