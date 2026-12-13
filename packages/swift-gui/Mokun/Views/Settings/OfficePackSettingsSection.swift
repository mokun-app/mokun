import SwiftUI

/// Settings → Chats & Attachments: the optional Office rendering pack.
struct OfficePackSettingsSection: View {
    @Environment(MokunAPIService.self) private var api
    @State private var model = OfficePackSettingsModel()

    var body: some View {
        settingsSection(
            String(localized: "Office rendering"),
            subtitle: String(localized: "Optional: LibreOffice for Word, Excel and PowerPoint previews and old .doc/.xls/.ppt files.")
        ) {
            if let status = model.status {
                let usesSystem = OfficePackSettingsModel.usesSystem(status)
                SettingsRow(
                    title: OfficePackSettingsModel.stateLine(status),
                    detail: usesSystem ? status.systemSoffice : String(localized: "Mokun already shows Office files with Quick Look. The pack adds a full renderer: every page and slide the way Office lays them out, and conversion of old binary formats. It downloads only when you ask, from the official LibreOffice site, checked against a pinned checksum.")
                ) {
                    if status.supported && !status.installing && !usesSystem {
                        if status.installed {
                            Button(role: .destructive) { model.remove(api) } label: {
                                Text("Remove").foregroundStyle(MokunTheme.danger)
                            }
                            .buttonStyle(MokunSecondaryButtonStyle())
                        } else {
                            Button("Install…") { model.confirmingInstall = true }
                                .buttonStyle(MokunSecondaryButtonStyle())
                        }
                    }
                }
                if status.installing {
                    ProgressView(value: Double(status.received ?? 0), total: Double(max(status.total ?? status.downloadBytes, 1)))
                        .tint(MokunTheme.accent)
                        .settingsCardRole(.note)
                } else if status.supported && !usesSystem {
                    settingsNote(OfficePackSettingsModel.costLine(status))
                }
            } else {
                MokunSpinner()
            }
            if let failure = model.failure {
                settingsNote(failure)
            }
        }
        .mokunAlert(
            "Install the Office rendering pack?",
            isPresented: $model.confirmingInstall,
            titleVisibility: .visible
        ) {
            Button("Download and install") { model.install(api) }
            Button("Cancel", role: .cancel) {}
        } message: {
            if let status = model.status {
                Text("LibreOffice \(status.version) — \(OfficePackSettingsModel.costLine(status)). It stays in Mokun's own folder and can be removed here at any time.")
            }
        }
        .task { model.load(api) }
        .onDisappear { model.cancelPendingWork() }
    }
}
