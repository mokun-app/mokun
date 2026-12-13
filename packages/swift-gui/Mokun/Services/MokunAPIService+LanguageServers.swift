import Foundation

/// One configured language server as reported by `listLspServers`.
struct LspServerStatus: Identifiable, Equatable {
    let id: String
    let label: String
    let fileTypes: [String]
    let installed: Bool
    let commandPath: String?
    /// "project" | "managed" | "path" — nil when not installed.
    let source: String?
    let relevantForWorkspace: Bool
    let linterOnly: Bool
    /// "npm" servers install with one click; "manual" ones ship with a toolchain.
    let installMethod: String
    let manualCommand: String?
    let docsURL: String?

    var canInstallAutomatically: Bool { installMethod == "npm" }

    var sourceLabel: String? {
        switch source {
        case "project": return String(localized: "Project", comment: "Language server source")
        case "managed": return String(localized: "Installed by Mokun")
        case "path": return String(localized: "System", comment: "Language server source")
        default: return nil
        }
    }

    init?(raw: [String: Any]) {
        guard let id = raw["id"] as? String else { return nil }
        self.id = id
        label = raw["label"] as? String ?? id
        fileTypes = raw["fileTypes"] as? [String] ?? []
        installed = raw["installed"] as? Bool ?? false
        commandPath = raw["commandPath"] as? String
        source = raw["source"] as? String
        relevantForWorkspace = raw["relevantForWorkspace"] as? Bool ?? false
        linterOnly = raw["linterOnly"] as? Bool ?? false
        installMethod = raw["installMethod"] as? String ?? "manual"
        manualCommand = raw["manualCommand"] as? String
        docsURL = raw["docsUrl"] as? String
    }
}

extension MokunAPIService {
    func listLanguageServers() async throws -> [LspServerStatus] {
        guard
            let raw = try await performActionRaw(method: "listLspServers", params: [:])
                as? [String: Any],
            let servers = raw["servers"] as? [[String: Any]]
        else { return [] }
        return servers.compactMap(LspServerStatus.init(raw:))
    }

    struct LspInstallOutcome {
        let success: Bool
        let message: String
    }

    func installLanguageServer(id: String) async throws -> LspInstallOutcome {
        guard
            let raw = try await performActionRaw(
                method: "installLspServer", params: ["id": id], timeout: Self.longRunningActionTimeout)
                as? [String: Any]
        else {
            return LspInstallOutcome(success: false, message: String(localized: "No response from runtime."))
        }
        return LspInstallOutcome(
            success: raw["success"] as? Bool ?? false,
            message: raw["message"] as? String ?? ""
        )
    }
}
