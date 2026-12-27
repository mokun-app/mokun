import Foundation
import Observation

/// Owns MCP server list load/mutate flights for `MCPView`.
@MainActor
@Observable
final class MCPViewModel {
    var servers: [McpServerInfo] = []
    var isLoading = false
    var addJson = ""
    var addError: String?
    var isAdding = false
    var showAddPanel = false
    var addGlobal = false
    var editingServer: McpServerInfo?
    var editJson = ""
    var editError: String?
    var isEditing = false
    var isRefreshing = false
    var catalog: [McpConnectorCatalogEntry] = []
    var connectingId: String?
    /// "Test connection" result for the add panel's JSON (runtime presentation scalars).
    var probeSummary: McpProbeSummary?
    var isProbing = false
    @ObservationIgnored private let probeSlot = LatestTaskSlot()
    /// Server whose reconnect is in flight (one at a time).
    var reconnectingName: String?
    /// The `.mcpb` bundle the add panel is installing instead of pasted text.
    var bundle: McpBundleInstallModel?

    /// Bumps when a mutation settled on the runtime, so the view can re-check what now awaits consent.
    private(set) var mutationRevision = 0

    @ObservationIgnored private let loadSlot = LatestTaskSlot()
    @ObservationIgnored private let mutations = SerialTaskQueue()

    var globalServers: [McpServerInfo] { servers.filter(\.isGlobal) }
    var projectServers: [McpServerInfo] { servers.filter { !$0.isGlobal } }

    /// A project's one list: its own servers first, then the app's.
    var projectScopeServers: [McpServerInfo] {
        servers.filter { $0.origin == .project } + servers.filter { $0.origin == .app }
    }

    var remoteConnectors: [McpConnectorCatalogEntry] { catalog }

    /// Servers the user added from a config: neither bundled nor one of the catalog's connectors.
    var customServerNames: [String] {
        servers.filter { server in
            !server.isBundled && !catalog.contains { $0.isInstalled && $0.name == server.name }
        }.map(\.name)
    }

    func cancelPendingWork() {
        loadSlot.cancel()
        mutations.cancelAll()
        isRefreshing = false
        isLoading = false
        isAdding = false
        isEditing = false
        connectingId = nil
        reconnectingName = nil
        clearProbe()
    }

    func load(apiService: MokunAPIService, appState: MokunAppState, force: Bool = false) {
        isRefreshing = true
        loadSlot.start({ [weak self] isCurrent in
            await self?.performLoad(apiService: apiService, appState: appState, force: force, isCurrent: isCurrent)
        }, finally: { [weak self] in
            self?.isRefreshing = false
            self?.isLoading = false
        })
    }

    private func performLoad(
        apiService: MokunAPIService,
        appState: MokunAppState,
        force: Bool,
        isCurrent: @MainActor () -> Bool
    ) async {
        guard isCurrent() else { return }
        async let catalogLoad = apiService.listMcpConnectorCatalog()
        if !force, let cached = apiService.cachedMcpServers {
            applyLoadedServers(cached)
            isLoading = false
            do {
                let fresh = try await apiService.refreshMcpServersCache()
                if isCurrent() { applyLoadedServers(fresh) }
            } catch {
                guard isCurrent() else { return }
                appState.showToast(
                    String(localized: "Could not refresh connectors — \(error.localizedDescription)"),
                    isError: true
                )
            }
            if let loadedCatalog = try? await catalogLoad, isCurrent() {
                catalog = loadedCatalog
            }
            return
        }
        isLoading = servers.isEmpty
        do {
            let fresh = try await apiService.refreshMcpServersCache()
            if isCurrent() { applyLoadedServers(fresh) }
        } catch {
            guard isCurrent() else { return }
            appState.showToast(
                String(localized: "Could not load connectors — \(error.localizedDescription)"),
                isError: true
            )
        }
        if let loadedCatalog = try? await catalogLoad, isCurrent() {
            catalog = loadedCatalog
        }
    }

    func applyLoadedServers(_ loaded: [McpServerInfo]) {
        servers = loaded
        if let name = editingServer?.name, let updated = loaded.first(where: { $0.name == name }) {
            editingServer = updated
        }
    }

    func beginEditing(_ server: McpServerInfo, apiService: MokunAPIService, appState: MokunAppState) {
        editingServer = server
        editJson = server.editableJSON
        editError = nil
        showAddPanel = false
        load(apiService: apiService, appState: appState, force: true)
    }

    /// Whether the edited server JSON asks to start in the project folder.
    static func readStartInProject(_ json: String) -> Bool {
        guard let parsed = parseServerObject(json) else { return false }
        return parsed.server["startInProject"] as? Bool == true
    }

    /// The edited JSON with `startInProject` set or removed; unparseable JSON comes back unchanged.
    static func withStartInProject(_ json: String, _ on: Bool) -> String {
        guard var parsed = parseServerObject(json) else { return json }
        if on { parsed.server["startInProject"] = true } else { parsed.server.removeValue(forKey: "startInProject") }
        var document = parsed.document
        if let key = parsed.serverKey {
            var servers = document["mcpServers"] as? [String: Any] ?? [:]
            servers[key] = parsed.server
            document["mcpServers"] = servers
        } else {
            document = parsed.server
        }
        guard let data = try? JSONSerialization.data(withJSONObject: document, options: [.prettyPrinted, .sortedKeys, .withoutEscapingSlashes]),
              let text = String(data: data, encoding: .utf8) else { return json }
        return text
    }

    /// The first server under `mcpServers` (Claude Desktop shape), else the flat native object `editableJSON` writes.
    private static func parseServerObject(_ json: String) -> (document: [String: Any], serverKey: String?, server: [String: Any])? {
        guard let data = json.data(using: .utf8),
              let document = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any] else { return nil }
        if let servers = document["mcpServers"] as? [String: Any] {
            guard let key = servers.keys.sorted().first, let server = servers[key] as? [String: Any] else { return nil }
            return (document, key, server)
        }
        return (document, nil, document)
    }

    func toggle(_ name: String, enabled: Bool, apiService: MokunAPIService, appState: MokunAppState) {
        let inProject = !apiService.projectScopeIsApp
        if let index = servers.firstIndex(where: { $0.name == name }) {
            if inProject { servers[index] = servers[index].settingProjectSwitch(enabled) } else { servers[index].enabled = enabled }
        }
        mutations.enqueue { [weak self] in
            do {
                _ = try await apiService.toggleMcpServer(name: name, enabled: enabled, scope: inProject ? "project" : "global")
                apiService.invalidateMcpServersCache()
                self?.mutationRevision += 1
            } catch {
                guard !Task.isCancelled else { return }
                appState.showToast(
                    String(localized: "Could not toggle connector — \(error.localizedDescription)"),
                    isError: true
                )
            }
            self?.load(apiService: apiService, appState: appState, force: true)
        }
    }

    func reconnect(_ name: String, apiService: MokunAPIService, appState: MokunAppState) {
        guard reconnectingName == nil else { return }
        reconnectingName = name
        mutations.enqueue { [weak self] in
            var failure: String?
            do {
                let outcome = try await apiService.reconnectMcpServer(name: name)
                if !outcome.success { failure = outcome.error ?? String(localized: "unknown error") }
            } catch {
                failure = error.localizedDescription
            }
            guard let self else { return }
            if self.reconnectingName == name { self.reconnectingName = nil }
            guard !Task.isCancelled else { return }
            if let failure {
                appState.showToast(String(localized: "Could not reconnect \(name) — \(failure)"), isError: true)
            }
            apiService.invalidateMcpServersCache()
            self.mutationRevision += 1
            self.load(apiService: apiService, appState: appState, force: true)
        }
    }

    func remove(_ name: String, apiService: MokunAPIService, appState: MokunAppState) {
        mutations.enqueue { [weak self] in
            guard let self else { return }
            do {
                _ = try await apiService.removeMcpServer(name: name)
                servers.removeAll { $0.name == name }
                apiService.invalidateMcpServersCache()
                apiService.cachedMcpServers = servers
                mutationRevision += 1
                load(apiService: apiService, appState: appState, force: true)
            } catch {
                guard !Task.isCancelled else { return }
                appState.showToast(
                    String(localized: "Could not remove connector — \(error.localizedDescription)"),
                    isError: true
                )
            }
        }
    }

    func updateServer(_ server: McpServerInfo, apiService: MokunAPIService, appState: MokunAppState) {
        let trimmed = editJson.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else {
            editError = String(localized: "Paste a valid MCP server JSON first.")
            return
        }
        isEditing = true
        editError = nil
        mutations.enqueue { [weak self] in
            guard let self else { return }
            defer { isEditing = false }
            do {
                _ = try await apiService.updateMcpServer(name: server.name, json: trimmed, scope: server.scope)
                editingServer = nil
                editJson = ""
                apiService.invalidateMcpServersCache()
                mutationRevision += 1
                load(apiService: apiService, appState: appState, force: true)
            } catch {
                guard !Task.isCancelled else { return }
                editError = error.localizedDescription
            }
        }
    }

    func addServer(apiService: MokunAPIService, appState: MokunAppState) {
        let trimmed = addJson.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else {
            addError = String(localized: "Paste a server URL, an install command or MCP JSON first.", comment: "MCP add panel: Add or Test with an empty field")
            return
        }
        isAdding = true
        addError = nil
        let saveGlobal = addGlobal
        mutations.enqueue { [weak self] in
            guard let self else { return }
            defer { isAdding = false }
            do {
                if saveGlobal {
                    _ = try await apiService.addMcpServerGlobal(json: trimmed)
                } else {
                    _ = try await apiService.addMcpServer(json: trimmed, waitForAttach: false)
                }
                addJson = ""
                showAddPanel = false
                clearProbe()
                apiService.invalidateMcpServersCache()
                mutationRevision += 1
                load(apiService: apiService, appState: appState, force: true)
            } catch {
                guard !Task.isCancelled else { return }
                addError = error.localizedDescription
            }
        }
    }

    func dismissAddPanel() {
        showAddPanel = false
        addJson = ""
        addError = nil
        bundle = nil
        clearProbe()
    }

    /// Show an `.mcpb` bundle in the add panel; a file of another kind says so.
    func openBundle(_ url: URL, apiService: MokunAPIService) {
        showAddPanel = true
        guard McpBundleInstallModel.isBundleFile(url) else {
            addError = String(localized: "Choose an .mcpb bundle.", comment: "MCP add panel: a dropped file is not a bundle")
            return
        }
        addError = nil
        clearProbe()
        let model = McpBundleInstallModel(archiveURL: url)
        bundle = model
        Task { await model.load(apiService: apiService) }
    }

    func installBundle(apiService: MokunAPIService, appState: MokunAppState) {
        guard let bundle else { return }
        let saveGlobal = addGlobal
        mutations.enqueue { [weak self] in
            guard let self else { return }
            guard await bundle.install(apiService: apiService, saveGlobal: saveGlobal) else { return }
            dismissAddPanel()
            apiService.invalidateMcpServersCache()
            mutationRevision += 1
            load(apiService: apiService, appState: appState, force: true)
        }
    }

    /// Probe the pasted server (remote or stdio) without saving it.
    func testConnection(apiService: MokunAPIService) {
        let trimmed = addJson.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else {
            addError = String(localized: "Paste a server URL, an install command or MCP JSON first.", comment: "MCP add panel: Add or Test with an empty field")
            return
        }
        isProbing = true
        probeSummary = nil
        addError = nil
        probeSlot.start({ [weak self] isCurrent in
            do {
                let summary = try await apiService.probeMcpServer(json: trimmed)
                if isCurrent() { self?.probeSummary = summary }
            } catch {
                if isCurrent() { self?.addError = error.localizedDescription }
            }
        }, finally: { [weak self] in self?.isProbing = false })
    }

    func clearProbe() {
        probeSlot.cancel()
        probeSummary = nil
        isProbing = false
    }

    func connectConnector(
        _ entry: McpConnectorCatalogEntry,
        apiService: MokunAPIService,
        appState: MokunAppState
    ) {
        guard entry.isOAuthRemote else { return }
        if entry.isInstalled { return }
        connectingId = entry.id
        mutations.enqueue { [weak self] in
            guard let self else { return }
            do {
                _ = try await apiService.addMcpServerGlobal(json: entry.json, waitForAttach: false)
                apiService.invalidateMcpServersCache()
                if !self.servers.contains(where: { $0.name == entry.name }) {
                    self.servers.append(Self.placeholderServer(for: entry))
                }
                if let index = self.catalog.firstIndex(where: { $0.id == entry.id }) { self.catalog[index].installed = true }
                self.clearConnectingIdIfCurrent(entry.id)
                guard !Task.isCancelled else { return }
                self.load(apiService: apiService, appState: appState, force: true)
            } catch {
                self.clearConnectingIdIfCurrent(entry.id)
                guard !Task.isCancelled else { return }
                appState.showToast(
                    String(localized: "Could not add \(entry.title) — \(error.localizedDescription)"),
                    isError: true
                )
            }
        }
    }

    func clearConnectingIdIfCurrent(_ id: String) {
        if connectingId == id { connectingId = nil }
    }

    func dismissEditPanel() {
        editingServer = nil
        editJson = ""
        editError = nil
    }

    func setToolEnabled(
        _ toolName: String,
        enabled: Bool,
        on server: McpServerInfo,
        apiService: MokunAPIService,
        appState: MokunAppState
    ) {
        guard let idx = servers.firstIndex(where: { $0.name == server.name }) else { return }
        var tools = servers[idx].tools ?? []
        if let toolIdx = tools.firstIndex(where: { $0.name == toolName }) {
            tools[toolIdx].enabled = enabled
        }
        servers[idx].tools = tools
        let disabled = tools.filter { !$0.enabled }.map(\.name)
        servers[idx].disabledTools = disabled.isEmpty ? nil : disabled
        if editingServer?.name == server.name {
            editingServer = servers[idx]
        }

        mutations.enqueue { [weak self] in
            do {
                _ = try await apiService.setMcpDisabledTools(name: server.name, disabledTools: disabled)
                apiService.invalidateMcpServersCache()
            } catch {
                guard !Task.isCancelled else { return }
                appState.showToast(
                    String(localized: "Could not update connector tools — \(error.localizedDescription)"),
                    isError: true
                )
                self?.load(apiService: apiService, appState: appState, force: true)
            }
        }
    }

    private static func placeholderServer(for entry: McpConnectorCatalogEntry) -> McpServerInfo {
        McpServerInfo(
            name: entry.name,
            // Runtime v2 transports are stdio/http/sse — a fabricated
            // "streamable-http" fell back to stdio handling and, if the user
            // opened the editor before the refresh landed, persisted that
            // unknown transport to mcp.json.
            transport: "http",
            enabled: true,
            command: nil,
            args: nil,
            url: entry.httpUrl,
            env: nil,
            headers: nil,
            timeoutMs: 30_000,
            scope: "global",
            bundled: false,
            surfaces: nil
        )
    }
}
