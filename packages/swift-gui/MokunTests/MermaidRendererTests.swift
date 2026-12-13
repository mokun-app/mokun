import AppKit
import MokunGUIKit
import SwiftUI
import WebKit
import XCTest
@testable import Mokun

/// The shared Mermaid engine: one hidden page, serialized renders, a cache keyed by
/// (source, theme), and the theme roles filled from the chat palette.
@MainActor
final class MermaidRendererTests: XCTestCase {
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

    private var light: MermaidTheme { PreviewTheme(isDark: false).mermaidTheme }
    private var dark: MermaidTheme { PreviewTheme(isDark: true).mermaidTheme }

    private func requireEngine() throws {
        guard let base = WebPreviewAssets.baseURL, WebPreviewAssets.hasMermaid(at: base) else {
            throw XCTSkip("mermaid.min.js is not bundled in this build")
        }
    }

    func testThemeRolesAreFilledFromTheChatPalette() {
        XCTAssertNotEqual(light.background, dark.background)
        XCTAssertEqual(light.variables["background"], light.background)
        XCTAssertTrue(light.background.hasPrefix("#") && light.background.count == 7)
        XCTAssertNotEqual(light.variables["lineColor"], light.variables["noteBorderColor"], "edges are not accent")
        XCTAssertNotEqual(dark.variables["primaryColor"], dark.background)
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
        let rep = data.flatMap { NSBitmapImageRep(data: $0) }
        XCTAssertNotNil(rep)
        let pixels = Double(rep?.pixelsWide ?? 0)
        XCTAssertEqual(pixels / diagram.size.width, 2, accuracy: 0.05)
    }
}
