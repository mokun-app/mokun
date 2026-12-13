import XCTest
@testable import Mokun

@MainActor
final class CodeDesignHandoffTests: XCTestCase {
    private func design(_ id: String) -> ChatProject {
        var project = ChatProject(
            id: id, name: id.capitalized, summary: "", instructions: nil, pinned: nil, rootPath: "/p/\(id)",
            createdAt: 0, updatedAt: 0, documents: [], readOnlyPaths: []
        )
        project.design = ChatProjectDesign(outputType: "auto", origin: nil)
        return project
    }

    // MARK: Wire

    func testTheWorkspaceNeedsNoPathAndSeedsOnlyWhenAPageIsGiven() {
        XCTAssertTrue(DesignHandoffWire.openRepoInDesignParams(seedPage: nil).isEmpty)
        XCTAssertTrue(DesignHandoffWire.openRepoInDesignParams(seedPage: "", outputType: " ", folderId: "").isEmpty)
        let seeded = DesignHandoffWire.openRepoInDesignParams(seedPage: "docs/landing/index.html", outputType: "document")
        XCTAssertEqual(seeded as? [String: String], ["seedPage": "docs/landing/index.html", "outputType": "document"])
    }

    func testTheFolderAndTheWishForAnotherDesignTravel() {
        let params = DesignHandoffWire.openRepoInDesignParams(seedPage: nil, folderId: "f1", duplicate: true)
        XCTAssertEqual(params["folderId"] as? String, "f1")
        XCTAssertEqual(params["duplicate"] as? Bool, true)
    }

    func testAnOpenedRepoDesignIsNamedByItsSummarysIdAndRefusalsKeepTheRuntimesWords() throws {
        XCTAssertEqual(try DesignHandoffWire.decodeOpenedDesign(["success": true, "project": ["id": "d4"]]).id, "d4")
        XCTAssertThrowsError(try DesignHandoffWire.decodeOpenedDesign(
            ["success": false, "error": "No code folder is open", "code": "code_folder_missing"],
            fallback: OpenInDesignRequest.failureText(seedPage: nil)
        )) { XCTAssertEqual(DesignFailure.text($0), "No code folder is open") }
        XCTAssertThrowsError(try DesignHandoffWire.decodeOpenedDesign(
            ["success": false], fallback: OpenInDesignRequest.failureText(seedPage: nil)
        )) { XCTAssertEqual(DesignFailure.text($0), OpenInDesignRequest.failureText(seedPage: nil)) }
    }

    func testTheFallbackNamesTheFolderOrThePage() {
        XCTAssertNotEqual(OpenInDesignRequest.failureText(seedPage: nil), OpenInDesignRequest.failureText(seedPage: "a.html"))
        let chatPage = OpenInDesignRequest(name: "a.html", source: .chatPage(sessionId: "s1", ref: "artifacts/a.html"))
        XCTAssertEqual(chatPage.failureText, OpenInDesignRequest.failureText(seedPage: "a.html"))
    }

    // MARK: Seeds

    func testOnlyHtmlFilesAreOfferedAsTheSeed() {
        for page in ["index.html", "site/About.HTML", "old/page.htm"] { XCTAssertTrue(CodeDesignSeed.isPage(page), page) }
        for other in ["styles.css", "notes.htmlx", "html", "src/app.tsx", "README"] { XCTAssertFalse(CodeDesignSeed.isPage(other), other) }
    }

    func testAPowerPointFileIsASeedToo_aTemplateIsNot() {
        for deck in ["review.pptx", "docs/Q3.PPTX"] {
            XCTAssertTrue(CodeDesignSeed.isPresentation(deck), deck)
            XCTAssertTrue(CodeDesignSeed.isSeedable(deck), deck)
            XCTAssertFalse(CodeDesignSeed.isPage(deck), deck)
        }
        for other in ["review.potx", "review.ppt", "review.pptx.bak", "pptx"] {
            XCTAssertFalse(CodeDesignSeed.isSeedable(other), other)
        }
        XCTAssertEqual(
            CodeDesignSeed.page(forAbsolutePath: "/work/shop/docs/review.pptx", workspaceRoot: "/work/shop"), "docs/review.pptx")
        let chatFile = ChatCreatedFile(
            id: "review", path: "/chats/s1/artifacts/q/review.pptx", displayName: "review.pptx", kindLabel: "Presentation",
            iconName: "doc", isSkill: false)
        XCTAssertTrue(chatFile.isPresentation)
        XCTAssertFalse(chatFile.isHTMLPage)
    }

    func testACanvasPinnedMockupSeedsByItsWorkspaceRelativePath() {
        let root = "/work/shop"
        XCTAssertEqual(
            CodeDesignSeed.page(forAbsolutePath: "/work/shop/.mokun/mockups/checkout/index.html", workspaceRoot: root),
            ".mokun/mockups/checkout/index.html")
        XCTAssertEqual(CodeDesignSeed.page(forAbsolutePath: "/work/shop/docs/about.html", workspaceRoot: "/work/shop/"), "docs/about.html")
        XCTAssertNil(CodeDesignSeed.page(forAbsolutePath: "/work/shop/src/app.ts", workspaceRoot: root))
        XCTAssertNil(CodeDesignSeed.page(forAbsolutePath: "/elsewhere/page.html", workspaceRoot: root))
        XCTAssertNil(CodeDesignSeed.page(forAbsolutePath: "/work/shopping/page.html", workspaceRoot: root))
        XCTAssertNil(CodeDesignSeed.page(forAbsolutePath: "/work/shop/../x/page.html", workspaceRoot: root))
        XCTAssertNil(CodeDesignSeed.page(forAbsolutePath: "/work/shop/page.html", workspaceRoot: nil))
    }

    // MARK: Flow

    private let workspace = OpenInDesignRequest(name: "shop", source: .workspace(seedPage: nil))
    private let chatPage = OpenInDesignRequest(name: "a.html", source: .chatPage(sessionId: "s1", ref: "artifacts/a.html"))

    func testAChatPageAndTheWorkspaceGoThroughTheirOwnCallsInTheChosenFolder() async {
        let api = FakeOpeningAPI()
        let flow = OpenInDesignFlow()
        flow.folderId = "f1"
        let opened = await flow.open(chatPage, duplicate: false, using: api) { id in self.design(id) }
        XCTAssertEqual(opened?.id, "d1")
        XCTAssertEqual(api.calls, ["chat s1 artifacts/a.html f1 false"])
        let repo = await flow.open(
            OpenInDesignRequest(name: "index.html", source: .workspace(seedPage: "site/index.html")),
            duplicate: false, using: api
        ) { id in self.design(id) }
        XCTAssertEqual(repo?.id, "d1")
        XCTAssertEqual(api.calls.last, "workspace site/index.html f1 false")
        XCTAssertFalse(flow.isOpening)
    }

    func testADesignFoundForTheSameSourceIsOfferedAndAnotherOnlyOnRequest() async {
        let api = FakeOpeningAPI()
        api.existing = true
        let flow = OpenInDesignFlow()
        let first = await flow.open(workspace, duplicate: false, using: api) { id in self.design(id) }
        XCTAssertNil(first)
        XCTAssertEqual(flow.existing?.id, "d1")
        XCTAssertNil(flow.error)
        api.existing = false
        let another = await flow.open(workspace, duplicate: true, using: api) { id in self.design(id) }
        XCTAssertEqual(another?.id, "d1")
        XCTAssertEqual(api.calls.last, "workspace nil nil true")
    }

    func testASecondOpenWhileOneRunsWaitsInsteadOfStartingAnotherDesign() async {
        let api = FakeOpeningAPI()
        api.holds = true
        let flow = OpenInDesignFlow()
        let first = Task { await flow.open(self.workspace, duplicate: false, using: api) { id in self.design(id) } }
        while api.release == nil { await Task.yield() }
        XCTAssertTrue(flow.isOpening)
        let second = await flow.open(chatPage, duplicate: false, using: api) { id in self.design(id) }
        XCTAssertNil(second)
        api.release?.resume()
        let opened = await first.value
        XCTAssertEqual(opened?.id, "d1")
        XCTAssertEqual(api.calls.count, 1)
        XCTAssertFalse(flow.isOpening)
    }

    func testARefusalStaysInTheFlowAndItIsFreeAgain() async {
        let api = FakeOpeningAPI()
        api.failure = APIError.serverError("Open a code folder first.")
        let flow = OpenInDesignFlow()
        let refused = await flow.open(workspace, duplicate: false, using: api) { id in self.design(id) }
        XCTAssertNil(refused)
        XCTAssertEqual(flow.error, "Open a code folder first.")
        XCTAssertFalse(flow.isOpening)
        api.failure = nil
        let retry = await flow.open(workspace, duplicate: false, using: api) { id in self.design(id) }
        XCTAssertEqual(retry?.id, "d1")
        XCTAssertNil(flow.error)
    }

    func testADesignTheListDoesNotHoldIsAFailureNotASilentNothing() async {
        let flow = OpenInDesignFlow()
        let shown = await flow.open(workspace, duplicate: false, using: FakeOpeningAPI()) { _ in throw APIError.serverError("gone") }
        XCTAssertNil(shown)
        XCTAssertEqual(flow.error, "gone")
        XCTAssertFalse(flow.isOpening)
    }
}

@MainActor
private final class FakeOpeningAPI: DesignFolderHandoffProviding, CodeDesignOpening {
    var calls: [String] = []
    var failure: Error?
    var existing = false
    var holds = false
    var release: CheckedContinuation<Void, Never>?

    private func answer() async throws -> OpenedDesign {
        if holds { await withCheckedContinuation { release = $0 } }
        if let failure { throw failure }
        return OpenedDesign(id: "d1", isExisting: existing)
    }

    func openInDesign(sessionId: String, ref: String, folderId: String?, duplicate: Bool) async throws -> OpenedDesign {
        calls.append("chat \(sessionId) \(ref) \(folderId ?? "nil") \(duplicate)")
        return try await answer()
    }

    func openRepoInDesign(seedPage: String?, outputType: String?, folderId: String?, duplicate: Bool) async throws -> OpenedDesign {
        calls.append("workspace \(seedPage ?? "nil") \(folderId ?? "nil") \(duplicate)")
        return try await answer()
    }

    func handOffDesignToChatProject(designId: String, targetProjectId: String) async throws -> DesignChatHandOff {
        throw APIError.decodingError
    }

    func chatPageListing(sessionId: String) async throws -> ChatPageListing { ChatPageListing() }
}
