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
            ActiveTool(name: "create_presentation", tokens: 4_000)
        ])
    ]

    func testSwitchingKeepsOneSortedEntryPerTool() {
        let off = ActiveToolsSettingsModel.switching("web_fetch", on: false, in: ["create_presentation"])
        XCTAssertEqual(off, ["create_presentation", "web_fetch"])
        XCTAssertEqual(ActiveToolsSettingsModel.switching("web_fetch", on: false, in: off), off)
        XCTAssertEqual(ActiveToolsSettingsModel.switching("create_presentation", on: true, in: off), ["web_fetch"])
    }

    func testTotalsCountOnlyTheToolsStillOn() {
        let totals = ActiveToolsSettingsModel.tokenTotals(groups, disabled: ["create_presentation", "unknown_tool"])
        XCTAssertEqual(totals.on, 2_000)
        XCTAssertEqual(totals.all, 6_000)
    }

    func testAGroupSwitchesAllItsToolsAndIsOnOnlyWhenNoneIsOff() {
        let web = groups[0]
        XCTAssertTrue(ActiveToolsSettingsModel.isGroupOn(web, disabled: ["create_presentation"]))
        let off = ActiveToolsSettingsModel.switchingGroup(web, on: false, in: ["create_presentation"])
        XCTAssertEqual(off, ["create_presentation", "web_fetch", "web_search"])
        XCTAssertFalse(ActiveToolsSettingsModel.isGroupOn(web, disabled: ["web_fetch"]))
        XCTAssertEqual(ActiveToolsSettingsModel.switchingGroup(web, on: true, in: off), ["create_presentation"])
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
