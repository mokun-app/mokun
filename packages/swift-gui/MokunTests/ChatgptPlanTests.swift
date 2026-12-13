import XCTest
@testable import Mokun

@MainActor
private final class StubChatgptPlanAPI: ChatgptPlanAPI {
    /// Answers of `getChatgptPlanStatus` in order; the last one repeats.
    var statusQueue: [ChatgptPlanStatus] = [.signedOut]
    var startResult = ChatgptPlanStatus(state: .signingIn)
    var cancelResult = ChatgptPlanStatus.signedOut
    var signOutResult = ChatgptPlanSignOutResult(status: .signedOut, revoked: true)
    var failure: Error?
    private(set) var statusCalls = 0
    private(set) var startCalls: [Bool] = []

    func getChatgptPlanStatus() async throws -> ChatgptPlanStatus {
        statusCalls += 1
        if let failure { throw failure }
        return statusQueue.count > 1 ? statusQueue.removeFirst() : statusQueue[0]
    }

    func startChatgptPlanSignIn(openBrowser: Bool) async throws -> ChatgptPlanStatus {
        startCalls.append(openBrowser)
        if let failure { throw failure }
        return startResult
    }

    func cancelChatgptPlanSignIn() async throws -> ChatgptPlanStatus { cancelResult }

    func signOutChatgptPlan() async throws -> ChatgptPlanSignOutResult { signOutResult }
}

private struct StubFailure: LocalizedError {
    var errorDescription: String? { "runtime unreachable" }
}

@MainActor
final class ChatgptPlanTests: XCTestCase {
    private func decodeStatus(_ json: String) throws -> ChatgptPlanStatus {
        try JSONDecoder().decode(ChatgptPlanStatus.self, from: Data(json.utf8))
    }

    // MARK: - Decoding

    func testDecodesASignedInStatus() throws {
        let status = try decodeStatus(#"""
        {"state":"signed_in","email":"ada@example.com","planUsageEnabled":true,"error":null,
         "usageUrl":"https://chatgpt.com/settings/usage"}
        """#)
        XCTAssertEqual(status.state, .signedIn)
        XCTAssertEqual(status.email, "ada@example.com")
        XCTAssertTrue(status.planUsageEnabled)
        XCTAssertNil(status.error)
        XCTAssertEqual(status.usageURL?.absoluteString, "https://chatgpt.com/settings/usage")
    }

    func testDecodesEveryKnownState() throws {
        let expected: [(String, ChatgptPlanState)] = [
            ("signed_out", .signedOut), ("signing_in", .signingIn),
            ("signed_in", .signedIn), ("needs_reauth", .needsReauth)
        ]
        for (raw, state) in expected {
            let json = #"{"state":"\#(raw)","planUsageEnabled":false,"usageUrl":"https://chatgpt.com/settings/usage"}"#
            XCTAssertEqual(try decodeStatus(json).state, state, raw)
        }
    }

    func testAnUnknownStateDecodesInsteadOfFailing() throws {
        let status = try decodeStatus(#"{"state":"throttled","planUsageEnabled":false,"error":"Try later","usageUrl":"https://chatgpt.com/settings/usage"}"#)
        XCTAssertEqual(status.state, .unknown)
        XCTAssertEqual(status.error, "Try later")
        XCTAssertFalse(ChatgptPlanViewModel().canFetchModels)
    }

    func testMissingFieldsFallBackToSafeDefaults() throws {
        let status = try decodeStatus(#"{"state":"signed_out"}"#)
        XCTAssertEqual(status, .signedOut)
        XCTAssertFalse(status.planUsageEnabled)
        XCTAssertEqual(status.usageUrl, ChatgptPlanStatus.defaultUsageUrl)
    }

    func testDecodesTheSignOutResult() throws {
        let json = #"{"status":{"state":"signed_out","planUsageEnabled":false,"usageUrl":"https://chatgpt.com/settings/usage"},"revoked":false}"#
        let result = try JSONDecoder().decode(ChatgptPlanSignOutResult.self, from: Data(json.utf8))
        XCTAssertEqual(result.status.state, .signedOut)
        XCTAssertFalse(result.revoked)
    }

    func testOnlyHttpsUsagePagesOpen() {
        XCTAssertNotNil(ChatgptPlanStatus(state: .signedIn).usageURL)
        XCTAssertNil(ChatgptPlanStatus(state: .signedIn, usageUrl: "file:///etc/hosts").usageURL)
        XCTAssertNil(ChatgptPlanStatus(state: .signedIn, usageUrl: "http://chatgpt.com/settings/usage").usageURL)
        XCTAssertNil(ChatgptPlanStatus(state: .signedIn, usageUrl: "").usageURL)
    }

    func testProviderRowCarriesTheSignInKind() throws {
        let json = Data(#"""
        [{"id":"chatgpt","name":"ChatGPT","description":"","isLocal":false,"requiresApiKey":false,
          "defaultBaseUrl":"https://api.openai.com/v1","docsUrl":null,"isActive":false,"signIn":"chatgpt-plan"},
         {"id":"openai","name":"OpenAI","description":"","isLocal":false,"requiresApiKey":true,
          "defaultBaseUrl":"https://api.openai.com/v1","docsUrl":null,"isActive":false}]
        """#.utf8)
        let rows = try JSONDecoder().decode([ProviderInfo].self, from: json)
        XCTAssertTrue(rows[0].usesChatgptPlanSignIn)
        XCTAssertFalse(rows[1].usesChatgptPlanSignIn)
        XCTAssertTrue(ProviderDef(info: rows[0]).usesChatgptPlanSignIn)
        XCTAssertFalse(ProviderDef(info: rows[1]).usesChatgptPlanSignIn)
    }

    func testSignInUrlKeepsOnlyHttpsAddresses() throws {
        let base = #"{"state":"signing_in","planUsageEnabled":false,"usageUrl":"https://chatgpt.com/settings/usage""#
        let https = try decodeStatus(base + #","signInUrl":"https://auth.example.com/authorize?state=abc"}"#)
        XCTAssertEqual(https.signInUrl, "https://auth.example.com/authorize?state=abc")
        XCTAssertNil(try decodeStatus(base + #","signInUrl":"http://auth.example.com/authorize"}"#).signInUrl)
        XCTAssertNil(try decodeStatus(base + #","signInUrl":"javascript:alert(1)"}"#).signInUrl)
        XCTAssertNil(try decodeStatus(base + #","signInUrl":"not a url"}"#).signInUrl)
        XCTAssertNil(try decodeStatus(base + #","signInUrl":null}"#).signInUrl)
        XCTAssertNil(try decodeStatus(base + "}").signInUrl)
    }

    func testCopyingTheLinkStartsWithoutABrowserWhenNothingIsRunning() async {
        let api = StubChatgptPlanAPI()
        api.startResult = ChatgptPlanStatus(state: .signingIn, signInUrl: "https://auth.example.com/authorize?state=abc")
        let vm = ChatgptPlanViewModel()
        vm.pollInterval = .milliseconds(500)
        let link = await vm.signInLink(api: api)
        XCTAssertEqual(link, "https://auth.example.com/authorize?state=abc")
        XCTAssertEqual(api.startCalls, [false])
        XCTAssertEqual(vm.status.state, .signingIn)
        vm.stopPolling()
    }

    func testCopyingWhileSigningInReusesTheRunningLink() async {
        let api = StubChatgptPlanAPI()
        api.startResult = ChatgptPlanStatus(state: .signingIn, signInUrl: "https://auth.example.com/authorize?state=abc")
        let vm = ChatgptPlanViewModel()
        vm.pollInterval = .milliseconds(500)
        await vm.signIn(api: api)
        let link = await vm.signInLink(api: api)
        XCTAssertEqual(link, "https://auth.example.com/authorize?state=abc")
        XCTAssertEqual(api.startCalls, [true], "no second start call")
        vm.stopPolling()
    }

    func testCopyWithoutALinkInTheAnswerYieldsNothing() async {
        let api = StubChatgptPlanAPI()
        api.startResult = ChatgptPlanStatus(state: .signedOut, error: "Port busy")
        let vm = ChatgptPlanViewModel()
        let link = await vm.signInLink(api: api)
        XCTAssertNil(link)
        XCTAssertEqual(vm.status.error, "Port busy")
    }

    // MARK: - Fetch gating

    func testFetchModelsWaitsForTheSignInOnlyForSignInProviders() {
        let providers = ProvidersViewModel()
        let chatgpt = ProviderDef(
            id: "chatgpt", name: "ChatGPT", icon: .system("plus"), isLocal: false, requiresApiKey: false,
            defaultBaseUrl: "https://api.openai.com/v1", docsUrl: nil, signIn: chatgptPlanSignInKind
        )
        let keyed = ProviderDef(
            id: "openai", name: "OpenAI", icon: .system("plus"), isLocal: false, requiresApiKey: true,
            defaultBaseUrl: "https://api.openai.com/v1", docsUrl: nil
        )
        let api = StubChatgptPlanAPI()
        XCTAssertFalse(providers.canFetchModels(for: chatgpt))
        XCTAssertTrue(providers.canFetchModels(for: keyed))
        providers.chatgptPlan.apply(ChatgptPlanStatus(state: .signedIn, planUsageEnabled: true), api: api)
        XCTAssertTrue(providers.canFetchModels(for: chatgpt))
        providers.chatgptPlan.apply(ChatgptPlanStatus(state: .needsReauth), api: api)
        XCTAssertFalse(providers.canFetchModels(for: chatgpt))
        providers.cancelPendingWork()
    }

    // MARK: - State handling

    func testRefreshAppliesTheRuntimeStatus() async {
        let api = StubChatgptPlanAPI()
        api.statusQueue = [ChatgptPlanStatus(state: .signedIn, email: "ada@example.com", planUsageEnabled: true)]
        let vm = ChatgptPlanViewModel()
        await vm.refresh(api: api)
        XCTAssertEqual(vm.status.email, "ada@example.com")
        XCTAssertTrue(vm.canFetchModels)
        XCTAssertNil(vm.errorMessage)
    }

    func testSignInPollsUntilTheBrowserFlowFinishesThenStops() async {
        let api = StubChatgptPlanAPI()
        api.statusQueue = [
            ChatgptPlanStatus(state: .signingIn),
            ChatgptPlanStatus(state: .signedIn, email: "ada@example.com", planUsageEnabled: true)
        ]
        let vm = ChatgptPlanViewModel()
        vm.pollInterval = .milliseconds(10)
        await vm.signIn(api: api)
        XCTAssertEqual(vm.status.state, .signingIn)
        await waitUntil { vm.status.state == .signedIn }
        XCTAssertEqual(vm.status.state, .signedIn)
        let calls = api.statusCalls
        try? await Task.sleep(for: .milliseconds(80))
        XCTAssertEqual(api.statusCalls, calls, "polling stops once the state left signing_in")
    }

    func testCancelStopsPollingAndShowsSignedOut() async {
        let api = StubChatgptPlanAPI()
        api.statusQueue = [ChatgptPlanStatus(state: .signingIn)]
        let vm = ChatgptPlanViewModel()
        vm.pollInterval = .milliseconds(10)
        await vm.signIn(api: api)
        await waitUntil { api.statusCalls >= 2 }
        await vm.cancelSignIn(api: api)
        XCTAssertEqual(vm.status.state, .signedOut)
        let calls = api.statusCalls
        try? await Task.sleep(for: .milliseconds(80))
        XCTAssertEqual(api.statusCalls, calls)
    }

    func testStopPollingEndsTheLoopWhileSigningIn() async {
        let api = StubChatgptPlanAPI()
        api.statusQueue = [ChatgptPlanStatus(state: .signingIn)]
        let vm = ChatgptPlanViewModel()
        vm.pollInterval = .milliseconds(10)
        await vm.signIn(api: api)
        await waitUntil { api.statusCalls >= 1 }
        vm.stopPolling()
        try? await Task.sleep(for: .milliseconds(30))
        let calls = api.statusCalls
        try? await Task.sleep(for: .milliseconds(80))
        XCTAssertEqual(api.statusCalls, calls)
    }

    func testSignOutRemembersAFailedRevocation() async {
        let api = StubChatgptPlanAPI()
        api.signOutResult = ChatgptPlanSignOutResult(status: .signedOut, revoked: false)
        let vm = ChatgptPlanViewModel()
        vm.apply(ChatgptPlanStatus(state: .signedIn, planUsageEnabled: true), api: api)
        await vm.signOut(api: api)
        XCTAssertEqual(vm.status.state, .signedOut)
        XCTAssertFalse(vm.lastSignOutRevoked)
        await vm.signIn(api: api)
        XCTAssertTrue(vm.lastSignOutRevoked, "a new sign-in clears the revocation note")
        vm.stopPolling()
    }

    func testATransportFailureKeepsTheStatusAndShowsTheMessage() async {
        let api = StubChatgptPlanAPI()
        let vm = ChatgptPlanViewModel()
        vm.apply(ChatgptPlanStatus(state: .signedIn, planUsageEnabled: true), api: api)
        api.failure = StubFailure()
        await vm.refresh(api: api)
        XCTAssertEqual(vm.status.state, .signedIn)
        XCTAssertEqual(vm.errorMessage, "runtime unreachable")
        api.failure = nil
        await vm.refresh(api: api)
        XCTAssertNil(vm.errorMessage)
    }

    func testOnlyAHostedProviderOffersAKeyPage() {
        func def(id: String, local: Bool) -> ProviderDef {
            ProviderDef(id: id, name: id, icon: .system("cpu"), isLocal: local, requiresApiKey: !local,
                        defaultBaseUrl: "", docsUrl: "https://example.test/keys")
        }
        XCTAssertEqual(def(id: "hosted", local: false).keyPageUrl?.absoluteString, "https://example.test/keys")
        XCTAssertNil(def(id: "lmstudio", local: true).keyPageUrl)
    }
}
