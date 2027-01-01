// The plugin calls of Skills → Plugins.

import Foundation

/// Injected, so the view model is testable without IPC.
@MainActor
protocol ClaudePluginServing: AnyObject {
    func installedClaudePlugins() async throws -> InstalledClaudePlugins
    func claudeMarketplaces() async throws -> ClaudeMarketplaceList
    func claudePluginUpdates(refresh: Bool) async throws -> ClaudePluginUpdates
    func previewClaudePlugin(_ request: ClaudePluginRequest) async throws -> ClaudePluginAnswer
    func installClaudePlugin(_ request: ClaudePluginRequest, expectedDigest: String, allowHooks: Bool) async throws
    func setMokunPluginHooks(name: String, allowed: Bool) async throws
    func uninstallMokunPlugin(name: String) async throws
    /// The name it is listed under.
    func addClaudeMarketplace(url: String) async throws -> String
    func removeClaudeMarketplace(name: String) async throws
}

extension MokunAPIService: ClaudePluginServing {
    @discardableResult
    private func pluginCall(_ method: String, _ params: [String: Any] = [:]) async throws -> [String: Any] {
        let raw = try await performActionRaw(method: method, params: params, timeout: Self.longRunningActionTimeout)
        let answer = raw as? [String: Any] ?? [:]
        if answer["success"] as? Bool == false {
            throw SetupShareError.failed(answer["error"] as? String ?? "\(method) failed")
        }
        return answer
    }

    func installedClaudePlugins() async throws -> InstalledClaudePlugins {
        try IpcJSON.decode(await pluginCall("listMokunPlugins"))
    }

    func claudeMarketplaces() async throws -> ClaudeMarketplaceList {
        try IpcJSON.decode(await pluginCall("listClaudeMarketplaces"))
    }

    func claudePluginUpdates(refresh: Bool) async throws -> ClaudePluginUpdates {
        try IpcJSON.decode(await pluginCall("checkMokunPluginUpdates", ["refresh": refresh]))
    }

    func previewClaudePlugin(_ request: ClaudePluginRequest) async throws -> ClaudePluginAnswer {
        let answer = try await pluginCall("previewClaudePlugin", request.params)
        if let choice = answer["choice"] { return .choice(try IpcJSON.decode(choice)) }
        return .preview(try IpcJSON.decode(answer["preview"] ?? [:]))
    }

    func installClaudePlugin(_ request: ClaudePluginRequest, expectedDigest: String, allowHooks: Bool) async throws {
        var params = request.params
        params["expectedDigest"] = expectedDigest
        params["allowHooks"] = allowHooks
        try await pluginCall("installClaudePlugin", params)
    }

    func setMokunPluginHooks(name: String, allowed: Bool) async throws {
        try await pluginCall("setMokunPluginHooks", ["name": name, "allowed": allowed])
    }

    func uninstallMokunPlugin(name: String) async throws {
        try await pluginCall("uninstallMokunPlugin", ["name": name])
    }

    func addClaudeMarketplace(url: String) async throws -> String {
        try await pluginCall("addClaudeMarketplace", ["url": url])["name"] as? String ?? ""
    }

    func removeClaudeMarketplace(name: String) async throws {
        try await pluginCall("removeClaudeMarketplace", ["name": name])
    }
}
