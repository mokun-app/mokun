import Foundation

// "Share my setup" bundles and Claude Code plugins installed from a GitHub URL.
// The runtime owns the format, secret findings, previews and installs
// (`backup/setup-bundle-*.ts`, `skills/registry/claude-plugin-installer.ts`);
// these are the wire shapes and calls.

struct SetupSkillCandidate: Decodable, Identifiable, Hashable, Sendable {
    let id: String
    let name: String
    let description: String?
}

struct SetupNamedCandidate: Decodable, Identifiable, Hashable, Sendable {
    let name: String
    var id: String { name }
}

struct SetupMcpCandidate: Decodable, Identifiable, Hashable, Sendable {
    let name: String
    let transport: String
    let url: String?
    let command: String?
    var id: String { name }
}

struct SetupHooksCandidate: Decodable, Hashable, Sendable {
    let commandCount: Int
}

struct SetupExportCandidates: Decodable, Sendable {
    let skills: [SetupSkillCandidate]
    let commands: [SetupNamedCandidate]
    let agents: [SetupNamedCandidate]
    let mcpServers: [SetupMcpCandidate]
    let hooks: SetupHooksCandidate?

    static let empty = SetupExportCandidates(skills: [], commands: [], agents: [], mcpServers: [], hooks: nil)
}

struct SetupSecretFinding: Decodable, Identifiable, Hashable, Sendable {
    let id: String
    let itemId: String
    let kind: String
    let itemName: String
    let location: String
    let blocked: Bool
    let message: String
}

struct SetupExportCounts: Decodable, Sendable {
    let skills: Int
    let commands: Int
    let agents: Int
    let mcpServers: Int
    let hooks: Bool
}

struct SetupExportResult: Decodable, Sendable {
    let success: Bool
    let status: String?
    let findings: [SetupSecretFinding]?
    let destinationPath: String?
    let counts: SetupExportCounts?
    let error: String?
}

struct SetupPreviewItem: Decodable, Identifiable, Hashable, Sendable {
    let id: String
    let kind: String
    let name: String
    let description: String?
    /// `new` / `unchanged` / `conflict`
    let status: String
    let detail: String?
    let warnings: [String]
}

struct SetupBundlePreview: Decodable, Sendable {
    let digest: String
    let name: String?
    let createdAt: String
    let items: [SetupPreviewItem]
}

struct SetupImportResult: Decodable, Sendable {
    struct Installed: Decodable, Sendable { let id: String; let kind: String; let name: String }
    struct ItemError: Decodable, Sendable { let id: String; let error: String }
    let success: Bool
    let installed: [Installed]?
    let unchanged: [String]?
    let skipped: [String]?
    let errors: [ItemError]?
    let error: String?
}

struct ClaudePluginComponent: Decodable, Hashable, Sendable {
    let kind: String
    let name: String
    let description: String?
}

struct ClaudePluginWarning: Decodable, Hashable, Sendable {
    let code: String
    let message: String
}

struct ClaudePluginSource: Decodable, Hashable, Sendable {
    let url: String
    let owner: String
    let repo: String
    let ref: String
    let dir: String
    let commit: String?
}

struct ClaudePluginPreview: Decodable, Sendable {
    struct Existing: Decodable, Sendable { let unchanged: Bool; let sameSource: Bool }
    let name: String
    let description: String?
    let version: String?
    let source: ClaudePluginSource
    let digest: String
    let components: [ClaudePluginComponent]
    let warnings: [ClaudePluginWarning]
    let existing: Existing?
}

struct MokunPlugin: Decodable, Identifiable, Hashable, Sendable {
    let name: String
    let version: String?
    let description: String?
    let source: ClaudePluginSource
    let installedAt: String
    let active: Bool
    var id: String { name }
}

/// The settings port — injected so the view models are testable without IPC.
@MainActor
protocol SetupSharing: AnyObject {
    func setupExportCandidates() async throws -> SetupExportCandidates
    func exportSetupBundle(
        destinationPath: String,
        selection: [String: Any],
        decisions: [String: String]
    ) async throws -> SetupExportResult
    func previewSetupBundle(archivePath: String) async throws -> SetupBundlePreview
    func importSetupBundle(
        archivePath: String,
        expectedDigest: String,
        skip: [String],
        replace: [String]
    ) async throws -> SetupImportResult
    func previewClaudePlugin(url: String) async throws -> ClaudePluginPreview
    func installClaudePlugin(url: String, expectedDigest: String) async throws -> (success: Bool, error: String?)
    func mokunPlugins() async throws -> [MokunPlugin]
    func uninstallMokunPlugin(name: String) async throws -> (success: Bool, error: String?)
}

enum SetupShareError: LocalizedError {
    case failed(String)
    var errorDescription: String? {
        switch self {
        case .failed(let message): return message
        }
    }
}

extension MokunAPIService: SetupSharing {
    private func setupCall<T: Decodable>(_ method: String, _ params: [String: Any], failFast: Bool = false) async throws -> T {
        let raw = try await performActionRaw(method: method, params: params) as? [String: Any] ?? [:]
        if failFast, raw["success"] as? Bool == false {
            throw SetupShareError.failed(raw["error"] as? String ?? "\(method) failed")
        }
        return try IpcJSON.decode(raw)
    }

    /// `{ success, <key>?, error? }` → the payload under `key`, or the runtime's error.
    private func setupPayload<T: Decodable>(_ method: String, _ params: [String: Any], key: String) async throws -> T {
        let raw = try await performActionRaw(method: method, params: params) as? [String: Any] ?? [:]
        if raw["success"] as? Bool == false {
            throw SetupShareError.failed(raw["error"] as? String ?? "\(method) failed")
        }
        return try IpcJSON.decode(raw[key] ?? [:])
    }

    func setupExportCandidates() async throws -> SetupExportCandidates {
        try await setupCall("listSetupExportCandidates", [:], failFast: true)
    }

    func exportSetupBundle(
        destinationPath: String,
        selection: [String: Any],
        decisions: [String: String]
    ) async throws -> SetupExportResult {
        var params: [String: Any] = ["destinationPath": destinationPath, "selection": selection]
        if !decisions.isEmpty { params["decisions"] = decisions }
        return try await setupCall("exportSetupBundle", params)
    }

    func previewSetupBundle(archivePath: String) async throws -> SetupBundlePreview {
        try await setupPayload("previewSetupBundle", ["archivePath": archivePath], key: "preview")
    }

    func importSetupBundle(
        archivePath: String,
        expectedDigest: String,
        skip: [String],
        replace: [String]
    ) async throws -> SetupImportResult {
        try await setupCall("importSetupBundle", [
            "archivePath": archivePath,
            "expectedDigest": expectedDigest,
            "skip": skip,
            "replace": replace
        ])
    }

    func previewClaudePlugin(url: String) async throws -> ClaudePluginPreview {
        try await setupPayload("previewClaudePlugin", ["url": url], key: "preview")
    }

    func installClaudePlugin(url: String, expectedDigest: String) async throws -> (success: Bool, error: String?) {
        let raw = try await performActionRaw(
            method: "installClaudePlugin",
            params: ["url": url, "expectedDigest": expectedDigest],
            timeout: Self.longRunningActionTimeout
        ) as? [String: Any] ?? [:]
        return (raw["success"] as? Bool ?? false, raw["error"] as? String)
    }

    func mokunPlugins() async throws -> [MokunPlugin] {
        try await setupPayload("listMokunPlugins", [:], key: "plugins")
    }

    func uninstallMokunPlugin(name: String) async throws -> (success: Bool, error: String?) {
        let raw = try await performActionRaw(
            method: "uninstallMokunPlugin",
            params: ["name": name]
        ) as? [String: Any] ?? [:]
        return (raw["success"] as? Bool ?? false, raw["error"] as? String)
    }
}
