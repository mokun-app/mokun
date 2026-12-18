// Views/Onboarding/OnboardingConnectStep.swift
// Step 4: the apps Mokun may reach and the large tools it carries. Left, the runtime's connector catalog
// (Connect is the one-click add of Settings › Connectors; any other server is added from its config);
// right, the runtime's onboarding tool choices as switches. A switched-off tool is still fetched when a
// chat needs it.

import SwiftUI

struct OnboardingConnectStep: View {
    let model: OnboardingViewModel
    let retry: () -> Void

    @Environment(MokunAPIService.self) private var apiService
    @Environment(MokunAppState.self) private var appState
    @State private var query = ""

    private var connectors: MCPViewModel { model.connectors }

    private var visible: [McpConnectorCatalogEntry] {
        let needle = query.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !needle.isEmpty else { return connectors.remoteConnectors }
        return connectors.remoteConnectors.filter {
            $0.title.localizedCaseInsensitiveContains(needle)
                || $0.subtitle.localizedCaseInsensitiveContains(needle)
                || $0.vendor.localizedCaseInsensitiveContains(needle)
        }
    }

    var body: some View {
        VStack(alignment: .leading, spacing: OnboardingMetrics.blockGap) {
            OnboardingStepHeader(
                title: String(localized: "Connect your apps and tools"),
                subtitle: String(localized: "Mokun only gets what you approve in each app's own sign-in, and asks before it changes anything.")
            )
            OnboardingRuntimeNotice(link: model.link, retry: retry)
            HStack(alignment: .top, spacing: OnboardingMetrics.blockGap) {
                apps
                largeTools.frame(width: 300)
            }
            .frame(maxHeight: .infinity, alignment: .top)
            .disabled(model.link != .ready)
        }
        .onboardingContentArea()
        .task(id: model.link) {
            guard model.link == .ready else { return }
            connectors.load(apiService: apiService, appState: appState)
            model.activeTools.load(apiService)
        }
    }

    // MARK: - Apps

    @ViewBuilder
    private var apps: some View {
        @Bindable var connectors = connectors
        VStack(alignment: .leading, spacing: 10) {
            sectionLabel(String(localized: "Apps"))
            if connectors.showAddPanel {
                ScrollView(.vertical, showsIndicators: false) { customPanel }
            } else {
                SettingsSearchField(
                    prompt: connectors.remoteConnectors.isEmpty
                        ? String(localized: "Search connectors")
                        : String(localized: "Search \(connectors.remoteConnectors.count) connectors", comment: "Onboarding: connector search; the argument is the catalog size"),
                    text: $query
                )
                grid
                Button("+ Add a custom connector") {
                    connectors.addGlobal = true
                    connectors.showAddPanel = true
                }
                .buttonStyle(.plain)
                .font(MokunType.chrome(MokunType.bodySmall, weight: .medium))
                .foregroundStyle(MokunTheme.accent)
                .focusEffectDisabled()
            }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
    }

    private var grid: some View {
        ScrollView(.vertical, showsIndicators: true) {
            if visible.isEmpty {
                Text(connectors.catalog.isEmpty ? String(localized: "Loading connectors…") : String(localized: "No connector matches your search."))
                    .font(MokunType.chrome(MokunType.body))
                    .foregroundStyle(MokunTheme.inkMuted)
                    .frame(maxWidth: .infinity)
                    .padding(32)
            } else {
                LazyVGrid(columns: [GridItem(.flexible(), spacing: 10), GridItem(.flexible(), spacing: 10)], spacing: 10) {
                    ForEach(visible) { entry in tile(entry) }
                }
                .padding(.vertical, 2)
            }
        }
        .scrollClipDisabled()
    }

    private func tile(_ entry: McpConnectorCatalogEntry) -> some View {
        let isConnected = connectors.isConnectorInstalled(entry)
        let isConnecting = connectors.connectingId == entry.id
        return HStack(spacing: 8) {
            McpBrandIcon(svg: entry.iconSvg, fallbackSystemImage: entry.systemImage)
            VStack(alignment: .leading, spacing: 2) {
                Text(entry.title)
                    .font(MokunType.chrome(MokunType.body, weight: .semibold))
                    .foregroundStyle(MokunTheme.ink)
                    .lineLimit(1)
                Text(entry.subtitle)
                    .font(MokunType.chrome(MokunType.caption))
                    .foregroundStyle(MokunTheme.inkMuted)
                    .lineLimit(1)
            }
            Spacer(minLength: 4)
            if isConnected && !isConnecting {
                HStack(spacing: 4) {
                    MokunSymbolImage(name: "checkmark", pointSize: MokunIconSize.caption, weight: .bold)
                    Text("Connected")
                }
                .font(MokunType.chrome(MokunType.caption, weight: .semibold))
                .foregroundStyle(MokunTheme.success)
            } else {
                Button { connectors.connectConnector(entry, apiService: apiService, appState: appState) } label: {
                    ImportBusyLabel(title: String(localized: "Connect"), isBusy: isConnecting)
                }
                .buttonStyle(MokunSecondaryButtonStyle(size: .mini))
                .disabled(isConnecting)
            }
        }
        .padding(.horizontal, 10)
        .padding(.vertical, 8)
        .frame(maxWidth: .infinity)
        .onboardingPanel()
        .accessibilityElement(children: .combine)
    }

    /// A server outside the catalog is added from its config, saved for all chats like a catalog connector.
    @ViewBuilder
    private var customPanel: some View {
        @Bindable var connectors = connectors
        McpServerEditorPanel(
            title: String(localized: "Add custom connector"),
            subtitle: String(localized: "Paste a Claude Desktop, Cursor, VS Code, or native Mokun MCP JSON config."),
            primaryActionTitle: String(localized: "Add"),
            jsonText: $connectors.addJson,
            error: $connectors.addError,
            isAdding: $connectors.isAdding,
            saveGlobal: $connectors.addGlobal,
            showsScopeToggle: false,
            onTestConnection: { connectors.testConnection(apiService: apiService) },
            isTestingConnection: connectors.isProbing,
            probeSummary: connectors.probeSummary,
            onAdd: { connectors.addServer(apiService: apiService, appState: appState) },
            onDismiss: { connectors.dismissAddPanel() }
        )
    }

    // MARK: - Large tools

    private var largeTools: some View {
        VStack(alignment: .leading, spacing: 10) {
            sectionLabel(String(localized: "Large tools"))
            VStack(alignment: .leading, spacing: 8) {
                Text("Off makes every answer start sooner. A chat still fetches one the first time it needs it.")
                    .font(MokunType.chrome(MokunType.caption))
                    .foregroundStyle(MokunTheme.inkMuted)
                    .fixedSize(horizontal: false, vertical: true)
                toolSwitches
                if let failure = model.saveFailure {
                    OnboardingFootnote(systemImage: "exclamationmark.triangle", text: String(localized: "Could not save — \(failure)"))
                }
            }
            .padding(.horizontal, 16)
            .padding(.vertical, 14)
            .frame(maxWidth: .infinity, alignment: .leading)
            .onboardingPanel()
        }
        .frame(maxHeight: .infinity, alignment: .topLeading)
    }

    @ViewBuilder
    private var toolSwitches: some View {
        if let choices = model.activeTools.catalog?.onboarding {
            VStack(spacing: 0) {
                ForEach(choices) { group in
                    Toggle(
                        ActiveToolsSettingsModel.groupTitle(group),
                        isOn: Binding(
                            get: { ActiveToolsSettingsModel.isGroupOn(group, disabled: model.disabledTools) },
                            set: { model.switchToolGroup(group, on: $0, apiService: apiService) }
                        )
                    )
                    .toggleStyle(.mokunRow)
                    .help(ActiveToolsSettingsModel.groupSummary(group) ?? "")
                }
            }
        } else if let failure = model.activeTools.failure {
            OnboardingFootnote(systemImage: "exclamationmark.triangle", text: failure)
        } else if model.link == .ready {
            MokunSpinner()
        }
    }

    private func sectionLabel(_ title: String) -> some View {
        Text(title)
            .font(MokunType.chrome(MokunType.caption, weight: .semibold))
            .foregroundStyle(MokunTheme.inkSecondary)
    }
}
