// Views/Onboarding/OnboardingLocalColumn.swift
// Model step, left half: the model servers the runtime found on this Mac with
// their live status, and the row that adds any OpenAI-compatible server.

import SwiftUI

struct OnboardingLocalColumn: View {
    let model: OnboardingViewModel

    @Environment(MokunAPIService.self) private var apiService

    private var local: OnboardingLocalServersModel { model.localServers }
    private var settings: AppSettings? { apiService.cachedSettings }

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            Text("On this Mac")
                .font(MokunType.chrome(MokunType.label, weight: .semibold))
                .foregroundStyle(MokunTheme.inkSecondary)
            VStack(spacing: 0) {
                if !local.hasResult {
                    lookingRow
                    Divider().overlay(MokunTheme.borderSoft).padding(.horizontal, 16)
                }
                ForEach(OnboardingFeatured.local(local.servers)) { server in
                    serverRow(server)
                    Divider().overlay(MokunTheme.borderSoft).padding(.horizontal, 16)
                }
                customServerRow
            }
            .onboardingPanel()
            if let message = local.errorMessage {
                Text(message)
                    .font(MokunType.chrome(MokunType.bodySmall))
                    .foregroundStyle(MokunTheme.danger)
            }
        }
    }

    private var lookingRow: some View {
        HStack(spacing: 10) {
            MokunSpinner()
            Text("Looking for model servers…")
                .font(MokunType.chrome(MokunType.bodySmall))
                .foregroundStyle(MokunTheme.inkMuted)
            Spacer()
        }
        .padding(.horizontal, 16)
        .padding(.vertical, 12)
    }

    // MARK: - Rows

    private func serverRow(_ server: DiscoveredLocalServer) -> some View {
        let state = LocalServerRowState(server)
        let isLive = isInUse(server)
        return HStack(spacing: 12) {
            OnboardingLogoTile(isHighlighted: isLive) { logo(server) }
            VStack(alignment: .leading, spacing: 2) {
                Text(server.name)
                    .font(MokunType.chrome(MokunType.sectionTitle, weight: .semibold))
                    .foregroundStyle(MokunTheme.ink)
                    .lineLimit(1)
                statusLine(server, state: state)
            }
            Spacer(minLength: 8)
            trailing(server, state: state, isLive: isLive)
        }
        .padding(.horizontal, 16)
        .padding(.vertical, 12)
        .accessibilityElement(children: .contain)
    }

    /// The server's own provider mark where the app has one, else a neutral one.
    @ViewBuilder
    private func logo(_ server: DiscoveredLocalServer) -> some View {
        if let providerId = server.builtInProviderId {
            ProviderIconView(icon: ProviderIcon.resolve(providerId: providerId), size: MokunIconSize.prominent, isActive: true)
        } else {
            neutralMark(systemName: "server.rack")
        }
    }

    private func neutralMark(systemName: String) -> some View {
        MokunSymbolImage(name: systemName, pointSize: MokunIconSize.toolbar, weight: .medium)
            .foregroundStyle(MokunTheme.inkSecondary)
    }

    @ViewBuilder
    private func statusLine(_ server: DiscoveredLocalServer, state: LocalServerRowState) -> some View {
        switch state {
        case .notRunning:
            Text("Not running")
                .font(MokunType.chrome(MokunType.bodySmall))
                .foregroundStyle(MokunTheme.inkMuted)
        case .needsModel:
            HStack(spacing: 6) {
                MokunStatusDot(kind: .warning, tint: MokunTheme.warning)
                Text("Running, load a model in \(server.name)", comment: "Local server answers but lists no model; the name is the server's")
                    .font(MokunType.chrome(MokunType.bodySmall))
                    .foregroundStyle(MokunTheme.inkSecondary)
                    .lineLimit(2)
            }
        case .running(let count, let first, let context):
            HStack(spacing: 6) {
                MokunStatusDot(kind: .done, tint: MokunTheme.success)
                Text(runningText(count: count, firstModel: first, context: context))
                    .font(MokunType.chrome(MokunType.bodySmall))
                    .foregroundStyle(MokunTheme.inkSecondary)
                    .lineLimit(2)
            }
        }
    }

    private func runningText(count: Int, firstModel: String?, context: Int?) -> String {
        var parts = [String(localized: "Running", comment: "Local model server status")]
        if count == 1, let firstModel {
            parts.append(firstModel)
        } else if count > 1 {
            parts.append(String(localized: "\(count) models", comment: "Local model server: number of models listed"))
        }
        if let context, context > 0 {
            parts.append(String(localized: "\(context / 1_000)k context", comment: "Local model server: context window in thousands of tokens"))
        }
        return parts.joined(separator: " · ")
    }

    @ViewBuilder
    private func trailing(_ server: DiscoveredLocalServer, state: LocalServerRowState, isLive: Bool) -> some View {
        switch state {
        case .running where isLive:
            OnboardingStatusChip(text: String(localized: "In use", comment: "Local server is the live provider"))
        case .running:
            Button { use(server) } label: {
                if local.busyId == server.id {
                    MokunSpinner()
                } else {
                    Text("Use")
                }
            }
            .buttonStyle(MokunPrimaryButtonStyle(size: .regular))
            .disabled(local.busyId != nil)
        case .needsModel:
            EmptyView()
        case .notRunning:
            HStack(spacing: 12) {
                if let url = installURL(server) {
                    Link("How to install", destination: url)
                        .font(MokunType.chrome(MokunType.bodySmall, weight: .semibold))
                        .foregroundStyle(MokunTheme.accent)
                }
                OnboardingRowButton(title: String(localized: "Check again"), isBusy: local.isRefreshing) {
                    Task { await local.refresh(apiService: apiService) }
                }
            }
        }
    }

    private func installURL(_ server: DiscoveredLocalServer) -> URL? {
        guard let providerId = server.builtInProviderId,
              let docs = apiService.cachedProviderCatalog.first(where: { $0.id == providerId })?.docsUrl else { return nil }
        return URL(string: docs)
    }

    /// The server is the live provider: the one it is configured as, or its built-in id.
    private func isInUse(_ server: DiscoveredLocalServer) -> Bool {
        guard let settings, settings.hasSelectedProvider else { return false }
        let providerId = server.configuredProviderId ?? server.builtInProviderId
            ?? LocalServerUsePlan.customProviderId(forBaseURL: server.baseUrl, in: settings)
        return providerId == settings.liveProviderId
    }

    // MARK: - Any OpenAI-compatible server

    private var customServerRow: some View {
        HStack(spacing: 12) {
            OnboardingLogoTile { neutralMark(systemName: "plus") }
            VStack(alignment: .leading, spacing: 2) {
                Text("OpenAI-compatible server")
                    .font(MokunType.chrome(MokunType.sectionTitle, weight: .semibold))
                    .foregroundStyle(MokunTheme.ink)
                Text("Any server with an OpenAI-compatible API — on this Mac, your network or hosted")
                    .font(MokunType.chrome(MokunType.bodySmall))
                    .foregroundStyle(MokunTheme.inkMuted)
                    .fixedSize(horizontal: false, vertical: true)
            }
            Spacer(minLength: 8)
            OnboardingRowButton(title: String(localized: "Add")) {
                model.keyRequest = .customServer
            }
            .disabled(model.link != .ready)
        }
        .padding(.horizontal, 16)
        .padding(.vertical, 12)
    }

    // MARK: - Actions

    private func use(_ server: DiscoveredLocalServer) {
        Task { await local.use(server, providers: model.providers, apiService: apiService) }
    }
}
