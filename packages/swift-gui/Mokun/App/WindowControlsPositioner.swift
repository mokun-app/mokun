import AppKit

/// Keeps the traffic lights at the shell's titlebar position. AppKit re-lays
/// them out to its default spot on resize, fullscreen, key changes and
/// titlebar relayout; observing the buttons' own frames catches every one of
/// those paths instead of re-applying only when SwiftUI happens to update.
@MainActor
final class WindowControlsPositioner {
    private weak var window: NSWindow?
    private var observers: [NSObjectProtocol] = []

    func attach(to window: NSWindow) {
        if self.window !== window {
            detach()
            self.window = window
            let buttons = Self.buttons(in: window)
            let observed: [NSView] = buttons + (buttons.first?.superview.map { [$0] } ?? [])
            for view in observed {
                view.postsFrameChangedNotifications = true
                observers.append(NotificationCenter.default.addObserver(
                    forName: NSView.frameDidChangeNotification,
                    object: view,
                    queue: .main
                ) { [weak self] _ in
                    MainActor.assumeIsolated { self?.reposition() }
                })
            }
            observers.append(NotificationCenter.default.addObserver(
                forName: NSWindow.didResizeNotification,
                object: window,
                queue: nil
            ) { [weak self] _ in
                MainActor.assumeIsolated { self?.apply() }
            })
        }
        reposition()
    }

    func detach() {
        observers.forEach(NotificationCenter.default.removeObserver)
        observers = []
        window = nil
    }

    private var settlePending = false

    /// Frame notifications arrive in the middle of AppKit's titlebar layout, and a button
    /// AppKit is placing ignores a move from inside its own notification: the next button's
    /// pass corrects it, but the zoom button is the last. Settle once on the next run-loop
    /// turn, when that layout has finished. A resize does not wait for it: the turn's drawing
    /// would show the button jump, so the window's own notification applies before it.
    private func reposition() {
        apply()
        guard !settlePending else { return }
        settlePending = true
        DispatchQueue.main.async { [weak self] in
            MainActor.assumeIsolated {
                self?.settlePending = false
                self?.apply()
            }
        }
    }

    private func apply() {
        // Fullscreen shows the controls in the system's reveal strip — leave them.
        guard let window, !window.styleMask.contains(.fullScreen) else { return }
        var x = ShellTitlebarMetrics.windowControlsLeading
        for button in Self.buttons(in: window) {
            button.isHidden = false
            button.alphaValue = 1
            guard let superview = button.superview else { continue }
            let height = button.frame.height
            let topY = ShellTitlebarMetrics.controlCenterY - height / 2
            // No clamp: the shell's titlebar line may sit below the system titlebar view's own height, so the
            // frame may extend past that view's bottom edge instead of being pulled up to it.
            let y = superview.isFlipped ? topY : superview.bounds.height - topY - height
            let origin = NSPoint(x: x, y: y)
            // Equality guard: our own move posts a frame change, too.
            if button.frame.origin != origin { button.setFrameOrigin(origin) }
            x += button.frame.width + ShellTitlebarMetrics.windowControlsGap
        }
    }

    private static func buttons(in window: NSWindow) -> [NSButton] {
        [.closeButton, .miniaturizeButton, .zoomButton].compactMap { window.standardWindowButton($0) }
    }
}
