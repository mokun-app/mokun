import SwiftUI
import XCTest
@testable import Mokun

final class EmptyStageTests: XCTestCase {
    // MARK: - Greetings (pools and selection: MokunGUIKit `WelcomeGreetingsTests`)

    func testTheKitsGreetingResolvesFromItsOwnBundleInGerman() throws {
        let bundleURL = try XCTUnwrap(
            Bundle.allBundles.compactMap { $0.url(forResource: "MokunGUIKit_MokunGUIKit", withExtension: "bundle") }.first
                ?? Bundle.main.url(forResource: "MokunGUIKit_MokunGUIKit", withExtension: "bundle"),
            "the kit's resource bundle is not in the test host")
        let kit = try XCTUnwrap(Bundle(url: bundleURL))
        let de = try XCTUnwrap(Bundle(path: try XCTUnwrap(kit.path(forResource: "de", ofType: "lproj"), "no de.lproj in the kit bundle")))
        let german = de.localizedString(forKey: "Coffee first, then magic.", value: "MISSING", table: nil)
        XCTAssertEqual(german, "Erst Kaffee, dann Magie.")
        XCTAssertFalse(WelcomeGreetings.pick(surface: .chat).isEmpty)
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

/// How titles and lists take their height: measured in a hosted view, as the stage and the onboarding use them.
@MainActor
final class FittingHeightTests: XCTestCase {
    private func height(of view: some View, in size: CGSize) -> CGFloat {
        var measured: CGFloat = 0
        let host = NSHostingView(rootView: view
            .onGeometryChange(for: CGFloat.self) { $0.size.height } action: { measured = $0 }
            .frame(width: size.width, height: size.height, alignment: .top))
        host.frame = NSRect(origin: .zero, size: size)
        host.layoutSubtreeIfNeeded()
        RunLoop.main.run(until: Date().addingTimeInterval(0.05))
        return measured
    }

    func testATitleWrapsWhereItsContainerOffersTheHeightOfOneLine() {
        let title = Text(verbatim: "A long evening, a short window and a line that needs more room").mokunText(.displayTitle)
        let oneLine = height(of: title, in: CGSize(width: 2_000, height: 60))
        XCTAssertGreaterThan(oneLine, 0)
        XCTAssertGreaterThanOrEqual(height(of: title, in: CGSize(width: 400, height: 60)), oneLine * 2)
    }

    func testAListIsAsTallAsItsRowsUntilTheRoomEnds() {
        let list = { (rows: CGFloat) in MokunScrollArea { Color.clear.frame(height: rows * 50) } }
        XCTAssertEqual(height(of: list(3), in: CGSize(width: 300, height: 400)), 150, accuracy: 0.5)
        XCTAssertEqual(height(of: list(20), in: CGSize(width: 300, height: 400)), 400, accuracy: 0.5)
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
        for (width, height) in [(1400.0, 1000.0), (1400.0, 650.0), (820.0, 600.0)] {
            let world = try SidebarWorld(
                scheme: .light, scenario: SidebarScenario(projects: [], chats: []),
                size: CGSize(width: width, height: height)
            )
            try await world.writeWindow(to: dir, name: "empty-stage-\(Int(width))x\(Int(height))", scheme: .light)
            world.close()
        }
    }
}
