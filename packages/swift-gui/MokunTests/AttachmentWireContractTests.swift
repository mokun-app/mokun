import XCTest
@testable import Mokun

/// Client half of `contracts/attachment-wire.json`, which the runtime writes
/// from its real attach / send / store code (`attachment-wire-contract.test.ts`).
/// Every payload goes through the app's REAL decoder — a field renamed on
/// either side fails here instead of silently vanishing from the GUI.
@MainActor
final class AttachmentWireContractTests: XCTestCase {

    private func contract() throws -> [String: Any] {
        // MokunTests/… → packages/swift-gui → packages → repo root
        var root = URL(fileURLWithPath: #filePath)
            .deletingLastPathComponent()  // MokunTests
            .deletingLastPathComponent()  // swift-gui
            .deletingLastPathComponent()  // packages
            .deletingLastPathComponent()  // repo root
        root.appendPathComponent("contracts/attachment-wire.json")
        let data = try Data(contentsOf: root)
        return try XCTUnwrap(JSONSerialization.jsonObject(with: data) as? [String: Any])
    }

    private func payload(_ key: String) throws -> Any {
        try XCTUnwrap(contract()[key], "contract is missing \(key)")
    }

    private func decode<T: Decodable>(_ type: T.Type, _ key: String) throws -> T {
        let data = try JSONSerialization.data(withJSONObject: payload(key))
        return try JSONDecoder().decode(type, from: data)
    }

    func testDocumentAttachResultDecodesWithLimitation() throws {
        guard case .attached(let attachment) = AttachActionOutcome.parse(try payload("attachDocumentResult")) else {
            return XCTFail("document attach result was not recognized as attached")
        }
        XCTAssertEqual(attachment.id, "att-doc-1")
        XCTAssertEqual(attachment.label, "Q3 Report.pdf")
        XCTAssertEqual(attachment.originalPath, "/ws/uploads/q3-chat/Q3 Report.pdf")
        XCTAssertEqual(attachment.kind, "document")
        XCTAssertEqual(attachment.mediaClass, "document")
        XCTAssertEqual(attachment.mediaType, "application/pdf")
        XCTAssertEqual(attachment.bytes, 48213)
        XCTAssertEqual(attachment.status, "limited")
        XCTAssertTrue(attachment.isLimited)
        XCTAssertFalse(attachment.isImage)
        XCTAssertEqual(attachment.chars, 9120)
        XCTAssertEqual(attachment.limitation?.code, "attachment_untrusted_signals")
        XCTAssertFalse(attachment.limitation?.message.isEmpty ?? true)
    }

    func testImageAttachResultDecodes() throws {
        guard case .attached(let attachment) = AttachActionOutcome.parse(try payload("attachImageResult")) else {
            return XCTFail("image attach result was not recognized as attached")
        }
        XCTAssertEqual(attachment.id, "att-img-1")
        XCTAssertEqual(attachment.kind, "image")
        XCTAssertTrue(attachment.isImage)
        XCTAssertEqual(attachment.status, "ready")
        XCTAssertFalse(attachment.isLimited)
        XCTAssertNil(attachment.limitation)
    }

    func testRejectedAttachCarriesCodeAndReason() throws {
        guard case .rejected(let code, let reason) = AttachActionOutcome.parse(try payload("attachRejectedResult")) else {
            return XCTFail("rejected attach result was not recognized as rejected")
        }
        XCTAssertEqual(code, "attachment_not_regular_file")
        XCTAssertTrue(reason.contains("not a regular file"), reason)
    }

    func testSendAttachmentMissingNamesTheExpiredIds() throws {
        let result = MokunAPIService.SendMessageResult.parse(try payload("sendAttachmentMissingResult"))
        XCTAssertFalse(result.success)
        XCTAssertFalse(result.queued)
        XCTAssertEqual(result.code, "attachment_missing")
        XCTAssertEqual(result.missing, ["att-expired"])
        XCTAssertFalse(result.reason?.isEmpty ?? true)
    }

    func testStateAttachmentRowsDecode() throws {
        let rows = try decode([StoreAttachment].self, "stateAttachments")
        XCTAssertEqual(rows.map(\.id), ["att-doc-1", "att-img-1"])
        XCTAssertEqual(rows.map(\.kind), ["document", "image"])
        XCTAssertEqual(rows.map(\.status), ["limited", "ready"])
        XCTAssertEqual(rows[0].limitation?.code, "attachment_untrusted_signals")
        XCTAssertNil(rows[1].limitation)
        XCTAssertEqual(rows[1].originalPath, "/ws/uploads/q3-chat/Pasted image.png")
    }

    func testUserMessageCarriesImagePathsAndDocumentChips() throws {
        let message = try decode(StoreMessage.self, "userMessage")
        XCTAssertEqual(message.id, "msg-user-1")
        XCTAssertTrue(message.isUser)
        XCTAssertEqual(message.attachmentPaths, ["/ws/uploads/q3-chat/Pasted image.png"])
        let documents = try XCTUnwrap(message.documentAttachments)
        XCTAssertEqual(documents.map(\.id), ["att-doc-1"])
        XCTAssertEqual(documents.first?.filename, "Q3 Report.pdf")
        XCTAssertEqual(documents.first?.chars, 9120)
        XCTAssertEqual(documents.first?.originalPath, "/ws/uploads/q3-chat/Q3 Report.pdf")
    }

    func testAssistantMessageCarriesAttachmentCitations() throws {
        let message = try decode(StoreMessage.self, "assistantMessageWithAttachmentCitations")
        XCTAssertTrue(message.isAssistant)
        XCTAssertTrue(message.text.contains("[1]"))
        XCTAssertTrue(message.text.contains("[2]"))
        XCTAssertFalse(message.text.contains("[A1"), "runtime rewrites attachment markers before commit")

        let citations = try XCTUnwrap(message.citations)
        XCTAssertEqual(citations.map(\.url), [
            "file:///ws/uploads/q3-chat/Q3%20Report.pdf#page=3",
            "file:///ws/uploads/q3-chat/Q3%20Report.pdf",
        ])
        XCTAssertEqual(citations.map(\.title), ["Q3 Report.pdf · 3", "Q3 Report.pdf"])
        XCTAssertEqual(citations.first?.snippet, "Revenue grew 12% year over year.")
        XCTAssertEqual(citations.map(\.domain), ["Q3 Report.pdf", "Q3 Report.pdf"])

        // Rendered through the real timeline: the markers arrive linked to the file
        // sources and a click opens the file (fragment dropped).
        let answer = ChatTimelineBuilder(mode: .chat).build(messages: [message]).compactMap { item -> AssistantMessagePresentation? in
            if case .assistant(let presentation) = item { return presentation }
            return nil
        }.first
        let presentation = try XCTUnwrap(answer)
        XCTAssertEqual(presentation.citations.map(\.url), citations.map(\.url))
        XCTAssertTrue(presentation.markdownText.contains("[1](<\(citations[0].url)>)"), presentation.markdownText)
        XCTAssertTrue(presentation.markdownText.contains("[2](<\(citations[1].url)>)"), presentation.markdownText)
        XCTAssertEqual(
            ChatLinkOpenPolicy.decide(try XCTUnwrap(URL(string: citations[0].url))),
            .openPDFPage(URL(fileURLWithPath: "/ws/uploads/q3-chat/Q3 Report.pdf"), page: 3)
        )
    }
}
