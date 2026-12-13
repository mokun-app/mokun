// DesignStyleChoices.swift
// The spacing and layout properties Edit mode offers beyond text and color
// (runtime `design/design-edit-properties.ts`): how a computed value reads as
// a number of pixels, and the `display` choices.

import Foundation

enum DesignStyleLength {
    /// A single pixel length (`12px`, `12`), or nil for shorthand lists (`12px 24px`), other units and keywords.
    static func pixels(_ css: String) -> Double? {
        let text = css.trimmingCharacters(in: .whitespaces)
        let number = text.hasSuffix("px") ? String(text.dropLast(2)) : text
        guard !number.isEmpty, !number.contains(" "), let value = Double(number), value.isFinite else { return nil }
        return value
    }

    /// `px` text for a number of pixels, no trailing `.0`.
    static func css(_ pixels: Double) -> String {
        let rounded = (max(0, pixels) * 100).rounded() / 100
        return (rounded == rounded.rounded() ? String(Int(rounded)) : String(rounded)) + "px"
    }
}

enum DesignDisplayChoice {
    /// The layout modes Edit mode switches between; `none` stays out, since a hidden element cannot be picked again.
    static let values = ["block", "flex", "grid", "inline-block", "inline", "inline-flex"]

    /// The menu's values: the choices, plus what the element computes now when it is something else (`table`, `none`).
    static func options(including current: String) -> [String] {
        current.isEmpty || values.contains(current) ? values : values + [current]
    }
}
