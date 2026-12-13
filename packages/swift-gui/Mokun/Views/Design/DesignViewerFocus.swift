import AppKit
import Observation
import SwiftUI

/// Which design page the window's keys belong to: the Design preview and the chat Canvas page view each
/// claim their pane (`designViewer`). The View menu's text-size commands (⌘+ / ⌘− / ⌘0), Fit (⌘9) and the
/// Edit menu's Undo / Redo ask here first, so with a viewer in focus they zoom its page or step its page
/// history — the Tauri client's `use-companion-zoom` and `historyKeyOf` do the same — and everywhere else
/// they stay the menu's own (chat text size, the field's or the web view's undo). A viewer is in focus
/// when its page has the first responder, or the last press landed on its pane and nobody is typing.
@MainActor
@Observable
final class DesignViewerFocus {
    /// One viewer's claim on the keys.
    @MainActor
    @Observable
    final class Claim {
        @ObservationIgnored weak var host: DesignPreviewHost?
        /// The pane's frame, which presses are matched against.
        @ObservationIgnored weak var view: NSView?
        /// The pane is on screen (a mounted pane under the Canvas is not).
        var isShown = false
        /// A bare V, C or B named a page mode; `inPage` is true while the page itself has the first responder.
        /// Returns whether the viewer took the key (false hands it on to the page).
        @ObservationIgnored var onModeKey: ((DesignPageMode, _ inPage: Bool) -> Bool)?

        init() {}
    }

    /// The Design preview shows a deck page with its notes pane (View › Show / Hide Notes).
    var deckNotesOffered = false

    private(set) var claims: [Claim] = []
    @ObservationIgnored private weak var pressed: Claim?
    @ObservationIgnored private var monitor: Any?

    /// A page is on screen to take the keys: the menu then keeps its zoom commands enabled.
    var offersKeys: Bool {
        claims.contains { $0.isShown && $0.host?.target != nil }
    }

    func add(_ claim: Claim) {
        guard !claims.contains(where: { $0 === claim }) else { return }
        claims.append(claim)
        startMonitoring()
    }

    func remove(_ claim: Claim) {
        claims.removeAll { $0 === claim }
        if pressed === claim { pressed = nil }
        if claims.isEmpty { stopMonitoring() }
    }

    /// A press at `point` (window coordinates): the viewer whose pane it landed on, or none.
    func press(in window: NSWindow?, at point: NSPoint) {
        pressed = claims.first { claim in
            guard claim.isShown, let view = claim.view, let window, view.window === window else { return false }
            return view.convert(view.bounds, to: nil).contains(point)
        }
    }

    /// The page the keys belong to with `responder` as the first responder; nil outside a viewer.
    /// Whoever types keeps the keys: an editable text view (a field, the composer) is never a viewer's.
    func viewer(for responder: NSResponder?) -> DesignPreviewHost? {
        if (responder as? NSText)?.isEditable == true { return nil }
        if let web = responder as? DesignPreviewWKWebView, let host = web.host,
           claims.contains(where: { $0.isShown && $0.host === host }) {
            return host
        }
        guard let pressed, pressed.isShown, let host = pressed.host, host.target != nil else { return nil }
        return host
    }

    /// True when a viewer took the zoom chord; false leaves it to the menu's own command.
    @discardableResult
    func zoom(_ key: DesignZoomKey, in window: NSWindow? = NSApp.keyWindow) -> Bool {
        guard let host = viewer(for: window?.firstResponder) else { return false }
        host.zoomKey(key.rawValue)
        return true
    }

    /// True when a viewer took the undo / redo (its page history, with the history's own gates);
    /// false leaves it to the responder chain: the field's text undo, or the page's own.
    func step(_ step: DesignHistoryStep, in window: NSWindow? = NSApp.keyWindow) -> Bool {
        guard let host = viewer(for: window?.firstResponder) else { return false }
        return host.historyKey(step)
    }

    /// The page of `host` has the first responder and its agent reports Esc (`onPageEscape`): the pane's
    /// own Escape stays out of it, or one key would close two layers.
    func pageOwnsEscape(of host: DesignPreviewHost, in window: NSWindow? = NSApp.keyWindow) -> Bool {
        guard let web = window?.firstResponder as? DesignPreviewWKWebView else { return false }
        return web.host === host && host.handlesPageEscape && host.isReady
    }

    /// True when a viewer took a bare mode key (V, C, B). Nobody who types keeps one: a field, the composer and
    /// the page's own text editing are never a viewer's, and neither is a page the user is operating.
    func takesModeKey(_ event: NSEvent) -> Bool {
        let held = event.modifierFlags.intersection([.command, .control, .option, .shift])
        guard !event.isARepeat,
              let mode = DesignPageMode.pressed(event.charactersIgnoringModifiers ?? "", hasModifiers: !held.isEmpty),
              let window = event.window,
              let host = viewer(for: window.firstResponder),
              host.textEditing == nil,
              let claim = claims.first(where: { $0.isShown && $0.host === host }),
              claim.view?.window === window,
              let onModeKey = claim.onModeKey
        else { return false }
        return onModeKey(mode, window.firstResponder is DesignPreviewWKWebView)
    }

    // MARK: Presses

    private func startMonitoring() {
        guard monitor == nil else { return }
        monitor = NSEvent.addLocalMonitorForEvents(matching: [.leftMouseDown, .rightMouseDown, .keyDown]) { [weak self] event in
            let consumed = MainActor.assumeIsolated { () -> Bool in
                if event.type == .keyDown { return self?.takesModeKey(event) == true }
                self?.press(in: event.window, at: event.locationInWindow)
                return false
            }
            return consumed ? nil : event
        }
    }

    private func stopMonitoring() {
        if let monitor { NSEvent.removeMonitor(monitor) }
        monitor = nil
        pressed = nil
    }
}

extension View {
    /// This pane shows the design page of `host`: the menu's zoom and undo commands act on it while it is in
    /// focus (`DesignViewerFocus`). `isShown` is false while the pane is mounted but covered.
    func designViewer(
        host: DesignPreviewHost, isShown: Bool = true,
        onModeKey: ((DesignPageMode, _ inPage: Bool) -> Bool)? = nil
    ) -> some View {
        modifier(DesignViewerModifier(host: host, isShown: isShown, onModeKey: onModeKey))
    }
}

private struct DesignViewerModifier: ViewModifier {
    let host: DesignPreviewHost
    let isShown: Bool
    let onModeKey: ((DesignPageMode, Bool) -> Bool)?

    @Environment(DesignViewerFocus.self) private var focus
    @State private var claim = DesignViewerFocus.Claim()

    func body(content: Content) -> some View {
        content
            .background(DesignViewerAnchor(claim: claim))
            .onChange(of: isShown, initial: true) { _, shown in claim.isShown = shown }
            .onAppear {
                claim.host = host
                claim.onModeKey = onModeKey
                focus.add(claim)
            }
            .onDisappear { focus.remove(claim) }
    }
}

/// An invisible view the size of the pane, which presses are matched against.
private struct DesignViewerAnchor: NSViewRepresentable {
    let claim: DesignViewerFocus.Claim

    func makeNSView(context: Context) -> NSView {
        let view = AnchorView()
        claim.view = view
        return view
    }

    func updateNSView(_ view: NSView, context: Context) {
        claim.view = view
    }

    private final class AnchorView: NSView {
        override func hitTest(_ point: NSPoint) -> NSView? { nil }
    }
}
