// Views/Onboarding/OnboardingLocalColumn.swift
// Model step, the servers on this Mac: the hero card for the one that is ready to use, and the column
// with the rest and the row that adds any OpenAI-compatible server.

import SwiftUI

/// The logo of a discovered server: its own provider mark where the app has one, else a neutral one.
private struct LocalServerLogo: View {
    let server: DiscoveredLocalServer
    let size: CGFloat

    var body: some View {
        if let providerId = server.builtInProviderId {
            ProviderIconView(icon: ProviderIcon.resolve(providerId: providerId), size: size, isActive: true)
        } else {
            MokunSymbolImage(name: "server.rack", pointSize: size, weight: .medium)
                .foregroundStyle(MokunTheme.inkSecondary)
        }
    }
}

/// "Found on this Mac": the first server that is running with models, with the one primary button of the step.
struct OnboardingLocalHero: View {
    let model: OnboardingViewModel
    let server: DiscoveredLocalServer

    @Environment(MokunAPIService.self) private var apiService

    private var local: OnboardingLocalServersModel { model.localServers }

    var body: some View {
        let settings = apiService.cachedSettings
        let isLive = OnboardingFeatured.isInUse(server, settings: settings)
        HStack(spacing: 16) {
            OnboardingLogoTile(isHighlighted: true, size: MokunControlSize.heroButton + 8) {
                LocalServerLogo(server: server, size: MokunIconSize.display)
            }
            VStack(alignment: .leading, spacing: 2) {
                Text("Found on this Mac")
                    .font(MokunType.chrome(MokunType.caption, weight: .semibold))
                    .foregroundStyle(MokunTheme.accent)
                Text(server.name)
                    .font(MokunType.chrome(MokunType.heading, weight: .semibold))
                    .foregroundStyle(MokunTheme.ink)
                    .lineLimit(1)
                HStack(spacing: 6) {
                    MokunStatusDot(kind: .done, tint: MokunTheme.success)
                    Text(statusText)
                        .font(MokunType.chrome(MokunType.bodySmall))
                        .foregroundStyle(MokunTheme.inkSecondary)
                        .lineLimit(1)
                }
            }
            Spacer(minLength: 8)
            trailing(isLive: isLive, hasModel: settings?.hasSelectedProvider == true)
        }
        .padding(.horizontal, 20)
        .padding(.vertical, 16)
        .frame(maxWidth: .infinity)
        .onboardingPanel(highlighted: true)
        .mokunElevation(.raised)
        .accessibilityElement(children: .contain)
    }

    private var statusText: String {
        guard case .running(let count, let first, let context) = LocalServerRowState(server) else { return "" }
        return OnboardingFeatured.runningText(count: count, firstModel: first, context: context)
    }

    @ViewBuilder
    private func trailing(isLive: Bool, hasModel: Bool) -> some View {
        let use = { Task { await local.use(server, providers: model.providers, apiService: apiService) } }
        let label = ImportBusyLabel(
            title: String(localized: "Use \(server.name)", comment: "Local server: make it the model; the argument is its name"),
            isBusy: local.busyId == server.id
        )
        if isLive {
            OnboardingStatusChip(text: String(localized: "In use", comment: "Local server is the live provider"))
        } else if hasModel {
            // The footer button is the step's primary once a model is chosen.
            Button(action: { use() }) { label }
                .buttonStyle(MokunSecondaryButtonStyle(size: .large))
                .disabled(local.busyId != nil)
        } else {
            Button(action: { use() }) { label }
                .buttonStyle(MokunPrimaryButtonStyle(size: .large))
                .disabled(local.busyId != nil)
        }
    }
}

struct OnboardingLocalColumn: View {
    let model: OnboardingViewModel
    /// The server the hero card shows; the column lists the others.
    let heroId: String?
    /// What Mokun's own engine has to offer while a server leads.
    var ownEngineRow: LocalModelOffer?
    /// A card above the columns already shows something on this Mac.
    let hasCardAbove: Bool

    @Environment(MokunAPIService.self) private var apiService

    private var local: OnboardingLocalServersModel { model.localServers }

    private var rows: [DiscoveredLocalServer] {
        OnboardingFeatured.local(local.servers).filter { $0.id != heroId }
    }

    /// Not while LM Studio itself serves the same models.
    private var otherApps: [LocalLibrary.OtherApp]? {
        let isServed = local.servers.contains { server in
            guard server.builtInProviderId == "lmstudio", case .running = LocalServerRowState(server) else { return false }
            return true
        }
        return model.localModels.library?.otherApps.filter { !(isServed && $0.source == .lmstudio) }
    }

    private func ownEngineDetail(_ offer: LocalModelOffer) -> String? {
        switch offer {
        case .looking, .unreachable, .none, .downloading: nil
        case .suggested: String(localized: "No other app needed", comment: "Onboarding: Mokun runs models itself")
        case .installed(let model, _): model.name
        }
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            Text(hasCardAbove ? String(localized: "Also on this Mac") : String(localized: "On this Mac"))
                .font(MokunType.chrome(MokunType.caption, weight: .semibold))
                .foregroundStyle(MokunTheme.inkSecondary)
            VStack(spacing: 0) {
                if !local.hasResult {
                    lookingRow
                    MokunDivider().padding(.horizontal, 16)
                }
                if let ownEngineRow, let detail = ownEngineDetail(ownEngineRow) {
                    OnboardingColumnRow(title: LocalEngineChoices.displayName, detail: detail) {
                        ProviderIconView(icon: ProviderIcon.resolve(providerId: LocalEngineChoices.providerId), size: MokunIconSize.prominent, isActive: true)
                    } trailing: {
                        OnboardingRowButton(title: String(localized: "Set up…")) { model.prefersOwnEngine = true }
                    }
                    MokunDivider().padding(.horizontal, 16)
                }
                if let apps = otherApps, !apps.isEmpty {
                    OnboardingOtherAppsRow(local: model.localModels, providers: model.providers, apps: apps)
                    MokunDivider().padding(.horizontal, 16)
                }
                ForEach(rows) { server in
                    serverRow(server)
                    MokunDivider().padding(.horizontal, 16)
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
        let isLive = OnboardingFeatured.isInUse(server, settings: apiService.cachedSettings)
        return HStack(spacing: 12) {
            OnboardingLogoTile(isHighlighted: isLive) { LocalServerLogo(server: server, size: MokunIconSize.prominent) }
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
                    .lineLimit(1)
            }
        case .running(let count, let first, let context):
            HStack(spacing: 6) {
                MokunStatusDot(kind: .done, tint: MokunTheme.success)
                Text(OnboardingFeatured.runningText(count: count, firstModel: first, context: context))
                    .font(MokunType.chrome(MokunType.bodySmall))
                    .foregroundStyle(MokunTheme.inkSecondary)
                    .lineLimit(1)
            }
        }
    }

    @ViewBuilder
    private func trailing(_ server: DiscoveredLocalServer, state: LocalServerRowState, isLive: Bool) -> some View {
        switch state {
        case .running where isLive:
            OnboardingStatusChip(text: String(localized: "In use", comment: "Local server is the live provider"))
        case .running:
            OnboardingRowButton(title: String(localized: "Use"), isBusy: local.busyId == server.id) {
                Task { await local.use(server, providers: model.providers, apiService: apiService) }
            }
            .disabled(local.busyId != nil)
        case .needsModel:
            EmptyView()
        case .notRunning:
            HStack(spacing: 12) {
                if let url = installURL(server) {
                    Link(destination: url) {
                        HStack(spacing: 4) {
                            Text("Install")
                            MokunSymbolImage(name: "arrow.up.right", pointSize: MokunIconSize.chevron, weight: .semibold)
                        }
                        .font(MokunType.chrome(MokunType.bodySmall, weight: .semibold))
                        .foregroundStyle(MokunTheme.accent)
                        .fixedSize()
                    }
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

    // MARK: - Any OpenAI-compatible server

    private var customServerRow: some View {
        OnboardingColumnRow(
            title: String(localized: "OpenAI-compatible server"),
            detail: String(localized: "Local, on your network or hosted")
        ) {
            MokunSymbolImage(name: "plus", pointSize: MokunIconSize.toolbar, weight: .medium)
                .foregroundStyle(MokunTheme.inkSecondary)
        } trailing: {
            OnboardingRowButton(title: String(localized: "Add")) { model.keyRequest = .customServer }
                .disabled(model.link != .ready)
        }
    }
}
