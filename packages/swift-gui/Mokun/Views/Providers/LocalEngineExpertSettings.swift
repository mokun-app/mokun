// Views/Providers/LocalEngineExpertSettings.swift
// Settings › Providers › Mokun › Expert settings: an engine file of the user's own.

import AppKit
import SwiftUI

struct LocalEngineExpertSettings: View {
    let vm: ProvidersViewModel
    let local: LocalModelsViewModel

    @Environment(MokunAPIService.self) private var apiService
    @State private var isExpanded = false

    var body: some View {
        InspectorDisclosure(title: String(localized: "Expert settings"), isExpanded: $isExpanded) {
            SettingsCard {
                SettingsRow(title: String(localized: "Engine", comment: "The program that runs local models"), detail: detail) {
                    HStack(spacing: 8) {
                        if local.library?.engine != nil {
                            MokunToolbarButton(systemImage: "arrow.uturn.backward", help: "Use Mokun's own engine again") { set(nil) }
                        }
                        Button("Choose file…", action: choose).buttonStyle(MokunSecondaryButtonStyle(size: .compact))
                    }
                }
            }
        }
        // A file that is gone stops every local model, so it does not hide.
        .onAppear { if local.library?.engine?.found == false { isExpanded = true } }
    }

    private var detail: String {
        guard let engine = local.library?.engine else { return String(localized: "The one that comes with Mokun") }
        return engine.found ? engine.path : String(localized: "\(engine.path) is not there anymore.", comment: "The argument is the path of a file")
    }

    private func choose() {
        let panel = NSOpenPanel()
        panel.canChooseFiles = true
        panel.canChooseDirectories = false
        panel.allowsMultipleSelection = false
        panel.message = String(localized: "Choose a llama-server program. Mokun starts it for every local model.")
        panel.prompt = String(localized: "Choose")
        if panel.runModal() == .OK { set(panel.url) }
    }

    private func set(_ url: URL?) {
        Task {
            await vm.setLocalEngineFile(url, apiService: apiService)
            local.load(apiService)
        }
    }
}
