import Foundation
import Observation

/// What Shell & security asks of the runtime connection (`MokunAPIService` is its only conformer in the app).
@MainActor
protocol ShellSecurityAPI: AnyObject {
    func shellSettings(at level: ShellSecurityLevel) async throws -> ShellSettings
    /// Stores `patch` at `level`; `followingApp` drops the project's own value of those switches.
    func writeShellSettings(_ patch: [String: Any], followingApp keys: [SwitchKey], at level: ShellSecurityLevel) async throws
    func osSandboxStatus() async throws -> OsSandboxStatus
    func projectShellOverrides() async throws -> [ProjectShellOverrides]
    func standingGrants(at level: ShellSecurityLevel) async throws -> StandingGrants
    /// Takes the grants back and answers with the list that is left.
    func revokeStandingGrants(_ grants: [StandingGrant], at level: ShellSecurityLevel) async throws -> StandingGrants
    func allowCommands(_ prefixes: [String], at level: ShellSecurityLevel) async throws
}

/// The switches of Shell & security for one level. A change shows at once and is written key by key, so two
/// open pages never write each other's settings back.
@MainActor
@Observable
final class ShellSecurityModel {
    let level: ShellSecurityLevel
    private(set) var settings: ShellSettings?
    private(set) var status: OsSandboxStatus?
    private(set) var overrides: [ProjectShellOverrides] = []
    private(set) var failure: String?
    @ObservationIgnored private let writes = SerialTaskQueue()
    @ObservationIgnored private var pendingWrites = 0

    init(level: ShellSecurityLevel) { self.level = level }

    func load(_ api: some ShellSecurityAPI) async {
        await reloadSettings(api)
        if let machine = try? await api.osSandboxStatus() { status = machine }
        if level == .app, let list = try? await api.projectShellOverrides() { overrides = list }
    }

    func set(_ key: ShellSettingKey, _ path: WritableKeyPath<ShellSettings, Bool>, to value: Bool, _ api: some ShellSecurityAPI) {
        settings?[keyPath: path] = value
        write([key.rawValue: value], followingApp: [], api)
    }

    func set(_ key: ShellSettingKey, _ path: WritableKeyPath<ShellSettings, String>, to value: String, _ api: some ShellSecurityAPI) {
        settings?[keyPath: path] = value
        write([key.rawValue: value], followingApp: [], api)
    }

    func followApp(_ key: SwitchKey, _ api: some ShellSecurityAPI) {
        write([:], followingApp: [key], api)
    }

    func waitUntilSaved() async { await writes.waitUntilIdle() }

    private func write(_ patch: [String: Any], followingApp keys: [SwitchKey], _ api: some ShellSecurityAPI) {
        pendingWrites += 1
        writes.enqueue { [weak self] in
            guard let self else { return }
            do {
                try await api.writeShellSettings(patch, followingApp: keys, at: level)
                failure = nil
            } catch {
                failure = String(localized: "Failed to save: \(error.localizedDescription)")
            }
            pendingWrites -= 1
            await reloadSettings(api)
        }
    }

    /// The runtime's values, unless an edit is still on its way there.
    private func reloadSettings(_ api: some ShellSecurityAPI) async {
        guard pendingWrites == 0 else { return }
        do {
            let next = try await api.shellSettings(at: level)
            if pendingWrites == 0 { settings = next }
        } catch {
            if settings == nil { failure = String(localized: "Failed to load settings: \(error.localizedDescription)") }
        }
    }
}
