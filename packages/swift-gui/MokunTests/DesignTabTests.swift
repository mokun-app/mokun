import XCTest
import AppKit
@testable import Mokun

/// The Design tab's client half (docs/tracker/Design-Tab-Plan.md WP2.1–2.4):
/// tab ↔ runtime-mode mapping, wire readers shaped like the runtime results,
/// the pure helpers and the store's create → brief → preview flow. Tauri pins
/// the same behavior in `domain/design-draft.test.ts`./ `use-design-tab.test.tsx`.
@MainActor
final class DesignTabTests: XCTestCase {
    // MARK: Tab

    func testDesignIsAClientTabOverTheChatRuntime() {
        XCTAssertEqual(ClientSurface.allCases, [.code, .chat, .design])
        XCTAssertEqual(ClientSurface.design.runtimeMode, .chat)
        XCTAssertEqual(ClientSurface.chat.runtimeMode, .chat)
        XCTAssertEqual(ClientSurface.code.runtimeMode, .code)
        XCTAssertEqual(ClientSurface.of(mode: .chat, designTab: true), .design)
        XCTAssertEqual(ClientSurface.of(mode: .chat, designTab: false), .chat)
        XCTAssertEqual(ClientSurface.of(mode: .code, designTab: true), .code, "the code runtime never shows Design")
        XCTAssertEqual(Set(ClientSurface.allCases.map(\.help)).count, 3)
    }

    func testOpenDesignIsRestoredAndTheStartScreensPickReplacesIt() {
        let defaults = DesignTestDefaults()
        DesignTabStore.prepareLaunch(.design, designProjectId: "site", defaults: defaults)
        let launched = DesignTabStore(defaults: defaults)
        XCTAssertEqual(launched.openProjectId, "site", "the start screen's pick opens that design")
        launched.open("other")
        XCTAssertEqual(DesignTabStore(defaults: defaults).openProjectId, "other", "a relaunch comes back to the open design")
        launched.open(nil)
        XCTAssertNil(DesignTabStore(defaults: defaults).openProjectId, "closing the design forgets it")
    }

    func testDesignTabChoiceIsPersisted() {
        let defaults = DesignTestDefaults()
        let store = DesignTabStore(defaults: defaults)
        XCTAssertFalse(store.designTab)
        store.select(.design)
        XCTAssertEqual(DesignTabStore(defaults: defaults).clientSurface(for: .chat), .design)
        store.select(.chat)
        XCTAssertFalse(DesignTabStore(defaults: defaults).designTab)
    }

    func testOverviewUntilADesignProjectOpens() {
        let store = DesignTabStore(defaults: DesignTestDefaults())
        let projects = [project("plain"), project("site", design: ChatProjectDesign(outputType: "website"))]
        store.select(.design)
        XCTAssertTrue(store.isOverviewDue(mode: .chat, projects: projects))
        store.open("plain")
        XCTAssertNil(store.openProject(in: projects), "only projects with a design fact open as designs")
        store.open("site")
        XCTAssertEqual(store.openProject(in: projects)?.id, "site")
        XCTAssertTrue(store.isPreviewOpen(mode: .chat, projects: projects))
        XCTAssertFalse(store.isOverviewDue(mode: .chat, projects: projects))
        XCTAssertFalse(store.isPreviewOpen(mode: .code, projects: projects))
        XCTAssertEqual(DesignTabStore.designProjects(projects).map(\.id), ["site"])
    }

    // MARK: Pure helpers

    func testNameFromBriefCutsTheFirstLineOnGraphemes() {
        XCTAssertEqual(DesignTabText.nameFromBrief("  Fitness onboarding\nCalm and spacious"), "Fitness onboarding")
        XCTAssertEqual(DesignTabText.nameFromBrief("   \n "), "Design")
        let family = "👩‍👩‍👧"
        let long = String(repeating: family, count: 60)
        let name = DesignTabText.nameFromBrief(long)
        XCTAssertEqual(name.count, 48)
        XCTAssertEqual(name, String(repeating: family, count: 47) + "…")
        XCTAssertEqual(DesignTabText.nameFromBrief(String(repeating: "a", count: 46) + " bcd"), String(repeating: "a", count: 46) + "…")
    }

    func testSwatchHexParsing() throws {
        let rgb = try XCTUnwrap(DesignSwatch.rgb("#FF8000"))
        XCTAssertEqual(rgb.red, 1)
        XCTAssertEqual(rgb.green, 128.0 / 255, accuracy: 0.0001)
        XCTAssertEqual(rgb.blue, 0)
        for bad in ["#ff80", "ff80000", "#gg0000", "#ff80001", ""] {
            XCTAssertNil(DesignSwatch.rgb(bad), bad)
        }
    }

    func testExportNamesUseThePageStem() {
        XCTAssertEqual(DesignExportFormat.pdf.fileName(for: "artifacts/landing/index.html"), "index.pdf")
        XCTAssertEqual(DesignExportFormat.zip.fileName(for: "artifacts/landing/variant-b.html"), "variant-b.zip")
    }

    // MARK: Wire readers

    func testPackCatalogDecodesTheRuntimeShape() throws {
        let pack = DesignPack.decode(try json("""
        {"available": true,
         "outputTypes": [
           {"id": "deck", "skill": "slides", "title": "Slides", "icon": "presentation-chart",
            "description": "A 16:9 slide deck."},
           {"id": "poster", "skill": "x", "title": "Poster", "icon": "image"},
           {"id": "Not An Id!", "title": "Shape-invalid"},
           {"id": "", "title": "Empty"},
           {"id": "website", "skill": "web"}
         ],
         "templates": [
           {"id": "pitch", "outputType": "deck", "skill": "slides", "title": "Pitch", "description": "Investor pitch", "guide": "g"},
           {"id": "", "outputType": "deck"},
           {"id": "landing", "outputType": "website", "title": "Landing"},
           {"id": "print", "outputType": "poster", "title": "Print"},
           {"id": "bad", "outputType": "Not An Id!"}
         ],
         "designSystems": [
           {"id": "calm", "title": "Calm", "category": "minimal", "summary": "Soft", "swatches": ["#112233", "red", "#AABBCC"]},
           {"title": "No id"}
         ]}
        """))
        XCTAssertTrue(pack.available)
        // No client whitelist: any shape-valid id the runtime serves is a type (a new one needs no client change).
        XCTAssertEqual(pack.outputTypes.map(\.id), ["deck", "poster", "website"])
        XCTAssertEqual(pack.outputType("deck")?.description, "A 16:9 slide deck.")
        XCTAssertEqual(pack.outputType("website")?.description, "", "an older runtime sends no description")
        XCTAssertEqual(pack.templates(for: "poster").map(\.id), ["print"])
        XCTAssertFalse(pack.templates.contains { $0.id == "bad" })
        XCTAssertEqual(pack.outputTypes.last?.title, "website", "a missing title falls back to the id")
        XCTAssertEqual(pack.outputTypes.last?.icon, "palette")
        XCTAssertEqual(pack.templates(for: "deck").map(\.id), ["pitch"])
        XCTAssertEqual(pack.outputTypeTitle("deck"), "Slides")
        XCTAssertEqual(pack.designSystems.map(\.id), ["calm"])
        XCTAssertEqual(pack.designSystems.first?.swatches, ["#112233", "#AABBCC"])
        XCTAssertEqual(DesignPack.decode(nil), .empty)
    }

    func testCoverAndPreviewListDecode() throws {
        let cover = DesignCover.decode(try json("""
        {"cover": {"ref": "artifacts/a/index.html", "sessionId": "s1", "modifiedAt": 5, "jpegBase64": "AAEC"}}
        """))
        XCTAssertEqual(cover?.ref, "artifacts/a/index.html")
        XCTAssertEqual(cover?.jpeg, Data([0, 1, 2]))
        XCTAssertNil(DesignCover.decode(try json(#"{"cover": null}"#)))

        let units = DesignPreviewUnit.decodeList(try json("""
        {"success": true, "units": [
          {"sessionId": "s1", "unit": "artifacts/landing", "modifiedAt": 9, "pages": [
            {"ref": "artifacts/landing/a.html", "absolutePath": "/p/a.html", "title": "Calm", "modifiedAt": 9, "size": 10},
            {"ref": "artifacts/landing/b.html", "absolutePath": "/p/b.html", "modifiedAt": 8, "size": 10},
            {"ref": "", "absolutePath": "/p/c.html"}
          ]},
          {"unit": "artifacts/empty", "pages": []}
        ]}
        """))
        XCTAssertEqual(units.map(\.unit), ["artifacts/landing"])
        XCTAssertEqual(units.first?.pages.map(\.label), ["Calm", "b.html"])
        XCTAssertEqual(units.first?.pages.first?.id, "s1/artifacts/landing/a.html", "refs repeat across chats")
    }

    func testChatProjectRecordsCarryTheDesignFact() throws {
        let data = Data("""
        {"id": "p", "name": "Site", "rootPath": "/p", "design": {"outputType": "website", "designSystem": "calm"}}
        """.utf8)
        let decoded = try JSONDecoder().decode(ChatProject.self, from: data)
        XCTAssertEqual(decoded.design, ChatProjectDesign(outputType: "website", template: nil, designSystem: "calm"))
        let plain = try JSONDecoder().decode(ChatProject.self, from: Data(#"{"id": "q", "name": "Q", "rootPath": "/q", "design": null}"#.utf8))
        XCTAssertNil(plain.design)
        XCTAssertEqual(decoded.design?.wireValue as? [String: String], ["outputType": "website", "designSystem": "calm"])
    }

    // MARK: Selection + layout

    func testPreviewFollowsTheNewestPageUntilTheUserPicks() {
        let units = [
            unit("artifacts/new", [("artifacts/new/a.html", 5), ("artifacts/new/c.html", 9), ("artifacts/new/b.html", 7)]),
            unit("artifacts/old", [("artifacts/old/x.html", 1)]),
            unit("artifacts/other", [("artifacts/other/y.html", 20)], chat: "s2")
        ]
        // The newest page by time (a variant written after A), within the shown chat first.
        XCTAssertEqual(DesignTabStore.nextSelection(units: units, current: "s1/artifacts/old/x.html", followNewest: true, chat: "s1"), "s1/artifacts/new/c.html")
        XCTAssertEqual(DesignTabStore.nextSelection(units: units, current: "s1/artifacts/old/x.html", followNewest: false, chat: "s1"), "s1/artifacts/old/x.html")
        XCTAssertEqual(DesignTabStore.nextSelection(units: units, current: "s1/artifacts/gone.html", followNewest: false, chat: "s1"), "s1/artifacts/new/c.html")
        // A chat without pages of its own shows the project's newest.
        XCTAssertEqual(DesignTabStore.nextSelection(units: units, current: nil, followNewest: true, chat: "fresh"), "s2/artifacts/other/y.html")
        XCTAssertNil(DesignTabStore.nextSelection(units: [], current: nil, followNewest: true, chat: "s1"))
    }

    func testSystemPickerFiltersPreviewsAndKnowsTheCurrentSystem() async throws {
        let systems = [
            DesignSystemEntry(id: "minimal", title: "Minimal", category: "", summary: "quiet mono", swatches: []),
            DesignSystemEntry(id: "acme", title: "Acme Glass", category: "", summary: "calm glass", swatches: [], imported: true)
        ]
        XCTAssertEqual(DesignTabStore.matchingSystems(systems, query: "glass").map(\.id), ["acme"])
        XCTAssertEqual(DesignTabStore.matchingSystems(systems, query: "").count, 2)
        XCTAssertTrue(DesignSystemSwitchPanel.isCurrent(systems[0], ChatProjectDesign(outputType: "deck", designSystem: "minimal")))
        XCTAssertTrue(DesignSystemSwitchPanel.isCurrent(
            systems[1], ChatProjectDesign(outputType: "deck", designSystem: nil, importedDesignSystem: "Acme Glass")
        ), "a library system the project copied is named by its title")
        XCTAssertFalse(DesignSystemSwitchPanel.isCurrent(systems[0], nil))
        let pack = DesignPack(designSystems: systems)
        XCTAssertNil(DesignSystemSwitchPanel.current(in: pack, ChatProjectDesign(outputType: "deck", designSystem: "gone")), "an id the catalog lacks follows no entry")
        XCTAssertEqual(DesignSystemSwitchPanel.current(in: pack, ChatProjectDesign(outputType: "deck", designSystem: "minimal"))?.title, "Minimal")
        XCTAssertEqual(DesignSystemSwitchPanel.current(
            in: pack, ChatProjectDesign(outputType: "deck", importedDesignSystem: "Acme Glass")
        )?.id, "acme")
        XCTAssertNil(DesignSystemSwitchPanel.current(in: pack, nil))

        let preview = DesignSystemPreview.decode(try json("""
        {"success": true, "preview": {"system": {"id": "acme", "title": "Acme Glass", "summary": "calm",
          "swatches": ["#F2F2F4", "nope"]}, "markdown": "# Acme"}}
        """))
        XCTAssertEqual(preview?.swatches, ["#F2F2F4"])
        XCTAssertEqual(preview?.markdown, "# Acme")
        XCTAssertNil(DesignSystemPreview.decode(try json(#"{"success": false}"#)))

        let client = DesignClientFake()
        let store = DesignTabStore(defaults: DesignTestDefaults())
        store.client = client
        await store.loadSystemPreview("minimal")
        XCTAssertEqual(store.systemPreview?.markdown, "# minimal")
        await store.loadSystemPreview(nil)
        XCTAssertNil(store.systemPreview)
    }

    func testEditModePreviewsLiveAndSavesStyleThenText() async throws {
        let client = DesignClientFake()
        let store = DesignTabStore(defaults: DesignTestDefaults())
        store.client = client
        let edits = store.edits
        edits.settle = .seconds(60)
        edits.setPage(sessionId: "s1", ref: "artifacts/a/a.html")
        edits.begin(DesignEditTarget(
            anchor: try XCTUnwrap(DesignPinAnchor.decode(try json(#"{"selector": "h1", "label": "Heading"}"#))),
            text: "Hello",
            style: ["color": "rgb(1, 2, 3)", "font-size": "32px"]
        ))
        XCTAssertEqual(edits.mode, .editing)
        XCTAssertEqual(edits.styleValue("font-size"), "32px")
        edits.setStyle("color", "#FF0000")
        for _ in 0..<40 where client.edited.isEmpty { await Task.yield() }
        XCTAssertEqual(client.edited.first?.preview, true, "a style change previews live first")
        for _ in 0..<40 where store.preview.previewCSS == nil { await Task.yield() }
        XCTAssertEqual(store.preview.previewCSS, "/* preview */", "the preview's stylesheet goes to the page agent")
        edits.draftText = "Hi"
        await edits.flush()
        XCTAssertEqual(client.edited.filter { !$0.preview }.map(\.edit), [
            .style(selector: "h1", props: ["color": "#FF0000"]),
            .text(from: "Hello", to: "Hi", selector: "h1")
        ])
        XCTAssertEqual(edits.mode, .editing, "the session stays open on what was written")
        XCTAssertEqual(store.preview.previewCSS, "/* preview */", "the preview stays until the selection ends, so the page never flashes back")
        edits.end()
        XCTAssertNil(store.preview.previewCSS, "the written page carries the change; the preview styles go")

        client.pageTokens = DesignToken.decodeList(try json(##"{"tokens": [{"name": "--accent", "value": "#d9480f", "kind": "color"}]}"##))
        await edits.startTweaks()
        XCTAssertEqual(edits.tokens.map(\.name), ["--accent"])
        client.editFailure = "nope"
        edits.setToken("--accent", "#000000")
        await edits.flush()
        XCTAssertEqual(edits.error, "nope")
        XCTAssertEqual(edits.mode, .tweaking, "a refused save keeps the drafts")
    }

    func testVersionsListAPageAndRestoreOne() async throws {
        let client = DesignClientFake()
        client.pageVersions = DesignPageVersion.decodeList(try json("""
        {"success": true, "versions": [
          {"runId": "r2", "label": "make it calmer", "startedAt": 2000, "snapshotPath": "/c/r2/a.html"},
          {"runId": "r1", "label": "first draft", "startedAt": 1000}
        ]}
        """))
        let store = DesignTabStore(defaults: DesignTestDefaults())
        store.client = client
        let versions = store.versions
        versions.setPage(DesignPreviewPage(sessionId: "s1", ref: "artifacts/a/a.html", absolutePath: "/p/a.html", title: nil, modifiedAt: 1))
        await versions.load()
        XCTAssertEqual(versions.versions.map(\.runId), ["r2", "r1"])
        XCTAssertNil(versions.versions.last?.snapshotPath, "a run that created the page has no earlier state")
        versions.show(versions.versions[1])
        XCTAssertFalse(versions.isViewingEarlier, "a run that created the page has nothing to show")
        versions.show(versions.versions[0])
        XCTAssertTrue(versions.isViewingEarlier, "the History banner stays until the user leaves the version")
        XCTAssertEqual(versions.shownRunId, "r2", "the preview loads that run's version at the page's URL")
        versions.setPage(DesignPreviewPage(sessionId: "s1", ref: "artifacts/a/a.html", absolutePath: "/p/a.html", title: nil, modifiedAt: 1))
        XCTAssertTrue(versions.isViewingEarlier, "the same page at the same version keeps the banner")
        let restored = await versions.restore(versions.versions[0])
        XCTAssertTrue(restored)
        XCTAssertEqual(client.restored, ["r2"])
        XCTAssertFalse(versions.isViewingEarlier, "a restore shows the current page")
        versions.show(versions.versions[0])
        versions.setPage(DesignPreviewPage(sessionId: "s1", ref: "artifacts/a/a.html", absolutePath: "/p/a.html", title: nil, modifiedAt: 2))
        XCTAssertFalse(versions.isViewingEarlier, "a new write of the page ends viewing an earlier version")
    }

    func testTokenNumbersKeepTheirUnit() {
        XCTAssertEqual(DesignTokenNumber("16px").with(24), "24px")
        XCTAssertEqual(DesignTokenNumber("1.5rem").with(2.256), "2.26rem")
        XCTAssertEqual(DesignTokenNumber("16px").range, 0...48)
        XCTAssertEqual(DesignTokenNumber("0").range, 0...1)
        XCTAssertEqual(DesignCSSColor.hex(DesignCSSColor.color("rgb(255, 0, 16)")!), "#FF0010")
    }

    func testOverviewSearchMatchesEveryWordOfNameOrBrief() {
        let projects = [
            project("a", name: "Fitness Onboarding", summary: "calm and spacious"),
            project("b", name: "Café landing", summary: "warm"),
            project("c", name: "Pitch", summary: "investor deck")
        ]
        XCTAssertEqual(DesignTabStore.matching(projects, query: "").map(\.id), ["a", "b", "c"])
        XCTAssertEqual(DesignTabStore.matching(projects, query: "onboarding CALM").map(\.id), ["a"])
        XCTAssertEqual(DesignTabStore.matching(projects, query: "cafe").map(\.id), ["b"], "diacritics fold")
        XCTAssertEqual(DesignTabStore.matching(projects, query: "deck pitch").map(\.id), ["c"])
        XCTAssertTrue(DesignTabStore.matching(projects, query: "nothing").isEmpty)
    }

    func testDuplicatingADesignAddsItsCopyToTheDesignList() async throws {
        let root = FileManager.default.temporaryDirectory
            .appendingPathComponent("mokun-design-dup-\(UUID().uuidString)", isDirectory: true)
        try FileManager.default.createDirectory(at: root, withIntermediateDirectories: true)
        defer { try? FileManager.default.removeItem(at: root) }
        let runtime = DesignProjectRuntimeFake(root: root)
        let projects = ChatProjectStore(appSupportRoot: root, defaults: DesignTestDefaults())
        projects.runtimeAPI = runtime
        let created = try await projects.createProject(
            name: "Deck", design: ChatProjectDesign(outputType: "deck", template: nil, designSystem: nil)
        )
        let copy = try await projects.duplicateProject(created)
        XCTAssertEqual(copy.name, "Deck copy")
        XCTAssertEqual(DesignTabStore.designProjects(projects.projects).map(\.id).sorted(), [created.id, copy.id].sorted())
    }

    func testAStaleRuntimeListsNothing() async {
        let client = DesignClientFake()
        client.previews = [unit("artifacts/a", [("artifacts/a/a.html", 1)])]
        let store = DesignTabStore(defaults: DesignTestDefaults())
        store.client = client
        store.open("p1")
        store.refreshPreviews(sessionId: "s1", servesProject: false)
        for _ in 0..<10 { await Task.yield() }
        XCTAssertTrue(store.units.isEmpty, "a runtime still serving the previous project lists nothing")
    }

    func testPickingAPageNeverSwapsTheChatButAnActionAddressesItsChat() async {
        let client = DesignClientFake()
        client.previews = [unit("artifacts/a", [("artifacts/a/a.html", 1)], chat: "s2")]
        let store = DesignTabStore(defaults: DesignTestDefaults())
        store.client = client
        store.open("p1")
        store.refreshPreviews(sessionId: "s1")
        for _ in 0..<20 where store.units.isEmpty { await Task.yield() }
        XCTAssertEqual(store.selectedPage?.sessionId, "s2")
        store.selectPage("s2/artifacts/a/a.html")
        for _ in 0..<10 { await Task.yield() }
        XCTAssertTrue(client.focused.isEmpty, "picking a page is looking — the chat stays")
        store.request(.improve, shownChat: "s1")
        store.request(.improve, shownChat: "s1")
        for _ in 0..<40 where client.requested.count < 2 || client.focused.isEmpty { await Task.yield() }
        XCTAssertEqual(client.focused.first, "s2")
        XCTAssertEqual(client.requested.map(\.kind), [.improve, .improve])
        XCTAssertEqual(client.requested.first?.sessionId, "s2", "the runtime words and sends it into the page's chat")
        XCTAssertEqual(client.requested.first?.ref, "artifacts/a/a.html")
    }

    func testUpdatePagesAsksTheChatForARestyleNamingWhatChanged() async {
        let client = DesignClientFake()
        client.previews = [unit("artifacts/a", [("artifacts/a/a.html", 1)], chat: "s1")]
        let store = DesignTabStore(defaults: DesignTestDefaults())
        store.client = client
        store.open("p1")
        store.refreshPreviews(sessionId: "s1")
        for _ in 0..<20 where store.units.isEmpty { await Task.yield() }
        let changed = DesignPageDrift(components: ["Hero"], tokens: ["accent"])
        store.request(.restyle, changed: changed, shownChat: "s1")
        for _ in 0..<40 where client.requested.isEmpty { await Task.yield() }
        XCTAssertEqual(client.requested.map(\.kind), [.restyle])
        XCTAssertEqual(client.requestedChanges, [changed], "the page's changed names ride as data")
        XCTAssertFalse(DesignActionKind.restyle.label.lowercased().contains("drift"))
    }

    func testContinueInCodeFillsTheChosenFoldersComposerAndKeepsARefusalInThePicker() async {
        let client = DesignClientFake()
        let store = DesignTabStore(defaults: DesignTestDefaults())
        store.client = client
        let code = URL(fileURLWithPath: "/work/app")
        store.handoffPicker = DesignHandoffPicker(projectId: "p1", targets: [])
        let handoff = await store.prepareHandoff(projectId: "p1", target: code)
        XCTAssertEqual(client.handoffTargets, ["/work/app"], "the runtime writes into the chosen folder")
        XCTAssertEqual(handoff?.dir, "/work/app/.mokun/design-handoff/p1")
        XCTAssertNil(store.takeCodeComposerPrefill(surface: .chat, codeRuntimeFolder: code), "only the Code tab's composer takes it")
        XCTAssertNil(
            store.takeCodeComposerPrefill(surface: .code, codeRuntimeFolder: nil),
            "not while the code runtime (re)starts"
        )
        XCTAssertNil(
            store.takeCodeComposerPrefill(surface: .code, codeRuntimeFolder: URL(fileURLWithPath: "/work/other")),
            "not in another code folder"
        )
        XCTAssertEqual(
            store.takeCodeComposerPrefill(surface: .code, codeRuntimeFolder: URL(fileURLWithPath: "/work/app/")),
            "Implement .mokun/design-handoff/p1/"
        )
        XCTAssertNil(store.takeCodeComposerPrefill(surface: .code, codeRuntimeFolder: code), "taken once")

        client.handoffFailure = "This design has no pages yet."
        let refused = await store.prepareHandoff(projectId: "p1", target: code)
        XCTAssertNil(refused)
        XCTAssertEqual(store.handoffPicker?.error, "This design has no pages yet.", "the reason stays in the open picker")
        XCTAssertNil(store.previewError)
        XCTAssertNil(store.codeComposerPrefill)
        XCTAssertFalse(store.isPreparingHandoff)
    }

    func testTheHandoffPickerOpensOnTheCurrentCodeFolderAndClosesOnlyWhenIdle() {
        let store = DesignTabStore(defaults: DesignTestDefaults())
        store.openHandoffPicker(projectId: "p1", recents: [], currentCodePath: nil)
        XCTAssertEqual(store.handoffPicker?.targets, [], "no recents: only Choose Folder…")
        XCTAssertNil(store.handoffPicker?.selectedTarget)
        store.isPreparingHandoff = true
        store.closeHandoffPicker()
        XCTAssertNotNil(store.handoffPicker, "a running hand-off keeps its window")
        store.isPreparingHandoff = false
        store.closeHandoffPicker()
        XCTAssertNil(store.handoffPicker)
    }

    func testADesignSystemProjectAddsItsShownPageFolderToTheLibrary() async {
        let client = DesignClientFake()
        client.previews = [unit("artifacts/acme", [("artifacts/acme/index.html", 1)], chat: "s2")]
        let store = DesignTabStore(defaults: DesignTestDefaults())
        store.client = client
        store.open("p1")
        store.refreshPreviews(sessionId: "s1")
        for _ in 0..<20 where store.units.isEmpty { await Task.yield() }
        store.addShownSystemToLibrary()
        for _ in 0..<40 where store.notice == nil { await Task.yield() }
        XCTAssertEqual(client.addedToLibrary.first?.ref, "artifacts/acme/index.html")
        XCTAssertEqual(client.addedToLibrary.first?.sessionId, "s2", "the page's own chat resolves it")
        XCTAssertEqual(store.pack.designSystems.map(\.title), ["Acme"], "the picker lists it at once")
        XCTAssertEqual(store.notice?.text, "“Acme” is in your design systems.")
    }

    func testCoversShowLoadingUntilTheRuntimeAnswersEvenWithoutACover() async {
        let client = DesignClientFake()
        let store = DesignTabStore(defaults: DesignTestDefaults())
        store.client = client
        let site = project("site", design: ChatProjectDesign(outputType: "website"))
        XCTAssertFalse(store.coversAnswered.contains(site.id))
        store.loadCovers(for: [project("plain"), site])
        for _ in 0..<40 where !store.coversAnswered.contains(site.id) { await Task.yield() }
        XCTAssertEqual(store.coversAnswered, [site.id], "plain chat projects have no cover to wait for")
        XCTAssertNil(store.covers[site.id], "no page yet: the placeholder, not a spinner")
    }

    func testAnOpenPreviewAsksForTheWidestCompanion() throws {
        XCTAssertNil(DesignTabStore.previewCompanionWidth(previewOpen: false, companion: .browser, dragged: nil))
        XCTAssertNil(DesignTabStore.previewCompanionWidth(previewOpen: true, companion: .canvas, dragged: nil))
        XCTAssertEqual(DesignTabStore.previewCompanionWidth(previewOpen: true, companion: .browser, dragged: 500), 500)
        let widest = try XCTUnwrap(DesignTabStore.previewCompanionWidth(previewOpen: true, companion: .browser, dragged: nil))
        let layout = MainShellLayout.resolve(
            windowWidth: 1600,
            inspectorMode: "auto",
            surface: .chat,
            supportsInspector: true,
            sidebarMode: "hidden",
            companion: .browser,
            companionWidth: widest
        )
        XCTAssertEqual(layout.companion.presentation, .split)
        XCTAssertEqual(layout.companion.chatWidth, MainShellLayout.companionChatMinWidth, "the chat keeps its minimum (S3)")
        XCTAssertEqual(layout.companion.companionWidth, layout.middleWidth - MainShellLayout.companionChatMinWidth)
    }

    // MARK: Create → brief → review

    func testCreatedProjectCarriesTheBriefForItsRuntime() async throws {
        let root = FileManager.default.temporaryDirectory
            .appendingPathComponent("mokun-design-tests-\(UUID().uuidString)", isDirectory: true)
        try FileManager.default.createDirectory(at: root, withIntermediateDirectories: true)
        defer { try? FileManager.default.removeItem(at: root) }
        let runtime = DesignProjectRuntimeFake(root: root)
        let projects = ChatProjectStore(appSupportRoot: root, defaults: DesignTestDefaults())
        projects.runtimeAPI = runtime
        let client = DesignClientFake()
        let store = DesignTabStore(defaults: DesignTestDefaults())
        store.client = client

        let created = await store.create(
            brief: "  Fitness onboarding\nCalm  ",
            outputType: "app_mockup",
            template: "ios",
            designSystem: nil,
            projects: projects
        )
        let project = try XCTUnwrap(created)
        XCTAssertEqual(runtime.created.first?.name, "Fitness onboarding")
        XCTAssertEqual(runtime.created.first?.design, ChatProjectDesign(outputType: "app_mockup", template: "ios", designSystem: nil))
        XCTAssertEqual(store.openProjectId, project.id)
        // The brief travels with the project; its runtime sends it, the client never does.
        XCTAssertEqual(runtime.briefs, ["Fitness onboarding\nCalm"])
        XCTAssertTrue(client.sent.isEmpty)

        let withFiles = await store.create(
            brief: "Site", outputType: "website", template: nil, designSystem: nil,
            files: [URL(fileURLWithPath: "/tmp/screen.png")], projects: projects
        )
        let filed = try XCTUnwrap(withFiles)
        XCTAssertEqual(client.briefFiles.map(\.projectId), [filed.id])
        XCTAssertEqual(client.briefFiles.first?.path, "/tmp/screen.png")
    }

    func testSetUpCreatesTheProjectHostSideInOneStep() async throws {
        let root = FileManager.default.temporaryDirectory
            .appendingPathComponent("mokun-design-tests-\(UUID().uuidString)", isDirectory: true)
        try FileManager.default.createDirectory(at: root, withIntermediateDirectories: true)
        defer { try? FileManager.default.removeItem(at: root) }
        let runtime = DesignProjectRuntimeFake(root: root)
        let projects = ChatProjectStore(appSupportRoot: root, defaults: DesignTestDefaults())
        projects.runtimeAPI = runtime
        let client = DesignClientFake()
        client.oneStep = { form in
            let id = try await runtime.createChatProject(
                name: form.trimmedName, summary: "", icon: nil, color: nil,
                design: ChatProjectDesign(outputType: DesignTabStore.designSystemOutputType), brief: "Build \(form.trimmedName)."
            )
            return DesignSystemSetupCreated(projectId: id, brief: "Build \(form.trimmedName).", warnings: ["huge/repo: skipped"])
        }
        let store = DesignTabStore(defaults: DesignTestDefaults())
        store.client = client
        store.isSetupOpen = true
        store.setup.form.name = "Northwind"
        store.setup.repositoryDraft = "nw/ui"

        let created = await store.continueDesignSystemSetup(projects: projects)
        let project = try XCTUnwrap(created)
        XCTAssertEqual(client.oneStepForms.first?.githubUrls, ["https://github.com/nw/ui"])
        XCTAssertTrue(client.setupForms.isEmpty, "no client-side prepare")
        XCTAssertTrue(client.briefFiles.isEmpty && runtime.readOnlyPaths.isEmpty, "the host attaches everything")
        XCTAssertEqual(store.openProjectId, project.id)
        XCTAssertEqual(store.pendingBrief(for: project.id), "Build Northwind.")
        XCTAssertEqual(store.notice?.text, "huge/repo: skipped", "what the host skipped is shown")
        XCTAssertFalse(store.isSetupOpen)

        client.oneStep = { _ in throw APIError.serverError("git is not installed on this Mac.") }
        store.isSetupOpen = true
        store.setup.form.name = "Acme"
        let failed = await store.continueDesignSystemSetup(projects: projects)
        XCTAssertNil(failed)
        XCTAssertTrue(store.isSetupOpen)
        XCTAssertEqual(store.setup.error, "git is not installed on this Mac.")
        XCTAssertTrue(client.setupForms.isEmpty, "a refusal is not an older host")
    }

    func testSetUpOnAnOlderHostPreparesThenCreatesClientSide() async throws {
        let root = FileManager.default.temporaryDirectory
            .appendingPathComponent("mokun-design-tests-\(UUID().uuidString)", isDirectory: true)
        try FileManager.default.createDirectory(at: root, withIntermediateDirectories: true)
        defer { try? FileManager.default.removeItem(at: root) }
        let runtime = DesignProjectRuntimeFake(root: root)
        let projects = ChatProjectStore(appSupportRoot: root, defaults: DesignTestDefaults())
        projects.runtimeAPI = runtime
        let client = DesignClientFake()
        client.setupAnswer = DesignSystemSetupPrepared(
            brief: "Build the Northwind design system from these sources.",
            readOnlyPaths: ["/cfg/design-sources/nw-ui"],
            files: ["/cfg/design-sources/brand.fig.tokens.json"],
            warnings: []
        )
        let store = DesignTabStore(defaults: DesignTestDefaults())
        store.client = client
        store.isSetupOpen = true
        store.setup.form.name = "Northwind"
        store.setup.form.figFiles = [URL(fileURLWithPath: "/d/brand.fig")]
        store.setup.form.officeFiles = [URL(fileURLWithPath: "/d/brand.potx")]
        store.setup.repositoryDraft = "nw/ui"

        let created = await store.continueDesignSystemSetup(projects: projects)
        let project = try XCTUnwrap(created)
        XCTAssertEqual(client.setupForms.first?.githubUrls, ["https://github.com/nw/ui"], "a typed link counts without Add")
        XCTAssertEqual(client.setupForms.first?.figFiles.map(\.path), ["/d/brand.fig"])
        XCTAssertEqual(client.setupForms.first?.officeFiles.map(\.path), ["/d/brand.potx"])
        XCTAssertEqual(runtime.created.first?.name, "Northwind", "named as the user named it, not by the brief")
        XCTAssertEqual(runtime.created.first?.design?.outputType, DesignTabStore.designSystemOutputType)
        XCTAssertEqual(runtime.briefs.last, "Build the Northwind design system from these sources.")
        XCTAssertEqual(client.briefFiles.map(\.path), ["/cfg/design-sources/brand.fig.tokens.json"])
        XCTAssertEqual(runtime.readOnlyPaths.map(\.path), ["/cfg/design-sources/nw-ui"])
        XCTAssertEqual(runtime.readOnlyPaths.first?.id, project.id)
        XCTAssertFalse(store.isSetupOpen)
        XCTAssertEqual(store.openProjectId, project.id)
        XCTAssertEqual(store.setup.form, DesignSystemSetupForm(), "the form starts empty next time")
    }

    func testSetUpOnAnOlderRuntimeFallsBackToTheDraftAndAFailureStays() async throws {
        let client = DesignClientFake()
        let store = DesignTabStore(defaults: DesignTestDefaults())
        store.client = client
        let projects = ChatProjectStore(appSupportRoot: FileManager.default.temporaryDirectory, defaults: DesignTestDefaults())
        store.isSetupOpen = true
        store.setup.form.name = "Acme"
        store.setup.form.notes = "Rounded"
        store.setup.form.assetFiles = [URL(fileURLWithPath: "/d/logo.svg")]
        let none = await store.continueDesignSystemSetup(projects: projects)
        XCTAssertNil(none)
        XCTAssertFalse(store.isSetupOpen, "back on the start page with the draft")
        XCTAssertEqual(store.draft.brief, "Acme\n\nRounded")
        XCTAssertEqual(store.draft.files.map(\.path), ["/d/logo.svg"])

        client.setupFailure = "git is not installed on this Mac."
        store.isSetupOpen = true
        store.setup.form.name = "Acme"
        let failed = await store.continueDesignSystemSetup(projects: projects)
        XCTAssertNil(failed)
        XCTAssertTrue(store.isSetupOpen, "a failure keeps the form")
        XCTAssertEqual(store.setup.error, "git is not installed on this Mac.")
    }

    func testGitHubContextFetchesTheRepositoryAsAReadOnlyFolder() async throws {
        let root = FileManager.default.temporaryDirectory
            .appendingPathComponent("mokun-design-tests-\(UUID().uuidString)", isDirectory: true)
        try FileManager.default.createDirectory(at: root, withIntermediateDirectories: true)
        defer { try? FileManager.default.removeItem(at: root) }
        let runtime = DesignProjectRuntimeFake(root: root)
        let projects = ChatProjectStore(appSupportRoot: root, defaults: DesignTestDefaults())
        projects.runtimeAPI = runtime
        let client = DesignClientFake()
        let store = DesignTabStore(defaults: DesignTestDefaults())
        store.client = client
        let id = try await runtime.createChatProject(
            name: "Site", summary: "", icon: nil, color: nil, design: ChatProjectDesign(outputType: "website"), brief: nil
        )
        await projects.refresh()
        let project = try XCTUnwrap(projects.project(with: id))
        store.open(id)

        client.fetchedSourcePath = "/cfg/design-sources/acme-ui"
        let added = await store.addSourceLink("acme/ui", to: project, projects: projects)
        XCTAssertTrue(added)
        XCTAssertEqual(client.fetchedURLs, ["https://github.com/acme/ui"])
        XCTAssertTrue(client.setupForms.isEmpty, "no detour through the setup step")
        XCTAssertEqual(runtime.readOnlyPaths.map(\.path), ["/cfg/design-sources/acme-ui"])

        client.fetchFailure = "That repository is larger than 200 MB."
        let refused = await store.addSourceLink("acme/huge", to: project, projects: projects)
        XCTAssertFalse(refused)
        XCTAssertEqual(store.contextError, "That repository is larger than 200 MB.")
        store.open("other")
        XCTAssertNil(store.contextError, "the next design starts without it")
        client.fetchFailure = "Late answer."
        store.open(id)
        let stale = Task { await store.addSourceLink("acme/late", to: project, projects: projects) }
        store.open("other")
        _ = await stale.value
        XCTAssertNil(store.contextError, "an answer for a design that is no longer open is dropped")
        store.open(id)

        // An older runtime: the setup step fetches it.
        client.fetchFailure = nil
        client.fetchedSourcePath = nil
        client.setupAnswer = DesignSystemSetupPrepared(
            brief: "unused", readOnlyPaths: ["/cfg/design-sources/acme-old"], files: [], warnings: []
        )
        let viaSetup = await store.addSourceLink("acme/old", to: project, projects: projects)
        XCTAssertTrue(viaSetup)
        XCTAssertEqual(client.setupForms.last?.githubUrls, ["https://github.com/acme/old"])
        XCTAssertEqual(runtime.readOnlyPaths.last?.path, "/cfg/design-sources/acme-old")
        XCTAssertNil(store.contextError)
    }

    func testALinkToAWebsiteIsCapturedLikeARepositoryIsFetched() async throws {
        let root = FileManager.default.temporaryDirectory
            .appendingPathComponent("mokun-design-tests-\(UUID().uuidString)", isDirectory: true)
        try FileManager.default.createDirectory(at: root, withIntermediateDirectories: true)
        defer { try? FileManager.default.removeItem(at: root) }
        let runtime = DesignProjectRuntimeFake(root: root)
        let projects = ChatProjectStore(appSupportRoot: root, defaults: DesignTestDefaults())
        projects.runtimeAPI = runtime
        let client = DesignClientFake()
        let store = DesignTabStore(defaults: DesignTestDefaults())
        store.client = client
        let id = try await runtime.createChatProject(
            name: "Site", summary: "", icon: nil, color: nil, design: ChatProjectDesign(outputType: "website"), brief: nil
        )
        await projects.refresh()
        let project = try XCTUnwrap(projects.project(with: id))
        store.open(id)

        client.fetchedSourcePath = "/cfg/design-sources/web/example-1234"
        let added = await store.addSourceLink("https://example.com/brand", to: project, projects: projects)
        XCTAssertTrue(added)
        XCTAssertEqual(client.fetchedURLs, ["https://example.com/brand"], "the runtime splits repository from website; the client sends the address")
        XCTAssertEqual(runtime.readOnlyPaths.last?.path, "/cfg/design-sources/web/example-1234")
        XCTAssertFalse(store.isFetchingSource)

        client.fetchFailure = "That address is on a private network."
        let refused = await store.addSourceLink("https://intranet.example", to: project, projects: projects)
        XCTAssertFalse(refused)
        XCTAssertEqual(store.contextError, "That address is on a private network.", "the runtime's own words")

        let invalid = await store.addSourceLink("example.com", to: project, projects: projects)
        XCTAssertFalse(invalid)
        XCTAssertEqual(store.contextError, DesignSourceLink.notALink("example.com"))
        XCTAssertEqual(client.fetchedURLs.count, 2, "nothing is fetched for text that is no link")

        // A runtime before `fetchDesignSource` takes the website through the setup step's `urls`.
        client.fetchFailure = nil
        client.fetchedSourcePath = nil
        client.setupAnswer = DesignSystemSetupPrepared(brief: "unused", readOnlyPaths: ["/cfg/design-sources/web/old"], files: [], warnings: [])
        let viaSetup = await store.addSourceLink("https://old.example", to: project, projects: projects)
        XCTAssertTrue(viaSetup)
        XCTAssertEqual(client.setupForms.last?.websiteUrls, ["https://old.example"])
        XCTAssertTrue(client.setupForms.last?.githubUrls.isEmpty == true)
    }

    func testAFailedCatalogLoadIsShownAndRetried() async {
        let client = DesignClientFake()
        let store = DesignTabStore(defaults: DesignTestDefaults())
        store.client = client
        XCTAssertEqual(store.packNotice, .loading, "an unloaded catalog is not an empty one")
        client.packFailure = "The design catalog is not available."
        await store.loadPack()
        XCTAssertEqual(store.packNotice, .failed("The design catalog is not available."))
        client.packFailure = nil
        client.library = [DesignSystemEntry(id: "swiss", title: "Swiss", category: "", summary: "", swatches: [])]
        await store.loadPack()
        XCTAssertNil(store.packNotice)
        XCTAssertEqual(store.pack.designSystems.map(\.id), ["swiss"])
        client.packFailure = "later"
        await store.loadPack()
        XCTAssertNil(store.packNotice, "a refresh that fails keeps the catalog on screen")
    }

    func testWhatOneDesignReportedDoesNotFollowToTheNext() {
        let store = DesignTabStore(defaults: DesignTestDefaults())
        store.open("a")
        store.contextError = "could not fetch"
        store.importError = "not imported"
        store.projectsError = "not starred"
        store.isSetupOpen = true
        store.open("b")
        XCTAssertNil(store.contextError)
        XCTAssertNil(store.importError)
        XCTAssertNil(store.projectsError)
        XCTAssertFalse(store.isSetupOpen)
    }

    func testTheSetupCannotBeLeftOrRestartedWhilePreparing() async throws {
        let root = FileManager.default.temporaryDirectory.appendingPathComponent("mokun-design-tests-\(UUID().uuidString)", isDirectory: true)
        try FileManager.default.createDirectory(at: root, withIntermediateDirectories: true)
        defer { try? FileManager.default.removeItem(at: root) }
        let projects = ChatProjectStore(appSupportRoot: root, defaults: DesignTestDefaults())
        let client = DesignClientFake()
        let gate = SetupGate()
        client.oneStep = { _ in
            await gate.wait()
            throw APIError.serverError("stopped")
        }
        let store = DesignTabStore(defaults: DesignTestDefaults())
        store.client = client
        store.pack = DesignPack(outputTypes: [DesignOutputTypeEntry(id: DesignTabStore.designSystemOutputType, title: "System", icon: "palette")])
        store.isSetupOpen = true
        store.setup.form.name = "Acme"
        let run = Task { await store.continueDesignSystemSetup(projects: projects) }
        for _ in 0..<100 where !store.setup.isPreparing { await Task.yield() }
        XCTAssertTrue(store.setup.isPreparing)

        store.closeDesignSystemSetup()
        XCTAssertTrue(store.isSetupOpen, "Back is unavailable while the sources are prepared")
        XCTAssertFalse(store.canLeaveDesignSystemSetup)
        store.openDesignSystemSetup()
        XCTAssertTrue(store.setup.isPreparing, "reopening does not forget the running preparation")
        XCTAssertEqual(store.setup.form.name, "Acme")
        let second = await store.continueDesignSystemSetup(projects: projects)
        XCTAssertNil(second)
        XCTAssertEqual(client.oneStepForms.count, 1, "no second project")

        await gate.open()
        _ = await run.value
        XCTAssertFalse(store.setup.isPreparing)
        store.closeDesignSystemSetup()
        XCTAssertFalse(store.isSetupOpen)
    }

    func testAFailedSetupCanBeRetriedAndAFinishAfterLeavingDoesNotOpenTheProject() async throws {
        let root = FileManager.default.temporaryDirectory
            .appendingPathComponent("mokun-design-tests-\(UUID().uuidString)", isDirectory: true)
        try FileManager.default.createDirectory(at: root, withIntermediateDirectories: true)
        defer { try? FileManager.default.removeItem(at: root) }
        let runtime = DesignProjectRuntimeFake(root: root)
        let projects = ChatProjectStore(appSupportRoot: root, defaults: DesignTestDefaults())
        projects.runtimeAPI = runtime
        let client = DesignClientFake()
        let gate = SetupGate()
        client.oneStep = { _ in throw APIError.serverError("The sources could not be read.") }
        let store = DesignTabStore(defaults: DesignTestDefaults())
        store.client = client
        store.isSetupOpen = true
        store.setup.form.name = "Acme"
        _ = await store.continueDesignSystemSetup(projects: projects)
        XCTAssertNotNil(store.setup.error)
        XCTAssertTrue(store.setup.canContinue, "a failure's message never blocks the next try")

        client.oneStep = { form in
            await gate.wait()
            let id = try await runtime.createChatProject(
                name: form.trimmedName, summary: "", icon: nil, color: nil,
                design: ChatProjectDesign(outputType: DesignTabStore.designSystemOutputType), brief: "Build."
            )
            return DesignSystemSetupCreated(projectId: id, brief: "Build.", warnings: [])
        }
        let run = Task { await store.continueDesignSystemSetup(projects: projects) }
        for _ in 0..<100 where !store.setup.isPreparing { await Task.yield() }
        XCTAssertNil(store.setup.error, "the new run starts clean")
        store.isSetupOpen = false
        await gate.open()
        let finished = await run.value
        XCTAssertNil(finished, "the window stays where the user went")
        XCTAssertNil(store.openProjectId)
        XCTAssertNotNil(store.notice)
        XCTAssertFalse(store.setup.isPreparing)
    }

    func testImportedDesignSystemJoinsTheCatalogUntilRemovedAndAFailureKeepsTheReason() async throws {
        let client = DesignClientFake()
        let store = DesignTabStore(defaults: DesignTestDefaults())
        store.client = client
        let source = URL(fileURLWithPath: "/Users/me/Downloads/Acme.zip")

        client.importFailure = "No design system found"
        let failed = await store.importDesignSystem(from: source)
        XCTAssertNil(failed)
        XCTAssertEqual(store.importError?.hasPrefix("“Acme.zip” was not imported:"), true)
        XCTAssertEqual(client.imported, [source.path])
        XCTAssertFalse(store.isImporting)

        client.importFailure = nil
        let id = await store.importDesignSystem(from: source)
        XCTAssertEqual(id, "acme")
        XCTAssertNil(store.importError)
        XCTAssertEqual(store.pack.designSystems.map(\.id), ["acme"], "the catalog is reloaded")
        XCTAssertEqual(store.pack.designSystems.first?.imported, true)

        await store.removeDesignSystem(id: "acme")
        XCTAssertEqual(client.removed, ["acme"])
        XCTAssertTrue(store.pack.designSystems.isEmpty)
    }

    func testTemplateTilesFollowTheComposersDesignSystem() async throws {
        let client = DesignClientFake()
        client.library = ["calm", "acme"].map {
            DesignSystemEntry(id: $0, title: $0, category: "", summary: "", swatches: [], imported: true)
        }
        let store = DesignTabStore(defaults: DesignTestDefaults())
        store.client = client
        await store.loadPack()
        XCTAssertNil(store.catalogPreviews.templateSystem)

        store.draft.designSystem = "acme"
        XCTAssertEqual(store.catalogPreviews.templateSystem, "acme")
        store.draft.designSystem = "ghost"
        XCTAssertNil(store.catalogPreviews.templateSystem, "a system the catalog does not list draws nothing")
        store.draft.designSystem = "acme"
        await store.removeDesignSystem(id: "acme")
        XCTAssertNil(store.catalogPreviews.templateSystem)
    }

    func testRefusedRemovalPutsTheSystemBackWhereItWasAndKeepsTheSelection() async throws {
        let client = DesignClientFake()
        client.library = ["calm", "acme", "zen"].map {
            DesignSystemEntry(id: $0, title: $0, category: "", summary: "", swatches: [], imported: true)
        }
        let store = DesignTabStore(defaults: DesignTestDefaults())
        store.client = client
        await store.loadPack()
        store.draft.designSystem = "acme"

        client.removeFailure = "unknown_design_system"
        await store.removeDesignSystem(id: "acme")
        XCTAssertEqual(client.removed, ["acme"])
        XCTAssertEqual(store.pack.designSystems.map(\.id), ["calm", "acme", "zen"])
        XCTAssertEqual(store.draft.designSystem, "acme")
        XCTAssertNotNil(store.importError)

        client.removeFailure = nil
        await store.removeDesignSystem(id: "acme")
        XCTAssertEqual(store.pack.designSystems.map(\.id), ["calm", "zen"])
        XCTAssertNil(store.draft.designSystem)
        XCTAssertNil(store.importError)
    }

    func testRenameShowsTheStoredTitleAndARefusalPutsTheOldOneBack() async throws {
        let client = DesignClientFake()
        client.library = ["calm", "acme"].map {
            DesignSystemEntry(id: $0, title: $0.capitalized, category: "", summary: "", swatches: [], imported: true)
        }
        let store = DesignTabStore(defaults: DesignTestDefaults())
        store.client = client
        await store.loadPack()
        store.draft.designSystem = "acme"

        client.renameFailure = "unknown_design_system"
        await store.renameDesignSystem(id: "acme", title: "Studio")
        XCTAssertEqual(client.renamed.map(\.title), ["Studio"])
        XCTAssertEqual(store.pack.designSystems.map(\.title), ["Calm", "Acme"])
        XCTAssertNotNil(store.importError)

        client.renameFailure = nil
        await store.renameDesignSystem(id: "acme", title: "Studio  Two")
        XCTAssertEqual(store.pack.designSystems.map(\.title), ["Calm", "Studio Two"])
        XCTAssertEqual(store.pack.designSystems.map(\.id), ["calm", "acme"], "the id stays")
        XCTAssertEqual(store.draft.designSystem, "acme")
        XCTAssertNil(store.importError)

        await store.renameDesignSystem(id: "missing", title: "Nope")
        XCTAssertEqual(client.renamed.count, 2, "an unknown card asks nothing")
    }

    func testOnlyImportedSystemsOfferCardActions() {
        func entry(imported: Bool) -> DesignSystemEntry {
            DesignSystemEntry(id: "x", title: "X", category: "", summary: "", swatches: [], imported: imported)
        }
        XCTAssertEqual(DesignSystemCardAction.offered(for: entry(imported: true)), [.rename, .remove])
        XCTAssertTrue(DesignSystemCardAction.offered(for: entry(imported: false)).isEmpty)
        XCTAssertTrue(DesignSystemCardAction.offered(for: nil).isEmpty, "None offers nothing")
    }

    func testRemovingASystemTakesOnlyThatEntryAndRestoringIsIdempotent() {
        func entry(_ id: String) -> DesignSystemEntry {
            DesignSystemEntry(id: id, title: id, category: "", summary: "", swatches: [], imported: true)
        }
        let pack = DesignPack(designSystems: [entry("a"), entry("b"), entry("c")])
        let removal = pack.removingSystem("b")
        XCTAssertEqual(removal.pack.designSystems.map(\.id), ["a", "c"])
        XCTAssertEqual(removal.taken?.index, 1)
        XCTAssertEqual(pack.removingSystem("missing").pack, pack)
        XCTAssertNil(pack.removingSystem("missing").taken)

        let back = removal.pack.restoringSystem(entry("b"), at: 1)
        XCTAssertEqual(back, pack)
        XCTAssertEqual(back.restoringSystem(entry("b"), at: 0), pack)
        XCTAssertEqual(removal.pack.restoringSystem(entry("b"), at: 99).designSystems.map(\.id), ["a", "c", "b"])
    }

    func testImportedFlagDecodesFromTheCatalog() throws {
        let pack = DesignPack.decode(try json("""
        {"available": true, "outputTypes": [], "templates": [],
         "designSystems": [
           {"id": "calm", "title": "Calm", "swatches": []},
           {"id": "acme", "title": "Acme", "swatches": ["#D9480F"], "imported": true}
         ]}
        """))
        XCTAssertEqual(pack.designSystems.map(\.imported), [false, true])
    }

    func testImportedDesignSystemTitleDecodesButIsNeverSent() throws {
        let data = Data(#"{"outputType":"website","importedDesignSystem":"Acme"}"#.utf8)
        let design = try JSONDecoder().decode(ChatProjectDesign.self, from: data)
        XCTAssertEqual(design.importedDesignSystem, "Acme")
        XCTAssertNil(design.wireValue["importedDesignSystem"])
    }

    // MARK: Fixtures

    private func json(_ text: String) throws -> Any {
        try JSONSerialization.jsonObject(with: Data(text.utf8))
    }

    private func project(_ id: String, name: String? = nil, summary: String = "", design: ChatProjectDesign? = nil) -> ChatProject {
        ChatProject(
            id: id, name: name ?? id, summary: summary, instructions: nil, pinned: nil, rootPath: "/p/\(id)",
            createdAt: 0, updatedAt: 0, documents: [], readOnlyPaths: [], design: design
        )
    }

    private func unit(_ name: String, _ pages: [(String, Double)], chat: String = "s1") -> DesignPreviewUnit {
        DesignPreviewUnit(
            sessionId: chat,
            unit: name,
            modifiedAt: pages.map(\.1).max() ?? 0,
            pages: pages.map { DesignPreviewPage(sessionId: chat, ref: $0.0, absolutePath: "/p/\($0.0)", title: nil, modifiedAt: $0.1) }
        )
    }
}

/// Holds a fake runtime call until the test lets it go.
@MainActor
private final class SetupGate {
    private var continuation: CheckedContinuation<Void, Never>?
    private var isOpen = false

    func wait() async {
        if isOpen { return }
        await withCheckedContinuation { continuation = $0 }
    }

    func open() async {
        isOpen = true
        continuation?.resume()
        continuation = nil
    }
}

/// Defaults that never reach cfprefsd.
final class DesignTestDefaults: UserDefaults, @unchecked Sendable {
    private var values: [String: Any] = [:]

    override func object(forKey defaultName: String) -> Any? { values[defaultName] }
    override func bool(forKey defaultName: String) -> Bool { values[defaultName] as? Bool ?? false }
    override func string(forKey defaultName: String) -> String? { values[defaultName] as? String }
    override func set(_ value: Any?, forKey defaultName: String) { values[defaultName] = value }
    override func set(_ value: Bool, forKey defaultName: String) { values[defaultName] = value }
    override func set(_ value: Double, forKey defaultName: String) { values[defaultName] = value }
    override func removeObject(forKey defaultName: String) { values[defaultName] = nil }
}

@MainActor
final class DesignClientFake: DesignTabClient {
    private(set) var sent: [(pinIds: [String]?, chatSessionId: String?)] = []

    var packFailure: String?
    var outputTypes: [DesignOutputTypeEntry] = []
    func designPack() async throws -> DesignPack {
        if let packFailure { throw DesignFailure(["success": false, "error": packFailure], fallback: "") }
        return DesignPack(outputTypes: outputTypes, designSystems: library)
    }
    func designProjectCover(projectId: String) async throws -> DesignCover? { nil }
    var previews: [DesignPreviewUnit] = []
    private(set) var focused: [String] = []
    func designPreviews(sessionId: String) async throws -> [DesignPreviewUnit] { previews }
    func focusDesignChat(sessionId: String) async throws { focused.append(sessionId) }
    var importFailure: String?
    var library: [DesignSystemEntry] = []
    private(set) var imported: [String] = []
    private(set) var removed: [String] = []
    var removeFailure: String?
    /// What the runtime does while the import runs (progress records, a held call).
    var duringImport: (@MainActor () async -> Void)?
    func importDesignSystem(path: String) async throws -> DesignSystemImportResult {
        imported.append(path)
        await duringImport?()
        if let importFailure { throw APIError.serverError(importFailure) }
        library.append(DesignSystemEntry(id: "acme", title: "Acme", category: "", summary: "", swatches: ["#D9480F"], imported: true))
        return DesignSystemImportResult(id: "acme", warnings: importWarnings)
    }
    /// The notes the fake runtime returns with a finished import.
    var importWarnings: [DesignImportWarning] = []
    private(set) var briefFiles: [(projectId: String, path: String)] = []
    private(set) var requested: [(kind: DesignActionKind, ref: String, sessionId: String)] = []
    private(set) var blendedWith: [String?] = []
    private(set) var requestIds: [String] = []
    /// Holds a request until the test lets it go.
    var requestGate: (@MainActor () async -> Void)?
    var requestFailure: String?
    private(set) var requestedViews: [DesignViewState] = []
    private(set) var requestedChanges: [DesignPageDrift?] = []
    func requestDesignAction(_ kind: DesignActionKind, ref: String, other: DesignPreviewPage?, changed: DesignPageDrift?, view: DesignViewState, sessionId: String, clientMessageId: String, second: DesignSecondVersion?) async throws {
        requested.append((kind, ref, sessionId))
        requestedViews.append(view)
        requestedChanges.append(changed)
        blendedWith.append(other?.ref)
        requestIds.append(clientMessageId)
        await requestGate?()
        if let requestFailure { throw APIError.serverError(requestFailure) }
    }
    var catalogPreviewFailure = false
    private(set) var catalogPreviewsAsked: [String] = []
    func designCatalogPreview(kind: DesignCatalogPreviewKind, id: String, system: String?) async throws -> Data? {
        catalogPreviewsAsked.append(DesignCatalogPreviews.pictureKey(kind, id, system: system))
        if catalogPreviewFailure { throw APIError.serverError("Unknown action: getDesignCatalogPreview") }
        return nil
    }
    var boardAnswer = DesignBoardInfo(path: "library/.design-board/board.html", revision: "r1", created: false, added: [], missing: [], omitted: 0)
    var boardFailure: String?
    private(set) var boardAsks: [(sessionId: String, title: String)] = []
    func designBoard(sessionId: String, title: String) async throws -> DesignBoardInfo {
        boardAsks.append((sessionId, title))
        if let boardFailure { throw APIError.serverError(boardFailure) }
        return boardAnswer
    }
    /// The base64 picture the runtime answers; none answers "no picture".
    var pictureAnswer: String?
    var pictureFailure = false
    private(set) var pictureAsks: [(sessionId: String, ref: String, device: String?)] = []
    func designPageThumbnail(sessionId: String, ref: String, device: String?) async throws -> String? {
        pictureAsks.append((sessionId, ref, device))
        if pictureFailure { throw APIError.serverError("render failed") }
        return pictureAnswer
    }
    var hideFailure: String?
    private(set) var hideAsks: [(sessionId: String, ref: String, hidden: Bool)] = []
    private(set) var showHiddenAsks: [String] = []
    func setDesignPageBoardHidden(sessionId: String, ref: String, hidden: Bool) async throws {
        hideAsks.append((sessionId, ref, hidden))
        if let hideFailure { throw APIError.serverError(hideFailure) }
    }
    func showHiddenDesignPages(sessionId: String) async throws {
        showHiddenAsks.append(sessionId)
        if let hideFailure { throw APIError.serverError(hideFailure) }
    }
    var editFailure: String?
    /// Runtime refusals the next writes throw, one each.
    var editRefusals: [DesignFailure] = []
    /// What every live preview is refused with.
    var previewRefusal: DesignFailure?
    /// What a live preview answers per change; nil answers a plain stylesheet.
    var previewAnswer: ((DesignEditRequest) -> DesignEditAnswer)?
    var deckSlides: [DeckSlideNotes] = []
    func designDeckNotes(sessionId: String, ref: String) async throws -> [DeckSlideNotes] { deckSlides }
    /// The base64 picture per slide hash; a hash without an entry answers "no picture".
    var deckPictures: [String: String] = [:]
    private(set) var deckPictureAsks: [(index: Int, hash: String?)] = []
    var deckPictureDelay: Duration = .zero
    var deckPictureFails = false
    private(set) var deckPicturesInFlight = 0
    private(set) var deckPicturesPeak = 0
    func designDeckThumbnail(sessionId: String, ref: String, index: Int, hash: String?) async throws -> String? {
        deckPictureAsks.append((index, hash))
        deckPicturesInFlight += 1
        deckPicturesPeak = max(deckPicturesPeak, deckPicturesInFlight)
        defer { deckPicturesInFlight -= 1 }
        if deckPictureDelay > .zero { try await Task.sleep(for: deckPictureDelay) }
        if deckPictureFails { throw APIError.serverError("The page is busy.") }
        return hash.flatMap { deckPictures[$0] }
    }
    var pageTokens: [DesignToken] = []
    private(set) var edited: [(edit: DesignEditRequest, preview: Bool)] = []
    var alikeAnswer = DesignAlikeElements()
    var alikeFailure: Error?
    /// Holds every alike answer back until it is called.
    var holdsAlike = false
    private(set) var alikeAsked: [(selector: String, props: [String: String]?, previous: [String: String]?)] = []
    func listAlikeDesignElements(
        ref: String, selector: String, props: [String: String]?, previous: [String: String]?, sessionId: String
    ) async throws -> DesignAlikeElements {
        alikeAsked.append((selector, props, previous))
        let answer = alikeAnswer
        while holdsAlike { await Task.yield() }
        if let alikeFailure { throw alikeFailure }
        return answer
    }
    func editDesignPage(ref: String, edit: DesignEditRequest, preview: Bool, expectedModifiedAtMs: Double?, sessionId: String) async throws -> DesignEditAnswer {
        edited.append((edit, preview))
        if let editFailure { throw APIError.serverError(editFailure) }
        if !preview, !editRefusals.isEmpty { throw editRefusals.removeFirst() }
        if preview, let previewRefusal { throw previewRefusal }
        if preview, let previewAnswer { return previewAnswer(edit) }
        return preview ? DesignEditAnswer(css: "/* preview */") : DesignEditAnswer(modifiedAtMs: 2_000)
    }
    var attachOutcome: AttachActionOutcome = .attached(StoreAttachment(id: "att-1", label: "new.png", originalPath: nil))
    private(set) var attachedImages: [(path: String, sessionId: String)] = []
    func attachDesignImage(path: String, sessionId: String) async throws -> AttachActionOutcome {
        attachedImages.append((path, sessionId))
        return attachOutcome
    }
    var pageTweaks: [DesignTweak] = []
    func designPageTokens(sessionId: String, ref: String) async throws -> DesignPageTokens {
        DesignPageTokens(tokens: pageTokens, tweaks: pageTweaks)
    }
    var pageVersions: [DesignPageVersion] = []
    private(set) var restored: [String] = []
    func designPageVersions(ref: String, sessionId: String) async throws -> [DesignPageVersion] { pageVersions }
    func restoreDesignPageVersion(ref: String, runId: String, sessionId: String) async throws { restored.append(runId) }
    func addBriefFile(projectId: String, path: String) async throws { briefFiles.append((projectId, path)) }
    var handoffFailure: String?
    private(set) var addedToLibrary: [(ref: String, sessionId: String)] = []
    func addDesignSystemToLibrary(ref: String, sessionId: String) async throws -> String {
        addedToLibrary.append((ref, sessionId))
        library.append(DesignSystemEntry(id: "acme", title: "Acme", category: "", summary: "", swatches: [], imported: true))
        return "Acme"
    }
    private(set) var handoffTargets: [String] = []
    func prepareDesignHandoff(projectId: String, target: String) async throws -> DesignHandoff {
        handoffTargets.append(target)
        if let handoffFailure { throw APIError.serverError(handoffFailure) }
        let dir = "\(target)/.mokun/design-handoff/\(projectId)"
        return DesignHandoff(dir: dir, target: target, prompt: "Implement .mokun/design-handoff/\(projectId)/", designs: 2)
    }
    func designSystemPreview(id: String) async throws -> DesignSystemPreview? {
        DesignSystemPreview(id: id, title: id, summary: "", swatches: [], markdown: "# \(id)")
    }
    func removeDesignSystem(id: String) async throws {
        removed.append(id)
        if let removeFailure { throw APIError.serverError(removeFailure) }
        library.removeAll { $0.id == id }
    }
    var renameFailure: String?
    private(set) var renamed: [(id: String, title: String)] = []
    func renameDesignSystem(id: String, title: String) async throws -> String {
        renamed.append((id, title))
        if let renameFailure { throw APIError.serverError(renameFailure) }
        // The runtime collapses runs of spaces and trims.
        let stored = title.split(separator: " ").joined(separator: " ")
        if let index = library.firstIndex(where: { $0.id == id }) { library[index].title = stored }
        return stored
    }
    var exportNote: String?
    private(set) var exports: [(format: DesignExportFormat, duration: Int?)] = []
    func exportDesignArtifact(sessionId: String, ref: String, format: DesignExportFormat, duration: Int?, device: String?) async throws -> DesignExportFile {
        exports.append((format, duration))
        return DesignExportFile(data: Data(), note: exportNote)
    }
    var admitOutcome: AttachActionOutcome = .rejected(code: nil, reason: "not in this test")
    private(set) var admitted: [(ref: String, pick: DesignPreviewPick, view: DesignViewState, sessionId: String)] = []
    func admitDesignElementReference(ref: String, pick: DesignPreviewPick, view: DesignViewState, sessionId: String) async -> AttachActionOutcome {
        admitted.append((ref, pick, view, sessionId))
        return admitOutcome
    }
    /// Nil answers like a runtime before the setup step.
    /// Nil answers like a host before the one-step setup.
    var oneStep: ((DesignSystemSetupForm) async throws -> DesignSystemSetupCreated)?
    private(set) var oneStepForms: [DesignSystemSetupForm] = []
    func createDesignSystemSetupProject(_ form: DesignSystemSetupForm) async throws -> DesignSystemSetupCreated {
        oneStepForms.append(form)
        guard let oneStep else { throw APIError.serverError("Unknown action: createDesignSystemSetupProject") }
        return try await oneStep(form)
    }
    var setupAnswer: DesignSystemSetupPrepared?
    var setupFailure: String?
    private(set) var setupForms: [DesignSystemSetupForm] = []
    func prepareDesignSystemSetup(_ form: DesignSystemSetupForm) async throws -> DesignSystemSetupPrepared {
        setupForms.append(form)
        if let setupFailure { throw APIError.serverError(setupFailure) }
        guard let setupAnswer else { throw APIError.serverError("Unknown action: prepareDesignSystemSetup") }
        return setupAnswer
    }
    /// Nil answers like a runtime before `fetchDesignSource`.
    var fetchedSourcePath: String?
    var fetchFailure: String?
    private(set) var fetchedURLs: [String] = []
    func fetchDesignSource(url: String) async throws -> String {
        fetchedURLs.append(url)
        if let fetchFailure { throw APIError.serverError(fetchFailure) }
        guard let fetchedSourcePath else { throw APIError.serverError("Unknown action: fetchDesignSource") }
        return fetchedSourcePath
    }
    /// The pins the fake runtime lists for any page.
    var pinsListing: DesignPins = .empty
    private(set) var listedPins: [(sessionId: String, path: String)] = []
    private(set) var pinUpdates: [(path: String, ops: [DesignPinOp])] = []
    func listArtifactComments(sessionId: String, path: String) async throws -> DesignPins {
        listedPins.append((sessionId, path))
        return pinsListing
    }
    func sendArtifactComments(
        sessionId: String, path: String, pinIds: [String]?, chatSessionId: String?, clientMessageId: String
    ) async throws -> DesignPins {
        sent.append((pinIds, chatSessionId))
        return DesignPins(revision: pinsListing.revision + 1)
    }
    func updateArtifactComments(
        sessionId: String, path: String, baseRevision: Int, ops: [DesignPinOp]
    ) async throws -> DesignPinsUpdate {
        pinUpdates.append((path, ops))
        return DesignPinsUpdate(pins: .empty, conflict: false)
    }
}

@MainActor
private final class DesignProjectRuntimeFake: ChatProjectAdministering {
    private let root: URL
    private var records: [ChatProject]
    private(set) var created: [(name: String, design: ChatProjectDesign?)] = []
    private(set) var briefs: [String?] = []

    init(root: URL) {
        self.root = root
        records = [.sharedChatPlaceholder(rootPath: MokunAppPaths.chatWorkspaceURL(under: root).path)]
    }

    func listChatProjectRecords() async throws -> [ChatProject] { records }

    func createChatProject(
        name: String, summary: String, icon: String?, color: String?, design: ChatProjectDesign?, brief: String?
    ) async throws -> String {
        briefs.append(brief)
        created.append((name, design))
        let id = "design-\(records.count)"
        records.insert(
            ChatProject(
                id: id, name: name, summary: summary, instructions: nil, pinned: nil,
                rootPath: root.appendingPathComponent("Chat Projects/Projects/\(id)").path,
                createdAt: 1, updatedAt: 1, documents: [], readOnlyPaths: [], design: design
            ),
            at: 0
        )
        return id
    }

    func updateChatProject(id: String, fields: [String: Any]) async throws {}
    func duplicateChatProject(id: String) async throws -> String {
        guard let source = records.first(where: { $0.id == id }) else { throw APIError.serverError("project not found") }
        let copyId = "\(id)-copy"
        records.insert(
            ChatProject(
                id: copyId, name: "\(source.name) copy", summary: source.summary, instructions: nil, pinned: nil,
                rootPath: source.rootPath + "-copy", createdAt: 2, updatedAt: 2, documents: [], readOnlyPaths: [],
                design: source.design
            ),
            at: 0
        )
        return copyId
    }
    func attachChatProjectDocument(id: String, path: String) async throws {}
    func removeChatProjectDocument(id: String, storedPath: String) async throws {}
    private(set) var readOnlyPaths: [(id: String, path: String)] = []
    func attachChatProjectReadOnlyPath(id: String, path: String) async throws { readOnlyPaths.append((id, path)) }
    func rebuildChatProjectIndex() async throws -> Int { 0 }
    func deleteProject(projectId: String, workspaceRoot: String) async throws -> Bool { true }
}

/// The Design sidebar's tree: the folders the runtime lists, the designs in
/// them, and what the client decides (order, open folders).
@MainActor
final class DesignFolderTreeTests: XCTestCase {
    func testAFolderDecodesWithOnlyAnIdAndAName() throws {
        let bare = try JSONDecoder().decode(DesignFolder.self, from: Data(#"{"id":"f1","name":"Marke X"}"#.utf8))
        XCTAssertEqual(bare, DesignFolder(id: "f1", name: "Marke X"))
        let full = try JSONDecoder().decode(
            DesignFolder.self,
            from: Data(#"{"id":"f2","name":"Herbst","icon":"leaf","color":"sage","pinned":true,"updatedAt":5,"lastViewedAt":9000,"designSystem":"calm","importedDesignSystem":"Acme","readOnlyPathCount":2,"documentCount":1,"future":{"x":1}}"#.utf8)
        )
        XCTAssertEqual(full.icon, "leaf")
        XCTAssertTrue(full.isPinned)
        XCTAssertEqual(full.recency, 9, "the runtime stamps lastViewedAt in milliseconds")
        XCTAssertEqual(full.readOnlyPathCount, 2)
    }

    func testOneBrokenFolderDoesNotHideTheOthers() {
        let list = DesignFolder.lossyList([["id": "a", "name": "A"], ["name": "no id"], "junk", ["id": "b", "name": "B"]])
        XCTAssertEqual(list.map(\.id), ["a", "b"])
        XCTAssertEqual(DesignFolder.lossyList(nil), [], "an older runtime sends no folders")
    }

    func testTheDesignSystemTitleIsTheImportedOneElseThePacks() {
        let pack = DesignPack(designSystems: [DesignSystemEntry(id: "calm", title: "Calm", category: "", summary: "", swatches: [])])
        XCTAssertEqual(DesignFolder(id: "f", name: "F", designSystem: "calm").designSystemTitle(in: pack), "Calm")
        XCTAssertEqual(DesignFolder(id: "f", name: "F", designSystem: "calm", importedDesignSystem: "Acme").designSystemTitle(in: pack), "Acme")
        XCTAssertNil(DesignFolder(id: "f", name: "F", designSystem: "gone").designSystemTitle(in: pack))
        XCTAssertNil(DesignFolder(id: "f", name: "F").designSystemTitle(in: pack))
    }

    func testFoldersLeadPinnedThenMostRecentAndOwnTheirDesigns() {
        let folders = [
            DesignFolder(id: "old", name: "Old", updatedAt: 10),
            DesignFolder(id: "new", name: "New", updatedAt: 50),
            DesignFolder(id: "pin", name: "Pinned", pinned: true, updatedAt: 1),
            DesignFolder(id: "seen", name: "Seen", updatedAt: 5, lastViewedAt: 90_000),
        ]
        let model = DesignSidebarModel.build(folders: folders, designs: [
            design("a", folder: "new", at: 1), design("b", folder: "new", at: 9, pinned: true), design("c", folder: "new", at: 5),
            design("loose", folder: nil, at: 3),
        ])
        XCTAssertEqual(model.folders.map(\.id), ["pin", "seen", "new", "old"])
        XCTAssertEqual(model.folders.first { $0.id == "new" }?.designs.map(\.id), ["b", "c", "a"], "pinned first, then recent")
        XCTAssertEqual(model.loose.map(\.id), ["loose"])
        XCTAssertEqual(model.designCount, 4)
        XCTAssertEqual(model.folderId(containing: "c"), "new")
        XCTAssertNil(model.folderId(containing: "loose"))
        XCTAssertNil(model.folderId(containing: nil))
    }

    func testADesignInAFolderTheIndexDoesNotListIsLooseNotLost() {
        let model = DesignSidebarModel.build(
            folders: [DesignFolder(id: "f", name: "F")],
            designs: [design("orphan", folder: "deleted-elsewhere", at: 1), design("plain", folder: nil, at: 2)]
        )
        XCTAssertEqual(model.loose.map(\.id), ["plain", "orphan"])
        XCTAssertEqual(model.folders.first?.designs, [])
    }

    func testChatProjectsThatAreNotDesignsStayOutOfTheTree() {
        let chat = ChatProject(
            id: "chat", name: "Chat", summary: "", instructions: nil, pinned: nil, rootPath: "/p/chat",
            createdAt: 0, updatedAt: 0, documents: [], readOnlyPaths: []
        )
        XCTAssertEqual(DesignSidebarModel.build(folders: [], designs: [chat]), DesignSidebarModel())
    }

    func testOpenFoldersSurviveARelaunch() {
        let defaults = DesignTestDefaults()
        let state = DesignFolderViewState(defaults: defaults)
        XCTAssertFalse(state.isExpanded("f1"))
        state.setExpanded("f1", true)
        state.toggle("f2")
        state.toggle("f2")
        XCTAssertEqual(DesignFolderViewState(defaults: defaults).expanded, ["f1"])
        XCTAssertEqual(DesignTabStore(defaults: defaults).folderView.expanded, ["f1"])
    }

    func testTheCreateParamCarriesTheFolder() {
        XCTAssertEqual(ChatProjectDesign(outputType: "deck", folderId: "f1").wireValue["folderId"] as? String, "f1")
        XCTAssertNil(ChatProjectDesign(outputType: "deck").wireValue["folderId"])
        XCTAssertNil(
            ChatProjectDesign(outputType: "deck", ownDesignSystem: true).wireValue["ownDesignSystem"],
            "inheritance is the runtime's to set"
        )
        let decoded = try? JSONDecoder().decode(
            ChatProjectDesign.self, from: Data(#"{"outputType":"deck","folderId":"f1","ownDesignSystem":true}"#.utf8)
        )
        XCTAssertEqual(decoded?.folderId, "f1")
        XCTAssertEqual(decoded?.ownDesignSystem, true)
    }

    func testStartingADesignFromAFolderTargetsIt() {
        let store = DesignTabStore(defaults: DesignTestDefaults())
        store.startDesign(inFolder: "f1")
        XCTAssertEqual(store.draft.folderId, "f1")
        XCTAssertNil(store.openProjectId)
        store.draft.didCreate()
        XCTAssertNil(store.draft.folderId, "the next one is loose again")
    }

    func testADesignWearsTheMostUrgentMarkOfItsChats() {
        XCTAssertEqual(DesignTabStore.rolledUp([]), .idle)
        XCTAssertEqual(DesignTabStore.rolledUp([.idle, .running]), .running)
        XCTAssertEqual(DesignTabStore.rolledUp([.running, .failed("x"), .idle]), .failed("x"))
        XCTAssertEqual(DesignTabStore.rolledUp([.failed("x"), .needsInput, .running]), .needsInput)
        XCTAssertEqual(DesignTabStore.rolledUp([.needsInput, .needsApproval]), .needsApproval)
    }

    func testTheOutputTypeReadsFromThePackElseSpelledOut() {
        let pack = DesignPack(outputTypes: [DesignOutputTypeEntry(id: "deck", title: "Slide deck", icon: "presentation-chart")])
        XCTAssertEqual(DesignTabStore.outputTypeCaption("deck", pack: pack), "Slide deck")
        XCTAssertEqual(DesignTabStore.outputTypeIcon("deck", pack: pack), "presentation-chart")
        XCTAssertEqual(DesignTabStore.outputTypeCaption("app_mockup", pack: .empty), "App mockup")
        XCTAssertEqual(DesignTabStore.outputTypeCaption(nil, pack: .empty), "")
        XCTAssertEqual(DesignTabStore.outputTypeIcon("app_mockup", pack: .empty), "palette")
    }

    func testTheStoreReadsDesignFoldersFromTheLaunchTimeIndex() throws {
        let root = FileManager.default.temporaryDirectory.appendingPathComponent("mokun-folder-tests-\(UUID().uuidString)", isDirectory: true)
        defer { try? FileManager.default.removeItem(at: root) }
        let dir = root.appendingPathComponent("Chat Projects", isDirectory: true)
        try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        let json = """
        {"projects":[{"id":"d1","name":"Site","rootPath":"/p/d1","design":{"outputType":"website","folderId":"f1"}}],
         "designFolders":[{"id":"f1","name":"Marke X","color":"terracotta"},{"junk":true}]}
        """
        try Data(json.utf8).write(to: dir.appendingPathComponent("index.json"))
        let store = ChatProjectStore(appSupportRoot: root, defaults: DesignTestDefaults())
        XCTAssertEqual(store.designFolders.map(\.name), ["Marke X"])
        XCTAssertEqual(store.projects.first { $0.id == "d1" }?.design?.folderId, "f1")
    }

    func testAnUpdateNeverSendsTheFolderButACreateDoes() {
        let design = ChatProjectDesign(
            outputType: "deck", template: "pitch", designSystem: "calm", folderId: "f1", ownDesignSystem: true
        )
        XCTAssertEqual(design.wireValue["folderId"] as? String, "f1")
        XCTAssertNil(design.updateWireValue["folderId"], "the runtime sets the folder; a client claim is ignored")
        XCTAssertEqual(design.updateWireValue["designSystem"] as? String, "calm")
        XCTAssertNil(design.updateWireValue["ownDesignSystem"], "only an explicit false is sent")
        var following = design
        following.designSystem = nil
        following.ownDesignSystem = false
        XCTAssertEqual(following.updateWireValue["ownDesignSystem"] as? Bool, false)
        XCTAssertNil(following.updateWireValue["designSystem"])
    }

    func testADesignDecodesItsOriginAndSurvivesAMalformedOne() throws {
        let ok = try JSONDecoder().decode(
            ChatProjectDesign.self,
            from: Data(#"{"outputType":"deck","origin":{"projectId":"p","sessionId":"s","title":"Pitch"}}"#.utf8)
        )
        XCTAssertEqual(ok.origin, DesignOrigin(projectId: "p", sessionId: "s", title: "Pitch"))
        let bad = try JSONDecoder().decode(
            ChatProjectDesign.self, from: Data(#"{"outputType":"deck","origin":"x","folderId":5,"ownDesignSystem":"yes"}"#.utf8)
        )
        XCTAssertEqual(bad.outputType, "deck")
        XCTAssertNil(bad.origin)
        XCTAssertNil(bad.folderId)
        XCTAssertNil(bad.ownDesignSystem)
    }

    func testMoveTargetsListNoProjectFirstThenTheFoldersInSidebarOrder() {
        let folders = [
            DesignFolder(id: "old", name: "Old", updatedAt: 1),
            DesignFolder(id: "pin", name: "Pinned", pinned: true, updatedAt: 0),
            DesignFolder(id: "new", name: "New", updatedAt: 9),
        ]
        let loose = DesignFolderMoveTarget.targets(folders: folders, currentFolderId: nil)
        XCTAssertEqual(loose.map(\.id), ["none", "pin", "new", "old"])
        XCTAssertEqual(loose.filter(\.isCurrent).map(\.id), ["none"])
        XCTAssertEqual(DesignFolderMoveTarget.targets(folders: folders, currentFolderId: "new").filter(\.isCurrent).map(\.id), ["new"])
        XCTAssertEqual(
            DesignFolderMoveTarget.targets(folders: folders, currentFolderId: "gone").filter(\.isCurrent).map(\.id), ["none"],
            "a design in a folder the index lost counts as loose"
        )
    }

    func testFolderActionsGoThroughTheRuntimeAndReloadTheIndex() async throws {
        let root = FileManager.default.temporaryDirectory
            .appendingPathComponent("mokun-design-folders-\(UUID().uuidString)", isDirectory: true)
        try FileManager.default.createDirectory(at: root, withIntermediateDirectories: true)
        defer { try? FileManager.default.removeItem(at: root) }
        let runtime = DesignFolderRuntimeFake()
        let projects = ChatProjectStore(appSupportRoot: root, defaults: DesignTestDefaults())
        projects.runtimeAPI = runtime
        await projects.refresh()
        XCTAssertEqual(projects.designFolders.map(\.id), ["f1"])

        let created = try await projects.createDesignFolder(name: "  Herbst  ")
        XCTAssertEqual(created.name, "Herbst")
        XCTAssertEqual(projects.designFolders.map(\.id).sorted(), ["f1", created.id].sorted())

        let loose = try XCTUnwrap(projects.projects.first { $0.id == "d1" })
        try await projects.moveDesign(loose, toFolder: "f1")
        XCTAssertEqual(runtime.moves.map(\.folderId), ["f1"])
        XCTAssertEqual(projects.folder(of: try XCTUnwrap(projects.projects.first { $0.id == "d1" }))?.id, "f1")
        let inFolder = try XCTUnwrap(projects.projects.first { $0.id == "d1" })
        try await projects.moveDesign(inFolder, toFolder: "f1")
        XCTAssertEqual(runtime.moves.count, 1, "moving to where it already is asks nothing")
        try await projects.moveDesign(inFolder, toFolder: nil)
        XCTAssertEqual(runtime.moves.last?.folderId, nil)
        XCTAssertEqual(runtime.moves.last?.id, "d1")

        let folder = try XCTUnwrap(projects.designFolder(with: "f1"))
        try await projects.renameDesignFolder(folder, to: " Marke ")
        try await projects.toggleDesignFolderPinned(folder)
        try await projects.setDesignFolderSystem(folder, nil)
        XCTAssertEqual(runtime.folderUpdates.map(\.id), ["f1", "f1", "f1"])
        XCTAssertEqual(runtime.folderUpdates[0].fields["name"] as? String, "Marke")
        XCTAssertEqual(runtime.folderUpdates[1].fields["pinned"] as? Bool, true)
        XCTAssertTrue(runtime.folderUpdates[2].fields["designSystem"] is NSNull, "null clears the folder's system")

        try await projects.deleteDesignFolder(folder)
        XCTAssertEqual(runtime.deletedFolders, ["f1"])
    }

    func testUsingTheProjectSystemSendsOnlyAnExplicitFalse() async throws {
        let root = FileManager.default.temporaryDirectory
            .appendingPathComponent("mokun-design-own-\(UUID().uuidString)", isDirectory: true)
        try FileManager.default.createDirectory(at: root, withIntermediateDirectories: true)
        defer { try? FileManager.default.removeItem(at: root) }
        let runtime = DesignFolderRuntimeFake()
        let projects = ChatProjectStore(appSupportRoot: root, defaults: DesignTestDefaults())
        projects.runtimeAPI = runtime
        await projects.refresh()
        let own = try XCTUnwrap(projects.projects.first { $0.id == "d2" })
        XCTAssertEqual(own.design?.ownDesignSystem, true)
        try await projects.useFolderDesignSystem(own)
        let sent = try XCTUnwrap(runtime.projectUpdates.last?.fields["design"] as? [String: Any])
        XCTAssertEqual(sent["ownDesignSystem"] as? Bool, false)
        XCTAssertNil(sent["folderId"])
        XCTAssertNil(sent["designSystem"])
        XCTAssertEqual(sent["outputType"] as? String, "deck")
    }

    func testCreatingADesignInAFolderSendsItAndADeletedFolderIsDropped() async throws {
        let root = FileManager.default.temporaryDirectory
            .appendingPathComponent("mokun-design-create-\(UUID().uuidString)", isDirectory: true)
        try FileManager.default.createDirectory(at: root, withIntermediateDirectories: true)
        defer { try? FileManager.default.removeItem(at: root) }
        let runtime = DesignFolderRuntimeFake()
        let projects = ChatProjectStore(appSupportRoot: root, defaults: DesignTestDefaults())
        projects.runtimeAPI = runtime
        await projects.refresh()
        let store = DesignTabStore(defaults: DesignTestDefaults())
        _ = await store.create(
            brief: "A pitch deck", outputType: "deck", template: nil, designSystem: nil, folderId: "f1", projects: projects
        )
        XCTAssertEqual(runtime.created.last?.design?.folderId, "f1")
        store.draft = DesignDraft(brief: "Another", outputType: "deck", folderId: "gone")
        store.pack = DesignPack(outputTypes: [DesignOutputTypeEntry(id: "deck", title: "Deck", icon: "x")])
        _ = await store.createDraft(projects: projects)
        XCTAssertNil(runtime.created.last?.design?.folderId, "a folder deleted since the click is not sent")
    }

    private func design(_ id: String, folder: String?, at stamp: TimeInterval, pinned: Bool = false) -> ChatProject {
        ChatProject(
            id: id, name: id, summary: "", instructions: nil, pinned: pinned ? true : nil, rootPath: "/p/\(id)",
            createdAt: stamp, updatedAt: stamp, documents: [], readOnlyPaths: [],
            design: ChatProjectDesign(outputType: "website", folderId: folder)
        )
    }
}

@MainActor
private final class DesignFolderRuntimeFake: ChatProjectAdministering {
    private var folders = [DesignFolder(id: "f1", name: "Marke X", designSystem: "calm")]
    private var records = [
        DesignFolderRuntimeFake.design("d1", folder: nil, own: nil),
        DesignFolderRuntimeFake.design("d2", folder: "f1", own: true),
    ]
    private(set) var created: [(name: String, design: ChatProjectDesign?)] = []
    private(set) var moves: [(id: String, folderId: String?)] = []
    private(set) var folderUpdates: [(id: String, fields: [String: Any])] = []
    private(set) var deletedFolders: [String] = []
    private(set) var projectUpdates: [(id: String, fields: [String: Any])] = []

    private static func design(_ id: String, folder: String?, own: Bool?) -> ChatProject {
        ChatProject(
            id: id, name: id, summary: "", instructions: nil, pinned: nil, rootPath: "/p/\(id)",
            createdAt: 1, updatedAt: 1, documents: [], readOnlyPaths: [],
            design: ChatProjectDesign(outputType: "deck", folderId: folder, ownDesignSystem: own)
        )
    }

    func listChatProjectRecords() async throws -> [ChatProject] { records }
    func listChatProjectIndex() async throws -> ChatProjectIndexRecords {
        ChatProjectIndexRecords(projects: records, designFolders: folders)
    }
    func createDesignFolder(name: String, icon: String?, color: String?) async throws -> String {
        folders.append(DesignFolder(id: "f-\(folders.count + 1)", name: name))
        return folders[folders.count - 1].id
    }
    func updateDesignFolder(id: String, fields: [String: Any]) async throws { folderUpdates.append((id, fields)) }
    func deleteDesignFolder(id: String) async throws {
        deletedFolders.append(id)
        folders.removeAll { $0.id == id }
    }
    func moveDesignToFolder(id: String, folderId: String?) async throws {
        moves.append((id, folderId))
        guard let index = records.firstIndex(where: { $0.id == id }) else { return }
        records[index].design?.folderId = folderId
    }
    func createChatProject(
        name: String, summary: String, icon: String?, color: String?, design: ChatProjectDesign?, brief: String?
    ) async throws -> String {
        created.append((name, design))
        records.insert(Self.design("new-\(records.count)", folder: design?.folderId, own: nil), at: 0)
        return records[0].id
    }
    func updateChatProject(id: String, fields: [String: Any]) async throws { projectUpdates.append((id, fields)) }
    func duplicateChatProject(id: String) async throws -> String { id }
    func attachChatProjectDocument(id: String, path: String) async throws {}
    func removeChatProjectDocument(id: String, storedPath: String) async throws {}
    func attachChatProjectReadOnlyPath(id: String, path: String) async throws {}
    func rebuildChatProjectIndex() async throws -> Int { 0 }
    func deleteProject(projectId: String, workspaceRoot: String) async throws -> Bool { true }
}
