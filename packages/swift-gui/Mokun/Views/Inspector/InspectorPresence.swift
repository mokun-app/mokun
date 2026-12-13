import SwiftUI

/// Column, rail or nothing: what the inspector is when the shell has (or has
/// no) room for its column. The rail keeps the five slots reachable.
enum InspectorPresence {
    enum ToggleAction: Equatable {
        /// Hide the inspector fully (column or rail).
        case hide
        /// Open the column.
        case showColumn
        /// Bring the rail back; the column does not fit.
        case showRail
    }

    /// Chat and Code carry the inspector; the Design tab shows its page panel in the preview instead. A page
    /// (project home, start page, Library, Automations, Archive) is no chat: the inspector describes the open chat, so it
    /// stays away until the chat is back (the user's column choice is untouched).
    static func supportsInspector(surface: ClientSurface, capability: Bool, pageOpen: Bool = false) -> Bool {
        capability && surface != .design && !pageOpen
    }

    /// The rail stands in for a column that has no room, unless the user hid the inspector
    /// or an auto inspector has nothing to show yet.
    static func showsRail(supportsInspector: Bool, columnShown: Bool, mode: String, hasContent: Bool) -> Bool {
        supportsInspector && !columnShown && mode != "hidden" && (mode == "shown" || hasContent)
    }

    /// What opening the inspector by hand leaves behind. In Chat the stored mode returns to auto and the panel
    /// is revealed for this chat only (transient), so another empty chat starts closed again. Code's explorer
    /// is real content: the forced mode stays.
    static func manualOpen(surface: MokunSurfaceMode, sessionId: String?) -> (mode: String, revealedFor: String?) {
        surface == .chat ? ("auto", sessionId ?? "") : ("shown", nil)
    }

    /// The mode the shell resolves: auto counts as shown in the chat the user opened by hand.
    static func effectiveMode(stored: String, revealedFor: String?, sessionId: String?) -> String {
        stored == "auto" && revealedFor != nil && revealedFor == (sessionId ?? "") ? "shown" : stored
    }

    /// `forcedColumnFits`: the column would show if the user forced it open.
    static func toggleAction(columnShown: Bool, forcedColumnFits: Bool, railShown: Bool) -> ToggleAction {
        if columnShown { return .hide }
        if forcedColumnFits { return .showColumn }
        return railShown ? .hide : .showRail
    }
}

/// The rail with its popover: a slot opens that panel next to the rail.
struct InspectorRailHost: View {
    @Binding var isPopoverPresented: Bool
    let windowHeight: CGFloat

    @Environment(MokunAPIService.self) private var apiService
    @Environment(MokunAppState.self) private var appState
    @Environment(InspectorSlotsModel.self) private var slotsModel
    @AppStorage(MokunDefaultsKey.rightInspectorSelectedTab) private var selectedTabRaw = MokunDefaultsKey.Default.rightInspectorSelectedTab

    var body: some View {
        let slots = slotsModel.slots(api: apiService, mode: appState.surfaceMode)
        InspectorRail(
            slots: slots,
            selected: InspectorTab.resolve(
                stored: selectedTabRaw,
                mode: appState.surfaceMode,
                enabled: InspectorSlot.enabledTabs(slots)
            ),
            isPopoverPresented: isPopoverPresented
        ) { tab in
            selectedTabRaw = tab.rawValue
            isPopoverPresented = true
        }
        .popover(isPresented: $isPopoverPresented, arrowEdge: .leading) {
            RightInspectorView(presentation: .popover)
                .frame(
                    width: MainShellLayout.inspectorWidthRange.standard,
                    height: MainShellLayout.compactPanelHeight(windowHeight: windowHeight)
                )
        }
    }
}

/// Keeps the slots' own state current while an inspector surface is on screen:
/// the git verdict for the Changes slot and the background task poll.
struct InspectorSlotsHost: ViewModifier {
    let model: InspectorSlotsModel
    let isVisible: Bool

    @Environment(MokunAPIService.self) private var apiService
    @Environment(MokunAppState.self) private var appState

    private struct GitKey: Equatable {
        var mode: MokunSurfaceMode
        var root: String?
        var sessionId: String?
        var generating: Bool
        var isVisible: Bool
    }

    private var gitKey: GitKey {
        let mode = appState.surfaceMode
        return GitKey(
            mode: mode,
            root: mode == .code ? apiService.scope?.workspaceRoot : nil,
            sessionId: apiService.displayedSessionId,
            generating: apiService.currentState?.generating == true,
            isVisible: isVisible
        )
    }

    func body(content: Content) -> some View {
        content
            .environment(model)
            .task(id: gitKey) {
                guard isVisible else { return }
                await model.refreshGit(api: apiService, mode: appState.surfaceMode)
            }
            .task(id: isVisible) {
                if isVisible { model.startPolling() } else { model.stopPolling() }
            }
    }
}
