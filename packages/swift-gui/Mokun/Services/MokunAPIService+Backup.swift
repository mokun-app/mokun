import Foundation

/// Local zip backup of this Mac's Mokun data folder (`exportMokunBackup` / `importMokunBackup`).
extension MokunAPIService {
    struct MokunBackupResult: Decodable {
        var success: Bool
        var fileCount: Int?
        var bytes: Int?
        var importedSessions: Int?
        var skippedSessions: Int?
        var copiedFiles: Int?
        /// Workplan files written into project folders.
        var projectStateFiles: Int?
        /// Project folders the archive named that this Mac did not know; their plans wait under the data folder.
        var skippedProjectRoots: [String]?
        var encrypted: Bool?
        /// `secrets`: secret-looking chat text was replaced; `exact`: stored text kept.
        var redaction: String?
        /// Servers, permission rules and allowlists the archive wrote.
        var restoredConsentConfig: [String]?
        /// Trust / seal / accepted records in the archive; never applied, the asks reappear.
        var skippedDecisions: [String]?
        var error: String?
        /// `password_required` / `wrong_password` when the archive needs (another) password.
        var errorCode: String?

        var needsPassword: Bool { errorCode == "password_required" || errorCode == "wrong_password" }

        var exportNotice: String? {
            redaction == "secrets"
                ? String(localized: "Text in chats that looks like a key or token was replaced with a placeholder.")
                : nil
        }

        /// What an import changed beyond sessions: configuration that grants access, and decisions that were not carried over.
        var importNotice: String? {
            var parts: [String] = []
            if let restored = restoredConsentConfig, !restored.isEmpty {
                parts.append(String(localized: "Restored from the archive: \(restored.joined(separator: ", "))."))
            }
            if let skipped = skippedDecisions, !skipped.isEmpty {
                parts.append(String(localized: "\(skipped.count) earlier trust decisions were not applied; Mokun asks again."))
            }
            return parts.isEmpty ? nil : parts.joined(separator: " ")
        }
    }

    func exportMokunBackup(
        destinationPath: String,
        includeLogs: Bool,
        includeTraces: Bool,
        includeLsp: Bool = false,
        password: String? = nil
    ) async throws -> MokunBackupResult {
        var params: [String: Any] = [
            "destinationPath": destinationPath,
            "includeLogs": includeLogs,
            "includeTraces": includeTraces,
            "includeLsp": includeLsp
        ]
        if let password, !password.isEmpty { params["password"] = password }
        guard let raw = try await performActionRaw(method: "exportMokunBackup", params: params, timeout: Self.longRunningActionTimeout) as? [String: Any] else {
            return MokunBackupResult(success: false, error: String(localized: "No response"))
        }
        return try IpcJSON.decode(raw, decoder: decoder) as MokunBackupResult
    }

    func importMokunBackup(archivePath: String, mode: String, password: String? = nil) async throws -> MokunBackupResult {
        var params: [String: Any] = ["archivePath": archivePath, "mode": mode]
        if let password, !password.isEmpty { params["password"] = password }
        guard let raw = try await performActionRaw(method: "importMokunBackup", params: params, timeout: Self.longRunningActionTimeout) as? [String: Any] else {
            return MokunBackupResult(success: false, error: String(localized: "No response"))
        }
        return try IpcJSON.decode(raw, decoder: decoder) as MokunBackupResult
    }
}
