import AppKit
import UniformTypeIdentifiers

/// Help › Export Diagnostics… and Report a Problem…. The bundle holds technical facts only
/// (the runtime decides what; no chats, files, URLs or keys), so a tester may attach it to a
/// public issue after a look.
@MainActor
enum MokunDiagnosticsExport {
    static let newIssueURL = URL(string: "https://github.com/mokun-app/mokun/issues/new/choose")!

    static func export(api: MokunAPIService, appState: MokunAppState) {
        Task { @MainActor in
            do {
                let bundle = try await api.fetchDiagnosticsBundle()
                let panel = NSSavePanel()
                panel.allowedContentTypes = [.zip]
                panel.nameFieldStringValue = bundle.fileName
                guard panel.runModal() == .OK, let url = panel.url else { return }
                try bundle.data.write(to: url, options: .atomic)
                NSWorkspace.shared.activateFileViewerSelecting([url])
                appState.showToast(
                    String(localized: "Saved. Contains no chats or files. Have a look before you share it."),
                    isError: false
                )
            } catch {
                appState.showToast(
                    String(localized: "Diagnostics export failed: \(error.localizedDescription)"),
                    isError: true
                )
            }
        }
    }

    static func reportProblem() {
        NSWorkspace.shared.open(newIssueURL)
    }
}
