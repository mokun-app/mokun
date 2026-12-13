import XCTest
@testable import Mokun

/// Stands in for the runtime's skill-hook trust store: `revoke` removes the row
/// the next `list` returns, like `revokeSkillHookApproval` does.
@MainActor
private final class FakeSkillHookTrustClient: SkillHookTrustClient {
    var isConnected = true
    var approvals: [SkillHookApproval]
    var listError: Error?
    var revokeError: Error?
    private(set) var listCalls = 0
    private(set) var revokedIds: [String] = []

    init(approvals: [SkillHookApproval]) {
        self.approvals = approvals
    }

    func listSkillHookTrust() async throws -> [SkillHookApproval] {
        listCalls += 1
        if let listError { throw listError }
        return approvals
    }

    func revokeSkillHookTrust(skillId: String) async throws -> Bool {
        if let revokeError { throw revokeError }
        revokedIds.append(skillId)
        let before = approvals.count
        approvals.removeAll { $0.skillId == skillId }
        return approvals.count < before
    }
}

@MainActor
final class SkillHookApprovalsTests: XCTestCase {
    private func sample() -> [SkillHookApproval] {
        [
            SkillHookApproval(skillId: "repo-formatter", trustHash: "sha256:" + String(repeating: "ab", count: 32), sourceDir: "/ws/.claude/skills/repo-formatter"),
            SkillHookApproval(skillId: "release-notes", trustHash: "sha256:" + String(repeating: "cd", count: 32), sourceDir: nil)
        ]
    }

    // MARK: - Wire decoding

    func testDecodesBareArrayResultWithOptionalSourceDir() throws {
        let wire = try JSONSerialization.jsonObject(with: Data("""
        [
          {"skillId":"repo-formatter","trustHash":"sha256:b41e0d9a7c52f3e18d6a0b9c4e7f21a3d58c6e09b7a14f2d3c8e5a6b9f0d1e2c","sourceDir":"/ws/.claude/skills/repo-formatter"},
          {"skillId":"release-notes","trustHash":"sha256:9f2c61e0a4b83d57c1e9f06a2b4d8c3e7a5f1b0d9c2e4a6f8b3d5c7e9a1f0b2d"}
        ]
        """.utf8))
        let approvals = try SkillHookApproval.decodeList(from: wire)
        XCTAssertEqual(approvals.map(\.skillId), ["repo-formatter", "release-notes"])
        XCTAssertEqual(approvals[0].sourceDir, "/ws/.claude/skills/repo-formatter")
        XCTAssertNil(approvals[1].sourceDir)
        XCTAssertEqual(approvals[0].shortHash, "b41e0d9a7c52")
    }

    func testDecodesEnvelopeAndEmptyResults() throws {
        let envelope: [String: Any] = ["approvals": [["skillId": "a", "trustHash": "sha256:00ff"]]]
        XCTAssertEqual(try SkillHookApproval.decodeList(from: envelope).map(\.skillId), ["a"])
        XCTAssertEqual(try SkillHookApproval.decodeList(from: [Any]()), [])
        XCTAssertEqual(try SkillHookApproval.decodeList(from: nil), [])
        XCTAssertThrowsError(try SkillHookApproval.decodeList(from: "nope"))
    }

    func testShortHashWithoutPrefixKeepsTwelveCharacters() {
        let approval = SkillHookApproval(skillId: "x", trustHash: "0123456789abcdef", sourceDir: nil)
        XCTAssertEqual(approval.shortHash, "0123456789ab")
    }

    func testPreviewFixtureDecodes() throws {
        let approvals = try PreviewFixtures.decodeSkillHookApprovals()
        XCTAssertEqual(approvals.count, 2)
        XCTAssertTrue(approvals.allSatisfy { $0.trustHash.hasPrefix("sha256:") && $0.sourceDir != nil })
    }

    // MARK: - ViewModel flow

    func testReloadLoadsApprovals() async {
        let client = FakeSkillHookTrustClient(approvals: sample())
        let viewModel = SettingsViewModel()
        await viewModel.reloadSkillHookApprovals(client: client)
        XCTAssertEqual(viewModel.skillHookApprovals.map(\.skillId), ["repo-formatter", "release-notes"])
        XCTAssertNil(viewModel.skillHookApprovalsError)
        XCTAssertFalse(viewModel.skillHookApprovalsLoading)
    }

    func testReloadSkipsWhenDisconnected() async {
        let client = FakeSkillHookTrustClient(approvals: sample())
        client.isConnected = false
        let viewModel = SettingsViewModel()
        await viewModel.reloadSkillHookApprovals(client: client)
        XCTAssertEqual(client.listCalls, 0)
        XCTAssertTrue(viewModel.skillHookApprovals.isEmpty)
    }

    func testRevokeRemovesRowAndRefreshes() async {
        let client = FakeSkillHookTrustClient(approvals: sample())
        let viewModel = SettingsViewModel()
        await viewModel.reloadSkillHookApprovals(client: client)
        await viewModel.revokeSkillHookApproval(viewModel.skillHookApprovals[0], client: client)
        XCTAssertEqual(client.revokedIds, ["repo-formatter"])
        XCTAssertEqual(client.listCalls, 2, "revoke refreshes from the runtime, not a local splice")
        XCTAssertEqual(viewModel.skillHookApprovals.map(\.skillId), ["release-notes"])
        XCTAssertNil(viewModel.skillHookRevokingId)
        XCTAssertNil(viewModel.skillHookApprovalsError)
    }

    func testRevokeFailureKeepsRowsAndShowsError() async {
        let client = FakeSkillHookTrustClient(approvals: sample())
        let viewModel = SettingsViewModel()
        await viewModel.reloadSkillHookApprovals(client: client)
        client.revokeError = APIError.serverError("Method not allowed for companion client: revokeSkillHookTrust")
        await viewModel.revokeSkillHookApproval(viewModel.skillHookApprovals[1], client: client)
        XCTAssertEqual(viewModel.skillHookApprovals.count, 2)
        XCTAssertEqual(viewModel.skillHookApprovalsError?.hasPrefix("Failed to revoke release-notes"), true)
        XCTAssertNil(viewModel.skillHookRevokingId)
        XCTAssertEqual(client.listCalls, 1)
    }

    func testReloadFailureShowsErrorAndSuccessClearsIt() async {
        let client = FakeSkillHookTrustClient(approvals: sample())
        client.listError = APIError.serverError("Skill hooks are not available in this runtime")
        let viewModel = SettingsViewModel()
        await viewModel.reloadSkillHookApprovals(client: client)
        XCTAssertEqual(viewModel.skillHookApprovalsError?.hasPrefix("Failed to load skill hook approvals"), true)
        client.listError = nil
        await viewModel.reloadSkillHookApprovals(client: client)
        XCTAssertNil(viewModel.skillHookApprovalsError)
        XCTAssertEqual(viewModel.skillHookApprovals.count, 2)
    }
}
