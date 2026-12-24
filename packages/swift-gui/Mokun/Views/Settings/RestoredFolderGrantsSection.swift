// Views/Settings/RestoredFolderGrantsSection.swift
// Settings › Backup: folder access a restore brought back and that is still off. The
// section exists only while something waits.

import SwiftUI

struct RestoredFolderGrantsSection: View {
    let model: RestoredFolderGrantsModel
    let afterAllow: @MainActor () async -> Void

    @Environment(MokunAPIService.self) private var apiService

    var body: some View {
        if !model.grants.isEmpty {
            settingsSection(
                String(localized: "Folders from the backup"),
                subtitle: String(localized: "Off until you allow them on this Mac.")
            ) {
                // One group has its own "Allow all"; a second button would repeat it.
                if model.groups.count > 1 {
                    allowButton(String(localized: "Allow all"), ids: model.grants.map(\.id))
                }
            } content: {
                ForEach(model.groups) { group in
                    groupRows(group)
                }
                if let failure = model.failure {
                    MokunNoticeCard(tone: .danger) { MokunNoticeText(failure) }
                }
            }
        }
    }

    @ViewBuilder
    private func groupRows(_ group: RestoredGrantGroup) -> some View {
        SettingsRow(title: group.title, detail: group.kindText) {
            if group.grants.count > 1 {
                allowButton(String(localized: "Allow all"), ids: group.grants.map(\.id))
            }
        }
        ForEach(group.grants) { grant in
            SettingsRow(title: grant.folderText(home: NSHomeDirectory()), detail: grant.accessText) {
                HStack(spacing: 8) {
                    Button("Don't allow") { Task { await model.drop(ids: [grant.id], port: apiService) } }
                        .buttonStyle(MokunSecondaryButtonStyle(size: .compact))
                        .disabled(model.isWorking)
                    allowButton(String(localized: "Allow"), ids: [grant.id])
                }
            }
            .padding(.leading, SettingsMetrics.rowInset)
            if let error = model.errors[grant.id] {
                MokunNoticeCard(tone: .danger) { MokunNoticeText(error) }
                    .settingsCardRole(.note)
            }
        }
    }

    private func allowButton(_ title: String, ids: [String]) -> some View {
        Button(title) {
            Task { await model.allow(ids: ids, port: apiService, afterAllow: afterAllow) }
        }
        .buttonStyle(MokunSecondaryButtonStyle(size: .compact))
        .disabled(model.isWorking)
    }
}
