import XCTest
@testable import Mokun

final class ChatInputDraftTests: XCTestCase {
    func testBuildSendsOneKindAgnosticIdListInChipOrder() {
        let draft = ChatInputDraftBuilder.build(
            inputText: "  /review src/App.swift  ",
            attachments: [
                attachment(kind: .image, ipcId: "img-1"),
                attachment(kind: .document, ipcId: "doc-1"),
                attachment(kind: .image, ipcId: "img-2"),
                attachment(kind: .document, ipcId: nil)
            ],
            commands: ComposerSlashCommand.forSurface(.code)
        )

        XCTAssertEqual(draft.text, "/review src/App.swift")
        XCTAssertEqual(draft.commandHint?.id, "review")
        XCTAssertEqual(draft.attachmentIds, ["img-1", "doc-1", "img-2"])
        XCTAssertEqual(draft.attachmentsForRequest, ["img-1", "doc-1", "img-2"])
    }

    func testAttachmentOnlyDraftCarriesOptimisticMedia() {
        var image = attachment(kind: .document, ipcId: nil, label: "shot")
        image.confirm(StoreAttachment(
            id: "a1", label: "shot", originalPath: "/durable/a1.png", kind: "image"
        ))
        var document = attachment(kind: .image, ipcId: nil, label: "report.pdf")
        document.confirm(StoreAttachment(
            id: "a2", label: "report.pdf", originalPath: "/durable/a2.pdf", kind: "document", chars: 1200
        ))

        let draft = ChatInputDraftBuilder.build(inputText: "  ", attachments: [image, document], commands: [])

        XCTAssertTrue(draft.canSend)
        XCTAssertEqual(draft.text, "")
        XCTAssertEqual(draft.optimisticImagePaths, ["/durable/a1.png"], "runtime kind wins over the local guess")
        XCTAssertEqual(draft.optimisticDocuments.map(\.id), ["a2"])
        XCTAssertEqual(draft.optimisticDocuments.first?.chars, 1200)
    }

    func testCanSendRequiresConnectionAndEitherTextOrReadyAttachments() {
        XCTAssertFalse(ChatInputDraftBuilder.canSend(inputText: "   ", attachments: [], isConnected: true))
        XCTAssertFalse(ChatInputDraftBuilder.canSend(inputText: "hello", attachments: [], isConnected: false))
        XCTAssertTrue(ChatInputDraftBuilder.canSend(inputText: "hello", attachments: [], isConnected: true))
        XCTAssertFalse(ChatInputDraftBuilder.canSend(
            inputText: "   ",
            attachments: [attachment(kind: .document, ipcId: nil)],
            isConnected: true
        ))
        XCTAssertTrue(ChatInputDraftBuilder.canSend(
            inputText: "   ",
            attachments: [attachment(kind: .document, ipcId: "doc-1")],
            isConnected: true
        ))
    }

    func testRestoreDropsOnlyExpiredAttachments() {
        let kept = attachment(kind: .image, ipcId: "a1")
        let expired = attachment(kind: .document, ipcId: "a2")
        let restored = ChatInputDraftBuilder.restorableAttachments([kept, expired], missingIds: ["a2"])
        XCTAssertEqual(restored.map(\.ipcId), ["a1"])
        XCTAssertEqual(ChatInputDraftBuilder.restorableAttachments([kept, expired], missingIds: []).count, 2)
    }

    func testConfirmTakesRuntimeKindAndLimitation() {
        var pending = attachment(kind: .image, ipcId: nil, label: "scan.pdf")
        pending.confirm(StoreAttachment(
            id: "a9", label: "scan.pdf", originalPath: "/durable/a9.pdf", kind: "document",
            mediaClass: "document", status: "limited",
            limitation: AttachmentLimitation(code: "no_text", message: "No text layer")
        ))
        XCTAssertEqual(pending.ipcId, "a9")
        XCTAssertEqual(pending.kind, .document)
        XCTAssertNil(pending.thumbnail)
        XCTAssertEqual(pending.limitationMessage, "No text layer")
        XCTAssertEqual(pending.displayPath, "/durable/a9.pdf")
    }

    // MARK: - Result decoding

    func testAttachResultDecodesUnifiedSummary() {
        let raw: [String: Any] = [
            "success": true, "id": "att-1", "filename": "a.xlsx",
            "attachment": [
                "id": "att-1", "kind": "document", "mediaClass": "tabular",
                "mediaType": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
                "label": "a.xlsx", "originalPath": "/durable/a.xlsx", "bytes": 2048,
                "sourceHash": "abc", "status": "limited", "chars": 900, "unitCount": 2,
                "extractionOutcome": "partial",
                "limitation": ["code": "truncated", "message": "Only the first sheet was read"]
            ]
        ]
        guard case .attached(let summary) = AttachActionOutcome.parse(raw) else {
            return XCTFail("Expected an attached outcome")
        }
        XCTAssertEqual(summary.id, "att-1")
        XCTAssertEqual(summary.kind, "document")
        XCTAssertEqual(summary.mediaClass, "tabular")
        XCTAssertEqual(summary.bytes, 2048)
        XCTAssertTrue(summary.isLimited)
        XCTAssertEqual(summary.limitation?.message, "Only the first sheet was read")
    }

    func testAttachResultSurfacesRuntimeRejectionReason() {
        let raw: [String: Any] = [
            "success": false, "code": "attachment_too_large",
            "reason": "This file is 80 MB — the limit is 64 MB.", "error": "This file is 80 MB — the limit is 64 MB."
        ]
        guard case .rejected(let code, let reason) = AttachActionOutcome.parse(raw) else {
            return XCTFail("Expected a rejection, not a decode failure")
        }
        XCTAssertEqual(code, "attachment_too_large")
        XCTAssertEqual(reason, "This file is 80 MB — the limit is 64 MB.")
    }

    func testAttachResultAcceptsLegacyTopLevelIdAndRejectsGarbage() {
        guard case .attached(let legacy) = AttachActionOutcome.parse(["success": true, "id": "x", "filename": "f.pdf"]) else {
            return XCTFail("Expected legacy id/filename to decode")
        }
        XCTAssertEqual(legacy.id, "x")
        XCTAssertEqual(legacy.label, "f.pdf")
        guard case .rejected = AttachActionOutcome.parse(nil) else { return XCTFail("nil must not attach") }
        guard case .rejected = AttachActionOutcome.parse(["success": true]) else { return XCTFail("no id must not attach") }
    }

    func testStateAttachmentRowsDecodeLeniently() throws {
        let minimal = try JSONDecoder().decode(
            StoreAttachment.self,
            from: Data(#"{"id":"a","label":"b.png","originalPath":null}"#.utf8)
        )
        XCTAssertNil(minimal.kind)
        XCTAssertFalse(minimal.isLimited)
        let full = try JSONDecoder().decode(
            StoreAttachment.self,
            from: Data(#"{"id":"a","label":"b.png","originalPath":"/p","kind":"image","status":"ready","bytes":10}"#.utf8)
        )
        XCTAssertTrue(full.isImage)
        XCTAssertEqual(full.bytes, 10)
    }

    func testSendResultCarriesAttachmentMissingDetails() {
        let failed = MokunAPIService.SendMessageResult.parse([
            "success": false, "code": "attachment_missing",
            "reason": "An attachment is no longer available — please attach it again.",
            "missing": ["a2"]
        ])
        XCTAssertFalse(failed.success)
        XCTAssertEqual(failed.code, "attachment_missing")
        XCTAssertEqual(failed.missing, ["a2"])
        XCTAssertEqual(failed.reason, "An attachment is no longer available — please attach it again.")

        let malformed = MokunAPIService.SendMessageResult.parse(nil)
        XCTAssertFalse(malformed.success)
        let queued = MokunAPIService.SendMessageResult.parse(["success": true, "queued": true])
        XCTAssertTrue(queued.queued)
    }

    func testNoModelIsDerivedFromTheShownModelNotFromAnError() {
        XCTAssertTrue(ComposerNoModel.lacksModel(activeModel: ""))
        XCTAssertTrue(ComposerNoModel.lacksModel(activeModel: "  "))
        XCTAssertFalse(ComposerNoModel.lacksModel(activeModel: "acme/model-a"))
        XCTAssertFalse(ComposerNoModel.lacksModel(activeModel: nil), "an unknown status is not a missing model")
    }

    func testSendingWithoutAModelLeadsToTheModelPickerOrToProviders() {
        XCTAssertEqual(ComposerNoModel.place(hasChoices: true), .modelPicker)
        XCTAssertEqual(ComposerNoModel.place(hasChoices: false), .providers)
    }

    private func attachment(kind: PendingAttachment.Kind, ipcId: String? = nil, label: String = "Attachment") -> PendingAttachment {
        var attachment = PendingAttachment(
            sourcePath: kind == .image ? "/tmp/image.png" : "/tmp/file.pdf",
            thumbnail: nil,
            label: label,
            kind: kind
        )
        attachment.ipcId = ipcId
        return attachment
    }

    func testCommentsAloneAreAMessage() {
        XCTAssertTrue(ChatInputDraftBuilder.canSend(inputText: " ", attachments: [], hasComments: true, isConnected: true))
        XCTAssertFalse(ChatInputDraftBuilder.canSend(inputText: " ", attachments: [], isConnected: true))
        XCTAssertFalse(ChatInputDraftBuilder.canSend(inputText: "", attachments: [], hasComments: true, isConnected: false))
    }
}
