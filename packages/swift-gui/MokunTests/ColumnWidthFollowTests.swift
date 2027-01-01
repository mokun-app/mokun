import AppKit
import MokunGUIKit
import SwiftUI
import XCTest
@testable import Mokun

/// A block that lays itself out from its own width follows its column back when
/// that gets narrower. Held at the old width it pushes the whole transcript out.
@MainActor
final class ColumnWidthFollowTests: XCTestCase {
    private static let wide: CGFloat = 880
    private static let narrow: CGFloat = 324
    /// Fits the wide column unscaled and not the narrow one.
    private static let fittingFlow = """
    flowchart LR
      A[Command line] --> B[Options] --> C[Walker] --> D[Printer]
    """

    func testTableFollowsANarrowerColumn() {
        let table = TableBlock(
            headers: ["Step", "Where", "What"],
            alignments: [.leading, .leading, .leading],
            rows: [["Parse", "main", "reads it"], ["Walk", "walk", "lists files"]]
        )
        XCTAssertLessThanOrEqual(widthAfterNarrowing(table), Self.narrow)
    }

    func testDiagramFollowsANarrowerColumn() async throws {
        guard let base = WebPreviewAssets.baseURL, WebPreviewAssets.hasMermaid(at: base) else {
            throw XCTSkip("mermaid.min.js is not bundled in this build")
        }
        let theme = MermaidRenderer.theme(for: PreviewTheme.current(.light))
        guard case .diagram = await MermaidRenderer.shared.render(Self.fittingFlow, theme: theme) else {
            return XCTFail("the diagram did not render")
        }
        XCTAssertLessThanOrEqual(widthAfterNarrowing(MermaidBlock(code: Self.fittingFlow)), Self.narrow)
    }

    /// The width of the column around `block` once the host shrank from `wide` to `narrow`.
    private func widthAfterNarrowing(_ block: some View) -> CGFloat {
        let probe = NSView()
        let column = VStack(alignment: .leading, spacing: 0) { block }
            .background(WidthProbe(view: probe))
            .frame(maxWidth: .infinity, alignment: .leading)
            .environment(\.colorScheme, .light)
        let host = NSHostingView(rootView: column)
        host.sizingOptions = []
        let window = NSWindow(
            contentRect: NSRect(x: 0, y: 0, width: Self.wide, height: 700),
            styleMask: .borderless, backing: .buffered, defer: false
        )
        window.isReleasedWhenClosed = false
        window.contentView = host
        settle(host)
        XCTAssertEqual(probe.frame.width, Self.wide, accuracy: 1, "the block fills the wide column first")
        window.setContentSize(NSSize(width: Self.narrow, height: 700))
        settle(host)
        return probe.frame.width
    }

    private func settle(_ host: NSView) {
        for _ in 0..<12 {
            host.layoutSubtreeIfNeeded()
            RunLoop.main.run(until: Date().addingTimeInterval(0.02))
        }
    }
}

private struct WidthProbe: NSViewRepresentable {
    let view: NSView
    func makeNSView(context: Context) -> NSView { view }
    func updateNSView(_ nsView: NSView, context: Context) {}
}
