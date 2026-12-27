import MokunGUIKit
import XCTest
@testable import MokunCompanion

/// Decodes `contracts/mcp-app-wire.json` (runtime `mcp/mcp-app-wire-contract.test.ts`)
/// with the companion's real decoders: the MCP App binding must decode (the
/// phone points to the Mac) and must never break a tool message or rail step.
final class CompanionMcpAppWireContractTests: XCTestCase {
    private func json(_ key: String) throws -> Data {
        let contractURL = URL(fileURLWithPath: #filePath)
            .deletingLastPathComponent() // MokunCompanionTests
            .deletingLastPathComponent() // ios-gui
            .deletingLastPathComponent() // packages
            .deletingLastPathComponent() // repo root
            .appendingPathComponent("contracts/mcp-app-wire.json")
        let object = try JSONSerialization.jsonObject(with: Data(contentsOf: contractURL))
        let contract = try XCTUnwrap(object as? [String: Any])
        return try JSONSerialization.data(withJSONObject: XCTUnwrap(contract[key]))
    }

    func testToolMessageAndStepDecodeWithTheBinding() throws {
        let message = try JSONDecoder().decode(ChatMessage.self, from: json("toolMessage"))
        XCTAssertEqual(message.presentation?.mcpApp?.resourceUri, "ui://weather/view")
        let step = try JSONDecoder().decode(TurnStepSnapshot.self, from: json("turnStep"))
        XCTAssertEqual(step.mcpApp?.serverId, "weather")
        XCTAssertEqual(step.toolCallId, "call-weather-1")
    }
}
