import AppKit
import SwiftUI

/// What a click on the page does: reaches the page, picks an element for the
/// chat, or marks an area for it.
enum BrowserPageMode: Hashable {
    case operate, element, area
}

/// How much of the header's tool row fits: each narrower tier folds more tools into More.
enum BrowserHeaderTier {
    case full, withoutExtras, minimal

    /// The address keeps this much before a tool folds away.
    static let addressMinWidth: CGFloat = 120

    static let pageModes: [(mode: BrowserPageMode, symbol: String, label: LocalizedStringResource)] = [
        (.operate, "cursorarrow", "Operate the page"),
        (.element, MokunAction.elementSelect.symbol, MokunAction.elementSelect.label),
        (.area, "rectangle.dashed", "Mark an area to reference in the chat"),
    ]
}

extension BrowserPane {
    var pageMode: BrowserPageMode {
        store.isMarkingArea ? .area : (store.isPicking ? .element : .operate)
    }

    func setPageMode(_ mode: BrowserPageMode) {
        guard mode != pageMode else { return }
        switch mode {
        case .operate:
            store.setMarkingArea(false, sessionId: sessionId)
            store.setPicking(false, sessionId: sessionId)
        case .element:
            store.setMarkingArea(false, sessionId: sessionId)
            store.setPicking(true, sessionId: sessionId)
        case .area:
            store.setMarkingArea(true, sessionId: sessionId)
        }
    }

    /// Navigation, the address, then the page tools (only with a page open) and the pane's own controls.
    /// A narrow card keeps the address and folds the tools into More, lowest priority first.
    var header: some View {
        ViewThatFits(in: .horizontal) {
            headerRow(.full)
            headerRow(.withoutExtras)
            headerRow(.minimal)
        }
        .padding(.leading, 12)
        .padding(.trailing, 10)
        .frame(height: ChatCanvasChromeMetrics.headerHeight)
        // Outside the rows: each sheet is attached once, whichever row fits.
        .mokunSheet(isPresented: $beforeAfterPresented) {
            BrowserBeforeAfterSheet(model: beforeAfter) { beforeAfterPresented = false }
        }
        .mokunSheet(isPresented: $recordingSheetPresented) {
            BrowserWorkflowRecordSheet { name in
                store.startRecording(name: name, sessionId: sessionId)
            }
        }
    }

    private func headerRow(_ tier: BrowserHeaderTier) -> some View {
        HStack(spacing: 6) {
            MokunToolbarButton(systemImage: "chevron.left", help: "Back") {
                store.navigate(action: "back", sessionId: sessionId)
            }
            .disabled(paneState?.canGoBack != true)
            MokunToolbarButton(systemImage: "chevron.right", help: "Forward") {
                store.navigate(action: "forward", sessionId: sessionId)
            }
            .disabled(paneState?.canGoForward != true)
            reloadButton
            BrowserAddressField(
                text: $urlText, focused: $urlFieldFocused, tools: store.tools,
                sessionId: sessionId,
                badge: store.launchpad.badge(forPage: paneState?.url, sessionId: sessionId), onSubmit: submitURL
            )
            // The ideal width is what `ViewThatFits` compares: a long URL must not push the tools out.
            .frame(minWidth: BrowserHeaderTier.addressMinWidth, idealWidth: BrowserHeaderTier.addressMinWidth)
            .layoutPriority(1)
            if tier == .full, let baseline = paneState?.baseline {
                MokunToolbarLabelButton(
                    title: LocalizedStringResource("Before from \(BrowserBeforeAfterFormat.time(baseline.at))"),
                    systemImage: "rectangle.split.2x1", help: "Before / after", action: openBeforeAfter)
            }
            if tier == .full, let zoom = paneState?.zoom, abs(zoom - 1) > 0.001 {
                BrowserZoomChip(zoom: zoom) { store.tools.setZoom(1, sessionId: sessionId) }
            }
            if paneState != nil {
                if tier != .minimal { modeSwitch }
                if tier == .full { deviceMenu }
            }
            moreMenu(tier)
            if allowsSplit {
                MokunToolbarButton(
                    systemImage: MokunAction.paneFill.symbol(isOn: isEffectivelyExpanded),
                    help: MokunAction.paneFill.label(isOn: isEffectivelyExpanded)
                ) {
                    store.toggleExpanded(sessionId: sessionId)
                }
            }
            MokunToolbarButton(systemImage: "xmark", help: "Hide browser pane") {
                store.close(sessionId: sessionId)
            }
        }
    }

    private var modeSwitch: some View {
        MokunSegmentedControl(
            segments: BrowserHeaderTier.pageModes.map { .init(value: $0.mode, systemImage: $0.symbol, help: $0.label) },
            selection: pageMode,
            accessibilityLabel: "Page mode",
            onSelect: setPageMode
        )
    }

    /// What the page is shown as; the agent and the user both set it.
    private var deviceMenu: some View {
        MokunToolbarMenu(systemImage: paneState?.emulation?.symbolName ?? "laptopcomputer.and.iphone", help: "Device") {
            deviceItems
        }
    }

    @ViewBuilder
    private var deviceItems: some View {
        if let emulation = paneState?.emulation {
            MokunMenuNote(text: LocalizedStringResource(stringLiteral: emulation.summary))
        }
        let shown = paneState?.emulation?.device
        deviceItem("Fit window", "rectangle.dashed", "resetEmulation", isShown: paneState?.emulation == nil)
        deviceItem("Phone", "iphone", "showPhone", isShown: shown == "mobile")
        deviceItem("Tablet", "ipad", "showTablet", isShown: shown == "tablet")
        deviceItem("Desktop", "macwindow", "showDesktop", isShown: false)
    }

    private func deviceItem(
        _ title: LocalizedStringKey, _ symbol: String, _ action: String, isShown: Bool
    ) -> some View {
        Button(title, systemImage: isShown ? "checkmark" : symbol) {
            store.navigate(action: action, sessionId: sessionId)
        }
    }

    @ViewBuilder
    private var pageModeItems: some View {
        ForEach(BrowserHeaderTier.pageModes, id: \.mode) { entry in
            Button(entry.label, systemImage: pageMode == entry.mode ? "checkmark" : entry.symbol) {
                setPageMode(entry.mode)
            }
        }
    }

    private func moreMenu(_ tier: BrowserHeaderTier) -> some View {
        MokunToolbarMenu(help: "More") {
            if paneState != nil, tier != .full {
                Section {
                    if tier == .minimal { pageModeItems }
                    deviceItems
                }
            }
            if let url = paneState.flatMap({ URL(string: $0.url) }), ChatLinkOpenPolicy.isWebURL(url) {
                Button("Open in default browser", systemImage: "arrow.up.forward.app") {
                    NSWorkspace.shared.open(url)
                }
            }
            Button("New tab", systemImage: "plus.square.on.square", action: newTab)
            Button("Find in page", systemImage: "magnifyingglass") { store.tools.openFind() }
                .disabled(paneState == nil)
            Button(store.devtools.isOpen ? LocalizedStringKey("Hide DevTools") : LocalizedStringKey("Show DevTools"), systemImage: "terminal") {
                store.devtools.toggle()
            }
            .disabled(paneState == nil)
            if paneState?.baseline != nil {
                Button("Before / after", systemImage: "rectangle.split.2x1", action: openBeforeAfter)
            }
            Divider()
            workflowItems
            Divider()
            zoomItems
            if let downloads = paneState?.downloads, !downloads.isEmpty {
                Button("Downloads", systemImage: "arrow.down.circle") { downloadsPresented = true }
            }
            if paneState?.cookieImport != nil {
                Button("Import cookies from browser…", systemImage: "key") {
                    store.cookieImport.present(sessionId: sessionId)
                }
                Button("Sign out of all websites…", systemImage: "rectangle.portrait.and.arrow.right") {
                    confirmingSignOut = true
                }
            }
            Divider()
            Button("Close browser", systemImage: "xmark") {
                store.navigate(action: "close", sessionId: sessionId)
            }
            .disabled(paneState == nil)
        }
        .popover(isPresented: $downloadsPresented, arrowEdge: .bottom) {
            BrowserDownloadsPopover(downloads: paneState?.downloads ?? [])
        }
    }

    @ViewBuilder
    private var zoomItems: some View {
        let zoom = paneState?.zoom ?? 1
        Button("Zoom in", systemImage: "plus.magnifyingglass") {
            store.tools.setZoom(BrowserPaneZoom.next(from: zoom, direction: 1), sessionId: sessionId)
        }
        .disabled(paneState == nil)
        Button("Zoom out", systemImage: "minus.magnifyingglass") {
            store.tools.setZoom(BrowserPaneZoom.next(from: zoom, direction: -1), sessionId: sessionId)
        }
        .disabled(paneState == nil)
        Button("Actual size", systemImage: "1.magnifyingglass") {
            store.tools.setZoom(1, sessionId: sessionId)
        }
        .disabled(paneState == nil || abs(zoom - 1) < 0.001)
    }

    /// Saved flows (workflows): replay one, or record a new one from the user's steps.
    @ViewBuilder
    private var workflowItems: some View {
        if let recording = store.recordingName {
            Button("Stop recording “\(recording)” and save", systemImage: "stop.circle") {
                store.stopRecording(sessionId: sessionId)
            }
        } else {
            Button("Record a new flow…", systemImage: "record.circle") {
                recordingSheetPresented = true
            }
            .disabled(paneState == nil)
        }
        if store.workflows.isEmpty {
            MokunMenuNote(text: "No saved flows")
        } else {
            ForEach(store.workflows) { workflow in
                Button(workflow.name) {
                    store.runWorkflow(workflow.name, sessionId: sessionId)
                }
            }
        }
    }

    @ViewBuilder
    private var reloadButton: some View {
        if paneState?.loading == true {
            MokunToolbarButton(systemImage: "xmark", help: "Stop loading") {
                store.tools.stop(sessionId: sessionId)
            }
        } else {
            MokunToolbarButton(systemImage: MokunAction.pageReload.symbol, help: MokunAction.pageReload.label) {
                store.navigate(action: "reload", sessionId: sessionId)
            }
            .disabled(paneState == nil)
        }
    }
}
