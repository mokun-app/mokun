import SwiftUI
import AppKit
import UniformTypeIdentifiers

extension SettingsView {
    // MARK: - Backup

    @ViewBuilder
    var backupSection: some View {
        settingsSection(
            String(localized: "Local backup"),
            subtitle: String(localized: "Saves all chats, projects, memories and settings of this Mac into one file.")
        ) {
            Toggle("Include app logs", isOn: $viewModel.backupIncludeLogs)
            Toggle("Include debug traces", isOn: $viewModel.backupIncludeTraces)
            Toggle("Include language server data", isOn: $viewModel.backupIncludeLsp)
            SettingsToggleRow(
                title: SettingsRowLabel.protectBackup.title,
                detail: viewModel.backupEncrypt
                    ? String(localized: "Encrypts the file and keeps chats exactly as stored. The password cannot be recovered, and without it the backup cannot be opened.")
                    : String(localized: "The file is not encrypted. Text in chats that looks like a key or token is replaced with a placeholder, so restored chats can differ."),
                isOn: $viewModel.backupEncrypt
            )
            if viewModel.backupEncrypt {
                settingsTextFieldRow(
                    String(localized: "Backup password"),
                    text: $viewModel.backupPassword,
                    placeholder: String(localized: "Backup password"),
                    isSecret: true
                )
                settingsTextFieldRow(
                    String(localized: "Repeat password"),
                    detail: viewModel.backupPassword.isEmpty ? nil : viewModel.backupPasswordProblem,
                    text: $viewModel.backupPasswordRepeat,
                    placeholder: String(localized: "Repeat password"),
                    isSecret: true
                )
            }
            SettingsRow(
                title: SettingsRowLabel.backUpAndRestore.title,
                detail: String(localized: "Included: chats, attachments, memories, settings and the workplans of your projects. Not included: API keys, checkpoints (too large) and the knowledge index (rebuilt on demand).")
            ) {
                HStack(spacing: 8) {
                    Button {
                        presentBackupExport()
                    } label: {
                        if viewModel.backupExporting {
                            MokunSpinner()
                        } else {
                            Text("Export Mokun data…")
                        }
                    }
                    .buttonStyle(MokunSecondaryButtonStyle())
                    .disabled(viewModel.backupExporting || viewModel.backupImporting || viewModel.backupPasswordProblem != nil)

                    Button {
                        presentBackupImport(mode: "merge")
                    } label: {
                        if viewModel.backupImporting {
                            MokunSpinner()
                        } else {
                            Text("Import (merge)…")
                        }
                    }
                    .buttonStyle(MokunSecondaryButtonStyle())
                    .disabled(viewModel.backupExporting || viewModel.backupImporting)
                }
            }
        }
    }

    var projectIndexSection: some View {
        settingsSection(String(localized: "Project index")) {
            SettingsRow(
                title: SettingsRowLabel.rebuildIndex.title,
                detail: String(localized: "Only needed if projects are missing from the list — rebuilds it from the project folders on disk.")
            ) {
                Button {
                    runRebuildIndex()
                } label: {
                    if viewModel.indexRebuilding {
                        MokunSpinner()
                    } else {
                        Text("Rebuild index")
                    }
                }
                .buttonStyle(MokunSecondaryButtonStyle())
                .disabled(viewModel.indexRebuilding)
                .help("Scan the Projects folder and rebuild index.json from manifests on disk")
            }
        }
    }

    /// Backup's destructive half: restoring over the local data.
    var backupDangerZone: some View {
        settingsDangerZone {
            SettingsRow(
                title: SettingsRowLabel.importAndReplace.title,
                detail: String(localized: "Overwrites matching chats and replaces memories. All or nothing: if anything fails, your data stays as it was. Extra local chats are kept.")
            ) {
                Button("Import (replace)…") { showBackupReplaceConfirm = true }
                    .buttonStyle(MokunDangerButtonStyle())
                    .disabled(viewModel.backupExporting || viewModel.backupImporting)
                    .help("Overwrites matching chats and replaces the memories. If anything fails, nothing changes.")
            }
        }
    }

    func presentBackupExport() {
        let panel = NSSavePanel()
        panel.title = String(localized: "Export Mokun data")
        panel.allowedContentTypes = [.zip]
        let stamp = Date().formatted(.iso8601.year().month().day())
        panel.nameFieldStringValue = "mokun-backup-\(stamp).zip"
        panel.begin { response in
            guard response == .OK, let url = panel.url else { return }
            Task {
                await viewModel.exportMokunBackup(to: url, apiService: apiService, appState: appState)
            }
        }
    }

    func presentBackupImport(mode: String) {
        let panel = NSOpenPanel()
        panel.title = String(localized: "Import Mokun data")
        panel.allowedContentTypes = [.zip]
        panel.allowsMultipleSelection = false
        panel.begin { response in
            guard response == .OK, let url = panel.url else { return }
            Task {
                await viewModel.importMokunBackup(
                    from: url,
                    mode: mode,
                    apiService: apiService,
                    appState: appState,
                    afterRestore: { await chatProjects.refresh() }
                )
            }
        }
    }

    func runRebuildIndex() {
        viewModel.runRebuildIndex(appState: appState) {
            try await chatProjects.rebuildIndex()
        }
    }
}
