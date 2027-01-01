import SwiftUI
import AppKit

/// AppKit code editor for one tab at a time. Switching tabs swaps the text,
/// the selection and the undo stack (one `UndoManager` per tab), so undo
/// never replays another file's edits.
struct WorkspaceCodeEditor: NSViewRepresentable {
    let tabId: String
    @Binding var text: String
    let language: String
    let indentation: EditorTextCommands.Indentation
    let selection: NSRange
    var wrapLines: Bool = false
    var fontSize: CGFloat = MokunType.monoCaption
    /// Tabs still open; the undo stack of any other tab is released.
    var openTabIds: Set<String> = []
    let commands: WorkspaceEditorCommands
    var onSelectionChange: (NSRange) -> Void = { _ in }
    var onAddToChat: () -> Void = {}

    @Environment(\.colorScheme) private var colorScheme

    /// Above this, highlighting runs no more (regex over the whole buffer).
    static let highlightByteLimit = 400_000

    static func withinHighlightLimit(_ text: String) -> Bool {
        text.utf8.count <= highlightByteLimit
    }

    func makeCoordinator() -> Coordinator {
        Coordinator(parent: self)
    }

    func makeNSView(context: Context) -> EditorScrollView {
        let scroll = EditorScrollView()
        scroll.hasVerticalScroller = true
        scroll.autohidesScrollers = true
        scroll.borderType = .noBorder
        scroll.drawsBackground = false

        // TextKit 1: the line-number ruler reads line fragments directly.
        let tv = WorkspaceCodeTextView(usingTextLayoutManager: false)
        tv.delegate = context.coordinator
        tv.isRichText = false
        tv.allowsUndo = true
        tv.usesFindBar = true
        tv.isIncrementalSearchingEnabled = true
        tv.font = .monospacedSystemFont(ofSize: fontSize, weight: .regular)
        tv.textColor = NSColor(MokunTheme.ink)
        tv.insertionPointColor = MokunTheme.nsAccent
        tv.backgroundColor = .clear
        tv.drawsBackground = false
        tv.isVerticallyResizable = true
        tv.minSize = NSSize(width: 0, height: 0)
        tv.maxSize = NSSize(width: CGFloat.greatestFiniteMagnitude, height: CGFloat.greatestFiniteMagnitude)
        tv.autoresizingMask = [.width]
        tv.textContainerInset = NSSize(width: 6, height: 10)
        tv.textContainer?.lineFragmentPadding = 4
        tv.isAutomaticQuoteSubstitutionEnabled = false
        tv.isAutomaticDashSubstitutionEnabled = false
        tv.isAutomaticTextReplacementEnabled = false
        tv.isAutomaticSpellingCorrectionEnabled = false
        tv.isContinuousSpellCheckingEnabled = false
        tv.isGrammarCheckingEnabled = false
        tv.smartInsertDeleteEnabled = false

        scroll.documentView = tv
        let ruler = EditorLineNumberRuler(textView: tv)
        scroll.verticalRulerView = ruler
        scroll.hasVerticalRuler = true
        scroll.rulersVisible = true

        context.coordinator.textView = tv
        tv.onAddToChat = onAddToChat
        // Going to a line reports a selection, which a view update may not do.
        tv.onEnterWindow = { [commands] in Task { commands.revealAwaited() } }
        context.coordinator.ruler = ruler
        commands.textView = tv
        context.coordinator.configure(for: self, force: true)
        return scroll
    }

    func updateNSView(_ scroll: EditorScrollView, context: Context) {
        context.coordinator.parent = self
        context.coordinator.textView?.onAddToChat = onAddToChat
        commands.textView = context.coordinator.textView
        context.coordinator.configure(for: self, force: false)
        Task { [commands] in commands.revealAwaited() }
    }

    @MainActor
    final class Coordinator: NSObject, NSTextViewDelegate {
        var parent: WorkspaceCodeEditor
        weak var textView: WorkspaceCodeTextView?
        weak var ruler: EditorLineNumberRuler?
        private var currentTabId: String?
        private var undoManagers: [String: UndoManager] = [:]
        private var lastLanguage = ""
        private var lastColorScheme: ColorScheme?
        private var lastWrap: Bool?
        private var highlightTask: Task<Void, Never>?
        /// Suppresses delegate echo while the coordinator itself sets text/selection.
        private var isApplying = false

        init(parent: WorkspaceCodeEditor) {
            self.parent = parent
        }

        func configure(for editor: WorkspaceCodeEditor, force: Bool) {
            guard let tv = textView else { return }
            tv.indentation = editor.indentation
            tv.language = editor.language
            applyColors(editor: editor, textView: tv)
            if force || lastWrap != editor.wrapLines { applyWrap(editor.wrapLines, textView: tv) }

            if !editor.openTabIds.isEmpty {
                undoManagers = undoManagers.filter { editor.openTabIds.contains($0.key) }
            }
            let switchedTab = currentTabId != editor.tabId
            if switchedTab {
                currentTabId = editor.tabId
                if undoManagers[editor.tabId] == nil { undoManagers[editor.tabId] = UndoManager() }
            }
            if switchedTab || tv.string != editor.text {
                // An external replacement (tab switch, reload, agent write) —
                // pending highlight work belongs to the old buffer.
                highlightTask?.cancel()
                let reloadedSameTab = !switchedTab
                if reloadedSameTab { undoManagers[editor.tabId]?.removeAllActions() }
                isApplying = true
                tv.string = editor.text
                tv.tabId = editor.tabId
                applyBaseAttributes(tv)
                highlight(tv, editor: editor)
                let length = (editor.text as NSString).length
                let selection = NSMaxRange(editor.selection) <= length
                    ? editor.selection
                    : NSRange(location: length, length: 0)
                tv.setSelectedRange(selection)
                if switchedTab {
                    // A new file starts at its left edge, not at the old tab's offset.
                    let scroll = tv.enclosingScrollView as? EditorScrollView
                    scroll?.scrollToLeadingEdge()
                    scroll?.centerSelection()
                }
                isApplying = false
                ruler?.recalculateLines()
            } else if lastLanguage != editor.language || lastColorScheme != editor.colorScheme {
                applyBaseAttributes(tv)
                highlight(tv, editor: editor)
            }
            lastLanguage = editor.language
            lastColorScheme = editor.colorScheme
        }

        // MARK: Delegate

        func undoManager(for view: NSTextView) -> UndoManager? {
            currentTabId.flatMap { undoManagers[$0] }
        }

        func textDidChange(_ notification: Notification) {
            guard let tv = textView, !isApplying else { return }
            parent.text = tv.string
            scheduleHighlight()
        }

        func textViewDidChangeSelection(_ notification: Notification) {
            guard let tv = textView, !isApplying else { return }
            parent.onSelectionChange(tv.selectedRange())
        }

        // MARK: Appearance

        private func applyColors(editor: WorkspaceCodeEditor, textView tv: WorkspaceCodeTextView) {
            let dark = editor.colorScheme == .dark
            tv.currentLineColor = NSColor(MokunTheme.ink).withAlphaComponent(dark ? 0.06 : 0.045)
            tv.selectedTextAttributes = [
                .backgroundColor: MokunTheme.nsAccent.withAlphaComponent(dark ? 0.32 : 0.22)
            ]
            ruler?.numberColor = NSColor(MokunTheme.inkMuted).withAlphaComponent(0.7)
            ruler?.currentNumberColor = NSColor(MokunTheme.ink)
            // Opaque, same as the editor card: code scrolled under the gutter stays hidden.
            ruler?.backgroundColor = NSColor(MokunTheme.panelBackground)
            ruler?.needsDisplay = true
        }

        private func applyWrap(_ wrap: Bool, textView tv: NSTextView) {
            lastWrap = wrap
            guard let container = tv.textContainer, let scroll = tv.enclosingScrollView as? EditorScrollView else { return }
            scroll.hasHorizontalScroller = !wrap
            tv.isHorizontallyResizable = !wrap
            container.widthTracksTextView = wrap
            if wrap {
                let width = scroll.visibleTextWidth
                container.containerSize = NSSize(width: width, height: .greatestFiniteMagnitude)
                tv.frame.size.width = width
            } else {
                container.containerSize = NSSize(width: CGFloat.greatestFiniteMagnitude, height: .greatestFiniteMagnitude)
            }
            scroll.scrollToLeadingEdge()
            ruler?.needsDisplay = true
        }

        private func applyBaseAttributes(_ tv: NSTextView) {
            guard let storage = tv.textStorage else { return }
            let font = NSFont.monospacedSystemFont(ofSize: parent.fontSize, weight: .regular)
            let paragraph = NSMutableParagraphStyle()
            let spaceWidth = (" " as NSString).size(withAttributes: [.font: font]).width
            paragraph.defaultTabInterval = spaceWidth * CGFloat(parent.indentation.width)
            paragraph.tabStops = []
            paragraph.lineHeightMultiple = 1.15
            let attributes: [NSAttributedString.Key: Any] = [
                .font: font,
                .foregroundColor: NSColor(MokunTheme.ink),
                .paragraphStyle: paragraph
            ]
            storage.beginEditing()
            storage.setAttributes(attributes, range: NSRange(location: 0, length: storage.length))
            storage.endEditing()
            tv.typingAttributes = attributes
        }

        private func scheduleHighlight() {
            highlightTask?.cancel()
            let editor = parent
            highlightTask = Task { @MainActor [weak self] in
                try? await Task.sleep(for: .milliseconds(150))
                guard !Task.isCancelled, let self, let tv = self.textView else { return }
                self.highlight(tv, editor: editor)
            }
        }

        /// Colors only — the characters, selection and undo stack stay put.
        private func highlight(_ tv: NSTextView, editor: WorkspaceCodeEditor) {
            guard let storage = tv.textStorage else { return }
            let snapshot = tv.string
            guard WorkspaceCodeEditor.withinHighlightLimit(snapshot),
                  SyntaxHighlighter.supportedLanguages.contains(SyntaxHighlighter.normalize(editor.language)),
                  let highlighted = SyntaxHighlighter.highlight(
                      code: snapshot,
                      language: editor.language,
                      fontSize: editor.fontSize,
                      colorScheme: editor.colorScheme
                  ) else { return }
            let colored = NSAttributedString(highlighted)
            guard colored.string == snapshot, storage.length == colored.length else { return }
            storage.beginEditing()
            colored.enumerateAttribute(
                .foregroundColor,
                in: NSRange(location: 0, length: colored.length)
            ) { value, range, _ in
                if let color = value as? NSColor {
                    storage.addAttribute(.foregroundColor, value: color, range: range)
                }
            }
            colored.enumerateAttribute(.font, in: NSRange(location: 0, length: colored.length)) { value, range, _ in
                if let font = value as? NSFont {
                    storage.addAttribute(.font, value: font, range: range)
                }
            }
            storage.endEditing()
        }
    }
}
