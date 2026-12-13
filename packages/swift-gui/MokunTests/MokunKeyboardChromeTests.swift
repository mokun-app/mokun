import XCTest
@testable import Mokun

final class MokunKeyboardChromeTests: XCTestCase {
    func testDocumentedDefaultsCoverPrimaryHotKeyIDs() {
        let labels = Set(MokunKeyboardChrome.documentedDefaults.map(\.action))
        XCTAssertTrue(labels.contains("New chat"))
        XCTAssertTrue(labels.contains("Focus composer"))
        XCTAssertTrue(labels.contains("Stop generation"))
        XCTAssertTrue(labels.contains("Toggle inspector"))
        XCTAssertGreaterThanOrEqual(MokunKeyboardChrome.documentedDefaults.count, 8)
    }

    func testChromeTextScaleGrowsWithChatTextAndNeverShrinks() {
        XCTAssertEqual(MokunTextScale.factor(forChatPoints: ChatTextSize.defaultPoints), 1)
        XCTAssertEqual(MokunTextScale.factor(forChatPoints: 11), 1)
        XCTAssertEqual(MokunTextScale.factor(forChatPoints: 16), 1)
        XCTAssertEqual(MokunTextScale.factor(forChatPoints: 19), 1)
        XCTAssertEqual(MokunTextScale.factor(forChatPoints: 20), 20.0 / 19.0, accuracy: 0.0001)
        XCTAssertEqual(MokunTextScale.factor(forChatPoints: 22), 22.0 / 19.0, accuracy: 0.0001)
        let scale = MokunTextScale()
        scale.follow(chatPoints: 16)
        XCTAssertEqual(scale.scaled(13), 13)
        scale.follow(chatPoints: 20)
        XCTAssertEqual(scale.scaled(13), 13.5)
        scale.follow(chatPoints: 22)
        XCTAssertEqual(scale.scaled(13), 15)
    }

    func testStatusKindsAreSpokenDistinctly() {
        let kinds: [MokunStatusKind] = [.done, .failed, .warning, .running, .pending, .stopped]
        XCTAssertEqual(Set(kinds.map(\.label)).count, kinds.count)
        XCTAssertEqual(Set(kinds.map(\.systemImage)).count, kinds.count)
    }

    func testBareKeyArmDelayIsShortButNotInstant() {
        XCTAssertGreaterThanOrEqual(MokunKeyArming.delay, .milliseconds(200))
        XCTAssertLessThanOrEqual(MokunKeyArming.delay, .milliseconds(800))
    }

    func testVoiceOverChecklistIsNonEmpty() {
        XCTAssertGreaterThanOrEqual(MokunKeyboardChrome.voiceOverChecklist.count, 5)
    }

    func testHotKeyDefaultsMatchDocumentedDisplayLabels() {
        XCTAssertEqual(MokunHotKeys.displayLabel(for: .newChat), "⌘N")
        XCTAssertEqual(MokunHotKeys.displayLabel(for: .focusComposer), "⌘L")
        XCTAssertEqual(MokunHotKeys.displayLabel(for: .stopGeneration), "⌘.")
        XCTAssertEqual(MokunHotKeys.displayLabel(spec: "delete|cmd"), "⌘⌫")
    }

    func testTextSizeHotKeysDefaultToStandardZoomShortcuts() {
        XCTAssertEqual(MokunHotKeys.normalizeSpec(MokunHotKeyID.increaseTextSize.defaultSpec), "+|cmd")
        XCTAssertEqual(MokunHotKeys.normalizeSpec(MokunHotKeyID.decreaseTextSize.defaultSpec), "-|cmd")
        XCTAssertEqual(MokunHotKeys.normalizeSpec(MokunHotKeyID.resetTextSize.defaultSpec), "0|cmd")
        XCTAssertNotNil(MokunHotKeys.keyboardShortcut(spec: MokunHotKeyID.increaseTextSize.defaultSpec))
        XCTAssertNotNil(MokunHotKeys.keyboardShortcut(spec: MokunHotKeyID.decreaseTextSize.defaultSpec))
        XCTAssertNotNil(MokunHotKeys.keyboardShortcut(spec: MokunHotKeyID.resetTextSize.defaultSpec))
    }

    func testHotKeyDefaultsAreUnique() {
        let specs = MokunHotKeyID.allCases.map { MokunHotKeys.normalizeSpec($0.defaultSpec) }
        XCTAssertEqual(Set(specs).count, specs.count)
    }

    func testChatTextSizeStepsStayInRange() {
        let lower = Double(ChatTextSize.pointRange.lowerBound)
        let upper = Double(ChatTextSize.pointRange.upperBound)
        XCTAssertEqual(ChatTextSize.larger(than: ChatTextSize.defaultPoints), ChatTextSize.defaultPoints + 1)
        XCTAssertEqual(ChatTextSize.smaller(than: ChatTextSize.defaultPoints), ChatTextSize.defaultPoints - 1)
        XCTAssertEqual(ChatTextSize.larger(than: upper), upper)
        XCTAssertEqual(ChatTextSize.smaller(than: lower), lower)
        XCTAssertEqual(ChatTextSize.larger(than: 40), upper)
        XCTAssertEqual(ChatTextSize.smaller(than: 13.6), 13)
        XCTAssertFalse(ChatTextSize.canGrow(upper))
        XCTAssertFalse(ChatTextSize.canShrink(lower))
        XCTAssertTrue(ChatTextSize.canGrow(ChatTextSize.defaultPoints))
        XCTAssertTrue(ChatTextSize.pointRange.contains(Int(ChatTextSize.defaultPoints)))
    }
}
