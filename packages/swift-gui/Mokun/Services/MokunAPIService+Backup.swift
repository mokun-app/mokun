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
        /// Folder access outside a project that stays off until the user allows it.
        var pendingFolderGrants: [RestoredFolderGrant]?
        /// What an import could not read and left out.
        var unreadableChats: Int?
        var unreadableProjects: Int?
        var unreadableWorkplans: Int?
        var error: String?
        /// `password_required` / `wrong_password` when the archive needs (another) password.
        var errorCode: String?

        var needsPassword: Bool { errorCode == "password_required" || errorCode == "wrong_password" }

        var exportNotice: String? {
            redaction == "secrets"
                ? String(localized: "Text in chats that looks like a key or token was replaced with a placeholder.")
                : nil
        }

        /// One line naming how much could not be read; nil when everything could.
        var unreadableNotice: String? {
            var left: [String] = []
            if let count = unreadableChats, count > 0 { left.append(ImportCountText.chats(count)) }
            if let count = unreadableProjects, count > 0 { left.append(ImportCountText.projects(count)) }
            if let count = unreadableWorkplans, count > 0 { left.append(String(localized: "\(count) task plans")) }
            guard !left.isEmpty else { return nil }
            return String(localized: "Could not be read and left out: \(left.formatted(.list(type: .and, width: .standard))).")
        }

        /// What an import left out or changed beyond sessions: unreadable records, configuration that grants access,
        /// and decisions that were not carried over.
        var importNotice: String? {
            var parts: [String] = []
            if let unreadable = unreadableNotice { parts.append(unreadable) }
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

    func listRestoredFolderGrants() async throws -> RestoredFolderGrantsReply {
        try await restoredGrantsCall("listRestoredFolderGrants", params: [:])
    }

    func confirmRestoredFolderGrants(ids: [String]) async throws -> RestoredFolderGrantsReply {
        try await restoredGrantsCall("confirmRestoredFolderGrants", params: ["ids": ids])
    }

    func dropRestoredFolderGrants(ids: [String]) async throws -> RestoredFolderGrantsReply {
        try await restoredGrantsCall("dropRestoredFolderGrants", params: ["ids": ids])
    }

    /// A confirm that left entries behind answers `success: false` with the list, so the list is what counts.
    private func restoredGrantsCall(_ method: String, params: [String: Any]) async throws -> RestoredFolderGrantsReply {
        guard let raw = try await performActionRaw(method: method, params: params) as? [String: Any] else {
            throw APIError.decodingError
        }
        if raw["grants"] == nil, let message = raw["error"] as? String { throw APIError.serverError(message) }
        return try IpcJSON.decode(raw, decoder: decoder)
    }
}
