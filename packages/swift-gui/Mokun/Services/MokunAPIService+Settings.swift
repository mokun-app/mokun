import Foundation

extension MokunAPIService {
    /// `workspaceRoot` reads one project's effective settings; nil reads the app-wide ones.
    func getSettings(workspaceRoot: String? = nil) async throws -> AppSettings {
        guard var result = try await performActionRaw(
            method: "getSettings", params: Self.scoped([:], root: workspaceRoot, write: false)
        ) as? [String: Any] else {
            throw APIError.decodingError
        }
        // .runtimeSnapshot: after a runtime restart every key field reads empty
        // because the runtime redacts them on disk. Treating that as "cleared"
        // would wipe the Keychain on the first settings load.
        result = KeychainService.extractAndStore(from: result, origin: .runtimeSnapshot)
        result = KeychainService.inject(into: result)
        return try IpcJSON.decode(result, decoder: decoder) as AppSettings
    }

    /// `workspaceRoot` stores the project-scoped keys for that project only; every other
    /// key applies app-wide. Only an editor of a project pane passes it. `clearOverrides` drops the
    /// project's own value of those switches (back to the app's) and needs a root.
    func updateSettings(
        _ settings: AppSettings,
        replaceAllowedCommands: Bool = false,
        workspaceRoot: String? = nil
    ) async throws -> Bool {
        try await updateSettings(
            settings, replaceAllowedCommands: replaceAllowedCommands, workspaceRoot: workspaceRoot, clearOverrides: []
        )
    }

    func updateSettings(
        _ settings: AppSettings,
        replaceAllowedCommands: Bool,
        workspaceRoot: String?,
        clearOverrides: [SwitchKey]
    ) async throws -> Bool {
        let data = try JSONEncoder().encode(settings)
        guard let dict = try JSONSerialization.jsonObject(with: data) as? [String: Any] else {
            throw APIError.decodingError
        }
        let params = Self.settingsWriteParams(
            dict, root: workspaceRoot, replaceAllowedCommands: replaceAllowedCommands, clearOverrides: clearOverrides
        )
        let ok = try await performAction(method: "updateSettings", params: params)
        if ok {
            // .userEdit: the editor was populated from the Keychain, so a field the
            // user blanked is a deliberate revoke — the only way to remove a key.
            // Stored only once the runtime accepted the change.
            KeychainService.extractAndStore(from: dict, origin: .userEdit)
            await MainActor.run { storeSettings(settings, projectRoot: workspaceRoot) }
        }
        return ok
    }

    static func settingsWriteParams(
        _ settings: [String: Any],
        root: String?,
        replaceAllowedCommands: Bool,
        clearOverrides: [SwitchKey]
    ) -> [String: Any] {
        var params = scoped(["settings": nestedProviderFields(settings)], root: root, write: true)
        if replaceAllowedCommands { params["replaceAllowedCommands"] = true }
        if !clearOverrides.isEmpty, root?.isEmpty == false { params["clearOverrides"] = clearOverrides.map(\.rawValue) }
        return params
    }

    /// The default custom slot of `customProviders` carries the URL and key; the flat
    /// `customProviderBaseUrl` / `customProviderApiKey` fill only the slot's empty parts
    /// and are not sent.
    nonisolated static func nestedProviderFields(_ settings: [String: Any]) -> [String: Any] {
        var out = settings
        let flatUrl = (out.removeValue(forKey: "customProviderBaseUrl") as? String) ?? ""
        let flatKey = (out.removeValue(forKey: "customProviderApiKey") as? String) ?? ""
        guard !flatUrl.isEmpty || !flatKey.isEmpty else { return out }
        var slots = (out["customProviders"] as? [[String: Any]]) ?? []
        func isEmpty(_ value: Any?) -> Bool {
            ((value as? String) ?? "").trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
        }
        if let index = slots.firstIndex(where: { ($0["id"] as? String) == AppSettings.legacyCustomSlotId }) {
            if isEmpty(slots[index]["baseUrl"]) && !flatUrl.isEmpty { slots[index]["baseUrl"] = flatUrl }
            if isEmpty(slots[index]["apiKey"]) && !flatKey.isEmpty { slots[index]["apiKey"] = flatKey }
        } else {
            var slot: [String: Any] = ["id": AppSettings.legacyCustomSlotId, "name": "Custom", "baseUrl": flatUrl]
            if !flatKey.isEmpty { slot["apiKey"] = flatKey }
            slots.insert(slot, at: 0)
        }
        out["customProviders"] = slots
        return out
    }

    func resetSettings() async throws -> AppSettings {
        guard var result = try await performActionRaw(method: "resetSettings", params: [:]) as? [String: Any] else {
            throw APIError.decodingError
        }
        // Reset keeps API keys by contract (see the confirm dialog) — snapshot.
        result = KeychainService.extractAndStore(from: result, origin: .runtimeSnapshot)
        result = KeychainService.inject(into: result)
        let decoded: AppSettings = try IpcJSON.decode(result, decoder: decoder)
        await MainActor.run { cachedSettings = decoded }
        return decoded
    }

    func getProjectHooks() async throws -> ProjectHooksPayload {
        guard let result = try await performActionRaw(method: "getProjectHooks", params: [:]) as? [String: Any] else {
            throw APIError.decodingError
        }
        return try IpcJSON.decode(result, decoder: decoder) as ProjectHooksPayload
    }

    func updateProjectHooks(json: String) async throws -> ProjectHooksPayload {
        guard let result = try await performActionRaw(method: "updateProjectHooks", params: ["json": json]) as? [String: Any] else {
            throw APIError.decodingError
        }
        return try IpcJSON.decode(result, decoder: decoder) as ProjectHooksPayload
    }

    /// Approve exactly the imported Claude hooks the user was shown. Throws when
    /// the source files changed since — reload and show them again.
    func trustImportedHooks(hooksHash: String) async throws -> ProjectHooksPayload {
        guard let result = try await performActionRaw(method: "trustImportedHooks", params: ["hooksHash": hooksHash]) as? [String: Any] else {
            throw APIError.decodingError
        }
        return try IpcJSON.decode(result, decoder: decoder) as ProjectHooksPayload
    }

    /// Skill-hook approvals the user gave for the open project.
    func listSkillHookTrust() async throws -> [SkillHookApproval] {
        try SkillHookApproval.decodeList(
            from: try await performActionRaw(method: "listSkillHookTrust", params: [:])
        )
    }

    /// Withdraw one skill's hook approval (local clients only); the next activation asks again.
    func revokeSkillHookTrust(skillId: String) async throws -> Bool {
        guard let result = try await performActionRaw(
            method: "revokeSkillHookTrust",
            params: ["skillId": skillId]
        ) as? [String: Any] else {
            throw APIError.decodingError
        }
        return result["revoked"] as? Bool ?? false
    }

    /// Layered permission rules (managed / user / project / local / Claude Code
    /// imports), read-only. Missing fields decode as empty.
    func getPermissionRules() async throws -> PermissionRulesSnapshot {
        PermissionRulesSnapshot.decode(from: try await performActionRaw(method: "getPermissionRules", params: [:]))
    }

    /// Add / remove one rule in a layer the user owns (user / project-local).
    /// The runtime validates the rule and refuses dead allow rules with a message.
    func editPermissionRule(
        _ op: PermissionRuleEditOp,
        layer: PermissionRuleSource,
        decision: PermissionRuleDecision,
        rule: String
    ) async throws -> PermissionRulesSnapshot {
        PermissionRulesSnapshot.decode(from: try await performActionRaw(
            method: op.method,
            params: ["layer": layer.rawValue, "decision": decision.rawValue, "rule": rule]
        ))
    }

    @discardableResult
    func restoreSettingsToNode() async -> Bool {
        guard let settings = try? await getSettings() else { return false }
        return (try? await updateSettings(settings)) ?? false
    }

    func listSkills() async throws -> [SkillState] {
        let (root, appLevel) = await MainActor.run { (projectScopeRoot, projectScopeIsApp) }
        guard let result = try await performActionRaw(
            method: "listSkills", params: Self.scoped([:], root: root, appLevel: appLevel, write: false)
        ) as? [String: Any] else {
            return []
        }
        await storeSwitchOrigins(result["switches"], root: root)
        let payload = result["skills"] as? [[String: Any]] ?? []
        return try IpcJSON.decode(payload, decoder: decoder) as [SkillState]
    }

    func listComposerCommands() async throws -> [ComposerSlashCommand] {
        guard let result = try await performActionRaw(method: "listComposerCommands", params: [:]) as? [String: Any] else {
            return []
        }
        let payload = result["commands"] as? [[String: Any]] ?? []
        return try IpcJSON.decode(payload, decoder: decoder) as [ComposerSlashCommand]
    }

    func installSkill(at path: String, scope: String = "global") async throws -> SkillInstallResult {
        guard let result = try await performActionRaw(
            method: "installSkill",
            params: projectParams(["path": path, "scope": scope])
        ) as? [String: Any] else {
            throw APIError.decodingError
        }
        let decoded: SkillInstallResult = try IpcJSON.decode(result, decoder: decoder)
        if decoded.success {
            await MainActor.run { skillListUpdateCount += 1 }
        }
        return decoded
    }

    func getSkill(id: String) async throws -> SkillDetail? {
        guard let raw = try await performActionRaw(method: "getSkill", params: projectParams(["id": id])) as? [String: Any],
              let skill = raw["skill"] as? [String: Any] else { return nil }
        return try IpcJSON.decode(skill, decoder: decoder) as SkillDetail
    }

    func listSkillFiles(id: String) async throws -> [SkillFileNode] {
        guard let raw = try await performActionRaw(method: "listSkillFiles", params: projectParams(["id": id])) as? [String: Any] else {
            return []
        }
        let files = raw["files"] as? [[String: Any]] ?? []
        return try IpcJSON.decode(files, decoder: decoder) as [SkillFileNode]
    }

    func readSkillFile(id: String, relativePath: String) async throws -> SkillFileContent? {
        guard let raw = try await performActionRaw(
            method: "readSkillFile",
            params: projectParams(["id": id, "relativePath": relativePath])
        ) as? [String: Any] else { return nil }
        return try IpcJSON.decode(raw, decoder: decoder) as SkillFileContent
    }

    @discardableResult
    func deleteSkill(id: String) async throws -> Bool {
        guard let raw = try await performActionRaw(method: "deleteSkill", params: projectParams(["id": id])) as? [String: Any] else {
            return false
        }
        let success = raw["success"] as? Bool ?? false
        if success {
            await MainActor.run { skillListUpdateCount += 1 }
        } else if let err = raw["error"] as? String {
            throw NSError(domain: "Mokun.Skill", code: 1, userInfo: [NSLocalizedDescriptionKey: err])
        }
        return success
    }

    func exportSkill(id: String, destinationPath: String) async throws -> SkillExportResult {
        guard let raw = try await performActionRaw(
            method: "exportSkill",
            params: projectParams(["id": id, "destinationPath": destinationPath])
        ) as? [String: Any] else {
            throw APIError.decodingError
        }
        return try IpcJSON.decode(raw, decoder: decoder) as SkillExportResult
    }

    func searchSkillRegistry(
        query: String = "",
        category: String? = nil,
        page: Int = 1,
        pageSize: Int = 20
    ) async throws -> RegistrySearchResult {
        var params: [String: Any] = ["page": page, "pageSize": pageSize]
        let trimmed = query.trimmingCharacters(in: .whitespacesAndNewlines)
        if !trimmed.isEmpty { params["query"] = trimmed }
        if let category, !category.isEmpty { params["category"] = category }
        guard let result = try await performActionRaw(method: "searchSkillRegistry", params: params) as? [String: Any] else {
            throw APIError.decodingError
        }
        return try IpcJSON.decode(result, decoder: decoder) as RegistrySearchResult
    }

    func getRegistrySkill(namespace: String, slug: String) async throws -> RegistrySkillDetail? {
        guard let raw = try await performActionRaw(
            method: "getRegistrySkill",
            params: ["namespace": namespace, "slug": slug]
        ) as? [String: Any],
              let skill = raw["skill"] as? [String: Any] else { return nil }
        return try IpcJSON.decode(skill, decoder: decoder) as RegistrySkillDetail
    }

    func installFromRegistry(
        namespace: String,
        slug: String,
        scope: String = "global",
        acknowledgedRisks: Bool
    ) async throws -> RegistryInstallResult {
        guard let raw = try await performActionRaw(
            method: "installFromRegistry",
            params: projectParams([
                "namespace": namespace,
                "slug": slug,
                "scope": scope,
                "acknowledgedRisks": acknowledgedRisks
            ])
        ) as? [String: Any] else {
            throw APIError.decodingError
        }
        let decoded: RegistryInstallResult = try IpcJSON.decode(raw, decoder: decoder)
        if decoded.success {
            await MainActor.run { skillListUpdateCount += 1 }
        }
        return decoded
    }

    /// `params` with the chat project the settings UI speaks for. The runtime serves many
    /// projects from one process and honours the root only for a chat project folder;
    /// omitted = the shared chat space (or the one Code project).
    static func params(_ params: [String: Any], projectRoot: String?) -> [String: Any] {
        guard let projectRoot, !projectRoot.isEmpty, projectRoot != codeProjectKey else { return params }
        return params.merging(["workspaceRoot": projectRoot]) { _, root in root }
    }

    /// Stands for the one project of a code runtime wherever a pane names its project by root; never sent as a path.
    nonisolated static let codeProjectKey = "scope:code-project"

    /// The routes of the switches, skills and connectors name their level: a root is that project and a write
    /// there stores the project's own value (`project`); the app's own panes name `global`; the code project's
    /// panes name `project` without a root, which a code runtime reads as its workspace; without any of them the
    /// runtime answers for the open folder or the shared space. A read with a root is the merged view.
    static func scoped(_ params: [String: Any], root: String?, appLevel: Bool = false, write: Bool) -> [String: Any] {
        guard let root, !root.isEmpty else {
            return appLevel ? params.merging(["scope": "global"]) { _, scope in scope } : params
        }
        var scoped = Self.params(params, projectRoot: root)
        if write || root == codeProjectKey { scoped["scope"] = "project" }
        return scoped
    }

    /// The one place that adds the open project to a settings-pane call (MCP, skills).
    func projectParams(_ params: [String: Any] = [:]) -> [String: Any] {
        Self.params(params, projectRoot: projectScopeRoot)
    }

    func listMcpServers() async throws -> [McpServerInfo] {
        let (root, appLevel) = await MainActor.run { (projectScopeRoot, projectScopeIsApp) }
        guard let result = try await performActionRaw(
            method: "listMcpServers", params: Self.scoped([:], root: root, appLevel: appLevel, write: false)
        ) as? [String: Any] else { return [] }
        await storeSwitchOrigins(result["switches"], root: root)
        return try McpServerInfo.decodeList(fromIpcResult: result)
    }

    func listMcpConnectorCatalog() async throws -> [McpConnectorCatalogEntry] {
        guard let result = try await performActionRaw(method: "listMcpConnectorCatalog", params: [:]) as? [String: Any] else {
            return []
        }
        return try McpConnectorCatalogEntry.decodeList(fromIpcResult: result)
    }

    /// `waitForAttach: false` returns once the config is written, so a remote OAuth sign-in
    /// does not hold the Add panel open.
    func addMcpServer(json: String, waitForAttach: Bool = true) async throws -> Bool {
        let (root, appLevel) = await MainActor.run { (projectScopeRoot, projectScopeIsApp) }
        var params = Self.scoped(["json": json], root: root, appLevel: appLevel, write: true)
        if !waitForAttach {
            params["waitForAttach"] = false
        }
        return try await performAction(method: "addMcpServer", params: params)
    }

    func addMcpServerGlobal(json: String, waitForAttach: Bool = true) async throws -> Bool {
        var params: [String: Any] = ["json": json]
        if !waitForAttach {
            params["waitForAttach"] = false
        }
        return try await performAction(method: "addMcpServerGlobal", params: params)
    }

    func toggleMcpServer(name: String, enabled: Bool) async throws -> Bool {
        return try await performAction(method: "toggleMcpServer", params: projectParams(["name": name, "enabled": enabled]))
    }

    func setTaskMcpServers(_ servers: [String]) async throws -> ToolDiagnostics? {
        guard let result = try await performActionRaw(
            method: "setTaskMcpServers",
            params: ["servers": servers]
        ) as? [String: Any] else { return nil }
        guard let diagnostics = result["toolDiagnostics"] else { return nil }
        return try IpcJSON.decode(diagnostics, decoder: decoder) as ToolDiagnostics
    }

    func updateMcpServer(name: String, json: String, scope: String?) async throws -> Bool {
        var params: [String: Any] = projectParams(["name": name, "json": json])
        if let scope { params["scope"] = scope }
        return try await performAction(method: "updateMcpServer", params: params)
    }

    /// Closes and re-opens one server's transport and re-lists its tools
    /// (`McpToolBridge.reconnectServer`) — no config change, no toggle dance.
    func reconnectMcpServer(name: String) async throws -> (success: Bool, error: String?) {
        guard let result = try await performActionRaw(
            method: "reconnectMcpServer",
            params: projectParams(["name": name])
        ) as? [String: Any] else {
            throw APIError.decodingError
        }
        return (result["success"] as? Bool ?? false, result["error"] as? String)
    }

    func removeMcpServer(name: String) async throws -> Bool {
        return try await performAction(method: "removeMcpServer", params: projectParams(["name": name]))
    }

    /// Side-effect-free "Test connection" for pasted server JSON (runtime
    /// `mcp-preflight.ts`): nothing is saved, registered or opened.
    func probeMcpServer(json: String) async throws -> McpProbeSummary {
        guard let result = try await performActionRaw(
            method: "probeMcpServer",
            params: ["json": json]
        ) as? [String: Any] else {
            throw APIError.decodingError
        }
        return try McpProbeSummary.decode(fromIpcResult: result)
    }

    func setMcpDisabledTools(name: String, disabledTools: [String]) async throws -> Bool {
        return try await performAction(
            method: "setMcpDisabledTools",
            params: projectParams(["name": name, "disabledTools": disabledTools])
        )
    }

    func getPendingMcpProjectServers(workspaceRoot: String? = nil) async throws -> [PendingMcpServerInfo] {
        var params: [String: Any] = [:]
        if let workspaceRoot, !workspaceRoot.isEmpty {
            params["workspaceRoot"] = workspaceRoot
        }
        guard let result = try await performActionRaw(
            method: "getPendingMcpProjectServers",
            params: params
        ) as? [String: Any] else { return [] }
        return try PendingMcpServerInfo.decodeList(fromIpcResult: result)
    }

    /// `launchDigest` from the pending entry: the runtime approves only that launch.
    func trustMcpProjectServer(
        name: String,
        launchDigest: String?,
        workspaceRoot: String? = nil
    ) async throws -> Bool {
        var params: [String: Any] = ["name": name]
        if let launchDigest {
            params["launchDigest"] = launchDigest
        }
        if let workspaceRoot, !workspaceRoot.isEmpty {
            params["workspaceRoot"] = workspaceRoot
        }
        return try await performAction(method: "trustMcpProjectServer", params: params)
    }

    func blockMcpProjectServer(name: String, workspaceRoot: String? = nil) async throws -> Bool {
        var params: [String: Any] = ["name": name]
        if let workspaceRoot, !workspaceRoot.isEmpty {
            params["workspaceRoot"] = workspaceRoot
        }
        return try await performAction(method: "blockMcpProjectServer", params: params)
    }

    func listProviders() async throws -> [ProviderInfo] {
        guard let result = try await performActionRaw(method: "listProviders", params: [:]) as? [String: Any] else { return [] }
        let payload = result["providers"] as? [[String: Any]] ?? []
        return try IpcJSON.decode(payload, decoder: decoder) as [ProviderInfo]
    }

    /// Which model servers answer on this machine (runtime-side loopback probe).
    func discoverLocalServers() async throws -> LocalServerDiscovery {
        guard let result = try await performActionRaw(method: "discoverLocalServers", params: [:]) as? [String: Any] else {
            throw APIError.decodingError
        }
        return try IpcJSON.decode(result, decoder: decoder) as LocalServerDiscovery
    }

    func testConnection(provider: String? = nil) async throws -> TestConnectionResult {
        var params: [String: Any] = [:]
        if let provider, !provider.isEmpty {
            params["provider"] = provider
        }
        guard let result = try await performActionRaw(method: "testConnection", params: params) as? [String: Any] else {
            return TestConnectionResult(success: false, models: nil, error: String(localized: "No response"))
        }
        return try IpcJSON.decode(result, decoder: decoder) as TestConnectionResult
    }

    func getModelsForProvider(_ provider: String? = nil) async throws -> [String] {
        var params: [String: Any] = [:]
        if let provider, !provider.isEmpty {
            params["provider"] = provider
        }
        guard let result = try await performActionRaw(method: "getModels", params: params) as? [String: Any] else { return [] }
        return result["models"] as? [String] ?? []
    }
}

/// Which providers an opened Providers page or model picker re-lists: a local or self-hosted server the runtime
/// last found unreachable (or unchecked), so one that came up shows as reachable without "Fetch models". A provider
/// is asked at most once per `minInterval`; only an open triggers it, never a status change, so there is no loop.
struct LocalCatalogRefreshGate {
    var minInterval: TimeInterval = 30
    private var last: [String: Date] = [:]

    mutating func due(_ rows: [ProviderCatalogStatusRow], now: Date = Date()) -> [String] {
        let ids = rows.filter { row in
            (AppSettings.isLocalServingProvider(row.provider) || row.provider.hasPrefix("custom"))
                && row.state != .ok
        }.map(\.provider).filter { id in
            last[id].map { now.timeIntervalSince($0) >= minInterval } ?? true
        }
        for id in ids { last[id] = now }
        return ids
    }
}

extension MokunAPIService {
    private static var localRefreshGate = LocalCatalogRefreshGate()

    /// Explicit catalog re-list for the local providers that read as down; the runtime's status broadcast updates the row.
    func revalidateLocalProviders() {
        let due = Self.localRefreshGate.due(chromeState?.providerCatalogStatus ?? [])
        for provider in due {
            Task { _ = try? await getModelsForProvider(provider) }
        }
    }
}

extension MokunAPIService: PermissionRulesReading {}
