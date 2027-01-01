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

extension ModeSwitchCoordinator {
    /// File > Open Folder… and the sidebar's "Open folder…": choose a folder, then open it
    /// as the code workspace.
    @MainActor
    static func chooseAndLaunchCodeWorkspace(
        appState: MokunAppState,
        runtimeManager: RuntimeManager,
        recentProjects: RecentProjectsStore
    ) {
        guard let url = MokunFolderPicker.choose(
            message: String(localized: "Choose a project folder"),
            prompt: String(localized: "Open", comment: "Open panel confirm button")
        ) else { return }
        launchCodeWorkspace(url, appState: appState, runtimeManager: runtimeManager, recentProjects: recentProjects)
    }
}
