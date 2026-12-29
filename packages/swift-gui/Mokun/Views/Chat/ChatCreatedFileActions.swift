import AppKit
import Foundation

/// What a created-file card does with the file on disk.
enum ChatCreatedFileActions {
    @MainActor
    static func download(_ file: ChatCreatedFile, appState: MokunAppState) {
        let isDirectory = (try? file.url.resourceValues(forKeys: [.isDirectoryKey]))?.isDirectory ?? false
        let panel = NSSavePanel()
        panel.nameFieldStringValue = isDirectory ? file.url.lastPathComponent : file.displayName
        panel.canCreateDirectories = true
        panel.title = String(localized: "Save \(file.displayName)")
        guard panel.runModal() == .OK, let destination = panel.url else { return }
        do {
            if FileManager.default.fileExists(atPath: destination.path) {
                try FileManager.default.removeItem(at: destination)
            }
            try FileManager.default.copyItem(at: file.url, to: destination)
            appState.showToast(String(localized: "Saved “\(destination.lastPathComponent)”"), isError: false)
        } catch {
            appState.showToast(String(localized: "Couldn't save — \(error.localizedDescription)"), isError: true)
        }
    }

    /// Open with the macOS default app (browser for HTML, Preview for images, etc.)
    /// and reveal the file in the chat inspector.
    @MainActor
    static func openWithDefaultApp(
        _ file: ChatCreatedFile,
        appState: MokunAppState,
        revealInInspector: () -> Void
    ) {
        revealInInspector()
        if !NSWorkspace.shared.open(file.url) {
            appState.showToast(String(localized: "Couldn't open \(file.displayName)"), isError: true)
        }
    }
}
