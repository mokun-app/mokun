import Foundation

/// Outcome of the unified `attach` action (`attachImage` / `attachDocument`
/// are runtime aliases with the identical result shape).
enum AttachActionOutcome {
    case attached(StoreAttachment)
    /// `{ success: false, code, reason }` — `reason` is user-facing copy.
    case rejected(code: String?, reason: String)

    static func parse(_ raw: Any?, decoder: JSONDecoder = JSONDecoder()) -> AttachActionOutcome {
        guard let dict = raw as? [String: Any] else {
            return .rejected(code: nil, reason: String(localized: "The runtime returned no attachment result."))
        }
        if dict["success"] as? Bool == false {
            let reason = (dict["reason"] as? String) ?? (dict["error"] as? String)
                ?? String(localized: "The attachment was rejected.")
            return .rejected(code: dict["code"] as? String, reason: reason)
        }
        if let summary = dict["attachment"] as? [String: Any],
           let attachment: StoreAttachment = try? IpcJSON.decode(summary, decoder: decoder),
           !attachment.id.isEmpty {
            return .attached(attachment)
        }
        // Pre-unification runtimes answered with top-level `id` + `filename` only.
        if let id = dict["id"] as? String, !id.isEmpty {
            return .attached(StoreAttachment(id: id, label: dict["filename"] as? String ?? "", originalPath: nil))
        }
        return .rejected(code: nil, reason: String(localized: "The runtime returned an unreadable attachment result."))
    }
}

extension MokunAPIService {
    /// Attach a file by path. The runtime classifies it by content and makes
    /// its own durable copy — send the ORIGINAL path, never a staged copy.
    /// `filename` overrides the label (used for pasted bytes).
    /// `sessionId` names the chat the attachment belongs to when it is not the displayed one.
    func attach(path: String, filename: String? = nil, sessionId: String? = nil) async throws -> AttachActionOutcome {
        var params: [String: Any] = ["path": path]
        if let filename, !filename.isEmpty { params["filename"] = filename }
        return AttachActionOutcome.parse(
            try await performActionRaw(method: "attach", params: params, sessionId: sessionId),
            decoder: decoder
        )
    }

    /// Kind-agnostic detach of a pending attachment id.
    func detach(id: String) async throws -> Bool {
        try await performAction(method: "detach", params: ["id": id])
    }
}
