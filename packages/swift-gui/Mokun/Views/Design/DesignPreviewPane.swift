import MokunGUIKit
import SwiftUI

/// The Design preview in the shell's companion slot — the browser companion's
/// slot and metrics, sized by `MainShellLayout` like the Canvas column
/// (resize handle while split). The Design tab hides the browser, so the
/// agent's browsing in a design chat never shows here.
struct DesignPreviewColumn: View {
    let shellLayout: MainShellLayout
    let height: CGFloat
    @Binding var width: Double
    /// The Canvas is in front: the preview stays mounted (its page does not
    /// reload) but is neither seen nor reachable.
    var isCovered = false
    let project: ChatProject
    let projects: ChatProjectStore

    var body: some View {
        let split = shellLayout.companion
        let isShown = split.showsCompanion && !isCovered
        DesignPreviewPane(project: project, projects: projects, isShown: isShown, allowsSplit: split.allowsSplit)
            .shellCompanionColumn(
                width: split.companionLayoutWidth,
                height: height,
                isShown: isShown,
                handle: isShown && split.presentation == .split
                    ? ShellColumnResizeHandle(
                        width: $width,
                        minimum: ShellCompanion.browser.minimumWidth,
                        maximum: shellLayout.companionDragMaximum(for: .browser),
                        standard: ShellCompanion.browser.standardWidth,
                        growth: .leading,
                        accessibilityLabel: String(localized: "Resize preview")
                    ) : nil
            )
    }
}

/// The preview card: the bar, then the page in a native web view at the
/// device's size and zoom, with the layers over it (History banner, "New
/// version ready", board), and the page panel docked at its right.
struct DesignPreviewPane: View {
    let project: ChatProject
    let projects: ChatProjectStore
    /// The pane is on screen (it stays mounted under the Canvas): only then do the menu's zoom and undo reach its page.
    var isShown = true
    /// The window fits chat and preview side by side, so maximizing the preview means something.
    var allowsSplit = true

    @Environment(DesignTabStore.self) private var store
    @Environment(MokunAPIService.self) private var apiService
    @Environment(DesignViewerFocus.self) private var viewers
    @AppStorage(MokunDefaultsKey.designPagePanelWidth) private var panelWidthStored = MokunDefaultsKey.Default.designPagePanelWidth
    @State private var canvasColumnHeight: CGFloat = 0
    /// The preview area beside the bar: strip, page and a docked panel.
    @State private var rowWidth: CGFloat = 0
    /// Two versions side by side over the preview.
    @State private var compare = DesignCompareModel()

    var body: some View {
        let shows = store.showsPagePanel
        let panelWidth = DesignPageLayout.resolvedWidth(stored: CGFloat(panelWidthStored), rowWidth: rowWidth)
        let presentation = DesignPageLayout.presentation(rowWidth: rowWidth, panelWidth: panelWidth)
        VStack(spacing: 0) {
            DesignPreviewBar(project: project, projects: projects, allowsSplit: allowsSplit)
            MokunDivider(strength: .section)
            DesignBoardPath(project: project)
            HStack(spacing: 0) {
                DeckSlideStripColumn()
                VStack(spacing: 0) {
                    DesignProgressStripSlot()
                    pageArea
                        .frame(maxWidth: .infinity, maxHeight: .infinity)
                        .background(MokunTheme.windowBackground)
                        .overlay(alignment: .top) { DesignPreviewStatusLine() }
                    DeckNotesDock(columnHeight: canvasColumnHeight, isShown: isShown)
                }
                .onGeometryChange(for: CGFloat.self) { $0.size.height } action: { canvasColumnHeight = $0 }
                if shows, presentation == .docked {
                    pagePanel(width: panelWidth, isOverlay: false)
                }
            }
            .onGeometryChange(for: CGFloat.self) { $0.size.width } action: { rowWidth = $0 }
            .onChange(of: rowWidth, initial: true) { measurePanel() }
            .onChange(of: panelWidthStored) { measurePanel() }
            .overlay(alignment: .trailing) {
                if shows, presentation == .overlay {
                    pagePanel(width: panelWidth, isOverlay: true)
                }
            }
            DesignMotionBar(
                host: store.preview,
                markers: store.preview.motion.map { DesignMotionMarker.markers(of: store.comments.pins, duration: $0.duration) } ?? [],
                onMarker: { _ in if store.showsPagePanel { store.showPanelTab(.comments) } }
            )
        }
        .modifier(DesignCompareCover(model: compare, isShown: isShown, endpoint: endpoint))
        .background { DesignStepAnnouncer(isShown: isShown) }
        .animation(MokunMotion.standard, value: shows)
        .shellFloatingCard(.paper)
        .padding(.horizontal, ShellCardMetrics.inset)
        .padding(.top, ShellCardMetrics.top)
        .padding(.bottom, ShellCardMetrics.inset + ShellCardMetrics.backDepthInset)
        .frame(maxHeight: .infinity, alignment: .top)
        .designViewer(host: store.preview, isShown: isShown && !store.boardZoom.boardOwnsKeys && !compare.isOpen) { mode, inPage in
            // The page being operated keeps every key: it may hold a field.
            guard !inPage || store.select.pageMode != .operate else { return false }
            store.select.setPageMode(mode)
            return true
        }
        // Shown with a page in it (the design opened, the Canvas over it closed): the page takes the
        // keyboard. A design still waiting for its first page leaves the composer its focus.
        .onChange(of: isShown, initial: true) { _, shown in
            if shown, store.preview.target != nil { store.preview.requestFocus() }
        }
        .onExitCommand {
            // The page's Esc arrives as the page agent's message (`onPageEscape`), once.
            let pages = [store.preview] + Array(compare.hosts.values)
            guard !pages.contains(where: { viewers.pageOwnsEscape(of: $0) }) else { return }
            if compare.isOpen { compare.close(restoring: store.preview) } else { store.closeInnermostLayer() }
        }
        // Leaving the tab writes what the selection changed; nothing asks.
        .onDisappear { store.select.close() }
        // The window closing writes it too.
        .onReceive(NotificationCenter.default.publisher(for: NSWindow.willCloseNotification)) { _ in
            Task { await store.edits.flush() }
        }
        .designPreviewDialogs(store.preview)
    }

    private var endpoint: @MainActor () -> DesignPreviewEndpoint? {
        { [apiService] in
            apiService.baseURL.isEmpty ? nil : DesignPreviewEndpoint(baseURL: apiService.baseURL, token: apiService.authToken)
        }
    }

    /// What decides whether the panel starts open (`DesignPageLayout.opensByDefault`).
    private func measurePanel() {
        store.pagePanel.measure(rowWidth: rowWidth, panelWidth: DesignPageLayout.panelWidth.clamp(CGFloat(panelWidthStored)))
    }

    private func pagePanel(width: CGFloat, isOverlay: Bool) -> some View {
        DesignPagePanel(width: width, isOverlay: isOverlay, project: project, projects: projects)
            .overlay(alignment: .leading) {
                ShellColumnResizeHandle(
                    width: $panelWidthStored,
                    minimum: DesignPageLayout.panelWidth.minimum,
                    maximum: DesignPageLayout.dragMaximum(rowWidth: rowWidth),
                    standard: DesignPageLayout.panelWidth.standard,
                    growth: .leading,
                    accessibilityLabel: String(localized: "Resize page panel")
                )
                .offset(x: -MainShellLayout.resizeHandleHitWidth / 2)
            }
            .transition(.move(edge: .trailing).combined(with: .opacity))
    }

    private var pageArea: some View {
        let host = store.preview
        return ZStack(alignment: .top) {
            if host.target != nil {
                DesignPreviewCanvas(host: host, selection: store, endpoint: endpoint)
            }
            // The placeholder lifts once, when the first page has painted; every later load holds the
            // previous picture on the page itself (`DesignPreviewCanvas`).
            ZStack {
                if !host.paint.hasPainted {
                    DesignPreviewPlaceholder()
                        .frame(maxWidth: .infinity, maxHeight: .infinity)
                        .background(MokunTheme.windowBackground)
                        .transition(.opacity)
                }
            }
            .animation(MokunMotion.fade, value: host.paint.hasPainted)
            DesignPreviewOverlay(project: project)
            captions
                .padding(.bottom, 12)
                .frame(maxHeight: .infinity, alignment: .bottom)
        }
        .onGeometryChange(for: CGSize.self) { $0.size } action: { size in
            host.slotSize = size
        }
    }

    @ViewBuilder
    private var captions: some View {
        VStack(spacing: 6) {
            if let error = store.preview.loadError {
                Button { store.preview.reload() } label: {
                    DesignCaptionPill(text: error, tint: MokunTheme.danger)
                }
                .buttonStyle(.plain)
                .help("Load the page again")
                .accessibilityHint("Loads the page again")
            }
        }
    }
}

/// The Design preview's page and, while a load replaces a painted page, that page's picture over
/// the web view, fading away once the new one has painted. The selection's outline is drawn by
/// the page itself (`DesignPreviewHost.setSelection`); the selection bar rides on the frame.
private struct DesignPreviewCanvas: View {
    let host: DesignPreviewHost
    let selection: any DesignSelectBarModel
    let endpoint: @MainActor () -> DesignPreviewEndpoint?

    var body: some View {
        DesignPreviewFrame(host: host, endpoint: endpoint) { display in
            ZStack(alignment: .topLeading) {
                if let frame = host.paint.frame {
                    Image(nsImage: frame)
                        .resizable()
                        .frame(width: display.frameSize.width, height: display.frameSize.height)
                        .allowsHitTesting(false)
                        .accessibilityHidden(true)
                        .transition(.opacity)
                }
            }
            .animation(MokunMotion.fade, value: host.paint.frame == nil)
            .overlay(alignment: .topLeading) {
                DesignSelectionBarLayer(store: selection, host: host, display: display)
            }
        }
    }
}

/// The page itself: the web view at the display's frame, top-centred in the
/// slot; a frame larger than the slot (a device at a fixed zoom) scrolls. The
/// design preview and the chat Canvas share it; `layer` rides on the frame,
/// so it stays beside the page's elements.
struct DesignPreviewFrame<Overlay: View>: View {
    let host: DesignPreviewHost
    let endpoint: @MainActor () -> DesignPreviewEndpoint?
    @ViewBuilder let layer: (DesignPreviewDisplay) -> Overlay

    var body: some View {
        // Sized from this pass's own slot: `host.slotSize` is reported after layout, so a
        // resize drag would lay out every frame at the previous frame's size.
        GeometryReader { proxy in
            let slot = proxy.size
            let display = host.display(in: slot)
            let frame = display.frameSize
            let overflows = frame.width > slot.width + 0.5 || frame.height > slot.height + 0.5
            ScrollView([.horizontal, .vertical]) {
                DesignPreviewWebView(host: host, endpoint: endpoint, display: display)
                    .frame(width: max(frame.width, 1), height: max(frame.height, 1))
                    .overlay(alignment: .topLeading) { layer(display) }
                    .frame(width: max(frame.width, slot.width), height: max(frame.height, slot.height), alignment: .top)
            }
            .scrollDisabled(!overflows)
            .scrollIndicators(overflows ? .automatic : .hidden)
        }
    }
}

extension DesignPreviewFrame where Overlay == EmptyView {
    init(host: DesignPreviewHost, endpoint: @escaping @MainActor () -> DesignPreviewEndpoint?) {
        self.init(host: host, endpoint: endpoint) { _ in EmptyView() }
    }
}

extension View {
    /// The page's alert / confirm / prompt as a sheet on this view's window,
    /// with the shared alert card. Every view that hosts a `DesignPreviewWebView`
    /// applies it (the pane, the Canvas and inspector page views, Present):
    /// the page's script waits on the host, and only a presenter answers it.
    func designPreviewDialogs(_ host: DesignPreviewHost) -> some View {
        pageDialog(host.dialog) { host.closeDialog() }
    }

    /// One web page dialog with the shared alert card; `close` runs when the card goes away.
    func pageDialog(_ shown: DesignPreviewDialog?, close: @escaping @MainActor () -> Void) -> some View {
        mokunAlert(
            "The page says",
            isPresented: Binding(
                get: { shown != nil },
                set: { if !$0 { close() } }
            ),
            presenting: shown
        ) { dialog in
            DesignPreviewDialogActions(dialog: dialog)
        } message: { dialog in
            VStack(alignment: .leading, spacing: 8) {
                if !dialog.pageTitle.isEmpty {
                    Text(dialog.pageTitle)
                        .font(MokunType.chrome(MokunType.caption))
                        .foregroundStyle(MokunTheme.inkMuted)
                        .lineLimit(1)
                }
                if !dialog.message.isEmpty {
                    ScrollView {
                        Text(dialog.message)
                            .foregroundStyle(MokunTheme.ink)
                            .textSelection(.enabled)
                            .frame(maxWidth: .infinity, alignment: .leading)
                    }
                    .frame(maxHeight: 240)
                    .fixedSize(horizontal: false, vertical: true)
                }
            }
        }
    }
}

/// The page dialog's field and buttons (the shared alert card lays them out).
private struct DesignPreviewDialogActions: View {
    @Bindable var dialog: DesignPreviewDialog

    var body: some View {
        if dialog.kind == .prompt {
            TextField("", text: $dialog.text)
                .accessibilityLabel(dialog.message)
        }
        if dialog.kind != .alert {
            Button("Cancel", role: .cancel) { dialog.answer(accept: false) }
        }
        Button("OK") { dialog.answer(accept: true) }
    }
}

/// A short line over the bottom of the page (picking, a failed load).
struct DesignCaptionPill: View {
    let text: String
    let tint: Color

    var body: some View {
        Text(text)
            .font(MokunType.chrome(MokunType.caption, weight: .medium))
            .foregroundStyle(tint)
            .lineLimit(2)
            .padding(.horizontal, 10)
            .padding(.vertical, 6)
            .background(
                Capsule()
                    .fill(MokunTheme.panelBackground.opacity(0.96))
                    .shadow(color: MokunTheme.shadowInk.opacity(MokunOpacity.tint), radius: 8, y: 3)
            )
            .overlay(Capsule().stroke(MokunTheme.borderSoft.opacity(MokunOpacity.nearSolid), lineWidth: 1))
            .padding(.horizontal, 16)
            .allowsHitTesting(tint == MokunTheme.danger)
    }
}
