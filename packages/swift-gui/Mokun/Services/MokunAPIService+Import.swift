// Services/MokunAPIService+Import.swift
// The import calls (`previewImport`, `commitImport`, `undoImport`, `getImportStatus`). Local to the
// Mac: a path names a file here, and nothing is stored before `commitImport`.

import Foundation

/// What the review sends back: only the reviewed choice, never the whole preview.
struct ImportCommitRequest: Sendable {
    var previewId: String
    var profile: ImportProfile?
    var style: ImportStyle?
    var memories: [(id: String, text: String)] = []
    var projectIds: [String] = []
    var chats: ImportChatChoice = .leaveOut
    var rememberGeneralChats: Bool?
    var learn: (provider: String, model: String)?

    var wireParams: [String: Any] {
        var params: [String: Any] = [
            "previewId": previewId,
            "memories": memories.map { ["id": $0.id, "text": $0.text] },
            "projectIds": projectIds,
            "chats": chats.rawValue
        ]
        if let profile, !profile.isEmpty, let object = Self.object(profile) { params["profile"] = object }
        if let style, !style.isEmpty, let object = Self.object(style) { params["style"] = object }
        if let rememberGeneralChats { params["rememberGeneralChats"] = rememberGeneralChats }
        if let learn { params["learn"] = ["provider": learn.provider, "model": learn.model] }
        return params
    }

    private static func object<T: Encodable>(_ value: T) -> [String: Any]? {
        guard let data = try? JSONEncoder().encode(value) else { return nil }
        return (try? JSONSerialization.jsonObject(with: data)) as? [String: Any]
    }
}

extension MokunAPIService {
    private static func refusal(_ raw: [String: Any]) -> ImportRefusal {
        ImportRefusal(
            code: raw["code"] as? String ?? "invalid",
            message: raw["error"] as? String ?? String(localized: "The import could not be read.")
        )
    }

    /// Read a pasted list or picked exports into a preview; `sort` asks the chat's model to sort it.
    func previewImport(
        pasteText: String?, pasteApp: ImportApp?, paths: [String]?, sort: Bool
    ) async throws -> ImportPreviewOutcome {
        var params: [String: Any] = ["sort": sort]
        if let pasteText {
            var paste: [String: Any] = ["text": pasteText]
            if let pasteApp { paste["app"] = pasteApp.rawValue }
            params["paste"] = paste
        }
        if let paths { params["paths"] = paths }
        let raw = try await performActionRaw(
            method: "previewImport", params: params, timeout: Self.longRunningActionTimeout
        ) as? [String: Any] ?? [:]
        guard raw["success"] as? Bool == true else { return .refused(Self.refusal(raw)) }
        return .preview(try IpcJSON.decode(raw))
    }

    func commitImport(_ request: ImportCommitRequest) async throws -> ImportCommitOutcome {
        let raw = try await performActionRaw(
            method: "commitImport", params: request.wireParams, timeout: Self.longRunningActionTimeout
        ) as? [String: Any] ?? [:]
        guard raw["success"] as? Bool == true else { return .refused(Self.refusal(raw)) }
        return .committed(try IpcJSON.decode(raw))
    }

    func undoImport(batchId: String) async throws -> ImportUndoResult {
        let raw = try await performActionRaw(method: "undoImport", params: ["batchId": batchId]) as? [String: Any] ?? [:]
        return ImportUndoResult(
            success: raw["success"] as? Bool == true,
            error: raw["error"] as? String,
            kept: try raw["kept"].map { try IpcJSON.decode($0) }
        )
    }

    func importStatus() async throws -> ImportStatus {
        let raw = try await performActionRaw(method: "getImportStatus", params: [:]) as? [String: Any] ?? [:]
        return try IpcJSON.decode(raw)
    }
}
