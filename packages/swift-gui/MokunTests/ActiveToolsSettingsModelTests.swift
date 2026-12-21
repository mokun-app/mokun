import XCTest
@testable import Mokun

@MainActor
private final class FakeToolCatalog: ActiveToolCatalogReading {
    let catalog: ActiveToolCatalog
    init(_ catalog: ActiveToolCatalog) { self.catalog = catalog }
    func chatToolCatalog() async throws -> ActiveToolCatalog { catalog }
}

@MainActor
final class ActiveToolsSettingsModelTests: XCTestCase {
    private let groups = [
        ActiveToolGroup(id: "web", label: "Web", tools: [
            ActiveTool(name: "web_search", tokens: 900),
            ActiveTool(name: "web_fetch", tokens: 1_100)
        ]),
        ActiveToolGroup(id: "presentations", label: "PowerPoint", tools: [
            ActiveTool(name: "create_presentation", tokens: 4_000, defaultDeferred: true)
        ])
    ]

    private var fetch: ActiveTool { groups[0].tools[1] }
    private var deck: ActiveTool { ActiveTool(name: "create_presentation", tokens: 4_000, defaultDeferred: true) }

    func testSwitchingKeepsOneSortedEntryPerTool() {
        let off = ActiveToolsSettingsModel.switching(fetch, on: false, in: ActiveToolSwitches(disabled: ["create_presentation"]))
        XCTAssertEqual(off.disabled, ["create_presentation", "web_fetch"])
        XCTAssertEqual(ActiveToolsSettingsModel.switching(fetch, on: false, in: off), off)
        XCTAssertEqual(ActiveToolsSettingsModel.switching(fetch, on: true, in: off).disabled, ["create_presentation"])
    }

    func testADefaultDeferredToolIsPinnedOnAndBackToDefaultLeavesNoEntry() {
        let none = ActiveToolSwitches()
        XCTAssertFalse(ActiveToolsSettingsModel.isOn(deck, switches: none))
        let pinned = ActiveToolsSettingsModel.switching(deck, on: true, in: none)
        XCTAssertEqual(pinned, ActiveToolSwitches(enabled: ["create_presentation"]))
        XCTAssertTrue(ActiveToolsSettingsModel.isOn(deck, switches: pinned))
        XCTAssertEqual(ActiveToolsSettingsModel.switching(deck, on: false, in: pinned), none)
        XCTAssertEqual(ActiveToolsSettingsModel.switching(fetch, on: true, in: none), none)
    }

    func testTotalsCountOnlyTheToolsStillOn() {
        let totals = ActiveToolsSettingsModel.tokenTotals(groups, switches: ActiveToolSwitches(disabled: ["web_fetch", "unknown_tool"]))
        XCTAssertEqual(totals.on, 900)
        XCTAssertEqual(totals.all, 6_000)
    }

    func testAGroupSwitchesAllItsToolsAndIsOnOnlyWhenAllAreOn() {
        let web = groups[0]
        XCTAssertTrue(ActiveToolsSettingsModel.isGroupOn(web, switches: ActiveToolSwitches(disabled: ["create_presentation"])))
        let off = ActiveToolsSettingsModel.switchingGroup(web, on: false, in: ActiveToolSwitches(disabled: ["create_presentation"]))
        XCTAssertEqual(off.disabled, ["create_presentation", "web_fetch", "web_search"])
        XCTAssertFalse(ActiveToolsSettingsModel.isGroupOn(web, switches: ActiveToolSwitches(disabled: ["web_fetch"])))
        XCTAssertEqual(ActiveToolsSettingsModel.switchingGroup(web, on: true, in: off).disabled, ["create_presentation"])
    }

    func testEveryOnboardingChoiceHasATitleAndASummary() {
        for id in ["word", "spreadsheets", "presentations", "office_edits", "whiteboards", "browser"] {
            let choice = ActiveToolGroup(id: id, label: "Fallback", tools: [])
            XCTAssertNotEqual(ActiveToolsSettingsModel.groupTitle(choice), "Fallback", id)
            XCTAssertNotNil(ActiveToolsSettingsModel.groupSummary(choice), id)
        }
        XCTAssertNil(ActiveToolsSettingsModel.groupSummary(groups[0]))
    }

    func testAnOlderRuntimeWithoutOnboardingChoicesStillDecodes() throws {
        let json = Data(#"{"groups":[{"id":"web","label":"Web","tools":[{"name":"web_search","tokens":800}]}]}"#.utf8)
        let catalog = try JSONDecoder().decode(ActiveToolCatalog.self, from: json)
        XCTAssertEqual(catalog.groups.first?.tools.first?.name, "web_search")
        XCTAssertEqual(catalog.groups.first?.tools.first?.defaultDeferred, false)
        XCTAssertEqual(catalog.onboarding, [])
    }

    func testAnUnknownGroupShowsTheRuntimeLabel() {
        let group = ActiveToolGroup(id: "future_group", label: "Future", tools: [])
        XCTAssertEqual(ActiveToolsSettingsModel.groupTitle(group), "Future")
    }

    func testLoadReadsTheCatalog() async {
        let model = ActiveToolsSettingsModel()
        let onboarding = [ActiveToolGroup(id: "presentations", label: "PowerPoint", tools: [ActiveTool(name: "create_presentation", tokens: 4_000)])]
        model.load(FakeToolCatalog(ActiveToolCatalog(groups: groups, onboarding: onboarding)))
        await waitUntil("model.groups != nil") { model.groups != nil }
        XCTAssertEqual(model.groups, groups)
        XCTAssertEqual(model.catalog?.onboarding, onboarding)
        XCTAssertNil(model.failure)
    }
}
