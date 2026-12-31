// Chat/TerminalScreenView.swift
// SwiftTerm as a terminal tab's screen: the drawing surface of a
// `TerminalSession`, themed from the Mokun tokens. The session owns the
// screen, so the drawer closing and reopening keeps the scrollback.

import AppKit
import SwiftTerm
import SwiftUI

/// SwiftTerm re-reads its colors when the appearance flips, and on entering a
/// window: the default background is painted by a layer that does not exist
/// before then.
private final class AppearanceAwareTerminalView: TerminalView {
    var onAppearanceChange: (() -> Void)?
    var onReply: (([UInt8]) -> Void)?
    let selection = TerminalSelection()
    /// The rows of the laid-out grid.
    var rows = 0
    /// Where the held mouse button went down, from the top left.
    private var pressedAt: CGPoint?

    /// The terminal answering the shell (cursor position, device attributes). SwiftTerm would hand
    /// these to its delegate like keystrokes; keystrokes take another path, so they stay apart.
    nonisolated override func send(source: Terminal, data: ArraySlice<UInt8>) {
        let bytes = Array(data)
        DispatchQueue.main.async { [weak self] in
            MainActor.assumeIsolated { self?.onReply?(bytes) }
        }
    }

    nonisolated override func selectionChanged(source: Terminal) {
        super.selectionChanged(source: source)
        DispatchQueue.main.async { [weak self] in
            MainActor.assumeIsolated { self?.selectionDidChange() }
        }
    }

    override func mouseDown(with event: NSEvent) {
        pressedAt = distanceFromTop(event)
        super.mouseDown(with: event)
    }

    override func mouseUp(with event: NSEvent) {
        super.mouseUp(with: event)
        let released = distanceFromTop(event)
        let end = [pressedAt ?? released, released].max { $0.y < $1.y } ?? released
        pressedAt = nil
        selection.end = end
        selectionDidChange()
    }

    override func rightMouseDown(with event: NSEvent) {
        guard selection.text != nil else { return super.rightMouseDown(with: event) }
        let menu = NSMenu()
        // SwiftTerm answers for this view's menu items and refuses every action it does not know.
        menu.autoenablesItems = false
        menu.allowsContextMenuPlugIns = false
        menu.addItem(withTitle: String(localized: "Add to chat"), action: #selector(addSelectionToChat), keyEquivalent: "")
            .target = self
        NSMenu.popUpContextMenu(menu, with: event, for: self)
    }

    @objc private func addSelectionToChat() { selection.addToChat() }

    /// The text under the button waits for the mouse: a drag still picks it.
    private func selectionDidChange() {
        guard selectionActive, pressedAt == nil else { return selection.clear() }
        selection.show(getSelection(), rowHeight: getOptimalFrameSize().height / CGFloat(max(1, rows)), topRow: topVisibleRow)
    }

    /// SwiftTerm tells the scroll position only as a share of the lines above the screen.
    var topVisibleRow: Int {
        guard scrollThumbsize > 0 else { return 0 }
        let linesAbove = Double(rows) / Double(scrollThumbsize) - Double(rows)
        return Int((scrollPosition * linesAbove).rounded())
    }

    private func distanceFromTop(_ event: NSEvent) -> CGPoint {
        let point = convert(event.locationInWindow, from: nil)
        return CGPoint(x: point.x, y: isFlipped ? point.y : bounds.height - point.y)
    }

    override func viewDidChangeEffectiveAppearance() {
        super.viewDidChangeEffectiveAppearance()
        onAppearanceChange?()
    }

    /// Takes the keyboard, or does so on entering a window: an opening drawer asks before its view is in one.
    func takeFocus() {
        focusWaits = window == nil
        window?.makeFirstResponder(self)
    }

    private var focusWaits = false

    override func viewDidMoveToWindow() {
        super.viewDidMoveToWindow()
        guard window != nil else { return }
        onAppearanceChange?()
        if focusWaits { takeFocus() }
    }
}

@MainActor
final class SwiftTermScreen: NSObject, TerminalScreen, TerminalViewDelegate {
    var terminalView: TerminalView { surface }
    var selection: TerminalSelection { surface.selection }
    private let surface: AppearanceAwareTerminalView
    var onInput: ((String) -> Void)?
    var onReply: ((String) -> Void)?
    var onResize: ((_ cols: Int, _ rows: Int) -> Void)?

    /// The grid SwiftTerm last reported for the laid-out view; nil before layout.
    private(set) var size: (cols: Int, rows: Int)?

    /// Shell output may ask for a clipboard write (OSC 52); only a user who just typed gets one.
    private var clipboardGate = TerminalClipboardGate()

    override init() {
        let view = AppearanceAwareTerminalView(frame: .zero)
        surface = view
        super.init()
        view.terminalDelegate = self
        view.font = NSFont.monospacedSystemFont(ofSize: MokunType.monoCaption, weight: .regular)
        view.optionAsMetaKey = true
        view.onAppearanceChange = { [weak self] in self?.applyTheme() }
        view.onReply = { [weak self] bytes in self?.onReply?(String(decoding: bytes, as: UTF8.self)) }
        selection.onAdded = { [weak view] in view?.selectNone() }
        applyTheme()
    }

    func feed(_ text: String) { terminalView.feed(text: text) }

    func note(_ text: String) {
        // Dim, on its own line below the shell's last output.
        terminalView.feed(text: "\r\n\u{1B}[2m[\(text)]\u{1B}[0m\r\n")
    }

    func reset() { terminalView.resetToInitialState() }

    func focus() {
        Task { @MainActor [surface] in surface.takeFocus() }
    }

    private func applyTheme() {
        TerminalPalette.apply(to: terminalView)
    }

    // MARK: TerminalViewDelegate

    func send(source: TerminalView, data: ArraySlice<UInt8>) {
        clipboardGate.noteUserInput()
        onInput?(String(decoding: data, as: UTF8.self))
    }

    func sizeChanged(source: TerminalView, newCols: Int, newRows: Int) {
        guard newCols > 0, newRows > 0 else { return }
        size = (newCols, newRows)
        surface.rows = newRows
        onResize?(newCols, newRows)
    }

    func setTerminalTitle(source: TerminalView, title: String) {}
    func hostCurrentDirectoryUpdate(source: TerminalView, directory: String?) {}
    func scrolled(source: TerminalView, position: Double) {
        selection.topRow = surface.topVisibleRow
    }
    func rangeChanged(source: TerminalView, startY: Int, endY: Int) {}
    func bell(source: TerminalView) { NSSound.beep() }

    func requestOpenLink(source: TerminalView, link: String, params: [String: String]) {
        guard let url = URL(string: link), ["http", "https"].contains(url.scheme?.lowercased()) else { return }
        NSWorkspace.shared.open(url)
    }

    func clipboardCopy(source: TerminalView, content: Data) {
        guard clipboardGate.allowsWrite(byteCount: content.count) else { return }
        guard let text = String(data: content, encoding: .utf8) else { return }
        NSPasteboard.general.clearContents()
        NSPasteboard.general.setString(text, forType: .string)
    }

    func clipboardRead(source: TerminalView) -> Data? { nil }
    func iTermContent(source: TerminalView, content: ArraySlice<UInt8>) {}
}

/// Decides whether the shell's own output may write the clipboard: not while the
/// user has been idle (a `cat` of an untrusted file after a long pause), and not
/// for a payload past a paste's size.
struct TerminalClipboardGate {
    /// Seconds after a keystroke in which a clipboard write still counts as the user's command.
    static let gestureWindow: Duration = .seconds(2)
    static let maxBytes = 100_000

    private var lastInput: ContinuousClock.Instant?

    mutating func noteUserInput(at now: ContinuousClock.Instant = .now) { lastInput = now }

    func allowsWrite(byteCount: Int, at now: ContinuousClock.Instant = .now) -> Bool {
        guard byteCount <= Self.maxBytes, let lastInput else { return false }
        return now - lastInput <= Self.gestureWindow
    }
}

/// The 16 ANSI slots and the default colors, from the theme tokens, resolved
/// for the view's own appearance.
@MainActor
enum TerminalPalette {
    static func apply(to view: TerminalView) {
        view.effectiveAppearance.performAsCurrentDrawingAppearance {
            let dark = view.effectiveAppearance.mokunIsDarkMode
            let ink = resolved(MokunTheme.ink)
            let background = resolved(MokunTheme.panelBackground)
            view.nativeForegroundColor = ink
            view.nativeBackgroundColor = background
            view.caretColor = resolved(MokunTheme.accent)
            view.selectedTextBackgroundColor = resolved(MokunTheme.accent).withAlphaComponent(0.3)
            view.installColors([
                color(dark ? resolved(MokunTheme.chromeRaised) : ink),
                color(resolved(MokunTheme.danger)),
                color(resolved(MokunTheme.success)),
                color(resolved(MokunTheme.warning)),
                color(NSColor.systemBlue),
                color(NSColor.systemPurple),
                color(NSColor.systemTeal),
                color(resolved(MokunTheme.inkSecondary)),
                color(resolved(MokunTheme.inkMuted)),
                color(resolved(MokunTheme.danger)),
                color(resolved(MokunTheme.success)),
                color(resolved(MokunTheme.warning)),
                color(NSColor.systemIndigo),
                color(NSColor.systemPink),
                color(NSColor.systemMint),
                color(ink)
            ])
        }
    }

    private static func resolved(_ color: SwiftUI.Color) -> NSColor {
        NSColor(color).usingColorSpace(.sRGB) ?? NSColor(color)
    }

    private static func color(_ source: NSColor) -> SwiftTerm.Color {
        let rgb = source.usingColorSpace(.sRGB) ?? source
        func channel(_ value: CGFloat) -> UInt16 { UInt16((max(0, min(1, value)) * 65535).rounded()) }
        return SwiftTerm.Color(
            red: channel(rgb.redComponent),
            green: channel(rgb.greenComponent),
            blue: channel(rgb.blueComponent)
        )
    }
}

/// Hosts the session's screen. The screen outlives this view: SwiftUI creates
/// and drops the representable with the drawer, the terminal keeps its state.
struct TerminalScreenView: NSViewRepresentable {
    let screen: SwiftTermScreen

    func makeNSView(context: Context) -> TerminalView {
        screen.focus()
        return screen.terminalView
    }

    func updateNSView(_ nsView: TerminalView, context: Context) {}
}
