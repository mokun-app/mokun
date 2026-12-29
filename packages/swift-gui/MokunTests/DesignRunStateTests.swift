import MokunGUIKit
import XCTest
@testable import Mokun

/// What a design that is still being made shows: its run mark in the sidebar whether or not it is open,
/// and the slides of a copied starter as not written yet.
@MainActor
final class DesignRunStateTests: XCTestCase {
    private func chat(_ id: String, design: String) -> SessionSummary {
        SessionSummary(id: id, title: nil, updatedAt: 0, messageCount: 1, projectName: nil, workspaceRoot: nil, projectId: design)
    }

    func testADesignThatIsNotOpenKeepsItsRunningMarkAndGetsADotWhenDone() {
        let sessions = [chat("a", design: "kiln"), chat("b", design: "loom")]
        let running = DesignSidebarAttention.marks(
            sessions: sessions, activity: ["a": SessionActivity(status: .running)], unseen: [], openSessionId: "b")
        XCTAssertEqual(running["kiln"]?.status, .running)
        XCTAssertEqual(running["loom"]?.isQuiet, true)

        let done = DesignSidebarAttention.marks(sessions: sessions, activity: [:], unseen: ["a", "b"], openSessionId: "b")
        XCTAssertEqual(done["kiln"]?.isDone, true)
        XCTAssertEqual(done["loom"]?.isDone, false, "the chat on screen has its result in view")
    }

    func testAClosedFolderRollsUpItsDesigns() {
        let mark = DesignRunMark.rollUp([DesignRunMark(isDone: true), DesignRunMark(status: .running)])
        XCTAssertEqual(mark, DesignRunMark(status: .running, isDone: true))
    }

    func testAStarterSlideIsPendingOnlyWhileTheRunWrites() {
        let slides = DeckSlideNotes.decodeList([
            "slides": [
                ["index": 0, "title": "Kiln and clay", "notes": ""],
                ["index": 1, "title": "Sample agenda", "notes": "", "starter": true],
            ]
        ])
        XCTAssertEqual(slides.map(\.isStarter), [false, true])
        XCTAssertEqual(DeckSlideNotes.asWritten(slides, generating: true).map(\.title), ["Kiln and clay", ""])
        XCTAssertEqual(DeckSlideNotes.asWritten(slides, generating: false), slides)
    }

    func testDesignChatsAreAskedForByName() {
        let params = MokunAPIService.listSessionsParams(allProjects: true, includeDesigns: true)
        XCTAssertEqual(params["includeDesigns"] as? Bool, true)
    }

    func testTheClockCountsFromTheRequestNotFromTheLatestSplitOfTheTurn() throws {
        var state = try PreviewFixtures.decodeAgentState()
        state.generating = true
        state.messages = [try JSONDecoder().decode(StoreMessage.self, from: Data("""
        {"id": "m1", "order": 1, "role": "user", "text": "A poster for a kiln sale", "createdAt": 1000}
        """.utf8))]
        state.liveTurnPresentation = try JSONDecoder().decode(
            LiveTurnPresentation.self, from: Data(#"{"turnId": "t", "startedAt": 90000, "steps": []}"#.utf8))
        XCTAssertEqual(DesignGeneratingPhase(state: state).startedAt, Date(timeIntervalSince1970: 1))
    }
}
