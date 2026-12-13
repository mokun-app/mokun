import XCTest
@testable import Mokun

/// What the Design bar's page field reads for a deck or a film page, and where a film's comments sit on the scrubber.
final class DesignPageFieldTests: XCTestCase {
    private func slide(_ index: Int, _ title: String) -> DeckSlideNotes { DeckSlideNotes(index: index, title: title, notes: "") }

    func testAPageThatIsNeitherDeckNorFilmShowsItsLabel() {
        let field = DesignPageField.make(pageLabel: "Landing", slides: [], deck: nil)
        XCTAssertEqual(field, DesignPageField(title: "Landing", slide: nil))
    }

    func testADeckShowsTheShownSlidesTitleAndItsPosition() {
        let slides = [slide(0, "Intro"), slide(1, " Roadmap "), slide(2, "")]
        let middle = DesignPageField.make(pageLabel: "Pitch", slides: slides, deck: DesignDeckPosition(index: 1, total: 3))
        XCTAssertEqual(middle.title, "Roadmap")
        XCTAssertEqual(middle.slide, DesignPageField.Slide(number: 2, total: 3, hasPrevious: true, hasNext: true))
    }

    func testTheStepsEndWithTheDeck() {
        let slides = [slide(0, "A"), slide(1, "B")]
        let first = DesignPageField.make(pageLabel: "P", slides: slides, deck: DesignDeckPosition(index: 0, total: 2))
        XCTAssertEqual(first.slide?.hasPrevious, false)
        XCTAssertEqual(first.slide?.hasNext, true)
        let last = DesignPageField.make(pageLabel: "P", slides: slides, deck: DesignDeckPosition(index: 1, total: 2))
        XCTAssertEqual(last.slide?.hasPrevious, true)
        XCTAssertEqual(last.slide?.hasNext, false)
    }

    func testWithoutAKnownTitleTheLabelStays() {
        XCTAssertEqual(DesignPageField.make(pageLabel: "Pitch", slides: [], deck: DesignDeckPosition(index: 0, total: 4)).title, "Pitch")
        XCTAssertEqual(
            DesignPageField.make(pageLabel: "Pitch", slides: [slide(2, "")], deck: DesignDeckPosition(index: 2, total: 4)).title, "Pitch")
        XCTAssertNil(DesignPageField.make(pageLabel: "Pitch", slides: [], deck: DesignDeckPosition(index: 0, total: 0)).slide)
    }

    func testAFilmNamesTheSceneByTheRuleACommentMomentUses() {
        let state = DesignMotionState(
            duration: 12, scenes: [DesignMotionScene(id: "a", at: 1), DesignMotionScene(id: "b", at: 4)], time: 0, playing: false)
        XCTAssertNil(DesignFilmReadout.scene(in: state, at: 0.5), "before the first scene")
        XCTAssertEqual(DesignFilmReadout.scene(in: state, at: 1)?.number, 1)
        XCTAssertEqual(DesignFilmReadout.scene(in: state, at: 4)?.number, 2)
        XCTAssertEqual(DesignFilmReadout.scene(in: state, at: 11)?.total, 2)
        XCTAssertEqual(state.sceneID(at: 11), "b")
        XCTAssertEqual(DesignFilmReadout.timeText(3.25), "0:03.2")
    }

    private func pin(_ id: String, at: Double?, resolved: Bool = false, detached: Bool = false) -> DesignPin {
        DesignPin(
            id: id, anchor: DesignPinAnchor(selector: "h1", label: "Heading", rect: DesignPreviewRect(x: 0, y: 0, width: 1, height: 1), viewportWidth: 1, viewportHeight: 1),
            text: "t", author: "user", resolved: resolved, sentAt: nil, detached: detached,
            moment: at.map { DesignMotionMoment(at: $0, scene: nil) })
    }

    func testMarkersAreTheOpenPinsWithAMomentNumberedLikeTheirPins() {
        let pins = DesignPins(pins: [
            pin("p1", at: nil), pin("p2", at: 6), pin("p3", at: 3, resolved: true), pin("p4", at: 3), pin("p5", at: 20, detached: true),
            pin("p6", at: 99)
        ])
        let markers = DesignMotionMarker.markers(of: pins, duration: 12)
        XCTAssertEqual(markers.map(\.id), ["p4", "p2", "p6"], "open, attached, with a moment, by time")
        XCTAssertEqual(markers.map(\.number), [3, 2, 4], "the number the pin's marker on the page carries")
        XCTAssertEqual(markers.map(\.fraction), [0.25, 0.5, 1], "a moment past the end sits at the end")
        XCTAssertEqual(markers.last?.at, 12)
        XCTAssertTrue(DesignMotionMarker.markers(of: pins, duration: 0).isEmpty)
    }

    func testAPressLandsOnTheNearestMarkerWithinReach() {
        let markers = [
            DesignMotionMarker(id: "a", number: 1, at: 3, fraction: 0.25, caption: ""),
            DesignMotionMarker(id: "b", number: 2, at: 4, fraction: 0.30, caption: "")
        ]
        XCTAssertEqual(DesignMotionMarker.marker(at: 100, in: markers, width: 400, reach: 9)?.id, "a")
        XCTAssertEqual(DesignMotionMarker.marker(at: 118, in: markers, width: 400, reach: 9)?.id, "b")
        XCTAssertEqual(DesignMotionMarker.marker(at: 109, in: markers, width: 400, reach: 9)?.id, "a", "nearest, not first")
        XCTAssertNil(DesignMotionMarker.marker(at: 200, in: markers, width: 400, reach: 9), "beside the markers the scrubber drags")
    }
}
