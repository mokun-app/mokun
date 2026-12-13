import SwiftUI

/// "Share" in the Canvas toolbar: the formats the runtime lists for the shown
/// page (`ChatPageRevisionStore.exports`) as the Design tab's Share rows under "Save as file", saved
/// where the user chooses. It waits, saying why, while the page is being
/// written or the runtime has not named the page yet.
struct ChatCanvasExportButton: View {
    /// The page on screen; nil when it has no ref in this chat's folders.
    let page: DesignActionTarget?
    /// The runtime's formats for the page; nil until its listing has named it.
    let formats: [DesignExportFormat]?
    /// Why the actions on the page wait (`DesignActionGate`).
    let lock: String?
    let device: String
    @Bindable var exporter: ChatCanvasExporter

    @Environment(MokunAPIService.self) private var apiService
    @State private var isOpen = false

    private var offered: [DesignExportFormat] { formats ?? [] }

    private var help: String {
        if let lock { return lock }
        if page == nil || offered.isEmpty { return String(localized: "No export formats for this page yet") }
        return MokunAction.designShare.text()
    }

    var body: some View {
        MokunToolbarButton(systemImage: MokunAction.designShare.symbol, help: .verbatim(help), isActive: isOpen) {
            isOpen.toggle()
        }
        .disabled(page == nil || offered.isEmpty)
        .popover(isPresented: $isOpen, arrowEdge: .bottom) {
            ComposerPopoverScaffold(title: MokunAction.designShare.text(), width: 300) {
                VStack(alignment: .leading, spacing: 2) {
                    DesignShareGroupHeader("Save as file")
                    DesignExportRows(
                        formats: offered,
                        recordingDuration: $exporter.recordingDuration,
                        isDisabled: exporter.isExporting || lock != nil,
                        lock: lock
                    ) { format in
                        isOpen = false
                        if let page { exporter.export(format, of: page, device: device, using: apiService) }
                    }
                }
            }
        }
    }
}
