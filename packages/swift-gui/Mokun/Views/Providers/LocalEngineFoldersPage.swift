// Views/Providers/LocalEngineFoldersPage.swift
// "Folders and engine" of Mokun's own models: where the files are kept and which program runs them.

import AppKit
import SwiftUI

/// The way in, with what is worth knowing without opening it.
struct LocalEngineFoldersRow: View {
    let library: LocalLibrary
    let onOpen: () -> Void

    var body: some View {
        Button(action: onOpen) {
            HStack(spacing: 12) {
                MokunSymbolImage(name: "folder", pointSize: MokunIconSize.control, weight: .medium)
                    .foregroundStyle(MokunTheme.inkSecondary)
                    .accessibilityHidden(true)
                SettingsRowText(title: String(localized: "Folders and engine"), detail: LocalModelText.whereKept(library))
                Spacer(minLength: 8)
                MokunSymbolImage(name: "chevron.right", pointSize: MokunIconSize.tiny, weight: .semibold)
                    .foregroundStyle(MokunTheme.inkMuted)
                    .accessibilityHidden(true)
            }
            .frame(minHeight: MokunControlSize.row)
            .contentShape(Rectangle())
        }
        .buttonStyle(.mokunFocusablePlain)
    }
}

struct LocalEngineFoldersPage: View {
    let vm: ProvidersViewModel
    let local: LocalModelsViewModel
    let onBack: () -> Void

    @Environment(MokunAPIService.self) private var apiService

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: SettingsMetrics.sectionSpacing) {
                VStack(alignment: .leading, spacing: 8) {
                    MokunToolbarLabelButton(title: .verbatim("Mokun"), systemImage: "chevron.left", help: "Back to all models", action: onBack)
                        // Its glyph, not its hover shape, stands on the page's edge.
                        .padding(.leading, -8)
                    Text("Folders and engine").mokunText(.heading).foregroundStyle(MokunTheme.ink).accessibilityAddTraits(.isHeader)
                }
                LocalModelFoldersSection(vm: vm, local: local)
                HubAccountSection(local: local)
                engine
                if let message = local.errorMessage {
                    Text(message).font(MokunType.chrome(MokunType.bodySmall)).foregroundStyle(MokunTheme.danger)
                }
            }
            .frame(maxWidth: SettingsMetrics.pageMaxWidth, alignment: .leading)
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(.horizontal, ShellModalMetrics.contentInset)
            .padding(.top, 8)
            .padding(.bottom, 40)
        }
        .accessibilityElement(children: .contain)
    }

    private var engine: some View {
        settingsSection(String(localized: "Engine", comment: "The program that runs local models")) {
            SettingsRow(title: engineTitle, detail: engineDetail) {
                HStack(spacing: 8) {
                    if local.library?.engine != nil {
                        MokunToolbarButton(systemImage: "arrow.uturn.backward", help: "Use Mokun's own engine again") { set(nil) }
                    }
                    Button("Choose file…", action: choose).buttonStyle(MokunSecondaryButtonStyle(size: .compact))
                }
            }
            if let bytes = local.library?.savedBytes, bytes > 0 {
                SettingsRow(
                    title: String(localized: "Saved for a quick start", comment: "What local models have already read, kept on disk"),
                    detail: String(localized: "\(LocalModelText.disk(bytes)). Without it, the first answer after a start takes longer.", comment: "The argument is a size on disk")
                ) {
                    Button("Delete") { Task { await local.clearSaved(apiService) } }
                        .buttonStyle(MokunSecondaryButtonStyle(size: .compact))
                        .disabled(local.busyId != nil)
                }
            }
        }
    }

    private var engineTitle: String {
        guard let engine = local.library?.engine else { return String(localized: "Comes with Mokun", comment: "The program that runs local models") }
        return URL(fileURLWithPath: engine.path).lastPathComponent
    }

    private var engineDetail: String {
        guard let engine = local.library?.engine else {
            return String(localized: "You can choose another llama-server program.", comment: "llama-server is the file name of a program")
        }
        return engine.found ? engine.path : LocalModelText.missing(engine)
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
