import XCTest
@testable import Mokun

private func link(_ string: String) -> URL { URL(string: string)! }

@MainActor
final class AgentDeepLinkTests: XCTestCase {
    /// `open -a Mokun <folder>`, the Dock and "Open With": also before the window is there.
    func testAFolderFromOutsideOpensAsAProject() throws {
        let folder = FileManager.default.temporaryDirectory.appendingPathComponent("garden-\(UUID().uuidString)", isDirectory: true)
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        defer { try? FileManager.default.removeItem(at: folder) }
        let delegate = AppDelegate()
        var opened: [URL] = []
        delegate.openProjectFolder = { opened.append($0) }
        delegate.application(NSApplication.shared, open: [folder])
        XCTAssertTrue(opened.isEmpty)
        let appState = MokunAppState()
        appState.isOnboardingPresented = false
        delegate.appState = appState
        delegate.flushHeldLinks()
        delegate.application(NSApplication.shared, open: [link("mokun://agent/delete?name=a")])
        XCTAssertEqual(opened.map(\.path), [folder.path])
    }

    func testParsesNameProjectAndText() throws {
        let parsed = try AgentDeepLinkParser.parse(link("mokun://agent/run?name=morning&project=p1&text=hello%20there%20%26%20more")).get()
        XCTAssertEqual(parsed, AgentDeepLink(name: "morning", projectId: "p1", text: "hello there & more"))
    }

    func testProjectAndTextAreOptional() throws {
        let parsed = try AgentDeepLinkParser.parse(link("mokun://agent/run?name=morning")).get()
        XCTAssertEqual(parsed, AgentDeepLink(name: "morning", projectId: nil, text: nil))
        XCTAssertNil(try AgentDeepLinkParser.parse(link("mokun://agent/run?name=morning&text=%20")).get().text)
    }

    func testOnlyTheAgentRunLinkIsOurs() {
        for other in ["https://agent/run?name=a", "mokun://agent/delete?name=a", "mokun://chat/run?name=a", "mokun://agent/run"] {
            XCTAssertNotNil(failure(other), other)
        }
        XCTAssertEqual(failure("https://agent/run?name=a"), .notAnAgentLink)
        XCTAssertEqual(failure("mokun://agent/run?name=%20"), .missingName)
    }

    func testTheHandleMustBeAValidAgentName() {
        XCTAssertEqual(failure("mokun://agent/run?name=../../etc"), .invalidName("../../etc"))
        XCTAssertEqual(failure("mokun://agent/run?name=a%20b"), .invalidName("a b"))
    }

    private func failure(_ string: String) -> AgentDeepLinkProblem? {
        if case .failure(let problem) = AgentDeepLinkParser.parse(link(string)) { return problem }
        return nil
    }

    // MARK: Consent memory

    private func defaults() -> UserDefaults {
        let suite = "agent-link-tests-\(UUID().uuidString)"
        let defaults = UserDefaults(suiteName: suite)!
        addTeardownBlock { defaults.removePersistentDomain(forName: suite) }
        return defaults
    }

    func testConsentIsRememberedPerAgentAndProject() {
        let consent = AgentLinkConsent(defaults: defaults())
        let morning = AgentDeepLink(name: "Morning", projectId: nil, text: nil)
        XCTAssertFalse(consent.isAllowed(morning))
        consent.allow(morning)
        XCTAssertTrue(consent.isAllowed(morning))
        XCTAssertTrue(consent.isAllowed(AgentDeepLink(name: "morning", projectId: nil, text: nil)), "the handle is not case sensitive")
        XCTAssertFalse(consent.isAllowed(AgentDeepLink(name: "morning", projectId: nil, text: "other text")), "text is never covered by a remembered consent")
        XCTAssertFalse(consent.isAllowed(AgentDeepLink(name: "morning", projectId: "p1", text: nil)), "another project is another agent")
        XCTAssertFalse(consent.isAllowed(AgentDeepLink(name: "evening", projectId: nil, text: nil)))
        consent.revoke(morning)
        XCTAssertFalse(consent.isAllowed(morning))
    }

    func testConsentSurvivesANewInstanceOnTheSameStore() {
        let store = defaults()
        AgentLinkConsent(defaults: store).allow(AgentDeepLink(name: "a", projectId: "p", text: nil))
        XCTAssertTrue(AgentLinkConsent(defaults: store).isAllowed(AgentDeepLink(name: "a", projectId: "p", text: nil)))
    }

    func testDecisionRunsAllowedAsksUnknownAndRejectsTheRest() {
        let consent = AgentLinkConsent(defaults: defaults())
        let url = link("mokun://agent/run?name=a")
        let agent = AgentDeepLink(name: "a", projectId: nil, text: nil)
        XCTAssertEqual(AgentLinkCoordinator.decide(url, consent: consent), .ask(agent))
        consent.allow(agent)
        XCTAssertEqual(AgentLinkCoordinator.decide(url, consent: consent), .run(agent))
        XCTAssertEqual(AgentLinkCoordinator.decide(link("mokun://agent/run"), consent: consent), .reject(.missingName))
    }

    // MARK: Coordinator

    func testFirstLinkAsksThenStartsExternallyAndLaterLinksRunAtOnce() async throws {
        let api = LinkAPI()
        let coordinator = AgentLinkCoordinator(consent: AgentLinkConsent(defaults: defaults()))
        coordinator.configure(api: api)
        var notices: [(String, Bool, String?)] = []
        coordinator.onNotice = { notices.append(($0, $1, $2)) }

        coordinator.receive(link("mokun://agent/run?name=morning&text=hi"))
        XCTAssertNil(coordinator.pending, "nothing is asked before the runtime is ready")
        coordinator.isReady = true
        await waitUntil { coordinator.pending != nil }
        XCTAssertEqual(coordinator.pending?.name, "morning")
        XCTAssertTrue(api.requests.isEmpty, "nothing starts before the user allows it")

        coordinator.confirm()
        await waitUntil { api.requests.count == 1 && notices.count == 1 }
        XCTAssertEqual(api.requests.first?.external, true)
        XCTAssertEqual(api.requests.first?.extraText, "hi")
        XCTAssertEqual(notices.last?.2, "run-1", "the notice can open the run chat")

        coordinator.receive(link("mokun://agent/run?name=morning"))
        await waitUntil { api.requests.count == 2 }
        XCTAssertNil(coordinator.pending)
    }

    func testCancelStartsNothingAndALaterLinkAsksAgain() async throws {
        let api = LinkAPI()
        let coordinator = AgentLinkCoordinator(consent: AgentLinkConsent(defaults: defaults()))
        coordinator.configure(api: api)
        coordinator.isReady = true
        coordinator.receive(link("mokun://agent/run?name=a"))
        await waitUntil { coordinator.pending != nil }
        coordinator.cancel()
        XCTAssertNil(coordinator.pending)
        coordinator.receive(link("mokun://agent/run?name=a"))
        await waitUntil { coordinator.pending != nil }
        XCTAssertEqual(coordinator.pending?.name, "a")
        XCTAssertTrue(api.requests.isEmpty)
    }

    func testASecondLinkWaitsForTheOpenQuestion() async {
        let api = LinkAPI()
        let coordinator = AgentLinkCoordinator(consent: AgentLinkConsent(defaults: defaults()))
        coordinator.configure(api: api)
        coordinator.isReady = true
        coordinator.receive(link("mokun://agent/run?name=a"))
        coordinator.receive(link("mokun://agent/run?name=b"))
        await waitUntil { coordinator.pending != nil }
        XCTAssertEqual(coordinator.pending?.name, "a")
        coordinator.cancel()
        await waitUntil { coordinator.pending?.name == "b" }
    }

    func testARefusedLinkIsReportedNotAsked() async {
        let api = LinkAPI()
        let coordinator = AgentLinkCoordinator(consent: AgentLinkConsent(defaults: defaults()))
        coordinator.configure(api: api)
        var notices: [(String, Bool)] = []
        coordinator.onNotice = { text, isError, _ in notices.append((text, isError)) }
        coordinator.isReady = true
        coordinator.receive(link("mokun://agent/run?name=../x"))
        await waitUntil { !notices.isEmpty }
        XCTAssertNil(coordinator.pending)
        XCTAssertEqual(notices.count, 1)
        XCTAssertTrue(notices.first?.1 == true)
        XCTAssertTrue(api.requests.isEmpty)
    }

    // MARK: Consent keys

    func testConsentIsKeyedOnTheResolvedProjectAndTheDefinitionDigest() {
        let consent = AgentLinkConsent(defaults: defaults())
        var link = AgentDeepLink(name: "a", projectId: "typed", text: nil, resolvedProjectId: "real", digest: "d1")
        consent.allow(link)
        XCTAssertTrue(consent.isAllowed(link))
        XCTAssertFalse(consent.isAllowed(AgentDeepLink(name: "a", projectId: "typed", text: nil, resolvedProjectId: "other", digest: "d1")),
                       "another project's agent of the same name is a different agent")
        XCTAssertTrue(consent.isAllowed(AgentDeepLink(name: "a", projectId: "else", text: nil, resolvedProjectId: "real", digest: "d1")),
                      "the raw parameter is only a hint")
        link.digest = "d2"
        XCTAssertFalse(consent.isAllowed(link), "a changed definition asks again")
    }

    func testALinkWithTextAlwaysAsks() {
        let consent = AgentLinkConsent(defaults: defaults())
        consent.allow(AgentDeepLink(name: "a", projectId: nil, text: nil))
        let url = link("mokun://agent/run?name=a&text=hello")
        if case .ask(let asked) = AgentLinkCoordinator.decide(url, consent: consent) {
            XCTAssertEqual(asked.text, "hello")
        } else {
            XCTFail("a link that brings text must be confirmed even for an allowed agent")
        }
    }

    func testTextIsCappedAtTheLimit() throws {
        let long = String(repeating: "x", count: AgentDeepLinkParser.maxTextLength + 500)
        guard case .success(let parsed) = AgentDeepLinkParser.parse(link("mokun://agent/run?name=a&text=\(long)")) else { return XCTFail("parse") }
        XCTAssertEqual(parsed.text?.count, AgentDeepLinkParser.maxTextLength)
    }

    func testRevokingOneAgentDropsItsConsentInEveryProject() {
        let consent = AgentLinkConsent(defaults: defaults())
        consent.allow(AgentDeepLink(name: "a", projectId: nil, text: nil, resolvedProjectId: "p1"))
        consent.allow(AgentDeepLink(name: "a", projectId: nil, text: nil, resolvedProjectId: "p2"))
        consent.allow(AgentDeepLink(name: "b", projectId: nil, text: nil, resolvedProjectId: "p1"))
        XCTAssertTrue(consent.hasConsent(forAgent: "A"))
        consent.revoke(agent: "a")
        XCTAssertFalse(consent.hasConsent(forAgent: "a"))
        XCTAssertTrue(consent.hasConsent(forAgent: "b"))
    }

    func testAQuestionBringsUpAWindowAndResolvesTheAgentFirst() async {
        let api = LinkAPI()
        api.target = AgentLinkTarget(projectId: "real", trustDigest: "d9")
        let consent = AgentLinkConsent(defaults: defaults())
        let coordinator = AgentLinkCoordinator(consent: consent)
        coordinator.configure(api: api)
        var windowRequests = 0
        coordinator.onNeedsWindow = { windowRequests += 1 }
        coordinator.isReady = true
        coordinator.receive(link("mokun://agent/run?name=a&project=typed"))
        await waitUntil { coordinator.pending != nil }
        XCTAssertEqual(windowRequests, 1)
        XCTAssertEqual(coordinator.pending?.resolvedProjectId, "real")
        XCTAssertEqual(coordinator.pending?.digest, "d9")
        coordinator.confirm()
        await waitUntil { api.requests.count == 1 }
        api.target = AgentLinkTarget(projectId: "real", trustDigest: "d10")
        coordinator.receive(link("mokun://agent/run?name=a&project=typed"))
        await waitUntil { coordinator.pending != nil }
        XCTAssertEqual(windowRequests, 2, "an edited definition asks again")
    }

    // MARK: Shared fixture (contracts/agent-deep-link.json, also read by Tauri)

    func testParserAgreesWithTheSharedFixture() throws {
        var root = URL(fileURLWithPath: #filePath)
        for _ in 0..<4 { root.deleteLastPathComponent() }
        let data = try Data(contentsOf: root.appendingPathComponent("contracts/agent-deep-link.json"))
        let json = try XCTUnwrap(JSONSerialization.jsonObject(with: data) as? [String: Any])
        XCTAssertEqual(json["maxTextCharacters"] as? Int, AgentDeepLinkParser.maxTextLength)
        let cases = try XCTUnwrap(json["cases"] as? [[String: Any]])
        XCTAssertFalse(cases.isEmpty)
        for entry in cases {
            let name = entry["name"] as? String ?? "?"
            if let generated = entry["generated"] as? [String: Any] {
                let unit = try XCTUnwrap(generated["unit"] as? String)
                let count = try XCTUnwrap(generated["count"] as? Int)
                let keep = try XCTUnwrap(generated["keepUnits"] as? Int)
                let encoded = try XCTUnwrap(String(repeating: unit, count: count).addingPercentEncoding(withAllowedCharacters: .alphanumerics))
                let url = link("mokun://agent/run?name=\(generated["name"] as? String ?? "a")&text=\(encoded)")
                guard case .success(let parsed) = AgentDeepLinkParser.parse(url) else { XCTFail(name); continue }
                XCTAssertEqual(parsed.text, String(repeating: unit, count: keep), name)
                continue
            }
            let url = link(try XCTUnwrap(entry["url"] as? String))
            let result = AgentDeepLinkParser.parse(url)
            guard let expect = entry["expect"] as? [String: Any] else {
                if case .success = result { XCTFail("\(name): must not parse") }
                continue
            }
            guard case .success(let parsed) = result else { XCTFail("\(name): must parse"); continue }
            XCTAssertEqual(parsed.name, expect["name"] as? String, name)
            XCTAssertEqual(parsed.projectId, expect["project"] as? String, name)
            XCTAssertEqual(parsed.text, expect["text"] as? String, name)
        }
    }

    func testConsentKeyCarriesTheSourceAndOldKeysAskAgain() {
        let store = defaults()
        // A key written before the source was part of it.
        store.set(["real|a": "d1"], forKey: MokunDefaultsKey.agentLinkConsent)
        let consent = AgentLinkConsent(defaults: store)
        let project = AgentDeepLink(name: "a", projectId: nil, text: nil, resolvedProjectId: "real", digest: "d1", source: "project")
        XCTAssertFalse(consent.isAllowed(project), "a consent from before sources asks once more")
        consent.allow(project)
        XCTAssertTrue(consent.isAllowed(project))
        var imported = project
        imported.source = "claude-project"
        XCTAssertFalse(consent.isAllowed(imported), "an import shadowing the project file is another agent")
        XCTAssertTrue(consent.hasConsent(forAgent: "A"))
        consent.revoke(agent: "a")
        XCTAssertFalse(consent.isAllowed(project))
    }

    func testResolvedSourceReachesTheLink() async {
        let api = LinkAPI()
        api.target = AgentLinkTarget(projectId: "real", trustDigest: "d1", source: "user")
        let coordinator = AgentLinkCoordinator(consent: AgentLinkConsent(defaults: defaults()))
        coordinator.configure(api: api)
        coordinator.isReady = true
        coordinator.receive(link("mokun://agent/run?name=a"))
        await waitUntil { coordinator.pending != nil }
        XCTAssertEqual(coordinator.pending?.source, "user")
    }

    func testEditorSwitchesProjectOnlyForAnotherProject() {
        XCTAssertNil(AgentEditorProject.switchTarget(agentProjectId: nil, activeProjectId: "p1"))
        XCTAssertNil(AgentEditorProject.switchTarget(agentProjectId: "", activeProjectId: "p1"))
        XCTAssertNil(AgentEditorProject.switchTarget(agentProjectId: "p1", activeProjectId: "p1"))
        XCTAssertEqual(AgentEditorProject.switchTarget(agentProjectId: "p2", activeProjectId: "p1"), "p2")
        XCTAssertEqual(AgentEditorProject.switchTarget(agentProjectId: "p2", activeProjectId: nil), "p2")
    }


    func testALinkGoesToTheRuntimeTheProviderNamesAndIsRefusedWhenThereIsNone() async {
        let chat = LinkAPI()
        let consent = AgentLinkConsent(defaults: defaults())
        consent.allow(AgentDeepLink(name: "morning", projectId: nil, text: nil))
        let coordinator = AgentLinkCoordinator(consent: consent)
        var runtimeUp = true
        coordinator.configure(runtime: { runtimeUp ? chat : nil })
        var notices: [(String, Bool, String?)] = []
        coordinator.onNotice = { notices.append(($0, $1, $2)) }
        coordinator.isReady = true

        coordinator.receive(link("mokun://agent/run?name=morning"))
        await waitUntil("started on the chat runtime") { chat.requests.count == 1 }

        runtimeUp = false
        coordinator.receive(link("mokun://agent/run?name=morning"))
        await waitUntil("refused") { notices.contains { $1 && $2 == nil } }
        XCTAssertEqual(chat.requests.count, 1, "nothing starts on a runtime that holds no agents")
    }

}

@MainActor
private final class LinkAPI: AgentsAPI {
    private(set) var requests: [AgentRunRequest] = []
    var target: AgentLinkTarget?

    func resolveAgentLink(name: String, projectId: String?) async -> AgentLinkTarget? { target }

    func start(_ request: AgentRunRequest) async throws -> String {
        requests.append(request)
        return "run-\(requests.count)"
    }

    func listAgents() async throws -> [AgentSummary] { [] }
    func saveAgent(scope: AgentScope, definition: [String: Any]) async throws {}
    func deleteAgent(scope: AgentScope, name: String) async throws {}
    func runAgent(name: String, test: Bool, projectId: String?, extraText: String?) async throws -> String { "unused" }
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
