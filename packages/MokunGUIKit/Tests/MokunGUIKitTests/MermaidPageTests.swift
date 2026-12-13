import XCTest
@testable import MokunGUIKit

final class MermaidPageTests: XCTestCase {
    func testRenderScriptInitializesStrictBaseThemeFromTheVariablesArgument() {
        let script = MermaidPage.renderScript
        XCTAssertTrue(script.contains("securityLevel: 'strict'"))
        XCTAssertTrue(script.contains("theme: 'base'"))
        XCTAssertTrue(script.contains("themeVariables: JSON.parse(variables)"))
        XCTAssertTrue(script.contains("htmlLabels: false"))
        XCTAssertTrue(script.contains("flowchart: { htmlLabels: false }"))
        XCTAssertTrue(script.contains("look: 'classic'"))
        XCTAssertTrue(script.contains("layout: 'dagre'"))
        XCTAssertTrue(script.contains("mermaid.render(id, source)"))
    }

    func testThemeJsonIsAValidArgumentForTheScript() throws {
        let tokens = MermaidThemeTokens(
            isDark: false, background: "#f8f3e8", nodeFill: "#f4efe3", border: "#cbb899",
            borderSoft: "#d8c8af", ink: "#413427", inkMuted: "#685f51", panel: "#f8f3e8",
            panelMuted: "#efe8d7", accent: "#bf7331"
        )
        let json = MermaidTheme(tokens: tokens).json
        let parsed = try JSONSerialization.jsonObject(with: Data(json.utf8)) as? [String: String]
        XCTAssertEqual(parsed?["background"], "#f8f3e8")
    }

    func testEnginePageLoadsTheLibraryOnlyWhenAPathIsGiven() {
        XCTAssertTrue(MermaidPage.engine(libraryPath: "mermaid/mermaid.min.js")
            .contains("<script src=\"mermaid/mermaid.min.js\"></script>"))
        XCTAssertFalse(MermaidPage.engine().contains("<script"))
    }

    func testEnginePageEscapesTheLibraryPath() {
        let page = MermaidPage.engine(libraryPath: "a\"><script>x</script>")
        XCTAssertFalse(page.contains("<script>x"))
        XCTAssertTrue(page.contains("&quot;"))
    }

    func testDisplayPageSizesTheSVGToTheViewAndPaintsTheBackground() {
        let page = MermaidPage.display(svg: "<svg viewBox=\"0 0 10 10\"></svg>", background: "#f8f3e8")
        XCTAssertTrue(page.contains("<svg viewBox=\"0 0 10 10\"></svg></body>"))
        XCTAssertTrue(page.contains("width: 100% !important; height: 100% !important; max-width: none !important"))
        XCTAssertTrue(page.contains("position: fixed"))
        XCTAssertTrue(page.contains("background: #f8f3e8;"))
        XCTAssertTrue(page.contains("name=\"viewport\""))
        XCTAssertTrue(page.contains("overflow: hidden"))
    }

    func testDisplayPageWithoutBackgroundPaintsNothing() {
        XCTAssertFalse(MermaidPage.display(svg: "<svg/>").contains("background:"))
    }

    func testBackgroundCannotBreakOutOfTheStyleRule() {
        for hostile in ["red; } </style><script>x</script>", "#fff}</style>", "url(http://x)\\"] {
            let page = MermaidPage.display(svg: "<svg/>", background: hostile)
            XCTAssertFalse(page.contains("<script>"), hostile)
            XCTAssertEqual(page.components(separatedBy: "</style>").count, 2, hostile)
        }
        XCTAssertEqual(MermaidPage.cssColor("rgb(10, 20, 30)"), "rgb(10, 20, 30)")
        XCTAssertNil(MermaidPage.cssColor("   "))
    }
}
