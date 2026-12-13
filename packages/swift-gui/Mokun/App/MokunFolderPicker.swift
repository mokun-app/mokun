// App/MokunFolderPicker.swift
// The modal "choose one folder" open panel every folder choice shares.

import AppKit

enum MokunFolderPicker {
    /// The folder the user chose, nil when they cancelled.
    @MainActor
    static func choose(
        message: String? = nil,
        prompt: String = String(localized: "Choose"),
        canCreateDirectories: Bool = false
    ) -> URL? {
        let panel = NSOpenPanel()
        panel.canChooseDirectories = true
        panel.canChooseFiles = false
        panel.allowsMultipleSelection = false
        panel.canCreateDirectories = canCreateDirectories
        if let message { panel.message = message }
        panel.prompt = prompt
        return panel.runModal() == .OK ? panel.url : nil
    }
}
