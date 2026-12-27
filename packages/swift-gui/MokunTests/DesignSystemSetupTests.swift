import XCTest
@testable import Mokun

/// Round 4 pure logic of the Design tab: the design-system setup form (R6),
/// the canvas zoom (R3) and recording exports (R7).
/// Tauri pins the same in `design-setup.test.ts` / `design-catalog.test.ts`.
@MainActor
final class DesignSystemSetupTests: XCTestCase {
    func testRepositoryLinksAreReadAsTyped() {
        XCTAssertEqual(DesignSystemSetupForm.normalizedRepositoryURL(" https://github.com/acme/ui "), "https://github.com/acme/ui")
        XCTAssertEqual(DesignSystemSetupForm.normalizedRepositoryURL("acme/ui"), "https://github.com/acme/ui")
        XCTAssertEqual(DesignSystemSetupForm.normalizedRepositoryURL("git@github.com:acme/ui.git"), "git@github.com:acme/ui.git")
        XCTAssertEqual(DesignSystemSetupForm.normalizedRepositoryURL("https://gitlab.example.com/team/ui"), "https://gitlab.example.com/team/ui")
        XCTAssertNil(DesignSystemSetupForm.normalizedRepositoryURL("https://github.com"), "a host alone is no repository")
        XCTAssertNil(DesignSystemSetupForm.normalizedRepositoryURL("file:///etc/passwd"))
        XCTAssertNil(DesignSystemSetupForm.normalizedRepositoryURL("our design system"))
        XCTAssertNil(DesignSystemSetupForm.normalizedRepositoryURL("../ui"))
        var form = DesignSystemSetupForm()
        XCTAssertTrue(form.addRepository("acme/ui"))
        XCTAssertTrue(form.addRepository("https://github.com/acme/ui"))
        XCTAssertEqual(form.githubUrls, ["https://github.com/acme/ui"], "added once")
        XCTAssertFalse(form.addRepository("nope"))
    }

    func testDroppedItemsLandInTheSlotTheyFit() {
        var form = DesignSystemSetupForm()
        let folder = URL(fileURLWithPath: "/code/web")
        let fig = URL(fileURLWithPath: "/d/Brand.FIG")
        let font = URL(fileURLWithPath: "/d/Inter.ttf")
        let deck = URL(fileURLWithPath: "/d/Brand.POTX")
        let isDirectory: (URL) -> Bool = { $0 == folder }
        form.add([folder, fig, font], to: .folders, isDirectory: isDirectory)
        XCTAssertEqual(form.folders, [folder])
        XCTAssertTrue(form.figFiles.isEmpty && form.assetFiles.isEmpty, "a folder slot keeps folders only")
        form.add([fig, font, folder], to: .assets, isDirectory: isDirectory)
        XCTAssertEqual(form.figFiles, [fig], "a .fig dropped on assets is still a Figma file")
        XCTAssertEqual(form.assetFiles, [font])
        form.add([fig], to: .fig, isDirectory: isDirectory)
        XCTAssertEqual(form.figFiles, [fig], "no duplicates")
        form.remove(fig)
        XCTAssertTrue(form.figFiles.isEmpty)
        form.add([deck, font], to: .assets, isDirectory: isDirectory)
        XCTAssertEqual(form.officeFiles, [deck], "a .potx dropped on assets is still a PowerPoint template")
        XCTAssertEqual(form.assetFiles, [font])
        form.add([deck, URL(fileURLWithPath: "/d/talk.pptx"), fig, folder], to: .office, isDirectory: isDirectory)
        XCTAssertEqual(form.officeFiles.map(\.lastPathComponent), ["Brand.POTX", "talk.pptx"], "no duplicates, and only templates")
        XCTAssertEqual(form.figFiles, [], "the office slot keeps office files only")
        form.remove(deck)
        XCTAssertEqual(form.officeFiles.map(\.lastPathComponent), ["talk.pptx"])
    }

    func testTheWireCarriesOnlyWhatWasGiven() {
        var form = DesignSystemSetupForm()
        XCTAssertFalse(form.canContinue, "a name is required")
        form.name = "  Northwind  "
        XCTAssertTrue(form.canContinue)
        XCTAssertEqual(form.wireValue as NSDictionary, ["name": "Northwind"] as NSDictionary)
        form.blurb = "Coffee for offices"
        form.notes = "Warm, rounded"
        form.githubUrls = ["https://github.com/nw/ui"]
        form.folders = [URL(fileURLWithPath: "/code/web")]
        form.figFiles = [URL(fileURLWithPath: "/d/a.fig")]
        form.officeFiles = [URL(fileURLWithPath: "/d/nw.potx")]
        form.assetFiles = [URL(fileURLWithPath: "/d/logo.svg")]
        let wire = form.wireValue
        XCTAssertEqual(wire["blurb"] as? String, "Coffee for offices")
        XCTAssertEqual(wire["notes"] as? String, "Warm, rounded")
        XCTAssertEqual(wire["githubUrls"] as? [String], ["https://github.com/nw/ui"])
        XCTAssertEqual(wire["folders"] as? [String], ["/code/web"])
        XCTAssertEqual(wire["figFiles"] as? [String], ["/d/a.fig"])
        XCTAssertEqual(wire["officeFiles"] as? [String], ["/d/nw.potx"])
        XCTAssertEqual(wire["assetFiles"] as? [String], ["/d/logo.svg"])
        XCTAssertEqual(form.fallbackBrief, "Northwind\n\nCoffee for offices\n\nWarm, rounded\n\nhttps://github.com/nw/ui")
    }

    func testThePreparedAnswerDecodesTolerantly() throws {
        let prepared = DesignSystemSetupPrepared.decode(try json("""
        {"success": true, "brief": "Build the Northwind design system…", "readOnlyPaths": ["/cfg/design-sources/nw-ui", ""],
         "files": ["/cfg/design-sources/a.fig.tokens.json"], "warnings": ["huge/repo is larger than 200 MB — skipped"]}
        """))
        XCTAssertEqual(prepared?.readOnlyPaths, ["/cfg/design-sources/nw-ui"])
        XCTAssertEqual(prepared?.files.count, 1)
        XCTAssertEqual(prepared?.warnings.count, 1)
        XCTAssertNil(DesignSystemSetupPrepared.decode(try json(#"{"success": false, "error": "No git"}"#)))
        XCTAssertNil(DesignSystemSetupPrepared.decode(try json(#"{"success": true, "brief": "  "}"#)))
        XCTAssertEqual(DesignSystemSetupPrepared.decode(try json(#"{"success": true, "brief": "B"}"#))?.files, [])
        let created = DesignSystemSetupCreated.decode(try json("""
        {"success": true, "project": {"id": "acme", "name": "Acme", "pendingBrief": " Build Acme. "}, "warnings": ["x: skipped", ""]}
        """))
        XCTAssertEqual(created, DesignSystemSetupCreated(projectId: "acme", brief: "Build Acme.", warnings: ["x: skipped"]))
        XCTAssertNil(DesignSystemSetupCreated.decode(try json(#"{"success": true, "project": {"id": "a"}}"#))?.brief)
        XCTAssertNil(DesignSystemSetupCreated.decode(try json(#"{"success": false, "warnings": [], "error": "no"}"#)))
        XCTAssertTrue(APIError.isUnknownAction(APIError.serverError("Unknown action: prepareDesignSystemSetup")))
        XCTAssertFalse(APIError.isUnknownAction(APIError.serverError("No git on this Mac")))
        let envelope = Data(#"{"id":"1","error":{"code":404,"message":"No such method","reason":"unknown_action"}}"#.utf8)
        let rejected = try XCTUnwrap(APIError.fromHTTP(status: 404, body: envelope))
        XCTAssertTrue(APIError.isUnknownAction(rejected))
    }

    func testDesignSystemsGroupImportedThenStylesByCategory() throws {
        let pack = DesignPack.decode(try json("""
        {"designSystems": [
          {"id": "swiss", "title": "Swiss", "category": "Editorial"},
          {"id": "acme", "title": "Acme", "category": "Fintech"},
          {"id": "brutal", "title": "Brutal", "category": "Bold"},
          {"id": "news", "title": "News", "category": "Editorial"},
          {"id": "plain", "title": "Plain"},
          {"id": "mine", "title": "Mine", "imported": true}
        ]}
        """))
        let sections = DesignSystemSection.sections(pack.designSystems)
        XCTAssertEqual(sections.map(\.title), ["Your design systems", "Styles"])
        XCTAssertEqual(sections[1].categories.map(\.title), ["", "Editorial", "Fintech", "Bold"], "uncategorized lead, then the runtime's order")
        XCTAssertEqual(sections[1].categories[1].systems.map(\.id), ["swiss", "news"])
        XCTAssertEqual(sections[1].count, 5)
        XCTAssertEqual(sections[1].categories.first?.systems.map(\.id), ["plain"], "no category, no subheading")
        XCTAssertEqual(DesignTabStore.matchingSystems(pack.designSystems, query: "fintech").map(\.id), ["acme"], "search reads the category")
    }

    func testRecordingsAreOfferedOnlyWhenTheRuntimeSaysSo() throws {
        let units = DesignPreviewUnit.decodeList(try json("""
        {"units": [
          {"unit": "artifacts/intro", "sessionId": "s1", "pages": [{"ref": "artifacts/intro/index.html", "absolutePath": "/p/i.html"}],
           "exports": ["mp4", "gif", "webm", "png", "later-format"]},
          {"unit": "artifacts/site", "sessionId": "s1", "pages": [{"ref": "artifacts/site/index.html", "absolutePath": "/p/s.html"}]}
        ]}
        """))
        XCTAssertEqual(units.first?.offeredExports, [.mp4, .gif, .webm, .png], "unknown formats drop out")
        XCTAssertEqual(units.last?.offeredExports, DesignExportFormat.stillFormats, "an older runtime: stills only")
        XCTAssertEqual(DesignExportFormat.mp4.label, "Video (MP4)")
        XCTAssertEqual(DesignExportFormat.gif.label, "GIF")
        XCTAssertEqual(DesignExportFormat.webm.label, "Video (WebM)")
        XCTAssertEqual(DesignExportFormat.mp4.fileName(for: "artifacts/intro/index.html"), "index.mp4")
        XCTAssertTrue(DesignExportFormat.gif.isRecording)
        XCTAssertFalse(DesignExportFormat.pdf.isRecording)
        XCTAssertNil(DesignRecordingDuration.auto.seconds)
        XCTAssertEqual(DesignRecordingDuration.allCases.compactMap(\.seconds), [5, 10, 15, 30, 60])
    }

    func testADropThatFitsNothingNamesTheRowItMissed() {
        let setup = DesignSystemSetupStore()
        XCTAssertFalse(setup.add([URL(fileURLWithPath: "/nonexistent/notes.txt")], to: .fig))
        XCTAssertEqual(setup.error?.contains(DesignSystemSetupForm.Slot.fig.title), true)
        XCTAssertTrue(setup.form.figFiles.isEmpty)
        setup.error = nil
        XCTAssertFalse(setup.add([URL(fileURLWithPath: "/nonexistent/brand.fig")], to: .office))
        XCTAssertEqual(setup.error?.contains(DesignSystemSetupForm.Slot.office.title), true)
        setup.error = nil
        XCTAssertTrue(setup.add([URL(fileURLWithPath: "/nonexistent/brand.fig")], to: .fig))
        XCTAssertNil(setup.error)
        XCTAssertFalse(setup.add([URL(string: "https://example.com/a.fig")!], to: .fig), "not a file")
        XCTAssertNil(setup.error, "a non-file drop is not a refusal")
    }

    func testAFailureCarriesTheRuntimesCodeAndWords() {
        let failure = DesignFailure(["success": false, "code": "code_folder_reserved", "error": "Pick another folder."], fallback: "x")
        XCTAssertEqual(failure.code, "code_folder_reserved")
        XCTAssertEqual(failure.localizedDescription, "Pick another folder.")
        XCTAssertEqual(DesignFailure(nil, fallback: "Could not.").message, "Could not.")
        XCTAssertNil(DesignFailure(["success": false, "error": ""], fallback: "f").code)
        XCTAssertEqual(DesignFailure.text(APIError.serverError("git is missing")), "git is missing", "no transport prefix")
    }

    func testTheBriefTakesFilesOnlyAndOnlyAListedSystem() {
        let folder = URL(fileURLWithPath: "/d/refs")
        let file = URL(fileURLWithPath: "/d/logo.svg")
        let dropped = DesignDraft.attachable([folder, file, URL(string: "https://example.com")!]) { $0 == folder }
        XCTAssertEqual(dropped.files, [file])
        XCTAssertEqual(dropped.refusal?.contains("refs"), true)
        XCTAssertNil(DesignDraft.attachable([file]) { _ in false }.refusal)

        var draft = DesignDraft()
        draft.designSystem = "removed"
        let pack = DesignPack(designSystems: [DesignSystemEntry(id: "swiss", title: "Swiss", category: "", summary: "", swatches: [])])
        XCTAssertNil(draft.selectedDesignSystem(in: pack), "a system the catalog dropped is not sent")
        draft.designSystem = "swiss"
        XCTAssertEqual(draft.selectedDesignSystem(in: pack), "swiss")
        XCTAssertEqual(DesignTabText.refusedFiles([("a.png", "too large"), ("b", "Choose a file.")]), "a.png (too large); b (Choose a file.)")
    }

    func testTheHandoffPromptFollowsADraftInsteadOfReplacingIt() {
        XCTAssertEqual(DesignCodePrefill.merged("Build it.", into: ""), "Build it.")
        XCTAssertEqual(DesignCodePrefill.merged("Build it.", into: "  \n"), "Build it.")
        XCTAssertEqual(DesignCodePrefill.merged("Build it.", into: "Fix the bug"), "Fix the bug\n\nBuild it.")
        XCTAssertEqual(DesignCodePrefill.merged("Build it.", into: "Fix the bug\n"), "Fix the bug\n\nBuild it.")
    }

    func testTemplatesAreFoundByTitleDescriptionOrFormat() {
        let templates = [
            DesignTemplateEntry(id: "a", outputType: "deck", title: "Pitch", description: "Investor story"),
            DesignTemplateEntry(id: "b", outputType: "deck", title: "Review", description: "Quarterly numbers")
        ]
        XCTAssertEqual(DesignTabStore.matchingTemplates(templates, typeTitle: "Slides", query: "investor").map(\.id), ["a"])
        XCTAssertEqual(DesignTabStore.matchingTemplates(templates, typeTitle: "Slides", query: "slides pitch").map(\.id), ["a"])
        XCTAssertEqual(DesignTabStore.matchingTemplates(templates, typeTitle: "Slides", query: " ").count, 2)
    }

    func testAChatFolderInsideTheProjectCountsAsServingIt() {
        XCTAssertTrue(DesignTabStore.isServing(workspaceRoot: "/p/a/chats/s1", projectRoot: "/p/a"))
        XCTAssertTrue(DesignTabStore.isServing(workspaceRoot: "/p/a", projectRoot: "/p/a/"))
        XCTAssertFalse(DesignTabStore.isServing(workspaceRoot: "/p/ab", projectRoot: "/p/a"))
        XCTAssertFalse(DesignTabStore.isServing(workspaceRoot: nil, projectRoot: "/p/a"))
    }

    func testWebsiteAddressesNeedHttpsAndAHostThatIsNotGitHub() {
        XCTAssertEqual(DesignSystemSetupForm.normalizedWebsiteURL(" https://example.com/brand "), "https://example.com/brand")
        XCTAssertEqual(DesignSystemSetupForm.normalizedWebsiteURL("https://example.com"), "https://example.com", "a site root is fine")
        XCTAssertNil(DesignSystemSetupForm.normalizedWebsiteURL("http://example.com"), "https only")
        XCTAssertNil(DesignSystemSetupForm.normalizedWebsiteURL("example.com"))
        XCTAssertNil(DesignSystemSetupForm.normalizedWebsiteURL("https://"))
        XCTAssertNil(DesignSystemSetupForm.normalizedWebsiteURL("https://github.com/acme/ui"), "a GitHub address is a repository")
        XCTAssertNil(DesignSystemSetupForm.normalizedWebsiteURL("https://docs.github.com/en"))
        XCTAssertNil(DesignSystemSetupForm.normalizedWebsiteURL("https://example.com/a b"))
        XCTAssertNil(DesignSystemSetupForm.normalizedWebsiteURL("ftp://example.com"))
        var form = DesignSystemSetupForm()
        XCTAssertTrue(form.addWebsite("https://example.com"))
        XCTAssertTrue(form.addWebsite("https://example.com"))
        XCTAssertTrue(form.addWebsite("https://shop.example.org/home"))
        XCTAssertEqual(form.websiteUrls, ["https://example.com", "https://shop.example.org/home"], "several, each once")
        XCTAssertFalse(form.addWebsite("nope"))
    }

    func testWebsitesRideTheSetupWireAsUrls() {
        var form = DesignSystemSetupForm()
        form.name = "Northwind"
        XCTAssertNil(form.wireValue["urls"], "none given, none sent")
        form.githubUrls = ["https://github.com/nw/ui"]
        form.websiteUrls = ["https://example.com", "https://shop.example.org"]
        XCTAssertEqual(form.wireValue["urls"] as? [String], ["https://example.com", "https://shop.example.org"])
        XCTAssertEqual(form.wireValue["githubUrls"] as? [String], ["https://github.com/nw/ui"], "repositories stay apart")
        XCTAssertTrue(form.fallbackBrief.contains("https://example.com"), "a runtime without the setup step still sees the address")
    }

    func testALinkIsARepositoryOrAWebsiteAsTheRuntimeSplitsIt() {
        XCTAssertEqual(DesignSourceLink.classify("acme/ui"), .repository("https://github.com/acme/ui"))
        XCTAssertEqual(DesignSourceLink.classify("https://github.com/acme/ui"), .repository("https://github.com/acme/ui"))
        XCTAssertEqual(DesignSourceLink.classify("git@github.com:acme/ui.git"), .repository("git@github.com:acme/ui.git"))
        XCTAssertEqual(DesignSourceLink.classify("https://example.com"), .website("https://example.com"))
        XCTAssertEqual(DesignSourceLink.classify("https://example.com/brand").map(\.url), "https://example.com/brand")
        XCTAssertNil(DesignSourceLink.classify("https://github.com"), "a host alone is no repository")
        XCTAssertNil(DesignSourceLink.classify("http://example.com"))
        XCTAssertNil(DesignSourceLink.classify("our design system"))
        XCTAssertTrue(DesignSourceLink.notALink("x").contains("x"))
    }

    func testAWebsiteTypedButNotAddedYetStillCountsOnContinue() async {
        let client = DesignClientFake()
        client.oneStep = { _ in DesignSystemSetupCreated(projectId: "p", brief: nil, warnings: ["https://slow.example: The page took too long."]) }
        let store = DesignSystemSetupStore()
        store.form.name = "Northwind"
        store.websiteDraft = "https://example.com"
        let (created, _) = await store.createProject(client: client)
        XCTAssertEqual(client.oneStepForms.last?.websiteUrls, ["https://example.com"])
        XCTAssertEqual(store.websiteDraft, "")
        XCTAssertEqual(created?.warnings, ["https://slow.example: The page took too long."], "a failed address is reported, the rest goes on")
        XCTAssertEqual(store.warnings, created?.warnings)

        store.websiteDraft = "example.com"
        let (refused, _) = await store.createProject(client: client)
        XCTAssertNil(refused)
        XCTAssertEqual(store.error, DesignSystemSetupForm.notAWebsiteLink("example.com"))
        XCTAssertEqual(client.oneStepForms.count, 1, "nothing is sent for a bad address")
    }

    private func json(_ text: String) throws -> Any {
        try JSONSerialization.jsonObject(with: Data(text.utf8))
    }
}
