import XCTest
@testable import Mokun

final class MokunFixedShortcutsTests: XCTestCase {
    func testRebindingOntoAFixedShortcutIsRefused() {
        for shortcut in MokunFixedShortcut.allCases {
            XCTAssertEqual(MokunHotKeys.conflict(for: shortcut.spec), .reserved(shortcut.label), shortcut.spec)
        }
    }

    func testEveryFixedSpecIsABindableKey() {
        for shortcut in MokunFixedShortcut.allCases {
            XCTAssertNotNil(MokunHotKeys.keyboardShortcut(spec: shortcut.spec), shortcut.spec)
        }
    }

    func testNoDefaultHotkeyShadowsAFixedShortcut() {
        let fixed = Set(MokunFixedShortcut.allCases.map { MokunHotKeys.normalizeSpec($0.spec) })
        for id in MokunHotKeyID.allCases {
            XCTAssertFalse(fixed.contains(MokunHotKeys.normalizeSpec(id.defaultSpec)), id.rawValue)
        }
    }
}
