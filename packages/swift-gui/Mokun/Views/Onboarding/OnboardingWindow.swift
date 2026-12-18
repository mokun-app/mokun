// Views/Onboarding/OnboardingWindow.swift
// The first-run window: one fixed size, no resizing, no full screen. The main window it borrows
// gets all of that back the moment the onboarding view leaves the screen.

import AppKit
import SwiftUI

enum OnboardingWindowSpec {
    /// The size every step is laid out for.
    static let size = CGSize(width: 1000, height: 680)

    /// The design size, held inside what the screen leaves free.
    static func contentSize(in visible: CGRect) -> CGSize {
        CGSize(width: min(size.width, visible.width), height: min(size.height, visible.height))
    }

    /// `frame` of the given size, centred in `visible`.
    static func centered(_ frame: CGSize, in visible: CGRect) -> CGRect {
        CGRect(
            x: visible.midX - frame.width / 2,
            y: visible.midY - frame.height / 2,
            width: frame.width,
            height: frame.height
        )
    }
}

/// Fixes the hosting window for as long as it is in the view tree.
struct OnboardingWindowLock: NSViewRepresentable {
    func makeCoordinator() -> OnboardingWindowGuard { OnboardingWindowGuard() }

    func makeNSView(context: Context) -> NSView {
        let view = WindowObservingView()
        let guardian = context.coordinator
        view.onWindow = { window in guardian.hold(window) }
        return view
    }

    func updateNSView(_ nsView: NSView, context: Context) { context.coordinator.reassert() }

    static func dismantleNSView(_ nsView: NSView, coordinator: OnboardingWindowGuard) {
        coordinator.release()
    }

    private final class WindowObservingView: NSView {
        var onWindow: ((NSWindow) -> Void)?

        override func viewDidMoveToWindow() {
            super.viewDidMoveToWindow()
            if let window { onWindow?(window) }
        }
    }
}

@MainActor
final class OnboardingWindowGuard {
    private struct Saved {
        let frame: CGRect
        let styleMask: NSWindow.StyleMask
        let behavior: NSWindow.CollectionBehavior
        let minSize: CGSize
        let maxSize: CGSize
        let zoomEnabled: Bool
    }

    private weak var window: NSWindow?
    private var saved: Saved?
    private var exitObserver: NSObjectProtocol?
    private var observers: [NSObjectProtocol] = []
    private var lockedFrame: CGRect?

    func hold(_ window: NSWindow) {
        guard self.window !== window else { return }
        release()
        self.window = window
        guard window.styleMask.contains(.fullScreen) else {
            lock(window)
            return
        }
        // Full screen first: the window cannot take its fixed size while it covers the screen.
        exitObserver = NotificationCenter.default.addObserver(
            forName: NSWindow.didExitFullScreenNotification, object: window, queue: .main
        ) { [weak self] _ in
            MainActor.assumeIsolated {
                guard let self, let window = self.window else { return }
                self.removeObserver()
                self.lock(window)
            }
        }
        window.toggleFullScreen(nil)
    }

    func release() {
        removeObserver()
        guard let window, let saved else {
            window = nil
            return
        }
        window.styleMask = saved.styleMask
        window.collectionBehavior = saved.behavior
        window.contentMinSize = saved.minSize
        window.contentMaxSize = saved.maxSize
        window.standardWindowButton(.zoomButton)?.isEnabled = saved.zoomEnabled
        window.setFrame(saved.frame, display: true, animate: false)
        self.window = nil
        self.saved = nil
    }

    /// Idempotent: puts back whatever the scene changed since the lock.
    func reassert() {
        guard let window, let frame = lockedFrame else { return }
        if window.styleMask.contains(.resizable) { window.styleMask.remove(.resizable) }
        if !window.collectionBehavior.contains(.fullScreenNone) {
            window.collectionBehavior.subtract([.fullScreenPrimary, .fullScreenAuxiliary, .fullScreenAllowsTiling])
            window.collectionBehavior.insert(.fullScreenNone)
        }
        if let zoom = window.standardWindowButton(.zoomButton), zoom.isEnabled { zoom.isEnabled = false }
        if window.frame.size != frame.size { window.setFrame(frame, display: true, animate: false) }
    }

    private func removeObserver() {
        if let exitObserver { NotificationCenter.default.removeObserver(exitObserver) }
        observers.forEach(NotificationCenter.default.removeObserver)
        exitObserver = nil
        observers = []
        lockedFrame = nil
    }

    private func lock(_ window: NSWindow) {
        saved = Saved(
            frame: window.frame,
            styleMask: window.styleMask,
            behavior: window.collectionBehavior,
            minSize: window.contentMinSize,
            maxSize: window.contentMaxSize,
            zoomEnabled: window.standardWindowButton(.zoomButton)?.isEnabled ?? true
        )
        let visible = (window.screen ?? NSScreen.main)?.visibleFrame ?? CGRect(origin: .zero, size: OnboardingWindowSpec.size)
        let content = OnboardingWindowSpec.contentSize(in: visible)
        window.styleMask.remove(.resizable)
        window.contentMinSize = content
        window.contentMaxSize = content
        lockedFrame = OnboardingWindowSpec.centered(window.frameRect(forContentRect: CGRect(origin: .zero, size: content)).size, in: visible)
        reassert()
        // The hosting scene re-applies its own sizing and style after the first layout: hold ours against it.
        let center = NotificationCenter.default
        let names: [Notification.Name] = [NSWindow.didResizeNotification, NSWindow.didBecomeKeyNotification, NSWindow.didUpdateNotification]
        observers = names.map { name in
            center.addObserver(forName: name, object: window, queue: .main) { [weak self] _ in
                MainActor.assumeIsolated { self?.reassert() }
            }
        }
    }
}
