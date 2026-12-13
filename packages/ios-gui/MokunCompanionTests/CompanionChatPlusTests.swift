import XCTest
@testable import MokunCompanion

final class CompanionChatPlusTests: XCTestCase {
    private func caps(_ json: String) throws -> ThinkingCapabilities {
        try JSONDecoder().decode(ThinkingCapabilities.self, from: Data(json.utf8))
    }

    func testThinkingChoicesFollowTheModelsOwnLevels() throws {
        let levels = try caps(#"{"controllable":true,"levels":[{"id":"low","label":"Low"},{"id":"high","label":"High"}]}"#)
        XCTAssertEqual(ChatThinkingChoices.choices(levels).map(\.id), ["low", "high"])
        XCTAssertEqual(ChatThinkingChoices.currentLabel(mode: "high", caps: levels), "High")
        XCTAssertEqual(ChatThinkingChoices.choices(levels).last?.systemImage, "brain")
    }

    func testAStoredAutoMarksTheModelsDefaultLevel() throws {
        let effort = try caps(#"{"controllable":true,"defaultLevelId":"high","levels":[{"id":"off","label":"Off"},{"id":"high","label":"High"},{"id":"max","label":"Max"}]}"#)
        XCTAssertEqual(ChatThinkingChoices.effectiveMode("auto", caps: effort), "high")
        XCTAssertEqual(ChatThinkingChoices.effectiveMode("max", caps: effort), "max")
        XCTAssertEqual(ChatThinkingChoices.effectiveMode("deep", caps: effort), "max")
        XCTAssertEqual(ChatThinkingChoices.currentLabel(mode: "auto", caps: effort), "High")
        XCTAssertEqual(ChatThinkingChoices.effectiveMode("off", caps: nil), "off")
    }

    func testTheRuntimesResolvedLevelWinsOverTheClientMapping() throws {
        let effort = try caps(#"{"controllable":true,"defaultLevelId":"high","levels":[{"id":"off","label":"Off"},{"id":"high","label":"High"}]}"#)
        XCTAssertEqual(ChatThinkingChoices.effectiveMode("max", caps: effort, effective: "off"), "off")
        XCTAssertEqual(ChatThinkingChoices.currentLabel(mode: "max", caps: effort, effective: "off"), "Off")
        XCTAssertEqual(ChatThinkingChoices.effectiveMode("auto", caps: effort, effective: ""), "high")
    }

    func testStateDecodesTheResolvedThinkingLevel() throws {
        let json = #"{"sessionId":"s1","chatThinkingEffective":"high","chatThinkingCapabilities":{"controllable":true,"levels":[{"id":"high","label":"High"}]}}"#
        let state = try JSONDecoder().decode(CompanionState.self, from: Data(json.utf8))
        XCTAssertEqual(state.chatThinkingEffective, "high")
        let old = try JSONDecoder().decode(CompanionState.self, from: Data(#"{"sessionId":"s1"}"#.utf8))
        XCTAssertNil(old.chatThinkingEffective)
    }

    func testALowercaseLevelLabelShowsCapitalised() throws {
        let levels = try caps(#"{"controllable":true,"levels":[{"id":"auto","label":"auto"}]}"#)
        XCTAssertEqual(ChatThinkingChoices.currentLabel(mode: "auto", caps: levels), "Auto")
        XCTAssertEqual(ChatThinkingChoices.currentLabel(mode: "auto", caps: nil), "Auto")
    }

    func testThinkingOffersAutoFastDeepOnlyUntilCapabilitiesArrive() throws {
        let unlisted = try caps(#"{"controllable":false}"#)
        let choices = ChatThinkingChoices.choices(unlisted)
        XCTAssertEqual(choices.map(\.id), ["auto", "fast", "deep"])
        XCTAssertEqual(choices.map(\.enabled), [false, false, false])
        XCTAssertEqual(ChatThinkingChoices.choices(nil).map(\.enabled), [true, true, true])
        XCTAssertEqual(ChatThinkingChoices.currentLabel(mode: "unknown", caps: nil), "Unknown")
    }

    func testToolsCountAddsBuiltInGroupsAndEnabledServers() {
        XCTAssertEqual(ChatPlusSummary.toolsOn(catalogCount: 5, enabledServers: 2), 7)
        XCTAssertEqual(ChatPlusSummary.toolsOn(catalogCount: 0, enabledServers: 0), 0)
    }
}
