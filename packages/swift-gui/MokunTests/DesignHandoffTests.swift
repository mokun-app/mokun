import XCTest
@testable import Mokun

@MainActor
final class DesignHandoffTests: XCTestCase {
    private func chat(_ id: String, pinned: Bool = false, updatedAt: TimeInterval = 0) -> ChatProject {
        ChatProject(
            id: id, name: id.capitalized, summary: "", instructions: nil, pinned: pinned ? true : nil, rootPath: "/p/\(id)",
            createdAt: 0, updatedAt: updatedAt, documents: [], readOnlyPaths: []
        )
    }

    private func design(_ id: String = "pitch", origin: String? = nil) -> ChatProject {
        var project = chat(id)
        project.design = ChatProjectDesign(
            outputType: "deck", origin: origin.map { DesignOrigin(projectId: $0, sessionId: "s1", title: nil) }
        )
        return project
    }

    // MARK: Targets

    func testTheOriginLeadsAndDesignsAreNotTargets() {
        let pitch = design(origin: "docs")
        let targets = DesignHandoffChatTarget.list(
            projects: [chat("notes", updatedAt: 9), chat("docs", updatedAt: 1), design("other"), pitch, chat("default-chat")],
            design: pitch
        )
        XCTAssertEqual(targets.map(\.id), ["docs", "notes", "default-chat"])
        XCTAssertEqual(targets.map(\.isOrigin), [true, false, false])
    }

    func testWithoutAnOriginTheRestKeepTheProjectsPageOrder() {
        let targets = DesignHandoffChatTarget.list(
            projects: [chat("old", updatedAt: 1), chat("fresh", updatedAt: 5), chat("starred", pinned: true, updatedAt: 0)],
            design: design()
        )
        XCTAssertEqual(targets.map(\.id), ["starred", "fresh", "old"])
        XCTAssertFalse(targets.contains(where: \.isOrigin))
    }

    func testAnOriginThatIsGoneIsNotInventedAndNoRowIsMarked() {
        let targets = DesignHandoffChatTarget.list(projects: [chat("a")], design: design(origin: "removed"))
        XCTAssertEqual(targets.map(\.id), ["a"])
        XCTAssertFalse(targets[0].isOrigin)
    }

    func testPreselectionIsTheOriginThenTheChatTabsProjectThenTheFirst() {
        let withOrigin = DesignHandoffChatTarget.list(projects: [chat("a"), chat("b")], design: design(origin: "b"))
        XCTAssertEqual(DesignHandoffChatTarget.preselection(withOrigin, activeProjectId: "a"), "b")
        let plain = DesignHandoffChatTarget.list(projects: [chat("a", updatedAt: 2), chat("b", updatedAt: 1)], design: design())
        XCTAssertEqual(DesignHandoffChatTarget.preselection(plain, activeProjectId: "b"), "b")
        XCTAssertEqual(DesignHandoffChatTarget.preselection(plain, activeProjectId: "gone"), "a")
        XCTAssertNil(DesignHandoffChatTarget.preselection([], activeProjectId: nil))
    }

    // MARK: Wire

    func testHandOffParamsNameTheDesignAndTheTarget() {
        let params = DesignHandoffWire.handOffParams(designId: "d1", targetProjectId: "p2")
        XCTAssertEqual(params as? [String: String], ["id": "d1", "targetProjectId": "p2"])
    }

    func testOpenInDesignSendsTheFolderOnlyWhenOneIsChosen() {
        let loose = DesignHandoffWire.openInDesignParams(sessionId: "s1", ref: "artifacts/landing/index.html", folderId: nil)
        XCTAssertEqual(loose as? [String: String], ["sessionId": "s1", "ref": "artifacts/landing/index.html"])
        let inFolder = DesignHandoffWire.openInDesignParams(sessionId: "s1", ref: "artifacts/a.html", folderId: "f1", name: " ", brief: "")
        XCTAssertEqual(inFolder as? [String: String], ["sessionId": "s1", "ref": "artifacts/a.html", "folderId": "f1"])
    }

    func testAHandOffResultNeedsItsPathAndCarriesTheRuntimesReason() throws {
        let done = try DesignChatHandOff.decode(["success": true, "path": "library/Pitch Deck", "absolutePath": "/p/docs/library/Pitch Deck"])
        XCTAssertEqual(done, DesignChatHandOff(path: "library/Pitch Deck", absolutePath: "/p/docs/library/Pitch Deck"))
        let named = try DesignChatHandOff.decode(["success": true, "path": "library/Pitch Deck", "openRef": "library/Pitch Deck/pages/home/index.html"])
        XCTAssertEqual(named.openRef, "library/Pitch Deck/pages/home/index.html")
        XCTAssertThrowsError(try DesignChatHandOff.decode(["success": true]))
        XCTAssertThrowsError(try DesignChatHandOff.decode(["success": false, "error": "No pages yet", "code": "no_pages"])) {
            XCTAssertEqual(DesignFailure.text($0), "No pages yet")
        }
    }

    func testTheOpenedDesignIsNamedByItsSummarysIdAndSaysWhenItWasFound() throws {
        let summary: [String: Any] = [
            "id": "d9", "name": "Landing", "workspaceRoot": "/p/d9", "summary": "", "documentCount": 3, "readOnlyPathCount": 0,
            "updatedAt": 2, "isSharedChatSpace": false,
            "design": ["outputType": "auto", "origin": ["projectId": "docs", "sessionId": "s1", "title": "Landing"]]
        ]
        XCTAssertEqual(try DesignHandoffWire.decodeOpenedDesign(["success": true, "project": summary]), OpenedDesign(id: "d9", isExisting: false))
        XCTAssertEqual(
            try DesignHandoffWire.decodeOpenedDesign(["success": true, "existingDesignId": "d9", "project": summary]),
            OpenedDesign(id: "d9", isExisting: true))
        XCTAssertThrowsError(try DesignHandoffWire.decodeOpenedDesign(["success": false, "error": "Page is gone", "code": "page_not_found"])) {
            XCTAssertEqual(DesignFailure.text($0), "Page is gone")
        }
        XCTAssertThrowsError(try DesignHandoffWire.decodeOpenedDesign(["success": true]))
        XCTAssertThrowsError(try DesignHandoffWire.decodeOpenedDesign(["success": true, "project": ["name": "Landing"]]))
    }

    func testAnOpenAsksForAnotherDesignOnlyOnRequest() {
        let plain = DesignHandoffWire.openInDesignParams(sessionId: "s1", ref: "artifacts/a.html", folderId: "f1")
        XCTAssertNil(plain["duplicate"])
        let again = DesignHandoffWire.openInDesignParams(sessionId: "s1", ref: "artifacts/a.html", folderId: nil, duplicate: true)
        XCTAssertEqual(again["duplicate"] as? Bool, true)
        XCTAssertNil(again["folderId"])
    }

    // MARK: Sheet model

    func testACopyGoesToTheSelectedProjectAndShowsWhereItLanded() async {
        let api = FakeHandoffAPI()
        let model = DesignHandoffModel(design: design(origin: "docs"), projects: [chat("docs"), chat("notes")], activeProjectId: nil)
        XCTAssertEqual(model.selection, "docs")
        await model.handOffToChat(using: api)
        XCTAssertEqual(api.handOffs.map(\.target), ["docs"])
        XCTAssertEqual(model.phase, .done(project: "Docs", path: "library/Pitch"))
        XCTAssertEqual(model.handedOffProject?.id, "docs")
        XCTAssertEqual(model.handedOffPageRef, "library/Pitch/pages/home/index.html")
        XCTAssertFalse(model.canConfirm)
        model.select("notes")
        XCTAssertEqual(model.phase, .choosing)
        XCTAssertNil(model.handedOffPageRef)
        XCTAssertTrue(model.canConfirm)
    }

    func testARefusalStaysInTheSheetWithTheRuntimesWords() async {
        let api = FakeHandoffAPI()
        api.failure = APIError.serverError("That project is a design.")
        let model = DesignHandoffModel(design: design(), projects: [chat("docs")], activeProjectId: nil)
        await model.handOffToChat(using: api)
        XCTAssertEqual(model.phase, .failed("That project is a design."))
        XCTAssertNil(model.handedOffProject)
        XCTAssertTrue(model.canConfirm)
    }

    func testWithoutAChatProjectThereIsNothingToConfirm() {
        let model = DesignHandoffModel(design: design(), projects: [], activeProjectId: nil)
        XCTAssertFalse(model.canConfirm)
    }

    /// Export lists files only; the ways to keep working are rows of "…", in the contract's order.
    func testExportListsFilesAndTheOverflowKeepsTheWaysToKeepWorking() {
        XCTAssertEqual(MokunBar.designPreview.menus["export"], ["file"])
        let keepWorking = DesignOverflowMenu.keepWorking.map(\.id)
        XCTAssertEqual(MokunBar.designPreview.overflow.filter(keepWorking.contains), keepWorking)
        XCTAssertEqual(MokunBar.canvasPage.menus["share"], ["file"])
    }

    // MARK: Open in Design

    func testTheRuntimesOpenInDesignFlagReachesTheInspectorsModel() throws {
        let page = try XCTUnwrap(ChatFileEntry(wire: [
            "path": "artifacts/landing/index.html", "area": "session", "absolutePath": "/p/landing/index.html", "canOpenInDesign": true
        ]))
        XCTAssertTrue(page.canOpenInDesign)
        XCTAssertTrue(ProjectArtifactEntry(file: page, projectId: "docs").inspectorArtifact.canOpenInDesign)
        let plain = try XCTUnwrap(ChatFileEntry(wire: ["path": "artifacts/chart.png", "area": "session", "absolutePath": "/p/chart.png"]))
        XCTAssertFalse(plain.canOpenInDesign)
        XCTAssertFalse(ProjectArtifactEntry(file: plain, projectId: "docs").inspectorArtifact.canOpenInDesign)
    }

    func testTheOfferedPagesComeOnlyFromTheAskedChatsFlaggedPages() {
        let raw: [String: Any] = [
            "success": true,
            "units": [
                ["sessionId": "s1", "unit": "artifacts/landing", "pages": [
                    ["ref": "artifacts/landing/index.html", "absolutePath": "/p/l/index.html", "canOpenInDesign": true],
                    ["ref": "artifacts/landing/b.html", "absolutePath": "/p/l/b.html"]
                ]],
                ["sessionId": "s2", "unit": "artifacts/other", "pages": [
                    ["ref": "artifacts/other/index.html", "absolutePath": "/p/o/index.html", "canOpenInDesign": true]
                ]]
            ]
        ]
        XCTAssertEqual(DesignHandoffWire.decodePageListing(raw, sessionId: "s1").openable, ["artifacts/landing/index.html"])
        XCTAssertEqual(DesignHandoffWire.decodePageListing(["success": false], sessionId: "s1").openable, [])
    }

    func testExportsComeFromTheRuntimesListPerUnitOfTheAskedChat() {
        let raw: [String: Any] = [
            "success": true,
            "units": [
                ["sessionId": "s1", "unit": "artifacts/deck", "exports": ["pdf", "pptx", "mp4"], "pages": [
                    ["ref": "artifacts/deck/index.html", "absolutePath": "/p/deck/index.html"],
                    ["ref": "artifacts/deck/b.html", "absolutePath": "/p/deck/b.html"]
                ]],
                ["sessionId": "s1", "unit": "artifacts/old", "pages": [["ref": "artifacts/old/index.html", "absolutePath": "/p/old/index.html"]]],
                ["sessionId": "s2", "unit": "artifacts/other", "exports": ["png"], "pages": [["ref": "artifacts/other/index.html", "absolutePath": "/p/o/index.html"]]]
            ]
        ]
        let listing = DesignHandoffWire.decodePageListing(raw, sessionId: "s1")
        XCTAssertEqual(listing.exports["artifacts/deck/index.html"], [.pdf, .pptx, .mp4])
        XCTAssertEqual(listing.exports["artifacts/deck/b.html"], [.pdf, .pptx, .mp4])
        XCTAssertEqual(listing.exports["artifacts/old/index.html"], DesignExportFormat.stillFormats, "a runtime that sends no list offers the stills")
        XCTAssertNil(listing.exports["artifacts/other/index.html"], "another chat's page is not this chat's")
        XCTAssertEqual(DesignHandoffWire.decodePageListing(["success": false], sessionId: "s1"), ChatPageListing())
    }

    func testTheDesignMediumComesFromTheRuntimesListForPagesOfTheAskedChat() async {
        let raw: [String: Any] = [
            "success": true,
            "units": [
                ["sessionId": "s1", "unit": "artifacts/talk", "pages": [
                    ["ref": "artifacts/talk/index.html", "absolutePath": "/p/talk/index.html", "medium": "deck"],
                    ["ref": "artifacts/talk/app.html", "absolutePath": "/p/talk/app.html", "canOpenInDesign": true],
                    ["ref": "artifacts/talk/empty.html", "absolutePath": "/p/talk/empty.html", "medium": ""]
                ]],
                ["sessionId": "s2", "unit": "artifacts/other", "pages": [["ref": "artifacts/other/index.html", "absolutePath": "/p/o/index.html", "medium": "website"]]]
            ]
        ]
        let listing = DesignHandoffWire.decodePageListing(raw, sessionId: "s1")
        XCTAssertEqual(listing.mediums, ["artifacts/talk/index.html": "deck"], "a page that can go to Design declares no medium")
        let api = FakeHandoffAPI()
        api.listing = listing
        let store = ChatPageRevisionStore()
        await store.refresh(sessionId: "s1", using: api)
        XCTAssertEqual(store.medium(sessionId: "s1", ref: "artifacts/talk/index.html"), "deck")
        XCTAssertNil(store.medium(sessionId: "s1", ref: "artifacts/talk/app.html"))
        XCTAssertNil(store.medium(sessionId: "s2", ref: "artifacts/talk/index.html"))
    }

    func testTheRevisionStoreAnswersOnlyForTheChatItListed() async {
        let api = FakeHandoffAPI()
        api.listing = ChatPageListing(openable: ["artifacts/a.html"], exports: ["artifacts/a.html": [.pdf, .pptx]])
        let store = ChatPageRevisionStore()
        await store.refresh(sessionId: "s1", using: api)
        XCTAssertTrue(store.canOpenInDesign(sessionId: "s1", ref: "artifacts/a.html"))
        XCTAssertEqual(store.exports(sessionId: "s1", ref: "artifacts/a.html"), [.pdf, .pptx])
        XCTAssertFalse(store.canOpenInDesign(sessionId: "s2", ref: "artifacts/a.html"))
        XCTAssertNil(store.exports(sessionId: "s2", ref: "artifacts/a.html"))
        await store.refresh(sessionId: "s2", using: api)
        api.listing = ChatPageListing()
        await store.refresh(sessionId: "s2", using: api)
        XCTAssertFalse(store.canOpenInDesign(sessionId: "s2", ref: "artifacts/a.html"))
        XCTAssertNil(store.exports(sessionId: "s2", ref: "artifacts/a.html"))
    }

    // MARK: Provenance

    func testAFilesLineageDecodesAndIsToleratedWhenMissing() throws {
        let lineage: [String: Any] = [
            "source": ["kind": "chat", "projectId": "c1", "sessionId": "s1", "ref": "artifacts/x", "title": "X"],
            "base": ["hash": String(repeating: "a", count: 64), "modifiedAt": 12],
            "target": ["kind": "design", "projectId": "d1", "sessionId": "s2", "ref": "artifacts/x"],
            "at": "2026-03-04T05:06:07.000Z"
        ]
        let entry = try XCTUnwrap(ChatFileEntry(wire: [
            "path": "artifacts/x/index.html", "area": "session", "absolutePath": "/p/x/index.html",
            "size": 1, "modifiedAt": 1, "lineage": lineage
        ]))
        XCTAssertEqual(entry.lineage?.source.kind, "chat")
        XCTAssertEqual(entry.lineage?.source.sessionId, "s1")
        XCTAssertEqual(entry.lineage?.base?.modifiedAt, 12)
        XCTAssertEqual(entry.lineage?.target.ref, "artifacts/x")
        XCTAssertEqual(entry.lineage?.at, 1_772_600_767_000)

        let plain = try XCTUnwrap(ChatFileEntry(wire: ["path": "library/x.html", "area": "library", "absolutePath": "/p/x.html"]))
        XCTAssertNil(plain.lineage)
        XCTAssertNil(ArtifactLineage(wire: ["source": ["kind": "chat"], "target": ["kind": "design"]]))

        let units = DesignPreviewUnit.decodeList([
            "units": [["sessionId": "s2", "unit": "artifacts/x", "pages": [
                ["ref": "artifacts/x/index.html", "absolutePath": "/p/x/index.html", "lineage": lineage]
            ]]]
        ])
        XCTAssertEqual(units.first?.pages.first?.lineage?.target.kind, "design")
        let history = DesignPageHistory.decode([
            "changes": [], "start": ["id": "lineage", "source": "user", "kind": "copy", "label": "", "startedAt": 5, "lineage": lineage]
        ])
        XCTAssertEqual(history.start?.kind, "copy")
        XCTAssertEqual(history.start?.lineage?.source.title, "X")
        XCTAssertTrue(history.changes.isEmpty)
    }

    func testLineageFactsDecodeAndAreToleratedWhenMissingOrMalformed() throws {
        let facts: [String: Any] = [
            "sourceNewer": ["modifiedAt": 99],
            "copiesNewer": [
                ["target": ["kind": "code", "ref": ".mokun/design-handoff/shop/pages/home", "path": "/app"], "modifiedAt": 7],
                ["target": ["kind": ""], "modifiedAt": 8]
            ]
        ]
        let entry = try XCTUnwrap(ChatFileEntry(wire: [
            "path": "artifacts/x/index.html", "area": "session", "absolutePath": "/p/x/index.html",
            "size": 1, "modifiedAt": 1, "lineageFacts": facts
        ]))
        XCTAssertEqual(entry.lineageFacts?.sourceNewer, 99)
        XCTAssertEqual(entry.lineageFacts?.copiesNewer.count, 1)
        XCTAssertEqual(entry.lineageFacts?.copiesNewer.first?.target.kind, "code")
        XCTAssertEqual(ArtifactLineageFacts(wire: ["sourceGone": true])?.sourceGone, true)
        XCTAssertNil(ArtifactLineageFacts(wire: [String: Any]()))
        XCTAssertNil(ArtifactLineageFacts(wire: ["sourceNewer": ["modifiedAt": "x"], "sourceGone": "yes"]))
        XCTAssertNil(ArtifactLineageFacts(wire: "x"))

        let units = DesignPreviewUnit.decodeList([
            "units": [["sessionId": "s2", "unit": "artifacts/x", "pages": [
                ["ref": "artifacts/x/index.html", "absolutePath": "/p/x/index.html", "lineageFacts": ["sourceGone": true]]
            ]]]
        ])
        XCTAssertEqual(units.first?.pages.first?.lineageFacts?.sourceGone, true)
    }

    func testTheInspectorsModelKeepsTheOrigin() throws {
        let origin = LibraryOrigin.design(designProjectId: "d1", designName: "Pitch Deck", folderName: nil)
        let file = ChatFileEntry(path: "library/Pitch Deck/pages/a/index.html", area: .library, absolutePath: "/p/a.html", size: 1, modifiedAt: 1, origin: origin)
        let entry = ProjectArtifactEntry(file: file, projectId: "docs")
        XCTAssertEqual(entry.inspectorArtifact.libraryOrigin, origin)
    }
}

@MainActor
private final class FakeHandoffAPI: DesignFolderHandoffProviding {
    private(set) var handOffs: [(design: String, target: String)] = []
    var failure: Error?
    var listing = ChatPageListing()

    func handOffDesignToChatProject(designId: String, targetProjectId: String) async throws -> DesignChatHandOff {
        if let failure { throw failure }
        handOffs.append((designId, targetProjectId))
        return DesignChatHandOff(path: "library/Pitch", absolutePath: nil, openRef: "library/Pitch/pages/home/index.html")
    }

    func openInDesign(sessionId: String, ref: String, folderId: String?, duplicate: Bool) async throws -> OpenedDesign {
        throw APIError.decodingError
    }

    func chatPageListing(sessionId: String) async throws -> ChatPageListing { listing }
}
