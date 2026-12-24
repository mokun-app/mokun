// Views/Providers/LocalModelFoldersSection.swift
// Settings › Providers › Mokun: the folders Mokun finds models in, and which of them new ones go to.

import AppKit
import SwiftUI

struct LocalModelFoldersSection: View {
    let vm: ProvidersViewModel
    let local: LocalModelsViewModel

    @Environment(MokunAPIService.self) private var apiService

    var body: some View {
        if let library = local.library {
            settingsSection(String(localized: "Model folders")) {
                Button("Add folder…") { LocalModelsFolder.choose(for: .search, local: local, providers: vm, apiService: apiService) }
                    .buttonStyle(MokunSecondaryButtonStyle(size: .compact))
                    .disabled(local.busyId != nil)
            } content: {
                ForEach(library.folders) { row($0) }
                if !library.otherApps.isEmpty {
                    SettingsToggleRow(
                        title: LocalModelText.alsoUse(library.otherApps),
                        detail: LocalModelText.noSecondCopy(library.otherApps),
                        isOn: Binding(get: { vm.settings?.localEngine?.useOtherAppsModels == true }, set: { useOtherApps($0) })
                    )
                }
                settingsNote(String(localized: "Put a model file (GGUF) into one of these folders and it appears under Models."))
            }
        }
    }

    private func row(_ folder: LocalLibrary.Folder) -> some View {
        SettingsRow(title: LocalModelText.name(folder), detail: facts(folder)) {
            MokunToolbarMenu(help: "More") {
                if !folder.downloads {
                    Button { use(folder, as: .downloads) } label: { Label("Put new models here", systemImage: "arrow.down.to.line") }
                        .disabled(!folder.connected)
                }
                Button { reveal(folder) } label: { Label("Reveal in Finder", systemImage: "folder") }
                    .disabled(!folder.connected)
                if !folder.standard {
                    Button { use(folder, as: .none) } label: { Label("Remove from list", systemImage: "minus.circle") }
                }
            }
            .accessibilityLabel(Text("More for \(LocalModelText.name(folder))", comment: "Menu of a local model"))
            .disabled(local.busyId != nil)
        }
        .help(folder.path)
    }

    /// Where new models go stands in words before the facts: a mark beside the name would squeeze it.
    private func facts(_ folder: LocalLibrary.Folder) -> String {
        let facts = LocalModelText.facts(folder)
        return folder.downloads ? "\(String(localized: "New models go here", comment: "Mark on the folder downloads go to")) · \(facts)" : facts
    }

    private func use(_ folder: LocalLibrary.Folder, as use: LocalModelFolderUse) {
        LocalModelsFolder.set(folder.path, as: use, local: local, providers: vm, apiService: apiService)
    }

    /// Mokun makes its own folder with the first download; until then there is nothing to show.
    private func reveal(_ folder: LocalLibrary.Folder) {
        let url = URL(fileURLWithPath: folder.path, isDirectory: true)
        try? FileManager.default.createDirectory(at: url, withIntermediateDirectories: true)
        NSWorkspace.shared.open(url)
    }

    private func useOtherApps(_ on: Bool) {
        Task {
            await vm.setUsesOtherAppsModels(on, apiService: apiService)
            local.load(apiService)
        }
    }
}
