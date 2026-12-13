import XCTest
@testable import Mokun

final class McpConnectorCatalogEntryTests: XCTestCase {
    func testDecodeListFromIpcEnvelope() throws {
        let result: [String: Any] = [
            "connectors": [
                [
                    "id": "github",
                    "name": "github",
                    "title": "GitHub",
                    "subtitle": "Repos",
                    "vendor": "GitHub",
                    "kind": "remote",
                    "auth": "oauth",
                    "systemImage": "chevron.left.forwardslash.chevron.right",
                    "docsUrl": "https://example.com",
                    "defaultScope": "global",
                    "json": "{\"mcpServers\":{\"github\":{\"transport\":\"http\",\"url\":\"https://api.githubcopilot.com/mcp/\"}}}",
                    "iconSvg": "<svg viewBox=\"0 0 24 24\"></svg>"
                ]
            ]
        ]
        let connectors = try McpConnectorCatalogEntry.decodeList(fromIpcResult: result)
        XCTAssertEqual(connectors.count, 1)
        XCTAssertEqual(connectors[0].id, "github")
        XCTAssertTrue(connectors[0].isOAuthRemote)
        XCTAssertTrue(connectors[0].savesGlobally)
        XCTAssertEqual(connectors[0].mcpServerNames, ["github"])
        XCTAssertTrue(connectors[0].iconSvg.contains("<svg"))
        XCTAssertEqual(connectors[0].httpUrl, "https://api.githubcopilot.com/mcp/")
    }

    func testInstalledRequiresMatchingNameAndUrl() {
        let github = McpConnectorCatalogEntry(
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
            iconSvg: ""
        )
        let linear = McpConnectorCatalogEntry(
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
        let wrongUrl = McpServerInfo(
            name: "github",
            transport: "streamable-http",
            enabled: true,
            command: nil,
            args: nil,
            url: "https://mcp-github.vercel.app/mcp/",
            env: nil,
            headers: nil,
            timeoutMs: 30_000,
            scope: "global",
            bundled: false,
            surfaces: nil
        )
        let official = McpServerInfo(
            name: "github",
            transport: "streamable-http",
            enabled: true,
            command: nil,
            args: nil,
            url: "https://api.githubcopilot.com/mcp/",
            env: nil,
            headers: nil,
            timeoutMs: 30_000,
            scope: "global",
            bundled: false,
            surfaces: nil
        )
        XCTAssertFalse(McpConnectorCatalogEntry.isInstalled(github, among: [wrongUrl]))
        XCTAssertTrue(McpConnectorCatalogEntry.isInstalled(github, among: [official]))
        XCTAssertFalse(McpConnectorCatalogEntry.isInstalled(linear, among: [official]))
        XCTAssertTrue(McpConnectorCatalogEntry.isInstalled(github, among: ["github"]))
    }
}
