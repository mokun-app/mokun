import AppKit
import XCTest
@testable import Mokun

/// Client half of `contracts/shell-layout.json`; Tauri's `shell-layout.test.ts`
/// asserts the same metrics and width → layout table.
final class MainShellLayoutTests: XCTestCase {
    private struct Contract: Decodable {
        let metrics: [String: Double]
        let cases: [Case]
    }

    private struct Case: Decodable {
        let name: String
        let input: Input
        let expected: Expected
    }

    private struct Input: Decodable {
        let windowWidth: Double
        let inspectorMode: String
        let surface: String
        let supportsInspector: Bool
        let inspectorHasContent: Bool
        let sidebarMode: String
        let detailMinimumWidth: Double
        let sidebarWidth: Double
        let inspectorWidth: Double
        let companion: String
        let companionWidth: Double?
        let companionRoom: Double?
        let companionExpanded: Bool
        let companionFocus: String
        let inspectorBesideCompanion: Bool
        let sidebarOutranksCompanion: Bool?
    }

    private struct Expected: Decodable {
        let showsLeftSidebar: Bool
        let showsRightInspector: Bool
        let widthAllowsLeftSidebar: Bool
        let widthAllowsInspector: Bool
        let leftWidth: Double
        let inspectorWidth: Double
        let middleWidth: Double
        let windowAxisOffset: Double
        let companion: ExpectedCompanion
    }

    private struct ExpectedCompanion: Decodable {
        let presentation: String
        let showsChat: Bool
        let showsCompanion: Bool
        let chatWidth: Double
        let companionWidth: Double
        let allowsSplit: Bool
    }

    private func contract() throws -> Contract {
        // MokunTests/… → packages/swift-gui → packages → repo root
        var root = URL(fileURLWithPath: #filePath)
            .deletingLastPathComponent()  // MokunTests
            .deletingLastPathComponent()  // swift-gui
            .deletingLastPathComponent()  // packages
            .deletingLastPathComponent()  // repo root
        root.appendPathComponent("contracts/shell-layout.json")
        return try JSONDecoder().decode(Contract.self, from: Data(contentsOf: root))
    }

    func testTitlebarRequiresRoomForBothSidesOfTheCenteredSwitcher() {
        let wide = ShellTitlebarLayout.requiredWidth(switcher: 240, trailing: 300, leading: 150, gap: 12)
        XCTAssertEqual(wide, 240 + 2 * (300 + 12))
        // The wider side sets the need; the leading reserve wins over a small trailing group.
        let narrow = ShellTitlebarLayout.requiredWidth(switcher: 120, trailing: 90, leading: 150, gap: 12)
        XCTAssertEqual(narrow, 120 + 2 * (150 + 12))
    }

    func testMetricsMatchTheSharedContract() throws {
        let metrics = try contract().metrics
        let swift: [String: CGFloat] = [
            "minimumWindowWidth": MainShellLayout.minimumWindowSize.width,
            "minimumWindowHeight": MainShellLayout.minimumWindowSize.height,
            "minimumDetailWidth": MainShellLayout.minimumDetailWidth,
            "comfortableDetailWidth": MainShellLayout.comfortableDetailWidth,
            "minimumInspectorWindowWidth": MainShellLayout.minimumInspectorWindowWidth,
            "hideLeftBelowWidth": MainShellLayout.hideLeftBelowWidth,
            "sidebarMinWidth": MainShellLayout.sidebarWidthRange.minimum,
            "sidebarDefaultWidth": MainShellLayout.sidebarWidthRange.standard,
            "sidebarMaxWidth": MainShellLayout.sidebarWidthRange.maximum,
            "inspectorMinWidth": MainShellLayout.inspectorWidthRange.minimum,
            "inspectorDefaultWidth": MainShellLayout.inspectorWidthRange.standard,
            "inspectorMaxWidth": MainShellLayout.inspectorWidthRange.maximum,
            "companionChatMinWidth": MainShellLayout.companionChatMinWidth,
            "canvasMinWidth": ShellCompanion.canvas.minimumWidth,
            "canvasDefaultWidth": ShellCompanion.canvas.standardWidth,
            "editorMinWidth": ShellCompanion.editor.minimumWidth,
            "editorDefaultWidth": ShellCompanion.editor.standardWidth,
            "browserMinWidth": ShellCompanion.browser.minimumWidth,
            "browserDefaultWidth": ShellCompanion.browser.standardWidth,
            "changesMinWidth": ShellCompanion.changes.minimumWidth,
            "changesDefaultWidth": ShellCompanion.changes.standardWidth,
            "resizeHandleHitWidth": MainShellLayout.resizeHandleHitWidth,
            "titlebarHeight": MainShellLayout.titlebarHeight,
            "terminalMaxHeightRatio": MainShellLayout.terminalMaxHeightRatio,
            "terminalMaxHeightCap": MainShellLayout.terminalMaxHeightCap,
            "compactPanelMaxHeight": MainShellLayout.compactPanelMaxHeight
        ]
        XCTAssertEqual(Set(metrics.keys), Set(swift.keys), "metric names drifted from the contract")
        for (name, value) in swift {
            XCTAssertEqual(Double(value), metrics[name] ?? .nan, accuracy: 0.0001, name)
        }
    }

    func testEveryContractCaseResolvesIdentically() throws {
        let cases = try contract().cases
        XCTAssertFalse(cases.isEmpty)
        for item in cases {
            let input = item.input
            let layout = MainShellLayout.resolve(
                windowWidth: input.windowWidth,
                inspectorMode: input.inspectorMode,
                surface: try XCTUnwrap(MokunSurfaceMode(rawValue: input.surface), item.name),
                supportsInspector: input.supportsInspector,
                inspectorHasContent: input.inspectorHasContent,
                sidebarMode: input.sidebarMode,
                detailMinimumWidth: input.detailMinimumWidth,
                sidebarWidth: input.sidebarWidth,
                inspectorWidth: input.inspectorWidth,
                companion: try XCTUnwrap(ShellCompanion(rawValue: input.companion), item.name),
                companionWidth: input.companionWidth.map { CGFloat($0) },
                companionRoom: input.companionRoom.map { CGFloat($0) },
                companionExpanded: input.companionExpanded,
                companionFocus: try XCTUnwrap(ShellCompanionFocus(rawValue: input.companionFocus), item.name),
                inspectorBesideCompanion: input.inspectorBesideCompanion,
                sidebarOutranksCompanion: input.sidebarOutranksCompanion ?? false
            )
            let expected = item.expected
            XCTAssertEqual(layout.showsLeftSidebar, expected.showsLeftSidebar, item.name)
            XCTAssertEqual(layout.showsRightInspector, expected.showsRightInspector, item.name)
            XCTAssertEqual(layout.widthAllowsLeftSidebar, expected.widthAllowsLeftSidebar, item.name)
            XCTAssertEqual(layout.widthAllowsInspector, expected.widthAllowsInspector, item.name)
            XCTAssertEqual(Double(layout.leftWidth), expected.leftWidth, item.name)
            XCTAssertEqual(Double(layout.inspectorWidth), expected.inspectorWidth, item.name)
            XCTAssertEqual(Double(layout.middleWidth), expected.middleWidth, item.name)
            XCTAssertEqual(Double(layout.windowAxisOffset), expected.windowAxisOffset, item.name)
            XCTAssertEqual(layout.companion.presentation.rawValue, expected.companion.presentation, item.name)
            XCTAssertEqual(layout.companion.showsChat, expected.companion.showsChat, item.name)
            XCTAssertEqual(layout.companion.showsCompanion, expected.companion.showsCompanion, item.name)
            XCTAssertEqual(Double(layout.companion.chatWidth), expected.companion.chatWidth, item.name)
            XCTAssertEqual(Double(layout.companion.companionWidth), expected.companion.companionWidth, item.name)
            XCTAssertEqual(layout.companion.allowsSplit, expected.companion.allowsSplit, item.name)
        }
    }

    func testColumnsConserveWindowWidthAndProtectDetailAcrossResizeSweep() {
        for minimum: CGFloat in [420, 600] {
            for mode in ["auto", "shown", "hidden"] {
                for sidebarMode in ["auto", "hidden"] {
                    for width in stride(from: CGFloat(0), through: 5_120, by: 4) {
                        let layout = MainShellLayout.resolve(
                            windowWidth: width,
                            inspectorMode: mode,
                            supportsInspector: true,
                            sidebarMode: sidebarMode,
                            detailMinimumWidth: minimum
                        )
                        XCTAssertEqual(layout.leftWidth + layout.middleWidth + layout.inspectorWidth, width)
                        XCTAssertGreaterThanOrEqual(layout.middleWidth, min(width, minimum))
                        XCTAssertEqual(layout.leftWidth > 0, layout.showsLeftSidebar)
                        XCTAssertEqual(layout.inspectorWidth > 0, layout.showsRightInspector)
                        if mode == "hidden" { XCTAssertFalse(layout.showsRightInspector) }
                        if sidebarMode == "hidden" { XCTAssertFalse(layout.showsLeftSidebar) }
                    }
                }
            }
        }
    }

    func testCompanionNeverHidesTheChatWithoutAnExclusivePresentation() {
        for companion in [ShellCompanion.canvas, .editor, .browser, .changes] {
            for width in stride(from: MainShellLayout.minimumWindowSize.width, through: 3_200, by: 2) {
                let layout = MainShellLayout.resolve(
                    windowWidth: width,
                    inspectorMode: "auto",
                    supportsInspector: true,
                    companion: companion
                )
                switch layout.companion.presentation {
                case .split:
                    XCTAssertGreaterThanOrEqual(layout.companion.chatWidth, MainShellLayout.companionChatMinWidth)
                    XCTAssertGreaterThanOrEqual(layout.companion.companionWidth, companion.minimumWidth)
                    XCTAssertEqual(layout.companion.chatWidth + layout.companion.companionWidth, layout.middleWidth)
                case .exclusive:
                    XCTAssertFalse(layout.companion.allowsSplit)
                    XCTAssertFalse(layout.showsLeftSidebar)
                    XCTAssertFalse(layout.showsRightInspector)
                case .none:
                    XCTFail("an open companion always resolves a presentation")
                }
            }
        }
    }

    /// Canvas full screen → chat must not re-flow the mounted chat from 0 width.
    func testHiddenExclusivePaneKeepsTheFullPaneLayoutWidth() {
        for companion in [ShellCompanion.canvas, .editor, .browser, .changes] {
            for width: CGFloat in [700, 1_000, 1_600, 2_400] {
                for focus in [ShellCompanionFocus.chat, .companion] {
                    let layout = MainShellLayout.resolve(
                        windowWidth: width,
                        inspectorMode: "auto",
                        supportsInspector: true,
                        companion: companion,
                        companionExpanded: focus == .companion,
                        companionFocus: focus
                    )
                    let split = layout.companion
                    guard split.presentation == .exclusive else { continue }
                    XCTAssertEqual(split.chatLayoutWidth, layout.middleWidth)
                    XCTAssertEqual(split.companionLayoutWidth, layout.middleWidth)
                }
                let split = MainShellLayout.resolve(
                    windowWidth: width,
                    inspectorMode: "auto",
                    supportsInspector: true,
                    companion: companion
                ).companion
                if split.presentation == .split {
                    XCTAssertEqual(split.chatLayoutWidth, split.chatWidth)
                    XCTAssertEqual(split.companionLayoutWidth, split.companionWidth)
                }
            }
        }
    }

    func testWindowAxisOffsetPutsTheMiddleCenterOnTheWindowCenter() {
        for width in stride(from: CGFloat(640), through: 3_200, by: 10) {
            for mode in ["auto", "shown", "hidden"] {
                let layout = MainShellLayout.resolve(windowWidth: width, inspectorMode: mode, supportsInspector: true, sidebarWidth: 300)
                XCTAssertEqual(layout.leftWidth + layout.middleWidth / 2 + layout.windowAxisOffset, width / 2, accuracy: 0.001)
            }
        }
        let canvas = MainShellLayout.resolve(windowWidth: 2_000, inspectorMode: "auto", supportsInspector: true, companion: .canvas)
        XCTAssertTrue(canvas.showsLeftSidebar)
        XCTAssertEqual(canvas.windowAxisOffset, 0, "a companion split centers the chat in its own column")
    }

    func testAxisShiftStopsWhereTheColumnStillFits() {
        XCTAssertEqual(WindowAxisCenteredLayout.shift(offset: -136, containerWidth: 1_400, contentWidth: 880), -136)
        XCTAssertEqual(WindowAxisCenteredLayout.shift(offset: -136, containerWidth: 1_000, contentWidth: 880), -60)
        XCTAssertEqual(WindowAxisCenteredLayout.shift(offset: 160, containerWidth: 1_000, contentWidth: 880), 60)
        XCTAssertEqual(WindowAxisCenteredLayout.shift(offset: -136, containerWidth: 700, contentWidth: 700), 0)
        XCTAssertEqual(WindowAxisCenteredLayout.shift(offset: -136, containerWidth: 600, contentWidth: 700), 50)
        XCTAssertEqual(WindowAxisCenteredLayout.shift(offset: 160, containerWidth: 600, contentWidth: 700), 50, "an overflow ignores the axis offset")
    }

    func testDragMaximaKeepTheDetailMinimum() {
        let layout = MainShellLayout.resolve(windowWidth: 1_000, inspectorMode: "shown", supportsInspector: true, sidebarMode: "hidden")
        XCTAssertEqual(layout.inspectorDragMaximum(windowWidth: 1_000), 480)
        let both = MainShellLayout.resolve(windowWidth: 1_470, inspectorMode: "shown", supportsInspector: true)
        XCTAssertEqual(both.sidebarDragMaximum(windowWidth: 1_470), 380)
        XCTAssertEqual(both.companionDragMaximum(for: .canvas), both.middleWidth - MainShellLayout.companionChatMinWidth)
    }

    func testCompactPanelsAndTerminalFitShortAndTallWindows() {
        for height: CGFloat in [0, 300, 600, 768, 1_080, 2_160] {
            XCTAssertLessThanOrEqual(MainShellLayout.compactPanelHeight(windowHeight: height), height)
            XCTAssertGreaterThanOrEqual(MainShellLayout.compactPanelHeight(windowHeight: height), 0)
            XCTAssertLessThanOrEqual(MainShellLayout.terminalMaximumHeight(availableHeight: height), height * 0.3)
            XCTAssertLessThanOrEqual(MainShellLayout.terminalMaximumHeight(availableHeight: height), 600)
        }
    }

    /// Every card starts at the band's bottom edge, and the companion header's divider meets the inspector's.
    func testCardsStartBelowTheTitlebarAndTheirDividersAlign() {
        XCTAssertEqual(ShellCardMetrics.top, MainShellLayout.titlebarHeight)
        let inspectorDivider = ShellCardMetrics.top + RightInspectorMetrics.cardContentTopInset + RightInspectorMetrics.headerHeight
        XCTAssertEqual(ShellCardMetrics.top + ChatCanvasChromeMetrics.headerHeight, inspectorDivider)
    }

    func testModeSwitcherAndViewGroupCenterOnTheControlLine() {
        let switcher = MokunControlSize.compactIcon + 8
        XCTAssertEqual(ShellTitlebarMetrics.modeSwitcherTop + switcher / 2, ShellTitlebarMetrics.controlCenterY)
        XCTAssertLessThanOrEqual(ShellTitlebarMetrics.viewGroupHeight, MainShellLayout.titlebarHeight)
    }

    func testTitlebarButtonsShareTheWindowControlsCenterLine() {
        let buttonCenter = ShellTitlebarMetrics.buttonTop + ShellTitlebarMetrics.buttonSize.height / 2
        XCTAssertEqual(buttonCenter, ShellTitlebarMetrics.controlCenterY)
        XCTAssertEqual(ShellTitlebarMetrics.controlCenterY, MainShellLayout.titlebarHeight / 2)
        let controlsTrailing = ShellTitlebarMetrics.windowControlsLeading
            + 3 * ShellTitlebarMetrics.windowControlWidth
            + 2 * ShellTitlebarMetrics.windowControlsGap
        XCTAssertGreaterThan(ShellTitlebarMetrics.sidebarToggleLeading, controlsTrailing)
    }

    /// AppKit puts the buttons back to its own spots on every resize. They must stand on the shell's
    /// line again before that turn draws, or the zoom button jumps while the window is dragged.
    @MainActor
    func testWindowControlsStayOnTheShellLineAfterAppKitRelayout() {
        let window = NSWindow(
            contentRect: NSRect(x: 0, y: 0, width: 800, height: 600),
            styleMask: [.titled, .closable, .miniaturizable, .resizable, .fullSizeContentView],
            backing: .buffered,
            defer: false
        )
        window.isReleasedWhenClosed = false
        window.titlebarAppearsTransparent = true
        window.titleVisibility = .hidden
        window.orderFront(nil)
        defer { window.orderOut(nil) }
        let positioner = WindowControlsPositioner()
        positioner.attach(to: window)
        defer { positioner.detach() }

        func settle() { RunLoop.main.run(until: Date().addingTimeInterval(0.3)) }
        settle()
        window.setContentSize(NSSize(width: 700, height: 500))
        assertControlsOnShellLine(in: window)
        settle()
        assertControlsOnShellLine(in: window)
    }

    @MainActor
    private func assertControlsOnShellLine(in window: NSWindow, line: UInt = #line) {
        let buttons = [NSWindow.ButtonType.closeButton, .miniaturizeButton, .zoomButton]
            .compactMap { window.standardWindowButton($0) }
        XCTAssertEqual(buttons.count, 3, line: line)
        var expectedX = ShellTitlebarMetrics.windowControlsLeading
        for button in buttons {
            let frame = button.convert(button.bounds, to: nil)
            let centerY = window.frame.height - frame.midY
            XCTAssertEqual(frame.minX, expectedX, accuracy: 0.5, line: line)
            XCTAssertEqual(centerY, ShellTitlebarMetrics.controlCenterY, accuracy: 0.5, line: line)
            expectedX += frame.width + ShellTitlebarMetrics.windowControlsGap
        }
    }
}

/// What counts as a new surface for `shellSurfaceTransition` (ShellChrome.swift).
final class ShellSurfaceIdentityTests: XCTestCase {
    private func identity(
        _ surface: ClientSurface,
        code: String? = "/repo/a",
        chat: String? = "chat-1",
        design: String? = nil,
        page: String? = nil
    ) -> ShellSurfaceIdentity {
        ShellSurfaceIdentity.resolve(
            surface: surface,
            codeWorkspacePath: code,
            chatProjectId: chat,
            designProjectId: design,
            page: page
        )
    }

    func testEveryTabIsItsOwnSurface() {
        XCTAssertNotEqual(identity(.code), identity(.chat))
        XCTAssertNotEqual(identity(.chat), identity(.design))
        XCTAssertNotEqual(identity(.code), identity(.design))
    }

    func testProjectSwitchWithinATabIsANewSurface() {
        XCTAssertNotEqual(identity(.chat, chat: "chat-1"), identity(.chat, chat: "chat-2"))
        XCTAssertNotEqual(identity(.code, code: "/repo/a"), identity(.code, code: "/repo/b"))
        XCTAssertNotEqual(identity(.design, design: nil), identity(.design, design: "d-1"))
        XCTAssertNotEqual(identity(.design, design: "d-1"), identity(.design, design: "d-2"))
        XCTAssertEqual(identity(.design, design: nil).scope, .designOverview)
    }

    func testOtherTabsFactsNeverCountAsASwitch() {
        // Code ignores the chat / design projects, Chat ignores the repo and design.
        XCTAssertEqual(identity(.code, chat: "chat-1"), identity(.code, chat: "chat-2", design: "d-1"))
        XCTAssertEqual(identity(.chat, code: "/repo/a"), identity(.chat, code: "/repo/b", design: "d-1"))
        XCTAssertEqual(identity(.design, code: "/repo/a", chat: "x", design: "d-1"),
                       identity(.design, code: "/repo/b", chat: "y", design: "d-1"))
    }

    func testPageIsANewSurface() {
        XCTAssertNotEqual(identity(.chat), identity(.chat, page: "projects"))
        XCTAssertEqual(identity(.chat, page: "projects"), identity(.chat, page: "projects"))
    }
}
