import Foundation

/// Whose shell settings a page shows: the app's, the open code project's, or a chat project's.
enum ShellSecurityLevel: Hashable, Sendable {
    case app
    case code
    case chat(root: String)

    /// The project whose grants the page lists; nil for the app's.
    var grantsRoot: String? {
        switch self {
        case .app: return nil
        case .code: return MokunAPIService.codeProjectKey
        case .chat(let root): return root
        }
    }

    /// The project whose switches the page shows. One chat runtime runs the commands of every chat project in one
    /// sandbox, so a chat project shows the app's.
    var settingsRoot: String? { self == .code ? MokunAPIService.codeProjectKey : nil }

    var decidesSandbox: Bool {
        if case .chat = self { return false }
        return true
    }
}

/// The settings behind Shell & security, read for one level.
struct ShellSettings: Equatable, Sendable {
    var autoApprove = false
    var sandboxMode = "prefer"
    var fullNetwork = false
    var localServers = true
    var dockerAccess = false
    var projectFiles = "workspace-write"
    var npmIgnoreScripts = true

    static func decode(from result: Any?) -> ShellSettings? {
        guard let dict = result as? [String: Any] else { return nil }
        var settings = ShellSettings()
        func flag(_ key: ShellSettingKey, _ path: WritableKeyPath<ShellSettings, Bool>) {
            if let value = dict[key.rawValue] as? Bool { settings[keyPath: path] = value }
        }
        func choice(_ key: ShellSettingKey, _ path: WritableKeyPath<ShellSettings, String>) {
            if let value = dict[key.rawValue] as? String { settings[keyPath: path] = value }
        }
        flag(.autoApprove, \.autoApprove)
        choice(.sandboxMode, \.sandboxMode)
        flag(.fullNetwork, \.fullNetwork)
        flag(.localServers, \.localServers)
        flag(.dockerAccess, \.dockerAccess)
        choice(.projectFiles, \.projectFiles)
        flag(.npmIgnoreScripts, \.npmIgnoreScripts)
        return settings
    }
}

/// One setting of the page under its wire key.
enum ShellSettingKey: String, Sendable {
    case autoApprove = "shellAutoApprove"
    case sandboxMode = "shellOsSandboxMode"
    case fullNetwork = "shellSandboxFullNetwork"
    case localServers = "shellSandboxLocalServers"
    case dockerAccess = "shellSandboxDockerAccess"
    case projectFiles = "shellSandboxFilesystem"
    case npmIgnoreScripts

    /// The switch a project can leave to the app; nil for a setting only a project has.
    var switchKey: SwitchKey? { SwitchKey(rawValue: rawValue) }
}

/// Whether this Mac can sandbox commands (runtime `getOsSandboxStatus`).
struct OsSandboxStatus: Equatable, Sendable {
    let ready: Bool
}

/// The line under the Sandbox row: what the chosen mode means here, right now.
struct SandboxStatusLine: Equatable {
    enum Tone: Equatable { case good, neutral, warning }

    let text: String
    let tone: Tone

    /// Nil until the runtime has said whether it can sandbox.
    static func make(_ sandbox: SandboxModePresentation, status: OsSandboxStatus?, autoApprove: Bool) -> SandboxStatusLine? {
        if let reason = sandbox.lockReason { return SandboxStatusLine(text: reason, tone: .neutral) }
        if sandbox.shown == "off" {
            return SandboxStatusLine(
                text: autoApprove
                    ? String(localized: "Commands have full access.")
                    : String(localized: "Commands have full access. Mokun asks before new commands."),
                tone: .warning
            )
        }
        guard let status else { return nil }
        if status.ready { return SandboxStatusLine(text: String(localized: "Active on this Mac"), tone: .good) }
        if sandbox.shown == "require" {
            return SandboxStatusLine(text: String(localized: "Not available here. Mokun runs no commands."), tone: .warning)
        }
        return SandboxStatusLine(
            text: autoApprove
                ? String(localized: "Not available here. Commands have full access.")
                : String(localized: "Not available here. Mokun asks before new commands."),
            tone: .warning
        )
    }
}

/// A project that decides some of the shell switches itself (runtime `listProjectOverrides`).
struct ProjectShellOverrides: Equatable, Identifiable, Sendable {
    let name: String
    let workspaceRoot: String
    let summary: String
    var id: String { workspaceRoot }

    /// The projects of the answer that differ in a shell switch.
    static func decodeList(from result: Any?) -> [ProjectShellOverrides] {
        let rows = (result as? [String: Any])?["projects"] as? [[String: Any]] ?? []
        return rows.compactMap { row in
            guard let name = row["name"] as? String, let root = row["workspaceRoot"] as? String,
                  let switches = row["switches"] as? [String: Any] else { return nil }
            let facts = describe(switches)
            return facts.isEmpty ? nil : ProjectShellOverrides(name: name, workspaceRoot: root, summary: facts.joined(separator: " · "))
        }
    }

    private static func describe(_ switches: [String: Any]) -> [String] {
        let sandbox: String? = switch switches[ShellSettingKey.sandboxMode.rawValue] as? String {
        case "off": String(localized: "Sandbox off")
        case "prefer": String(localized: "Sandbox when available")
        case "require": String(localized: "Sandbox always")
        default: nil
        }
        let network = (switches[ShellSettingKey.fullNetwork.rawValue] as? Bool).map {
            $0 ? String(localized: "Internet access on") : String(localized: "Internet access off")
        }
        let servers = (switches[ShellSettingKey.localServers.rawValue] as? Bool).map {
            $0 ? String(localized: "Local servers on") : String(localized: "Local servers off")
        }
        let asking = (switches[ShellSettingKey.autoApprove.rawValue] as? Bool).map {
            $0 ? String(localized: "Runs every command without asking") : String(localized: "Asks before new commands")
        }
        return [sandbox, network, servers, asking].compactMap { $0 }
    }
}
