// MCPView.swift
import AppKit
import SwiftUI
import UniformTypeIdentifiers

struct MCPView: View {
    @Environment(MokunAPIService.self) private var apiService
    @Environment(MokunAppState.self) private var appState
    @Environment(McpProjectTrustViewModel.self) private var mcpProjectTrust
    @State private var vm = MCPViewModel()

    var body: some View {
        VStack(spacing: 0) {
            if apiService.currentState != nil {
                summaryHeader
            }

            if !mcpProjectTrust.pendingServers.isEmpty {
                McpProjectTrustNotice(pendingCount: mcpProjectTrust.pendingServers.count) {
                    if let first = mcpProjectTrust.pendingServers.first {
                        mcpProjectTrust.present(first)
                    }
                }
                .padding(.horizontal, ShellModalMetrics.contentInset)
                .padding(.top, 10)
            }

            if vm.showAddPanel {
                addServerPanel
            }

            if let editingServer = vm.editingServer {
                editServerPanel(editingServer)
            }

            serverContent
        }
        .task {
            // The consent dialog first: it must not wait behind the server list.
            refreshPendingTrust()
            vm.load(apiService: apiService, appState: appState)
        }
        .onChange(of: apiService.isConnected) { _, c in
            if c {
                refreshPendingTrust()
                vm.load(apiService: apiService, appState: appState, force: true)
            }
        }
        .onChange(of: vm.mutationRevision) { _, _ in
            refreshPendingTrust()
        }
        .onChange(of: mcpProjectTrust.pendingServers.count) { _, _ in
            vm.load(apiService: apiService, appState: appState, force: true)
        }
        .onChange(of: apiService.currentState?.mcpConnected) { _, _ in
            vm.load(apiService: apiService, appState: appState, force: true)
        }
        .onChange(of: apiService.projectScopeRoot) { _, _ in
            vm.load(apiService: apiService, appState: appState, force: true)
        }
        // The connectors switch changed here or in the other runtime process.
        .onChange(of: apiService.currentState?.skillsVersion) { _, _ in
            vm.load(apiService: apiService, appState: appState, force: true)
        }
        .onChange(of: appState.pendingMcpBundle, initial: true) { _, url in
            guard let url else { return }
            appState.pendingMcpBundle = nil
            vm.openBundle(url, apiService: apiService)
        }
        .onDisappear { vm.cancelPendingWork() }
    }

    @ViewBuilder
    private var summaryHeader: some View {
        MokunPaneHeader(inset: .page) {
            McpCountChip(
                text: String(localized: "\(vm.servers.filter { $0.isActive(inProject: !apiService.projectScopeIsApp) }.count) enabled", comment: "Count of enabled MCP servers"),
                systemImage: "checkmark.circle.fill",
                tint: MokunTheme.success
            )
            McpCountChip(
                text: String(localized: "\(vm.servers.count) total", comment: "Count of all MCP servers"),
                systemImage: "server.rack",
                tint: MokunTheme.inkSecondary
            )
        } actions: {
            Button { vm.showAddPanel.toggle() } label: {
                Label("Add custom connector", systemImage: "plus")
            }
            .buttonStyle(MokunPrimaryButtonStyle())
        }
    }

    @ViewBuilder
    private var addServerPanel: some View {
        Group {
            if let bundle = vm.bundle {
                McpBundleInstallPanel(
                    model: bundle,
                    saveGlobal: $vm.addGlobal,
                    showsScopeToggle: false,
                    onInstall: { vm.installBundle(apiService: apiService, appState: appState) },
                    onDismiss: { vm.dismissAddPanel() }
                )
            } else {
                pasteServerPanel
            }
        }
        .padding(.horizontal, ShellModalMetrics.contentInset)
        .padding(.vertical, 10)
        .dropDestination(for: URL.self) { urls, _ in
            guard let url = urls.first, url.isFileURL else { return false }
            vm.openBundle(url, apiService: apiService)
            return true
        }
    }

    private func chooseBundle() {
        let panel = NSOpenPanel()
        panel.canChooseFiles = true
        panel.canChooseDirectories = false
        panel.allowsMultipleSelection = false
        panel.allowedContentTypes = ["mcpb", "dxt"].compactMap { UTType(filenameExtension: $0) }
        panel.prompt = String(localized: "Open")
        guard panel.runModal() == .OK, let url = panel.url else { return }
        vm.openBundle(url, apiService: apiService)
    }

    private var pasteServerPanel: some View {
            McpServerEditorPanel(
                title: String(localized: "Add custom connector"),
                subtitle: String(localized: "Paste a server URL, an install command or link, or MCP JSON.", comment: "MCP add panel subtitle"),
                primaryActionTitle: String(localized: "Add"),
                jsonText: $vm.addJson,
                error: $vm.addError,
                isAdding: $vm.isAdding,
                saveGlobal: $vm.addGlobal,
                showsScopeToggle: false,
                onTestConnection: { vm.testConnection(apiService: apiService) },
                isTestingConnection: vm.isProbing,
                probeSummary: vm.probeSummary,
                onOpenBundle: chooseBundle,
                placeholder: McpServerEditorPanel.pastePlaceholder,
                onAdd: { vm.addServer(apiService: apiService, appState: appState) },
                onDismiss: { vm.dismissAddPanel() }
            )
    }

    private func editServerPanel(_ editingServer: McpServerInfo) -> some View {
            McpServerEditorPanel(
                title: editingServer.isBundled ? String(localized: "\(editingServer.name) tools") : String(localized: "Edit \(editingServer.name)"),
                subtitle: editingServer.isBundled
                    ? String(localized: "Turn off tools this bundled connector should not expose to the model.")
                    : String(localized: "Adjust the server JSON. Disable tools you do not want the model to see."),
                primaryActionTitle: String(localized: "Save"),
                jsonText: $vm.editJson,
                error: $vm.editError,
                isAdding: $vm.isEditing,
                saveGlobal: .constant(editingServer.isGlobal),
                showsScopeToggle: false,
                showsJsonEditor: !editingServer.isBundled,
                tools: editingServer.tools ?? [],
                serverEnabled: editingServer.enabled,
                serverConnected: editingServer.connected ?? false,
                connectFailure: editingServer.connectFailure,
                isRefreshingTools: vm.isRefreshing,
                onToggleTool: { name, enabled in
                    vm.setToolEnabled(
                        name,
                        enabled: enabled,
                        on: editingServer,
                        apiService: apiService,
                        appState: appState
                    )
                },
                startInProject: !editingServer.isBundled && editingServer.transport == "stdio"
                    ? Binding(
                        get: { MCPViewModel.readStartInProject(vm.editJson) },
                        set: { vm.editJson = MCPViewModel.withStartInProject(vm.editJson, $0) }
                    ) : nil,
                isReconnecting: vm.reconnectingName == editingServer.name,
                onReconnect: editingServer.enabled
                    ? { vm.reconnect(editingServer.name, apiService: apiService, appState: appState) }
                    : nil,
                onAdd: { vm.updateServer(editingServer, apiService: apiService, appState: appState) },
                onDismiss: { vm.dismissEditPanel() }
            )
            .padding(.horizontal, ShellModalMetrics.contentInset)
            .padding(.vertical, 10)
    }

    /// The user's own connectors first, one card per scope, then the ready-made ones.
    @ViewBuilder
    private var serverContent: some View {
        if vm.isLoading && vm.servers.isEmpty {
            MokunListSkeleton(rows: 4, rowHeight: 56)
                .padding(.horizontal, ShellModalMetrics.contentInset)
                .padding(.top, 12)
        } else if !apiService.projectScopeIsApp {
            projectServerContent
        } else {
            ScrollView {
                if vm.servers.isEmpty {
                    MokunEmptyState(
                        systemImage: MokunSymbol.mcp,
                        title: "No custom connectors yet",
                        text: "Add a connector and Mokun can use it whenever a task needs it."
                    )
                    .frame(maxWidth: 420)
                    .frame(maxWidth: .infinity)
                    .padding(.vertical, 28)
                } else {
                    VStack(alignment: .leading, spacing: 20) {
                        if !vm.globalServers.isEmpty {
                            serverSection(
                                vm.globalServers,
                                title: SurfaceModeCapabilities.mcpGlobalTitle,
                                detail: SurfaceModeCapabilities.mcpGlobalDetail,
                                systemImage: SurfaceModeCapabilities.mcpGlobalSystemImage
                            )
                        }
                        if !vm.projectServers.isEmpty {
                            serverSection(
                                vm.projectServers,
                                title: SurfaceModeCapabilities.mcpScopeTitle,
                                detail: SurfaceModeCapabilities.mcpScopeDetail,
                                systemImage: SurfaceModeCapabilities.mcpScopeSystemImage
                            )
                        }
                    }
                    .padding(.horizontal, ShellModalMetrics.contentInset)
                    .padding(.vertical, 14)
                }
                McpConnectorCatalogView(
                    connectors: vm.remoteConnectors,
                    connectingId: vm.connectingId,
                    servers: vm.servers
                ) { connector in
                    vm.connectConnector(connector, apiService: apiService, appState: appState)
                }
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity)
        }
    }

    /// A project's list: everything that runs here, each row with its origin and this project's switch.
    private var projectServerContent: some View {
        ScrollView {
            if vm.servers.isEmpty {
                MokunEmptyState(
                    systemImage: MokunSymbol.mcp,
                    title: "No custom connectors yet",
                    text: "Add a connector and Mokun can use it whenever a task needs it."
                )
                .frame(maxWidth: 420)
                .frame(maxWidth: .infinity)
                .padding(.vertical, 28)
            } else {
                McpProjectServerCard(servers: vm.projectScopeServers) { serverRow(for: $0) }
                    .padding(.horizontal, ShellModalMetrics.contentInset)
                    .padding(.vertical, 14)
            }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
    }


    private func refreshPendingTrust() {
        mcpProjectTrust.refresh(
            apiService: apiService,
            workspaceRoot: apiService.scope?.workspaceRoot,
            autoPresent: true
        )
    }

    /// One scope (global / project) as a floating card of rows with inset hairlines.
    private func serverSection(
        _ servers: [McpServerInfo],
        title: String,
        detail: String,
        systemImage: String
    ) -> some View {
        VStack(alignment: .leading, spacing: 10) {
            McpScopeSectionHeader(title: title, detail: detail, systemImage: systemImage)
            VStack(spacing: 0) {
                ForEach(Array(servers.enumerated()), id: \.element.id) { index, server in
                    if index > 0 {
                        MokunDivider(strength: .section)
                            .padding(.leading, 32)
                    }
                    serverRow(for: server)
                }
            }
            .padding(.horizontal, 12)
            .background(
                RoundedRectangle(cornerRadius: MokunRadius.card, style: .continuous)
                    .fill(MokunTheme.panelBackground)
                    .overlay(
                        RoundedRectangle(cornerRadius: MokunRadius.card, style: .continuous)
                            .stroke(MokunTheme.borderSoft.opacity(MokunOpacity.strong), lineWidth: 1)
                    )
            )
        }
    }

    @ViewBuilder
    private func serverRow(for server: McpServerInfo) -> some View {
        // A project manages only its own servers; the app's are edited on the Connectors page.
        let ownedHere = apiService.projectScopeIsApp || (server.origin == .project && !server.isReadOnly)
        return McpServerRow(
            server: server,
            onToggle: { enabled in
                vm.toggle(server.name, enabled: enabled, apiService: apiService, appState: appState)
            },
            onEdit: ownedHere ? { vm.beginEditing(server, apiService: apiService, appState: appState) } : nil,
            onDelete: server.isBundled || !ownedHere ? nil : { vm.remove(server.name, apiService: apiService, appState: appState) },
            isReconnecting: vm.reconnectingName == server.name,
            onReconnect: { vm.reconnect(server.name, apiService: apiService, appState: appState) },
            inProject: !apiService.projectScopeIsApp
        )
    }
}

private struct McpScopeSectionHeader: View {
    let title: String
    let detail: String
    let systemImage: String

    var body: some View {
        HStack(alignment: .center, spacing: 10) {
            MokunIconTile(systemImage: systemImage)

            VStack(alignment: .leading, spacing: 1) {
                Text(title)
                    .mokunSectionTitle()
                Text(detail)
                    .font(MokunType.chrome(MokunType.body))
                    .foregroundStyle(MokunTheme.inkMuted)
            }
        }
        .accessibilityElement(children: .combine)
        .accessibilityLabel("\(title), \(detail)")
    }
}

/// Header count ("3 enabled", "5 total"): tinted glyph + muted label in a soft chip.
private struct McpCountChip: View {
    let text: String
    let systemImage: String
    let tint: Color

    var body: some View {
        MokunChip {
            MokunSymbolImage(name: systemImage, pointSize: MokunIconSize.inline, weight: .semibold)
                .foregroundStyle(tint)
            Text(text)
        }
        .accessibilityElement(children: .combine)
    }
}
