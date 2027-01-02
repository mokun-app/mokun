import AppKit

/// Code text view: smart newline/tab, comment toggle, bracket pairing and a
/// current-line highlight. TextKit 1 so the line-number ruler can read line
/// fragments directly.
final class WorkspaceCodeTextView: NSTextView {
    var indentation: EditorTextCommands.Indentation = .defaultSpaces
    var language = "plaintext"
    /// The tab whose text is shown.
    var tabId: String?
    var onEnterWindow: () -> Void = {}
    var currentLineColor: NSColor = .clear
    var onAddToChat: () -> Void = {}

    override func viewDidMoveToWindow() {
        super.viewDidMoveToWindow()
        if window != nil { onEnterWindow() }
    }

    override func menu(for event: NSEvent) -> NSMenu? {
        let menu = super.menu(for: event)
        guard let menu, selectedRange().length > 0 else { return menu }
        let item = NSMenuItem(title: String(localized: "Add to chat"), action: #selector(addToChat), keyEquivalent: "")
        item.target = self
        if let shortcut = MokunHotKeys.keyboardShortcut(for: .focusComposer), shortcut.modifiers == .command {
            item.keyEquivalent = String(shortcut.key.character)
        }
        menu.insertItem(item, at: 0)
        menu.insertItem(.separator(), at: 1)
        return menu
    }

    @objc private func addToChat() { onAddToChat() }

    /// The key that goes to the message field takes the selected lines along.
    override func performKeyEquivalent(with event: NSEvent) -> Bool {
        guard window?.firstResponder === self, selectedRange().length > 0,
              MokunHotKeys.spec(from: event) == MokunHotKeys.spec(for: .focusComposer)
        else { return super.performKeyEquivalent(with: event) }
        onAddToChat()
        return true
    }

    override func insertNewline(_ sender: Any?) {
        apply(EditorTextCommands.newline(in: string, selection: selectedRange(), indentation: indentation))
    }

    override func insertTab(_ sender: Any?) {
        let selection = selectedRange()
        let ns = string as NSString
        if selection.length > 0, ns.substring(with: selection).contains("\n") {
            shiftSelectedLines(outdent: false)
            return
        }
        insertText(indentation.unit, replacementRange: selection)
    }

    override func insertBacktab(_ sender: Any?) {
        shiftSelectedLines(outdent: true)
    }

    override func insertText(_ string: Any, replacementRange: NSRange) {
        guard let typed = string as? String, typed.count == 1, let char = typed.first else {
            super.insertText(string, replacementRange: replacementRange)
            return
        }
        let selection = replacementRange.location == NSNotFound ? selectedRange() : replacementRange
        let ns = self.string as NSString
        // Typing the closing bracket right before the same one steps over it.
        if ")]}".contains(char), selection.length == 0, selection.location < ns.length,
           ns.substring(with: NSRange(location: selection.location, length: 1)) == typed {
            setSelectedRange(NSRange(location: selection.location + 1, length: 0))
            return
        }
        if let closing = EditorTextCommands.closing(for: char), shouldAutoPair(at: selection) {
            let selected = ns.substring(with: selection)
            apply(EditorTextCommands.Edit(
                range: selection,
                replacement: typed + selected + String(closing),
                selection: NSRange(location: selection.location + 1, length: (selected as NSString).length)
            ))
            return
        }
        super.insertText(string, replacementRange: replacementRange)
    }

    override func deleteBackward(_ sender: Any?) {
        let selection = selectedRange()
        let ns = string as NSString
        // Backspace between an empty pair removes both halves.
        if selection.length == 0, selection.location > 0, selection.location < ns.length {
            let before = ns.substring(with: NSRange(location: selection.location - 1, length: 1))
            let after = ns.substring(with: NSRange(location: selection.location, length: 1))
            if let open = before.first, EditorTextCommands.closing(for: open).map(String.init) == after {
                apply(EditorTextCommands.Edit(
                    range: NSRange(location: selection.location - 1, length: 2),
                    replacement: "",
                    selection: NSRange(location: selection.location - 1, length: 0)
                ))
                return
            }
        }
        super.deleteBackward(sender)
    }

    override func keyDown(with event: NSEvent) {
        let flags = event.modifierFlags.intersection(.deviceIndependentFlagsMask)
        if flags == .command {
            switch event.charactersIgnoringModifiers {
            case "/": toggleLineComment(); return
            case "]": shiftSelectedLines(outdent: false); return
            case "[": shiftSelectedLines(outdent: true); return
            default: break
            }
        }
        super.keyDown(with: event)
    }

    func toggleLineComment() {
        guard let edit = EditorTextCommands.toggleLineComment(
            in: string,
            selection: selectedRange(),
            language: language
        ) else { return }
        apply(edit)
    }

    func shiftSelectedLines(outdent: Bool) {
        apply(EditorTextCommands.shiftLines(
            in: string,
            selection: selectedRange(),
            indentation: indentation,
            outdent: outdent
        ))
    }

    /// Applies an edit through `shouldChangeText` so it lands on the undo stack
    /// and reaches the delegate like typing does.
    func apply(_ edit: EditorTextCommands.Edit) {
        guard isEditable, shouldChangeText(in: edit.range, replacementString: edit.replacement) else { return }
        textStorage?.replaceCharacters(in: edit.range, with: edit.replacement)
        didChangeText()
        setSelectedRange(edit.selection)
        scrollRangeToVisible(edit.selection)
    }

    private func shouldAutoPair(at selection: NSRange) -> Bool {
        let ns = string as NSString
        guard selection.length == 0 else { return true }
        let after = NSMaxRange(selection)
        guard after < ns.length else { return true }
        // Only pair before whitespace or a closing token — never in front of a word.
        let next = ns.character(at: after)
        guard let scalar = UnicodeScalar(next) else { return false }
        return CharacterSet.whitespacesAndNewlines.contains(scalar) || ")]},;:".unicodeScalars.contains(scalar)
    }

    // MARK: - Current line

    override func setSelectedRanges(
        _ ranges: [NSValue],
        affinity: NSSelectionAffinity,
        stillSelecting: Bool
    ) {
        super.setSelectedRanges(ranges, affinity: affinity, stillSelecting: stillSelecting)
        needsDisplay = true
        enclosingScrollView?.verticalRulerView?.needsDisplay = true
    }

    override func drawBackground(in rect: NSRect) {
        super.drawBackground(in: rect)
        guard let layoutManager, let textContainer, selectedRange().length == 0 else { return }
        let location = selectedRange().location
        let lineRect: NSRect
        if location >= (string as NSString).length, !layoutManager.extraLineFragmentRect.isEmpty {
            lineRect = layoutManager.extraLineFragmentRect
        } else {
            let glyph = layoutManager.glyphIndexForCharacter(at: min(location, max(0, (string as NSString).length - 1)))
            guard glyph < layoutManager.numberOfGlyphs else { return }
            lineRect = layoutManager.lineFragmentRect(forGlyphAt: glyph, effectiveRange: nil)
        }
        let highlight = NSRect(
            x: 0,
            y: lineRect.minY + textContainerOrigin.y,
            width: max(bounds.width, textContainer.size.width),
            height: lineRect.height
        )
        guard highlight.intersects(rect) else { return }
        currentLineColor.setFill()
        highlight.fill()
    }
}

/// Scroll view for the code editor. Modern `NSScrollView` floats rulers over
/// the clip view and reserves them as a leading content inset, but a
/// horizontally scrollable document still opens at x = 0 — underneath the
/// line numbers — until the user scrolls. Keep the leading edge pinned while
/// the view sits there (first layout, gutter growing a digit).
final class EditorScrollView: NSScrollView {
    private var pinnedLeadingInset: CGFloat = 0
    private var centered: (selection: NSRange, offset: CGFloat)?

    /// Brings the selection to the middle and keeps it there while the view
    /// changes its size (a column still opening), until the caret or the text moves.
    func centerSelection() {
        guard let textView = documentView as? NSTextView else { return }
        textView.scrollRangeToVisible(textView.selectedRange())
        textView.centerSelectionInVisibleArea(nil)
        centered = (textView.selectedRange(), contentView.bounds.origin.y)
    }

    override func setFrameSize(_ newSize: NSSize) {
        let holds = centered.map {
            $0.selection == (documentView as? NSTextView)?.selectedRange()
                && abs($0.offset - contentView.bounds.origin.y) < 0.5
        } ?? false
        super.setFrameSize(newSize)
        if holds { centerSelection() }
    }

    override func tile() {
        let wasAtLeadingEdge = abs(contentView.bounds.origin.x + pinnedLeadingInset) < 0.5
        super.tile()
        pinnedLeadingInset = contentView.contentInsets.left
        if wasAtLeadingEdge { scrollToLeadingEdge() }
    }

    func scrollToLeadingEdge() {
        let target = -contentView.contentInsets.left
        guard abs(contentView.bounds.origin.x - target) >= 0.5 else { return }
        contentView.scroll(to: NSPoint(x: target, y: contentView.bounds.origin.y))
        reflectScrolledClipView(contentView)
    }

    /// Width text can actually use — the clip minus the gutter inset.
    var visibleTextWidth: CGFloat {
        max(0, contentSize.width - contentView.contentInsets.left - contentView.contentInsets.right)
    }
}

/// Line numbers beside a `WorkspaceCodeTextView`, current line emphasized.
/// Floats over the clip view (see `EditorScrollView`), so it paints an opaque
/// background and clips itself: scrolled code must not show through it, and
/// its chrome must not bleed into the tab bar above.
final class EditorLineNumberRuler: NSRulerView {
    private var lineStartIndex = LineStartIndex()
    private nonisolated(unsafe) var editObservers: [NSObjectProtocol] = []
    var numberColor: NSColor = .secondaryLabelColor
    var currentNumberColor: NSColor = .labelColor
    var backgroundColor: NSColor = .textBackgroundColor

    init(textView: WorkspaceCodeTextView) {
        super.init(scrollView: textView.enclosingScrollView, orientation: .verticalRuler)
        clientView = textView
        clipsToBounds = true
        recalculateLines()
        observeEdits(of: textView)
    }

    deinit {
        editObservers.forEach(NotificationCenter.default.removeObserver)
    }

    /// Patches the line index from the storage's edit, so typing in a large file
    /// costs the lines after the caret, not a rescan of the buffer. Attribute-only
    /// edits (highlighting) change no line. The width waits for the finished edit:
    /// a new one lays the text out at once, and while the storage still processes
    /// the edit the layout manager holds the replaced text.
    private func observeEdits(of textView: NSTextView) {
        guard let storage = textView.textStorage else { return }
        let center = NotificationCenter.default
        let patched = center.addObserver(
            forName: NSTextStorage.didProcessEditingNotification, object: storage, queue: nil
        ) { [weak self] _ in
            MainActor.assumeIsolated {
                guard let self, let storage = self.textView?.textStorage,
                      storage.editedMask.contains(.editedCharacters) else { return }
                let edited = storage.editedRange
                let replaced = NSRange(location: edited.location, length: edited.length - storage.changeInLength)
                self.lineStartIndex.applyEdit(replaced: replaced, newLength: edited.length, in: storage.string as NSString)
                self.needsDisplay = true
            }
        }
        let finished = center.addObserver(
            forName: NSText.didChangeNotification, object: textView, queue: nil
        ) { [weak self] _ in MainActor.assumeIsolated { self?.updateThickness() } }
        editObservers = [patched, finished]
    }

    @available(*, unavailable)
    required init(coder: NSCoder) {
        fatalError("init(coder:) is not supported")
    }

    private var textView: NSTextView? { clientView as? NSTextView }

    var lineCount: Int { lineStartIndex.lineCount }

    private var font: NSFont {
        let size = (textView?.font?.pointSize ?? 13) - 1
        return .monospacedDigitSystemFont(ofSize: size, weight: .regular)
    }

    /// Rescans the whole buffer: an external replacement (tab switch, reload).
    /// Typing patches the index through `observeEdits`.
    func recalculateLines() {
        guard let text = textView?.string as NSString? else { return }
        lineStartIndex = LineStartIndex(text)
        updateThickness()
    }

    private func updateThickness() {
        // Measure a digit: `maximumAdvancement` spans the font's widest glyph
        // and made the gutter ~110 pt wide.
        let digitWidth = ("8" as NSString).size(withAttributes: [.font: font]).width
        let digits = max(3, String(lineStartIndex.lineCount).count)
        let width = ceil(CGFloat(digits) * digitWidth + 26)
        if abs(ruleThickness - width) > 0.5 { ruleThickness = width }
        needsDisplay = true
    }

    /// Replaces `NSRulerView`'s own chrome (light fill + border line) so the
    /// gutter reads as part of the editor surface.
    override func draw(_ dirtyRect: NSRect) {
        backgroundColor.setFill()
        dirtyRect.intersection(bounds).fill()
        drawHashMarksAndLabels(in: dirtyRect)
    }

    override func drawHashMarksAndLabels(in rect: NSRect) {
        guard let textView, let layoutManager = textView.layoutManager,
              let textContainer = textView.textContainer else { return }

        let visible = textView.visibleRect
        let glyphs = layoutManager.glyphRange(forBoundingRect: visible, in: textContainer)
        let chars = layoutManager.characterRange(forGlyphRange: glyphs, actualGlyphRange: nil)
        let caretLine = lineIndex(containing: textView.selectedRange().location)
        let attributes: (Bool) -> [NSAttributedString.Key: Any] = { current in
            [.font: self.font, .foregroundColor: current ? self.currentNumberColor : self.numberColor]
        }
        let length = (textView.string as NSString).length

        // Numbers sit on the code's baseline: with `lineHeightMultiple` the
        // glyphs hug the bottom of each fragment, so centering reads too high.
        var baselineOffset: CGFloat?
        var line = lineIndex(containing: chars.location)
        let lineStarts = lineStartIndex.starts
        while line < lineStarts.count, lineStarts[line] <= NSMaxRange(chars) {
            let start = lineStarts[line]
            let fragment: NSRect
            if start >= length {
                fragment = layoutManager.extraLineFragmentRect
                if fragment.isEmpty && line > 0 { break }
            } else {
                let glyph = layoutManager.glyphIndexForCharacter(at: start)
                fragment = layoutManager.lineFragmentRect(forGlyphAt: glyph, effectiveRange: nil)
                baselineOffset = layoutManager.location(forGlyphAt: glyph).y
            }
            let origin = convert(NSPoint(x: 0, y: fragment.minY + textView.textContainerOrigin.y), from: textView)
            let label = "\(line + 1)" as NSString
            let attrs = attributes(line == caretLine)
            let size = label.size(withAttributes: attrs)
            let y = baselineOffset.map { origin.y + $0 - font.ascender }
                ?? origin.y + (fragment.height - size.height) / 2
            label.draw(at: NSPoint(x: ruleThickness - size.width - 10, y: y), withAttributes: attrs)
            line += 1
        }
    }

    private func lineIndex(containing location: Int) -> Int {
        lineStartIndex.line(containing: location)
    }
}
