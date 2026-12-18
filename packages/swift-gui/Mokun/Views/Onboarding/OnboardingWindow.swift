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

/// The frame the main window returns to when onboarding gives it up. macOS saves the window's frame as
/// it changes, so an app quit mid-onboarding comes back at the fixed size: the frame from before
/// onboarding is kept here until it is given back, and wins over the fixed one.
enum OnboardingReturnFrame {
    static func read(defaults: UserDefaults = .standard) -> CGRect? {
        guard let text = defaults.string(forKey: MokunDefaultsKey.onboardingReturnFrame) else { return nil }
        let frame = NSRectFromString(text)
        return frame.width > 0 && frame.height > 0 ? frame : nil
    }

    /// Records `current` unless an earlier frame is still owed, and returns the one to go back to.
    static func remember(_ current: CGRect, defaults: UserDefaults = .standard) -> CGRect {
        if let owed = read(defaults: defaults) { return owed }
        defaults.set(NSStringFromRect(current), forKey: MokunDefaultsKey.onboardingReturnFrame)
        return current
    }

    static func forget(defaults: UserDefaults = .standard) {
        defaults.removeObject(forKey: MokunDefaultsKey.onboardingReturnFrame)
    }
}

/// At launch without onboarding: gives the main window the frame an earlier onboarding still owes
/// (the app quit while it was open, after its last step had marked it done). Once per process.
struct OnboardingReturnFrameRestorer: NSViewRepresentable {
    @MainActor private static var didRun = false

    func makeNSView(context: Context) -> NSView {
        let view = WindowObservingView()
        view.onWindow = { window in
            guard !Self.didRun else { return }
            Self.didRun = true
            guard let frame = OnboardingReturnFrame.read() else { return }
            OnboardingReturnFrame.forget()
            // After the scene's own frame restore, which runs once the window is on screen.
            DispatchQueue.main.async { window.setFrame(window.constrainFrameRect(frame, to: window.screen), display: true) }
        }
        return view
    }

    func updateNSView(_ nsView: NSView, context: Context) {}
}

/// Reports the window it lands in.
private final class WindowObservingView: NSView {
    var onWindow: ((NSWindow) -> Void)?

    override func viewDidMoveToWindow() {
        super.viewDidMoveToWindow()
        if let window { onWindow?(window) }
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
        OnboardingReturnFrame.forget()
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
            frame: OnboardingReturnFrame.remember(window.frame),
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
