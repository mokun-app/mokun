// MokunWindowChrome.swift

import SwiftUI

struct LaunchingView: View {
    @Environment(RuntimeManager.self) private var runtimeManager

    var body: some View {
        MokunLaunchSkeleton(
            title: .verbatim(launchTitle),
            subtitle: launchSubtitle.isEmpty ? nil : .verbatim(launchSubtitle)
        )
    }

    private var workspaceName: String {
        runtimeManager.currentWorkspace?.lastPathComponent ?? String(localized: "project", comment: "Fallback name of the project being opened")
    }

    private var launchTitle: String {
        if runtimeManager.surfaceMode.capabilities.requiresWorkspace {
            return String(localized: "Opening \(workspaceName)")
        }
        return runtimeManager.surfaceMode.capabilities.runtimeLoadingTitle
    }

    private var launchSubtitle: String {
        runtimeManager.surfaceMode.capabilities.runtimeLoadingSubtitle
    }
}

// MARK: - Window glass

/// Liquid Glass (`NSGlassEffectView`) as a window's ground, the view AppKit puts under a split view's sidebar;
/// over the system window background it reads as the same frosted, wallpaper-tinted glass. `tint` colours the
/// glass, nil leaves it clear.
struct WindowGlassView: NSViewRepresentable {
    var tint: NSColor?

    func makeNSView(context: Context) -> NSGlassEffectView {
        let view = NSGlassEffectView()
        view.style = .regular
        view.cornerRadius = 0
        view.tintColor = tint
        return view
    }

    func updateNSView(_ nsView: NSGlassEffectView, context: Context) {
        nsView.tintColor = tint
    }
}

struct WindowChromeConfigurator: NSViewRepresentable {
    let appearanceMode: MokunAppearanceMode
    /// The root window's ground is glass (`ShellWindowGround`): the window keeps the system window background
    /// beneath it, which macOS tints with the wallpaper and never lets other windows show through.
    var translucentGround = false
    @Environment(\.accessibilityReduceTransparency) private var reduceTransparency

    func makeCoordinator() -> WindowControlsPositioner {
        WindowControlsPositioner()
    }

    func makeNSView(context: Context) -> NSView {
        let view = NSView()
        let controls = context.coordinator
        Task { @MainActor in apply(to: view.window, controls: controls) }
        return view
    }

    func updateNSView(_ nsView: NSView, context: Context) {
        let controls = context.coordinator
        Task { @MainActor in apply(to: nsView.window, controls: controls) }
    }

    static func dismantleNSView(_ nsView: NSView, coordinator: WindowControlsPositioner) {
        coordinator.detach()
    }

    private func apply(to window: NSWindow?, controls: WindowControlsPositioner) {
        guard let window else { return }
        switch appearanceMode {
        case .system:
            window.appearance = nil
        case .light:
            window.appearance = NSAppearance(named: .aqua)
        case .dark:
            window.appearance = NSAppearance(named: .darkAqua)
        }
        let glass = translucentGround && !reduceTransparency
        let ground: NSColor = glass ? .clear : MokunTheme.windowChromeBackground
        window.isOpaque = false
        window.backgroundColor = glass ? .windowBackgroundColor : ground
        window.titlebarAppearsTransparent = true
        window.titleVisibility = .hidden
        window.titlebarSeparatorStyle = .none
        window.toolbar = nil
        window.styleMask.insert(.fullSizeContentView)
        window.contentView?.wantsLayer = true
        window.contentView?.layer?.backgroundColor = ground.cgColor
        window.contentView?.superview?.wantsLayer = true
        window.contentView?.superview?.layer?.backgroundColor = ground.cgColor
        window.isMovableByWindowBackground = false
        controls.attach(to: window)
    }
}


// MARK: - AppKit focus rings

/// SwiftUI `.focusEffectDisabled()` on the root covers buttons, lists, etc.
/// AppKit-backed text fields still need focusRingType cleared at the NSView layer.
extension NSTextField {
    open override var focusRingType: NSFocusRingType {
        get { .none }
        set { }
    }
}

extension NSTextView {
    open override var focusRingType: NSFocusRingType {
        get { .none }
        set { }
    }
}
