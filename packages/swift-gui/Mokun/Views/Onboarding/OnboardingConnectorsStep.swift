// Views/Onboarding/OnboardingConnectorsStep.swift
// Step 3: the runtime's connector catalog as a searchable grid that scrolls in
// its own container. Connect is the one-click add of Settings › Connectors; any
// other server is added below from its config, without leaving onboarding.

import SwiftUI

struct OnboardingConnectorsStep: View {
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
        VStack(alignment: .leading, spacing: 16) {
            OnboardingStepHeader(
                title: String(localized: "Connect the apps you work in"),
                subtitle: String(localized: "One click opens the app's own sign-in in your browser. Mokun only gets what you approve there, and asks before it changes anything.")
            )
            OnboardingRuntimeNotice(link: model.link, retry: retry)
            SettingsSearchField(prompt: String(localized: "Search connectors"), text: $query)
            grid
            somethingElse
        }
        .frame(maxWidth: OnboardingMetrics.columnWidth)
        .padding(.horizontal, OnboardingMetrics.sideInset)
        .padding(.top, 8)
        .frame(maxWidth: .infinity)
        .task(id: model.link) {
            if model.link == .ready { connectors.load(apiService: apiService, appState: appState) }
        }
    }

    // MARK: - Grid

    private var grid: some View {
        ScrollView(.vertical, showsIndicators: true) {
            if visible.isEmpty {
                Text(connectors.catalog.isEmpty && model.link == .ready ? String(localized: "Loading connectors…") : String(localized: "No connector matches your search."))
                    .font(MokunType.chrome(MokunType.body))
                    .foregroundStyle(MokunTheme.inkMuted)
                    .frame(maxWidth: .infinity)
                    .padding(32)
            } else {
                LazyVGrid(columns: [GridItem(.adaptive(minimum: 260), spacing: 12)], spacing: 12) {
                    ForEach(visible) { entry in card(entry) }
                }
                .padding(12)
            }
        }
        .frame(maxHeight: .infinity)
        .onboardingPanel()
    }

    private func card(_ entry: McpConnectorCatalogEntry) -> some View {
        let isConnected = connectors.isConnectorInstalled(entry)
        let isConnecting = connectors.connectingId == entry.id
        return HStack(spacing: 12) {
            McpBrandIcon(svg: entry.iconSvg, fallbackSystemImage: entry.systemImage)
            VStack(alignment: .leading, spacing: 2) {
                Text(entry.title)
                    .font(MokunType.chrome(MokunType.body, weight: .semibold))
                    .foregroundStyle(MokunTheme.ink)
                    .lineLimit(1)
                Text(entry.subtitle)
                    .font(MokunType.chrome(MokunType.caption))
                    .foregroundStyle(MokunTheme.inkMuted)
                    .lineLimit(2)
            }
            Spacer(minLength: 4)
            if isConnected && !isConnecting {
                HStack(spacing: 4) {
                    MokunSymbolImage(name: "checkmark", pointSize: MokunIconSize.inline, weight: .bold)
                    Text("Connected")
                }
                .font(MokunType.chrome(MokunType.caption, weight: .semibold))
                .foregroundStyle(MokunTheme.success)
            } else {
                OnboardingRowButton(title: String(localized: "Connect"), isBusy: isConnecting) {
                    connectors.connectConnector(entry, apiService: apiService, appState: appState)
                }
                .disabled(model.link != .ready)
            }
        }
        .padding(12)
        .frame(maxWidth: .infinity, minHeight: 64, alignment: .leading)
        .background(RoundedRectangle(cornerRadius: MokunRadius.control, style: .continuous).fill(MokunTheme.windowBackground))
        .overlay(RoundedRectangle(cornerRadius: MokunRadius.control, style: .continuous).stroke(MokunTheme.borderSoft, lineWidth: 1))
        .accessibilityElement(children: .combine)
    }

    // MARK: - Something else

    /// A server outside the catalog is added here, saved for all chats like a catalog connector.
    @ViewBuilder
    private var somethingElse: some View {
        @Bindable var connectors = connectors
        if connectors.showAddPanel {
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
        } else {
            HStack(spacing: 12) {
                VStack(alignment: .leading, spacing: 2) {
                    Text("Something else?")
                        .font(MokunType.chrome(MokunType.body, weight: .semibold))
                        .foregroundStyle(MokunTheme.ink)
                    Text("Add any other MCP server from its config — later too, in Settings › Connectors.")
                        .font(MokunType.chrome(MokunType.bodySmall))
                        .foregroundStyle(MokunTheme.inkSecondary)
                        .fixedSize(horizontal: false, vertical: true)
                }
                Spacer(minLength: 8)
                Button("Add custom connector") {
                    connectors.addGlobal = true
                    connectors.showAddPanel = true
                }
                .buttonStyle(MokunSecondaryButtonStyle(size: .regular))
                .disabled(model.link != .ready)
            }
            .padding(16)
            .onboardingPanel()
        }
    }
}
