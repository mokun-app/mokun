import XCTest
@testable import Mokun

/// The Design tab's one page panel: the tabs, when the panel is open, and the layout rules (fill mode, narrow overlay, widths). Tauri pins the same rules in
/// `design-page-panel.test.ts`.
@MainActor
final class DesignPagePanelTests: XCTestCase {
    private func store(_ defaults: UserDefaults = DesignTestDefaults()) -> DesignTabStore {
        let store = DesignTabStore(defaults: defaults)
        store.open("site")
        return store
    }

    private func pick(_ store: DesignTabStore) throws {
        store.select.start()
        store.select.adopt(try XCTUnwrap(DesignPreviewAgentFixture.pick(purpose: "edit")))
    }

    // MARK: Tabs

    func testATabShowsItsContentAndOpensThePanel() {
        let store = store()
        XCTAssertEqual(DesignPanelTab.allCases, [.change, .comments, .history], "three fixed tabs")
        XCTAssertEqual(store.pagePanel.tab, .change, "the default is Change")
        store.showPanelTab(.comments)
        XCTAssertEqual(store.pagePanel.tab, .comments)
        XCTAssertTrue(store.showsPagePanel)
        store.showPanelTab(.history)
        XCTAssertEqual(store.pagePanel.tab, .history)
        store.showPanelTab(.change)
        XCTAssertEqual(store.pagePanel.tab, .change)
    }

    func testChangeFollowsThePickAndCommentsStayWhereTheUserPutThem() throws {
        let store = store()
        XCTAssertFalse(store.changeShowsElement, "no pick, the page")
        try pick(store)
        XCTAssertTrue(store.changeShowsElement, "a pick shows its element")
        store.select.close()
        XCTAssertFalse(store.changeShowsElement)

        store.showPanelTab(.comments)
        store.preview.isExpanded = true
        try pick(store)
        XCTAssertEqual(store.pagePanel.tab, .comments, "a pick does not switch the tab")
        XCTAssertTrue(store.preview.isExpanded)
    }

    func testAPickThePageRefusesDoesNotMoveThePanel() {
        let store = store()
        store.showPanelTab(.history)
        store.select.start()
        store.select.adopt(DesignPreviewPick(
            purpose: "edit", element: [:], selector: "", label: "", text: nil, style: [:]
        ))
        XCTAssertNil(store.select.picked)
        XCTAssertEqual(store.pagePanel.tab, .history)
    }

    func testLeavingTheSelectionWritesItsChangesAndEndsIt() throws {
        let store = store()
        try pick(store)
        store.edits.setStyle("color", "#FF0000")
        store.showPanelTab(.comments)
        XCTAssertNil(store.select.picked, "Comments and History act on the page, not on one element")
        XCTAssertEqual(store.edits.mode, .off)
    }

    func testChangeKeepsTheSelection() throws {
        let store = store()
        try pick(store)
        store.showPanelTab(.change)
        XCTAssertNotNil(store.select.picked)
        XCTAssertTrue(store.showsPagePanel)
    }

    func testOpeningATabLeavesFillMode() {
        let store = store()
        store.preview.isExpanded = true
        store.showPanelTab(.change)
        XCTAssertFalse(store.preview.isExpanded)
    }

    // MARK: The toggle

    func testTheToggleOpensOnTheTabItLastShowedAndFillModeHidesItWithoutClosingIt() {
        let store = store()
        store.showPanelTab(.history)
        store.togglePagePanel()
        XCTAssertFalse(store.showsPagePanel)
        store.togglePagePanel()
        XCTAssertTrue(store.showsPagePanel)
        XCTAssertEqual(store.pagePanel.tab, .history, "the tab it last showed")
        store.preview.isExpanded = true
        XCTAssertFalse(store.showsPagePanel, "fill mode collapses it")
        XCTAssertTrue(store.pagePanel.isOpen, "and it comes back when fill mode ends")
        store.togglePagePanel()
        XCTAssertFalse(store.preview.isExpanded, "the toggle on a collapsed panel brings it back")
        XCTAssertTrue(store.showsPagePanel)
    }

    func testEscGoesFromCommentsAndHistoryBackToChangeOnlyWhileItIsOnScreen() {
        let store = store()
        store.showPanelTab(.comments)
        store.preview.isExpanded = true
        XCTAssertTrue(store.closeInnermostLayer())
        XCTAssertFalse(store.preview.isExpanded, "a collapsed panel is not a layer")
        XCTAssertEqual(store.pagePanel.tab, .comments)
        XCTAssertTrue(store.closeInnermostLayer())
        XCTAssertEqual(store.pagePanel.tab, .change)
        XCTAssertTrue(store.pagePanel.isOpen, "Esc leaves the panel open on Change")
        XCTAssertFalse(store.closeInnermostLayer())
    }

    func testTheComposerChipTogglesChangeWhileNoPageExists() {
        let store = store()
        store.toggleChangeTab()
        XCTAssertTrue(store.showsPagePanel)
        store.showPanelTab(.history)
        store.toggleChangeTab()
        XCTAssertEqual(store.pagePanel.tab, .change, "another tab switches in place")
        store.toggleChangeTab()
        XCTAssertFalse(store.showsPagePanel)
    }

    // MARK: Open by default, remembered per design

    func testWithoutAChoiceThePanelIsOpenOnlyWhenThePageKeepsThePreviewsStandardWidthBesideIt() {
        let panel = DesignPageLayout.panelWidth.standard
        let standard = ShellCompanion.browser.standardWidth
        XCTAssertTrue(DesignPageLayout.opensByDefault(rowWidth: standard + panel, panelWidth: panel))
        XCTAssertFalse(DesignPageLayout.opensByDefault(rowWidth: standard + panel - 1, panelWidth: panel))
        XCTAssertFalse(DesignPageLayout.opensByDefault(rowWidth: 0, panelWidth: panel), "unmeasured: closed")
    }

    func testTheDefaultFollowsTheRowAndAChoiceOverridesItPerDesign() {
        let store = store()
        let panel = DesignPageLayout.panelWidth.standard
        let wide = ShellCompanion.browser.standardWidth + panel
        store.pagePanel.measure(rowWidth: wide, panelWidth: panel)
        XCTAssertTrue(store.showsPagePanel, "room beside the page: open")
        store.pagePanel.measure(rowWidth: wide - 1, panelWidth: panel)
        XCTAssertFalse(store.showsPagePanel, "less room: closed")

        store.pagePanel.measure(rowWidth: wide, panelWidth: panel)
        store.togglePagePanel()
        XCTAssertFalse(store.showsPagePanel, "the user closed it")
        store.pagePanel.measure(rowWidth: wide * 2, panelWidth: panel)
        XCTAssertFalse(store.showsPagePanel, "a choice outranks the width")

        store.open("deck")
        XCTAssertTrue(store.showsPagePanel, "another design has no choice yet")
        store.open("site")
        XCTAssertFalse(store.showsPagePanel, "the first design remembers what was chosen")
        XCTAssertEqual(store.pagePanel.tab, .change, "a design opens on Change")
    }

    func testAPickNeverOpensThePanelAndTheBarShowsWhetherItIsOpenOrNot() throws {
        let store = store()
        try pick(store)
        XCTAssertFalse(store.pagePanel.isOpen, "a pick leaves the panel closed")
        XCTAssertEqual(
            DesignSelectionBarContent.of(picked: store.select.picked, collectedCount: 0, isTyping: false)?.isCollection, false,
            "the bar shows over the element")
        store.togglePagePanel()
        XCTAssertTrue(store.showsPagePanel)
        XCTAssertNotNil(store.select.picked, "the open panel does not take the pick or its bar away")
        XCTAssertTrue(store.changeShowsElement)
    }

    // MARK: Layout

    func testFillModeCollapsesThePanelAndTheDesignTree() {
        XCTAssertTrue(DesignPageLayout.showsPanel(isOpen: true, previewFills: false))
        XCTAssertFalse(DesignPageLayout.showsPanel(isOpen: true, previewFills: true))
        XCTAssertFalse(DesignPageLayout.showsPanel(isOpen: false, previewFills: false))
        XCTAssertEqual(DesignPageLayout.sidebarMode("auto", previewFills: true), "hidden")
        XCTAssertEqual(DesignPageLayout.sidebarMode("auto", previewFills: false), "auto")
    }

    func testANarrowRowLaysThePanelOverThePageInsteadOfSqueezingIt() {
        let panel: CGFloat = 300
        XCTAssertEqual(DesignPageLayout.presentation(rowWidth: 660, panelWidth: panel), .docked)
        XCTAssertEqual(DesignPageLayout.presentation(rowWidth: 659, panelWidth: panel), .overlay)
        XCTAssertEqual(DesignPageLayout.presentation(rowWidth: 0, panelWidth: panel), .docked, "unmeasured: no jump")
    }

    func testThePanelWidthStaysInRangeAndInsideAnOverlaidRow() {
        let range = DesignPageLayout.panelWidth
        XCTAssertEqual(DesignPageLayout.resolvedWidth(stored: 100, rowWidth: 1200), range.minimum)
        XCTAssertEqual(DesignPageLayout.resolvedWidth(stored: 900, rowWidth: 1200), range.maximum)
        XCTAssertEqual(DesignPageLayout.resolvedWidth(stored: 400, rowWidth: 440), 440 - DesignPageLayout.overlayEdgeGap)
        XCTAssertEqual(DesignPageLayout.resolvedWidth(stored: 400, rowWidth: 280), range.minimum, "never narrower than usable")
        XCTAssertEqual(DesignPageLayout.dragMaximum(rowWidth: 1200), range.maximum)
        XCTAssertEqual(DesignPageLayout.dragMaximum(rowWidth: 700), 700 - DesignPageLayout.minimumPageWidth)
        XCTAssertEqual(DesignPageLayout.dragMaximum(rowWidth: 500), range.minimum)
    }

    func testTheGenericInspectorBelongsToChatAndCodeOnly() {
        XCTAssertTrue(InspectorPresence.supportsInspector(surface: .chat, capability: true))
        XCTAssertTrue(InspectorPresence.supportsInspector(surface: .code, capability: true))
        XCTAssertFalse(InspectorPresence.supportsInspector(surface: .design, capability: true), "the Design tab has its page panel")
        XCTAssertFalse(InspectorPresence.supportsInspector(surface: .chat, capability: false))
        XCTAssertFalse(
            InspectorPresence.supportsInspector(surface: .chat, capability: true, pageOpen: true),
            "a project home or the Library is no chat: no previous chat's files beside it"
        )
    }
}
