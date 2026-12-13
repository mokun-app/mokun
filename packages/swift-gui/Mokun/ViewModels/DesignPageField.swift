// DesignPageField.swift
// What the Design bar's page field reads for the shown page beyond its label: a deck's slide title and
// "Slide n of N" with the steps, a film's scene (the readout's text lives in `DesignFilmReadout`). Pure
// functions of what the host and the slide strip already know; the field only draws them.

import Foundation

struct DesignPageField: Equatable {
    /// "Slide n of N" and which steps exist.
    struct Slide: Equatable {
        let number: Int
        let total: Int
        let hasPrevious: Bool
        let hasNext: Bool
    }

    /// The field's label: the shown slide's title on a deck page that knows it, else the page's own label.
    let title: String
    /// Set for a deck page whose agent reported a slide.
    let slide: Slide?

    /// `deck`: the agent's report (nil off a deck page). `slides`: the strip's slides of this page, empty
    /// until they are read; a slide without a title keeps the page label.
    static func make(pageLabel: String, slides: [DeckSlideNotes], deck: DesignDeckPosition?) -> DesignPageField {
        guard let deck, deck.total > 0 else { return DesignPageField(title: pageLabel, slide: nil) }
        let index = min(max(deck.index, 0), deck.total - 1)
        let heading = slides.first { $0.index == index }?.title.trimmingCharacters(in: .whitespacesAndNewlines)
        return DesignPageField(
            title: heading.flatMap { $0.isEmpty ? nil : $0 } ?? pageLabel,
            slide: Slide(number: index + 1, total: deck.total, hasPrevious: index > 0, hasNext: index < deck.total - 1)
        )
    }
}

/// A film's readout in the field: the scene that plays (by the rule a comment's moment uses) and the time
/// as the transport bar writes it.
enum DesignFilmReadout {
    /// A scene's number and the count; nil while no scene has started (or the film has none).
    static func scene(in state: DesignMotionState, at time: Double) -> (number: Int, total: Int)? {
        state.sceneNumber(at: time).map { ($0, state.scenes.count) }
    }

    static func timeText(_ time: Double) -> String { DesignMotionClock.text(time) }
}
