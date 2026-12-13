import AppKit

/// Input methods and dead keys: marked text goes to the page as a composition,
/// the committed text ends it. The page owns the text; this view keeps none.
extension BrowserPageInputView: @preconcurrency NSTextInputClient {
    private func plainText(_ string: Any) -> String {
        (string as? NSAttributedString)?.string ?? (string as? String) ?? ""
    }

    func insertText(_ string: Any, replacementRange: NSRange) {
        if let input = composition.insert(plainText(string)) { onInput?(input) }
    }

    func setMarkedText(_ string: Any, selectedRange: NSRange, replacementRange: NSRange) {
        if let input = composition.setMarked(plainText(string), selection: selectedRange) { onInput?(input) }
    }

    func unmarkText() {
        if let input = composition.unmark() { onInput?(input) }
    }

    /// The composition is dropped: a click, or focus leaving the page.
    func cancelComposition() {
        guard composition.isActive else { return }
        inputContext?.discardMarkedText()
        if let input = composition.cancel() { onInput?(input) }
    }

    func hasMarkedText() -> Bool { composition.isActive }

    func markedRange() -> NSRange {
        composition.isActive ? NSRange(location: 0, length: composition.marked.utf16.count) : NSRange(location: NSNotFound, length: 0)
    }

    func selectedRange() -> NSRange { NSRange(location: composition.marked.utf16.count, length: 0) }

    func attributedSubstring(forProposedRange range: NSRange, actualRange: NSRangePointer?) -> NSAttributedString? { nil }

    func validAttributesForMarkedText() -> [NSAttributedString.Key] { [] }

    func characterIndex(for point: NSPoint) -> Int { 0 }

    /// The candidate window opens at the last place the user pointed at.
    func firstRect(forCharacterRange range: NSRange, actualRange: NSRangePointer?) -> NSRect {
        let local = NSRect(x: caretAnchor.x, y: caretAnchor.y, width: 1, height: 18)
        guard let window else { return local }
        return window.convertToScreen(convert(local, to: nil))
    }

    override func doCommand(by selector: Selector) {
        // Escape cancels a composition the input method left to us; every
        // other command is the input method's own editing.
        if composition.isActive, selector == #selector(NSResponder.cancelOperation(_:)) {
            cancelComposition()
        }
    }
}
