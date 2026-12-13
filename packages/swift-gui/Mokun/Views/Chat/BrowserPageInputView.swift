import AppKit
import SwiftUI

final class BrowserPageInputView: NSView {
    var frameSize: CGSize = .zero
    var mode: BrowserPageInputMode = .page {
        didSet {
            guard mode != oldValue else { return }
            window?.invalidateCursorRects(for: self)
            if mode != .area { areaRect = nil }
        }
    }
    var pageTitle = ""
    var onInput: ((BrowserPaneUserInput) -> Void)?
    var onEscape: (() -> Bool)?
    var onShortcut: ((BrowserPaneShortcut) -> Void)?
    var onArea: ((CGRect) -> Void)?

    var composition = BrowserPaneComposition()
    /// Last place the user pointed at (view coordinates): the candidate window opens there.
    var caretAnchor: CGPoint = .zero

    /// The button held and where it last was, so its release always arrives.
    private var pressed: (button: String, point: CGPoint)?
    private var areaStart: CGPoint?
    private var areaRect: CGRect? {
        didSet { needsDisplay = true }
    }

    override var isFlipped: Bool { true }
    override var acceptsFirstResponder: Bool { true }
    override func acceptsFirstMouse(for event: NSEvent?) -> Bool { true }

    override func resetCursorRects() {
        if mode != .page { addCursorRect(bounds, cursor: .crosshair) }
    }

    override func updateTrackingAreas() {
        super.updateTrackingAreas()
        trackingAreas.forEach(removeTrackingArea)
        addTrackingArea(NSTrackingArea(
            rect: bounds,
            options: [.mouseMoved, .activeInKeyWindow, .inVisibleRect],
            owner: self,
            userInfo: nil
        ))
    }

    override func viewWillMove(toWindow newWindow: NSWindow?) {
        if newWindow == nil { releasePointer() }
        super.viewWillMove(toWindow: newWindow)
    }

    override func resignFirstResponder() -> Bool {
        cancelComposition()
        return super.resignFirstResponder()
    }

    // MARK: Accessibility

    override func isAccessibilityElement() -> Bool { true }
    override func accessibilityRole() -> NSAccessibility.Role? { .group }
    override func accessibilityLabel() -> String? {
        pageTitle.isEmpty ? String(localized: "Web page") : pageTitle
    }
    override func accessibilityHelp() -> String? {
        String(localized: "Keys go to the web page. Press Shift-Escape or Control-F6 to move to the browser controls.")
    }

    // MARK: Pointer

    private var imageRect: CGRect {
        BrowserPaneGeometry.imageRect(container: bounds.size, imageSize: frameSize)
    }

    private func localPoint(_ event: NSEvent) -> CGPoint { convert(event.locationInWindow, from: nil) }

    private func viewportPoint(for event: NSEvent) -> CGPoint? {
        BrowserPaneGeometry.viewportPoint(local: localPoint(event), imageRect: imageRect, viewport: frameSize)
    }

    private func clampedPoint(for event: NSEvent) -> CGPoint? {
        BrowserPaneGeometry.clampedViewportPoint(local: localPoint(event), imageRect: imageRect, viewport: frameSize)
    }

    private func modifierNames(_ event: NSEvent) -> [String] {
        BrowserPaneKeyMapping.Modifiers(event.modifierFlags).playwrightNames
    }

    override func mouseDown(with event: NSEvent) { pointerDown(event, button: "left") }
    override func rightMouseDown(with event: NSEvent) { pointerDown(event, button: "right") }
    override func otherMouseDown(with event: NSEvent) {
        if event.buttonNumber == 2 { pointerDown(event, button: "middle") }
    }
    override func mouseDragged(with event: NSEvent) { pointerDragged(event) }
    override func rightMouseDragged(with event: NSEvent) { pointerDragged(event) }
    override func otherMouseDragged(with event: NSEvent) { pointerDragged(event) }
    override func mouseUp(with event: NSEvent) { pointerUp(event) }
    override func rightMouseUp(with event: NSEvent) { pointerUp(event) }
    override func otherMouseUp(with event: NSEvent) { pointerUp(event) }

    private func pointerDown(_ event: NSEvent, button: String) {
        window?.makeFirstResponder(self)
        cancelComposition()
        guard let point = viewportPoint(for: event) else { return }
        caretAnchor = localPoint(event)
        switch mode {
        case .element:
            if button == "left" {
                onInput?(.click(x: point.x, y: point.y, button: button, clickCount: 1))
            }
        case .area:
            if button == "left" {
                areaStart = localPoint(event)
                areaRect = CGRect(origin: areaStart ?? .zero, size: .zero)
            }
        case .page:
            pressed = (button, point)
            onInput?(.down(
                x: point.x, y: point.y, button: button,
                clickCount: max(1, event.clickCount), modifiers: modifierNames(event)
            ))
        }
    }

    private func pointerDragged(_ event: NSEvent) {
        if let start = areaStart {
            let end = localPoint(event)
            areaRect = CGRect(
                x: min(start.x, end.x), y: min(start.y, end.y),
                width: abs(start.x - end.x), height: abs(start.y - end.y)
            ).intersection(imageRect)
            return
        }
        guard let held = pressed, let point = clampedPoint(for: event) else { return }
        pressed = (held.button, point)
        onInput?(.move(x: point.x, y: point.y))
    }

    private func pointerUp(_ event: NSEvent) {
        if areaStart != nil {
            finishArea()
            return
        }
        guard let held = pressed else { return }
        pressed = nil
        let point = clampedPoint(for: event) ?? held.point
        onInput?(.up(
            x: point.x, y: point.y, button: held.button,
            clickCount: max(1, event.clickCount), modifiers: modifierNames(event)
        ))
    }

    /// The view leaves the window mid-gesture: the page must not keep a button held.
    private func releasePointer() {
        if let held = pressed {
            pressed = nil
            onInput?(.up(x: held.point.x, y: held.point.y, button: held.button, clickCount: 1))
        }
        areaStart = nil
        areaRect = nil
    }

    private func finishArea() {
        defer {
            areaStart = nil
            areaRect = nil
        }
        guard let rect = areaRect, rect.width >= 4, rect.height >= 4,
              let origin = BrowserPaneGeometry.viewportPoint(local: rect.origin, imageRect: imageRect, viewport: frameSize)
        else { return }
        let scale = frameSize.width / max(imageRect.width, 1)
        onArea?(CGRect(x: origin.x, y: origin.y, width: (rect.width * scale).rounded(), height: (rect.height * scale).rounded()))
    }

    override func draw(_ dirtyRect: NSRect) {
        guard let rect = areaRect else { return }
        NSColor(MokunTheme.accent).withAlphaComponent(0.14).setFill()
        rect.fill()
        NSColor(MokunTheme.accent).setStroke()
        let path = NSBezierPath(rect: rect)
        path.lineWidth = 1.5
        path.stroke()
    }

    /// Every move goes out; while a request is in flight the store's
    /// `BrowserPaneInputQueue` keeps only the latest, so a gesture's end arrives.
    override func mouseMoved(with event: NSEvent) {
        guard let point = viewportPoint(for: event) else { return }
        onInput?(.move(x: point.x, y: point.y))
    }

    /// Every wheel event goes out at once; while a request is in flight the
    /// store's `BrowserPaneInputQueue` adds the deltas up.
    override func scrollWheel(with event: NSEvent) {
        guard let point = viewportPoint(for: event) else { return }
        let rect = imageRect
        let delta = BrowserPaneGeometry.wheelDelta(
            scrollingDeltaX: event.scrollingDeltaX,
            scrollingDeltaY: event.scrollingDeltaY,
            precise: event.hasPreciseScrollingDeltas,
            scale: rect.width > 0 ? frameSize.width / rect.width : 1
        )
        guard delta != .zero else { return }
        onInput?(.wheel(x: point.x, y: point.y, deltaX: delta.width, deltaY: delta.height))
    }

    // MARK: Keys

    override func keyDown(with event: NSEvent) {
        let modifiers = BrowserPaneKeyMapping.Modifiers(event.modifierFlags)
        if BrowserPaneShortcuts.isLeaveChord(keyCode: event.keyCode, modifiers: modifiers) {
            onShortcut?(.leaveToChrome)
            return
        }
        if !composition.isActive, event.keyCode == 53, modifiers.isEmpty, onEscape?() == true { return }
        if !composition.isActive,
           let input = BrowserPaneKeyMapping.input(
               keyCode: event.keyCode,
               characters: event.characters,
               charactersIgnoringModifiers: event.charactersIgnoringModifiers,
               modifiers: modifiers
           ), !input.isText {
            onInput?(input)
            return
        }
        interpretKeyEvents([event])
    }

    /// The pasteboard belongs to this app, the page lives in the runtime's
    /// headless browser: paste hands it the pasteboard's text, copy and cut ask
    /// it for the page's selection. The Edit menu reaches these through the
    /// responder chain, ⌘V / ⌘C / ⌘X through `performKeyEquivalent`.
    @objc func paste(_ sender: Any?) {
        guard let input = BrowserPaneClipboard.pasteInput(text: BrowserPaneClipboard.readText()) else { return }
        onInput?(input)
    }

    @objc func copy(_ sender: Any?) { onInput?(.copy) }

    @objc func cut(_ sender: Any?) { onInput?(.cut) }

    /// ⌘ chords while the page has focus: clipboard and editing chords go to
    /// the page, the pane's browser shortcuts to the pane, anything the main
    /// menu or the app's window commands own stays with the app.
    override func performKeyEquivalent(with event: NSEvent) -> Bool {
        guard window?.firstResponder === self, event.modifierFlags.contains(.command) else {
            return super.performKeyEquivalent(with: event)
        }
        let modifiers = BrowserPaneKeyMapping.Modifiers(event.modifierFlags)
        switch BrowserPaneClipboard.command(
            charactersIgnoringModifiers: event.charactersIgnoringModifiers,
            modifiers: modifiers
        ) {
        case .paste: paste(nil); return true
        case .copy: copy(nil); return true
        case .cut: cut(nil); return true
        case nil: break
        }
        switch BrowserPaneShortcuts.route(
            charactersIgnoringModifiers: event.charactersIgnoringModifiers,
            modifiers: modifiers,
            menuOwns: BrowserPaneShortcuts.mainMenuOwns(event)
        ) {
        case .app:
            return super.performKeyEquivalent(with: event)
        case .pane(let shortcut):
            onShortcut?(shortcut)
            return true
        case .page:
            keyDown(with: event)
            return true
        }
    }
}

extension BrowserPaneUserInput {
    /// Plain typed text, which the input method gets to see first.
    var isText: Bool {
        if case .text = self { return true }
        return false
    }
}
