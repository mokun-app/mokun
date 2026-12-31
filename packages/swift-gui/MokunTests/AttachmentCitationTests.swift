import MokunGUIKit
import XCTest
@testable import Mokun

/// The sources of an answer ride on the ASSISTANT message: the runtime numbered its `[n]`
/// markers over the turn's (uncapped, deduped) tool sources, then its own, and stored that list.
@MainActor
final class AttachmentCitationTests: XCTestCase {
    private let pageURL = "file:///ws/uploads/q3-chat/Q3%20Report.pdf#page=3"

    func testOnlyHttpAndHttpsPagesAreHandedToTheDefaultBrowser() throws {
        XCTAssertTrue(ChatLinkOpenPolicy.isWebURL(URL(string: "https://example.com/a")))
        XCTAssertTrue(ChatLinkOpenPolicy.isWebURL(URL(string: "HTTP://example.com")))
        XCTAssertFalse(ChatLinkOpenPolicy.isWebURL(URL(string: "httpx://example.com")))
        XCTAssertFalse(ChatLinkOpenPolicy.isWebURL(URL(string: "http-evil://example.com")))
        XCTAssertFalse(ChatLinkOpenPolicy.isWebURL(URL(string: "file:///etc/hosts")))
        XCTAssertFalse(ChatLinkOpenPolicy.isWebURL(nil))
    }

    func testAnswerCitationsAreTheListTheAnswerCarries() throws {
        let web1 = MessageCitation(url: "https://example.com/a", title: "A", publishedAt: nil)
        let web2 = MessageCitation(url: "https://example.org/b", title: "B", publishedAt: nil)
        let attachment = MessageCitation(url: pageURL, title: "Q3 Report.pdf · 3", publishedAt: nil)
        let stray = MessageCitation(url: "https://example.net/stray", title: nil, publishedAt: nil)
        let messages = [
            message(id: "u1", order: 0, role: .user, text: "Compare"),
            message(id: "t1", order: 1, role: .tool, text: "web_search", citations: [web1, web2, stray]),
            message(
                id: "a1", order: 2, role: .assistant,
                text: "The web agrees [1](<\(web1.url)>) and the report says revenue grew 12% [3](<\(pageURL)>).",
                citations: [web1, web2, attachment]
            ),
        ]

        let answer = try XCTUnwrap(assistant(in: ChatTimelineBuilder(mode: .chat).build(messages: messages)))

        XCTAssertEqual(answer.citations.map(\.url), [web1.url, web2.url, pageURL])
        XCTAssertTrue(answer.markdownText.contains("[3](<\(pageURL)>)"), answer.markdownText)
        XCTAssertTrue(answer.markdownText.contains("[1](<\(web1.url)>)"), answer.markdownText)
    }

    func testAnswerWithoutToolSourcesNumbersItsOwnFromOne() throws {
        let attachment = MessageCitation(url: pageURL, title: "Q3 Report.pdf · 3", publishedAt: nil)
        let messages = [
            message(id: "u1", order: 0, role: .user, text: "Summarize"),
            message(id: "a1", order: 1, role: .assistant, text: "Revenue grew 12% [1](<\(pageURL)>).", citations: [attachment]),
        ]

        let answer = try XCTUnwrap(assistant(in: ChatTimelineBuilder(mode: .chat).build(messages: messages)))

        XCTAssertEqual(answer.citations.map(\.url), [pageURL])
        // The runtime links the marker at commit; the timeline shows the text as stored.
        XCTAssertEqual(answer.markdownText, "Revenue grew 12% [1](<\(pageURL)>).")
    }

    func testAnswerSourcesKeepEveryNumber() throws {
        let sources = (1...11).map {
            MessageCitation(url: "https://example.com/\($0)", title: nil, publishedAt: nil)
        }
        let messages = [
            message(id: "u1", order: 0, role: .user, text: "Compare"),
            message(id: "a1", order: 1, role: .assistant, text: "Eleven [11].", citations: sources),
        ]

        let answer = try XCTUnwrap(assistant(in: ChatTimelineBuilder(mode: .chat).build(messages: messages)))

        XCTAssertEqual(answer.citations.count, 11, "no cap: every cited source keeps its number")
    }

    func testFileCitationChipIsLabelledByFilename() {
        let citation = MessageCitation(url: pageURL, title: nil, publishedAt: nil)
        XCTAssertEqual(citation.domain, "Q3 Report.pdf")
        let web = MessageCitation(url: "https://www.example.com/x", title: nil, publishedAt: nil)
        XCTAssertEqual(web.domain, "example.com")
    }

    // MARK: - Link open policy

    func testPDFPageCitationOpensThePageAndRefCitationsCarryTheLocation() throws {
        let decision = ChatLinkOpenPolicy.decide(try XCTUnwrap(URL(string: pageURL)))
        XCTAssertEqual(decision, .openPDFPage(URL(fileURLWithPath: "/ws/uploads/q3-chat/Q3 Report.pdf"), page: 3))

        let cell = ChatLinkOpenPolicy.decide(try XCTUnwrap(URL(string: "file:///ws/Lizenzen.xlsx#ref=Kosten!A5%3AF5")))
        XCTAssertEqual(cell, .openFile(URL(fileURLWithPath: "/ws/Lizenzen.xlsx"), location: "Kosten!A5:F5"))

        let image = ChatLinkOpenPolicy.decide(try XCTUnwrap(URL(string: "file:///ws/uploads/q3-chat/Pasted%20image.png")))
        XCTAssertEqual(image, .openFile(URL(fileURLWithPath: "/ws/uploads/q3-chat/Pasted image.png")))
    }

    func testWebAndMailLinksOpenExternally() throws {
        for raw in ["https://example.com/a?b=1#c", "http://example.com", "mailto:a@example.com"] {
            let url = try XCTUnwrap(URL(string: raw))
            XCTAssertEqual(ChatLinkOpenPolicy.decide(url), .openExternal(url), raw)
        }
    }

    func testSettingsLinksOpenTheirPane() throws {
        let providers = try XCTUnwrap(URL(string: "mokun://settings/providers"))
        XCTAssertEqual(ChatLinkOpenPolicy.decide(providers), .openSettings(pane: "providers"))
        for raw in ["mokun://settings", "mokun://settings/a/b", "mokun://settings/../x", "mokun://agent/run?name=a"] {
            let url = try XCTUnwrap(URL(string: raw))
            XCTAssertEqual(ChatLinkOpenPolicy.decide(url), .refuse, raw)
        }
    }

    func testOtherSchemesAreRefused() throws {
        for raw in [
            "javascript:alert(1)",
            "mokun://open",
            "x-apple.systempreferences:com.apple.preference.security",
            "ftp://example.com/file",
            "data:text/html,hi",
            "file://",
        ] {
            let url = try XCTUnwrap(URL(string: raw))
            XCTAssertEqual(ChatLinkOpenPolicy.decide(url), .refuse, raw)
        }
    }

    private func inspect(exec: Bool = false, dir: Bool = false, resolved: String? = nil) -> (String) -> FileLinkFacts {
        { FileLinkFacts(resolvedPath: resolved ?? $0, isExecutable: exec, isDirectory: dir) }
    }

    func testDocumentInsideRootOpensAndOutsideRootReveals() throws {
        let inside = try XCTUnwrap(URL(string: "file:///ws/out/report.pdf"))
        XCTAssertEqual(ChatLinkOpenPolicy.decide(inside, roots: ["/ws"], inspect: inspect()), .openFile(URL(fileURLWithPath: "/ws/out/report.pdf")))
        let outside = try XCTUnwrap(URL(string: "file:///Users/x/report.pdf"))
        XCTAssertEqual(ChatLinkOpenPolicy.decide(outside, roots: ["/ws"], inspect: inspect()), .revealFile(URL(fileURLWithPath: "/Users/x/report.pdf")))
    }

    func testExecutableExtensionlessAndSymlinkEscapeReveal() throws {
        let tool = try XCTUnwrap(URL(string: "file:///ws/bin/tool"))
        XCTAssertEqual(ChatLinkOpenPolicy.decide(tool, roots: ["/ws"], inspect: inspect(exec: true)), .revealFile(URL(fileURLWithPath: "/ws/bin/tool")))
        let script = try XCTUnwrap(URL(string: "file:///ws/run.py"))
        XCTAssertEqual(ChatLinkOpenPolicy.decide(script, roots: ["/ws"], inspect: inspect(exec: true)), .revealFile(URL(fileURLWithPath: "/ws/run.py")))
        let link = try XCTUnwrap(URL(string: "file:///ws/pic.png"))
        XCTAssertEqual(ChatLinkOpenPolicy.decide(link, roots: ["/ws"], inspect: inspect(resolved: "/etc/pic.png")), .revealFile(URL(fileURLWithPath: "/ws/pic.png")))
        let noRoots = try XCTUnwrap(URL(string: "file:///ws/pic.png"))
        XCTAssertEqual(ChatLinkOpenPolicy.decide(noRoots, roots: [], inspect: inspect()), .revealFile(URL(fileURLWithPath: "/ws/pic.png")))
    }

    func testOnDiskInspectionSeesTheExecutableBit() throws {
        let dir = FileManager.default.temporaryDirectory.appendingPathComponent("link-policy-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        defer { try? FileManager.default.removeItem(at: dir) }
        let file = dir.appendingPathComponent("tool")
        try Data("#!/bin/sh\n".utf8).write(to: file)
        XCTAssertFalse(ChatLinkOpenPolicy.inspectOnDisk(file.path).isExecutable)
        try FileManager.default.setAttributes([.posixPermissions: 0o755], ofItemAtPath: file.path)
        XCTAssertTrue(ChatLinkOpenPolicy.inspectOnDisk(file.path).isExecutable)
        XCTAssertTrue(ChatLinkOpenPolicy.inspectOnDisk(dir.path).isDirectory)
    }

    func testLaunchableFilesAreRevealedNotOpened() throws {
        let url = try XCTUnwrap(URL(string: "file:///Applications/Calculator.app"))
        XCTAssertEqual(ChatLinkOpenPolicy.decide(url), .revealFile(URL(fileURLWithPath: "/Applications/Calculator.app")))
        let script = try XCTUnwrap(URL(string: "file:///tmp/run.command#x"))
        XCTAssertEqual(ChatLinkOpenPolicy.decide(script), .revealFile(URL(fileURLWithPath: "/tmp/run.command")))
    }

    func testAnswerFileLinksCarryTheirLineAndRouteInApp() throws {
        let ranged = try XCTUnwrap(URL(string: "file:///ws/src/app.ts#L42-L50"))
        XCTAssertEqual(ChatLinkOpenPolicy.decide(ranged), .openFile(URL(fileURLWithPath: "/ws/src/app.ts"), lines: 42...50))
        for (fragment, lines) in [("L7", 7...7), ("L9-L3", 9...9), ("L4-Lx", 4...4)] {
            XCTAssertEqual(ChatLinkOpenPolicy.lineAnchor(fragment), lines)
        }
        let plain = try XCTUnwrap(URL(string: "file:///ws/My%20Notes.md#Lx"))
        XCTAssertEqual(ChatLinkOpenPolicy.decide(plain), .openFile(URL(fileURLWithPath: "/ws/My Notes.md")))

        let file = URL(fileURLWithPath: "/ws/src/app.ts")
        XCTAssertEqual(
            LocalFileLinkRoute.decide(file: file, lines: 42...50, surfaceMode: .code, workspaceRoot: "/ws"),
            .editor(workspaceRoot: "/ws", relativePath: "src/app.ts", lines: 42...50)
        )
        XCTAssertEqual(
            LocalFileLinkRoute.decide(file: URL(fileURLWithPath: "/other/x.ts"), lines: nil, surfaceMode: .code, workspaceRoot: "/ws"),
            .system
        )
        XCTAssertEqual(
            LocalFileLinkRoute.decide(file: file, lines: nil, surfaceMode: .code, workspaceRoot: nil),
            .system
        )
        let page = URL(fileURLWithPath: "/ws/chats/s1/artifacts/report.html")
        XCTAssertEqual(
            LocalFileLinkRoute.decide(file: page, lines: nil, surfaceMode: .chat, workspaceRoot: "/ws/chats/s1"),
            .canvas(path: "/ws/chats/s1/artifacts/report.html")
        )
        XCTAssertEqual(
            LocalFileLinkRoute.decide(file: file, lines: 3...3, surfaceMode: .chat, workspaceRoot: "/ws"),
            .system
        )
    }

    // MARK: - Helpers

    private func assistant(in items: [ChatTimelineItem]) -> AssistantMessagePresentation? {
        for item in items {
            if case .assistant(let presentation) = item { return presentation }
        }
        return nil
    }

    private func message(
        id: String,
        order: Int,
        role: StoreRole,
        text: String,
        citations: [MessageCitation]? = nil
    ) -> StoreMessage {
        StoreMessage(
            id: id,
            order: order,
            role: role,
            text: text,
            reasoning: nil,
            createdAt: 1_700_000_000 + Double(order),
            agentId: nil,
            toolName: nil,
            toolCallId: nil,
            toolCalls: nil,
            attachmentPaths: nil,
            documentAttachments: nil,
            isError: nil,
            checkpointRunId: nil,
            citations: citations,
            inlineWidget: nil
        )
    }
}
