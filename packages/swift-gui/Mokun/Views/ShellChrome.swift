import AppKit
import SwiftUI

/// Draggable column edge shared by the sidebar, inspector, Canvas and editor.
/// Invisible until hovered; double-click restores the standard width.
struct ShellColumnResizeHandle: View {
    enum GrowthDirection {
        /// Dragging right widens the column (a column on the leading side).
        case trailing
        /// Dragging left widens the column (a column on the trailing side).
        case leading
    }

    @Binding var width: Double
    let minimum: CGFloat
    let maximum: CGFloat
    let standard: CGFloat
    let growth: GrowthDirection
    let accessibilityLabel: String

    @State private var isDragging = false
    @State private var isHovering = false
    @State private var dragOrigin: Double?

    var body: some View {
        Rectangle()
            .fill(Color.clear)
            .frame(width: MainShellLayout.resizeHandleHitWidth)
            .overlay {
                RoundedRectangle(cornerRadius: 1, style: .continuous)
                    .fill(isDragging || isHovering ? MokunTheme.accent.opacity(MokunOpacity.nearSolid) : Color.clear)
                    .frame(width: 1)
            }
            .contentShape(Rectangle())
            .onHover { hovering in
                isHovering = hovering
                MokunSplitCursor.setHovering(hovering, cursor: .resizeLeftRight)
            }
            .gesture(
                // The handle rides on the edge it moves: a local translation would include its own movement.
                DragGesture(minimumDistance: 1, coordinateSpace: .global)
                    .onChanged { value in
                        isDragging = true
                        // The stored width can exceed what the layout gives the column.
                        if dragOrigin == nil { dragOrigin = Double(clamped(CGFloat(width))) }
                        let delta = growth == .trailing ? value.translation.width : -value.translation.width
                        width = Double(clamped(CGFloat(dragOrigin ?? width) + delta))
                    }
                    .onEnded { _ in
                        isDragging = false
                        dragOrigin = nil
                    }
            )
            .simultaneousGesture(
                TapGesture(count: 2).onEnded { width = Double(clamped(standard)) }
            )
            .accessibilityElement()
            .accessibilityLabel(accessibilityLabel)
            .accessibilityValue("\(Int(width)) points")
            .accessibilityAdjustableAction { direction in
                switch direction {
                case .increment: width = Double(clamped(CGFloat(width) + 20))
                case .decrement: width = Double(clamped(CGFloat(width) - 20))
                @unknown default: break
                }
            }
            .help("Drag to resize · double-click to reset")
    }

    private func clamped(_ value: CGFloat) -> CGFloat {
        min(max(value, minimum), max(minimum, maximum))
    }
}

/// Geometry of the titlebar band. The AppKit window controls and the SwiftUI
/// titlebar buttons both center on `controlCenterY`, so they stay on one line.
enum ShellTitlebarMetrics {
    static let controlCenterY: CGFloat = MainShellLayout.titlebarHeight / 2
    static let windowControlsLeading: CGFloat = 24
    static let windowControlsGap: CGFloat = 8
    /// Nominal traffic-light width; positioning reads the real frame from AppKit.
    static let windowControlWidth: CGFloat = 14
    static let buttonSize = CGSize(width: 28, height: 26)
    static let buttonTop: CGFloat = controlCenterY - buttonSize.height / 2
    /// Sidebar toggle: 12pt after the last of the three window controls.
    static let sidebarToggleLeading: CGFloat =
        windowControlsLeading + 3 * windowControlWidth + 2 * windowControlsGap + 12
    /// The mode switcher (28 pt controls in a 4 pt plate) centers on the control line.
    static let modeSwitcherTop: CGFloat = (MainShellLayout.titlebarHeight - (MokunControlSize.compactIcon + 8)) / 2
    static let trailingInset: CGFloat = 12
    /// Clear air between the mode switcher and the groups beside it.
    static let modeSwitcherGap: CGFloat = 12
    /// The sidebar toggle's side of the band, mirrored to the trailing side.
    static let leadingReserve: CGFloat = sidebarToggleLeading + buttonSize.width
}

/// The titlebar's centered mode switcher and trailing group on one axis: the
/// switcher stays centered on the window, so each side owns only the room
/// between its window edge and the switcher. `requiredWidth` is the window width
/// at which both fit; wrapped in `ViewThatFits`, the first variant that fits wins.
/// Subviews: the switcher, then the trailing group.
struct ShellTitlebarLayout: Layout {
    /// The window width below which the groups would overlap the switcher.
    static func requiredWidth(switcher: CGFloat, trailing: CGFloat, leading: CGFloat, gap: CGFloat) -> CGFloat {
        switcher + 2 * (max(trailing, leading) + gap)
    }

    private func required(_ subviews: Subviews) -> CGFloat {
        guard subviews.count == 2 else { return 0 }
        return Self.requiredWidth(
            switcher: subviews[0].sizeThatFits(.unspecified).width,
            trailing: subviews[1].sizeThatFits(.unspecified).width,
            leading: ShellTitlebarMetrics.leadingReserve,
            gap: ShellTitlebarMetrics.modeSwitcherGap
        )
    }

    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        CGSize(width: proposal.width ?? required(subviews), height: MainShellLayout.titlebarHeight)
    }

    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        guard subviews.count == 2 else { return }
        subviews[0].place(
            at: CGPoint(x: bounds.midX, y: bounds.minY + ShellTitlebarMetrics.modeSwitcherTop),
            anchor: .top,
            proposal: .unspecified
        )
        subviews[1].place(
            at: CGPoint(x: bounds.maxX, y: bounds.minY),
            anchor: .topTrailing,
            proposal: ProposedViewSize(width: nil, height: bounds.height)
        )
    }
}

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
        }
        reposition()
    }

    func detach() {
        observers.forEach(NotificationCenter.default.removeObserver)
        observers = []
        window = nil
    }

    private var settlePending = false

    /// Frame notifications arrive in the middle of AppKit's titlebar layout,
    /// which moves the zoom button back to its default spot after our pass.
    /// Apply now (no flicker for the buttons already laid out) and settle once
    /// on the next run-loop turn, when that layout pass has finished.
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

/// Icon button in the titlebar band (the sidebar toggle).
struct ShellTitlebarButton: View {
    let systemImage: String
    let help: String
    var isActive = false
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            MokunSymbolImage(name: systemImage, pointSize: MokunIconSize.inline, weight: .semibold)
                .frame(width: ShellTitlebarMetrics.buttonSize.width, height: ShellTitlebarMetrics.buttonSize.height)
                .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .foregroundStyle(isActive ? MokunTheme.accent : MokunTheme.inkSecondary)
        .accessibilityLabel(help)
        .help(help)
    }
}

/// Visible Chat ↔ companion switch for the exclusive presentation, so a window
/// too narrow to split never hides the chat without a way back.
struct ShellCompanionFocusSwitch: View {
    let companion: ShellCompanion
    let focus: ShellCompanionFocus
    var iconOnly = false
    let onSelect: (ShellCompanionFocus) -> Void

    var body: some View {
        HStack(spacing: 2) {
            segment(title: String(localized: "Chat", comment: "Surface mode: chat"), systemImage: "bubble.left", value: .chat)
            segment(title: companion.title, systemImage: companion.systemImage, value: .companion)
        }
        .padding(2)
        .shellSegmentRail()
    }

    private func segment(title: String, systemImage: String, value: ShellCompanionFocus) -> some View {
        let selected = focus == value
        return Button {
            onSelect(value)
        } label: {
            HStack(spacing: 6) {
                Image(systemName: systemImage)
                    .font(MokunType.glyph(MokunIconSize.tiny, weight: .semibold))
                    .accessibilityHidden(true)
                if !iconOnly {
                    Text(title)
                        .font(MokunType.chrome(MokunType.caption, weight: .semibold))
                        .lineLimit(1)
                }
            }
            .foregroundStyle(selected ? MokunTheme.ink : MokunTheme.inkSecondary)
            .padding(.horizontal, iconOnly ? 8 : 10)
            .frame(height: 24)
            .shellSegmentFill(selected: selected)
            .contentShape(Capsule())
        }
        .buttonStyle(.plain)
        .accessibilityLabel("Show \(title)")
        .accessibilityAddTraits(selected ? .isSelected : [])
        .help("Show \(title)")
    }
}

/// One motion for every shell column — sidebar, inspector and companion move
/// alike (GUI rule V4); none under Reduce Motion.
@MainActor
enum ShellMotion {
    static func columns(reduceMotion: Bool) -> Animation? {
        reduceMotion ? nil : MokunMotion.standard
    }
}

/// The shell's surfaces rank by tone: the window ground (`sidebarBackground`) carries the side
/// panels (sidebar, inspector) flat — no fill, hairline or shadow — and the centre column is one
/// `.sheet` card (`windowBackground`, `float`). Companion content the user reads beside it (canvas,
/// browser, previews) is `.paper`, the brightest tone; what sits inside the sheet (editor, terminal)
/// is `.inset`, the same tone and hairline without a shadow.
/// Tauri mirrors these values in `MainShell.tsx` (`SHELL_CARD`, `shellCardStyle`).
enum ShellCardMetrics {
    static let inset: CGFloat = 8
    /// Where every shell card starts: the titlebar band's bottom edge.
    static let top: CGFloat = MainShellLayout.titlebarHeight
    static let cornerRadius: CGFloat = 14
    /// Extra top/bottom inset of a paper card inside the code editor column.
    static let backDepthInset: CGFloat = 6
}

enum ShellCardDepth {
    /// The centre column: `windowBackground`, `float` elevation, no hairline.
    case sheet
    /// Companion content beside the sheet: `panelBackground`, hairline, `float` elevation.
    case paper
    /// Content inside the sheet: `panelBackground`, hairline, no elevation.
    case inset
}

struct ShellFloatingCard: ViewModifier {
    let depth: ShellCardDepth

    func body(content: Content) -> some View {
        content
            .background(depth == .sheet ? MokunTheme.windowBackground : MokunTheme.panelBackground)
            .clipShape(ShellCardShape.shape)
            .overlay {
                if depth != .sheet {
                    ShellCardShape.shape.stroke(MokunTheme.borderSoft.opacity(MokunOpacity.nearSolid), lineWidth: 1)
                }
            }
            .modifier(ShellCardElevation(lifts: depth != .inset))
    }
}

private struct ShellCardElevation: ViewModifier {
    let lifts: Bool

    func body(content: Content) -> some View {
        if lifts { content.mokunElevation(.float) } else { content }
    }
}

enum ShellCardShape {
    static let shape = RoundedRectangle(cornerRadius: ShellCardMetrics.cornerRadius, style: .continuous)
}

/// A static radial wash of the accent fill tone, an ellipse of radii `radius` centred on the point the view
/// is aligned to (it takes no room) that fades to nothing by 60 % of its reach. Never animated.
struct ShellWash: View {
    let radius: CGSize
    let lightAlpha: Double
    let darkAlpha: Double
    @Environment(\.colorScheme) private var colorScheme

    var body: some View {
        let alpha = colorScheme == .dark ? darkAlpha : lightAlpha
        RadialGradient(
            stops: [
                .init(color: MokunTheme.accentFill.opacity(alpha), location: 0),
                .init(color: MokunTheme.accentFill.opacity(Self.clearAlpha), location: Self.fade),
            ],
            center: .center, startRadius: 0, endRadius: radius.width
        )
        .frame(width: 2 * radius.width, height: 2 * radius.width)
        .scaleEffect(x: 1, y: radius.height / radius.width)
        .frame(width: 0, height: 0)
        .allowsHitTesting(false)
        .accessibilityHidden(true)
    }

    private static let fade = 0.6
    private static let clearAlpha = 0.0

    /// Behind the composer at the conversation card's bottom centre.
    static let conversation = ShellWash(radius: CGSize(width: 760, height: 300), lightAlpha: 0.055, darkAlpha: 0.04)
}

/// How strongly the ground tone tints the window's glass (0 = clear glass, 1 = opaque).
enum ShellGroundGlass {
    /// @provenance design — none: the glass shows unveiled, like a native window; the paper tone remains the
    /// opaque fallback (dialogs, Reduce Transparency).
    static let tint = 0.0
}

/// The ground behind the cards: the plain `sidebarBackground` tone.
/// `translucent` (the root window only) is Liquid Glass tinted with that tone at `ShellGroundGlass.tint`;
/// dialogs, sheets and Reduce Transparency keep the opaque ground.
struct ShellWindowGround: View {
    var translucent = false
    @Environment(\.accessibilityReduceTransparency) private var reduceTransparency

    var body: some View {
        ground
            .ignoresSafeArea()
            .allowsHitTesting(false)
            .accessibilityHidden(true)
    }

    @ViewBuilder private var ground: some View {
        if translucent && !reduceTransparency {
            // The glass AppKit draws under a sidebar, over the system window background (`WindowChromeConfigurator`):
            // frosted and tinted by the wallpaper, never showing the windows behind.
            WindowGlassView(tint: ShellGroundGlass.tint > 0
                ? MokunTheme.windowChromeBackground.withAlphaComponent(ShellGroundGlass.tint)
                : nil)
        } else {
            MokunTheme.sidebarBackground
        }
    }
}

extension View {
    /// The rail of a titlebar segmented control (mode switch, Chat ↔ companion): a quiet tint of ink, no stroke.
    func shellSegmentRail() -> some View {
        background(Capsule().fill(MokunTheme.ink.opacity(MokunOpacity.hoverFill)))
    }

    /// The selected segment of a `shellSegmentRail`: a raised paper capsule; unselected segments draw nothing.
    func shellSegmentFill(selected: Bool) -> some View {
        background {
            if selected { Capsule().fill(MokunTheme.panelBackground).mokunElevation(.raised) }
        }
    }

    /// A companion pane's column beside the chat: laid out at `width` shown or not, invisible and
    /// unreachable while `isShown` is false, with the resize `handle` on its leading edge. No clip:
    /// the card clips its own content, and a column clip would cut its shadow along the pane's edge.
    func shellCompanionColumn(
        width: CGFloat,
        height: CGFloat,
        isShown: Bool,
        handle: ShellColumnResizeHandle?
    ) -> some View {
        frame(width: width, height: height)
            .opacity(isShown ? 1 : 0)
            .allowsHitTesting(isShown)
            .accessibilityHidden(!isShown)
            .overlay(alignment: .leading) {
                if let handle { handle.offset(x: -MainShellLayout.resizeHandleHitWidth / 2) }
            }
            .frame(maxWidth: .infinity, alignment: .trailing)
    }

    func shellFloatingCard(_ depth: ShellCardDepth) -> some View {
        modifier(ShellFloatingCard(depth: depth))
    }

    /// The window root, or an opaque surface that hides what is mounted beneath it: the ground.
    func shellWindowBackground(translucent: Bool = false) -> some View {
        background(ShellWindowGround(translucent: translucent))
    }

    /// A dialog's sheet: the bright `windowBackground` tone with no wash, the one surface of its own a dialog card paints.
    func shellSheetBackground() -> some View {
        background(MokunTheme.windowBackground)
    }
}

// MARK: - Surface transition

/// What the main content area shows: the tab plus the project, workspace or
/// page it shows. A change is a new surface and gets the entrance below.
/// Never a session or transcript fact — switching chats, a new message or a
/// streaming token keeps the identity, so the transcript never re-animates.
struct ShellSurfaceIdentity: Hashable {
    enum Scope: Hashable {
        case none
        /// Code tab: the open repository.
        case workspace(String)
        /// Chat tab: the chat project the sidebar picked.
        case chatProject(String)
        /// Design tab: its start page (no project open).
        case designOverview
        /// Design tab: one open design project.
        case designProject(String)
    }

    let surface: ClientSurface
    let scope: Scope
    /// A full page shown in place of the tab's content (e.g. a project's home or
    /// the Library page); `nil` is the tab's own content.
    let page: String?

    /// Each tab reads only its own scope, so a fact of another tab (the Chat
    /// tab's project while Code is open) never counts as a switch.
    static func resolve(
        surface: ClientSurface,
        codeWorkspacePath: String?,
        chatProjectId: String?,
        designProjectId: String?,
        page: String? = nil
    ) -> ShellSurfaceIdentity {
        let scope: Scope
        switch surface {
        case .code: scope = codeWorkspacePath.map(Scope.workspace) ?? .none
        case .chat: scope = chatProjectId.map(Scope.chatProject) ?? .none
        case .design: scope = designProjectId.map(Scope.designProject) ?? .designOverview
        }
        return ShellSurfaceIdentity(surface: surface, scope: scope, page: page)
    }
}

enum ShellSurfaceTransitionMetrics {
    /// The new surface rises this far while it fades in.
    static let rise: CGFloat = 6
}

/// The one entrance for a new surface (tab, project, page): the content fades
/// in with a short rise over `MokunMotion.standard`; nothing under Reduce
/// Motion. The view keeps its identity (no `.id`), so state, scroll position
/// and a running stream survive and nothing is mounted twice. Apply it to the
/// main content only — never to the sidebar, titlebar or a companion holding a
/// live web view (an animated opacity re-composites it every frame).
struct ShellSurfaceTransition<Key: Hashable & Sendable>: ViewModifier {
    let key: Key

    private struct Entrance {
        var opacity: Double = 1
        var rise: CGFloat = 0
    }

    func body(content: Content) -> some View {
        content.keyframeAnimator(
            initialValue: Entrance(),
            // A constant trigger under Reduce Motion: switches stay instant.
            trigger: MokunMotion.isEnabled ? key : nil
        ) { view, value in
            view
                .opacity(value.opacity)
                .offset(y: value.rise)
        } keyframes: { _ in
            KeyframeTrack(\.opacity) {
                MoveKeyframe(0)
                LinearKeyframe(1, duration: MokunMotion.standardDuration, timingCurve: .easeInOut)
            }
            KeyframeTrack(\.rise) {
                MoveKeyframe(ShellSurfaceTransitionMetrics.rise)
                LinearKeyframe(0, duration: MokunMotion.standardDuration, timingCurve: .easeInOut)
            }
        }
    }
}

extension View {
    /// Fade the new surface in when `key` (a `ShellSurfaceIdentity`, a page id) changes.
    func shellSurfaceTransition<Key: Hashable & Sendable>(_ key: Key) -> some View {
        modifier(ShellSurfaceTransition(key: key))
    }
}
