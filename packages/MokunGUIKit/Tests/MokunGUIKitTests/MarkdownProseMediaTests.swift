import XCTest
@testable import MokunGUIKit

/// The images of a paragraph, run over `media` of `contracts/markdown-blocks.json`.
final class MarkdownProseMediaTests: XCTestCase {
    private struct Contract: Decodable {
        struct Segment: Decodable {
            let type: String
            let text: String?
            let alt: String?
            let url: String?

            var segment: MarkdownProseMedia.Segment {
                type == "image" ? .image(alt: alt ?? "", url: url ?? "") : .text(text ?? "")
            }
        }
        struct Case: Decodable {
            let name: String
            let text: String
            let segments: [Segment]
        }
        let media: [Case]
    }

    private func loadContract() throws -> Contract {
        // MokunGUIKitTests → Tests → MokunGUIKit → packages → repo root
        let url = URL(fileURLWithPath: #filePath)
            .deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent()
            .deletingLastPathComponent().deletingLastPathComponent()
            .appendingPathComponent("contracts/markdown-blocks.json")
        return try JSONDecoder().decode(Contract.self, from: Data(contentsOf: url))
    }

    func testEveryMediaCaseOfTheContract() throws {
        let cases = try loadContract().media
        XCTAssertFalse(cases.isEmpty)
        for media in cases {
            XCTAssertEqual(MarkdownProseMedia.split(media.text), media.segments.map(\.segment), media.name)
        }
    }
}
