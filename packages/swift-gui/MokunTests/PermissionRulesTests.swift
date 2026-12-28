import XCTest
@testable import Mokun

@MainActor
private final class FakePermissionRules: PermissionRulesReading {
    var next: Result<PermissionRulesSnapshot, Error>
    var calls = 0

    init(_ next: Result<PermissionRulesSnapshot, Error>) { self.next = next }

    var edits: [(PermissionRuleEditOp, PermissionRuleSource, PermissionRuleDecision, String)] = []
    var editResult: Result<PermissionRulesSnapshot, Error>?

    func getPermissionRules() async throws -> PermissionRulesSnapshot {
        calls += 1
        return try next.get()
    }

    func editPermissionRule(
        _ op: PermissionRuleEditOp,
        layer: PermissionRuleSource,
        decision: PermissionRuleDecision,
        rule: String
    ) async throws -> PermissionRulesSnapshot {
        edits.append((op, layer, decision, rule))
        return try (editResult ?? next).get()
    }
}

private let editableLayers = [
    EditablePermissionLayer(source: .user, path: "/cfg/permissions.json", allowHonored: true),
    EditablePermissionLayer(source: .local, path: "/ws/.mokun/permissions.local.json", allowHonored: false)
]

@MainActor
final class PermissionRulesTests: XCTestCase {
    func testDecodesTheRuntimePayload() {
        let snapshot = PermissionRulesSnapshot.decode(from: [
            "files": [
                ["path": "/Library/Application Support/Mokun/managed-permissions.json", "source": "managed", "exists": false],
                ["path": "/ws/.mokun/permissions.json", "source": "project", "exists": true],
                ["path": "/home/.claude/settings.json", "source": "claude-import", "exists": true]
            ],
            "rules": [
                ["raw": "Bash(npm test:*)", "decision": "allow", "source": "user"],
                ["raw": "Read(./secrets/**)", "decision": "deny", "source": "project"],
                ["raw": "Bash(git push:*)", "decision": "ask", "source": "local"],
                ["raw": "WebFetch(domain:example.com)", "decision": "allow", "source": "managed"]
            ],
            "ignoredAllowRules": ["Bash(rm:*)"],
            "defaultMode": "full-auto",
            "errors": ["/ws/.mokun/permissions.local.json: Unexpected token"]
        ] as [String: Any])

        XCTAssertEqual(snapshot.files.map(\.source), [.managed, .project, .claudeImport])
        XCTAssertEqual(snapshot.files.map(\.exists), [false, true, true])
        XCTAssertEqual(snapshot.rules.filter { $0.decision == .deny }.map(\.raw), ["Read(./secrets/**)"])
        XCTAssertEqual(snapshot.rules.filter { $0.decision == .ask }.map(\.source), [.local])
        XCTAssertEqual(snapshot.rules.filter { $0.decision == .allow }.map(\.raw), ["Bash(npm test:*)", "WebFetch(domain:example.com)"])
        XCTAssertEqual(snapshot.ignoredAllowRules, ["Bash(rm:*)"])
        XCTAssertEqual(snapshot.defaultMode, .fullAuto)
        XCTAssertEqual(snapshot.errors.count, 1)
    }

    func testMissingAndMalformedFieldsReadAsEmpty() {
        XCTAssertEqual(PermissionRulesSnapshot.decode(from: nil), .empty)
        XCTAssertEqual(PermissionRulesSnapshot.decode(from: ["files": "nope"] as [String: Any]), .empty)

        let snapshot = PermissionRulesSnapshot.decode(from: [
            "files": [
                ["path": "/a.json", "source": "user"],
                ["path": "", "source": "user", "exists": true],
                ["path": "/b.json", "source": "future-layer", "exists": true],
                "garbage"
            ] as [Any],
            "rules": [
                ["raw": "Bash(ls)", "decision": "allow", "source": "session"],
                ["raw": "Bash(x)", "decision": "maybe", "source": "user"],
                ["decision": "deny", "source": "user"]
            ] as [Any],
            "ignoredAllowRules": ["Edit", 3] as [Any],
            "defaultMode": "yolo"
        ] as [String: Any])

        XCTAssertEqual(snapshot.files, [PermissionRuleFile(path: "/a.json", source: .user, exists: false)])
        XCTAssertEqual(snapshot.rules, [PermissionRule(raw: "Bash(ls)", decision: .allow, source: .session)])
        XCTAssertEqual(snapshot.ignoredAllowRules, ["Edit"])
        XCTAssertNil(snapshot.defaultMode)
        XCTAssertEqual(snapshot.errors, [])
    }

    func testDecodesEditableLayersAndMarksEditableRules() {
        let snapshot = PermissionRulesSnapshot.decode(from: [
            "editableLayers": [
                ["source": "user", "path": "/cfg/permissions.json", "allowHonored": true],
                ["source": "local", "path": "/ws/.mokun/permissions.local.json", "allowHonored": false],
                ["source": "future", "path": "/x.json", "allowHonored": true],
                ["source": "user", "path": ""]
            ] as [Any],
            "rules": [
                ["raw": "Bash(rm:*)", "decision": "deny", "source": "local"],
                ["raw": "Read(./.env)", "decision": "deny", "source": "project"]
            ]
        ] as [String: Any])
        XCTAssertEqual(snapshot.editableLayers, editableLayers)
        XCTAssertEqual(snapshot.rules.map(snapshot.isRemovable), [true, false])
    }

    func testARuleOnlyThisMacStillHoldsCanBeRemovedFromItsLayer() async {
        let snapshot = PermissionRulesSnapshot.decode(from: [
            "rules": [
                ["raw": "Read(./keys/**)", "decision": "deny", "source": "project", "kept": true],
                ["raw": "Bash(git push:*)", "decision": "ask", "source": "claude-import", "kept": true],
                ["raw": "Read(./.env)", "decision": "deny", "source": "project"]
            ]
        ] as [String: Any])
        XCTAssertEqual(snapshot.rules.map(\.kept), [true, true, false])
        XCTAssertEqual(snapshot.rules.map(snapshot.isRemovable), [true, true, false])

        let api = FakePermissionRules(.success(snapshot))
        let model = PermissionRulesSettingsModel(level: .app)
        await model.refresh(api)

        model.remove(snapshot.rules[2], api)
        model.remove(snapshot.rules[1], api)
        for _ in 0..<100 where api.edits.isEmpty { await Task.yield() }

        XCTAssertEqual(api.edits.map { $0.0 }, [.remove])
        XCTAssertEqual(api.edits.map { $0.1 }, [.claudeImport])
        XCTAssertEqual(api.edits.map { $0.3 }, ["Bash(git push:*)"])
    }

    /// A project cannot grant itself access, so its page never offers "allow".
    func testAProjectsPageOffersNoAllowRule() async {
        let api = FakePermissionRules(.success(PermissionRulesSnapshot(editableLayers: editableLayers)))
        let project = PermissionRulesSettingsModel(level: .code)
        await project.refresh(api)
        XCTAssertEqual(project.draftDecisions, [.deny, .ask])
        project.draftRule = "Bash(npm test:*)"
        project.draftDecision = .allow
        XCTAssertFalse(project.canAddDraft)

        let app = PermissionRulesSettingsModel(level: .app)
        await app.refresh(api)
        XCTAssertEqual(app.draftDecisions, [.deny, .ask, .allow])
    }

    func testEachLevelListsItsOwnLayersAndNoWebsite() {
        let snapshot = PermissionRulesSnapshot.decode(from: [
            "rules": [
                ["raw": "Bash(npm test:*)", "decision": "allow", "source": "user"],
                ["raw": "browser(domain:weather.example)", "decision": "allow", "source": "user", "site": true],
                ["raw": "Bash(git push:*)", "decision": "ask", "source": "local"],
                ["raw": "Read(./secrets/**)", "decision": "deny", "source": "project"],
                ["raw": "Bash(sudo:*)", "decision": "deny", "source": "managed"]
            ]
        ] as [String: Any])
        XCTAssertEqual(snapshot.rules(at: .app).map(\.raw), ["Bash(sudo:*)", "Bash(npm test:*)"])
        XCTAssertEqual(snapshot.rules(at: .code).map(\.raw), ["Read(./secrets/**)", "Bash(git push:*)"])
    }

    func testAddAndRemoveGoThroughTheRuntimeAndShowItsRefusal() async {
        let added = PermissionRulesSnapshot(
            editableLayers: editableLayers,
            rules: [PermissionRule(raw: "Bash(rm:*)", decision: .deny, source: .user)]
        )
        let api = FakePermissionRules(.success(PermissionRulesSnapshot(editableLayers: editableLayers)))
        let model = PermissionRulesSettingsModel(level: .app)
        await model.refresh(api)

        api.editResult = .success(added)
        await model.edit(api, .add, layer: .user, decision: .deny, rule: "Bash(rm:*)", clearsDraft: true)
        XCTAssertEqual(model.snapshot, added)
        XCTAssertNil(model.editFailure)
        XCTAssertEqual(api.edits.map { $0.3 }, ["Bash(rm:*)"])

        api.editResult = .failure(APIError.serverError("Not a valid permission rule: \"Bash(\""))
        await model.edit(api, .add, layer: .user, decision: .deny, rule: "Bash(", clearsDraft: true)
        XCTAssertEqual(model.editFailure, "Not a valid permission rule: \"Bash(\"")
        XCTAssertEqual(model.snapshot, added, "a refused edit keeps the last snapshot")
        XCTAssertFalse(model.isSaving)
    }

    func testOnlyUserAndManagedLayersMayGrant() {
        XCTAssertEqual(PermissionRuleSource.allCases.filter(\.mayGrant), [.managed, .user])
    }

    func testModelLoadsAndReportsFailures() async throws {
        let snapshot = PermissionRulesSnapshot(rules: [PermissionRule(raw: "Bash(ls)", decision: .ask, source: .user)])
        let api = FakePermissionRules(.success(snapshot))
        let model = PermissionRulesSettingsModel(level: .app)

        await model.refresh(api)
        XCTAssertEqual(model.snapshot, snapshot)
        XCTAssertNil(model.failure)
        XCTAssertFalse(model.isLoading)

        api.next = .failure(URLError(.notConnectedToInternet))
        await model.refresh(api)
        XCTAssertEqual(model.snapshot, snapshot, "a failed reload keeps the last snapshot")
        XCTAssertNotNil(model.failure)
        XCTAssertEqual(api.calls, 2)
    }
}
