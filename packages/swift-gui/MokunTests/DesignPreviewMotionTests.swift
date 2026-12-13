import CoreGraphics
import XCTest
@testable import Mokun

/// A motion page's film in the Design preview: the agent's `motion` report
/// (runtime `parseDesignPreviewMotionState`), the commands the transport bar
/// sends, and the moment a pin takes from the film. The wire examples
/// themselves are pinned against the contract fixture in `DesignPreviewAgentTests`.
@MainActor
final class DesignPreviewMotionTests: XCTestCase {
    private let scenes: [[String: Any]] = [["id": "hook", "at": 0], ["id": "reveal", "at": 3.2], ["id": "outro", "at": 9.5]]

    private func report(time: Double = 0, playing: Bool = false, duration: Double = 12) -> DesignMotionState {
        DesignMotionState(
            duration: duration,
            scenes: [DesignMotionScene(id: "hook", at: 0), DesignMotionScene(id: "reveal", at: 3.2), DesignMotionScene(id: "outro", at: 9.5)],
            time: time, playing: playing
        )
    }

    private func shownHost() -> (DesignPreviewHost, MotionTransport) {
        let host = DesignPreviewHost()
        let transport = MotionTransport()
        host.transport = transport
        host.show(DesignPreviewTarget(sessionId: "s1", ref: "artifacts/a/index.html", version: nil, modifiedAt: 1, runtimeInstance: "r1"))
        host.didCommitLoad()
        host.receive(.ready(url: "", title: "A", scroll: .zero, viewport: .zero))
        transport.sent = []
        return (host, transport)
    }

    func testTheFilmDecodesLikeTheRuntimeReadsIt() {
        let reported: [Any] = [
            ["id": "outro", "at": 9.5], ["id": "hook", "at": 0], ["id": "", "at": 1], ["id": "late", "at": 13],
            ["id": "neg", "at": -1], ["at": 2], "junk"
        ]
        let state = DesignMotionState.decode(["duration": 12, "time": 99, "playing": true, "scenes": reported])
        XCTAssertEqual(state?.scenes.map(\.id), ["hook", "outro"], "sorted by time; a scene outside the film or without an id is skipped")
        XCTAssertEqual(state?.time, 12, "a time past the end is the end")
        XCTAssertEqual(state?.playing, true)
        XCTAssertNil(DesignMotionState.decode(["duration": 0, "time": 0]), "no film without a length")
        XCTAssertNil(DesignMotionState.decode(["duration": 12]), "no film without a time")
        XCTAssertNil(DesignPreviewAgentMessage.decode(["type": "motion", "duration": "12", "time": 1]))
        XCTAssertEqual(DesignMotionState.decode(["duration": 5, "time": -2])?.time, 0)
        XCTAssertEqual(DesignMotionState.decode(["duration": 5, "time": 1])?.scenes, [])
    }

    func testTheSceneIsTheLastOneStartedAtTheTime() {
        let state = report()
        XCTAssertEqual(state.sceneID(at: 0), "hook")
        XCTAssertEqual(state.sceneID(at: 3.19), "hook")
        XCTAssertEqual(state.sceneID(at: 3.2), "reveal")
        XCTAssertEqual(state.sceneID(at: 12), "outro")
        let late = DesignMotionState(duration: 10, scenes: [DesignMotionScene(id: "a", at: 2)], time: 0, playing: false)
        XCTAssertNil(late.sceneID(at: 1), "before the first scene there is none")
        XCTAssertNil(late.moment(at: 1).scene)
        XCTAssertEqual(state.moment(at: 50), DesignMotionMoment(at: 12, scene: "outro"), "a moment stays inside the film")
    }

    func testTheClockCutsToTheTenth() {
        XCTAssertEqual(DesignMotionClock.text(0), "0:00.0")
        XCTAssertEqual(DesignMotionClock.text(3.25), "0:03.2")
        XCTAssertEqual(DesignMotionClock.text(59.96), "0:59.9")
        XCTAssertEqual(DesignMotionClock.text(61.04), "1:01.0")
        XCTAssertEqual(DesignMotionClock.text(-4), "0:00.0")
        XCTAssertEqual(DesignMotionClock.text(.nan), "0:00.0")
        XCTAssertEqual(DesignMotionMoment(at: 3.25, scene: "hook").caption, "0:03.2 · hook")
        XCTAssertEqual(DesignMotionMoment(at: 3.25, scene: nil).caption, "0:03.2")
    }

    func testAPlayingFilmRunsOnFromItsLastReportAndAPausedOneStands() {
        XCTAssertEqual(report(time: 2, playing: true).time(after: 0.5), 2.5)
        XCTAssertEqual(report(time: 11.9, playing: true).time(after: 5), 12, "it stops at the end")
        XCTAssertEqual(report(time: 2, playing: false).time(after: 5), 2)
    }

    func testTheHostFollowsTheAgentAndForgetsTheFilmWithThePage() {
        let (host, _) = shownHost()
        XCTAssertNil(host.motion, "no bar for a page without a film")
        host.receive(.motion(report(time: 1)))
        XCTAssertEqual(host.motion?.time, 1)

        host.reload()
        XCTAssertNil(host.motion, "a new load starts without the old film")
        host.receive(.motion(report(time: 5)))
        XCTAssertNil(host.motion, "what the replaced page still says is no film of the new one")
        host.didCommitLoad()
        host.receive(.motion(report(time: 2)))
        XCTAssertEqual(host.motion?.time, 2)

        host.show(DesignPreviewTarget(sessionId: "s1", ref: "artifacts/b/index.html", version: nil, modifiedAt: 1, runtimeInstance: "r1"))
        XCTAssertNil(host.motion, "another page")
        host.reset()
        XCTAssertNil(host.motion)
    }

    func testTheTransportSendsItsCommandsAndASeekPausesTheBarAtOnce() {
        let (host, transport) = shownHost()
        host.receive(.motion(report(time: 1, playing: true)))
        host.playMotion()
        host.pauseMotion()
        XCTAssertEqual(transport.sent.compactMap { $0["command"] as? String }, ["play", "pause"])
        XCTAssertTrue(transport.sent.allSatisfy { $0["type"] as? String == "motionGo" })

        transport.sent = []
        host.seekMotion(to: 99, final: true)
        XCTAssertEqual(transport.sent.count, 1)
        XCTAssertEqual(transport.sent.first?["command"] as? String, "seek")
        XCTAssertEqual(transport.sent.first?["time"] as? Double, 12, "the film's end at most")
        XCTAssertEqual(host.motion?.time, 12, "the bar does not wait for the report")
        XCTAssertEqual(host.motion?.playing, false, "a seek pauses the film")

        let none = DesignPreviewHost()
        none.seekMotion(to: 1, final: true)
        XCTAssertNil(none.motion, "a page without a film has nothing to seek")
    }

    func testASeekingDragSendsTheFirstAtOnceAndThenTheNewestAtThePagePace() {
        let throttle = DesignMotionSeekThrottle()
        var clock = Date(timeIntervalSince1970: 1000)
        throttle.now = { clock }
        var sent: [Double] = []
        let deliver: (Double) -> Void = { sent.append($0) }

        throttle.request(1, deliver: deliver)
        XCTAssertEqual(sent, [1], "the first goes at once")
        clock += DesignMotionSeekThrottle.interval / 4
        throttle.request(2, deliver: deliver)
        throttle.request(3, deliver: deliver)
        XCTAssertEqual(sent, [1], "inside the interval they wait")
        throttle.request(4, final: true, deliver: deliver)
        XCTAssertEqual(sent, [1, 4], "the release sends the newest, once")
        throttle.request(4, final: true, deliver: deliver)
        XCTAssertEqual(sent, [1, 4, 4], "a release is always heard")

        clock += DesignMotionSeekThrottle.interval * 2
        throttle.request(5, deliver: deliver)
        XCTAssertEqual(sent.last, 5, "after the interval the next goes at once")
        throttle.cancel()
    }

    func testAReloadedFilmGoesBackToTheMomentTheReaderStoppedAt() {
        let (host, transport) = shownHost()
        host.receive(.motion(report(time: 4.5)))

        host.show(DesignPreviewTarget(sessionId: "s1", ref: "artifacts/a/index.html", version: nil, modifiedAt: 2, runtimeInstance: "r1"))
        host.didCommitLoad()
        host.receive(.ready(url: "", title: "A", scroll: .zero, viewport: .zero))
        transport.sent = []
        host.receive(.motion(report(time: 0, playing: true)))
        XCTAssertEqual(transport.sent.first?["command"] as? String, "seek")
        XCTAssertEqual(transport.sent.first?["time"] as? Double, 4.5)
        XCTAssertEqual(host.motion?.time, 4.5)
        XCTAssertEqual(host.motion?.playing, false)

        // A film that was playing, and another page, start over.
        host.receive(.motion(report(time: 6, playing: true)))
        host.show(DesignPreviewTarget(sessionId: "s1", ref: "artifacts/a/index.html", version: nil, modifiedAt: 3, runtimeInstance: "r1"))
        host.didCommitLoad()
        host.receive(.ready(url: "", title: "A", scroll: .zero, viewport: .zero))
        transport.sent = []
        host.receive(.motion(report(time: 0, playing: true)))
        XCTAssertTrue(transport.sent.isEmpty)
    }

    func testAPickTakesTheFilmTimeAndSceneItHappenedAt() throws {
        let (host, _) = shownHost()
        host.now = { Date(timeIntervalSince1970: 500) }
        XCTAssertNil(host.motionMoment, "a page without a film has no moment")
        host.receive(.motion(report(time: 3.25)))
        XCTAssertEqual(host.motionMoment, DesignMotionMoment(at: 3.25, scene: "reveal"))
        host.receive(.motion(report(time: 3.25, playing: true)))
        host.now = { Date(timeIntervalSince1970: 506.5) }
        XCTAssertEqual(host.motionMoment, DesignMotionMoment(at: 9.75, scene: "outro"), "a playing film moved on since the report")

        let comments = DesignCommentsStore()
        let select = DesignSelectStore()
        let edits = DesignEditStore()
        select.comments = comments
        select.edits = edits
        select.preview = host
        host.now = { Date(timeIntervalSince1970: 500) }
        host.receive(.motion(report(time: 3.25)))
        let pick = try XCTUnwrap(DesignPreviewAgentFixture.pick(purpose: "comment"))
        select.start()
        select.adopt(pick)
        select.beginComment()
        XCTAssertEqual(comments.pendingMoment, DesignMotionMoment(at: 3.25, scene: "reveal"), "the bar carries the moment of the click")
        host.receive(.motion(report(time: 8)))
        select.endComment()
        select.beginComment()
        XCTAssertEqual(comments.pendingMoment?.at, 3.25, "scrubbing on does not move a pick")
        select.close()
        XCTAssertNil(comments.pendingMoment)
    }
}

@MainActor
private final class MotionTransport: DesignPreviewTransport {
    var sent: [[String: Any]] = []

    func deliver(_ message: [String: Any]) { sent.append(message) }
}
