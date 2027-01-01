import AppKit
import SwiftUI
import XCTest
@testable import Mokun

/// The editor on screen while its tab or its size changes: one text view shows file after file.
@MainActor
final class WorkspaceCodeEditorTabSwitchTests: XCTestCase {
    @Observable
    final class Shown {
        var tab = "long"
        var text: String
        var selection: NSRange
        init(text: String, selection: NSRange = NSRange(location: 0, length: 0)) {
            self.text = text
            self.selection = selection
        }
    }

    private struct Host: View {
        @Bindable var shown: Shown
        let commands: WorkspaceEditorCommands
        var body: some View {
            WorkspaceCodeEditor(
                tabId: shown.tab, text: $shown.text, language: "go", indentation: .defaultSpaces,
                selection: shown.selection, openTabIds: ["long", "short"], commands: commands
            )
        }
    }

    private func lines(_ count: Int) -> String {
        (1...count).map { $0 % 7 == 0 ? "" : "\tvalue\($0) := compute(\($0))" }.joined(separator: "\n") + "\n"
    }

    private func draw(_ window: NSWindow) throws {
        window.layoutIfNeeded()
        let view = try XCTUnwrap(window.contentView)
        let bitmap = try XCTUnwrap(view.bitmapImageRepForCachingDisplay(in: view.bounds))
        view.cacheDisplay(in: view.bounds, to: bitmap)
    }

    private func show(_ shown: Shown, _ commands: WorkspaceEditorCommands, height: CGFloat) -> NSWindow {
        let window = NSWindow(
            contentRect: NSRect(x: 0, y: 0, width: 760, height: height), styleMask: [.borderless],
            backing: .buffered, defer: false
        )
        window.isReleasedWhenClosed = false
        let host = NSHostingView(rootView: Host(shown: shown, commands: commands))
        host.sizingOptions = []
        window.contentView = host
        return window
    }

    private func assertCaretInSight(_ commands: WorkspaceEditorCommands, _ place: String) throws {
        let textView = try XCTUnwrap(commands.textView)
        let layout = try XCTUnwrap(textView.layoutManager)
        let glyph = layout.glyphIndexForCharacter(at: textView.selectedRange().location)
        let line = layout.lineFragmentRect(forGlyphAt: glyph, effectiveRange: nil)
            .offsetBy(dx: 0, dy: textView.textContainerOrigin.y)
        let visible = textView.visibleRect
        XCTAssertTrue(
            line.minY >= visible.minY - 1 && line.maxY <= visible.maxY + 1,
            "\(place): line at \(line.minY), in sight \(visible.minY)–\(visible.maxY)"
        )
    }

    func testAShortFileIsDrawnAfterALongOneScrolledFarDown() throws {
        let shown = Shown(text: lines(9000))
        let commands = WorkspaceEditorCommands()
        let window = show(shown, commands, height: 820)
        defer { window.close() }
        try draw(window)
        commands.reveal(3974...3974)
        try draw(window)

        for (tab, count, line) in [("short", 280, 113), ("long", 9000, 8000), ("short", 3, 2)] {
            commands.reveal(line...line, in: tab)
            shown.tab = tab
            shown.text = lines(count)
            RunLoop.main.run(until: Date().addingTimeInterval(0.05))
            try draw(window)
            XCTAssertEqual(commands.textView?.string, shown.text)
            try assertCaretInSight(commands, "line \(line) of \(count)")
        }
    }

    func testALineAskedForBeforeTheEditorIsOnScreenIsInSightOnceItIs() throws {
        let commands = WorkspaceEditorCommands()
        commands.reveal(81...81, in: "long")
        let window = show(Shown(text: lines(280)), commands, height: 1)
        defer { window.close() }
        window.layoutIfNeeded()
        RunLoop.main.run(until: Date().addingTimeInterval(0.05))
        window.setContentSize(NSSize(width: 760, height: 820))
        try draw(window)
        try assertCaretInSight(commands, "line 81")
    }

    /// The editor is made anew whenever its column opens; the tab brings the caret's place along.
    func testAnEditorMadeAnewOpensAtTheCaret() throws {
        let text = lines(280)
        let caret = EditorTextCommands.range(of: 81...81, in: text)
        let commands = WorkspaceEditorCommands()
        let window = show(Shown(text: text, selection: caret), commands, height: 820)
        defer { window.close() }
        try draw(window)
        XCTAssertEqual(commands.textView?.selectedRange(), caret)
        try assertCaretInSight(commands, "line 81")
    }

    func testAScrolledEditorStaysWhereItWasScrolledWhenItsSizeChanges() throws {
        let commands = WorkspaceEditorCommands()
        let window = show(Shown(text: lines(2000)), commands, height: 600)
        defer { window.close() }
        try draw(window)
        commands.reveal(1900...1900)
        commands.reveal(81...81)
        let clip = try XCTUnwrap(commands.textView?.enclosingScrollView?.contentView)
        clip.scroll(to: NSPoint(x: clip.bounds.origin.x, y: 9000))
        window.setContentSize(NSSize(width: 760, height: 820))
        try draw(window)
        XCTAssertEqual(clip.bounds.origin.y, 9000, accuracy: 1)
    }

    /// A hidden editor column is built anew when a link opens a file: the line was asked for before.
    func testALinkIntoAFileThatIsOpenInAHiddenColumnGoesToItsLine() async throws {
        let root = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
        try FileManager.default.createDirectory(at: root, withIntermediateDirectories: true)
        addTeardownBlock { try? FileManager.default.removeItem(at: root) }
        try lines(280).write(to: root.appendingPathComponent("a.go"), atomically: true, encoding: .utf8)
        let service = MokunAPIService.shared
        service.pendingSwitchSessionId = nil
        var state = try PreviewFixtures.decodeAgentState()
        state.workspaceRoot = root.path
        state.workingCopyRoot = nil
        service.applyFullState(state)
        let store = WorkspaceEditorStore()
        let window = NSWindow(
            contentRect: NSRect(x: 0, y: 0, width: 760, height: 820), styleMask: [.borderless],
            backing: .buffered, defer: false
        )
        window.isReleasedWhenClosed = false
        defer { window.close() }
        // The last time the column only comes back, and the caret is where it was left.
        for (line, asked) in [(113, true), (81, true), (81, false)] {
            store.openFile(workspaceRoot: root.path, relativePath: "a.go", lines: asked ? line...line : nil)
            while store.activeTab?.isLoading == true { try await Task.sleep(for: .milliseconds(5)) }
            let host = NSHostingView(rootView: WorkspaceEditorPanel()
                .environment(store).environment(WorkspaceExplorerStore())
                .environment(service).environment(MokunAppState()))
            host.sizingOptions = []
            window.contentView = host
            try draw(window)
            try await Task.sleep(for: .milliseconds(50))
            try draw(window)
            let textView = try XCTUnwrap(host.firstDescendant(WorkspaceCodeTextView.self))
            let commands = WorkspaceEditorCommands()
            commands.textView = textView
            XCTAssertEqual(
                textView.selectedRange().location,
                EditorTextCommands.range(of: line...line, in: textView.string).location
            )
            try assertCaretInSight(commands, "line \(line), asked for: \(asked)")
            window.contentView = nil
        }
    }
}

private extension NSView {
    func firstDescendant<T: NSView>(_ type: T.Type) -> T? {
        for view in subviews {
            if let hit = view as? T ?? view.firstDescendant(type) { return hit }
        }
        return nil
    }
}
