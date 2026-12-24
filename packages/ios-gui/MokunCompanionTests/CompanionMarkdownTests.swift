import XCTest
@testable import MokunCompanion

/// The answer renderer's pure parts: the block parser and the streaming parse memo (both run over
/// `contracts/markdown-blocks.json`, the table the Android client's tests read too), and how model math
/// text reaches the web page.
@MainActor
final class CompanionMarkdownTests: XCTestCase {
    // MARK: - Contract table

    /// A block as `contracts/markdown-blocks.json` writes it.
    private struct BlockJSON: Decodable {
        struct Item: Decodable {
            let depth: Int
            let number: Int?
            let text: String
        }
        let type: String
        var level: Int?
        var text: String?
        var items: [Item]?
        var lang: String?
        var code: String?
        var headers: [String]?
        var rows: [[String]]?
        var alt: String?
        var url: String?

        var block: MarkdownBlock? {
            switch type {
            case "heading": return .heading(level: level ?? 0, text: text ?? "")
            case "prose": return .prose(text ?? "")
            case "list":
                return .list((items ?? []).map { MarkdownListItem(depth: $0.depth, number: $0.number, text: $0.text) })
            case "code": return .code(lang: lang ?? "", code: code ?? "")
            case "mermaid": return .mermaid(code ?? "")
            case "math": return .math(code ?? "")
            case "blockquote": return .blockquote(text ?? "")
            case "rule": return .rule
            case "table": return .table(headers: headers ?? [], rows: rows ?? [])
            case "image": return .image(alt: alt ?? "", url: url ?? "")
            default: return nil
            }
        }
    }

    private struct Contract: Decodable {
        struct ParseCase: Decodable {
            let name: String
            let input: String
            let blocks: [BlockJSON]
            let startLines: [Int]
        }
        struct StreamText: Decodable {
            let name: String
            let text: String
        }
        struct Stream: Decodable {
            let fullParsesAfterAllPrefixes: Int
            let fullParsesAfterSameText: Int
            let fullParsesAfterOtherText: Int
            let otherText: String
            let texts: [StreamText]
        }
        struct FenceCase: Decodable {
            struct Block: Decodable {
                let lang: String
                let code: String
                let closed: Bool
            }
            let name: String
            let input: String
            let blocks: [Block]
        }
        let parse: [ParseCase]
        let fences: [FenceCase]
        let stream: Stream
    }

    private func loadContract() throws -> Contract {
        // MokunCompanionTests → ios-gui → packages → repo root
        let url = URL(fileURLWithPath: #filePath)
            .deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent()
            .deletingLastPathComponent()
            .appendingPathComponent("contracts/markdown-blocks.json")
        return try JSONDecoder().decode(Contract.self, from: Data(contentsOf: url))
    }

    func testEveryParseCaseOfTheContract() throws {
        let cases = try loadContract().parse
        XCTAssertFalse(cases.isEmpty)
        for item in cases {
            let parsed = MarkdownParser.parseLines(MarkdownParser.normalize(item.input).components(separatedBy: "\n")[...])
            XCTAssertEqual(parsed.blocks, item.blocks.compactMap(\.block), item.name)
            XCTAssertEqual(parsed.startLines, item.startLines, item.name)
            XCTAssertEqual(MarkdownParser.parse(item.input), parsed.blocks, item.name)
        }
    }

    func testEveryFenceCaseOfTheContract() throws {
        let cases = try loadContract().fences
        XCTAssertFalse(cases.isEmpty)
        for item in cases {
            let code = MarkdownParser.parse(item.input).compactMap { block -> [String]? in
                if case .code(let lang, let code) = block { return [lang, code] }
                return nil
            }
            XCTAssertEqual(code, item.blocks.map { [$0.lang, $0.code] }, item.name)
        }
    }

    func testMemoMatchesAFullParseAtEveryPrefix() throws {
        for item in try loadContract().stream.texts {
            let memo = MarkdownParseMemo()
            for end in item.text.indices {
                let prefix = String(item.text[...end])
                XCTAssertEqual(memo.blocks(for: prefix), MarkdownParser.parse(prefix), "\(item.name): prefix of \(prefix.count) characters")
            }
        }
    }

    func testStreamingReparsesOnlyTheTailAndSameTextNotAtAll() throws {
        let stream = try loadContract().stream
        for item in stream.texts {
            let memo = MarkdownParseMemo()
            for end in item.text.indices { _ = memo.blocks(for: String(item.text[...end])) }
            XCTAssertEqual(memo.fullParses, stream.fullParsesAfterAllPrefixes, item.name)
            _ = memo.blocks(for: item.text)
            _ = memo.blocks(for: item.text)
            XCTAssertEqual(memo.fullParses, stream.fullParsesAfterSameText, item.name)
            _ = memo.blocks(for: stream.otherText)
            XCTAssertEqual(memo.fullParses, stream.fullParsesAfterOtherText, item.name)
        }
    }

    func testStreamingAParagraphWithImagesNeverRepeatsItsText() {
        let texts = [
            "Here is the chart ![c](https://example.com/c.png) as requested and it shows growth.",
            "- one\n\n![a](https://example.com/a.png) ![b](https://example.com/b.png) both\nand more\n\nDone.",
        ]
        for text in texts {
            let memo = MarkdownParseMemo()
            for end in text.indices {
                let prefix = String(text[...end])
                XCTAssertEqual(memo.blocks(for: prefix), MarkdownParser.parse(prefix), "prefix of \(prefix.count) characters")
            }
        }
    }

    // MARK: - Math page

    func testHostileLatexReachesThePageAsDataOnly() throws {
        let hostile = "${alert(1)} `tick` \\ </script><script>alert(2)</script>"
        let html = MathMermaidHTML.math(hostile)
        XCTAssertEqual(html.components(separatedBy: "<script").count - 1, 2, "the library tag and the one inline script")
        XCTAssertEqual(html.components(separatedBy: "</script>").count - 1, 2)
        XCTAssertFalse(html.contains("alert(2)</script>"))
        let literal = MathMermaidHTML.scriptLiteral(hostile)
        XCTAssertFalse(literal.contains("<"))
        XCTAssertEqual(try JSONDecoder().decode(String.self, from: Data(literal.utf8)), hostile)
    }

    func testScriptLiteralEscapesLineSeparators() {
        let literal = MathMermaidHTML.scriptLiteral("a\u{2028}b\u{2029}c")
        XCTAssertFalse(literal.contains("\u{2028}"))
        XCTAssertFalse(literal.contains("\u{2029}"))
    }

    func testSourceFallbackEscapesMarkup() {
        let html = MathMermaidHTML.source("a < b & <img src=x>")
        XCTAssertTrue(html.contains("a &lt; b &amp; &lt;img src=x&gt;"))
        XCTAssertFalse(html.contains("<img"))
    }

    // MARK: - Comment submit

    func testSavedCommentSpendsTheDraftEvenWhenSendingFailed() {
        XCTAssertTrue(DesignCommentSubmit.saved(delivered: false).clearsDraft)
        XCTAssertTrue(DesignCommentSubmit.saved(delivered: true).clearsDraft)
        XCTAssertFalse(DesignCommentSubmit.notSaved.clearsDraft)
    }
}
