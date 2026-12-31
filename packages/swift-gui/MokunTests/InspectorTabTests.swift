import XCTest
@testable import Mokun

@MainActor
final class InspectorTabTests: XCTestCase {
    private func enabled(
        mode: MokunSurfaceMode = .code, folder: Bool = false, git: Bool = false, agents: Bool = false, background: Bool = false
    ) -> Set<InspectorTab> {
        InspectorSlot.enabledTabs(InspectorSlot.all(InspectorSlotFacts(
            mode: mode,
            folderAvailable: folder,
            isGitRepository: git,
            hasSubAgents: agents,
            hasBackgroundTasks: background
        )))
    }

    func testTitlesFollowTheGlossary() {
        XCTAssertEqual(InspectorTab.overview.title, "Overview")
        XCTAssertEqual(InspectorTab.folder.title, "Folder")
        XCTAssertEqual(InspectorTab.agents.title, "Sub-Agents")
        XCTAssertEqual(InspectorTab.background.title, "Background")
        XCTAssertEqual(InspectorTab.folder.icon, "folder")
        XCTAssertNotEqual(InspectorTab.background.icon, "terminal", "the title bar's terminal button has that one")
    }

    func testFolderAvailabilityIsTheWorkspaceInCodeAndTheWorkingFolderInChat() {
        XCTAssertTrue(InspectorTab.folderAvailable(mode: .code, workspaceRoot: "/p", workingFolder: nil))
        XCTAssertFalse(InspectorTab.folderAvailable(mode: .code, workspaceRoot: " ", workingFolder: "/tmp/cowork"))
        XCTAssertTrue(InspectorTab.folderAvailable(mode: .chat, workspaceRoot: "/chat", workingFolder: "/tmp/cowork"))
        XCTAssertFalse(InspectorTab.folderAvailable(mode: .chat, workspaceRoot: "/chat", workingFolder: "  "))
        XCTAssertFalse(InspectorTab.folderAvailable(mode: .chat, workspaceRoot: "/chat", workingFolder: nil))
    }

    func testDefaultsApplyOnlyWhenNothingWasPicked() {
        let all = enabled(folder: true, git: true, agents: true, background: true)
        XCTAssertEqual(InspectorTab.defaultTab(for: .code), .folder)
        XCTAssertEqual(InspectorTab.defaultTab(for: .chat), .overview)
        XCTAssertEqual(InspectorTab.resolve(stored: "", mode: .code, enabled: all), .folder)
        let chatAll = enabled(mode: .chat, folder: true, git: true, agents: true, background: true)
        XCTAssertEqual(InspectorTab.resolve(stored: "", mode: .chat, enabled: chatAll), .overview)
        XCTAssertEqual(InspectorTab.resolve(stored: "Changes", mode: .chat, enabled: chatAll), .overview, "Chat has no Changes slot")
    }

    func testAPickThatIsDisabledFallsBackToTheSurfaceDefaultThenOverview() {
        XCTAssertEqual(InspectorTab.resolve(stored: "Agents", mode: .code, enabled: enabled(folder: true)), .folder)
        XCTAssertEqual(InspectorTab.resolve(stored: "Agents", mode: .chat, enabled: enabled(folder: true)), .overview)
        XCTAssertEqual(InspectorTab.resolve(stored: "Changes", mode: .code, enabled: enabled()), .folder, "no folder: Code stays on its Folder slot")
        XCTAssertEqual(InspectorTab.resolve(stored: "bogus", mode: .code, enabled: enabled()), .folder)
        XCTAssertEqual(InspectorTab.resolve(stored: "Overview", mode: .code, enabled: enabled(folder: true)), .folder, "Code has no Overview")
    }

    func testCodeHasNoOverviewSlotAndChatKeepsIt() {
        func tabs(_ mode: MokunSurfaceMode) -> [InspectorTab] {
            InspectorSlot.all(InspectorSlotFacts(mode: mode)).map(\.tab)
        }
        XCTAssertEqual(tabs(.code), [.folder, .changes, .agents, .background])
        XCTAssertTrue(tabs(.chat).contains(.overview))
    }

    func testLegacyStoredNamesReadAsFolderOverviewAndBackground() {
        XCTAssertEqual(InspectorTab.stored("Files"), .folder)
        XCTAssertEqual(InspectorTab.stored("Chat files"), .overview)
        XCTAssertEqual(InspectorTab.stored("Run log"), .background)
        XCTAssertEqual(InspectorTab.stored("Background"), .background)
        XCTAssertNil(InspectorTab.stored(""))
        XCTAssertEqual(InspectorTab.resolve(stored: "Files", mode: .chat, enabled: enabled(folder: true)), .folder)
        XCTAssertEqual(InspectorTab.resolve(stored: "Run log", mode: .code, enabled: enabled(folder: true, background: true)), .background)
    }

    func testAPickThatIsNotEnabledYetIsNeverRewritten() {
        // Launch: git verdict and task list arrive later; the stored pick must survive until then.
        XCTAssertNil(InspectorTab.migratedStored("Changes"))
        XCTAssertNil(InspectorTab.migratedStored("Background"))
        XCTAssertNil(InspectorTab.migratedStored(""))
        XCTAssertNil(InspectorTab.migratedStored("bogus"))
        XCTAssertEqual(InspectorTab.resolve(stored: "Changes", mode: .code, enabled: enabled(folder: true)), .folder)
        XCTAssertEqual(InspectorTab.resolve(stored: "Changes", mode: .code, enabled: enabled(folder: true, git: true)), .changes)
        XCTAssertEqual(InspectorTab.migratedStored("Files"), "Folder")
        XCTAssertEqual(InspectorTab.migratedStored("Run log"), "Background")
    }

    func testChatFileCatalogKeepsOtherChatsKeptFilesOutOfTheChatsOwnFiles() {
        let created = InspectorArtifact(id: "/c/a.html", path: "/c/a.html", source: "tool", origin: .generated, ref: "artifacts/a.html")
        let uploaded = InspectorArtifact(id: "/u/b.png", path: "/u/b.png", source: "upload", origin: .uploaded, ref: "uploads/b.png")
        let skill = InspectorArtifact(id: "/s/c.docx", path: "/s/c.docx", source: "skill", origin: .generated, ref: "skill_output/c.docx")
        let shared = InspectorArtifact(id: "/l/d.html", path: "/l/d.html", source: "In the project", origin: .generated, ref: "library/d/d.html")
        let catalog = ChatFileCatalog(created: [created], skillOutput: [skill], uploaded: [uploaded], otherKept: [shared])
        XCTAssertEqual(catalog.chatFiles.map(\.id), [created.id, skill.id, uploaded.id])
        XCTAssertEqual(catalog.all.map(\.id), [created.id, skill.id, uploaded.id, shared.id])
        XCTAssertEqual(catalog.generatedIds, [created.id, skill.id])
        XCTAssertEqual(catalog.createdHTML.map(\.id), [created.id])
        XCTAssertEqual(catalog.canvasFiles.map(\.id), [created.id, skill.id, uploaded.id, shared.id])
        XCTAssertTrue(shared.isKept)
        XCTAssertEqual(shared.keptUnit, "library/d")
        XCTAssertTrue(created.canKeep && skill.canKeep)
        XCTAssertFalse(uploaded.canKeep || shared.canKeep)
    }

    func testOverviewSourcesComeFromToolResultsNewestFirst() throws {
        // Stored sessions carry web sources on the tool messages, not the answer.
        let json = """
        [
          {"id": "t1", "order": 1, "role": "tool", "text": "hits", "createdAt": 1, "toolName": "web_search",
           "citations": [{"url": "https://a.example/x", "title": "A"}, {"url": "https://b.example/y", "title": "B"}]},
          {"id": "a1", "order": 2, "role": "assistant", "text": "answer", "createdAt": 2},
          {"id": "u2", "order": 3, "role": "user", "text": "more", "createdAt": 3},
          {"id": "t2", "order": 4, "role": "tool", "text": "page", "createdAt": 4, "toolName": "web_fetch",
           "citations": [{"url": "https://c.example/z", "title": "C"}, {"url": "https://a.example/x", "title": "A"}]}
        ]
        """
        let messages = try JSONDecoder().decode([StoreMessage].self, from: Data(json.utf8))
        XCTAssertEqual(
            ChatOverviewSources.collect(from: messages).map(\.url),
            ["https://c.example/z", "https://a.example/x", "https://b.example/y"]
        )
    }

    func testOverviewSourcesShowALoadedSitesIconOnEverySourceOfThatSite() throws {
        let icon = "data:image/png;base64,iVBORw0KGgo="
        let json = """
        [
          {"id": "t1", "order": 1, "role": "tool", "text": "hits", "createdAt": 1, "toolName": "web_search",
           "citations": [{"url": "https://www.wiki.example/a", "title": "A"}, {"url": "https://shop.example/b", "title": "B"}]},
          {"id": "t2", "order": 2, "role": "tool", "text": "page", "createdAt": 2, "toolName": "web_fetch",
           "citations": [{"url": "https://wiki.example/c", "title": "C", "favicon": "\(icon)"}]}
        ]
        """
        let messages = try JSONDecoder().decode([StoreMessage].self, from: Data(json.utf8))
        let sources = ChatOverviewSources.collect(from: messages)
        XCTAssertEqual(sources.map(\.url), ["https://wiki.example/c", "https://www.wiki.example/a", "https://shop.example/b"])
        XCTAssertEqual(sources.map(\.favicon), [icon, icon, nil], "a site only found in search keeps its letter")
    }

    func testChatInspectorOpensOnEvidenceOfWorkOnly() {
        var facts = TranscriptFacts()
        XCTAssertFalse(ChatOverviewSources.hasContent(facts: facts, catalog: .empty), "a fresh chat, even in a working folder")
        facts.todoCount = 2
        XCTAssertTrue(ChatOverviewSources.hasContent(facts: facts, catalog: .empty))
        for change in [
            { (f: inout TranscriptFacts) in f.sourceCount = 1 },
            { (f: inout TranscriptFacts) in f.hasShellToolRows = true },
            { (f: inout TranscriptFacts) in f.hasSubAgentRuns = true }
        ] {
            var other = TranscriptFacts()
            change(&other)
            XCTAssertTrue(ChatOverviewSources.hasContent(facts: other, catalog: .empty))
        }
        var withFile = ChatFileCatalog()
        withFile.created = [InspectorArtifact(id: "a", path: "/tmp/a.txt", source: "Chat", origin: .generated, ref: "artifacts/a.txt")]
        XCTAssertTrue(ChatOverviewSources.hasContent(facts: TranscriptFacts(), catalog: withFile))
        var onlyOthers = ChatFileCatalog()
        onlyOthers.otherKept = withFile.created
        XCTAssertFalse(ChatOverviewSources.hasContent(facts: TranscriptFacts(), catalog: onlyOthers), "the project's files do not open it")
    }

    func testTranscriptHasShellRows() {
        let messages = [
            StoreMessage(
                id: "u1", order: 0, role: .user, text: "run it",
                reasoning: nil, createdAt: 1, agentId: nil, toolName: nil,
                toolCallId: nil, toolCalls: nil, attachmentPaths: nil,
                documentAttachments: nil, isError: nil, checkpointRunId: nil,
                citations: nil, inlineWidget: nil
            ),
            StoreMessage(
                id: "t1", order: 1, role: .tool, text: "ok",
                reasoning: nil, createdAt: 1, agentId: nil, toolName: "shell_exec",
                toolCallId: "c1", toolCalls: nil, attachmentPaths: nil,
                documentAttachments: nil, isError: nil, checkpointRunId: nil,
                citations: nil, inlineWidget: nil
            )
        ]
        XCTAssertTrue(InspectorTab.transcriptHasShellRows(messages))
        XCTAssertFalse(InspectorTab.transcriptHasShellRows(Array(messages.prefix(1))))
    }

    func testBrowserCopyHasOneFilePerPagePathNamedAfterThePage() throws {
        let directory = FileManager.default.temporaryDirectory
            .appendingPathComponent("mokun-browser-copy-\(UUID().uuidString)", isDirectory: true)
        defer { try? FileManager.default.removeItem(at: directory) }
        let harbor = "/work/chats/s1/artifacts/harbor.html"
        let first = ArtifactBrowserCopy.fileURL(forPagePath: harbor, in: directory)
        XCTAssertEqual(first.lastPathComponent, "harbor.html")
        XCTAssertEqual(first, ArtifactBrowserCopy.fileURL(forPagePath: harbor, in: directory))
        XCTAssertNotEqual(
            first.deletingLastPathComponent(),
            ArtifactBrowserCopy.fileURL(forPagePath: "/work/library/harbor/harbor.html", in: directory)
                .deletingLastPathComponent()
        )
        XCTAssertEqual(ArtifactBrowserCopy.fileURL(forPagePath: "/work/a/pier.htm", in: directory).lastPathComponent, "pier.html")

        let written = try ArtifactBrowserCopy.write(Data("<h1>one</h1>".utf8), forPagePath: harbor, in: directory)
        _ = try ArtifactBrowserCopy.write(Data("<h1>two</h1>".utf8), forPagePath: harbor, in: directory)
        XCTAssertEqual(written, first)
        XCTAssertTrue(try String(contentsOf: written, encoding: .utf8).hasSuffix("<h1>two</h1>"))
        XCTAssertEqual(try FileManager.default.contentsOfDirectory(atPath: written.deletingLastPathComponent().path), ["harbor.html"])
    }

    func testBrowserCopyCarriesThePolicyFirstInTheHead() {
        let html = Data("<!DOCTYPE html><HTML lang=\"de\"><head><title>Hafen</title></head><body>Grüße</body></html>".utf8)
        let text = String(decoding: ArtifactBrowserCopy.guarded(html), as: UTF8.self)
        XCTAssertTrue(text.contains("<head><meta http-equiv=\"Content-Security-Policy\" content=\"default-src 'none'"))
        XCTAssertTrue(text.contains("connect-src 'none'"))
        XCTAssertTrue(text.hasSuffix("<title>Hafen</title></head><body>Grüße</body></html>"))
        let bare = String(decoding: ArtifactBrowserCopy.guarded(Data("<p>x</p>".utf8)), as: UTF8.self)
        XCTAssertTrue(bare.hasPrefix("<meta http-equiv=\"Content-Security-Policy\""))
    }

    func testTextCutNeverSplitsAMultibyteCharacter() {
        let data = Data(String(repeating: "ü", count: 10).utf8)
        let text = ArtifactSourceText.text(from: data, maxBytes: 5)
        XCTAssertTrue(text.hasPrefix("üü"))
        XCTAssertFalse(text.contains("Binary"))
        XCTAssertEqual(ArtifactSourceText.text(from: Data("hallo".utf8), maxBytes: 100), "hallo")
    }

    func testTheSelectedInspectorTabHasOneKeyAndDefault() {
        XCTAssertEqual(MokunDefaultsKey.rightInspectorSelectedTab, "rightInspectorSelectedTab")
        XCTAssertEqual(MokunDefaultsKey.Default.rightInspectorSelectedTab, "", "nothing picked until the user picks")
    }

    func testCompactNumberNeverPrintsAThousandK() {
        let en = Locale(identifier: "en_US")
        XCTAssertEqual(ComposerContextPopover.compactNumber(950, locale: en), "950")
        XCTAssertEqual(ComposerContextPopover.compactNumber(128_000, locale: en), "128K")
        XCTAssertEqual(ComposerContextPopover.compactNumber(999_600, locale: en), "1M")
        XCTAssertEqual(ComposerContextPopover.compactNumber(2_500_000, locale: en), "2.5M")    }
}
