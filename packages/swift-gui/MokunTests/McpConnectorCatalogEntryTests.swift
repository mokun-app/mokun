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

    func testInstalledIsTheRuntimesAnswer() throws {
        let entry = { (extra: String) in
            let json = """
            {"id":"lantern","name":"lantern","title":"Lantern","subtitle":"Notes","vendor":"Example","kind":"remote","auth":"oauth",
             "systemImage":"circle","docsUrl":"https://lantern.example.test","defaultScope":"global","json":"{}","iconSvg":""\(extra)}
            """
            return try JSONDecoder().decode(McpConnectorCatalogEntry.self, from: Data(json.utf8))
        }
        XCTAssertTrue(try entry(#","installed":true"#).isInstalled)
        XCTAssertFalse(try entry(#","installed":false"#).isInstalled)
        XCTAssertFalse(try entry("").isInstalled)
    }
}
