import AppKit

extension NSTextView {
    /// Drops the undo steps of what was typed here. Call it with every text the app sets itself: the steps
    /// name ranges of the old text, and undoing one past the end of the new text raises.
    func forgetTyping() {
        guard let textStorage else { return }
        undoManager?.removeAllActions(withTarget: textStorage)
    }
}
