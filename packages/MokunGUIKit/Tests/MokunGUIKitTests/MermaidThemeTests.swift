import XCTest
@testable import MokunGUIKit

final class MermaidThemeTests: XCTestCase {
    private let light = MermaidThemeTokens(
        isDark: false, background: "#f8f3e8", nodeFill: "#f4efe3", border: "#cbb899",
        borderSoft: "#d8c8af", ink: "#413427", inkMuted: "#685f51", panel: "#f8f3e8",
        panelMuted: "#efe8d7", accent: "#bf7331"
    )

    func testRolesComeFromTheMatchingTokens() {
        let vars = MermaidTheme(tokens: light).variables
        XCTAssertEqual(vars["primaryColor"], light.nodeFill)
        XCTAssertEqual(vars["primaryBorderColor"], light.border)
        XCTAssertEqual(vars["lineColor"], light.inkMuted)
        XCTAssertEqual(vars["signalColor"], light.inkMuted)
        XCTAssertEqual(vars["clusterBorder"], light.borderSoft)
        XCTAssertEqual(vars["edgeLabelBackground"], light.background)
        XCTAssertEqual(vars["noteBorderColor"], light.accent)
        XCTAssertEqual(vars["actorBkg"], light.nodeFill)
        XCTAssertEqual(vars["fontSize"], "\(Int(MermaidLayout.diagramFontSize))px")
        XCTAssertEqual(vars["fontSize"], "14px")
        for role in ["primaryTextColor", "textColor", "nodeTextColor", "noteTextColor", "actorTextColor", "signalTextColor"] {
            XCTAssertEqual(vars[role], light.ink, role)
        }
    }

    func testAccentAppearsOnlyInNotes() {
        let vars = MermaidTheme(tokens: light).variables
        let accentRoles = vars.filter { $0.value.lowercased() == light.accent }.map(\.key)
        XCTAssertEqual(accentRoles, ["noteBorderColor"])
    }

    func testNoteFillIsTwelvePercentAccentOverBackground() {
        let vars = MermaidTheme(tokens: light).variables
        // Per channel: 0.88 * background + 0.12 * accent, rounded.
        XCTAssertEqual(vars["noteBkgColor"], "#f1e4d2")
    }

    func testMixHandlesShortHexAndRejectsGarbage() {
        XCTAssertEqual(MermaidColor.mix("#000", over: "#fff", share: 0.5), "#808080")
        XCTAssertEqual(MermaidColor.mix("#102030", over: "not a color", share: 0.5), "#102030")
        XCTAssertEqual(MermaidColor.mix("#000000", over: "#ffffff", share: 7), "#ffffff")
    }

    func testJsonIsDeterministicAndThemeSensitive() {
        var dark = light
        dark.isDark = true
        dark.background = "#231a16"
        XCTAssertEqual(MermaidTheme(tokens: light).json, MermaidTheme(tokens: light).json)
        XCTAssertNotEqual(MermaidTheme(tokens: light).json, MermaidTheme(tokens: dark).json)
        let object = try? JSONSerialization.jsonObject(with: Data(MermaidTheme(tokens: light).json.utf8))
        XCTAssertEqual((object as? [String: String])?["background"], "#f8f3e8")
    }
}
