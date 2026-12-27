import XCTest
@testable import MokunCompanion

final class CompanionModelChoicesTests: XCTestCase {
    private func choice(_ provider: String, _ label: String, _ model: String) -> CompanionModelChoice {
        CompanionModelChoice(provider: provider, providerLabel: label, model: model)
    }

    func testGroupsKeepProviderFirstAppearanceAndModelOrder() {
        let groups = CompanionModelChoices.groups(
            choices: [choice("b", "Beta", "b1"), choice("a", "Alpha", "a1"), choice("b", "Beta", "b2")],
            availableModels: ["ignored"]
        )
        XCTAssertEqual(groups.map(\.provider), ["b", "a"])
        XCTAssertEqual(groups.map(\.label), ["Beta", "Alpha"])
        XCTAssertEqual(groups[0].models, ["b1", "b2"])
    }

    func testAnOlderMacFallsBackToTheFlatList() {
        let groups = CompanionModelChoices.groups(choices: nil, availableModels: ["m1", "m2"])
        XCTAssertEqual(groups, [CompanionModelGroup(provider: "", label: "", models: ["m1", "m2"])])
        XCTAssertTrue(CompanionModelChoices.groups(choices: nil, availableModels: nil).isEmpty)
    }

    func testAnEmptyChoicesListDoesNotFallBack() {
        XCTAssertTrue(CompanionModelChoices.groups(choices: [], availableModels: ["m1"]).isEmpty)
    }

    func testTheActiveMarkNeedsTheProviderOnlyOnAProviderAwareList() {
        XCTAssertTrue(CompanionModelChoices.isActive(provider: "a", model: "m", activeProvider: "a", activeModel: "m"))
        XCTAssertFalse(CompanionModelChoices.isActive(provider: "b", model: "m", activeProvider: "a", activeModel: "m"))
        XCTAssertTrue(CompanionModelChoices.isActive(provider: "", model: "m", activeProvider: nil, activeModel: "m"))
    }

    func testRowIdRoundTripsAModelThatContainsSlashes() {
        let id = CompanionModelChoices.rowId(provider: "custom:x", model: "vendor/m:free")
        XCTAssertEqual(CompanionModelChoices.parseRowId(id).provider, "custom:x")
        XCTAssertEqual(CompanionModelChoices.parseRowId(id).model, "vendor/m:free")
    }

    func testStateDecodesModelChoices() throws {
        let json = #"{"activeModel":"m","activeProvider":"a","modelChoices":[{"provider":"a","providerLabel":"Alpha","model":"m"}]}"#
        let state = try JSONDecoder().decode(CompanionState.self, from: Data(json.utf8))
        XCTAssertEqual(state.modelGroups.first?.label, "Alpha")
        XCTAssertEqual(state.activeProvider, "a")
    }

    func testTheReadableNameIsShownAndTheIdStandsInWithoutOne() throws {
        let json = #"""
        {"activeModel":"vendor/m-1","activeProvider":"a","modelChoices":[
          {"provider":"a","providerLabel":"Alpha","model":"vendor/m-1","displayName":"Model One"},
          {"provider":"a","providerLabel":"Alpha","model":"vendor/m-2"}]}
        """#
        let state = try JSONDecoder().decode(CompanionState.self, from: Data(json.utf8))
        let group = try XCTUnwrap(state.modelGroups.first)
        XCTAssertEqual(group.models.map { group.name(of: $0) }, ["Model One", "vendor/m-2"])
        XCTAssertEqual(state.activeModelName, "Model One")
    }
}

final class CompanionModelPauseTests: XCTestCase {
    func testPausedDecodesAndAnOlderMacOmitsIt() throws {
        let json = #"""
        {"modelChoices":[
          {"provider":"a","providerLabel":"Alpha","model":"a1"},
          {"provider":"b","providerLabel":"Beta","model":"b1","paused":"keyRejected"},
          {"provider":"b","providerLabel":"Beta","model":"b2","paused":"signInExpired"},
          {"provider":"b","providerLabel":"Beta","model":"b3","paused":"somethingNew"}]}
        """#
        let state = try JSONDecoder().decode(CompanionState.self, from: Data(json.utf8))
        XCTAssertNil(state.modelChoices?[0].paused)
        XCTAssertEqual(state.modelChoices?.compactMap(\.paused), [.keyRejected, .signInExpired, .needsKey])
    }

    func testGroupsCarryThePauseOfEachModel() {
        let groups = CompanionModelChoices.groups(
            choices: [
                CompanionModelChoice(provider: "a", providerLabel: "Alpha", model: "a1"),
                CompanionModelChoice(provider: "b", providerLabel: "Beta", model: "b1", paused: .needsKey),
                CompanionModelChoice(provider: "b", providerLabel: "Beta", model: "b2"),
            ],
            availableModels: nil
        )
        XCTAssertTrue(groups[0].paused.isEmpty)
        XCTAssertEqual(groups[1].paused, ["b1": .needsKey])
        XCTAssertEqual(groups[1].models, ["b1", "b2"])
    }

    func testReasonsAndVoiceOverLabelsNameTheModel() {
        XCTAssertEqual(CompanionModelPause.keyRejected.reason, CompanionModelPause.needsKey.reason)
        XCTAssertNotEqual(CompanionModelPause.signInExpired.reason, CompanionModelPause.needsKey.reason)
        XCTAssertTrue(CompanionModelPause.needsKey.accessibilityLabel(model: "m-1").contains("m-1"))
    }
}
