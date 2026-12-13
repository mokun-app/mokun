import SwiftUI

/// Resolves every column of the custom shell from the available window width:
/// navigation sidebar, inspector, and the chat ↔ companion (Canvas / code
/// editor) split inside the detail. Tauri ports it 1:1 (`shell-layout.ts`);
/// both clients assert the metrics and the width → layout table in
/// `contracts/shell-layout.json`.
///
/// Priority when space runs out: chat > companion > navigation > inspector.
/// An open companion first collapses the inspector, then the sidebar; only a
/// window too narrow for chat + companion side by side falls back to an
/// exclusive pane with a visible Chat / Canvas switch — the chat is never
/// silently hidden. The Canvas and browser also retire an auto-shown inspector
/// outright (it would only repeat what they show); in the chat surface they
/// retire even a forced one, and closing the companion brings it back. The
/// user has the last word: an inspector reopened beside the open companion
/// stays (`inspectorBesideCompanion`) until that companion closes. The code
/// editor keeps it, because there the inspector is the file explorer. Hidden
/// columns stay reachable through compact popovers.
struct MainShellLayout: Equatable {
    static let minimumWindowSize = CGSize(width: 640, height: 600)
    static let minimumDetailWidth: CGFloat = 420
    /// Auto mode opens the inspector only while the detail keeps this width.
    static let comfortableDetailWidth: CGFloat = 720
    static let minimumInspectorWindowWidth: CGFloat = 760
    static let hideLeftBelowWidth: CGFloat = 780
    static let sidebarWidthRange = ColumnWidthRange(minimum: 220, standard: 272, maximum: 380)
    static let inspectorWidthRange = ColumnWidthRange(minimum: 280, standard: 320, maximum: 480)
    static let companionChatMinWidth: CGFloat = 380
    static let resizeHandleHitWidth: CGFloat = 8
    /// The full-width titlebar band; every shell card starts at its bottom edge.
    static let titlebarHeight: CGFloat = 56
    static let terminalMaxHeightRatio: CGFloat = 0.3
    static let terminalMaxHeightCap: CGFloat = 600
    static let compactPanelMaxHeight: CGFloat = 720

    let showsLeftSidebar: Bool
    let showsRightInspector: Bool
    let widthAllowsLeftSidebar: Bool
    let widthAllowsInspector: Bool
    let leftWidth: CGFloat
    let inspectorWidth: CGFloat
    let middleWidth: CGFloat
    let companion: ShellCompanionLayout

    static func resolve(
        windowWidth: CGFloat,
        inspectorMode: String,
        surface: MokunSurfaceMode = .code,
        supportsInspector: Bool,
        inspectorHasContent: Bool = true,
        sidebarMode: String = "auto",
        detailMinimumWidth: CGFloat = minimumDetailWidth,
        sidebarWidth: CGFloat = sidebarWidthRange.standard,
        inspectorWidth: CGFloat = inspectorWidthRange.standard,
        companion: ShellCompanion = .none,
        companionWidth: CGFloat? = nil,
        companionExpanded: Bool = false,
        companionFocus: ShellCompanionFocus = .companion,
        inspectorBesideCompanion: Bool = false,
        sidebarOutranksCompanion: Bool = false
    ) -> MainShellLayout {
        let width = max(0, windowWidth)
        let leftWidth = sidebarWidthRange.clamp(sidebarWidth)
        let inspectorWidth = inspectorWidthRange.clamp(inspectorWidth)
        let minimum = max(minimumDetailWidth, detailMinimumWidth)
        func middle(_ left: Bool, _ inspector: Bool) -> CGFloat {
            max(0, width - (left ? leftWidth : 0) - (inspector ? inspectorWidth : 0))
        }

        let widthAllowsLeftSidebar = width >= max(hideLeftBelowWidth, leftWidth + minimum)
        let widthAllowsInspector = supportsInspector
            && width >= max(minimumInspectorWindowWidth, inspectorWidth + minimum)

        var showsLeftSidebar = sidebarMode != "hidden" && widthAllowsLeftSidebar
        // Auto keeps an empty inspector closed (chat with no plan, files or
        // sources yet); a forced inspector shows regardless.
        let wantsInspector = inspectorMode == "shown"
            || (inspectorMode == "auto" && inspectorHasContent
                && middle(showsLeftSidebar, true) >= comfortableDetailWidth)
        var showsRightInspector = widthAllowsInspector && wantsInspector

        // A forced inspector has priority over the navigation column only while
        // the detail can still meet its minimum; otherwise the inspector yields.
        if showsLeftSidebar, showsRightInspector, middle(true, true) < minimum {
            if inspectorMode == "shown" {
                showsLeftSidebar = false
            } else {
                showsRightInspector = false
            }
        }

        guard companion != .none else {
            let middleWidth = middle(showsLeftSidebar, showsRightInspector)
            return MainShellLayout(
                showsLeftSidebar: showsLeftSidebar,
                showsRightInspector: showsRightInspector,
                widthAllowsLeftSidebar: widthAllowsLeftSidebar,
                widthAllowsInspector: widthAllowsInspector,
                leftWidth: showsLeftSidebar ? leftWidth : 0,
                inspectorWidth: showsRightInspector ? inspectorWidth : 0,
                middleWidth: middleWidth,
                companion: .none(chatWidth: middleWidth)
            )
        }

        // Chat + companion outrank both columns: the inspector yields first,
        // then navigation. Derived, so closing the companion restores them.
        // The Design tab's tree is its only way between designs, so there the
        // companion yields instead (exclusive below the split minimum).
        let required = companionChatMinWidth + companion.minimumWidth
        let retiresInspector = !inspectorBesideCompanion
            && companion.retiresInspector(inspectorMode: inspectorMode, surface: surface)
        if showsRightInspector, retiresInspector || middle(showsLeftSidebar, true) < required {
            showsRightInspector = false
        }
        if showsLeftSidebar, !sidebarOutranksCompanion, middle(true, showsRightInspector) < required {
            showsLeftSidebar = false
        }
        let middleWidth = middle(showsLeftSidebar, showsRightInspector)
        let allowsSplit = middleWidth >= required

        let companionLayout: ShellCompanionLayout
        if allowsSplit, !companionExpanded {
            let preferred = companionWidth ?? companion.standardWidth
            let companionColumn = min(
                max(preferred, companion.minimumWidth),
                middleWidth - companionChatMinWidth
            )
            companionLayout = ShellCompanionLayout(
                presentation: .split,
                showsChat: true,
                showsCompanion: true,
                chatWidth: middleWidth - companionColumn,
                companionWidth: companionColumn,
                allowsSplit: true
            )
        } else {
            let showsChat = !companionExpanded && companionFocus == .chat
            companionLayout = ShellCompanionLayout(
                presentation: .exclusive,
                showsChat: showsChat,
                showsCompanion: !showsChat,
                chatWidth: showsChat ? middleWidth : 0,
                companionWidth: showsChat ? 0 : middleWidth,
                allowsSplit: allowsSplit
            )
        }

        return MainShellLayout(
            showsLeftSidebar: showsLeftSidebar,
            showsRightInspector: showsRightInspector,
            widthAllowsLeftSidebar: widthAllowsLeftSidebar,
            widthAllowsInspector: widthAllowsInspector,
            leftWidth: showsLeftSidebar ? leftWidth : 0,
            inspectorWidth: showsRightInspector ? inspectorWidth : 0,
            middleWidth: middleWidth,
            companion: companionLayout
        )
    }

    /// How far the window center lies right of the middle column's center.
    /// Centered content follows the window axis like the mode switch, so a
    /// sidebar or inspector toggle leaves it in place; a companion splits the
    /// content, and the chat then centers in its own column.
    var windowAxisOffset: CGFloat {
        companion.presentation == .none ? (inspectorWidth - leftWidth) / 2 : 0
    }

    /// Widest the sidebar may be dragged while the detail keeps its minimum.
    func sidebarDragMaximum(windowWidth: CGFloat) -> CGFloat {
        Self.sidebarWidthRange.clamp(windowWidth - inspectorWidth - Self.minimumDetailWidth)
    }

    /// Widest the inspector may be dragged while the detail keeps its minimum.
    func inspectorDragMaximum(windowWidth: CGFloat) -> CGFloat {
        Self.inspectorWidthRange.clamp(windowWidth - leftWidth - Self.minimumDetailWidth)
    }

    /// Widest the companion may be dragged while the chat keeps its minimum.
    func companionDragMaximum(for companion: ShellCompanion) -> CGFloat {
        max(companion.minimumWidth, middleWidth - Self.companionChatMinWidth)
    }

    static func compactPanelHeight(windowHeight: CGFloat) -> CGFloat {
        min(compactPanelMaxHeight, max(0, windowHeight - titlebarHeight - 16))
    }

    static func terminalMaximumHeight(availableHeight: CGFloat) -> CGFloat {
        // A restored terminal height must leave room for the transcript and composer.
        min(terminalMaxHeightCap, max(0, availableHeight * terminalMaxHeightRatio))
    }
}

struct ColumnWidthRange: Equatable {
    let minimum: CGFloat
    let standard: CGFloat
    let maximum: CGFloat

    func clamp(_ width: CGFloat) -> CGFloat {
        min(max(width, minimum), maximum)
    }
}

/// Side surface that shares the chat detail. Only the chat view hosts one.
/// The browser is sized like the Canvas, with its own metrics.
enum ShellCompanion: String, Equatable {
    case none
    case canvas
    case editor
    case browser

    var minimumWidth: CGFloat {
        switch self {
        case .editor: return 380
        case .none, .canvas, .browser: return 420
        }
    }

    var standardWidth: CGFloat {
        switch self {
        case .editor: return 520
        case .none, .canvas, .browser: return 560
        }
    }

    /// Canvas and browser replace an auto inspector and, in the chat surface,
    /// a forced one too; the editor keeps it as its file navigator.
    func retiresInspector(inspectorMode: String, surface: MokunSurfaceMode) -> Bool {
        guard self == .canvas || self == .browser else { return false }
        return inspectorMode == "auto" || surface == .chat
    }

    var title: String {
        switch self {
        case .none: return String(localized: "Chat", comment: "Surface mode: chat")
        case .canvas: return String(localized: "Canvas")
        case .editor: return String(localized: "Editor", comment: "Companion pane beside the chat")
        case .browser: return String(localized: "Browser", comment: "Companion pane beside the chat")
        }
    }

    var systemImage: String {
        switch self {
        case .none: return "bubble.left"
        case .canvas: return "macwindow"
        case .editor: return "doc.text"
        case .browser: return "globe"
        }
    }
}

enum ShellCompanionFocus: String, Equatable {
    case companion
    case chat
}

enum ShellCompanionPresentation: String, Equatable {
    case none
    case split
    case exclusive
}

struct ShellCompanionLayout: Equatable {
    let presentation: ShellCompanionPresentation
    let showsChat: Bool
    let showsCompanion: Bool
    let chatWidth: CGFloat
    let companionWidth: CGFloat
    /// Chat and companion fit side by side once the columns yield.
    let allowsSplit: Bool

    /// Width a pane is laid out at, visible or not. An exclusive pane hidden
    /// behind the other keeps the full pane width instead of collapsing to 0:
    /// re-flowing a mounted view at zero width and back (Canvas full screen →
    /// chat) re-ran every width-adaptive layout (`ViewThatFits` in the
    /// composer, the transcript) mid-animation and left it visibly displaced.
    var chatLayoutWidth: CGFloat {
        presentation == .exclusive && !showsChat ? chatWidth + companionWidth : chatWidth
    }

    var companionLayoutWidth: CGFloat {
        presentation == .exclusive && !showsCompanion ? chatWidth + companionWidth : companionWidth
    }

    /// The same split inside a surface `amount` narrower: the companion (or the one visible pane) gives it up.
    func narrowed(by amount: CGFloat) -> ShellCompanionLayout {
        let takesFromChat = presentation == .none || (presentation == .exclusive && showsChat)
        return ShellCompanionLayout(
            presentation: presentation,
            showsChat: showsChat,
            showsCompanion: showsCompanion,
            chatWidth: takesFromChat ? max(0, chatWidth - amount) : chatWidth,
            companionWidth: takesFromChat ? companionWidth : max(0, companionWidth - amount),
            allowsSplit: allowsSplit
        )
    }

    static func none(chatWidth: CGFloat) -> ShellCompanionLayout {
        ShellCompanionLayout(
            presentation: .none,
            showsChat: true,
            showsCompanion: false,
            chatWidth: chatWidth,
            companionWidth: 0,
            allowsSplit: false
        )
    }
}

struct ShellCompanionLayoutKey: EnvironmentKey {
    static let defaultValue: ShellCompanionLayout = .none(chatWidth: 0)
}

struct ShellWindowAxisOffsetKey: EnvironmentKey {
    static let defaultValue: CGFloat = 0
}

struct ShellChatColumnWidthKey: EnvironmentKey {
    static let defaultValue: CGFloat? = nil
}

extension EnvironmentValues {
    /// Chat ↔ companion widths resolved by the shell for the current window.
    var shellCompanionLayout: ShellCompanionLayout {
        get { self[ShellCompanionLayoutKey.self] }
        set { self[ShellCompanionLayoutKey.self] = newValue }
    }

    /// `MainShellLayout.windowAxisOffset` for the column this view sits in.
    var shellWindowAxisOffset: CGFloat {
        get { self[ShellWindowAxisOffsetKey.self] }
        set { self[ShellWindowAxisOffsetKey.self] = newValue }
    }

    /// Final width of the chat column while a Canvas or browser (the Design
    /// preview) shares the detail. The detail's frame animates to it; the chat
    /// lays out once at it instead of re-wrapping at every width in between.
    var shellChatColumnWidth: CGFloat? {
        get { self[ShellChatColumnWidthKey.self] }
        set { self[ShellChatColumnWidthKey.self] = newValue }
    }
}

/// Fills the proposed width and centers its one subview on the window axis,
/// shifted only as far as the subview still fits inside the column; a wider
/// subview starts at the column's leading edge, so it is cut at the end of its
/// lines, never the start. Holds for any container centered in the middle column
/// (symmetric padding keeps the two centers equal).
struct WindowAxisCenteredLayout: Layout {
    let offset: CGFloat

    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        guard let subview = subviews.first else { return .zero }
        let size = subview.sizeThatFits(ProposedViewSize(width: proposal.width, height: proposal.height))
        return CGSize(width: proposal.width ?? size.width, height: size.height)
    }

    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        guard let subview = subviews.first else { return }
        let size = subview.sizeThatFits(ProposedViewSize(width: bounds.width, height: proposal.height))
        let shift = Self.shift(offset: offset, containerWidth: bounds.width, contentWidth: size.width)
        subview.place(
            at: CGPoint(x: bounds.midX + shift, y: bounds.minY),
            anchor: .top,
            proposal: ProposedViewSize(width: bounds.width, height: proposal.height)
        )
    }

    /// The axis offset, clamped so content of `contentWidth` stays inside the container;
    /// overflowing content ignores it and aligns its leading edge with the container's.
    static func shift(offset: CGFloat, containerWidth: CGFloat, contentWidth: CGFloat) -> CGFloat {
        if contentWidth > containerWidth { return (contentWidth - containerWidth) / 2 }
        let slack = max(0, (containerWidth - contentWidth) / 2)
        return min(max(offset, -slack), slack)
    }
}

private struct WindowAxisCentered: ViewModifier {
    @Environment(\.shellWindowAxisOffset) private var offset

    func body(content: Content) -> some View {
        WindowAxisCenteredLayout(offset: offset) { content }
    }
}

extension View {
    /// Centers a width-capped column on the window axis instead of its own
    /// column — use in place of the outer `.frame(maxWidth: .infinity)`.
    func windowAxisCentered() -> some View {
        modifier(WindowAxisCentered())
    }
}
