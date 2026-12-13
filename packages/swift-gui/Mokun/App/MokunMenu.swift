// MokunMenu.swift
// The one themed menu for the Mac client (context menus, dropdowns, pickers).
//
// Native NSMenu rows are dense (22 pt, 13 pt text) and cannot take Mokun's
// palette, so menus looked like a different app next to the themed chrome
// (Tauri, Claude and ChatGPT draw their own). Call sites keep their SwiftUI
// content — `Button` / `Label` / `Divider`, `role: .destructive` — and only
// swap the container: `.contextMenu { … }` → `.mokunContextMenu { … }`,
// `Menu { … } label: { … }` → `MokunMenuButton { … } label: { … }`.

import AppKit
import SwiftUI

// MARK: - Metrics

/// Menu metrics — Tauri mirrors them in `MENU_METRICS` (`ui/primitives/Menu.tsx`).
enum MokunMenuMetrics {
    static let rowHeight: CGFloat = MokunControlSize.menuRow
    static let listPadding: CGFloat = 6
    static let rowInsetX: CGFloat = 12
    static let radius: CGFloat = 14
    static let rowRadius: CGFloat = 8
    static let minWidth: CGFloat = 220
    static let iconColumn: CGFloat = 18
}

// MARK: - Public API

extension View {
    /// Themed replacement for `.contextMenu`: right-click (or ⌃-click) opens
    /// the same content as a Mokun menu at the pointer. `isEnabled == false`
    /// (nothing to offer) attaches no catcher, so the system's own menu is
    /// never replaced by an empty one.
    func mokunContextMenu<MenuContent: View>(
        isEnabled: Bool = true,
        @ViewBuilder _ content: @escaping () -> MenuContent
    ) -> some View {
        overlay {
            if isEnabled { MokunContextMenuCatcher(content: { AnyView(content()) }) }
        }
    }
}

/// Themed replacement for a dropdown `Menu`: the label is a button that opens
/// the content as a Mokun menu below it.
struct MokunMenuButton<Label: View, Content: View>: View {
    @ViewBuilder let content: () -> Content
    @ViewBuilder let label: () -> Label
    var help: String? = nil

    @State private var anchor = MokunMenuAnchor()

    var body: some View {
        Button {
            // The anchor's snapshot can still hold the `isEnabled == false` of a
            // bar that waited for content; the button only fires when enabled,
            // so its rows start enabled and only their own `.disabled` counts.
            var environment = anchor.environment
            environment?.isEnabled = true
            MokunMenuPresenter.shared.present(
                AnyView(content()),
                at: .below(anchor.screenRect),
                host: anchor.view?.window,
                environment: environment
            )
        } label: {
            label()
        }
        .buttonStyle(.plain)
        .background(MokunMenuAnchorView(anchor: anchor))
        .help(help ?? "")
    }
}

// MARK: - Rows

/// Every `Button` inside a Mokun menu renders as a menu row: icon column,
/// 14 pt title, hover / keyboard highlight in the accent fill, destructive in
/// danger. Triggering a row closes the menu.
struct MokunMenuRowStyle: PrimitiveButtonStyle {
    func makeBody(configuration: Configuration) -> some View {
        MokunMenuRow(configuration: configuration)
    }
}

private struct MokunMenuRow: View {
    let configuration: PrimitiveButtonStyleConfiguration

    @Environment(\.isEnabled) private var isEnabled
    @Environment(\.mokunMenuDismiss) private var dismiss
    @Environment(MokunMenuKeyboard.self) private var keyboard
    @State private var isHovered = false
    @FocusState private var isFocused: Bool

    private var isDestructive: Bool { configuration.role == .destructive }
    /// The panel focuses its first row when it opens; that focus shows only
    /// once the user navigates with the keyboard, so a pointer-opened menu
    /// highlights just the row under the pointer.
    private var isHighlighted: Bool { isEnabled && (isHovered || (isFocused && keyboard.isActive)) }

    var body: some View {
        configuration.label
            .labelStyle(MokunMenuLabelStyle())
            .font(MokunType.chrome(MokunType.body))
            .lineLimit(1)
            .foregroundStyle(foreground)
            .frame(maxWidth: .infinity, minHeight: MokunMenuMetrics.rowHeight, alignment: .leading)
            .padding(.horizontal, MokunMenuMetrics.rowInsetX)
            .background(
                RoundedRectangle(cornerRadius: MokunMenuMetrics.rowRadius, style: .continuous)
                    .fill(highlightFill)
            )
            .opacity(isEnabled ? 1 : MokunOpacity.faint)
            .mokunTapAction(isEnabled: isEnabled, drawsFocusRing: false, perform: trigger)
            .focused($isFocused)
            .focusEffectDisabled()
            .onHover { hovering in
                isHovered = hovering
                if hovering { keyboard.isActive = false }
            }
    }

    private var highlightFill: Color {
        guard isHighlighted else { return .clear }
        return isDestructive ? MokunTheme.danger : MokunTheme.accentFill
    }

    private var foreground: Color {
        if isHighlighted { return isDestructive ? .white : MokunTheme.onAccent }
        return isDestructive ? MokunTheme.danger : MokunTheme.ink
    }

    private func trigger() {
        guard isEnabled else { return }
        dismiss()
        configuration.trigger()
    }
}

/// A `Toggle` in a menu is a row with a checkmark in the icon column, like
/// a native menu item — not a squeezed checkbox.
private struct MokunMenuToggleStyle: ToggleStyle {
    func makeBody(configuration: Configuration) -> some View {
        Button {
            configuration.isOn.toggle()
        } label: {
            Label {
                configuration.label
            } icon: {
                Image(systemName: "checkmark").opacity(configuration.isOn ? 1 : 0)
                    .accessibilityHidden(true)
            }
        }
        .accessibilityValue(configuration.isOn ? String(localized: "On", comment: "Toggle state") : String(localized: "Off", comment: "Toggle state"))
    }
}

/// Icon column + title, so rows with and without icons align.
private struct MokunMenuLabelStyle: LabelStyle {
    func makeBody(configuration: Configuration) -> some View {
        HStack(spacing: 8) {
            configuration.icon
                .font(MokunType.glyph(MokunIconSize.control, weight: .medium))
                .frame(width: MokunMenuMetrics.iconColumn, alignment: .center)
            configuration.title
        }
    }
}

/// A muted, non-interactive line inside a menu (an empty state), aligned with
/// the rows' icon column and insets.
struct MokunMenuNote: View {
    let text: LocalizedStringResource

    var body: some View {
        Text(text)
            .font(MokunType.chrome(MokunType.body))
            .foregroundStyle(MokunTheme.inkMuted)
            .lineLimit(1)
            .frame(maxWidth: .infinity, minHeight: MokunMenuMetrics.rowHeight, alignment: .leading)
            .padding(.horizontal, MokunMenuMetrics.rowInsetX)
    }
}

// MARK: - Surface

/// Whether the user moved through the menu with the arrow keys.
@MainActor @Observable
final class MokunMenuKeyboard {
    var isActive = false
}

struct MokunMenuSurface: View {
    let content: AnyView
    let dismiss: @MainActor @Sendable () -> Void
    /// Set when the rows do not fit the screen: the list scrolls inside this size.
    var cappedSize: CGSize? = nil

    @State private var keyboard = MokunMenuKeyboard()

    private var list: some View {
        VStack(alignment: .leading, spacing: 0) {
            content
        }
        .buttonStyle(MokunMenuRowStyle())
        .toggleStyle(MokunMenuToggleStyle())
        .environment(keyboard)
        .environment(\.mokunMenuDismiss, dismiss)
        .padding(MokunMenuMetrics.listPadding)
        .frame(minWidth: MokunMenuMetrics.minWidth, alignment: .leading)
    }

    @ViewBuilder
    private var sized: some View {
        if let cappedSize {
            ScrollView(.vertical) { list }
                .scrollIndicators(.automatic)
                .frame(width: cappedSize.width, height: cappedSize.height)
        } else {
            list.fixedSize()
        }
    }

    var body: some View {
        sized
        .background(
            RoundedRectangle(cornerRadius: MokunMenuMetrics.radius, style: .continuous)
                .fill(MokunTheme.panelBackground)
        )
        .overlay(
            RoundedRectangle(cornerRadius: MokunMenuMetrics.radius, style: .continuous)
                .stroke(MokunTheme.borderSoft.opacity(MokunOpacity.nearSolid), lineWidth: 1)
        )
        .clipShape(RoundedRectangle(cornerRadius: MokunMenuMetrics.radius, style: .continuous))
        .onMoveCommand { direction in
            keyboard.isActive = true
            switch direction {
            case .down: NSApp.keyWindow?.selectNextKeyView(nil)
            case .up: NSApp.keyWindow?.selectPreviousKeyView(nil)
            default: break
            }
        }
        .onExitCommand(perform: dismiss)
        // Room for the soft shadow drawn by the window (`hasShadow`).
        .padding(1)
    }
}

private struct MokunMenuDismissKey: EnvironmentKey {
    static let defaultValue: @MainActor @Sendable () -> Void = {}
}

extension EnvironmentValues {
    var mokunMenuDismiss: @MainActor @Sendable () -> Void {
        get { self[MokunMenuDismissKey.self] }
        set { self[MokunMenuDismissKey.self] = newValue }
    }
}

// MARK: - Presenter

/// Opens one Mokun menu at a time in a borderless key panel above the app,
/// and closes it on a row, Escape, a click elsewhere, or app deactivation.
@MainActor
final class MokunMenuPresenter {
    static let shared = MokunMenuPresenter()

    enum Placement {
        /// Top-leading corner at a screen point (context menus).
        case at(NSPoint)
        /// Below a screen rect, flipping above when the screen ends (dropdowns).
        case below(NSRect)
    }

    private var panel: MokunMenuPanel?
    private var monitors: [Any] = []
    private var resignObserver: NSObjectProtocol?

    /// `environment` is the caller's: the panel is its own window, so without
    /// it the rows would lose every object the call site's views read
    /// (`@Environment(DesignTabStore.self)` crashed "Resize" in Design).
    ///
    /// `host` is the window the menu was opened from. A transient popover
    /// closes when another window takes key status, so a menu opened from one
    /// is a child of the popover window that never becomes key: its rows still
    /// take clicks and the popover stays; arrow keys and Escape stay with the
    /// popover.
    func present(_ content: AnyView, at placement: Placement, host: NSWindow?, environment: EnvironmentValues?) {
        dismiss()
        let appearance = host?.effectiveAppearance
        let parent = host.flatMap { Self.isPopoverWindow($0) ? $0 : nil }
        func hosting(capped: CGSize?) -> NSHostingView<AnyView> {
            let surface = MokunMenuSurface(content: content, dismiss: { MokunMenuPresenter.shared.dismiss() }, cappedSize: capped)
            let view = NSHostingView(rootView: AnyView(
                environment.map { env in AnyView(surface.environment(\.self, env)) } ?? AnyView(surface)
            ))
            view.appearance = appearance
            return view
        }
        var host = hosting(capped: nil)
        var size = host.fittingSize
        // A menu taller than the screen scrolls instead of running off it.
        let side = Self.side(for: placement, height: size.height)
        if size.height > side.room {
            size = CGSize(width: size.width, height: side.room)
            host = hosting(capped: size)
        }
        host.frame = CGRect(origin: .zero, size: size)

        let panel = MokunMenuPanel(
            contentRect: CGRect(origin: .zero, size: size),
            styleMask: [.borderless, .nonactivatingPanel],
            backing: .buffered,
            defer: false
        )
        panel.takesKey = parent == nil
        panel.isOpaque = false
        panel.backgroundColor = .clear
        panel.hasShadow = true
        panel.level = .popUpMenu
        panel.appearance = appearance
        panel.contentView = host
        panel.setFrameOrigin(origin(for: placement, size: size, side: side))
        if let parent {
            parent.addChildWindow(panel, ordered: .above)
            panel.orderFront(nil)
        } else {
            panel.makeKeyAndOrderFront(nil)
        }
        self.panel = panel

        if let local = NSEvent.addLocalMonitorForEvents(
            matching: [.leftMouseDown, .rightMouseDown, .otherMouseDown],
            handler: { event in
                MainActor.assumeIsolated {
                    if event.window !== MokunMenuPresenter.shared.panel {
                        MokunMenuPresenter.shared.dismiss()
                    }
                }
                return event
            }
        ) {
            monitors.append(local)
        }
        if let global = NSEvent.addGlobalMonitorForEvents(
            matching: [.leftMouseDown, .rightMouseDown],
            handler: { _ in Task { @MainActor in MokunMenuPresenter.shared.dismiss() } }
        ) {
            monitors.append(global)
        }
        resignObserver = NotificationCenter.default.addObserver(
            forName: NSApplication.didResignActiveNotification,
            object: nil,
            queue: .main
        ) { _ in Task { @MainActor in MokunMenuPresenter.shared.dismiss() } }
    }

    func dismiss() {
        monitors.forEach(NSEvent.removeMonitor)
        monitors.removeAll()
        if let resignObserver { NotificationCenter.default.removeObserver(resignObserver) }
        resignObserver = nil
        if let panel {
            panel.parent?.removeChildWindow(panel)
            panel.orderOut(nil)
        }
        panel = nil
    }

    private static func isPopoverWindow(_ window: NSWindow) -> Bool {
        NSStringFromClass(type(of: window)).contains("Popover")
    }

    /// Space kept between a menu and the screen edge. @provenance design
    private static let screenMargin: CGFloat = 24

    /// Which side of its anchor a menu opens on and how tall it may be there: below when it fits or
    /// when below has more room than above, so a footer menu takes the larger side and scrolls in it.
    struct Side {
        let below: Bool
        let room: CGFloat
    }

    private static func anchor(of placement: Placement) -> (point: NSPoint, top: CGFloat, bottom: CGFloat) {
        switch placement {
        case .at(let p): (p, p.y, p.y)
        case .below(let rect): (NSPoint(x: rect.minX, y: rect.minY - 4), rect.maxY + 4, rect.minY - 4)
        }
    }

    private static func visibleFrame(at point: NSPoint) -> CGRect {
        let screen = NSScreen.screens.first(where: { $0.frame.contains(point) }) ?? NSScreen.main
        return screen?.visibleFrame ?? CGRect(origin: .zero, size: CGSize(width: 4000, height: 4000))
    }

    static func side(for placement: Placement, height: CGFloat) -> Side {
        let anchor = anchor(of: placement)
        let visible = visibleFrame(at: anchor.point)
        let below = anchor.bottom - visible.minY - screenMargin
        let above = visible.maxY - anchor.top - screenMargin
        if height <= below || below >= above { return Side(below: true, room: max(below, 120)) }
        return Side(below: false, room: max(above, 120))
    }

    private func origin(for placement: Placement, size: CGSize, side: Side) -> NSPoint {
        let anchor = Self.anchor(of: placement)
        let visible = Self.visibleFrame(at: anchor.point)
        var origin = NSPoint(x: anchor.point.x, y: side.below ? anchor.bottom - size.height : anchor.top)
        origin.y = min(max(origin.y, visible.minY), visible.maxY - size.height)
        origin.x = min(max(origin.x, visible.minX), visible.maxX - size.width)
        return origin
    }
}

/// Borderless panels refuse key status by default; a menu needs it for
/// Escape, arrow keys and Return, except where taking it would close the
/// popover the menu was opened from.
private final class MokunMenuPanel: NSPanel {
    var takesKey = true
    override var canBecomeKey: Bool { takesKey }
}

// MARK: - Right-click catcher

/// Transparent overlay that takes only the secondary click (right click or
/// ⌃-click) and lets every other event fall through to the SwiftUI content.
private struct MokunContextMenuCatcher: NSViewRepresentable {
    let content: () -> AnyView

    func makeNSView(context: Context) -> CatcherView {
        let view = CatcherView()
        view.content = content
        view.environment = context.environment
        return view
    }

    func updateNSView(_ view: CatcherView, context: Context) {
        view.content = content
        view.environment = context.environment
    }

    final class CatcherView: NSView {
        var content: (() -> AnyView)?
        var environment: EnvironmentValues?

        override func hitTest(_ point: NSPoint) -> NSView? {
            guard let event = NSApp.currentEvent else { return nil }
            let secondary = event.type == .rightMouseDown
                || (event.type == .leftMouseDown && event.modifierFlags.contains(.control))
            return secondary ? super.hitTest(point) : nil
        }

        override func rightMouseDown(with event: NSEvent) {
            present(event)
        }

        override func mouseDown(with event: NSEvent) {
            if event.modifierFlags.contains(.control) { present(event) } else { super.mouseDown(with: event) }
        }

        private func present(_ event: NSEvent) {
            guard let window, let content else { return }
            let screenPoint = window.convertPoint(toScreen: event.locationInWindow)
            MokunMenuPresenter.shared.present(content(), at: .at(screenPoint), host: window, environment: environment)
        }
    }
}

// MARK: - Anchor for dropdowns

/// Holds the NSView behind a `MokunMenuButton` so the menu can open below it.
@MainActor
final class MokunMenuAnchor {
    weak var view: NSView?
    /// The button's environment, captured by the anchor view so reading it
    /// does not re-render the button on every environment change.
    var environment: EnvironmentValues?

    var screenRect: NSRect {
        guard let view, let window = view.window else { return .zero }
        return window.convertToScreen(view.convert(view.bounds, to: nil))
    }
}

private struct MokunMenuAnchorView: NSViewRepresentable {
    let anchor: MokunMenuAnchor

    func makeNSView(context: Context) -> NSView {
        let view = NSView()
        anchor.view = view
        anchor.environment = context.environment
        return view
    }

    func updateNSView(_ view: NSView, context: Context) {
        anchor.view = view
        anchor.environment = context.environment
    }
}
