import SwiftUI

/// "Export": the page saved as a file, in the formats the runtime offers for the shown design (C2 — a
/// deck also exports to PowerPoint, a website does not). The one accent-filled control of the bar.
struct DesignExportButton: View {
    /// The word beside the icon; the narrowest bar keeps the icon.
    var showsTitle = true
    /// Why there is nothing to export yet (`DesignBarGate`).
    var lock: String?

    @Environment(DesignTabStore.self) private var store
    @State private var isOpen = false

    var body: some View {
        Button { isOpen.toggle() } label: {
            HStack(spacing: 6) {
                if store.isExporting {
                    MokunSpinner(size: .mini, tint: MokunTheme.onAccent)
                } else {
                    MokunSymbolImage(name: MokunAction.designExport.symbol, pointSize: MokunIconSize.control, weight: .semibold)
                }
                if showsTitle { Text(MokunAction.designExport.label) }
            }
        }
        .buttonStyle(MokunPrimaryButtonStyle(size: .medium))
        .disabled(lock != nil)
        // A disabled button still says why.
        .help(lock ?? MokunAction.designExport.text())
        .accessibilityLabel(MokunAction.designExport.label)
        .accessibilityHint(lock ?? "")
        .popover(isPresented: $isOpen, arrowEdge: .bottom) {
            DesignExportPanel { isOpen = false }
                .environment(store)
        }
    }
}

/// A group of a file card's Export popover ("Save as file", "Keep working in Mokun").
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

/// The Export popover's rows (also rendered alone by the snapshot harness).
struct DesignExportPanel: View {
    let onDone: () -> Void

    @Environment(DesignTabStore.self) private var store

    var body: some View {
        ComposerPopoverScaffold(title: String(localized: "Export \(store.selectedPage?.label ?? "")"), width: 300) {
            DesignExportRows(
                formats: store.selectedUnit?.offeredExports ?? DesignExportFormat.stillFormats,
                recordingDuration: Binding(get: { store.recordingDuration }, set: { store.recordingDuration = $0 }),
                isDisabled: store.isExporting || store.actionLock() != nil,
                lock: store.actionLock()
            ) { format in
                onDone()
                store.export(format, duration: store.recordingDuration)
            }
        }
    }
}

/// The formats the runtime offers for a design as picker rows — stills, then
/// the recordings with their length, each saying what it is for. The Design tab's
/// Export popover and the chat's share it; `formats` is the runtime's list.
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
        ComposerPickerRow(selected: false, icon: format.systemImage, title: format.label, subtitle: format.purpose) {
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
/// contract's order — a deck's Notes, adding the system to the library, keeping on working in a chat
/// project or as an app, Reload. Blend lives in the variant menu; the design system and template are the
/// composer's; the jobs for Mokun sit above the chat's composer (`DesignJobSuggestions`).
struct DesignOverflowMenu: View {
    let project: ChatProject
    let projects: ChatProjectStore
    /// The buttons folded into this menu, in bar order (`MokunBar.overflowFolded`).
    let folded: [String]
    /// The optional entries this page has.
    let present: Set<String>
    /// Why there is nothing to hand over or present yet (`DesignBarGate`).
    let lock: String?

    @Environment(DesignTabStore.self) private var store
    @Environment(MokunAPIService.self) private var apiService
    @Environment(MokunAppState.self) private var appState
    @Environment(RuntimeManager.self) private var runtimeManager
    @Environment(RecentProjectsStore.self) private var recentProjects
    @AppStorage(MokunDefaultsKey.designNotesVisible) private var notesVisible = MokunDefaultsKey.Default.designNotesVisible

    /// The ids of the menu's rows, top to bottom: the folded buttons, then the contract's own rows.
    static func rowIds(folded: [String], present: Set<String>) -> [String] {
        folded + MokunBar.designPreview.overflowEntries(present: present)
    }

    /// The "Keep working in Mokun" rows, in the contract's order.
    static let keepWorking: [MokunAction] = [MokunAction.designToChat, MokunAction.designToCode]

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
        case MokunAction.designToChat.id:
            DesignMenuHeader(title: String(localized: "Keep working in Mokun"))
            keepWorkingRow(MokunAction.designToChat) {
                store.beginAddToChatProject(project, chatProjects: projects)
            }
        case MokunAction.designToCode.id:
            keepWorkingRow(MokunAction.designToCode) {
                store.beginContinueInCode(
                    project, appState: appState, runtimeManager: runtimeManager, recentProjects: recentProjects)
            }
        case MokunAction.pageReload.id:
            Button { store.preview.reload() } label: {
                Label(MokunAction.pageReload.label, systemImage: MokunAction.pageReload.symbol)
            }
        default: EmptyView()
        }
    }

    private func keepWorkingRow(_ action: MokunAction, run: @escaping () -> Void) -> some View {
        Button(action: run) { Label(action.label, systemImage: action.symbol) }
            .help(lock ?? "")
            .disabled(lock != nil || store.isPreparingHandoff)
    }

    @ViewBuilder
    private func foldedRow(_ id: String) -> some View {
        switch id {
        case "device":
            DesignDeviceListRows(device: store.preview.device.id) { store.setDevice($0) }
        case "zoom":
            DesignZoomRows(zoom: store.preview.zoom) { store.setZoom($0) }
        case MokunAction.designPresent.id: presentRows
        default: EmptyView()
        }
    }

    @ViewBuilder
    private var presentRows: some View {
        let context = ArtifactPageContext(api: apiService, sessionId: store.preview.target?.sessionId)
        let presentLock = lock ?? store.presentLock(connected: context != nil)
        Button("Present this page") {
            if let page = store.selectedPage, let context {
                Task { await DeckPresenterWindows.present(page, store: store, context: context) }
            }
        }
        .help(presentLock ?? "")
        .disabled(presentLock != nil)
        if let unit = store.selectedUnit, unit.pages.count > 1, let context {
            Button("Present all variants") { DesignPresentMenu.presentVariants(unit, store: store, context: context) }
                .help("Step through the variants with ← →")
                .disabled(presentLock != nil)
        }
    }
}
