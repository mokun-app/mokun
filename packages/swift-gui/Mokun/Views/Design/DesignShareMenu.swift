import SwiftUI

/// "Share": the formats the runtime offers for the shown design (C2 — a deck
/// also exports to PowerPoint, a website does not) under "Save as file", then
/// "Keep working in Mokun": a chat project, or have it built as an app.
/// The one accent-filled control of the bar.
struct DesignShareButton: View {
    let project: ChatProject
    let projects: ChatProjectStore
    /// The word beside the icon; the narrowest bar keeps the icon.
    var showsTitle = true

    @Environment(DesignTabStore.self) private var store
    @State private var isOpen = false

    var body: some View {
        Button { isOpen.toggle() } label: {
            HStack(spacing: 6) {
                if store.isExporting || store.isPreparingHandoff {
                    MokunSpinner(size: .mini, tint: MokunTheme.onAccent)
                } else {
                    MokunSymbolImage(name: MokunAction.designShare.symbol, pointSize: MokunIconSize.control, weight: .semibold)
                }
                if showsTitle { Text(MokunAction.designShare.label) }
            }
        }
        .buttonStyle(MokunPrimaryButtonStyle(size: .medium))
        .help(MokunAction.designShare.text())
        .accessibilityLabel(MokunAction.designShare.label)
        .popover(isPresented: $isOpen, arrowEdge: .bottom) {
            DesignSharePanel(project: project, projects: projects) { isOpen = false }
                .environment(store)
        }
    }
}

/// A group of the Share menu ("Save as file", "Keep working in Mokun").
struct DesignShareGroupHeader: View {
    let title: LocalizedStringKey

    init(_ title: LocalizedStringKey) { self.title = title }

    var body: some View {
        Text(title)
            .font(MokunType.chrome(MokunType.caption, weight: .medium))
            .foregroundStyle(MokunTheme.inkSecondary)
            .padding(.horizontal, ComposerPickerRow.contentInset)
            .padding(.vertical, 4)
            .accessibilityAddTraits(.isHeader)
    }
}

/// The Share popover's rows (also rendered alone by the snapshot harness).
struct DesignSharePanel: View {
    let project: ChatProject
    let projects: ChatProjectStore
    let onDone: () -> Void

    @Environment(DesignTabStore.self) private var store
    @Environment(MokunAppState.self) private var appState
    @Environment(RuntimeManager.self) private var runtimeManager
    @Environment(RecentProjectsStore.self) private var recentProjects

    /// The actions of the "Keep working in Mokun" group, in the contract's order (`menus.share` of the
    /// Design preview bar: the formats, then these).
    static let keepWorking: [MokunAction] = [MokunAction.designToChat, MokunAction.designToCode]

    var body: some View {
        ComposerPopoverScaffold(title: String(localized: "Share \(store.selectedPage?.label ?? project.name)"), width: 300) {
            VStack(alignment: .leading, spacing: 2) {
                DesignShareGroupHeader("Save as file")
                DesignExportRows(
                    formats: store.selectedUnit?.offeredExports ?? DesignExportFormat.stillFormats,
                    recordingDuration: Binding(get: { store.recordingDuration }, set: { store.recordingDuration = $0 }),
                    isDisabled: store.isExporting || store.actionLock() != nil,
                    lock: store.actionLock()
                ) { format in
                    onDone()
                    store.export(format, duration: store.recordingDuration)
                }
                Divider().padding(.vertical, 4)
                DesignShareGroupHeader("Keep working in Mokun")
                ForEach(Self.keepWorking, id: \.id) { action in
                    ComposerPickerRow(selected: false, icon: action.symbol, title: action.text()) {
                        onDone()
                        keepWorking(action)
                    }
                    .disabled(store.isPreparingHandoff)
                }
            }
        }
    }

    private func keepWorking(_ action: MokunAction) {
        if action.id == MokunAction.designToCode.id {
            store.beginContinueInCode(project, appState: appState, runtimeManager: runtimeManager, recentProjects: recentProjects)
        } else {
            store.beginAddToChatProject(project, chatProjects: projects)
        }
    }
}

/// The formats the runtime offers for a design as picker rows — stills, then
/// the recordings with their length. The Share panel of the Design tab and the
/// chat Canvas's Export popover share it; `formats` is the runtime's list.
struct DesignExportRows: View {
    let formats: [DesignExportFormat]
    @Binding var recordingDuration: DesignRecordingDuration
    let isDisabled: Bool
    /// Why the rows wait (an earlier version is shown, the page is still being written).
    let lock: String?
    let onPick: (DesignExportFormat) -> Void

    var body: some View {
        let stills = formats.filter { !$0.isRecording }
        let recordings = formats.filter(\.isRecording)
        VStack(alignment: .leading, spacing: 2) {
            ForEach(stills) { format in exportRow(format) }
            if !recordings.isEmpty {
                if !stills.isEmpty { Divider().padding(.vertical, 4) }
                recordingLength
                ForEach(recordings) { format in exportRow(format) }
            }
        }
    }

    private func exportRow(_ format: DesignExportFormat) -> some View {
        ComposerPickerRow(selected: false, icon: format.systemImage, title: format.label) {
            onPick(format)
        }
        .disabled(isDisabled)
        .help(lock ?? "")
    }

    /// How long a recording runs: the page's own length or a fixed one.
    private var recordingLength: some View {
        VStack(alignment: .leading, spacing: 6) {
            Text("Length")
                .font(MokunType.chrome(MokunType.caption, weight: .medium))
                .foregroundStyle(MokunTheme.inkSecondary)
            MokunSegmentedControl(
                segments: DesignRecordingDuration.allCases.map {
                    .init(value: $0, title: .verbatim($0.label), help: $0 == .auto ? "As long as the page's animation runs" : "Record \($0.label)")
                },
                selection: recordingDuration,
                fillsWidth: true,
                accessibilityLabel: "Recording length"
            ) { recordingDuration = $0 }
        }
        .padding(.horizontal, ComposerPickerRow.contentInset)
        .padding(.vertical, 4)
    }
}

/// "…": first the buttons the bar had to fold away (in bar order), then the page's administration in the
/// contract's order — a deck's Notes, adding the system to the library, Reload. Blend
/// lives in the variant menu; the design system and template are the composer's; the jobs for Mokun sit
/// above the chat's composer (`DesignJobSuggestions`) and keeping the design going in Share.
struct DesignOverflowMenu: View {
    let project: ChatProject
    let projects: ChatProjectStore
    /// The buttons folded into this menu, in bar order.
    let folded: [String]
    /// The optional entries this page has.
    let present: Set<String>

    @Environment(DesignTabStore.self) private var store
    @Environment(MokunAPIService.self) private var apiService
    @AppStorage(MokunDefaultsKey.designNotesVisible) private var notesVisible = MokunDefaultsKey.Default.designNotesVisible

    /// The ids of the menu's rows, top to bottom: the folded buttons, then the contract's own rows.
    static func rowIds(folded: [String], present: Set<String>) -> [String] {
        folded + MokunBar.designPreview.overflowEntries(present: present)
    }

    var body: some View {
        MokunToolbarMenu(help: "More") {
            ForEach(Self.rowIds(folded: folded, present: present), id: \.self) { id in
                if folded.contains(id) {
                    foldedRow(id)
                    if id == folded.last { Divider() }
                } else {
                    ownRow(id)
                }
            }
        }
    }

    @ViewBuilder
    private func ownRow(_ id: String) -> some View {
        switch id {
        case "notes":
            Button { notesVisible.toggle() } label: {
                Label(notesVisible ? String(localized: "Hide notes") : String(localized: "Show notes"), systemImage: "note.text")
            }
        case "addToLibrary":
            Button { store.addShownSystemToLibrary() } label: {
                Label("Add to your design systems", systemImage: "plus.rectangle.on.folder")
            }
            .help(store.actionLock() ?? "")
            .disabled(store.isAddingToLibrary || store.actionLock() != nil)
        case MokunAction.pageReload.id:
            Button { store.preview.reload() } label: {
                Label(MokunAction.pageReload.label, systemImage: MokunAction.pageReload.symbol)
            }
        default: EmptyView()
        }
    }

    @ViewBuilder
    private func foldedRow(_ id: String) -> some View {
        switch id {
        case "device":
            DesignDeviceRows(
                device: store.preview.device.id, zoom: store.preview.zoom,
                onDevice: { store.setDevice($0) }, onZoom: { store.setZoom($0) })
        case MokunAction.designPresent.id: presentRows
        default: EmptyView()
        }
    }

    @ViewBuilder
    private var presentRows: some View {
        let context = ArtifactPageContext(api: apiService, sessionId: store.preview.target?.sessionId)
        let lock = store.presentLock(connected: context != nil)
        Button("Present this page") {
            if let page = store.selectedPage, let context {
                Task { await DeckPresenterWindows.present(page, store: store, context: context) }
            }
        }
        .help(lock ?? "")
        .disabled(lock != nil)
        if let unit = store.selectedUnit, unit.pages.count > 1, let context {
            Button("Present all variants") { DesignPresentMenu.presentVariants(unit, store: store, context: context) }
                .help("Step through the variants with ← →")
                .disabled(lock != nil)
        }
    }
}
