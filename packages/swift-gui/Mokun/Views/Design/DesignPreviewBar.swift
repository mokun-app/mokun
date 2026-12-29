import SwiftUI

/// The Design tab's one top bar, in the zones and order of the browser pane's header: history (Undo, Redo),
/// the page as a field that takes the free width, the mode switch, the view (device, zoom, Present), Export
/// as the primary, "…" for page administration and keeping on working, and the window (fill, page panel).
/// Their order, the overflow's rows and what folds into "…" at narrow widths come from the `design.preview`
/// bar of `contracts/ui-actions.json` (`MokunBar.designPreview`), measured on the bar's own width. A
/// confirmation or an error sits on a line under it. The project name and the way back to all designs
/// sit above the chat (`DesignProjectHeader`). Mirrors Tauri `DesignPreviewBar.tsx`.
struct DesignPreviewBar: View {
    let project: ChatProject
    let projects: ChatProjectStore
    var allowsSplit = true

    @Environment(DesignTabStore.self) private var store
    @Environment(MokunAPIService.self) private var apiService
    /// The bar's width; nil until measured (read as wide).
    @State private var width: Double?
    /// The combination picked in the page field's menu, until it is confirmed or dropped.
    @State private var blendChoice: DesignBlendChoice?
    /// The "Second version" dialog is open.
    @State private var asksSecondVersion = false
    @Environment(DesignCompareModel.self) private var compare
    /// The page field's width as last drawn.
    @State private var fieldWidth: Double?
    /// What sits beside the page field in each layout drawn so far (`MokunBar.widthForField`).
    @State private var besides: [MokunBar.Resolved: Double] = [:]

    /// Narrowest page field before the bar folds further: about 18 characters beside the glyph and chevron.
    static let pageFieldMinWidth: Double = 160

    var body: some View {
        VStack(spacing: 0) {
            row(MokunBar.designPreview.resolve(width: resolveWidth, present: present))
                .padding(.leading, 12)
                .padding(.trailing, 10)
                .frame(height: ChatCanvasChromeMetrics.headerHeight)
                .onGeometryChange(for: Double.self, of: { Double($0.size.width) }) { width = $0 }
                .onChange(of: [width ?? 0, fieldWidth ?? 0]) { learnBeside() }
        }
        .accessibilityElement(children: .contain)
        .accessibilityLabel("Design preview")
        .designBlendConfirm($blendChoice) { combine($0) }
        .mokunSheet(isPresented: $asksSecondVersion) {
            DesignSecondVersionDialog(onCreate: createSecondVersion, dismiss: { asksSecondVersion = false })
        }
    }

    private func pick(_ version: DesignVersionChoice) {
        switch version {
        case .second: asksSecondVersion = true
        case .compare(let pageId): compare.open(with: pageId, store: store)
        }
    }

    private func createSecondVersion(_ second: DesignSecondVersion) {
        store.holdShownPage()
        store.request(.variant, second: second, shownChat: apiService.displayedSessionId)
    }

    /// Runs the confirmed combination, unless the preview moved to another page meanwhile.
    private func combine(_ choice: DesignBlendChoice) {
        guard store.shownPage?.id == choice.shown.id else { return }
        store.request(.blend, other: choice.other, shownChat: apiService.displayedSessionId)
    }

    /// The width the bar resolves at: its own, or a narrower layout's when the wider one squeezes the field.
    private var resolveWidth: Double? {
        width.map {
            MokunBar.designPreview.widthForField(
                width: $0, present: present, besides: besides, fieldMin: Self.pageFieldMinWidth)
        }
    }

    /// Records what the layout just drawn leaves beside the field; a field drawn 0 wide teaches nothing.
    private func learnBeside() {
        guard let width, let fieldWidth, fieldWidth > 0, let at = resolveWidth else { return }
        let layout = MokunBar.designPreview.resolve(width: at, present: present)
        let beside = (width - fieldWidth).rounded()
        if besides[layout] != beside { besides[layout] = beside }
    }

    /// The optional entries this page has.
    private var present: Set<String> {
        var entries: Set<String> = []
        if store.selectedPage?.drift != nil { entries.insert("drift") }
        if let page = store.selectedPage, page.lineage != nil || page.lineageFacts?.copiesNewer.isEmpty == false {
            entries.insert("provenance")
        }
        if !store.deckStripSlides.isEmpty { entries.insert("notes") }
        if project.design?.outputType == DesignTabStore.designSystemOutputType { entries.insert("addToLibrary") }
        if DesignDeviceChoice.applies(
            medium: store.selectedPage?.medium ?? project.design?.outputType,
            unitKind: store.selectedUnit?.kind, device: store.preview.device.id)
        {
            entries.insert("device")
        }
        return entries
    }

    private func row(_ layout: MokunBar.Resolved) -> some View {
        let lock = store.barLock
        return HStack(spacing: 6) {
            DesignHistoryButton(step: .undo)
            DesignHistoryButton(step: .redo)
            DesignVariantMenu(onBlend: { blendChoice = $0 }, onVersion: pick)
                .onGeometryChange(for: Double.self, of: { Double($0.size.width) }) { fieldWidth = $0 }
            if let drift = store.selectedPage?.drift { DesignPageDriftMark(drift: drift) }
            if let page = store.selectedPage {
                ProvenanceLink(
                    lineage: page.lineage, facts: page.lineageFacts, sessionId: page.sessionId, ref: page.ref,
                    openPage: { store.selectPage("\(page.sessionId)/\($0)") })
            }
            DesignModeSwitch(iconsOnly: layout.modesIconsOnly, lock: lock)
            // The controls stay and wait for the first page, so the bar does not rearrange itself.
            HStack(spacing: 4) {
                ForEach(layout.visible, id: \.self) { id in
                    DesignBarButton(
                        id: id, showsTitle: !layout.iconsOnly, foldsDevice: layout.folded.contains("device"), lock: lock)
                }
                if !layout.visible.isEmpty { MokunToolbarSeparator() }
                DesignExportButton(showsTitle: !layout.compactPrimary, lock: lock)
                DesignOverflowMenu(
                    project: project, projects: projects, folded: MokunBar.designPreview.overflowFolded(layout),
                    present: present, lock: lock)
            }
            if allowsSplit {
                MokunToolbarButton(
                    systemImage: MokunAction.paneFill.symbol(isOn: store.preview.isExpanded),
                    help: MokunAction.paneFill.label(isOn: store.preview.isExpanded)
                ) { store.preview.isExpanded.toggle() }
            }
            MokunToolbarButton(
                systemImage: MokunAction.designPanel.symbol(isOn: store.showsPagePanel),
                help: MokunAction.designPanel.label(isOn: store.showsPagePanel),
                isActive: store.showsPagePanel
            ) { store.togglePagePanel() }
        }
    }
}

/// The mode switch: what a click on the page does (`DesignPageMode`). It is the browser pane's "Page mode"
/// control; the words drop away at the width the bar's contract names.
struct DesignModeSwitch: View {
    let iconsOnly: Bool
    /// Why there is nothing to act on yet (`DesignBarGate`).
    let lock: String?

    @Environment(DesignTabStore.self) private var store

    var body: some View {
        MokunSegmentedControl(
            segments: DesignPageMode.allCases.map { mode in
                .init(
                    value: mode, systemImage: mode.action.symbol,
                    title: iconsOnly ? nil : mode.action.label,
                    help: .verbatim(lock ?? "\(mode.action.text()) · \(mode.shortcut.label)"))
            },
            selection: store.select.pageMode,
            accessibilityLabel: "Page mode",
            onSelect: { store.select.setPageMode($0) }
        )
        .disabled(lock != nil)
        .help(lock ?? "")
    }
}

/// Undo or Redo of the page's last change (the same step ⌘Z / ⇧⌘Z make on the page); it waits, with its
/// reason, when there is nothing to take back.
struct DesignHistoryButton: View {
    let step: DesignHistoryStep

    @Environment(DesignTabStore.self) private var store

    var body: some View {
        let history = store.history
        let lock = history.lock(step)
        // The help sits on the button itself: a disabled one still says why.
        let help = lock.map { "\(step.title): \($0)" } ?? history.detail(step) ?? step.title
        MokunToolbarButton(systemImage: step.systemImage, help: .verbatim(help)) {
            store.stepHistory(step)
        }
        .disabled(lock != nil || history.isStepping)
    }
}

/// One of the bar's buttons by contract id. Picking needs no button (a click on the page selects, the bar
/// over the element edits, comments and adds it to the message); Comments is the overflow's second row;
/// Device and zoom are the view; Present opens the page (or every variant) full screen.
struct DesignBarButton: View {
    let id: String
    let showsTitle: Bool
    /// The device control had no room: its choices head the zoom menu.
    let foldsDevice: Bool
    let lock: String?

    @Environment(DesignTabStore.self) private var store

    var body: some View {
        switch id {
        case "device":
            DesignDeviceControl(device: store.preview.device.id, lock: lock) { store.setDevice($0) }
        case "zoom":
            DesignZoomMenu(
                foldedDevice: foldsDevice ? (store.preview.device.id, { store.setDevice($0) }) : nil,
                zoom: store.preview.zoom, shownZoom: store.shownZoom, onZoom: { store.setZoom($0) })
                .disabled(lock != nil)
                .help(lock ?? "")
        case MokunAction.designPresent.id: DesignPresentMenu(showsTitle: showsTitle, barLock: lock)
        default: EmptyView()
        }
    }
}

/// The line over the page: a confirmation (with "Reveal in Finder" after a
/// save) or the reason something failed — never squeezed between controls.
struct DesignPreviewStatusLine: View {
    @Environment(DesignTabStore.self) private var store

    private var error: String? {
        store.previewError ?? store.select.error ?? store.comments.error ?? store.edits.error ?? store.history.error ?? store.quickEdit.error
            ?? store.direct.error ?? store.notes.error
    }

    /// A confirmation of the page's own (an export, an undo) before the quick edit's.
    private var notice: DesignNotice? { store.notice ?? store.quickEdit.notice }

    var body: some View {
        DesignStatusStrip(
            error: error,
            onDismissError: {
                store.previewError = nil
                store.select.clearError()
                store.comments.clearError()
                store.edits.clearError()
                store.history.clearError()
                store.quickEdit.clearError()
                store.direct.clearError()
                store.notes.clearError()
            },
            progress: store.exportProgressText,
            canCancel: store.exportingFormat != nil,
            onCancel: { store.cancelExport() },
            notice: notice,
            onDismissNotice: {
                store.notice = nil
                store.quickEdit.clear()
            },
            onReveal: { store.revealNotice() },
            onUndo: { store.stepHistory(.undo) }
        )
        .passing(store.notice) { store.notice = nil }
    }
}

/// What the strip under a design page's bar shows, in this order: a failure,
/// an export under way (with Cancel), or a confirmation. The Design preview
/// and the chat Canvas share it. A card over the page only: it moves nothing under
/// the pointer and covers neither the bar nor the page panel's tabs.
struct DesignStatusStrip: View {
    let error: String?
    let onDismissError: () -> Void
    let progress: String?
    let canCancel: Bool
    let onCancel: () -> Void
    let notice: DesignNotice?
    let onDismissNotice: () -> Void
    let onReveal: () -> Void
    /// Takes back the change the confirmation reports; the button shows when the notice offers one.
    var onUndo: (() -> Void)? = nil

    var body: some View {
        if error != nil || progress != nil || notice != nil {
            content
                .designSelectionBarChrome()
                .padding(.horizontal, 12)
                .padding(.top, 8)
        }
    }

    @ViewBuilder
    private var content: some View {
        if let error {
            line(error, tint: MokunTheme.danger, dismiss: onDismissError)
        } else if let progress {
            HStack(spacing: 8) {
                MokunSpinner()
                Text(progress)
                    .font(MokunType.chrome(MokunType.caption, weight: .medium))
                    .foregroundStyle(MokunTheme.inkSecondary)
                    .lineLimit(1)
                Button("Cancel", action: onCancel)
                    .buttonStyle(MokunSecondaryButtonStyle(size: .mini))
                    .disabled(!canCancel)
            }
            .padding(.horizontal, 6)
            .frame(minHeight: MokunControlSize.miniIcon)
            .accessibilityElement(children: .combine)
        } else if let notice {
            line(
                notice.text, tint: MokunTheme.inkSecondary, reveal: notice.reveal != nil,
                undo: notice.undoChangeId != nil ? onUndo : nil, dismiss: onDismissNotice
            )
        }
    }

    private func line(
        _ text: String, tint: Color, reveal: Bool = false, undo: (() -> Void)? = nil, dismiss: @escaping () -> Void
    ) -> some View {
        HStack(spacing: 8) {
            Text(text)
                .font(MokunType.chrome(MokunType.caption, weight: .medium))
                .foregroundStyle(tint)
                .lineLimit(2)
                .help(text)
            if reveal {
                Button("Reveal in Finder", action: onReveal)
                    .buttonStyle(.plain)
                    .font(MokunType.chrome(MokunType.caption, weight: .semibold))
                    .foregroundStyle(MokunTheme.accent)
            }
            if let undo {
                Button("Undo", action: undo)
                    .buttonStyle(.plain)
                    .font(MokunType.chrome(MokunType.caption, weight: .semibold))
                    .foregroundStyle(MokunTheme.accent)
            }
            MokunToolbarButton(systemImage: "xmark", help: "Dismiss", size: MokunControlSize.miniIcon, action: dismiss)
        }
        .padding(.leading, 6)
        .accessibilityElement(children: .contain)
    }
}

extension View {
    /// A confirmation of what the person just did leaves by itself, as a toast does; one with an action stays
    /// a little longer.
    func passing(_ notice: DesignNotice?, end: @escaping @MainActor () -> Void) -> some View {
        task(id: notice) {
            guard let notice else { return }
            let seconds = notice.reveal == nil ? MokunMotion.toastSeconds : MokunMotion.toastActionSeconds
            try? await Task.sleep(for: .seconds(seconds))
            if !Task.isCancelled { end() }
        }
    }
}
