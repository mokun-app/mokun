import AppKit
import SwiftUI

/// Reports whether the pane's window can be seen at all (not occluded, not
/// minimized, app not hidden), so the frame loop can stop when nobody looks.
struct BrowserWindowWatchProbe: NSViewRepresentable {
    let onChange: (Bool) -> Void

    func makeNSView(context: Context) -> ProbeView {
        let view = ProbeView()
        view.onChange = onChange
        return view
    }

    func updateNSView(_ view: ProbeView, context: Context) { view.onChange = onChange }

    final class ProbeView: NSView {
        var onChange: ((Bool) -> Void)?
        private var tokens: [NSObjectProtocol] = []

        override func viewDidMoveToWindow() {
            super.viewDidMoveToWindow()
            tokens.forEach(NotificationCenter.default.removeObserver)
            tokens = []
            guard let window else { return }
            let center = NotificationCenter.default
            let names: [(Notification.Name, AnyObject?)] = [
                (NSWindow.didChangeOcclusionStateNotification, window),
                (NSWindow.didMiniaturizeNotification, window),
                (NSWindow.didDeminiaturizeNotification, window),
                (NSApplication.didHideNotification, NSApp),
                (NSApplication.didUnhideNotification, NSApp)
            ]
            tokens = names.map { name, object in
                center.addObserver(forName: name, object: object, queue: .main) { [weak self] _ in
                    MainActor.assumeIsolated { self?.report() }
                }
            }
            report()
        }

        override func viewWillMove(toWindow newWindow: NSWindow?) {
            if newWindow == nil {
                tokens.forEach(NotificationCenter.default.removeObserver)
                tokens = []
            }
            super.viewWillMove(toWindow: newWindow)
        }

        private func report() {
            guard let window else { return }
            onChange?(BrowserPaneWatching.isWatching(
                occluded: !window.occlusionState.contains(.visible),
                miniaturized: window.isMiniaturized,
                appHidden: NSApp.isHidden
            ))
        }
    }
}
