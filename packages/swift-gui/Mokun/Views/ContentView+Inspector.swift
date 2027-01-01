import SwiftUI

/// The inspector's presence in the shell: column, rail or hidden, and the actions that reveal it.
/// The Design tab has none: the page panel's toggle is in the preview bar (⌥⌘I reaches it too).
extension ContentView {
    /// One slot, the file asked for last wins: the browser and the Canvas a code session opened
    /// earlier give it up (the page and the pin stay, their own buttons bring them back).
    func makeWayForOpenedFile() {
        let sessionId = apiService.displayedSessionId
        canvasStore.close(sessionId: sessionId)
        browserStore.close(sessionId: sessionId)
    }

    /// Chat and Code have the generic inspector; the Design tab has the page panel instead.
    var supportsGenericInspector: Bool {
        InspectorPresence.supportsInspector(
            surface: surface,
            capability: appState.surfaceMode.capabilities.showsInspector,
            pageOpen: appState.visibleChatDestination(designTab: surface == .design) != nil
        )
    }

    /// The stored choice, with the chat the user opened the inspector in by hand counted as shown.
    var inspectorEffectiveMode: String {
        InspectorPresence.effectiveMode(
            stored: columns.inspector,
            revealedFor: inspectorRevealedFor,
            sessionId: apiService.displayedSessionId
        )
    }

    /// Whether the column has no room but the rail stands in for it.
    func railShown(columnShown: Bool) -> Bool {
        InspectorPresence.showsRail(
            supportsInspector: supportsGenericInspector,
            columnShown: columnShown,
            mode: inspectorEffectiveMode,
            hasContent: inspectorHasContent
        )
    }

    func inspectorToggleHelp(columnShown: Bool) -> String {
        let action = InspectorPresence.toggleAction(
            columnShown: columnShown,
            forcedColumnFits: resolveLayout(windowWidth: vm.lastWindowWidth, inspectorMode: "shown", besideCompanion: true).showsRightInspector,
            railShown: railShown(columnShown: columnShown)
        )
        return action == .hide ? String(localized: "Hide inspector") : String(localized: "Show inspector")
    }

    /// Any inspector surface on screen: the column, the rail or the popover.
    var showsInspectorSurface: Bool {
        let column = resolveLayout(windowWidth: vm.lastWindowWidth).showsRightInspector
        return column || railShown(columnShown: column) || isCompactInspectorPresented
    }

    /// Flip the inspector: the column when the flipped layout can host it, else the
    /// rail (narrow window or a companion). Reopened beside an open companion, the
    /// column stays until it closes.
    func toggleInspectorForCurrentWindow() {
        if surface == .design {
            if isDesignPreviewOpen { designStore.togglePagePanel() }
            return
        }
        guard supportsGenericInspector else { return }
        let width = vm.lastWindowWidth
        let companion = activeCompanion
        let columnShown = resolveLayout(windowWidth: width).showsRightInspector
        let fits = resolveLayout(windowWidth: width, inspectorMode: "shown", besideCompanion: true).showsRightInspector
        switch InspectorPresence.toggleAction(
            columnShown: columnShown,
            forcedColumnFits: fits,
            railShown: railShown(columnShown: columnShown)
        ) {
        case .hide:
            setColumns { $0.inspector = "hidden" }
            inspectorRevealedFor = nil
            inspectorKeptBeside = nil
            isCompactInspectorPresented = false
        case .showColumn:
            openInspectorByHand()
            inspectorKeptBeside = companion == .none ? nil : companion
        case .showRail:
            openInspectorByHand()
        }
    }

    /// Chat opens the inspector for this chat only and leaves the mode on auto, so no empty chat inherits a
    /// forced panel; Code keeps the forced mode.
    private func openInspectorByHand() {
        let open = InspectorPresence.manualOpen(surface: appState.surfaceMode, sessionId: apiService.displayedSessionId)
        setColumns { $0.inspector = open.mode }
        inspectorRevealedFor = open.revealedFor
    }

    /// Reveal-in-explorer: switch the inspector to Folder and open it if hidden.
    func showExplorerForCurrentWindow() {
        showInspectorTab(.folder)
    }

    func showInspectorTab(_ tab: InspectorTab) {
        guard supportsGenericInspector else { return }
        UserDefaults.standard.set(tab.rawValue, forKey: MokunDefaultsKey.rightInspectorSelectedTab)
        let width = vm.lastWindowWidth
        guard !resolveLayout(windowWidth: width).showsRightInspector, !isCompactInspectorPresented else { return }
        if resolveLayout(windowWidth: width, inspectorMode: "shown", besideCompanion: true).showsRightInspector {
            toggleInspectorForCurrentWindow()
        } else {
            // No room for the column: the rail's popover shows the slot.
            if columns.inspector == "hidden" { openInspectorByHand() }
            isCompactInspectorPresented = true
        }
    }
}
