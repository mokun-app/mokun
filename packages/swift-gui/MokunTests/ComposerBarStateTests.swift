import XCTest
@testable import Mokun

final class ComposerWidthTierTests: XCTestCase {
    func testTheWidestTierThatFitsWins() {
        let needs: [ComposerWidthTier: CGFloat] = [.wide: 640, .medium: 600, .narrow: 480]
        XCTAssertEqual(ComposerWidthTier.widest(fitting: 1_040, needs: needs), .wide)
        XCTAssertEqual(ComposerWidthTier.widest(fitting: 640, needs: needs), .wide)
        XCTAssertEqual(ComposerWidthTier.widest(fitting: 639.5, needs: needs), .medium)
        XCTAssertEqual(ComposerWidthTier.widest(fitting: 480, needs: needs), .narrow)
        XCTAssertEqual(ComposerWidthTier.widest(fitting: 479, needs: needs), .compact)
        XCTAssertEqual(ComposerWidthTier.widest(fitting: 0, needs: needs), .compact)
    }

    func testBeforeTheFirstMeasurementTheBarKeepsItsFullForm() {
        XCTAssertEqual(ComposerWidthTier.widest(fitting: 0, needs: [:]), .wide)
        XCTAssertEqual(ComposerWidthTier.widest(fitting: 300, needs: [:]), .wide)
    }

    func testAnUnmeasuredTierNeverFits() {
        XCTAssertEqual(ComposerWidthTier.widest(fitting: 900, needs: [.narrow: 400]), .narrow)
    }

    func testLabelsFallAwayInOneFixedOrder() {
        // Each step only removes things: nothing that is gone comes back at a narrower width.
        let tiers: [ComposerWidthTier] = [.wide, .medium, .narrow, .compact]
        let showing: [KeyPath<ComposerWidthTier, Bool>] = [
            \.showsModeLabel, \.showsChipLabels, \.showsThinkingLabel
        ]
        for flag in showing {
            let values = tiers.map { $0[keyPath: flag] }
            XCTAssertEqual(values, values.sorted { $0 && !$1 }, "\(flag) must not reappear at a narrower tier")
        }
        XCTAssertFalse(ComposerWidthTier.narrow.showsModeLabel)
        XCTAssertFalse(ComposerWidthTier.compact.showsChipLabels)
        XCTAssertFalse(ComposerWidthTier.compact.showsThinkingLabel)
    }

    func testModelNameShrinksWithTheCard() {
        XCTAssertGreaterThan(ComposerWidthTier.medium.modelNameMaxWidth, ComposerWidthTier.narrow.modelNameMaxWidth)
        XCTAssertEqual(ComposerWidthTier.narrow.modelNameMaxWidth, 120)
        XCTAssertEqual(ComposerWidthTier.compact.modelNameMaxWidth, 56)
    }
}

final class ComposerSendStateTests: XCTestCase {
    func testIdleIsSendOrDisabledSend() {
        XCTAssertEqual(
            ComposerSendState(isGenerating: false, isStopping: false, canSend: false),
            ComposerSendState(primary: .sendDisabled, showsQueue: false)
        )
        XCTAssertEqual(
            ComposerSendState(isGenerating: false, isStopping: false, canSend: true),
            ComposerSendState(primary: .send, showsQueue: false)
        )
    }

    func testGeneratingShowsStopAndQueuesOnlyWithText() {
        XCTAssertEqual(
            ComposerSendState(isGenerating: true, isStopping: false, canSend: false),
            ComposerSendState(primary: .stop, showsQueue: false)
        )
        XCTAssertEqual(
            ComposerSendState(isGenerating: true, isStopping: false, canSend: true),
            ComposerSendState(primary: .stop, showsQueue: true)
        )
    }

    func testStoppingIsASpinnerWithoutQueue() {
        // `isGenerating` stays true while the stop is confirmed.
        XCTAssertEqual(
            ComposerSendState(isGenerating: true, isStopping: true, canSend: true),
            ComposerSendState(primary: .stopping, showsQueue: false)
        )
    }
}

final class ComposerLayoutBudgetTests: XCTestCase {
    func testFieldAndDockAreSharesOfTheWindow() {
        XCTAssertEqual(ComposerLayoutBudget.fieldMaxHeight(windowHeight: 1_000, expanded: false), 400)
        XCTAssertEqual(ComposerLayoutBudget.fieldMaxHeight(windowHeight: 1_000, expanded: true), 600)
        XCTAssertEqual(ComposerLayoutBudget.dockMaxHeight(windowHeight: 1_000), 400)
    }

    func testAShortWindowStillGetsAUsableField() {
        XCTAssertEqual(ComposerLayoutBudget.fieldMaxHeight(windowHeight: 200, expanded: false), ComposerLayoutBudget.fieldFloor)
    }

    func testAnUnreportedWindowFallsBackToADefault() {
        let fallback = ComposerLayoutBudget.fallbackWindowHeight
        XCTAssertEqual(ComposerLayoutBudget.dockMaxHeight(windowHeight: 0), fallback * ComposerLayoutBudget.dockShare)
        XCTAssertEqual(ComposerLayoutBudget.dockMaxHeight(windowHeight: .nan), fallback * ComposerLayoutBudget.dockShare)
    }

    func testTheExpandToggleAppearsWithLongTextAndStaysWhileExpanded() {
        XCTAssertFalse(ComposerLayoutBudget.showsExpandToggle(contentHeight: 40, expanded: false))
        XCTAssertTrue(ComposerLayoutBudget.showsExpandToggle(contentHeight: 140, expanded: false))
        XCTAssertTrue(ComposerLayoutBudget.showsExpandToggle(contentHeight: 40, expanded: true))
    }
}
