import AppKit

/// Owns AppKit auxiliary windows (mermaid/math preview, artifact preview)
/// until the user closes them.
///
/// `NSWindow.isReleasedWhenClosed` defaults to `true`: closing extra-releases
/// the object even while a Swift array still holds the pointer. The next
/// `isVisible` / retain on that slot is `objc_retain` of a zombie — the
/// mermaid “open in a window” button after a previous window was closed.
/// This plane is the single owner: take lifetime (`isReleasedWhenClosed =
/// false`), drop on `willClose`. Do not mint a second array + prune.
@MainActor
final class AuxiliaryWindowRetention {
    static let shared = AuxiliaryWindowRetention()

    private var windows: [NSWindow] = []
    /// willClose tokens keyed by window — remove-on-close without capturing
    /// the token in its own registration closure.
    private var closeObservers: [ObjectIdentifier: NSObjectProtocol] = [:]

    func retain(_ window: NSWindow) {
        window.isReleasedWhenClosed = false
        guard !windows.contains(where: { $0 === window }) else { return }
        windows.append(window)

        let windowID = ObjectIdentifier(window)
        // `queue: nil` runs on the posting thread (NSWindow.close is main-only)
        // so the slot is empty before close() returns — no later isVisible prune.
        closeObservers[windowID] = NotificationCenter.default.addObserver(
            forName: NSWindow.willCloseNotification,
            object: window,
            queue: nil
        ) { [weak self, weak window] _ in
            MainActor.assumeIsolated {
                self?.release(window)
            }
        }
    }

    /// Test seam (`@testable`). Production callers only `retain`.
    var retainedCount: Int { windows.count }

    /// Test seam (`@testable`). Production callers only `retain`.
    var retainedWindows: [NSWindow] { windows }

    /// Test seam — close leftover windows so cases do not leak into the next.
    func dropAll() {
        let snapshot = windows
        for window in snapshot {
            release(window)
            window.close()
        }
    }

    private func release(_ window: NSWindow?) {
        windows.removeAll { $0 === window }
        guard let window else { return }
        if let observer = closeObservers.removeValue(forKey: ObjectIdentifier(window)) {
            NotificationCenter.default.removeObserver(observer)
        }
    }
}
