import MokunGUIKit
import UIKit
import WebKit
import XCTest
@testable import MokunCompanion

/// The Companion's Mermaid engine: theme roles filled from `CompanionTheme`, one hidden
/// page with serialized renders, and a cache keyed by (source, theme).
@MainActor
final class CompanionMermaidTests: XCTestCase {
    static let flowTD = """
    flowchart TD
      A[User sends message] --> B{Has attachment?}
      B -->|yes| C[Attachment plane]
      B -->|no| D[Prompt build]
      C --> D
      D --> E[Provider call]
      E --> F{Tool call?}
      F -->|yes| G[Run tool] --> E
      F -->|no| H[Final answer]
    """
    static let flowLR = """
    flowchart LR
      A[Client request] --> B[Gateway] --> C[Auth service] --> D[Session store] --> E[Agent loop] --> F[Tool executor] --> G[Sandbox] --> H[File system] --> I[Checkpoint] --> J[Response stream]
    """
    static let sequence = """
    sequenceDiagram
      participant U as User
      participant G as Mac GUI
      participant R as Runtime
      participant L as LLM server
      participant T as Tool host
      U->>G: Send prompt
      G->>R: IPC chat.send
      R->>L: completion request
      L-->>R: tool_call read_file
      R->>T: execute read_file
      T-->>R: file contents
      R->>L: continue
      L-->>R: final answer
      R-->>G: stream tokens
      G-->>U: render
    """

    private var light: MermaidTheme { CompanionTheme.mermaidTheme(isDark: false) }
    private var dark: MermaidTheme { CompanionTheme.mermaidTheme(isDark: true) }

    private func requireEngine() throws {
        guard MermaidAssets.isBundled else { throw XCTSkip("mermaid.min.js is not bundled in this build") }
    }

    /// The expected values come from the token file every client's palette is generated from.
    func testTokensResolveToTheCompanionPaletteInBothAppearances() throws {
        struct Tokens: Decodable {
            struct Token: Decodable {
                struct Value: Decodable { let hex: String }
                let value: Value
                enum CodingKeys: String, CodingKey { case value = "$value" }
            }
            let light: [String: Token]
            let dark: [String: Token]
        }
        let tokensURL = URL(fileURLWithPath: #filePath)
            .deletingLastPathComponent() // MokunCompanionTests
            .deletingLastPathComponent() // ios-gui
            .deletingLastPathComponent() // packages
            .deletingLastPathComponent() // repo root
            .appendingPathComponent("design/tokens/palette.tokens.json")
        let tokens = try JSONDecoder().decode(Tokens.self, from: Data(contentsOf: tokensURL))

        for (name, color) in [("ink", CompanionTheme.ink), ("panelBackground", CompanionTheme.panelBackground)] {
            XCTAssertEqual(CompanionTheme.hex(of: color, dark: false), try XCTUnwrap(tokens.light[name]).value.hex, name)
            XCTAssertEqual(CompanionTheme.hex(of: color, dark: true), try XCTUnwrap(tokens.dark[name]).value.hex, name)
        }
    }

    /// WebKit rejects a rule list whose regex uses alternation; a list that does not compile loads no diagram.
    func testNetworkRuleListCompiles() async {
        let rules = await MermaidNetworkRule.resolve()
        XCTAssertNotNil(rules)
    }

    func testThemeRolesAreFilledFromTheChatPalette() {
        XCTAssertNotEqual(light.background, dark.background)
        XCTAssertEqual(light.variables["background"], light.background)
        XCTAssertEqual(light.variables["primaryBorderColor"], CompanionTheme.hex(of: CompanionTheme.border, dark: false))
        XCTAssertEqual(dark.variables["lineColor"], CompanionTheme.hex(of: CompanionTheme.inkMuted, dark: true))
        XCTAssertNotEqual(light.variables["lineColor"], light.variables["noteBorderColor"], "edges are not accent")
        XCTAssertNotEqual(dark.variables["primaryColor"], dark.background)
    }

    func testThemeIsKeptPerAppearance() {
        XCTAssertEqual(MermaidRenderer.theme(isDark: true), dark)
        XCTAssertEqual(MermaidRenderer.theme(isDark: false), light)
    }

    func testRendersTheSampleDiagramsWithTheirNaturalSize() async throws {
        try requireEngine()
        for source in [Self.flowTD, Self.flowLR, Self.sequence] {
            let outcome = await MermaidRenderer.shared.render(source, theme: light)
            guard case .diagram(let diagram) = outcome else { return XCTFail("not drawn: \(outcome)") }
            XCTAssertTrue(diagram.size.isUsable)
            XCTAssertTrue(diagram.svg.hasPrefix("<svg"))
        }
    }

    func testSecondRenderComesFromTheCache() async throws {
        try requireEngine()
        let source = "flowchart TD\n  A[One] --> B[Two]"
        XCTAssertNil(MermaidRenderer.shared.cached(source, theme: light))
        let first = await MermaidRenderer.shared.render(source, theme: light)
        XCTAssertEqual(MermaidRenderer.shared.cached(source, theme: light), first)
        XCTAssertNil(MermaidRenderer.shared.cached(source, theme: dark), "theme is part of the key")
    }

    func testInvalidSourceIsRejectedNotDrawn() async throws {
        try requireEngine()
        let outcome = await MermaidRenderer.shared.render("this is ((( not mermaid", theme: light)
        guard case .invalid = outcome else { return XCTFail("expected invalid, got \(outcome)") }
    }

    func testConcurrentRendersAreSerializedAndAllFinish() async throws {
        try requireEngine()
        let theme = light
        func source(_ index: Int) -> String { "flowchart LR\n  A\(index)[Start] --> B\(index)[End]" }
        async let first = MermaidRenderer.shared.render(source(0), theme: theme)
        async let second = MermaidRenderer.shared.render(source(1), theme: theme)
        async let third = MermaidRenderer.shared.render(source(2), theme: theme)
        async let again = MermaidRenderer.shared.render(source(0), theme: theme)
        let outcomes = await [first, second, third, again]
        for outcome in outcomes {
            guard case .diagram = outcome else { return XCTFail("not drawn: \(outcome)") }
        }
        XCTAssertEqual(outcomes[0], outcomes[3], "the same source asked twice shares one render")
    }

    func testPNGExportIsTwiceTheNaturalSize() async throws {
        try requireEngine()
        guard case .diagram(let diagram) = await MermaidRenderer.shared.render(Self.flowTD, theme: light) else {
            return XCTFail("not drawn")
        }
        let data = await MermaidExport.png(diagram, background: light.background)
        let image = data.flatMap { UIImage(data: $0) }
        XCTAssertNotNil(image)
        let pixels = Double(image?.cgImage?.width ?? 0)
        XCTAssertEqual(pixels / diagram.size.width, 2, accuracy: 0.05)
    }

    func testSVGExportIsAStandaloneFileNamedForTheShareSheet() async throws {
        try requireEngine()
        guard case .diagram(let diagram) = await MermaidRenderer.shared.render(Self.flowTD, theme: light) else {
            return XCTFail("not drawn")
        }
        let made = await MermaidExport.file(.svg, diagram: diagram, theme: light)
        let url = try XCTUnwrap(made)
        defer { try? FileManager.default.removeItem(at: url.deletingLastPathComponent()) }
        XCTAssertEqual(url.lastPathComponent, "diagram.svg")
        let text = try String(contentsOf: url, encoding: .utf8)
        XCTAssertTrue(text.contains("xmlns"))
        // Only the root element's `max-width` is dropped; label boxes inside keep theirs to wrap text.
        let rootTag = try XCTUnwrap(text.range(of: "<svg")).lowerBound
        let rootEnd = try XCTUnwrap(text[rootTag...].firstIndex(of: ">"))
        XCTAssertFalse(text[rootTag...rootEnd].contains("max-width"))
    }

    func testNavigationOtherThanThePagesOwnLoadIsCancelled() {
        let page = URL(string: "about:blank")
        let web = URL(string: "https://example.com")
        XCTAssertEqual(MermaidNavigation.policy(url: page, type: .other), .allow)
        XCTAssertEqual(MermaidNavigation.policy(url: web, type: .linkActivated), .cancel)
        XCTAssertEqual(MermaidNavigation.policy(url: web, type: .other), .cancel)
    }
}

/// Answer typography: gaps scale with the prose size; inline code is a pill in ink.
final class CompanionProseRhythmTests: XCTestCase {
    func testGapsAreEmRatios() {
        XCTAssertEqual(MokunType.proseBlockGap(proseSize: 20), 15, accuracy: 0.001)
        XCTAssertEqual(MokunType.proseListItemGap(proseSize: 20), 6, accuracy: 0.001)
        XCTAssertEqual(MokunType.inlineCodeSize(proseSize: 20), 17.2, accuracy: 0.001)
    }

    func testInlineCodeCarriesPillAndInk() {
        let out = MarkdownInline.render("call `run()` now", base: 18, typeSize: .large)
        let code = out.runs.filter { $0.inlinePresentationIntent?.contains(.code) == true }
        XCTAssertEqual(code.count, 1)
        XCTAssertNotNil(code.first?.backgroundColor)
        XCTAssertEqual(code.first?.foregroundColor, CompanionTheme.ink)
        XCTAssertEqual(String(out.characters), "call run() now")
    }
}
