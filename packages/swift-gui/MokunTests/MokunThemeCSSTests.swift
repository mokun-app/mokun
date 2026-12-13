import SwiftUI
import XCTest
@testable import Mokun

final class MokunThemeCSSTests: XCTestCase {
    func testTokensResolveToTheirAppearanceAsSixDigitHex() {
        let dark = MokunTheme.cssHex(MokunTheme.windowBackground, dark: true)
        let light = MokunTheme.cssHex(MokunTheme.windowBackground, dark: false)
        for hex in [dark, light] {
            XCTAssertNotNil(hex.wholeMatch(of: /#[0-9a-f]{6}/), hex)
        }
        XCTAssertNotEqual(dark, light)
        XCTAssertNotEqual(dark, "#000000", "the colorset must resolve, not fall back")
    }

    /// The generated colorsets (contracts/palette.json) carry every role.
    func testEveryPaletteRoleResolvesFromTheCatalog() {
        for role in MokunPaletteRole.allCases {
            XCTAssertNotNil(NSColor(named: "Palette/\(role.rawValue)", bundle: MokunPaletteRole.bundle), role.rawValue)
        }
    }

    func testPreviewPagePaletteFollowsTheTheme() {
        let light = PreviewTheme(isDark: false)
        let dark = PreviewTheme(isDark: true)
        XCTAssertEqual(light.pageBackground, MokunTheme.cssHex(MokunTheme.windowBackground, dark: false))
        XCTAssertEqual(dark.accentColor, MokunTheme.cssHex(MokunTheme.accent, dark: true))
        XCTAssertNotEqual(light.textColor, dark.textColor)
    }
}
