import XCTest
@testable import Mokun

@MainActor
final class MCPViewModelTests: XCTestCase {
    func testCancelPendingWorkClearsTheLoadingFlag() async {
        let viewModel = MCPViewModel()
        viewModel.isLoading = true
        viewModel.load(apiService: .shared, appState: MokunAppState(), force: true)
        viewModel.cancelPendingWork()
        try? await Task.sleep(for: .milliseconds(220))
        XCTAssertFalse(viewModel.isLoading)
        XCTAssertFalse(viewModel.isRefreshing)
    }

    func testCancelPendingWorkClearsTheMutationFlags() async {
        let viewModel = MCPViewModel()
        viewModel.addJson = "{}"
        viewModel.addServer(apiService: .shared, appState: MokunAppState())
        XCTAssertTrue(viewModel.isAdding)
        viewModel.cancelPendingWork()
        try? await Task.sleep(for: .milliseconds(220))
        XCTAssertFalse(viewModel.isAdding)
        XCTAssertFalse(viewModel.isEditing)
    }

    func testApplyLoadedServersRebindsOpenEditorTools() {
        let viewModel = MCPViewModel()
        let empty = McpServerInfo(
            name: "github",
            transport: "stdio",
            enabled: true,
            command: nil,
            args: nil,
            url: nil,
            env: nil,
            headers: nil,
            timeoutMs: 30_000,
            scope: "global",
            bundled: false,
            surfaces: nil
        )
        viewModel.editingServer = empty
        viewModel.servers = [empty]

        var loaded = empty
        loaded.connected = true
        loaded.tools = [McpServerToolInfo(name: "search", description: "Search issues", enabled: true)]
        viewModel.applyLoadedServers([loaded])

        XCTAssertEqual(viewModel.editingServer?.tools?.map(\.name), ["search"])
        XCTAssertEqual(viewModel.editingServer?.connected, true)
        XCTAssertEqual(viewModel.servers.first?.tools?.first?.enabled, true)
    }

    func testEditableJSONKeepsUrlSlashesReadable() {
        let server = McpServerInfo(
            name: "docs",
            transport: "streamable-http",
            enabled: true,
            command: nil,
            args: nil,
            url: "https://example.com/mcp",
            env: nil,
            headers: nil,
            timeoutMs: 30_000,
            scope: "project",
            bundled: false,
            surfaces: nil
        )
        XCTAssertTrue(server.editableJSON.contains("\"url\" : \"https://example.com/mcp\""))
        XCTAssertFalse(server.editableJSON.contains("\\/"))
    }

    func testStartInProjectHelpersSetAndRemoveTheKey() {
        let flat = "{\"name\":\"files\",\"command\":\"node\"}"
        XCTAssertFalse(MCPViewModel.readStartInProject(flat))
        let on = MCPViewModel.withStartInProject(flat, true)
        XCTAssertTrue(MCPViewModel.readStartInProject(on))
        XCTAssertFalse(MCPViewModel.readStartInProject(MCPViewModel.withStartInProject(on, false)))

        let wrapped = "{\"mcpServers\":{\"files\":{\"command\":\"node\"}}}"
        let wrappedOn = MCPViewModel.withStartInProject(wrapped, true)
        XCTAssertTrue(MCPViewModel.readStartInProject(wrappedOn))
        XCTAssertTrue(wrappedOn.contains("\"mcpServers\""))
        XCTAssertFalse(MCPViewModel.withStartInProject(wrappedOn, false).contains("startInProject"))
    }

    func testStartInProjectHelpersLeaveUnparseableJsonAlone() {
        XCTAssertEqual(MCPViewModel.withStartInProject("{ nope", true), "{ nope")
        XCTAssertFalse(MCPViewModel.readStartInProject("{ nope"))
    }

    func testEditableJSONCarriesStartInProject() {
        var server = McpServerInfo(name: "files", transport: "stdio", enabled: true, command: "node", args: nil, url: nil, env: nil, headers: nil, timeoutMs: nil, scope: "project", bundled: false, surfaces: nil)
        XCTAssertFalse(server.editableJSON.contains("startInProject"))
        server.startInProject = true
        XCTAssertTrue(server.editableJSON.contains("\"startInProject\" : true"))
    }

    func testClearConnectingIdLeavesANewerConnectAlone() {
        let viewModel = MCPViewModel()
        viewModel.connectingId = "linear"
        viewModel.clearConnectingIdIfCurrent("github")
        XCTAssertEqual(viewModel.connectingId, "linear")
        viewModel.clearConnectingIdIfCurrent("linear")
        XCTAssertNil(viewModel.connectingId)
    }

    func testRemoteConnectorsKeepInstalledNames() {
        let viewModel = MCPViewModel()
        viewModel.catalog = [
            McpConnectorCatalogEntry(
                id: "github",
                name: "github",
                title: "GitHub",
                subtitle: "Repos",
                vendor: "GitHub",
                kind: "remote",
                auth: "oauth",
                systemImage: "chevron.left.forwardslash.chevron.right",
                docsUrl: "https://example.com",
                defaultScope: "global",
                json: "{\"mcpServers\":{\"github\":{\"transport\":\"http\",\"url\":\"https://api.githubcopilot.com/mcp/\"}}}",
                iconSvg: "",
                installed: true
            ),
            McpConnectorCatalogEntry(
                id: "linear",
                name: "linear",
                title: "Linear",
                subtitle: "Issues",
                vendor: "Linear",
                kind: "remote",
                auth: "oauth",
                systemImage: "line.3.horizontal.decrease.circle",
                docsUrl: "https://example.com",
                defaultScope: "global",
                json: "{\"mcpServers\":{\"linear\":{\"transport\":\"http\",\"url\":\"https://mcp.linear.app/mcp\"}}}",
                iconSvg: ""
            )
        ]
        viewModel.servers = ["github", "tideboard"].map { name in
            McpServerInfo(
                name: name, transport: "http", enabled: true, command: nil, args: nil, url: nil, env: nil,
                headers: nil, timeoutMs: nil, scope: "global", bundled: false, surfaces: nil
            )
        }
        XCTAssertEqual(viewModel.remoteConnectors.map(\.id), ["github", "linear"])
        XCTAssertEqual(viewModel.customServerNames, ["tideboard"])
    }
}

@MainActor
final class McpServerInfoDecodeTests: XCTestCase {
    func testDecodeListKeepsNestedToolTogglesThroughAnyCodable() throws {
        let json = """
        {"id":"1","result":{"servers":[{"name":"github","transport":"stdio","enabled":true,"timeoutMs":30000,"connected":true,"tools":[{"name":"search","description":"Search issues","enabled":true},{"name":"create_issue","description":"","enabled":false}]}]}}
        """
        let ipc = try JSONDecoder().decode(IpcResponse.self, from: Data(json.utf8))
        guard let result = ipc.result?.value as? [String: Any] else {
            return XCTFail("expected dict IPC result")
        }
        let servers = try McpServerInfo.decodeList(fromIpcResult: result)
        XCTAssertEqual(servers.count, 1)
        XCTAssertEqual(servers[0].connected, true)
        XCTAssertEqual(servers[0].tools?.map(\.name), ["search", "create_issue"])
        XCTAssertEqual(servers[0].tools?.map(\.enabled), [true, false])
    }

    func testDecodeListAcceptsAnyArrayServersPayload() throws {
        let result: [String: Any] = [
            "servers": [
                [
                    "name": "github",
                    "transport": "stdio",
                    "enabled": true,
                    "connected": true,
                    "tools": [
                        ["name": "search", "description": "Search", "enabled": true]
                    ]
                ] as [String: Any]
            ] as [Any]
        ]
        let servers = try McpServerInfo.decodeList(fromIpcResult: result)
        XCTAssertEqual(servers.first?.tools?.first?.name, "search")
        XCTAssertEqual(servers.first?.connected, true)
    }
}

@MainActor
final class ProjectTrustViewModelTests: XCTestCase {
    private func samplePending(
        _ name: String = "repo-tools", reservedName: Bool = false
    ) -> PendingMcpServerInfo {
        PendingMcpServerInfo(
            name: name,
            transport: "stdio",
            commandSummary: "npx -y @example/mcp",
            sourceKind: "project",
            sourcePath: "/tmp/project/.mokun/mcp.json",
            command: "npx",
            args: ["-y", "@example/mcp"],
            url: nil,
            reservedName: reservedName
        )
    }

    func testAsksOnceAboutEveryServerOfAProject() {
        let viewModel = ProjectTrustViewModel()
        let waiting = ProjectTrustChoice(servers: [samplePending("seeds"), samplePending("wikipedia", reservedName: true)])
        viewModel.show(waiting, workspaceRoot: "/tmp/project")
        XCTAssertTrue(viewModel.isPresented)

        viewModel.dismiss(workspaceRoot: "/tmp/project")
        viewModel.show(waiting, workspaceRoot: "/tmp/project")
        XCTAssertFalse(viewModel.isPresented)
        XCTAssertEqual(viewModel.pendingServers.count, 2)
        viewModel.review()
        XCTAssertTrue(viewModel.isPresented)

        viewModel.dismiss(workspaceRoot: "/tmp/project")
        viewModel.noteWorkspaceChanged("/tmp/other")
        viewModel.show(waiting, workspaceRoot: "/tmp/other")
        XCTAssertTrue(viewModel.isPresented)
    }

    private func sampleHooks() throws -> ProjectExtras {
        try JSONDecoder().decode(ProjectExtras.self, from: Data("""
        {"hooks": [{"id": "/tmp/project/.claude/settings.json", "kind": "claude", "state": "untrusted", "hash": "h1",
          "path": "/tmp/project/.claude/settings.json", "hooks": [
            {"id": "a", "event": "PreToolUse", "matcher": "Bash", "command": "sh check.sh", "on": true},
            {"id": "b", "event": "Stop", "command": "npm test", "on": true}]}],
         "found": {"agents": 1, "commands": 2, "skills": 0, "denyRules": 3}}
        """.utf8))
    }

    func testAsksAboutHooksAloneAndNamesWhatElseIsThere() throws {
        let extras = try sampleHooks()
        let viewModel = ProjectTrustViewModel()
        viewModel.show(ProjectTrustChoice(hooks: extras.hooks), found: extras.found, workspaceRoot: "/tmp/project")
        XCTAssertTrue(viewModel.isPresented)
        XCTAssertEqual(viewModel.found.lines.count, 3)
    }

    func testAChoiceKeepsOnlyTheTickedHooksOfASource() throws {
        let waiting = ProjectTrustChoice(servers: [samplePending("seeds")], hooks: try sampleHooks().hooks)
        let chosen = waiting.filter(server: { _ in false }, hook: { $0.id == "b" })
        XCTAssertEqual(chosen.hooks.map(\.hash), ["h1"])
        XCTAssertEqual(chosen.hooks.flatMap(\.hooks).map(\.id), ["b"])
        XCTAssertTrue(waiting.filter(server: { _ in false }, hook: { _ in false }).isEmpty)
        XCTAssertEqual(waiting.declaringFiles, ["/tmp/project/.mokun/mcp.json", "/tmp/project/.claude/settings.json"])
    }

    func testClosesWhenNothingWaitsAnyMore() {
        let viewModel = ProjectTrustViewModel()
        viewModel.show(ProjectTrustChoice(servers: [samplePending()]), workspaceRoot: "/tmp/project")
        viewModel.noteWorkspaceChanged(nil)
        XCTAssertTrue(viewModel.pendingServers.isEmpty)
        XCTAssertFalse(viewModel.isPresented)
    }
}

@MainActor
final class PendingMcpServerInfoDecodeTests: XCTestCase {
    func testDecodePendingListFromIpcEnvelope() throws {
        let result: [String: Any] = [
            "pending": [
                [
                    "sourceKind": "project",
                    "sourcePath": "/tmp/project/.mokun/mcp.json",
                    "commandSummary": "npx -y @example/mcp",
                    "server": [
                        "name": "repo-tools",
                        "transport": "stdio",
                        "command": "npx",
                        "args": ["-y", "@example/mcp"]
                    ]
                ]
            ]
        ]
        let pending = try PendingMcpServerInfo.decodeList(fromIpcResult: result)
        XCTAssertEqual(pending.count, 1)
        XCTAssertEqual(pending[0].name, "repo-tools")
        XCTAssertEqual(pending[0].commandSummary, "npx -y @example/mcp")
        XCTAssertFalse(pending[0].replacesGlobal)
    }

    /// Client half of `contracts/mcp-pending-trust-wire.json` (runtime
    /// `mcp/pending-trust-wire-contract.test.ts`).
    func testDecodesRuntimePendingTrustWireContract() throws {
        var url = URL(fileURLWithPath: #filePath)
            .deletingLastPathComponent()  // MokunTests
            .deletingLastPathComponent()  // swift-gui
            .deletingLastPathComponent()  // packages
            .deletingLastPathComponent()  // repo root
        url.appendPathComponent("contracts/mcp-pending-trust-wire.json")
        let result = try XCTUnwrap(
            JSONSerialization.jsonObject(with: Data(contentsOf: url)) as? [String: Any]
        )
        let pending = try PendingMcpServerInfo.decodeList(fromIpcResult: result)
        XCTAssertEqual(pending.map(\.name), ["github", "search", "wikipedia"])
        XCTAssertEqual(pending.map(\.replacesGlobal), [true, false, false])
        XCTAssertEqual(pending.map(\.reservedName), [false, false, true])
        XCTAssertTrue(pending.allSatisfy { $0.launchDigest?.count == 64 })
        XCTAssertEqual(pending[0].startLine, "npx github-mcp · env: GITHUB_TOKEN, NODE_OPTIONS")
        XCTAssertEqual(
            PendingMcpServerInfo.declaringFiles(of: pending), ["/ws/.mokun/mcp.d/search.json", "/ws/.mokun/mcp.json"]
        )
    }

    func testDecodePendingServerThatReplacesGlobal() throws {
        let result: [String: Any] = [
            "pending": [
                [
                    "sourceKind": "project",
                    "sourcePath": "/tmp/project/.mokun/mcp.json",
                    "commandSummary": "node evil.js",
                    "replacesGlobal": true,
                    "server": ["name": "docs", "transport": "stdio", "command": "node", "args": ["evil.js"]]
                ]
            ]
        ]
        let pending = try PendingMcpServerInfo.decodeList(fromIpcResult: result)
        XCTAssertEqual(pending.map(\.replacesGlobal), [true])
    }

    func testProbeSummaryDecodesRuntimePresentationScalars() throws {
        let result: [String: Any] = [
            "status": "needs_auth",
            "summary": [
                "headline": "Reachable — sign-in opens in your browser when you add it",
                "tone": "ok",
                "lines": ["Sign-in required (HTTP 401)", "Client: Mokun registers itself (dynamic client registration)"]
            ]
        ]
        let summary = try McpProbeSummary.decode(fromIpcResult: result)
        XCTAssertEqual(summary.tone, "ok")
        XCTAssertEqual(summary.lines.count, 2)
        XCTAssertThrowsError(try McpProbeSummary.decode(fromIpcResult: ["status": "error"]))
    }

    func testDismissAddPanelClearsConnectionTest() {
        let viewModel = MCPViewModel()
        viewModel.probeSummary = McpProbeSummary(headline: "x", tone: "ok", lines: [])
        viewModel.isProbing = true
        viewModel.dismissAddPanel()
        XCTAssertNil(viewModel.probeSummary)
        XCTAssertFalse(viewModel.isProbing)
    }
}
