import MokunGUIKit
import XCTest

/// The wire types both native apps decode: real shapes from `contracts/`, invented ones for what a
/// newer or an older runtime may send.
final class WireTypesTests: XCTestCase {
    private func decode<Value: Decodable>(_ type: Value.Type, _ json: String) throws -> Value {
        try JSONDecoder().decode(type, from: Data(json.utf8))
    }

    func testAnUnknownEnumValueReadsAsTheNeutralCase() throws {
        struct Row: Decodable {
            let kind: PresentationKind
            let phase: PresentationPhase
            let icon: PresentationIcon
        }
        let row = try decode(Row.self, #"{"kind":"audit","phase":"queued","icon":"telescope"}"#)
        XCTAssertEqual(row.kind, .tool)
        XCTAssertEqual(row.phase, .completed)
        XCTAssertEqual(row.icon, .tool)
        XCTAssertThrowsError(try decode(Row.self, #"{"kind":1,"phase":"running","icon":"web"}"#))
        let encoded = try JSONEncoder().encode([PresentationPhase.running])
        XCTAssertEqual(String(decoding: encoded, as: UTF8.self), #"["running"]"#)
    }

    func testTheMcpAppToolMessage() throws {
        struct Wire: Decodable {
            struct Presentation: Decodable {
                let kind: PresentationKind
                let phase: PresentationPhase
                let icon: PresentationIcon
                let mcpApp: McpAppBinding
                let detail: StepDetail
            }
            struct Message: Decodable { let presentation: Presentation }
            struct Step: Decodable { let mcpApp: McpAppBinding }
            let toolMessage: Message
            let turnStep: Step
        }
        let wire = try ContractFile.decode(Wire.self, "mcp-app-wire.json")
        let presentation = wire.toolMessage.presentation
        XCTAssertEqual(presentation.kind, .tool)
        XCTAssertEqual(presentation.phase, .completed)
        XCTAssertEqual(presentation.icon, .mcp)
        XCTAssertEqual(presentation.mcpApp.resourceUri, "ui://weather/view")
        XCTAssertEqual(presentation.mcpApp, wire.turnStep.mcpApp)
        XCTAssertEqual(presentation.detail.output?.preview, "Sunny in Bern")
    }

    func testAttachmentCitations() throws {
        struct Wire: Decodable {
            struct Message: Decodable { let citations: [MessageCitation] }
            let assistantMessageWithAttachmentCitations: Message
        }
        let citations = try ContractFile.decode(Wire.self, "attachment-wire.json")
            .assistantMessageWithAttachmentCitations.citations
        let first = try XCTUnwrap(citations.first)
        XCTAssertEqual(first.domain, "Q3 Report.pdf")
        XCTAssertEqual(first.displayTitle, "Q3 Report.pdf · 3")
        XCTAssertNil(first.webURL)
        XCTAssertNotNil(first.snippet)
    }

    func testACitationWithEveryFieldAndWithTheUrlAlone() throws {
        let full = try decode(
            MessageCitation.self,
            #"{"url":"https://www.garden.example/beds","title":"Beds","publishedAt":"2026-03-04","snippet":"Cedar.","favicon":"data:image/png;base64,AA==","label":"S3","rank":2}"#
        )
        XCTAssertEqual(full.publishedAt, "2026-03-04")
        XCTAssertEqual(full.label, "S3")
        XCTAssertEqual(full.domain, "garden.example")
        let bare = try decode(MessageCitation.self, #"{"url":"https://garden.example/beds"}"#)
        XCTAssertEqual(bare, MessageCitation(url: "https://garden.example/beds"))
        XCTAssertEqual(bare.displayTitle, "garden.example")
        XCTAssertEqual(bare.id, bare.url)
    }

    func testAStepDetailWithEveryBlock() throws {
        let detail = try decode(StepDetail.self, """
        {"facts":[{"label":"Beds","value":"4","labelPhrase":{"key":"detail.beds"}}],
         "checks":[{"label":"#grid","passed":false,"code":true,"note":"not found"}],
         "list":{"records":[{"title":"Compost","url":"https://garden.example/c","site":"garden.example",
                             "fields":[{"label":"Owner","value":"Ada"}]}],
                 "moreLabel":"+3 more","rawLabel":"Show raw output"},
         "findings":["Layer green and brown."],
         "output":{"preview":"[]","truncated":true,"command":"ls","exitCode":1,"rawLabel":"Raw"},
         "failureTruncated":true,"images":["shots/home.png"],"somethingNewer":{}}
        """)
        XCTAssertEqual(detail.failureHeadline, "not found")
        XCTAssertEqual(detail.list?.records.first?.fields?.first?.value, "Ada")
        XCTAssertNil(detail.list?.records.first?.snippet)
        XCTAssertEqual(detail.list?.moreLabel, "+3 more")
        XCTAssertEqual(detail.findings, ["Layer green and brown."])
        XCTAssertEqual(detail.output?.exitCode, 1)
        XCTAssertEqual(detail.rawControlLabel, "Raw")
        XCTAssertEqual(try decode(StepDetail.self, "{}"), StepDetail())
        XCTAssertFalse(StepDetail().hasBody)
    }

    func testFilesChangedAsTheStateStreamSendsIt() throws {
        let object = try JSONSerialization.jsonObject(with: ContractFile.data("state-stream.json"))
        let summaries = try Self.values(of: "filesChanged", in: object)
            .compactMap { $0 as? [String: Any] }
            .map { try JSONDecoder().decode(TurnFilesChangedSummary.self, from: JSONSerialization.data(withJSONObject: $0)) }
        XCTAssertFalse(summaries.isEmpty)
    }

    func testFilesChangedAndDeliverableRows() throws {
        let summary = try decode(
            TurnFilesChangedSummary.self,
            #"{"files":[{"path":"a.swift","displayName":"a.swift","additions":3,"deletions":1}],"totalAdditions":3,"totalDeletions":1}"#
        )
        XCTAssertEqual(summary.fileCount, 1)
        XCTAssertEqual(summary.files.first?.id, "a.swift")
        let card = try decode(
            TurnDeliverableFile.self, #"{"path":"artifacts/plan/plan.html","displayName":"plan.html","kind":"model3d"}"#
        )
        XCTAssertEqual(card.kind, "model3d")
    }

    private static func values(of key: String, in object: Any) -> [Any] {
        if let list = object as? [Any] { return list.flatMap { values(of: key, in: $0) } }
        guard let map = object as? [String: Any] else { return [] }
        return (map[key].map { [$0] } ?? []) + map.values.flatMap { values(of: key, in: $0) }
    }
}
