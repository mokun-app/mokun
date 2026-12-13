// DocSyncView.swift
// Libraries detected in the project and the documentation DocSync fetched for
// them. The on/off switch sits above this view (project group › DocSync).

import SwiftUI

struct DocSyncView: View {
    @Environment(MokunAPIService.self) private var apiService
    @State private var status: MokunAPIService.DocSyncStatus?
    @State private var loadError: String?
    @State private var pollTask: Task<Void, Never>?

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 8) {
                header
                if let status {
                    libraries(status)
                } else if let loadError {
                    settingsNote(loadError)
                } else {
                    MokunSpinner()
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(.horizontal, ShellModalMetrics.contentInset)
            .padding(.top, 4)
            .padding(.bottom, 28)
        }
        .task { await refresh() }
        // The switch above saves through Settings; turning it on starts a sync.
        .onChange(of: apiService.cachedSettings?.docSyncEnabled) { _, _ in
            schedulePoll()
        }
        .onDisappear { pollTask?.cancel() }
    }

    private var header: some View {
        SettingsSectionHeader(title: String(localized: "Libraries in this project")) {
            if let status, status.isBusy {
                MokunSpinner()
                Text(status.state == "detecting" ? String(localized: "Looking for libraries…") : String(localized: "Fetching docs…"))
                    .font(MokunType.chrome(MokunType.body))
                    .foregroundStyle(MokunTheme.inkSecondary)
            }
            Button {
                Task { await syncNow() }
            } label: {
                Label("Sync now", systemImage: "arrow.clockwise")
            }
            .buttonStyle(MokunSecondaryButtonStyle(size: .medium))
            .disabled(status?.enabled != true || status?.isBusy == true)
        }
    }

    @ViewBuilder
    private func libraries(_ status: MokunAPIService.DocSyncStatus) -> some View {
        if let error = status.errorMessage, !error.isEmpty {
            Label(error, systemImage: "exclamationmark.triangle.fill")
                .font(MokunTheme.chromeFont(MokunType.body))
                .foregroundStyle(MokunTheme.danger)
        }
        if status.detected.isEmpty {
            settingsNote(
                status.isBusy
                    ? String(localized: "Checking the project's manifest files…")
                    : String(localized: "No known libraries found yet. DocSync reads files like package.json, requirements.txt or Cargo.toml.")
            )
        } else {
            VStack(spacing: 0) {
                ForEach(Array(status.detected.enumerated()), id: \.element) { index, library in
                    if index > 0 {
                        MokunDivider(strength: .hairline)
                    }
                    libraryRow(library, synced: syncedPages(for: library, in: status), enabled: status.enabled)
                }
            }
            .background(
                RoundedRectangle(cornerRadius: MokunRadius.card, style: .continuous)
                    .fill(MokunTheme.panelBackground)
                    .overlay(
                        RoundedRectangle(cornerRadius: MokunRadius.card, style: .continuous)
                            .stroke(MokunTheme.borderSoft.opacity(MokunOpacity.strong), lineWidth: 1)
                    )
            )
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
                .font(MokunTheme.chromeFont(MokunType.sectionTitle, weight: .medium))
                .foregroundStyle(MokunTheme.ink)
            if !library.version.isEmpty {
                Text(library.version)
                    .font(MokunTheme.chromeFont(MokunType.body).monospacedDigit())
                    .foregroundStyle(MokunTheme.inkSecondary)
            }
            Spacer()
            Text(pages.map { String(localized: "\($0) doc pages") } ?? (enabled ? String(localized: "Not fetched yet") : "—"))
                .font(MokunTheme.chromeFont(MokunType.body))
                .foregroundStyle(MokunTheme.inkSecondary)
        }
        .padding(.horizontal, 14)
        .padding(.vertical, 12)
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
