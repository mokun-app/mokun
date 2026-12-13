import UIKit

/// How a `sendArtifactComments` call ended.
enum DesignSendReply: Equatable {
    /// Sent; the pins as the runtime now has them.
    case sent(DesignComments?)
    /// Not sent, with the runtime's reason in the user's language when it gave one.
    case refused(String?)

    static func decode(reply data: Data?) -> DesignSendReply {
        struct Body: Decodable { let success: Bool?; let error: String? }
        struct Reply: Decodable { let result: Body? }
        guard let data, let body = (try? JSONDecoder().decode(Reply.self, from: data))?.result else { return .refused(nil) }
        guard body.success == true else { return .refused(body.error) }
        return .sent(DesignComments.decode(reply: data))
    }
}

/// The Design tab's read and comment calls the phone uses. Pages are always addressed by the chat that owns them.
extension CompanionAPI {
    /// Every artifact folder of the design project `chatId` belongs to; nil when the Mac did not answer.
    func listDesignUnits(chatId: String) async -> [DesignUnit]? {
        guard let reply = await rawAction(
            "listChatArtifactPreviews", params: ["sessionId": chatId, "scope": "project"], sessionId: chatId),
              reply.status == 200 else { return nil }
        return DesignListing.decodeUnits(reply: reply.data)
    }

    /// A page's picture (base64 JPEG from the Mac's renderer); nil without one.
    func designThumbnail(sessionId: String, ref: String) async -> UIImage? {
        struct Body: Decodable { let jpegBase64: String? }
        struct Reply: Decodable { let result: Body? }
        guard let reply = await rawAction(
            "getDesignPageThumbnail", params: ["sessionId": sessionId, "path": ref], sessionId: sessionId),
              reply.status == 200,
              let base64 = (try? JSONDecoder().decode(Reply.self, from: reply.data))?.result?.jpegBase64,
              let data = Data(base64Encoded: base64) else { return nil }
        return UIImage(data: data)
    }

    func listDesignComments(sessionId: String, path: String) async -> DesignComments? {
        guard let reply = await rawAction(
            "listArtifactComments", params: ["sessionId": sessionId, "path": path], sessionId: sessionId),
              reply.status == 200 else { return nil }
        return DesignComments.decode(reply: reply.data)
    }

    /// Adds a page-level comment. A write built on a stale revision is tried once more on the revision the Mac
    /// answered with; nil when the comment was not saved.
    func addDesignComment(sessionId: String, path: String, baseRevision: Int, text: String) async -> DesignComments? {
        var revision = baseRevision
        for _ in 0..<2 {
            guard let reply = await rawAction(
                "updateArtifactComments",
                params: ["sessionId": sessionId, "path": path, "baseRevision": revision, "ops": DesignComments.addOp(text: text)],
                sessionId: sessionId), reply.status == 200 else { return nil }
            if DesignComments.isConflict(reply: reply.data) {
                guard let current = DesignComments.decode(reply: reply.data) else { return nil }
                revision = current.revision
                continue
            }
            return DesignComments.decode(reply: reply.data)
        }
        return nil
    }

    /// Sends the page's comments (`pinIds`: only those) into the design's chat, where Mokun works on them. A retry of
    /// the same send carries the same `clientMessageId`, so it never reaches the chat twice.
    func sendDesignComments(
        sessionId: String, path: String, pinIds: [String]?, clientMessageId: String = UUID().uuidString
    ) async -> DesignSendReply {
        var params: [String: Any] = ["sessionId": sessionId, "path": path, "clientMessageId": clientMessageId]
        if let pinIds { params["pinIds"] = pinIds }
        let reply = await rawAction("sendArtifactComments", params: params, sessionId: sessionId)
        return DesignSendReply.decode(reply: reply?.data)
    }
}
