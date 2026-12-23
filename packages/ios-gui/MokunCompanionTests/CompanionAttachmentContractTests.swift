import XCTest
@testable import MokunCompanion

/// Attachment-plane client contract: unified `attach` result, explicit ids on
/// send/edit, and sent-attachment chips decoded from store messages.
final class CompanionAttachmentContractTests: XCTestCase {
    private func data(_ json: String) -> Data { Data(json.utf8) }

    // MARK: - attach result

    func testAttachSuccessDecodesSummary() {
        let json = """
        {"id":"req-1","result":{"success":true,"id":"att-1","filename":"report.pdf",
         "attachment":{"id":"att-1","kind":"document","mediaClass":"document",
          "mediaType":"application/pdf","label":"report.pdf","originalPath":"/u/report.pdf",
          "bytes":1234,"sourceHash":"abc","status":"limited","chars":10,"unitCount":2,
          "extractionOutcome":"partial","limitation":{"code":"truncated","message":"Only the first pages were read."}}}}
        """
        guard case .attached(let summary) = AttachResult.decode(from: data(json), httpStatus: 200) else {
            return XCTFail("expected success")
        }
        XCTAssertEqual(summary.id, "att-1")
        XCTAssertEqual(summary.kind, "document")
        XCTAssertEqual(summary.bytes, 1234)
        XCTAssertTrue(summary.isLimited)
        XCTAssertEqual(summary.limitation?.message, "Only the first pages were read.")
        XCTAssertEqual(summary.iconName, "doc")
        XCTAssertEqual(summary.displayName, "report.pdf")
    }

    func testAttachLegacySuccessWithoutSummaryStillYieldsId() {
        let json = #"{"id":"r","result":{"success":true,"id":"att-2","filename":"a.jpg"}}"#
        XCTAssertEqual(
            AttachResult.decode(from: data(json), httpStatus: 200),
            .attached(AttachmentSummary(id: "att-2", label: "a.jpg"))
        )
    }

    func testAttachRejectionCarriesReason() {
        let json = """
        {"id":"r","result":{"success":false,"code":"too_large","reason":"File exceeds 36 MiB.","error":"File exceeds 36 MiB."}}
        """
        XCTAssertEqual(
            AttachResult.decode(from: data(json), httpStatus: 200),
            .rejected(code: "too_large", reason: "File exceeds 36 MiB.")
        )
    }

    func testAttachEnvelopeErrorAndMissingResultAreRejections() {
        let error = #"{"id":"r","error":{"code":400,"message":"IPC request id must be a non-empty string"}}"#
        guard case .rejected(_, let reason) = AttachResult.decode(from: data(error), httpStatus: 400) else {
            return XCTFail("expected rejection")
        }
        XCTAssertTrue(reason.contains("id"))

        // The old client treated any decodable JSON as success — an empty
        // result must not count.
        guard case .rejected = AttachResult.decode(from: data(#"{"id":"r"}"#), httpStatus: 200) else {
            return XCTFail("expected rejection")
        }
        guard case .rejected(let code, _) = AttachResult.decode(from: nil, httpStatus: 413) else {
            return XCTFail("expected rejection")
        }
        XCTAssertEqual(code, "too_large")
        guard case .rejected = AttachResult.decode(from: nil, httpStatus: nil) else {
            return XCTFail("expected rejection")
        }
    }

    func testStateAttachmentRowsDecodeAllKinds() throws {
        let json = """
        {"attachments":[
          {"id":"a","label":"cat.jpg","kind":"image","mediaClass":"image","status":"ready"},
          {"id":"b","label":"data.csv","kind":"document","mediaClass":"tabular","bytes":42},
          {"id":"c","label":"legacy"}
        ]}
        """
        let state = try JSONDecoder().decode(CompanionState.self, from: data(json))
        let rows = try XCTUnwrap(state.attachments)
        XCTAssertEqual(rows.map(\.iconName), ["photo", "tablecells", "doc"])
        XCTAssertEqual(rows[1].bytes, 42)
    }

    // MARK: - send / edit params + result

    func testSendParamsCarryExplicitAttachmentIds() {
        let params = CompanionAPI.sendMessageParams(
            text: "", attachmentIds: ["a", "b"], chatMcpServers: ["github"]
        )
        XCTAssertEqual(params["text"] as? String, "")
        XCTAssertEqual(params["attachments"] as? [String], ["a", "b"])
        XCTAssertEqual(params["chatMcpServers"] as? [String], ["github"])

        let bare = CompanionAPI.sendMessageParams(text: "hi", attachmentIds: [], chatMcpServers: [])
        XCTAssertEqual(bare["attachments"] as? [String], [])
        XCTAssertNil(bare["chatMcpServers"])
    }

    func testEditParamsOmitIdsToKeepOriginals() {
        let keep = CompanionAPI.editMessageParams(messageId: "m1", text: "t", attachmentIds: [])
        XCTAssertNil(keep["attachments"])
        let replace = CompanionAPI.editMessageParams(messageId: "m1", text: "t", attachmentIds: ["x"])
        XCTAssertEqual(replace["attachments"] as? [String], ["x"])
    }

    func testActionEnvelopeHasNonEmptyRequestId() {
        let envelope = CompanionAPI.actionEnvelope(method: "attach", params: ["filename": "a"])
        XCTAssertFalse((envelope["id"] as? String ?? "").isEmpty)
        XCTAssertEqual(envelope["method"] as? String, "attach")
    }

    func testSendResultDecodesMissingAttachments() {
        let json = """
        {"id":"r","result":{"success":false,"code":"attachment_missing",
         "reason":"An attachment is no longer available — please attach it again.","missing":["a"]}}
        """
        XCTAssertEqual(
            SendResult.decode(from: data(json)),
            .rejected(
                code: "attachment_missing",
                reason: "An attachment is no longer available — please attach it again.",
                missing: ["a"]
            )
        )
        XCTAssertEqual(SendResult.decode(from: data(#"{"id":"r","result":{"success":true,"queued":false}}"#)), .sent)
        guard case .rejected = SendResult.decode(from: nil) else { return XCTFail("expected rejection") }
    }

    func testARuntimeThatIsNotRunningLeavesTheMessageWaiting() {
        let asleep = data(#"{"error":"runtime_not_running","projectId":"p1"}"#)
        XCTAssertTrue(SendResult.decode(from: asleep, status: 503).isUnreachable)
        guard case .rejected(let code, _) = AttachResult.decode(from: asleep, httpStatus: 503) else {
            return XCTFail("expected rejection")
        }
        XCTAssertNil(code)
        XCTAssertFalse(SendResult.decode(from: data(#"{"error":"Not found"}"#), status: 404).isUnreachable)
        XCTAssertFalse(
            SendResult.decode(from: data(#"{"id":"r","error":{"code":500,"message":"boom"}}"#), status: 500).isUnreachable)
    }

    func testAReplyThatDoesNotSayTheMessageWasTakenOrRefusedLeavesItWaiting() {
        for status in [429, 502, 503, 504] {
            XCTAssertTrue(SendResult.decode(from: data(#"{"error":"later"}"#), status: status).isUnreachable, "\(status)")
        }
        XCTAssertTrue(SendResult.decode(from: data("<html>sign in</html>"), status: 200).isUnreachable)
    }

    func testOnlyPlainTextForTheSameComputerIsQueued() {
        let gone = SendResult.decode(from: nil)
        XCTAssertTrue(gone.queues(attachmentIds: [], editId: nil, leftHost: false))
        XCTAssertFalse(gone.queues(attachmentIds: [], editId: nil, leftHost: true))
        XCTAssertFalse(gone.queues(attachmentIds: ["a"], editId: nil, leftHost: false))
        XCTAssertFalse(gone.queues(attachmentIds: [], editId: "m1", leftHost: false))
    }

    // MARK: - transcript

    func testUserMessageDecodesAttachmentChips() throws {
        let json = """
        {"id":"u1","role":"user","text":"","createdAt":1,"order":1,
         "attachmentPaths":["/Users/me/uploads/chat/cat.jpg"],
         "documentAttachments":[{"id":"d1","filename":"spec.pdf","chars":1200,"sourceBytes":9000,
           "kind":"pdf","extractionOutcome":"complete"}]}
        """
        let message = try JSONDecoder().decode(ChatMessage.self, from: data(json))
        XCTAssertEqual(message.attachmentPaths, ["/Users/me/uploads/chat/cat.jpg"])
        XCTAssertEqual(message.documentAttachments?.first?.sourceBytes, 9000)
        XCTAssertEqual(message.attachmentChips.map(\.name), ["cat.jpg", "spec.pdf"])
        XCTAssertEqual(message.attachmentChips.map(\.iconName), ["photo", "doc"])
        XCTAssertEqual(message.attachmentChips.map(\.imagePath), ["/Users/me/uploads/chat/cat.jpg", nil])
    }

    /// The thumbnail fetches a picture by its ref and a tap opens it through the chat's file links: both must
    /// name the same file, for the chat-relative path the wire sends and for an absolute one.
    func testASentPictureOpensTheFileItsThumbnailShows() throws {
        for path in ["uploads/photo-1-1.jpg", "/Users/me/elsewhere/cat.jpg"] {
            let link = try XCTUnwrap(ChatFileLink.link(forPath: path))
            XCTAssertEqual(ChatFileLink.ref(for: link, base: ""), ChatFileLink.ref(forPath: path, base: ""), path)
        }
        XCTAssertEqual(ChatFileLink.ref(forPath: "uploads/photo-1-1.jpg", base: ""), "uploads/photo-1-1.jpg")
    }

    /// The field's Paste attaches pictures and files; text, a copied link and rich text (whose RTFD is a
    /// document type) paste as text.
    func testTheClipboardOffersFilesButNotText() {
        XCTAssertTrue(ClipboardFiles.holdsFiles(types: ["public.png"]))
        XCTAssertTrue(ClipboardFiles.holdsFiles(types: ["public.jpeg", "public.url"]))
        XCTAssertTrue(ClipboardFiles.holdsFiles(types: ["com.adobe.pdf"]))
        XCTAssertFalse(ClipboardFiles.holdsFiles(types: ["com.apple.flat-rtfd", "public.rtf", "public.utf8-plain-text"]))
        XCTAssertFalse(ClipboardFiles.holdsFiles(types: ["public.utf8-plain-text", "com.adobe.pdf"]))
        XCTAssertTrue(ClipboardFiles.holdsFiles(types: ["org.openxmlformats.wordprocessingml.document"]))
        XCTAssertTrue(ClipboardFiles.holdsFiles(types: ["com.apple.quicktime-movie"]))
        XCTAssertFalse(ClipboardFiles.holdsFiles(types: ["public.utf8-plain-text"]))
        XCTAssertFalse(ClipboardFiles.holdsFiles(types: ["public.url", "public.utf8-plain-text"]))
        XCTAssertFalse(ClipboardFiles.holdsFiles(types: []))
    }

    @MainActor
    func testASentPictureKeepsItsAspectInsideTheThumbnailBox() {
        XCTAssertEqual(SentImageThumbnail.fitted(CGSize(width: 4000, height: 3000)), CGSize(width: 200, height: 150))
        XCTAssertEqual(SentImageThumbnail.fitted(CGSize(width: 1200, height: 1600)), CGSize(width: 113, height: 150))
        XCTAssertEqual(SentImageThumbnail.fitted(CGSize(width: 80, height: 40)), CGSize(width: 80, height: 40), "never upscaled")
    }

    func testOversizePrecheck() {
        XCTAssertNil(CompanionAttachmentLimits.oversizeReason(
            bytes: CompanionAttachmentLimits.maxInlineBytes, filename: "a"))
        XCTAssertNotNil(CompanionAttachmentLimits.oversizeReason(
            bytes: CompanionAttachmentLimits.maxInlineBytes + 1, filename: "a"))
    }
}
