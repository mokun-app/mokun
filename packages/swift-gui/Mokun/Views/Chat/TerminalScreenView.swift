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

    /// The terminal answering the shell (cursor position, device attributes). SwiftTerm would hand
    /// these to its delegate like keystrokes; keystrokes take another path, so they stay apart.
    nonisolated override func send(source: Terminal, data: ArraySlice<UInt8>) {
        let bytes = Array(data)
        DispatchQueue.main.async { [weak self] in
            MainActor.assumeIsolated { self?.onReply?(bytes) }
        }
    }

    override func viewDidChangeEffectiveAppearance() {
        super.viewDidChangeEffectiveAppearance()
        onAppearanceChange?()
    }

    override func viewDidMoveToWindow() {
        super.viewDidMoveToWindow()
        if window != nil { onAppearanceChange?() }
    }
}

@MainActor
final class SwiftTermScreen: NSObject, TerminalScreen, TerminalViewDelegate {
    let terminalView: TerminalView
    var onInput: ((String) -> Void)?
    var onReply: ((String) -> Void)?
    var onResize: ((_ cols: Int, _ rows: Int) -> Void)?

    /// The grid SwiftTerm last reported for the laid-out view; nil before layout.
    private(set) var size: (cols: Int, rows: Int)?

    /// Shell output may ask for a clipboard write (OSC 52); only a user who just typed gets one.
    private var clipboardGate = TerminalClipboardGate()

    override init() {
        let view = AppearanceAwareTerminalView(frame: .zero)
        terminalView = view
        super.init()
        view.terminalDelegate = self
        view.font = NSFont.monospacedSystemFont(ofSize: MokunType.monoCaption, weight: .regular)
        view.optionAsMetaKey = true
        view.onAppearanceChange = { [weak self] in self?.applyTheme() }
        view.onReply = { [weak self] bytes in self?.onReply?(String(decoding: bytes, as: UTF8.self)) }
        applyTheme()
    }

    func feed(_ text: String) { terminalView.feed(text: text) }

    func note(_ text: String) {
        // Dim, on its own line below the shell's last output.
        terminalView.feed(text: "\r\n\u{1B}[2m[\(text)]\u{1B}[0m\r\n")
    }

    func reset() { terminalView.resetToInitialState() }

    func focus() {
        Task { @MainActor [terminalView] in
            terminalView.window?.makeFirstResponder(terminalView)
        }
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
        onResize?(newCols, newRows)
    }

    func setTerminalTitle(source: TerminalView, title: String) {}
    func hostCurrentDirectoryUpdate(source: TerminalView, directory: String?) {}
    func scrolled(source: TerminalView, position: Double) {}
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
