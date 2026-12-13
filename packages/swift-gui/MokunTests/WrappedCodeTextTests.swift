import AppKit
import XCTest
@testable import Mokun

/// Consent / question code blocks: lines break only after whitespace, an
/// over-long token wraps at the line edge, and copy returns the command verbatim.
@MainActor
final class WrappedCodeTextTests: XCTestCase {
    private let command = #"node "$CLAUDE_SKILL_DIR/scripts/format-check.mjs" --config "$CLAUDE_PROJECT_DIR/.prettierrc.json" --changed-only --max-files 400 --quiet --report "$CLAUDE_PLUGIN_DATA/last-format-report.json""#

    private func view(_ text: String) -> WrappedCodeTextView {
        let view = WrappedCodeTextView()
        view.textStorage?.setAttributedString(NSAttributedString(string: text, attributes: [
            .font: NSFont.monospacedSystemFont(ofSize: 13, weight: .regular)
        ]))
        return view
    }

    func testLinesNeverBreakInsideAFlagAtAHyphen() {
        let view = view(command)
        let ns = command as NSString
        for width in stride(from: CGFloat(240), through: 720, by: 6) {
            let lines = view.lineRanges(forWidth: width)
            XCTAssertGreaterThan(lines.count, 0)
            XCTAssertEqual(lines.map(\.length).reduce(0, +), ns.length, "width \(width)")
            for line in lines.dropLast() {
                let breakAt = NSMaxRange(line)
                let before = ns.substring(with: NSRange(location: breakAt - 1, length: 1))
                let lineText = ns.substring(with: line)
                // Either a whitespace break, or a single token wider than the line.
                XCTAssertTrue(
                    before == " " || !lineText.contains(" "),
                    "width \(width): line ends inside a token: \(lineText)"
                )
            }
        }
    }

    func testOverlongTokenWrapsAtTheLineEdge() {
        let token = "/Users/dev/.mokun/skill-hook-snapshots/7f3a9c/repo-formatter/b41e0d9a/package/" + String(repeating: "deep-dir/", count: 20)
        let lines = view(token).lineRanges(forWidth: 200)
        XCTAssertGreaterThan(lines.count, 3)
        XCTAssertEqual(lines.map(\.length).reduce(0, +), (token as NSString).length)
    }

    func testCopyReturnsTheCommandVerbatim() {
        let view = view(command)
        let window = NSWindow(
            contentRect: NSRect(x: 0, y: 0, width: 320, height: 200),
            styleMask: [.borderless], backing: .buffered, defer: false
        )
        window.contentView = view
        view.frame = NSRect(x: 0, y: 0, width: 320, height: view.fittingHeight(forWidth: 320))
        XCTAssertGreaterThan(view.lineRanges(forWidth: 320).count, 1, "the command must wrap for this check to mean anything")
        XCTAssertEqual(view.string, command)
        view.selectAll(nil)
        XCTAssertEqual((view.string as NSString).substring(with: view.selectedRange()), command)
        // ⌘C writes the selected substring of the storage; wrapping is layout-only.
        let copied = view.attributedSubstring(forProposedRange: view.selectedRange(), actualRange: nil)?.string
        XCTAssertEqual(copied, command)
        XCTAssertFalse(copied?.unicodeScalars.contains { $0.value == 0x2060 || $0.value == 0x2011 || $0.value == 0x200B } ?? true)
        window.orderOut(nil)
    }
}
