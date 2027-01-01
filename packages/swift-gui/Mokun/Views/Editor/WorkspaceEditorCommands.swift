import AppKit

/// Commands the editor chrome sends into the live text view (toolbar buttons,
/// menu shortcuts, quick-open line jumps). The panel owns one; the
/// representable attaches its text view.
@MainActor
final class WorkspaceEditorCommands {
    weak var textView: WorkspaceCodeTextView?
    private var awaited: (tabId: String, lines: ClosedRange<Int>)?

    func focus() {
        guard let textView else { return }
        textView.window?.makeFirstResponder(textView)
    }

    /// Goes to `lines` once the text view on screen shows that tab, which a file
    /// being opened reaches in its own time.
    func reveal(_ lines: ClosedRange<Int>, in tabId: String) {
        awaited = (tabId, lines)
        revealAwaited()
    }

    func revealAwaited() {
        guard let awaited, let textView, textView.window != nil, textView.tabId == awaited.tabId else { return }
        self.awaited = nil
        reveal(awaited.lines)
    }

    /// One line gets the caret, several are selected.
    func reveal(_ lines: ClosedRange<Int>) {
        guard let textView else { return }
        let range = EditorTextCommands.range(of: lines, in: textView.string)
        textView.setSelectedRange(range)
        (textView.enclosingScrollView as? EditorScrollView)?.centerSelection()
        focus()
    }

    func showFind(replace: Bool = false) {
        guard let textView else { return }
        focus()
        let item = NSMenuItem()
        item.tag = replace
            ? Int(NSTextFinder.Action.showReplaceInterface.rawValue)
            : Int(NSTextFinder.Action.showFindInterface.rawValue)
        textView.performTextFinderAction(item)
    }

    func toggleComment() { textView?.toggleLineComment() }
    func indent() { textView?.shiftSelectedLines(outdent: false) }
    func outdent() { textView?.shiftSelectedLines(outdent: true) }
}
