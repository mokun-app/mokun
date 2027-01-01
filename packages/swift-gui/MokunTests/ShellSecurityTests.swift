import XCTest
@testable import Mokun

@MainActor
final class FakeShellSecurity: ShellSecurityAPI {
    struct Write: Equatable {
        let keys: [String]
        let followingApp: [SwitchKey]
        let level: ShellSecurityLevel
    }

    var settings = ShellSettings()
    var grants = StandingGrants()
    var overrides: [ProjectShellOverrides] = []
    var ready = true
    var refuses = false
    var writes: [Write] = []
    var revoked: [[String]] = []
    var allowed: [[String]] = []

    func shellSettings(at _: ShellSecurityLevel) async throws -> ShellSettings { settings }

    func writeShellSettings(_ patch: [String: Any], followingApp keys: [SwitchKey], at level: ShellSecurityLevel) async throws {
        writes.append(Write(keys: patch.keys.sorted(), followingApp: keys, level: level))
        if refuses { throw APIError.serverError("managed") }
        if let value = patch["shellSandboxFullNetwork"] as? Bool { settings.fullNetwork = value }
        if keys.contains(.shellSandboxFullNetwork) { settings.fullNetwork = false }
    }

    func osSandboxStatus() async throws -> OsSandboxStatus { OsSandboxStatus(ready: ready) }
    func projectShellOverrides() async throws -> [ProjectShellOverrides] { overrides }
    func standingGrants(at _: ShellSecurityLevel) async throws -> StandingGrants { grants }

    func revokeStandingGrants(_ gone: [StandingGrant], at _: ShellSecurityLevel) async throws -> StandingGrants {
        revoked.append(gone.map(\.value))
        if refuses { throw APIError.serverError("locked") }
        grants.grants.removeAll { grant in gone.contains { $0.id == grant.id } }
        return grants
    }

    func allowCommands(_ prefixes: [String], at _: ShellSecurityLevel) async throws {
        allowed.append(prefixes)
        grants.grants += prefixes.map { StandingGrant(kind: .command, value: $0) }
    }
}

final class ShellSecurityLevelTests: XCTestCase {
    /// A page names its level on every write, so the app's page never writes the open project's settings.
    @MainActor
    func testEveryLevelNamesWhereItsGrantsLive() {
        XCTAssertEqual(MokunAPIService.grantParams([:], at: .app) as? [String: String], ["scope": "global"])
        XCTAssertEqual(MokunAPIService.grantParams([:], at: .code) as? [String: String], ["scope": "project"])
        let chat = MokunAPIService.grantParams([:], at: .chat(root: "/projects/garden"))
        XCTAssertEqual(chat as? [String: String], ["scope": "project", "workspaceRoot": "/projects/garden"])
    }

    /// One runtime runs the commands of all chat projects in one sandbox: their switches are the app's.
    func testAChatProjectShowsTheAppsSwitches() {
        XCTAssertNil(ShellSecurityLevel.chat(root: "/projects/garden").settingsRoot)
        XCTAssertFalse(ShellSecurityLevel.chat(root: "/projects/garden").decidesSandbox)
        XCTAssertTrue(ShellSecurityLevel.code.decidesSandbox)
    }
}

final class SandboxStatusLineTests: XCTestCase {
    private func line(_ mode: String, ready: Bool, autoApprove: Bool = false) -> SandboxStatusLine? {
        SandboxStatusLine.make(
            SandboxModePresentation.make(stored: mode, runtimeFloor: nil),
            status: OsSandboxStatus(ready: ready), autoApprove: autoApprove
        )
    }

    func testTheLineSaysWhatTheModeMeansHere() {
        XCTAssertEqual(line("prefer", ready: true)?.tone, .good)
        XCTAssertEqual(line("prefer", ready: false)?.tone, .warning)
        XCTAssertNotEqual(line("prefer", ready: false)?.text, line("require", ready: false)?.text)
        XCTAssertEqual(line("off", ready: true)?.tone, .warning)
    }

    /// With "Run every command without asking" on, no line may promise a question.
    func testNoLinePromisesAQuestionThatNeverComes() {
        for mode in ["prefer", "off"] {
            XCTAssertNotEqual(line(mode, ready: false, autoApprove: true)?.text, line(mode, ready: false)?.text, mode)
        }
    }

    func testNothingIsClaimedBeforeTheRuntimeAnswered() {
        let sandbox = SandboxModePresentation.make(stored: "prefer", runtimeFloor: nil)
        XCTAssertNil(SandboxStatusLine.make(sandbox, status: nil, autoApprove: false))
    }
}

@MainActor
final class ShellSecurityModelTests: XCTestCase {
    func testAChangeWritesItsOwnKeyOnly() async {
        let api = FakeShellSecurity()
        let model = ShellSecurityModel(level: .code)
        await model.load(api)
        model.set(.fullNetwork, \.fullNetwork, to: true, api)
        XCTAssertEqual(model.settings?.fullNetwork, true, "shown at once")
        await model.waitUntilSaved()
        XCTAssertEqual(api.writes, [.init(keys: ["shellSandboxFullNetwork"], followingApp: [], level: .code)])
        XCTAssertEqual(model.settings?.fullNetwork, true)
    }

    func testFollowingTheAppReadsTheAppsValueBack() async {
        let api = FakeShellSecurity()
        api.settings.fullNetwork = true
        let model = ShellSecurityModel(level: .code)
        await model.load(api)
        model.followApp(.shellSandboxFullNetwork, api)
        await model.waitUntilSaved()
        XCTAssertEqual(api.writes, [.init(keys: [], followingApp: [.shellSandboxFullNetwork], level: .code)])
        XCTAssertEqual(model.settings?.fullNetwork, false)
    }

    func testARefusedChangeGoesBackAndSaysSo() async {
        let api = FakeShellSecurity()
        api.refuses = true
        let model = ShellSecurityModel(level: .app)
        await model.load(api)
        model.set(.fullNetwork, \.fullNetwork, to: true, api)
        await model.waitUntilSaved()
        XCTAssertEqual(model.settings?.fullNetwork, false)
        XCTAssertNotNil(model.failure)
    }
}

@MainActor
final class StandingGrantsModelTests: XCTestCase {
    private func loaded(_ api: FakeShellSecurity) async -> StandingGrantsModel {
        let model = StandingGrantsModel(level: .app)
        await model.load(api)
        return model
    }

    func testDecodesWhatTheRuntimeLists() throws {
        let list = StandingGrants.decode(from: [
            "everywhere": 7,
            "grants": [
                ["kind": "command", "value": "npm run build", "cleanup": "covered", "coveredBy": "npm run"],
                ["kind": "folder", "value": "/data/plans", "access": "read"],
                ["kind": "command", "value": "ls", "shipped": true],
                ["kind": "future", "value": "x"]
            ]
        ] as [String: Any])
        XCTAssertEqual(list.everywhere, 7)
        XCTAssertEqual(list.grants.map(\.kind), [.command, .folder, .command], "a kind this app does not know is left out")
        XCTAssertEqual(list.grants[0].cleanup, .covered(by: "npm run"))
        XCTAssertEqual(list.grants[1].mayWrite, false)
        XCTAssertEqual(list.grants[2].reference["shipped"] as? Bool, true)
    }

    func testFiltersNameOnlyKindsTheListHolds() async {
        let api = FakeShellSecurity()
        api.grants.grants = [.init(kind: .command, value: "npm test"), .init(kind: .command, value: "ls", isShipped: true)]
        let single = await loaded(api)
        XCTAssertEqual(single.filters, [], "one kind needs no filter")
        XCTAssertEqual(single.shown.map(\.value), ["npm test"], "what Mokun ships is a line of its own")

        api.grants.grants.append(.init(kind: .site, value: "browser(domain:weather.example)", label: "weather.example"))
        let model = await loaded(api)
        XCTAssertEqual(model.filters, [.all, .commands, .websites])
        model.filter = .websites
        XCTAssertEqual(model.shown.map(\.title), ["weather.example"])
        model.revoke(model.shown, api)
        await model.waitUntilSaved()
        XCTAssertEqual(model.activeFilter, .all, "the filter goes with its last entry")
    }

    func testSearchReadsTitleAndValue() async {
        let api = FakeShellSecurity()
        api.grants.grants = [.init(kind: .command, value: "npm test"), .init(kind: .command, value: "cargo build")]
        let model = await loaded(api)
        model.query = " CARGO "
        XCTAssertEqual(model.shown.map(\.value), ["cargo build"])
    }

    /// Undo is offered from what comes back: only entries that adding again restores.
    func testRevokingNamesWhatAddingAgainRestores() async {
        let api = FakeShellSecurity()
        api.grants.grants = [.init(kind: .command, value: "npm test"), .init(kind: .folder, value: "/data/plans", mayWrite: true)]
        let model = await loaded(api)
        var restorable: [String]?
        model.revoke(model.own, api) { restorable = $0 }
        await model.waitUntilSaved()
        XCTAssertEqual(restorable, ["npm test"])
        XCTAssertEqual(model.own, [])
    }

    func testARefusedRemovalKeepsTheEntryAndSaysSo() async {
        let api = FakeShellSecurity()
        api.grants.grants = [.init(kind: .command, value: "npm test")]
        api.refuses = true
        let model = await loaded(api)
        model.revoke(model.own, api) { _ in XCTFail("nothing was removed") }
        await model.waitUntilSaved()
        XCTAssertEqual(model.own.map(\.value), ["npm test"])
        XCTAssertNotNil(model.failure)
    }

    func testAddingTrimsAndClearsTheDraft() async {
        let api = FakeShellSecurity()
        let model = await loaded(api)
        model.draft = "  npm test "
        model.addDraft(api)
        XCTAssertEqual(model.draft, "")
        await model.waitUntilSaved()
        XCTAssertEqual(api.allowed, [["npm test"]])
        XCTAssertEqual(model.own.map(\.value), ["npm test"])
    }
}

final class ProjectShellOverridesTests: XCTestCase {
    /// Only a project that differs in a shell switch is named; its connectors are another page's business.
    func testNamesProjectsWithTheirOwnShellSwitches() {
        let rows = ProjectShellOverrides.decodeList(from: ["projects": [
            ["name": "atlas-app", "workspaceRoot": "/work/atlas-app", "switches": ["shellSandboxFullNetwork": false, "shellOsSandboxMode": "require"]],
            ["name": "garden", "workspaceRoot": "/work/garden", "switches": ["mcpEnabled": false]]
        ]] as [String: Any])
        XCTAssertEqual(rows.map(\.name), ["atlas-app"])
        XCTAssertTrue(rows[0].summary.contains(" · "))
    }
}

final class ProjectHooksPayloadTests: XCTestCase {
    static let wire = #"""
    {"path":"/ws/.mokun/hooks.json","json":"{}","trust":{"state":"trusted"},"enabled":true,
     "sources":[
       {"id":"managed","kind":"managed","path":"/Library/managed.json","state":"trusted",
        "hooks":[{"id":"m1","event":"Stop","command":"audit","on":true}]},
       {"id":"project","kind":"project","path":"/ws/.mokun/hooks.json","state":"trusted",
        "hooks":[{"id":"p1","event":"PreToolUse","matcher":"shell_exec","command":"./scripts/check-command.sh","on":true},
                 {"id":"p2","event":"PostToolUse","command":"npm run format","on":false}]},
       {"id":"plugin:kit@market","kind":"plugin","name":"kit","path":"/plugins/kit/hooks.json","state":"changed","hash":"sha256:x",
        "hooks":[{"id":"k1","event":"LaterEvent","command":"notify.sh","on":true}]}],
     "skipped":[{"event":"PreToolUse","what":"Task"},{"event":"PermissionRequest"}]}
    """#

    func testReadsEverySourceWithItsApprovalAndSwitches() throws {
        let hooks = try JSONDecoder().decode(ProjectHooksPayload.self, from: Data(Self.wire.utf8))
        XCTAssertEqual(hooks.sources.map(\.canSwitch), [false, true, true])
        XCTAssertEqual(hooks.sources.map(\.runs), [true, true, false])
        XCTAssertEqual(hooks.sources.map { $0.note == nil }, [true, true, false])
        XCTAssertEqual(hooks.sources[1].hooks.map(\.on), [true, false])
        XCTAssertEqual(hooks.sources[2].title, "kit")
        XCTAssertEqual(hooks.sources[2].hash, "sha256:x")
        XCTAssertEqual(hooks.sources[2].hooks[0].moment, "LaterEvent", "an event this app does not know keeps its name")
        XCTAssertEqual(hooks.skipped.map(\.name), ["PreToolUse (Task)", "PermissionRequest"])
        XCTAssertNotNil(hooks.skippedNote)
    }
}
