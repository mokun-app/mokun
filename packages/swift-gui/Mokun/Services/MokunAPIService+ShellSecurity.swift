import Foundation

/// The routes behind Shell & security. Every call names its level: a page that shows the app's settings while a
/// project is open must not write that project's.
extension MokunAPIService: ShellSecurityAPI {
    func shellSettings(at level: ShellSecurityLevel) async throws -> ShellSettings {
        let params = Self.scoped([:], root: level.settingsRoot, appLevel: true, write: false)
        guard let settings = ShellSettings.decode(from: try await performActionRaw(method: "getSettings", params: params)) else {
            throw APIError.decodingError
        }
        return settings
    }

    func writeShellSettings(_ patch: [String: Any], followingApp keys: [SwitchKey], at level: ShellSecurityLevel) async throws {
        try await patchSettings(patch, followingApp: keys, root: level.settingsRoot)
        // The other panes edit copies of these settings.
        _ = try? await refreshSettingsCache()
        if projectScopeRoot != nil { _ = try? await refreshSettingsCache(projectRoot: projectScopeRoot) }
        await refetchSwitches()
    }

    /// Writes only the keys of `patch`, for the project at `root` or the app (nil); `followingApp` drops the
    /// project's own value of those switches.
    func patchSettings(_ patch: [String: Any], followingApp keys: [SwitchKey], root: String?) async throws {
        let params = Self.settingsPatchParams(patch, followingApp: keys, root: root)
        guard try await performAction(method: "patchSettings", params: params) else {
            throw APIError.serverError(String(localized: "The setting was not saved."))
        }
    }

    static func settingsPatchParams(_ patch: [String: Any], followingApp keys: [SwitchKey], root: String?) -> [String: Any] {
        var params = scoped(["patch": patch], root: root, appLevel: true, write: true)
        // The app has no value above its own to go back to.
        if !keys.isEmpty, root?.isEmpty == false { params["clearOverrides"] = keys.map(\.rawValue) }
        return params
    }

    func osSandboxStatus() async throws -> OsSandboxStatus {
        let result = try await performActionRaw(method: "getOsSandboxStatus", params: [:]) as? [String: Any]
        guard let ready = result?["ready"] as? Bool else { throw APIError.decodingError }
        return OsSandboxStatus(ready: ready)
    }

    func projectShellOverrides() async throws -> [ProjectShellOverrides] {
        ProjectShellOverrides.decodeList(from: try await performActionRaw(method: "listProjectOverrides", params: [:]))
    }

    func standingGrants(at level: ShellSecurityLevel) async throws -> StandingGrants {
        StandingGrants.decode(from: try await performActionRaw(method: "listStandingGrants", params: Self.grantParams([:], at: level)))
    }

    func revokeStandingGrants(_ grants: [StandingGrant], at level: ShellSecurityLevel) async throws -> StandingGrants {
        let params = Self.grantParams(["grants": grants.map(\.reference)], at: level)
        return StandingGrants.decode(from: try await performActionRaw(method: "revokeStandingGrants", params: params))
    }

    func allowCommands(_ prefixes: [String], at level: ShellSecurityLevel) async throws {
        let params = Self.grantParams(["prefixes": prefixes], at: level)
        guard try await performActionResult(method: "addAllowedCommands", params: params) else {
            throw APIError.serverError(String(localized: "Could not save allowed command."))
        }
    }

    static func grantParams(_ params: [String: Any], at level: ShellSecurityLevel) -> [String: Any] {
        scoped(params, root: level.grantsRoot, appLevel: true, write: true)
    }
}
