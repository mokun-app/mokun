import XCTest
@testable import MokunCompanion

/// Bounded transcript cache and the saved-host list's tolerance for one bad entry.
final class CompanionCacheAndHostStoreTests: XCTestCase {
    func testPurgingOneMacLeavesTheOthersAlone() throws {
        let scope = try OfflineTestScope()
        defer { scope.end() }
        let message = try JSONDecoder().decode(
            ChatMessage.self, from: Data(#"{"id":"m1","role":"user","text":"hello"}"#.utf8))
        let other = UUID()
        ChatCache.activate(other)
        ChatCache.saveAndWait(ChatCacheSnapshot(messages: [message], sessionId: "chat-b"))
        ChatCache.activate(scope.host)
        ChatCache.saveAndWait(ChatCacheSnapshot(messages: [message], sessionId: "chat-a"))
        ChatCache.saveSessions([])
        ChatCache.drain()

        ChatCache.purge(host: scope.host)
        XCTAssertTrue(ChatCache.loadMessages(for: "chat-a").isEmpty)
        ChatCache.activate(other)
        XCTAssertFalse(ChatCache.loadMessages(for: "chat-b").isEmpty)
    }

    @MainActor
    func testRemovingAMacSignsThisPhoneOutWithItsToken() throws {
        let scope = try OfflineTestScope()
        defer { scope.end() }
        let store = HostStore()
        var kept: [String: String] = [:]
        store.tokens = HostTokens(
            set: { kept[$1] = $0; return true }, get: { kept[$0] }, delete: { kept[$0] = nil })
        var signedOut: [String] = []
        store.signOut = { host, token in signedOut.append("\(host.name)|\(token)") }
        XCTAssertTrue(store.add(
            name: "Workshop", baseURL: "https://workshop.example.test:8790", fingerprint: "ab", token: "test-token"))
        let host = try XCTUnwrap(store.selectedHost)
        store.remove(host)
        XCTAssertEqual(signedOut, ["Workshop|test-token"])
        XCTAssertTrue(kept.isEmpty)
    }

    func testTheSignOutRequestNamesOnlyTheTokensOwnDevice() throws {
        let request = try XCTUnwrap(HostSignOut.request(origin: "https://workshop.example.test:8790", token: "test-token"))
        XCTAssertEqual(request.url?.absoluteString, "https://workshop.example.test:8790/api/action")
        XCTAssertEqual(request.value(forHTTPHeaderField: "X-Mokun-Token"), "test-token")
        let body = try XCTUnwrap(
            JSONSerialization.jsonObject(with: try XCTUnwrap(request.httpBody)) as? [String: Any])
        XCTAssertEqual(body["method"] as? String, "revokeOwnDevice")
        XCTAssertEqual((body["params"] as? [String: Any])?.count, 0)
    }

    @MainActor
    func testDisconnectingForgetsWhatBelongedToThatMac() {
        let api = CompanionAPI()
        api.sessions = [SessionSummary.agentRun(id: "s1", title: "Garden plan")]
        api.lastSyncedAt = Date()
        let epoch = api.hostEpoch
        api.disconnect()
        XCTAssertTrue(api.sessions.isEmpty)
        XCTAssertNil(api.lastSyncedAt)
        XCTAssertNil(api.baseURL)
        XCTAssertEqual(api.hostEpoch, epoch + 1, "a reply still under way is for a Mac that was left")
    }

    func testOneUnreadableHostDoesNotDropTheList() throws {
        let good = CompanionHost(name: "Studio", baseURL: "https://studio.example.test:8790", fingerprint: "ab")
        let goodJSON = String(decoding: try JSONEncoder().encode(good), as: UTF8.self)
        let data = Data(#"[\#(goodJSON),{"id":"not-a-uuid","name":3}]"#.utf8)
        XCTAssertEqual(HostStore.decodeHosts(data), [good])
    }

    func testANonListPayloadReadsAsNothing() {
        XCTAssertNil(HostStore.decodeHosts(Data(#"{"hosts":[]}"#.utf8)))
    }

    func testPairingFactsShowTheAddressAndAShortFingerprint() {
        let fingerprint = String(repeating: "ab12cd34", count: 8)
        let link = "mokun-companion://pair?url=https%3A%2F%2F203.0.113.9%3A8790&code=x&fp=\(fingerprint)&exp=4102444800000"
        let facts = PairingFacts(link: link)
        XCTAssertEqual(facts?.address, "203.0.113.9:8790")
        XCTAssertEqual(facts?.fingerprint, "AB12 CD34 AB12 CD34")
        XCTAssertNil(PairingFacts(link: "https://example.test"))
    }
}
