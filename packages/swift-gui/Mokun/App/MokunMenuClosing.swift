import AppKit

extension MokunMenuPresenter {
    /// What closes an open menu beside its rows: a click elsewhere, in this app or another, and a
    /// shortcut, which opens something the menu would stay on top of.
    static func closingMonitors(for panel: NSPanel) -> [Any] {
        let clicks: NSEvent.EventTypeMask = [.leftMouseDown, .rightMouseDown, .otherMouseDown]
        let inApp = NSEvent.addLocalMonitorForEvents(matching: clicks.union(.keyDown)) { [weak panel] event in
            MainActor.assumeIsolated {
                let closes = event.type == .keyDown
                    ? event.modifierFlags.contains(.command)
                    : event.window !== panel
                if closes { shared.dismiss() }
            }
            return event
        }
        let elsewhere = NSEvent.addGlobalMonitorForEvents(matching: [.leftMouseDown, .rightMouseDown]) { _ in
            Task { @MainActor in shared.dismiss() }
        }
        return [inApp, elsewhere].compactMap(\.self)
    }
}
