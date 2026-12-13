import XCTest
@testable import Mokun

@MainActor
final class ClaudePluginsPanelTests: XCTestCase {
    func testUnknownPluginComponentKindsAreNotLabeledAsMCP() {
        XCTAssertEqual(ClaudePluginsPanel.kindLabel("mcp"), "MCP server")
        XCTAssertNotEqual(ClaudePluginsPanel.kindLabel("lsp"), "MCP server")
        XCTAssertNotEqual(ClaudePluginsPanel.kindIcon("lsp"), ClaudePluginsPanel.kindIcon("mcp"))
    }
}
