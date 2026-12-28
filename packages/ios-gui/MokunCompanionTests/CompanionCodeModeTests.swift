import XCTest
@testable import MokunCompanion

/// Code chats on the phone: the surface URL, the proxy's refusals, the wake-and-retry plan, the code
/// project list, the approval choices and what a row of each kind of chat offers. Invented data only.
final class CompanionCodeModeTests: XCTestCase {
    private func sessions(_ json: String) throws -> [SessionSummary] {
        try JSONDecoder().decode([SessionSummary].self, from: Data(json.utf8))
    }

    private func ask(_ json: String) throws -> PendingPermission {
        try JSONDecoder().decode(PendingPermission.self, from: Data(json.utf8))
    }

    // MARK: - Surface

    func testTheCodeSurfaceHangsOffTheHostUnderItsProjectId() throws {
        let host = try XCTUnwrap(URL(string: "https://mac.example.ts.net:7443"))
        XCTAssertEqual(RuntimeSurface.chat.baseURL(host: host), host)
        XCTAssertEqual(
            RuntimeSurface.code(projectId: "ab12cd").baseURL(host: host).absoluteString,
            "https://mac.example.ts.net:7443/code/ab12cd")
        XCTAssertEqual(RuntimeSurface.code(projectId: "").baseURL(host: host), host)
        XCTAssertEqual(RuntimeSurface.code(projectId: "ab12cd").codeProjectId, "ab12cd")
    }

    // MARK: - Refusals, waking: `contracts/companion-link.json`

    private struct LinkContract: Decodable {
        struct Refusal: Decodable { let name: String; let status: Int; let body: String; let expected: String; let startable: Bool }
        struct Answer: Decodable { let name: String; let status: Int?; let body: String?; let expected: String }
        struct Expect: Decodable {
            let step: String?
            let retryAfter: Double?
            let after: Double?
            let phase: String?
        }
        struct Step: Decodable {
            let op: String
            let kind: String?
            let answer: String?
            let expect: ExpectValue?
        }
        struct Machine: Decodable { let name: String; let steps: [Step] }
        struct Wake: Decodable { let maxAttempts: Int; let rewakeEvery: Int; let machine: [Machine] }
        let refusal: [Refusal]
        let wakeAnswer: [Answer]
        let wake: Wake
    }

    /// What a machine step expects: a step, a phase name, a count or nothing.
    private enum ExpectValue: Decodable, Equatable {
        case none
        case count(Int)
        case phase(String)
        case step(kind: String, seconds: Double?, phase: String?)

        init(from decoder: Decoder) throws {
            let c = try decoder.singleValueContainer()
            if c.decodeNil() { self = .none }
            else if let v = try? c.decode(Int.self) { self = .count(v) }
            else if let v = try? c.decode(String.self) { self = .phase(v) }
            else {
                let e = try c.decode(LinkContract.Expect.self)
                self = .step(kind: e.step ?? "", seconds: e.retryAfter ?? e.after, phase: e.phase)
            }
        }
    }

    private func loadLinkContract() throws -> LinkContract {
        // MokunCompanionTests → ios-gui → packages → repo root
        let url = URL(fileURLWithPath: #filePath)
            .deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent()
            .deletingLastPathComponent()
            .appendingPathComponent("contracts/companion-link.json")
        return try JSONDecoder().decode(LinkContract.self, from: Data(contentsOf: url))
    }

    private func phase(_ name: String) throws -> CodeSurfacePhase {
        switch name {
        case "disabled": return .disabled
        case "couldNotStart": return .couldNotStart
        case "unreachable": return .unreachable
        default: throw XCTSkip("unknown phase \(name)")
        }
    }

    private func refusal(_ kind: String) throws -> SurfaceRefusal {
        switch kind {
        case "codeChatsDisabled": return .codeChatsDisabled
        case "runtimeNotRunning": return .runtimeNotRunning
        case "runtimeUnhealthy": return .runtimeUnhealthy
        case "other": return .other(status: 502)
        default: throw XCTSkip("unknown refusal \(kind)")
        }
    }

    func testEveryProxyRefusalOfTheContract() throws {
        for item in try loadLinkContract().refusal {
            let decoded = SurfaceRefusal.decode(status: item.status, body: Data(item.body.utf8))
            let name: String
            switch decoded {
            case .codeChatsDisabled: name = "codeChatsDisabled"
            case .runtimeNotRunning: name = "runtimeNotRunning"
            case .runtimeUnhealthy: name = "runtimeUnhealthy"
            case .other(let status): name = "other:\(status)"
            }
            XCTAssertEqual(name, item.expected, item.name)
            XCTAssertEqual(decoded.isStartable, item.startable, item.name)
        }
    }

    func testEveryWakeAnswerOfTheContract() throws {
        for item in try loadLinkContract().wakeAnswer {
            let answer = WakeAnswer.decode(reply: item.body.map { Data($0.utf8) }, status: item.status)
            XCTAssertEqual("\(answer)", item.expected, item.name)
        }
    }

    func testTheWakeMachineFollowsTheContract() throws {
        let wake = try loadLinkContract().wake
        XCTAssertEqual(CodeWakeMachine.maxAttempts, wake.maxAttempts)
        XCTAssertEqual(CodeWakeMachine.rewakeEvery, wake.rewakeEvery)
        for script in wake.machine {
            var machine = CodeWakeMachine()
            for (index, step) in script.steps.enumerated() {
                let label = "\(script.name), step \(index + 1)"
                switch step.op {
                case "refusal":
                    let result = machine.onRefusal(try refusal(try XCTUnwrap(step.kind)))
                    switch (result, step.expect) {
                    case (.wake(let after), .step("wake", let seconds, _)?): XCTAssertEqual(after, seconds, label)
                    case (.retry(let after), .step("retry", let seconds, _)?): XCTAssertEqual(after, seconds, label)
                    case (.finish(let phase), .step("finish", _, let name?)?): XCTAssertEqual(phase, try self.phase(name), label)
                    default: XCTFail("\(label): got \(result)")
                    }
                case "afterWake":
                    let answer: WakeAnswer
                    switch try XCTUnwrap(step.answer) {
                    case "live": answer = .live
                    case "waking": answer = .waking
                    case "disabled": answer = .disabled
                    case "unknown": answer = .unknown
                    default: answer = .unsupported
                    }
                    switch step.expect {
                    case .phase(let name)?: XCTAssertEqual(machine.afterWake(answer), try phase(name), label)
                    default: XCTAssertNil(machine.afterWake(answer), label)
                    }
                case "attempts":
                    if case .count(let n)? = step.expect { XCTAssertEqual(machine.attempts, n, label) }
                case "reset":
                    machine.reset()
                default:
                    XCTFail("unknown op \(step.op)")
                }
            }
        }
    }

    // MARK: - Code projects and waking

    func testTheCodeListDecodesAndAnOlderMacReadsAsNone() {
        let reply = Data(#"{"result":{"enabled":true,"projects":[{"projectId":"a1","name":"orbit-api","live":true},{"projectId":"","name":"x"},{"projectId":"b2","name":"quill-web"}]}}"#.utf8)
        let decoded = CodeProjectsReply.decode(reply: reply)
        XCTAssertEqual(decoded.projects.map(\.name), ["orbit-api", "quill-web"])
        XCTAssertEqual(decoded.projects.map(\.live), [true, false])
        XCTAssertTrue(decoded.showsInDrawer)
        XCTAssertFalse(CodeProjectsReply.decode(reply: Data(#"{"error":{"message":"Method not allowed"}}"#.utf8)).showsInDrawer)
        XCTAssertFalse(CodeProjectsReply.decode(reply: nil).showsInDrawer)
        let off = CodeProjectsReply.decode(reply: Data(#"{"result":{"enabled":false,"projects":[{"projectId":"a1","name":"n","live":true}]}}"#.utf8))
        XCTAssertFalse(off.showsInDrawer)
    }

    func testOnlyAVerdictReplacesTheRememberedRepos() {
        for status in [200, 403, 404] { XCTAssertTrue(CodeProjectsReply.isVerdict(status: status), "\(status)") }
        for status in [0, 401, 429, 500, 502, 503] { XCTAssertFalse(CodeProjectsReply.isVerdict(status: status), "\(status)") }
    }

    // MARK: - Rows

    func testCodeChatsAreClassifiedAndKeptOutOfTheProjectGroups() throws {
        let rows = try sessions(#"""
        [{"id":"c1","title":"Fix retries","projectId":"a1","projectName":"orbit-api","kind":"code","updatedAt":2000},
         {"id":"n1","title":"Trip","projectId":"trip","projectName":"Trip","kind":"chat","updatedAt":1000}]
        """#)
        XCTAssertEqual(rows.map(\.isCode), [true, false])
        XCTAssertEqual(rows[0].codeProject, CodeProject(projectId: "a1", name: "orbit-api", live: false))
        XCTAssertNil(rows[1].codeProject)
        let catalog = [ChatProjectEntry(id: "trip", name: "Trip")]
        let kept = ChatProjectCatalog.reconcile(rows, catalog: catalog)
        XCTAssertEqual(kept.map(\.id), ["c1", "n1"], "a repo is not a chat project, its chats stay")
        let groups = ChatProjectCatalog.groups(sessions: kept, catalog: catalog)
        XCTAssertEqual(groups.map(\.id), ["trip"], "no repo group appears among the chat projects")
    }

    func testTheRepoPageListsItsChatsAndNoArchivedCodeChats() throws {
        let rows = try sessions(#"""
        [{"id":"c1","projectId":"a1","kind":"code","updatedAt":2000},
         {"id":"c2","projectId":"b2","kind":"code","updatedAt":2000},
         {"id":"c3","projectId":"a1","kind":"code","updatedAt":2000,"archivedAt":3000}]
        """#)
        let layout = ChatsListLayout.make(sessions: rows, scope: .project("a1"))
        XCTAssertEqual(layout.rows.map(\.id), ["c1"])
        XCTAssertEqual(layout.archivedCount, 0)
        XCTAssertTrue(ChatsListLayout.archived(rows).isEmpty)
    }

    func testACodeRowOffersNoChatRuntimeActions() throws {
        let code = try XCTUnwrap(sessions(#"[{"id":"c1","projectId":"a1","kind":"code"}]"#).first)
        XCTAssertTrue(ChatRowPolicy.leadingSwipe(for: code).isEmpty)
        XCTAssertTrue(ChatRowPolicy.trailingSwipe(for: code).isEmpty)
        XCTAssertTrue(ChatRowPolicy.contextMenu(for: code).isEmpty)
        let chat = try XCTUnwrap(sessions(#"[{"id":"n1","kind":"chat"}]"#).first)
        XCTAssertFalse(ChatRowPolicy.trailingSwipe(for: chat).isEmpty)
    }

    func testACodeDraftIsAPlaceholderOfItsRepo() {
        let draft = DraftChat(codeProject: CodeProject(projectId: "a1", name: "orbit-api", live: true))
        let row = ChatDraftPolicy.placeholder(for: draft, genericRoot: "/ignored")
        XCTAssertEqual(row.kind, "code")
        XCTAssertEqual(row.projectId, "a1")
        XCTAssertEqual(row.projectName, "orbit-api")
        XCTAssertNil(row.workspaceRoot)
    }

    // MARK: - Approval choices

    func testAnAskOffersTheScopesTheRuntimeShippedInItsOrder() throws {
        let plain = try ask(#"{"toolCallId":"t1","toolName":"shell_exec","reason":"run","command":"git status"}"#)
        XCTAssertEqual(ApprovalChoices.make(for: plain).remember, [])
        let prefixed = try ask(#"""
        {"toolCallId":"t1","toolName":"shell_exec","reason":"run","command":"git status && ls",
         "presentation":{"title":"Run this command?","subtitle":"shell exec","preview":"git status && ls","alwaysLabel":"Always",
          "alwaysOptions":[
           {"id":"rule","kind":"rule","label":"git: for this chat only","help":"h","value":"session-shell:[\"git\"]"},
           {"id":"prefix","kind":"prefix","label":"Commands starting with git status and 1 more","help":"h","value":"git status","values":["git status","ls"]}]}}
        """#)
        let choices = ApprovalChoices.make(for: prefixed)
        XCTAssertEqual(choices.remember.map(\.kind), [.rule, .prefix])
        XCTAssertEqual(choices.remember[1].names, ["git status", "ls"])
        XCTAssertNil(choices.directRemember, "two scopes need the menu")
        XCTAssertFalse(choices.denyIsDefault)
        XCTAssertEqual(prefixed.presentation?.preview, "git status && ls")
    }

    func testARememberedCommandCarriesHowFarItReaches() throws {
        let scoped = PermissionAlwaysOption(
            id: "prefix", kind: .prefix, label: "In this project: npm test", help: "h", value: "npm test",
            values: ["npm test"], scope: "project")
        let params = CompanionAPI.allowCommandsParams(scoped, toolCallId: "t1")
        XCTAssertEqual(params["scope"] as? String, "project")
        XCTAssertEqual(params["toolCallId"] as? String, "t1")
        let older = PermissionAlwaysOption(id: "prefix", kind: .prefix, label: "npm test", help: "h", value: "npm test")
        XCTAssertEqual(Array(CompanionAPI.allowCommandsParams(older, toolCallId: "t1").keys), ["prefixes"])
    }

    func testAnMcpToolOffersItselfAndKeepsTheRuntimesLabel() throws {
        let mcp = try ask(#"""
        {"toolCallId":"t","toolName":"mcp_ledger__post_entry","reason":"Post an entry",
         "presentation":{"title":"Approval needed","subtitle":"Ledger · Post Entry","preview":"Post an entry","alwaysLabel":"Always",
          "alwaysOptions":[{"id":"mcpTool","kind":"mcpTool","label":"This tool: Ledger · Post Entry","help":"h",
           "value":"mcp_ledger__post_entry","values":["mcp_ledger__post_entry"]}]}}
        """#)
        let choices = ApprovalChoices.make(for: mcp)
        XCTAssertEqual(choices.remember.first?.kind, .mcpTool)
        XCTAssertEqual(choices.remember.first?.names, ["mcp_ledger__post_entry"])
        XCTAssertEqual(choices.directRemember?.kind, .mcpTool, "one scope is granted on the first tap")
        XCTAssertEqual(mcp.presentation?.subtitle, "Ledger · Post Entry")
    }

    func testAFolderIsOfferedAsTheLabelThePhoneSendsBack() throws {
        let folder = try ask(#"""
        {"toolCallId":"t","toolName":"write_file","reason":"Write notes.md","rememberPathPrefix":"../notes",
         "presentation":{"title":"Write outside the project","subtitle":"../notes","preview":"Write notes.md","alwaysLabel":"Always",
          "alwaysOptions":[{"id":"path","kind":"path","label":"Anything inside ../notes","help":"h","value":"../notes"}]}}
        """#)
        XCTAssertEqual(ApprovalChoices.make(for: folder).remember.map(\.value), ["../notes"])
    }

    func testFlaggedAsksOfferNoRememberAndSecretWritesNoAllow() throws {
        let flagged = try ask(#"""
        {"toolCallId":"t","toolName":"shell_exec","reason":"r","command":"rm -rf build","safetyWarning":"Deletes files","safetyLevel":"destructive",
         "presentation":{"title":"Run this command?","subtitle":"shell exec","preview":"rm -rf build","alwaysLabel":"Always","alwaysOptions":[]}}
        """#)
        let choices = ApprovalChoices.make(for: flagged)
        XCTAssertEqual(choices.kind, .command)
        XCTAssertTrue(choices.canAllow)
        XCTAssertTrue(choices.denyIsDefault)
        XCTAssertTrue(choices.remember.isEmpty)
        let secret = try ask(#"{"toolCallId":"t","toolName":"shell_exec","reason":"r","safetyWarning":"Writes a secret","safetyLevel":"secret_write"}"#)
        XCTAssertEqual(ApprovalChoices.make(for: secret).kind, .refused)
        XCTAssertFalse(ApprovalChoices.make(for: secret).canAllow)
        let dry = try ask(#"{"toolCallId":"t","toolName":"mcp_ledger__post_entry","reason":"Post","dryRun":{"hint":"reads"}}"#)
        XCTAssertEqual(ApprovalChoices.make(for: dry).kind, .dryRun)
        XCTAssertTrue(ApprovalChoices.make(for: dry).remember.isEmpty)
    }

    func testAReshapedOptionalFieldNeverBreaksTheAsk() throws {
        let odd = try ask(#"{"toolCallId":"t","toolName":"shell_exec","reason":"r","rememberRule":"nope","dryRun":3,"suggestedPrefixes":{"a":1}}"#)
        XCTAssertNil(odd.rememberRule)
        XCTAssertNil(odd.dryRun)
        XCTAssertNil(odd.suggestedPrefixes)
        XCTAssertEqual(odd.toolCallId, "t")
    }

    // MARK: - Answers

    func testResolveParamsCarryARememberValueOnlyWhenAllowing() {
        let allow = CompanionAPI.resolvePermissionParams(allowed: true, toolCallId: "t", rememberPathPrefix: "../n", rememberRule: "r")
        XCTAssertEqual(allow["rememberPathPrefix"] as? String, "../n")
        XCTAssertEqual(allow["rememberRule"] as? String, "r")
        let deny = CompanionAPI.resolvePermissionParams(allowed: false, toolCallId: "t", rememberPathPrefix: "../n", rememberRule: "r")
        XCTAssertNil(deny["rememberPathPrefix"])
        XCTAssertNil(deny["rememberRule"])
        XCTAssertEqual(CompanionAPI.resolvePermissionParams(allowed: true, toolCallId: nil)["toolCallId"] == nil, true)
    }

    func testTheEditsModeOptionIsSentAsRememberModeOnAnAllowOnly() throws {
        let group = try ask(#"""
        {"toolCallId":"m1","toolCallIds":["m1","m2"],"toolName":"workspace_move","reason":"move a to b",
         "presentation":{"title":"Apply 2 changes?","subtitle":"Approval mode: Ask before edits","preview":"move a to b\nmove c to d",
          "alwaysLabel":"Allow edits in this chat",
          "alwaysOptions":[{"id":"mode","kind":"mode","label":"Allow edits in this chat","help":"h","value":"accept-edits"}]}}
        """#)
        let option = try XCTUnwrap(ApprovalChoices.make(for: group).remember.first)
        XCTAssertEqual(option.kind, .mode)
        let allow = CompanionAPI.resolvePermissionParams(allowed: true, toolCallId: group.toolCallId, rememberMode: option.value)
        XCTAssertEqual(allow["rememberMode"] as? String, "accept-edits")
        XCTAssertEqual(allow["toolCallId"] as? String, "m1")
        XCTAssertNil(CompanionAPI.resolvePermissionParams(allowed: false, toolCallId: "m1", rememberMode: "accept-edits")["rememberMode"])
    }

    func testAnswerOutcomesDistinguishStaleFromFailure() {
        func outcome(_ body: String, _ status: Int = 200) -> ApprovalOutcome {
            CompanionAPI.outcome(ofResolveReply: Data(body.utf8), status: status)
        }
        XCTAssertEqual(outcome(#"{"result":{"success":true}}"#), .answered)
        XCTAssertEqual(outcome(#"{"result":{"success":false,"error":"stale_ask"}}"#), .stale)
        XCTAssertEqual(outcome(#"{"result":{"success":false,"reason":"nothing_pending"}}"#), .failed(reason: "nothing_pending"))
        XCTAssertEqual(CompanionAPI.outcome(ofResolveReply: nil, status: nil), .failed(reason: "no_reply"))
    }

    func testCheckpointRepliesRefuseOnlyWhenTheyDo() {
        func refusal(_ body: String?, _ status: Int? = 200) -> String? {
            CompanionAPI.refusal(ofCheckpointReply: body.map { Data($0.utf8) }, status: status)
        }
        XCTAssertNil(refusal(#"{"result":{"success":true,"outcome":"restored"}}"#))
        XCTAssertNil(refusal(#"{"result":{}}"#), "rewindTo answers with a bare result")
        XCTAssertEqual(refusal(#"{"result":{"success":false,"reason":"newer_write"}}"#), "newer_write")
        XCTAssertEqual(refusal(nil, nil), "no_reply")
        XCTAssertEqual(refusal("{}", 403), "status_403")
    }

    func testFullAutoAsksOnlyTheFirstTime() {
        XCTAssertTrue(FullAutoConsent.needsConfirmation(picking: .fullAuto, current: .acceptEdits, acknowledged: false))
        XCTAssertFalse(FullAutoConsent.needsConfirmation(picking: .fullAuto, current: .acceptEdits, acknowledged: true))
        XCTAssertFalse(FullAutoConsent.needsConfirmation(picking: .ask, current: .acceptEdits, acknowledged: false))
        XCTAssertFalse(FullAutoConsent.needsConfirmation(picking: .fullAuto, current: .fullAuto, acknowledged: false))
    }

    // MARK: - Activity of code chats (drawer badges, notifications)

    func testARepoRowShowsTheMostUrgentStateOfItsChatsOnly() throws {
        let rows = try sessions(#"""
        [{"id":"c1","projectId":"a1","kind":"code"},{"id":"c2","projectId":"a1","kind":"code"},
         {"id":"c3","projectId":"b2","kind":"code"},{"id":"n1","projectId":"a1","kind":"chat"}]
        """#)
        let repo = CodeProject(projectId: "a1", name: "orbit-api", live: true)
        let state: [String: CompanionSessionActivity] = [
            "c1": CompanionSessionActivity(status: .running, generating: true),
            "c2": CompanionSessionActivity(status: .waitingPermission, pendingPermission: true),
            "c3": CompanionSessionActivity(status: .waitingInput, pendingUserInput: true),
            "n1": CompanionSessionActivity(status: .waitingInput, pendingUserInput: true)
        ]
        XCTAssertEqual(CodeRepoActivity.indicator(for: repo, sessions: rows, activity: state), .needsApproval)
        XCTAssertEqual(
            CodeRepoActivity.indicator(for: repo, sessions: rows, activity: ["c1": CompanionSessionActivity(status: .running, generating: true)]),
            .running)
        XCTAssertNil(CodeRepoActivity.indicator(for: repo, sessions: rows, activity: [:]))
        XCTAssertNil(CodeRepoActivity.indicator(for: repo, sessions: rows, activity: nil))
    }

    func testACodeChatsApprovalNotifiesLikeAnyChatsAndFollowsTheTitle() throws {
        let rows = try sessions(#"[{"id":"c1","title":"Fix retries","projectId":"a1","kind":"code"}]"#)
        var asking = CompanionChatRow(); asking.pendingPermission = true
        var finished = CompanionChatRow(); finished.generating = true
        let ask = CompanionNotificationPlanner.plan(
            previous: CompanionNotificationSnapshot(), next: snapshot(["c1": asking]), agentSessionIds: [],
            level: .all, appIsActive: false, displayedSessionId: nil, titleOf: { id in rows.first { $0.id == id }?.title })
        XCTAssertEqual(ask.post.map(\.sessionId), ["c1"])
        XCTAssertTrue(ask.post[0].body.contains("Fix retries"))
        let done = CompanionNotificationPlanner.plan(
            previous: snapshot(["c1": finished]), next: CompanionNotificationSnapshot(), agentSessionIds: [],
            level: .all, appIsActive: false, displayedSessionId: nil, titleOf: { _ in "Fix retries" })
        XCTAssertEqual(done.post.map(\.id), [CompanionNotificationPlanner.runIdentifier("c1")])
    }

    private func snapshot(_ chats: [String: CompanionChatRow]) -> CompanionNotificationSnapshot {
        var snapshot = CompanionNotificationSnapshot()
        snapshot.chats = chats
        return snapshot
    }

    func testATappedNotificationOpensACodeChatOnItsRepoSurface() throws {
        let rows = try sessions(#"""
        [{"id":"c1","title":"Fix retries","projectId":"a1","projectName":"orbit-api","kind":"code"},
         {"id":"n1","title":"Trip","kind":"chat"}]
        """#)
        guard case .chat(let code)? = ChatShellPolicy.notificationTarget(sessionId: "c1", sessions: rows) else {
            return XCTFail("a known chat opens from its row")
        }
        XCTAssertEqual(code.codeProject, CodeProject(projectId: "a1", name: "orbit-api", live: false))
        XCTAssertNil(ChatShellPolicy.notificationTarget(sessionId: "gone", sessions: rows), "unknown until the list is refreshed")
    }

    func testTheShellNamesTheCodeChatTheUserIsReading() throws {
        let rows = try sessions(#"[{"id":"c1","projectId":"a1","kind":"code"},{"id":"n1","kind":"chat"}]"#)
        XCTAssertEqual(ChatShellPolicy.shownCodeSessionId(.chat(rows[0])), "c1")
        XCTAssertNil(ChatShellPolicy.shownCodeSessionId(.chat(rows[1])))
        XCTAssertNil(ChatShellPolicy.shownCodeSessionId(.draft(DraftChat())))
    }
}
