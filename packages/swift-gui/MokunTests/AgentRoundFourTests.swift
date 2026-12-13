import XCTest
@testable import Mokun

@MainActor
private final class ScopeAPI: AgentsAPI {
    /// Agents per project id ("" = the current one).
    var byProject: [String: [AgentSummary]] = [:]
    private(set) var listedProjects: [String?] = []

    func listAgents() async throws -> [AgentSummary] { byProject[""] ?? [] }
    func listAgents(projectId: String?) async throws -> [AgentSummary] {
        listedProjects.append(projectId)
        return byProject[projectId ?? ""] ?? []
    }
    func saveAgent(scope: AgentScope, definition: [String: Any]) async throws {}
    func deleteAgent(scope: AgentScope, name: String) async throws {}
    func runAgent(name: String, test: Bool, projectId: String?, extraText: String?) async throws -> String { "" }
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
final class AgentRoundFourTests: XCTestCase {
    private func waiting(project: String) -> AgentsStatus.Waiting {
        AgentsStatus.Waiting(sessionId: "s", agent: "daily", title: "Daily", projectId: project, rememberRule: "Bash(ls)")
    }

    func testAlwaysAllowLooksTheAgentUpInTheWaitingRunsOwnProject() async {
        let api = ScopeAPI()
        var other = AgentSummary(name: "daily", title: "Daily", source: "user")
        other.projectId = "p2"
        api.byProject["p2"] = [other]
        // The current project's list has another agent of that name: it must not decide the scope.
        var mine = AgentSummary(name: "daily", title: "Daily", source: "project")
        mine.projectId = "p1"
        let scope = await AgentWaitingAnswer.resolveScope(for: waiting(project: "p2"), known: [mine], api: api)
        XCTAssertEqual(scope, .user)
        XCTAssertEqual(api.listedProjects, ["p2"])
        let none = await AgentWaitingAnswer.resolveScope(for: waiting(project: "p9"), known: [], api: api)
        XCTAssertNil(none, "an agent that no list names has no scope to guess")
    }

    func testALinkToAnUntrustedAgentOffersTheTrustReviewInsteadOfARun() {
        let defaults = UserDefaults(suiteName: "AgentRoundFourTests-\(UUID().uuidString)")!
        let consent = AgentLinkConsent(defaults: defaults)
        var link = AgentDeepLink(name: "daily", projectId: "hint", text: nil, resolvedProjectId: "p1", digest: "d1", trust: .untrusted)
        XCTAssertEqual(AgentLinkCoordinator.decide(link, consent: consent), .reviewTrust(link))
        link.trust = .changed
        consent.allow(link)
        XCTAssertEqual(AgentLinkCoordinator.decide(link, consent: consent), .reviewTrust(link), "consent never overrides the trust gate")
        link.trust = .trusted
        XCTAssertEqual(AgentLinkCoordinator.decide(link, consent: consent), .run(link))
        XCTAssertEqual(link.runProjectId, "p1", "the run uses the project the runtime resolved, not the raw hint")
        XCTAssertEqual(AgentDeepLink(name: "a", projectId: "hint", text: nil).runProjectId, "hint")
    }

    func testADraftStartsQuietAndEditFocusesTheMissingField() {
        let schedule = AgentTrigger.schedule(AgentSchedule(every: .day, at: "08:00", days: []))
        let drafted = AgentDraftResult(title: "Daily", name: "daily", prompt: "Do it.", triggers: [schedule], notifyMode: "always")
        let confirm = AgentDraftConfirm.make(drafted, triggerSummaries: [], grantsSummary: nil, takenNames: [])
        XCTAssertNil(confirm.draft.notifyMode, "the draft's default is no choice: the runtime's default for a scheduled agent applies")
        let never = AgentDraftConfirm.make(AgentDraftResult(title: "Daily", name: "daily", prompt: "Do it.", notifyMode: "never"), triggerSummaries: [], grantsSummary: nil, takenNames: [])
        XCTAssertEqual(never.draft.notifyMode, .never)
        XCTAssertNil(confirm.missingField)
        let noPrompt = AgentDraftConfirm.make(AgentDraftResult(title: "Daily", name: "daily", prompt: ""), triggerSummaries: [], grantsSummary: nil, takenNames: [])
        XCTAssertEqual(noPrompt.missingField, .instruction)
        let noTitle = AgentDraftConfirm.make(AgentDraftResult(title: "", name: "", prompt: "Do it."), triggerSummaries: [], grantsSummary: nil, takenNames: [])
        XCTAssertEqual(noTitle.missingField, .title)
        XCTAssertFalse(noTitle.canCreate)
    }

    func testLeavingAPageWithUnsavedWorkAsksFirst() {
        let guardian = NavigationGuard()
        var moved = 0
        guardian.run { moved += 1 }
        XCTAssertEqual(moved, 1, "nothing registered: the move goes ahead")
        var discarded = false
        guardian.register(hasUnsavedWork: { true }, discard: { discarded = true })
        guardian.run { moved += 1 }
        XCTAssertEqual(moved, 1)
        XCTAssertTrue(guardian.isAsking)
        guardian.cancel()
        XCTAssertFalse(guardian.isAsking)
        XCTAssertEqual(moved, 1, "Keep editing does not move")
        guardian.run { moved += 1 }
        guardian.confirm()
        XCTAssertEqual(moved, 2)
        XCTAssertTrue(discarded)
        guardian.unregister()
        guardian.run { moved += 1 }
        XCTAssertEqual(moved, 3)
    }
}
