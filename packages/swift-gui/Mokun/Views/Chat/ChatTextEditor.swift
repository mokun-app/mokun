import SwiftUI
import AppKit
import MokunGUIKit
import UniformTypeIdentifiers

// MARK: - Autocomplete Event

enum AutocompleteEvent {
    /// A `#` or a word-start `@` opened the file menu; the offset is just past the trigger.
    case hashTyped(cursorUtf16Offset: Int)
    case arrowUp, arrowDown, tabOrEnter, escape, deletedPastHash
}

enum CommandPaletteEvent {
    case slashTyped, arrowUp, arrowDown, tabOrEnter, escape
}

/// The composer's text font: the chat text size in the surface's body face.
struct ComposerFont: Equatable {
    let size: Double
    let face: ProseFace

    var nsFont: NSFont { MokunTheme.bodyNSFont(size: CGFloat(size), face: face) }
}

/// `updateNSView` runs on every keystroke; the font is re-applied to the whole
/// draft (a full re-layout) only when the requested size or face actually changed.
enum ComposerFontState {
    static func needsReapply(applied: ComposerFont?, requested: ComposerFont) -> Bool {
        applied != requested
    }
}

/// A new text for the field as the one range that differs, so that text before it is left in place,
/// and where the selection (UTF-16, as the text view counts) goes with it.
struct ComposerTextEdit: Equatable {
    let range: NSRange
    let replacement: String
    let selection: NSRange

    init(from old: String, to new: String, selection: NSRange) {
        let before = Array(old.utf16)
        let after = Array(new.utf16)
        let shorter = min(before.count, after.count)
        var prefix = 0
        while prefix < shorter, before[prefix] == after[prefix] { prefix += 1 }
        // Never between the two halves of a surrogate pair.
        if prefix > 0, UTF16.isLeadSurrogate(before[prefix - 1]) { prefix -= 1 }
        var suffix = 0
        while suffix < shorter - prefix, before[before.count - 1 - suffix] == after[after.count - 1 - suffix] {
            suffix += 1
        }
        if suffix > 0, UTF16.isTrailSurrogate(before[before.count - suffix]) { suffix -= 1 }
        let replaced = NSRange(location: prefix, length: before.count - suffix - prefix)
        let inserted = after.count - suffix - prefix
        range = replaced
        replacement = String(decoding: after[prefix..<(prefix + inserted)], as: UTF16.self)

        let caretInsertion = selection.length == 0 && replaced.length == 0 && selection.location == replaced.location
        if NSMaxRange(selection) <= replaced.location && !caretInsertion {
            self.selection = selection
        } else if selection.location >= NSMaxRange(replaced) && !caretInsertion {
            self.selection = NSRange(location: selection.location + inserted - replaced.length, length: selection.length)
        } else {
            self.selection = NSRange(location: prefix + inserted, length: 0)
        }
    }
}

// MARK: - ChatTextEditor (NSViewRepresentable)

struct ChatTextEditor: NSViewRepresentable {
    @Binding var text: String
    var onSend: () -> Void
    var onAutocompleteEvent: ((AutocompleteEvent) -> Void)?
    var isAutocompleteActive: Bool = false
    var onCommandEvent: ((CommandPaletteEvent) -> Void)?
    var isCommandPaletteActive: Bool = false
    /// The one attachment entry for paste and drop (see ChatAttachmentSupport.collectImports).
    var onAttachmentImport: ((AttachmentImport) -> Void)?
    var placeholder: String = String(localized: "Tell Mokun what you're thinking…")
    var fontSize: Double = 14
    /// The chat's working folder: a dragged Folder-tab row is written relative to it.
    var workingFolder: String?
    /// The field grows with its text up to this height, then scrolls.
    var maxHeight: CGFloat = AutoSizingScrollView.defaultMaxHeight
    var minHeight: CGFloat = AutoSizingScrollView.preferredMinHeight
    /// Esc with no palette open; nil leaves Esc to the system.
    var onEscape: (() -> Void)?
    var onFocusChange: ((Bool) -> Void)?
    /// Height of the laid-out text, reported after layout (never during a view update).
    var onContentHeightChange: ((CGFloat) -> Void)?
    /// Whether an input method holds marked text in the field; false once `text` has what was composed.
    var onComposingChange: ((Bool) -> Void)?

    func makeCoordinator() -> Coordinator { Coordinator(parent: self) }

    func makeNSView(context: Context) -> NSScrollView {
        let scroll = AutoSizingScrollView()
        scroll.hasVerticalScroller   = false
        scroll.hasHorizontalScroller = false
        scroll.autohidesScrollers    = true
        scroll.borderType            = .noBorder
        scroll.drawsBackground       = false

        let tv = SendableTextView()
        tv.delegate              = context.coordinator
        tv.isRichText            = false
        tv.allowsUndo            = true
        let font = ComposerFont(size: fontSize, face: context.environment.proseFace)
        tv.font                  = font.nsFont
        tv.textColor             = MokunTheme.editorText
        tv.backgroundColor       = .clear
        tv.isVerticallyResizable   = true
        tv.isHorizontallyResizable = false
        tv.textContainerInset      = NSSize(width: 6, height: 7)
        tv.textContainer?.widthTracksTextView  = true
        tv.textContainer?.lineFragmentPadding  = 4
        tv.setContentHuggingPriority(.defaultLow,  for: .horizontal)
        tv.setContentHuggingPriority(.defaultHigh, for: .vertical)
        tv.setContentCompressionResistancePriority(.defaultLow,  for: .horizontal)
        tv.setContentCompressionResistancePriority(.required,    for: .vertical)
        tv.typingAttributes[.foregroundColor] = MokunTheme.editorText
        tv.insertionPointColor = MokunTheme.editorText
        tv.placeholderString = placeholder
        tv.setAccessibilityElement(true)
        tv.setAccessibilityRole(.textArea)
        tv.setAccessibilityLabel("Message composer")
        tv.setAccessibilityHelp(String(localized: "Type a message. Press Return to send, Shift-Return for a new line."))

        scroll.documentView = tv
        scroll.maxHeight    = maxHeight
        scroll.minHeight    = minHeight
        scroll.onContentHeightChange = onContentHeightChange
        context.coordinator.textView  = tv
        context.coordinator.appliedFont = font
        context.coordinator.scrollView = scroll
        updateCallbacks(tv)
        return scroll
    }

    func updateNSView(_ scroll: NSScrollView, context: Context) {
        guard let tv = scroll.documentView as? SendableTextView else { return }
        let coordinator = context.coordinator
        let requestedFont = ComposerFont(size: fontSize, face: context.environment.proseFace)
        if ComposerFontState.needsReapply(applied: coordinator.appliedFont, requested: requestedFont) {
            let editorFont = requestedFont.nsFont
            tv.font = editorFont
            tv.typingAttributes[.font] = editorFont
            coordinator.appliedFont = requestedFont
            (scroll as? AutoSizingScrollView)?.recalcHeight()
        }
        if tv.string != text {
            tv.replaceText(with: text)
            // Setting the text resets typingAttributes and the stored attributes.
            let editorFont = tv.font ?? requestedFont.nsFont
            tv.textColor = MokunTheme.editorText
            tv.typingAttributes[.foregroundColor] = MokunTheme.editorText
            tv.typingAttributes[.font] = editorFont
            if let textStorage = tv.textStorage {
                let range = NSRange(location: 0, length: textStorage.length)
                textStorage.addAttribute(.foregroundColor, value: MokunTheme.editorText, range: range)
                textStorage.addAttribute(.font, value: editorFont, range: range)
            }
            tv.applyTokenHighlight()
            (scroll as? AutoSizingScrollView)?.recalcHeight()
        }
        if let autoSizing = scroll as? AutoSizingScrollView,
           autoSizing.maxHeight != maxHeight || autoSizing.minHeight != minHeight {
            autoSizing.maxHeight = maxHeight
            autoSizing.minHeight = minHeight
            autoSizing.recalcHeight()
        }
        (scroll as? AutoSizingScrollView)?.onContentHeightChange = onContentHeightChange
        updateCallbacks(tv)
        tv.isAutocompleteActive = isAutocompleteActive
        tv.isCommandPaletteActive = isCommandPaletteActive
        tv.placeholderString = placeholder
        tv.workingFolder = workingFolder
    }

    private func updateCallbacks(_ tv: SendableTextView) {
        tv.onSend              = onSend
        tv.onAutocompleteEvent = onAutocompleteEvent
        tv.onCommandEvent      = onCommandEvent
        tv.onAttachmentImport  = onAttachmentImport
        tv.onEscape            = onEscape
        tv.onFocusChange       = onFocusChange
    }

    final class Coordinator: NSObject, NSTextViewDelegate, @unchecked Sendable {
        var parent: ChatTextEditor
        weak var textView: NSTextView?
        weak var scrollView: AutoSizingScrollView?
        /// The font last written to the text view; `nil` until `makeNSView` ran.
        var appliedFont: ComposerFont?
        private var focusObserver: NSObjectProtocol?

        init(parent: ChatTextEditor) {
            self.parent = parent
            super.init()
            focusObserver = NotificationCenter.default.addObserver(
                forName: .mokunFocusChatComposer,
                object: nil,
                queue: .main
            ) { [weak self] _ in
                MainActor.assumeIsolated {
                    guard let tv = self?.textView, !tv.isHiddenOrHasHiddenAncestor else { return }
                    tv.window?.makeFirstResponder(tv)
                }
            }
        }

        deinit {
            if let focusObserver {
                NotificationCenter.default.removeObserver(focusObserver)
            }
        }

        func textDidChange(_ n: Notification) {
            guard let tv = n.object as? NSTextView else { return }
            parent.text = tv.string
            scrollView?.recalcHeight()
            noteComposing(tv)
        }

        func textViewDidChangeSelection(_ n: Notification) {
            guard let tv = n.object as? NSTextView else { return }
            noteComposing(tv)
        }

        /// The end of a composition is told a turn later, when the text view has reported its text.
        private func noteComposing(_ tv: NSTextView) {
            if tv.hasMarkedText() {
                parent.onComposingChange?(true)
                return
            }
            DispatchQueue.main.async { [weak self, weak tv] in
                MainActor.assumeIsolated {
                    guard let self, let tv else { return }
                    self.parent.onComposingChange?(tv.hasMarkedText())
                }
            }
        }
    }
}

// MARK: - AutoSizingScrollView

class AutoSizingScrollView: NSScrollView {
    static let preferredMinHeight: CGFloat = 56
    static let defaultMaxHeight: CGFloat = 160
    var maxHeight: CGFloat = defaultMaxHeight
    var minHeight: CGFloat = preferredMinHeight
    var onContentHeightChange: ((CGFloat) -> Void)?
    private var reportedContentHeight: CGFloat = -1

    func recalcHeight() {
        invalidateIntrinsicContentSize()
        reportContentHeight()
    }

    /// Tells the owner how tall the text is, deferred so a view update never
    /// writes state while it is still being computed.
    private func reportContentHeight() {
        guard onContentHeightChange != nil,
              let tv = documentView as? NSTextView,
              let container = tv.textContainer,
              let layout = tv.layoutManager else { return }
        layout.ensureLayout(for: container)
        let height = layout.usedRect(for: container).height + tv.textContainerInset.height * 2
        guard height != reportedContentHeight else { return }
        reportedContentHeight = height
        DispatchQueue.main.async { [weak self] in self?.onContentHeightChange?(height) }
    }

    override func setFrameSize(_ newSize: NSSize) {
        let widthChanged = newSize.width != frame.width
        super.setFrameSize(newSize)
        if widthChanged {
            recalcHeight()
        }
    }

    static func resolvedHeight(
        contentHeight: CGFloat,
        minHeight: CGFloat = preferredMinHeight,
        maxHeight: CGFloat = 160
    ) -> CGFloat {
        let minimum = minHeight.isFinite ? max(0, minHeight) : preferredMinHeight
        let maximum = maxHeight.isNaN ? minimum : max(minimum, maxHeight)
        guard contentHeight.isFinite else { return minimum }
        return min(max(contentHeight, minimum), maximum)
    }

    override var intrinsicContentSize: NSSize {
        guard let tv = documentView as? NSTextView,
              let c  = tv.textContainer,
              let lm = tv.layoutManager else {
            return NSSize(width: NSView.noIntrinsicMetric, height: Self.preferredMinHeight)
        }
        lm.ensureLayout(for: c)
        let h = lm.usedRect(for: c).height + tv.textContainerInset.height * 2
        return NSSize(
            width: NSView.noIntrinsicMetric,
            height: Self.resolvedHeight(contentHeight: h, minHeight: minHeight, maxHeight: maxHeight)
        )
    }
}

// MARK: - SendableTextView

class SendableTextView: NSTextView {
    var onSend: (() -> Void)?
    var onAutocompleteEvent: ((AutocompleteEvent) -> Void)?
    var onCommandEvent: ((CommandPaletteEvent) -> Void)?
    var onAttachmentImport: ((AttachmentImport) -> Void)?
    var isAutocompleteActive = false
    var isCommandPaletteActive = false
    var onEscape: (() -> Void)?
    var onFocusChange: ((Bool) -> Void)?
    var workingFolder: String?
    var placeholderString: String = "" { didSet { if oldValue != placeholderString { needsDisplay = true } } }

    /// Changes only what differs, keeping the insertion point where it lies before the change. A field
    /// with marked text is replaced whole: a range edit would cut into the composition.
    func replaceText(with new: String) {
        guard let storage = textStorage, !hasMarkedText() else {
            string = new
            return
        }
        let edit = ComposerTextEdit(from: string, to: new, selection: selectedRange())
        breakUndoCoalescing()
        storage.replaceCharacters(in: edit.range, with: edit.replacement)
        setSelectedRange(edit.selection)
    }

    /// Tints the `#file` runs (`ComposerTokenHighlight`).
    func applyTokenHighlight() {
        ComposerTokenHighlight.apply(to: self)
    }

    // MARK: Appearance / focus

    // Re-anchor text color whenever macOS resets typingAttributes.
    // This happens on becomeFirstResponder and on appearance transitions,
    // and is the root cause of typed text being invisible on Macs whose
    // system appearance (dark) differs from the app's forced light window.
    override func becomeFirstResponder() -> Bool {
        let result = super.becomeFirstResponder()
        if result {
            textColor = MokunTheme.editorText
            insertionPointColor = MokunTheme.editorText
            typingAttributes[.foregroundColor] = MokunTheme.editorText
            onFocusChange?(true)
        }
        return result
    }

    override func resignFirstResponder() -> Bool {
        let result = super.resignFirstResponder()
        if result { onFocusChange?(false) }
        return result
    }

    override func viewDidMoveToWindow() {
        super.viewDidMoveToWindow()
        guard window != nil else { return }
        // Re-anchor colors once the view has a window with a known appearance.
        textColor = MokunTheme.editorText
        insertionPointColor = MokunTheme.editorText
        typingAttributes[.foregroundColor] = MokunTheme.editorText
    }

    override func viewDidChangeEffectiveAppearance() {
        super.viewDidChangeEffectiveAppearance()
        textColor = MokunTheme.editorText
        insertionPointColor = MokunTheme.editorText
        typingAttributes[.foregroundColor] = MokunTheme.editorText
        if let ts = textStorage {
            let range = NSRange(location: 0, length: ts.length)
            ts.addAttribute(.foregroundColor, value: MokunTheme.editorText, range: range)
        }
        applyTokenHighlight()
    }

    // MARK: Paste

    override func validateUserInterfaceItem(_ item: NSValidatedUserInterfaceItem) -> Bool {
        if item.action == #selector(paste(_:)) {
            if ChatAttachmentSupport.shouldHandlePasteAsAttachment() {
                return true
            }
        }
        return super.validateUserInterfaceItem(item)
    }

    override func performKeyEquivalent(with event: NSEvent) -> Bool {
        if event.modifierFlags.contains(.command),
           event.charactersIgnoringModifiers?.lowercased() == "v",
           ChatAttachmentSupport.shouldHandlePasteAsAttachment() {
            paste(self)
            return true
        }
        return super.performKeyEquivalent(with: event)
    }

    override func paste(_ sender: Any?) {
        let pasteboard = NSPasteboard.general

        if let onAttachmentImport, ChatAttachmentSupport.shouldHandlePasteAsAttachment(pasteboard) {
            let imported = ChatAttachmentSupport.collectImports(from: pasteboard)
            if !imported.isEmpty {
                onAttachmentImport(imported)
                return
            }
        }

        if let str = pasteboard.string(forType: .string) {
            let sample = str.prefix(64)
            let nonPrint = sample.unicodeScalars.filter { $0.value < 0x09 || ($0.value > 0x0d && $0.value < 0x20) }.count
            if nonPrint > 4 {
                let cleaned = String(String.UnicodeScalarView(str.unicodeScalars.filter {
                    !($0.value < 0x09 || ($0.value > 0x0d && $0.value < 0x20))
                }))
                if !cleaned.isEmpty { insertText(cleaned, replacementRange: selectedRange()) }
                return
            }
        }
        super.paste(sender)
    }

    // MARK: Drag & Drop

    private var isDragHighlighted = false {
        didSet { needsDisplay = true }
    }

    /// Plain-text NSTextView does not register image or file-promise drags on
    /// its own; without these the drop never reaches `performDragOperation`.
    override var acceptableDragTypes: [NSPasteboard.PasteboardType] {
        var types = super.acceptableDragTypes
        for type in ChatAttachmentSupport.dragTypes + [ComposerFileReference.pasteboardType] where !types.contains(type) {
            types.append(type)
        }
        return types
    }

    /// A Folder-tab row (reference) or attachable content (copy).
    private func acceptsDrag(_ pasteboard: NSPasteboard) -> Bool {
        ComposerFileReference.isPresent(in: pasteboard)
            || ChatAttachmentSupport.pasteboardHasAttachableContent(pasteboard)
    }

    override func draggingEntered(_ sender: NSDraggingInfo) -> NSDragOperation {
        if acceptsDrag(sender.draggingPasteboard) {
            isDragHighlighted = true
            return .copy
        }
        return super.draggingEntered(sender)
    }

    override func draggingUpdated(_ sender: NSDraggingInfo) -> NSDragOperation {
        acceptsDrag(sender.draggingPasteboard) ? .copy : super.draggingUpdated(sender)
    }

    override func draggingExited(_ sender: NSDraggingInfo?) {
        isDragHighlighted = false
        super.draggingExited(sender)
    }

    override func performDragOperation(_ sender: NSDraggingInfo) -> Bool {
        isDragHighlighted = false
        let pasteboard = sender.draggingPasteboard
        let route = ComposerDrop.route(pasteboard)
        if case .reference(let reference) = route {
            insertFileReference(reference)
            return true
        }
        if let onAttachmentImport, route == .attach {
            let imported = ChatAttachmentSupport.collectImports(from: pasteboard)
            if !imported.isEmpty {
                onAttachmentImport(imported)
                return true
            }
        }
        return super.performDragOperation(sender)
    }

    override func draw(_ dirtyRect: NSRect) {
        if isDragHighlighted {
            let rect = bounds.insetBy(dx: 2, dy: 2)
            let path = NSBezierPath(roundedRect: rect, xRadius: 10, yRadius: 10)
            NSColor(MokunTheme.accent).withAlphaComponent(0.10).setFill()
            path.fill()
            NSColor(MokunTheme.accent).withAlphaComponent(0.45).setStroke()
            path.lineWidth = 2
            let dashPattern: [CGFloat] = [6, 4]
            path.setLineDash(dashPattern, count: 2, phase: 0)
            path.stroke()
        }
        drawPlaceholderAndContent(dirtyRect)
    }

    // MARK: Keyboard

    override func keyDown(with event: NSEvent) {
        let ret = event.keyCode == 36; let tab = event.keyCode == 48
        let esc = event.keyCode == 53; let up  = event.keyCode == 126; let dn = event.keyCode == 125
        let shift = event.modifierFlags.contains(.shift)

        if isCommandPaletteActive {
            if up  { onCommandEvent?(.arrowUp);   return }
            if dn  { onCommandEvent?(.arrowDown); return }
            if esc { onCommandEvent?(.escape);    return }
            if tab || (ret && !shift) { onCommandEvent?(.tabOrEnter); return }
        }
        if isAutocompleteActive {
            if up  { onAutocompleteEvent?(.arrowUp);   return }
            if dn  { onAutocompleteEvent?(.arrowDown);  return }
            if esc { onAutocompleteEvent?(.escape);     return }
            if tab || (ret && !shift) { onAutocompleteEvent?(.tabOrEnter); return }
        }
        if esc, let onEscape { onEscape(); return }
        if ret && !shift { onSend?(); return }
        if ret &&  shift { insertNewline(nil); return }

        if event.characters == "#" || (event.characters == "@" && startsWord(at: selectedRange().location)) {
            super.keyDown(with: event)
            isAutocompleteActive = true
            onAutocompleteEvent?(.hashTyped(cursorUtf16Offset: selectedRange().location))
            return
        }
        if event.characters == "/" && selectedRange().location == 0 {
            super.keyDown(with: event)
            isCommandPaletteActive = true
            onCommandEvent?(.slashTyped)
            return
        }
        if event.keyCode == 51 && isAutocompleteActive {
            let utf16Pos = selectedRange().location
            if utf16Pos > 0, utf16Pos <= string.utf16.count {
                let idx = String.Index(utf16Offset: utf16Pos - 1, in: string)
                if string[idx] == "#" || string[idx] == "@" {
                    isAutocompleteActive = false
                    onAutocompleteEvent?(.deletedPastHash)
                }
            }
        }
        super.keyDown(with: event)
    }

    /// An `@` opens the file menu after whitespace; the draft's first `@` is the agent palette's (`AgentMention`),
    /// and one inside a word (`mia@example.org`) is just text.
    private func startsWord(at location: Int) -> Bool {
        guard location > 0, location <= string.utf16.count else { return false }
        let previous = String.Index(utf16Offset: location - 1, in: string)
        return string[previous].isWhitespace
    }

    // MARK: Placeholder

    private func drawPlaceholderAndContent(_ dirtyRect: NSRect) {
        super.draw(dirtyRect)
        guard string.isEmpty, !placeholderString.isEmpty else { return }
        let inset = textContainerInset
        let pad = textContainer?.lineFragmentPadding ?? 0
        let placeholderFont = font ?? MokunTheme.serifNSFont(size: NSFont.systemFontSize)
        let paragraphStyle = NSMutableParagraphStyle()
        paragraphStyle.lineBreakMode = .byTruncatingTail
        placeholderString.draw(
            in: NSRect(x: inset.width + pad, y: inset.height,
                       width: bounds.width - inset.width * 2 - pad * 2,
                       height: placeholderFont.boundingRectForFont.height),
            withAttributes: [.foregroundColor: MokunTheme.editorPlaceholder,
                              .font: placeholderFont,
                              .paragraphStyle: paragraphStyle]
        )
    }

    override var intrinsicContentSize: NSSize {
        guard let c = textContainer, let lm = layoutManager else { return super.intrinsicContentSize }
        lm.ensureLayout(for: c)
        return NSSize(width: NSView.noIntrinsicMetric,
                      height: lm.usedRect(for: c).height + textContainerInset.height * 2)
    }

    override func didChangeText() {
        super.didChangeText()
        applyTokenHighlight()
        invalidateIntrinsicContentSize()
    }
}
