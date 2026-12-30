import XCTest
@testable import Mokun

/// Design as its own space beside Chat (design round 2): each tab comes back to
/// its own project, the Design tab's column defaults and titlebar, and the
/// start page's draft. Tauri pins the same rules in `design-shell.test.ts`.
@MainActor
final class DesignTabShellTests: XCTestCase {
    // MARK: Switching tabs

    func testEachTabComesBackToItsOwnProject() {
        XCTAssertEqual(ClientSurface.plan(from: .chat, to: .design, openDesignProjectId: "site"), .openDesignProject("site"))
        XCTAssertEqual(ClientSurface.plan(from: .chat, to: .design, openDesignProjectId: nil), .stay, "the overview needs no folder")
        XCTAssertEqual(ClientSurface.plan(from: .design, to: .chat, openDesignProjectId: "site"), .chatTabProject)
        XCTAssertEqual(ClientSurface.plan(from: .design, to: .chat, openDesignProjectId: nil), .chatTabProject)
        XCTAssertEqual(ClientSurface.plan(from: .code, to: .design, openDesignProjectId: "site"), .openDesignProject("site"))
        XCTAssertEqual(ClientSurface.plan(from: .code, to: .design, openDesignProjectId: nil), .runtime(.chat))
        XCTAssertEqual(ClientSurface.plan(from: .code, to: .chat, openDesignProjectId: "site"), .runtime(.chat))
        XCTAssertEqual(ClientSurface.plan(from: .design, to: .code, openDesignProjectId: "site"), .runtime(.code))
        XCTAssertEqual(ClientSurface.plan(from: .design, to: .design, openDesignProjectId: "site"), .stay)
    }

    func testAnOpenDesignIsServedAgainAfterARelaunchStartedTheChatProject() {
        XCTAssertTrue(DesignTabStore.needsServing(projectRoot: "/p/site", served: "/p/chat", connected: true))
        XCTAssertTrue(DesignTabStore.needsServing(projectRoot: "/p/site", served: nil, connected: true))
        XCTAssertFalse(DesignTabStore.needsServing(projectRoot: "/p/site/", served: "/p/site", connected: true))
        XCTAssertFalse(DesignTabStore.needsServing(projectRoot: "/p/site", served: "/p/chat", connected: false), "wait for the runtime")
        XCTAssertFalse(DesignTabStore.needsServing(projectRoot: nil, served: "/p/chat", connected: true), "no design open")
    }

    // MARK: Companion slot

    func testAnOpenDesignPreviewIsTheFloorOfTheCompanionSlot() {
        func slot(preview: Bool = false, browser: Bool = false, canvas: Bool = false, editor: Bool = false) -> ShellCompanion {
            ShellCompanion.resolve(designPreviewOpen: preview, browserOpen: browser, canvasVisible: canvas, editorVisible: editor)
        }
        XCTAssertEqual(slot(preview: true), .browser, "the preview takes the browser's place")
        XCTAssertEqual(slot(preview: true, canvas: true), .canvas, "an artifact opens in front of the preview")
        XCTAssertEqual(slot(preview: true, canvas: false), .browser, "closing the canvas returns to the preview")
        XCTAssertEqual(slot(preview: true, browser: true, canvas: true), .canvas)
        XCTAssertEqual(slot(preview: true, browser: true), .browser)
    }

    func testChatAndCodeCompanionSlotIsUnchanged() {
        func slot(browser: Bool = false, canvas: Bool = false, editor: Bool = false) -> ShellCompanion {
            ShellCompanion.resolve(designPreviewOpen: false, browserOpen: browser, canvasVisible: canvas, editorVisible: editor)
        }
        XCTAssertEqual(slot(), .none)
        XCTAssertEqual(slot(browser: true, canvas: true, editor: true), .browser)
        XCTAssertEqual(slot(canvas: true, editor: true), .canvas)
        XCTAssertEqual(slot(editor: true), .editor)
    }

    func testATurnsChangesStandInFrontOfTheOtherCompanions() {
        XCTAssertEqual(
            ShellCompanion.resolve(
                changesOpen: true, designPreviewOpen: false, browserOpen: true, canvasVisible: true, editorVisible: true
            ),
            .changes
        )
    }

    // MARK: Chrome

    func testDesignHasNoIncognitoOrBrowserToggle() {
        XCTAssertTrue(ClientSurface.chat.offersIncognito)
        XCTAssertFalse(ClientSurface.design.offersIncognito)
        XCTAssertFalse(ClientSurface.code.offersIncognito)
        XCTAssertFalse(ClientSurface.design.showsBrowserToggle, "the canvas is always there")
        XCTAssertTrue(ClientSurface.chat.showsBrowserToggle)
        XCTAssertTrue(ClientSurface.code.showsBrowserToggle)
    }

    func testDesignColumnsStartWithTheTreeOpenAndAreRememberedApartFromChat() {
        let defaults = ShellTestDefaults()
        let store = DesignTabStore(defaults: defaults)
        let app = ShellColumnModes(sidebar: "auto", inspector: "auto")
        XCTAssertEqual(store.columnModes(surface: .design, app: app), .designDefault)
        XCTAssertEqual(ShellColumnModes.designDefault, ShellColumnModes(sidebar: "auto", inspector: "hidden"))
        XCTAssertEqual(store.columnModes(surface: .chat, app: app), app)
        XCTAssertEqual(store.columnModes(surface: .code, app: app), app)

        store.setDesignColumns(ShellColumnModes(sidebar: "hidden", inspector: "auto"))
        XCTAssertEqual(DesignTabStore(defaults: defaults).columnModes(surface: .design, app: app), ShellColumnModes(sidebar: "hidden", inspector: "auto"))
        XCTAssertEqual(store.columnModes(surface: .chat, app: app), app, "the Chat tab keeps its own columns")

        // The defaults feed the one resolver: the tree shows, the inspector does not.
        let layout = MainShellLayout.resolve(
            windowWidth: 1600,
            inspectorMode: ShellColumnModes.designDefault.inspector,
            surface: .chat,
            supportsInspector: true,
            sidebarMode: ShellColumnModes.designDefault.sidebar
        )
        XCTAssertTrue(layout.showsLeftSidebar)
        XCTAssertFalse(layout.showsRightInspector)
    }

    // MARK: Start page draft

    func testDraftFollowsTheCatalogAndTemplatesBelongToTheirType() {
        let pack = DesignPack(
            available: true,
            outputTypes: [
                DesignOutputTypeEntry(id: "deck", title: "Slides", icon: "presentation-chart"),
                DesignOutputTypeEntry(id: "blank", title: "Blank", icon: "note-pencil")
            ],
            templates: [DesignTemplateEntry(id: "pitch", outputType: "deck", title: "Pitch", description: "")],
            defaultOutputType: "deck"
        )
        var draft = DesignDraft()
        XCTAssertEqual(draft.selectedType(in: pack), "deck", "nil follows the catalog's default type")
        XCTAssertFalse(draft.canCreate(in: pack, isCreating: false), "no brief yet")
        draft.brief = "  A pitch  "
        XCTAssertTrue(draft.canCreate(in: pack, isCreating: false))
        XCTAssertFalse(draft.canCreate(in: pack, isCreating: true))
        XCTAssertFalse(draft.canCreate(in: .empty, isCreating: false), "no catalog, no type")

        draft.toggleTemplate(pack.templates[0])
        XCTAssertEqual(draft.selectedTemplate(in: pack), "pitch")
        draft.selectType("blank", in: pack)
        XCTAssertNil(draft.selectedTemplate(in: pack), "a template of another type no longer applies")
        draft.toggleTemplate(pack.templates[0])
        XCTAssertEqual(draft.selectedType(in: pack), "deck", "a template picks its type")
        draft.toggleTemplate(pack.templates[0])
        XCTAssertNil(draft.template, "picking the chosen template again clears it")

        draft.outputType = "gone"
        XCTAssertEqual(draft.selectedType(in: pack), "deck", "a type the catalog dropped falls back to the default")
    }

    func testDraftFilesSystemAndReset() {
        var draft = DesignDraft(brief: "Site", designSystem: "acme")
        let shot = URL(fileURLWithPath: "/tmp/shot.png")
        draft.addFiles([shot, shot, URL(string: "https://example.com")!])
        XCTAssertEqual(draft.files, [shot], "file URLs only, once each")
        draft.systemRemoved("other")
        XCTAssertEqual(draft.designSystem, "acme")
        draft.systemRemoved("acme")
        XCTAssertNil(draft.designSystem)
        draft.outputType = "deck"
        draft.template = "pitch"
        draft.designSystem = "acme"
        draft.didCreate()
        XCTAssertEqual(draft.brief, "")
        XCTAssertTrue(draft.files.isEmpty)
        XCTAssertNil(draft.outputType, "the next design starts from the default type")
        XCTAssertNil(draft.template)
        XCTAssertEqual(draft.designSystem, "acme", "the design system stays")
    }

    func testBriefExamplesCycleForAnySeed() {
        XCTAssertEqual(DesignTabText.briefExample(seed: 0), DesignTabText.briefExamples[0])
        XCTAssertEqual(DesignTabText.briefExample(seed: DesignTabText.briefExamples.count), DesignTabText.briefExamples[0])
        XCTAssertEqual(DesignTabText.briefExample(seed: -1), DesignTabText.briefExamples.last)
    }

    func testSetUpDesignSystemNeedsTheRuntimeType() {
        let store = DesignTabStore(defaults: ShellTestDefaults())
        store.startDesignSystemDraft()
        XCTAssertNil(store.draft.outputType, "no design-system type in the catalog: nothing to start")
        XCTAssertEqual(store.composerFocusRequest, 0)
    }

    // MARK: Leaving with unsaved edits

    func testLeavingTheDesignTabWithAnUnsavedEditAsksAndOnlyItsOwnerWithdraws() {
        let guardian = NavigationGuard()
        let design = DesignTabStore(defaults: ShellTestDefaults())
        let agents = NSObject()
        var discarded = false
        var moved = 0
        guardian.register(owner: design, hasUnsavedWork: { true }, discard: { discarded = true })
        guardian.run { moved += 1 }
        XCTAssertEqual(moved, 0, "the switch waits for the answer")
        XCTAssertTrue(guardian.isAsking)
        guardian.confirm()
        XCTAssertEqual(moved, 1)
        XCTAssertTrue(discarded)

        guardian.unregister(owner: agents)
        guardian.run { moved += 1 }
        XCTAssertEqual(moved, 1, "another page's disappearance leaves Design's registration alone")
        guardian.cancel()
        guardian.unregister(owner: design)
        guardian.run { moved += 1 }
        XCTAssertEqual(moved, 2)
    }

    // MARK: Start screen

    func testTheStartScreenMarksTheTabUsedLastAndOpensTheOneItPicks() {
        let defaults = ShellTestDefaults()
        XCTAssertEqual(DesignTabStore.rememberedSurface(mode: .chat, defaults: defaults), .chat)
        DesignTabStore.prepareLaunch(.design, designProjectId: "site", defaults: defaults)
        XCTAssertEqual(DesignTabStore.rememberedSurface(mode: .chat, defaults: defaults), .design)
        XCTAssertEqual(DesignTabStore.rememberedSurface(mode: .code, defaults: defaults), .code)
        DesignTabStore.prepareLaunch(.chat, defaults: defaults)
        XCTAssertEqual(DesignTabStore.rememberedSurface(mode: .chat, defaults: defaults), .chat)
        XCTAssertEqual(DesignTabStore(defaults: defaults).openProjectId, "site", "Chat leaves Design's pick alone")
        XCTAssertEqual(DesignTabStore(defaults: defaults).openProjectId, "site", "the shell's store keeps the pick for the next launch")
        DesignTabStore.prepareLaunch(.design, designProjectId: "site", defaults: defaults)
        DesignTabStore.prepareLaunch(.design, defaults: defaults)
        XCTAssertNil(DesignTabStore(defaults: defaults).openProjectId, "the Design card opens the start page")
    }

    func testTheStartScreenListsFoldersChatsAndDesignsNewestFirst() {
        let folder = RecentProjectsStore.RecentProject(
            id: UUID(), path: "/Users/me/Developer/app", name: "app", lastOpened: Date(timeIntervalSince1970: 2_000)
        )
        var viewed = Self.project("site", design: true, at: 1_000)
        viewed.lastViewedAt = 3_000_000
        let entries = WelcomeRecentEntry.merged(
            folders: [folder],
            projects: [viewed, Self.project("notes", design: false, at: 1_500), Self.project("never", design: false, at: 0)]
        )
        XCTAssertEqual(
            entries.map(\.name), ["site", "app", "notes"],
            "lastViewedAt (ms) wins over updatedAt (s); both sort with folder dates; undated stay out"
        )
        XCTAssertEqual(entries.map(\.surface), [.design, .code, .chat])
        XCTAssertEqual(WelcomeRecentEntry.merged(folders: [folder], projects: [], limit: 0), [])
    }

    private static func project(_ id: String, design: Bool, at stamp: TimeInterval) -> ChatProject {
        ChatProject(
            id: id, name: id, summary: "", instructions: nil, pinned: nil, rootPath: "/p/\(id)",
            createdAt: stamp, updatedAt: stamp, documents: [], readOnlyPaths: [],
            design: design ? ChatProjectDesign(outputType: "website") : nil
        )
    }
}

/// Defaults that never reach cfprefsd.
private final class ShellTestDefaults: UserDefaults, @unchecked Sendable {
    private var values: [String: Any] = [:]

    override func object(forKey defaultName: String) -> Any? { values[defaultName] }
    override func bool(forKey defaultName: String) -> Bool { values[defaultName] as? Bool ?? false }
    override func string(forKey defaultName: String) -> String? { values[defaultName] as? String }
    override func set(_ value: Any?, forKey defaultName: String) { values[defaultName] = value }
    override func set(_ value: Bool, forKey defaultName: String) { values[defaultName] = value }
    override func set(_ value: Double, forKey defaultName: String) { values[defaultName] = value }
    override func removeObject(forKey defaultName: String) { values[defaultName] = nil }
}
