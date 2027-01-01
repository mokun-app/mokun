import XCTest
@testable import Mokun

@MainActor
final class ClaudePluginsPanelTests: XCTestCase {
    private func decode<T: Decodable>(_ json: String) throws -> T {
        try JSONDecoder().decode(T.self, from: Data(json.utf8))
    }

    private func preview(components: String = #"{"kind":"skill","name":"lint"}"#, warnings: String = "", existing: String = "null") throws -> ClaudePluginPreview {
        try decode("""
        {"name":"kit","version":"2.0.0","digest":"d2",
         "source":{"url":"https://github.com/acme/kit","owner":"acme","repo":"kit","ref":"main","dir":"","commit":"abcdef1234"},
         "components":[\(components)],"hooks":[{"event":"SessionStart","command":"hooks/start.sh"}],
         "warnings":[\(warnings)],"existing":\(existing)}
        """)
    }

    private func existing(unchanged: Bool = false, sameSource: Bool = true, hooksAllowed: Bool = true, hooksChanged: Bool) -> String {
        """
        {"version":"1.0.0","sameSource":\(sameSource),"unchanged":\(unchanged),"hooksAllowed":\(hooksAllowed),
         "changes":{"added":[{"kind":"skill","name":"lint"}],"changed":[],"removed":[],"hooksChanged":\(hooksChanged)}}
        """
    }

    func testHooksWaitUntilTheUserAllowsThem() throws {
        func plugin(_ fields: String) throws -> MokunPlugin {
            let json = #"{"name":"kit","source":{"url":"acme/kit","owner":"acme","repo":"kit","ref":"","dir":""},"# + fields + "}"
            return try JSONDecoder().decode(MokunPlugin.self, from: Data(json.utf8))
        }
        XCTAssertTrue(try plugin(#""active":true,"hasHooks":true,"hooksAllowed":false"#).hooksWait)
        XCTAssertFalse(try plugin(#""active":true,"hasHooks":true,"hooksAllowed":true"#).hooksWait)
        XCTAssertFalse(try plugin(#""active":true,"hasHooks":false"#).hooksWait)
    }

    func testAPluginWithNothingMokunKnowsCannotBeInstalled() throws {
        XCTAssertNil(try preview().obstacle)
        XCTAssertNotNil(try preview(components: #"{"kind":"lsp","name":"gopls"}"#).obstacle)
        XCTAssertNotNil(try preview(warnings: #"{"code":"symlink_escape","message":"x","subject":"a"}"#).obstacle)
        XCTAssertNotNil(try preview(existing: existing(sameSource: false, hooksChanged: false)).obstacle)
    }

    func testHooksStayAllowedOnlyWhileTheyAreTheSame() throws {
        XCTAssertFalse(try preview().keepsHooksAllowed)
        XCTAssertTrue(try preview(existing: existing(hooksChanged: false)).keepsHooksAllowed)
        XCTAssertFalse(try preview(existing: existing(hooksChanged: true)).keepsHooksAllowed)
        XCTAssertFalse(try preview(existing: existing(hooksAllowed: false, hooksChanged: false)).keepsHooksAllowed)
    }

    func testFilesToReviewAreListedOnce() throws {
        let warning = #"{"code":"dangerous_pattern","message":"x","subject":"run.sh"}"#
        XCTAssertEqual(try preview(warnings: "\(warning),\(warning)").filesToReview, ["run.sh"])
    }

    func testLongListsNameTheFirstAndCountTheRest() {
        XCTAssertEqual(ClaudePluginSheet.list(["a", "b", "c", "d", "e"]), "a, b, c and 2 more")
        XCTAssertFalse(ClaudePluginSheet.list(["a", "b", "c", "d"]).contains("more"))
    }

    func testSearchAddressAndMarketplaceDecideTheRows() async throws {
        let api = FakePlugins()
        let model = ClaudePluginsViewModel()
        model.load(api)
        try await waitUntil { model.hasLoaded && !model.isWorking }
        XCTAssertEqual(model.rows.map(\.offer.name), ["reviewer", "writer", "npm-only"])
        XCTAssertNil(model.rows.last?.request)
        XCTAssertEqual(model.rows.first?.request, ClaudePluginRequest(url: "https://github.com/acme/r", marketplace: "acme", plugin: "reviewer"))

        model.query = "writer"
        XCTAssertEqual(model.rows.map(\.offer.name), ["writer", "reviewer"], "the plugin of that name stands first")
        model.query = ""
        model.marketplace = "other"
        XCTAssertEqual(model.rows.map(\.offer.name), ["npm-only"])

        model.query = "acme/tools"
        let address = try XCTUnwrap(model.address)
        XCTAssertTrue(model.rows.isEmpty)
        model.open(address, api: api)
        try await waitUntil { model.choice != nil && !model.isWorking }
        XCTAssertEqual(model.rows.map(\.request), [ClaudePluginRequest(url: "https://github.com/acme/one", marketplace: "acme/tools", plugin: "one")])
        XCTAssertTrue(model.canKeepChoice)
        model.query = "acme/tool"
        XCTAssertNil(model.choice, "another address has its own list")
    }

    private func waitUntil(_ condition: () -> Bool) async throws {
        for _ in 0 ..< 200 where !condition() { try await Task.sleep(for: .milliseconds(10)) }
        XCTAssertTrue(condition())
    }
}

@MainActor
private final class FakePlugins: ClaudePluginServing {
    func installedClaudePlugins() async throws -> InstalledClaudePlugins { InstalledClaudePlugins(plugins: [], claudeCode: []) }
    func claudeMarketplaces() async throws -> ClaudeMarketplaceList {
        ClaudeMarketplaceList(marketplaces: [
            ClaudeMarketplace(name: "acme", origin: "mokun", repo: "acme/plugins", plugins: [
                ClaudePluginOffer(name: "reviewer", description: "Checks what the writer wrote", url: "https://github.com/acme/r"),
                ClaudePluginOffer(name: "writer", url: "https://github.com/acme/w")
            ]),
            ClaudeMarketplace(name: "other", origin: "claude-code", plugins: [ClaudePluginOffer(name: "npm-only")])
        ])
    }
    func claudePluginUpdates(refresh: Bool) async throws -> ClaudePluginUpdates { ClaudePluginUpdates(updates: [], failed: []) }
    func previewClaudePlugin(_ request: ClaudePluginRequest) async throws -> ClaudePluginAnswer {
        .choice(ClaudePluginChoice(
            repo: "acme/tools", url: request.url, marketplace: request.url,
            plugins: [ClaudePluginOffer(name: "one", url: "https://github.com/acme/one")]
        ))
    }
    func installClaudePlugin(_ request: ClaudePluginRequest, expectedDigest: String, allowHooks: Bool) async throws {}
    func setMokunPluginHooks(name: String, allowed: Bool) async throws {}
    func uninstallMokunPlugin(name: String) async throws {}
    func addClaudeMarketplace(url: String) async throws -> String { "acme" }
    func removeClaudeMarketplace(name: String) async throws {}
}
