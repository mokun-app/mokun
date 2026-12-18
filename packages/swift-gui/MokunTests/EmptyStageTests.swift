import XCTest
@testable import Mokun

final class EmptyStageTests: XCTestCase {
    // MARK: - Greetings (pools and selection: MokunGUIKit `WelcomeGreetingsTests`)

    func testCodeUseIsTheLastCodeWorkspaceOrAnyRecentFolder() throws {
        let suite = "mokun.welcome-greetings.\(UUID().uuidString)"
        let defaults = try XCTUnwrap(UserDefaults(suiteName: suite))
        defer { defaults.removePersistentDomain(forName: suite) }
        XCTAssertFalse(WelcomeGreetings.usesCode(defaults: defaults))

        let folder = RecentProjectsStore.RecentProject(id: UUID(), path: "/tmp/demo", name: "demo", lastOpened: Date())
        defaults.set(try JSONEncoder().encode([folder]), forKey: MokunDefaultsKey.recentProjects)
        XCTAssertTrue(WelcomeGreetings.usesCode(defaults: defaults))

        defaults.removeObject(forKey: MokunDefaultsKey.recentProjects)
        defaults.set("/tmp/demo", forKey: MokunDefaultsKey.lastCodeWorkspacePath)
        XCTAssertTrue(WelcomeGreetings.usesCode(defaults: defaults))
    }

    func testTheKitsGreetingResolvesFromItsOwnBundleInGerman() throws {
        let bundleURL = try XCTUnwrap(
            Bundle.allBundles.compactMap { $0.url(forResource: "MokunGUIKit_MokunGUIKit", withExtension: "bundle") }.first
                ?? Bundle.main.url(forResource: "MokunGUIKit_MokunGUIKit", withExtension: "bundle"),
            "the kit's resource bundle is not in the test host")
        let kit = try XCTUnwrap(Bundle(url: bundleURL))
        let de = try XCTUnwrap(Bundle(path: try XCTUnwrap(kit.path(forResource: "de", ofType: "lproj"), "no de.lproj in the kit bundle")))
        let german = de.localizedString(forKey: "Coffee first, then magic.", value: "MISSING", table: nil)
        XCTAssertEqual(german, "Erst Kaffee, dann Magie.")
        XCTAssertFalse(WelcomeGreetings.pick(surface: .chat, usesCode: false).isEmpty)
    }

    // MARK: - Hand-over to the first turn

    private func snapshot(_ id: String?, empty: Bool, firstTurn: Bool = false) -> EmptyStageSnapshot {
        EmptyStageSnapshot(sessionId: id, isEmpty: empty, firstTurnInFlight: firstTurn)
    }

    func testTheHandOverPlaysOnlyWhenTheEmptyConversationGetsItsFirstTurn() {
        let empty = snapshot("a", empty: true)
        XCTAssertTrue(EmptyStageTransition.plays(from: empty, to: snapshot("a", empty: false, firstTurn: true)))
        // A new chat gets its id with the first send.
        XCTAssertTrue(EmptyStageTransition.plays(from: snapshot(nil, empty: true), to: snapshot("a", empty: false, firstTurn: true)))
    }

    func testSwitchesAndSnapshotsAreCuts() {
        let empty = snapshot("a", empty: true)
        // Another chat arrives with its transcript.
        XCTAssertFalse(EmptyStageTransition.plays(from: empty, to: snapshot("b", empty: false, firstTurn: true)))
        // A stored transcript loads into the open chat: nothing of it is a first turn.
        XCTAssertFalse(EmptyStageTransition.plays(from: empty, to: snapshot("a", empty: false)))
        // Nothing before, or no change of emptiness.
        XCTAssertFalse(EmptyStageTransition.plays(from: nil, to: snapshot("a", empty: false, firstTurn: true)))
        XCTAssertFalse(EmptyStageTransition.plays(from: snapshot("a", empty: false), to: snapshot("a", empty: false, firstTurn: true)))
        XCTAssertFalse(EmptyStageTransition.plays(from: snapshot("a", empty: false), to: empty))
        XCTAssertFalse(EmptyStageTransition.plays(from: empty, to: empty))
    }

    func testAFirstTurnIsAFewRowsThatAreRunningOrJustSent() {
        typealias T = EmptyStageTransition
        XCTAssertTrue(T.firstTurnInFlight(hasUserMessage: true, messageCount: 1, generating: false, lastIsUserMessage: true))
        XCTAssertTrue(T.firstTurnInFlight(hasUserMessage: true, messageCount: 3, generating: true, lastIsUserMessage: false))
        XCTAssertFalse(T.firstTurnInFlight(hasUserMessage: true, messageCount: 2, generating: false, lastIsUserMessage: false), "a finished exchange")
        XCTAssertFalse(T.firstTurnInFlight(hasUserMessage: true, messageCount: 40, generating: true, lastIsUserMessage: false), "a long chat that runs")
        XCTAssertFalse(T.firstTurnInFlight(hasUserMessage: false, messageCount: 0, generating: false, lastIsUserMessage: false))
    }

    // MARK: - Placement

    /// A column whose composer group (strip 30 pt, composer 110 pt) sits at its bottom slot.
    private func composerCentre(column: CGFloat, groupHeight: CGFloat = 140, composerTop: CGFloat = 30, composerHeight: CGFloat = 110) -> CGFloat {
        let top = column - EmptyStagePlacement.columnBottomInset - groupHeight
        let lift = EmptyStagePlacement.offset(groupTop: top, groupHeight: groupHeight, composerTop: composerTop, composerHeight: composerHeight)
        return top + lift + composerTop + composerHeight / 2
    }

    func testTheComposerCentreStandsInTheUpperThirdOfTheColumn() {
        XCTAssertEqual(EmptyStagePlacement.centerRatio, 0.36)
        for column: CGFloat in [600, 1000, 1300] {
            XCTAssertEqual(composerCentre(column: column), column * 0.36, accuracy: 0.5, "column \(column)")
        }
        // The perch and strip above the composer do not shift its centre.
        XCTAssertEqual(composerCentre(column: 1000, groupHeight: 200, composerTop: 90), 360, accuracy: 0.5)
    }

    func testAShortColumnKeepsTheGreetingsHeadroomAndNeverMovesDown() {
        let top: CGFloat = 400 - EmptyStagePlacement.columnBottomInset - 140
        let lift = EmptyStagePlacement.offset(groupTop: top, groupHeight: 140, composerTop: 30, composerHeight: 110)
        XCTAssertEqual(top + lift, EmptyStagePlacement.headroom)
        XCTAssertEqual(EmptyStagePlacement.offset(groupTop: 80, groupHeight: 140, composerTop: 30, composerHeight: 110), 0)
        // A greeting wrapped to three lines needs its whole height above the group, not the one-line floor.
        let tall = EmptyStagePlacement.offset(groupTop: top, groupHeight: 140, composerTop: 30, composerHeight: 110, headlineHeight: 130)
        XCTAssertEqual(top + tall, 130 + EmptyStagePlacement.headlineGap + EmptyStagePlacement.headlineTopMargin)
        XCTAssertEqual(EmptyStagePlacement.offset(groupTop: 0, groupHeight: 0, composerTop: 0, composerHeight: 0), 0)
    }

    // MARK: - Starters

    private func entry(_ name: String, modified: Double) -> ProjectArtifactEntry {
        ProjectArtifactEntry(
            file: ChatFileEntry(path: "library/\(name)", area: .library, absolutePath: "/tmp/project/library/\(name)", size: 10, modifiedAt: modified),
            projectId: "p1"
        )
    }

    func testAProjectChatOffersItsThreeNewestFiles() {
        let files = [
            entry("old.txt", modified: 1), entry("b.pdf", modified: 30), entry("a.md", modified: 40),
            entry("c.csv", modified: 20), entry("d.html", modified: 10)
        ]
        let starters = EmptyStarters.resolve(surface: .chat, projectFiles: files)
        XCTAssertEqual(starters.count, 3)
        let names: [String] = starters.compactMap {
            if case .projectFile(let entry) = $0 { return entry.fileName }
            return nil
        }
        XCTAssertEqual(names, ["a.md", "b.pdf", "c.csv"])
    }

    func testWithoutProjectFilesTheSurfaceStartersStay() {
        XCTAssertEqual(EmptyStarters.resolve(surface: .chat, projectFiles: []), MokunSurfaceMode.chat.capabilities.emptyStarters)
        XCTAssertEqual(EmptyStarters.resolve(surface: .code, projectFiles: [entry("a.md", modified: 1)]), MokunSurfaceMode.code.capabilities.emptyStarters)
    }
}

/// Opt-in render of the empty Chat column (switch: `TEST_RUNNER_MOKUN_VISUAL_SNAPSHOT_DIR`).
@MainActor
final class EmptyStageSnapshotTests: XCTestCase {
    func testRenderEmptyStage() async throws {
        guard let path = ProcessInfo.processInfo.environment["MOKUN_VISUAL_SNAPSHOT_DIR"], !path.isEmpty else {
            throw XCTSkip("Set TEST_RUNNER_MOKUN_VISUAL_SNAPSHOT_DIR to render visual snapshots")
        }
        let dir = URL(fileURLWithPath: path, isDirectory: true)
        try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        for height in [1000.0, 650.0] {
            let world = try SidebarWorld(
                scheme: .light, scenario: SidebarScenario(projects: [], chats: []),
                size: CGSize(width: 1400, height: height)
            )
            try await world.writeWindow(to: dir, name: "empty-stage-\(Int(height))", scheme: .light)
            world.close()
        }
    }
}
