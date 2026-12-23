import Foundation

// Attachment-plane client contract (runtime `attach` / `detach` / `sendMessage`
// with explicit ids). The runtime classifies by content and owns every limit;
// the companion only pre-checks size for UX and never decides the kind.

/// Client-side mirrors of the runtime's `ATTACHMENT_LIMITS` — used only to
/// fail fast before base64-encoding a huge file on the phone. Pinned to the
/// runtime by `limits` in `contracts/attachment-wire.json`
/// (`CompanionAttachmentWireContractTests`).
enum CompanionAttachmentLimits {
    /// Largest decoded inline payload the action endpoint accepts.
    static let maxInlineBytes = 36 * 1024 * 1024
    static let maxPerMessage = 20

    static func formattedMaxInline() -> String {
        ByteCountFormatter.string(fromByteCount: Int64(maxInlineBytes), countStyle: .file)
    }

    /// User-readable reason when a file is too big to upload inline; nil when fine.
    static func oversizeReason(bytes: Int, filename: String) -> String? {
        guard bytes > maxInlineBytes else { return nil }
        let size = ByteCountFormatter.string(fromByteCount: Int64(bytes), countStyle: .file)
        return "\(filename) is \(size) — the phone can send up to \(formattedMaxInline()) per file."
    }
}

struct AttachmentLimitation: Codable, Hashable {
    let code: String?
    let message: String?
}

/// Runtime `AttachmentSummary` (attach result) — also decodes the thinner
/// `state.attachments` rows, which carry only id + label for sure.
struct AttachmentSummary: Codable, Hashable, Identifiable {
    let id: String
    var kind: String? = nil
    var mediaClass: String? = nil
    var mediaType: String? = nil
    var label: String? = nil
    var originalPath: String? = nil
    var bytes: Int? = nil
    var sourceHash: String? = nil
    var status: String? = nil
    var chars: Int? = nil
    var unitCount: Int? = nil
    var extractionOutcome: String? = nil
    var limitation: AttachmentLimitation? = nil

    var displayName: String {
        if let label, !label.isEmpty { return label }
        if let originalPath, !originalPath.isEmpty {
            return (originalPath as NSString).lastPathComponent
        }
        return kind == "image" ? "image" : "file"
    }

    var isLimited: Bool { status == "limited" }
    var iconName: String { attachmentIconName(kind: kind, mediaClass: mediaClass) }
}

/// `state.attachments` rows share the summary shape (all but id optional).
typealias PendingAttachment = AttachmentSummary

/// SF Symbol for an attachment chip — kind first, media class refines documents.
func attachmentIconName(kind: String?, mediaClass: String?) -> String {
    if kind == "image" || mediaClass == "image" { return "photo" }
    switch mediaClass {
    case "tabular": return "tablecells"
    case "archive": return "doc.zipper"
    case "audio": return "waveform"
    case "video": return "film"
    default: return "doc"
    }
}

/// Unified result of `attach` (and its `attachImage` / `attachDocument` aliases).
enum AttachResult: Equatable {
    case attached(AttachmentSummary)
    case rejected(code: String?, reason: String)

    /// Decode the `/api/action` envelope `{ id, result } | { id, error }`.
    /// Anything that is not an explicit success with a summary is a rejection
    /// with a user-readable reason — never a silent success.
    static func decode(from data: Data?, httpStatus: Int?) -> AttachResult {
        if httpStatus == 413 {
            return .rejected(code: "too_large", reason: String(localized: "That file is too large to send from the phone."))
        }
        guard let data, !CompanionAPI.isNotTaken(status: httpStatus) else {
            return .rejected(code: nil, reason: String(localized: "Could not reach the \(HostKind.current.name) to upload the attachment."))
        }
        struct Payload: Decodable {
            let success: Bool?
            let id: String?
            let filename: String?
            let attachment: AttachmentSummary?
            let code: String?
            let reason: String?
            let error: String?
        }
        guard let envelope = try? JSONDecoder().decode(ActionResponse<Payload>.self, from: data) else {
            if CompanionAPI.carriesError(data) {
                return .rejected(code: nil, reason: String(localized: "The \(HostKind.current.name) rejected the attachment."))
            }
            return .rejected(code: nil, reason: String(localized: "The \(HostKind.current.name) sent an unreadable reply to the upload."))
        }
        if let error = envelope.error {
            return .rejected(code: nil, reason: error.message ?? String(localized: "The \(HostKind.current.name) rejected the attachment."))
        }
        guard let payload = envelope.result else {
            return .rejected(code: nil, reason: String(localized: "The \(HostKind.current.name) rejected the attachment."))
        }
        if payload.success == true {
            if let summary = payload.attachment { return .attached(summary) }
            if let id = payload.id {
                return .attached(AttachmentSummary(id: id, label: payload.filename))
            }
        }
        return .rejected(
            code: payload.code,
            reason: payload.reason ?? payload.error ?? String(localized: "The \(HostKind.current.name) rejected the attachment.")
        )
    }
}

/// Result of `sendMessage` / `editUserMessage`.
enum SendResult: Equatable {
    case sent
    case rejected(code: String?, reason: String, missing: [String])

    static func decode(from data: Data?, status: Int? = nil) -> SendResult {
        guard let data, !CompanionAPI.isNotTaken(status: status) else {
            return .rejected(code: unreachableCode, reason: String(localized: "Could not reach the \(HostKind.current.name) — message not sent."), missing: [])
        }
        struct Payload: Decodable {
            let success: Bool?
            let code: String?
            let reason: String?
            let missing: [String]?
        }
        guard let envelope = try? JSONDecoder().decode(ActionResponse<Payload>.self, from: data) else {
            if CompanionAPI.carriesError(data) {
                return .rejected(code: nil, reason: String(localized: "The \(HostKind.current.name) rejected the message."), missing: [])
            }
            // Whether it arrived is unknown: it goes again under the same client message id.
            return .rejected(code: unreachableCode, reason: String(localized: "The \(HostKind.current.name) sent an unreadable reply."), missing: [])
        }
        if let error = envelope.error {
            return .rejected(code: nil, reason: error.message ?? String(localized: "The \(HostKind.current.name) rejected the message."), missing: [])
        }
        // Older runtimes answer some actions without a `success` flag; only an
        // explicit `false` is a rejection.
        guard let payload = envelope.result, payload.success == false else { return .sent }
        return .rejected(
            code: payload.code,
            reason: payload.reason ?? String(localized: "The \(HostKind.current.name) rejected the message."),
            missing: payload.missing ?? []
        )
    }
}

/// `/api/action` response envelope (`IpcResponse`).
struct ActionResponse<T: Decodable>: Decodable {
    struct ActionError: Decodable {
        let code: Int?
        let message: String?
    }
    let result: T?
    let error: ActionError?
}

/// Document chip stored on a sent user message (`StoreDocumentAttachment`).
struct MessageDocumentAttachment: Codable, Hashable {
    let id: String?
    let filename: String?
    var originalPath: String? = nil
    var sourceBytes: Int? = nil
    var kind: String? = nil
    var detectedMediaType: String? = nil
}

/// One compact chip on a sent user message, image or document.
struct MessageAttachmentChip: Hashable, Identifiable {
    let id: String
    let name: String
    let iconName: String
    /// The picture's path on the Mac; nil for a document.
    var imagePath: String? = nil
}

extension ChatMessage {
    /// Images (`attachmentPaths`) then documents, as display chips.
    var attachmentChips: [MessageAttachmentChip] {
        var chips: [MessageAttachmentChip] = []
        for (index, path) in (attachmentPaths ?? []).enumerated() {
            chips.append(MessageAttachmentChip(
                id: "img-\(index)-\(path)",
                name: (path as NSString).lastPathComponent,
                iconName: "photo",
                imagePath: path
            ))
        }
        for (index, doc) in (documentAttachments ?? []).enumerated() {
            let name = doc.filename
                ?? doc.originalPath.map { ($0 as NSString).lastPathComponent }
                ?? "document"
            chips.append(MessageAttachmentChip(
                id: "doc-\(index)-\(doc.id ?? name)",
                name: name,
                iconName: "doc"
            ))
        }
        return chips
    }
}

extension CompanionAPI {
    /// `sendMessage` params — the client always names its own attachment ids
    /// (the runtime no longer sweeps in "all pending").
    nonisolated static func sendMessageParams(
        text: String, attachmentIds: [String], chatMcpServers: [String],
        clientMessageId: String? = nil
    ) -> [String: Any] {
        var params: [String: Any] = ["text": text, "attachments": attachmentIds]
        if let clientMessageId { params["clientMessageId"] = clientMessageId }
        if !chatMcpServers.isEmpty { params["chatMcpServers"] = chatMcpServers }
        return params
    }

    /// `editUserMessage` params. Without new ids the runtime keeps the
    /// original message's attachments.
    nonisolated static func editMessageParams(
        messageId: String, text: String, attachmentIds: [String]
    ) -> [String: Any] {
        var params: [String: Any] = ["messageId": messageId, "text": text]
        if !attachmentIds.isEmpty { params["attachments"] = attachmentIds }
        return params
    }
}
