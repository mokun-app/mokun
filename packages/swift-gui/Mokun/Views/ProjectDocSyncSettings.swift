import SwiftUI

/// Library docs of a code project: the switch, and behind it the libraries Mokun found with what it fetched for them.
struct ProjectDocSyncSettings: View {
    let model: SettingsViewModel

    @Environment(MokunAPIService.self) private var apiService
    @State private var status: MokunAPIService.DocSyncStatus?
    @State private var loadError: String?
    @State private var pollTask: Task<Void, Never>?
    @State private var showsLibraries = false

    var body: some View {
        settingsSection(CustomizePane.docsync.title) {
            SettingsMarkedToggleRow(
                title: String(localized: "Fetch docs for this project's stack"),
                info: String(localized: "Mokun detects the libraries and versions this project uses and downloads their documentation, so the agent looks things up in the right docs instead of guessing from memory."),
                isOn: model.binding(\.docSyncEnabled, apiService: apiService)
            )
            SettingsDisclosureRow(
                title: String(localized: "Libraries in this project"),
                value: status.flatMap { $0.detected.isEmpty ? nil : $0.detected.count.formatted() },
                isExpanded: $showsLibraries
            ) {
                if let status {
                    libraries(status)
                    syncRow(status)
                } else if let loadError {
                    settingsNote(loadError)
                } else {
                    MokunSpinner()
                }
            }
        }
        .task { await refresh() }
        // Turning the switch on starts a sync.
        .onChange(of: model.settings?.docSyncEnabled) { _, _ in schedulePoll() }
        .onDisappear { pollTask?.cancel() }
    }

    private func syncRow(_ status: MokunAPIService.DocSyncStatus) -> some View {
        HStack(spacing: 8) {
            Button {
                Task { await syncNow() }
            } label: {
                Label("Sync now", systemImage: "arrow.clockwise")
            }
            .buttonStyle(MokunSecondaryButtonStyle(size: .compact))
            .disabled(!status.enabled || status.isBusy)
            if status.isBusy {
                MokunSpinner()
                Text(status.state == "detecting" ? String(localized: "Looking for libraries…") : String(localized: "Fetching docs…"))
                    .font(MokunType.chrome(MokunType.bodySmall))
                    .foregroundStyle(MokunTheme.inkSecondary)
            }
        }
    }

    @ViewBuilder
    private func libraries(_ status: MokunAPIService.DocSyncStatus) -> some View {
        if let error = status.errorMessage, !error.isEmpty {
            Label(error, systemImage: "exclamationmark.triangle.fill")
                .font(MokunType.chrome(MokunType.body))
                .foregroundStyle(MokunTheme.danger)
        }
        if status.detected.isEmpty {
            settingsNote(
                status.isBusy
                    ? String(localized: "Checking the project's manifest files…")
                    : String(localized: "No known libraries found yet. DocSync reads files like package.json, requirements.txt or Cargo.toml.")
            )
        } else {
            ForEach(status.detected, id: \.self) { library in
                libraryRow(library, synced: syncedPages(for: library, in: status), enabled: status.enabled)
            }
            if !status.enabled {
                settingsNote(String(localized: "Turn on DocSync above to fetch documentation for these libraries."))
            }
        }
    }

    private func libraryRow(
        _ library: MokunAPIService.DocSyncStatus.Library,
        synced pages: Int?,
        enabled: Bool
    ) -> some View {
        HStack(spacing: 12) {
            Image(systemName: pages != nil ? "checkmark.circle.fill" : "circle.dashed")
                .font(MokunType.glyph(MokunIconSize.toolbar))
                .foregroundStyle(pages != nil ? MokunTheme.success : MokunTheme.inkMuted)
                .accessibilityLabel(pages != nil ? MokunStatusKind.done.label : MokunStatusKind.pending.label)
            Text(library.tech)
                .font(MokunType.chrome(MokunType.body))
                .foregroundStyle(MokunTheme.ink)
            if !library.version.isEmpty {
                Text(library.version)
                    .font(MokunType.chrome(MokunType.body).monospacedDigit())
                    .foregroundStyle(MokunTheme.inkSecondary)
            }
            Spacer()
            Text(pages.map { String(localized: "\($0) doc pages") } ?? (enabled ? String(localized: "Not fetched yet") : "—"))
                .font(MokunType.chrome(MokunType.body))
                .foregroundStyle(MokunTheme.inkSecondary)
        }
    }

    private func syncedPages(
        for library: MokunAPIService.DocSyncStatus.Library,
        in status: MokunAPIService.DocSyncStatus
    ) -> Int? {
        status.synced.first { $0.tech == library.tech }?.pages
    }

    // MARK: - Actions

    private func refresh() async {
        do {
            let next = try await apiService.getDocSyncStatus()
            guard !Task.isCancelled else { return }
            status = next
            loadError = nil
            if next.isBusy { schedulePoll() }
        } catch {
            guard !Task.isCancelled else { return }
            loadError = String(localized: "DocSync status is not available — connect to the Mokun runtime.")
        }
    }

    private func syncNow() async {
        do {
            _ = try await apiService.syncDocSync()
            status?.errorMessage = nil
            status?.state = "detecting"
            schedulePoll()
        } catch {
            status?.errorMessage = error.localizedDescription
        }
    }

    /// Detection and fetching run in the background; poll until they settle.
    private func schedulePoll() {
        pollTask?.cancel()
        pollTask = Task {
            try? await Task.sleep(for: .milliseconds(1500))
            guard !Task.isCancelled else { return }
            await refresh()
        }
    }
}
