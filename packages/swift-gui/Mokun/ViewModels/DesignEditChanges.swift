// DesignEditChanges.swift
// What the edit controls derive from the picked element, all pure: which fields the element offers,
// the weight and size choices, the page's color tokens as swatches (`DesignEditStore` holds the drafts).
// Mirrors Tauri `DesignEditPanel.tsx`.

import Foundation

/// The fields the edit view offers follow from what the pick reports: a picture gets replace, fit and alt
/// text, an element that holds text gets type and text color, any other element only its background.
enum DesignElementKind: Equatable {
    case text
    case box
    case image

    init(_ target: DesignEditTarget) {
        if target.image != nil {
            self = .image
        } else {
            self = target.text != nil || target.runs != nil ? .text : .box
        }
    }

    /// The grips the selection bar shows for this kind, left to right.
    var barGrips: [DesignEditControl] {
        switch self {
        case .text: return [.size, .weight, .color, .alignment]
        case .box: return [.background, .radius, .padding]
        case .image: return [.imageReplace, .imageFit, .altText]
        }
    }

    /// The panel's sections for this kind, in order, each with the fields it holds; a section with none is
    /// left out. An element with text offers its color for text and background alike. Mirrors Tauri `editSections`.
    var sections: [DesignEditGroup] {
        let fields: [DesignEditSection: [DesignEditControl]]
        switch self {
        case .text:
            fields = [
                .text: [.size, .weight, .alignment], .color: [.color],
                .spacing: [.padding, .margin], .more: [.radius, .gap, .layout],
            ]
        case .box:
            fields = [.color: [.background], .spacing: [.padding, .margin], .more: [.radius, .gap, .layout]]
        case .image:
            fields = [
                .image: [.imageReplace, .imageFit, .altText], .spacing: [.padding, .margin], .more: [.radius, .gap, .layout],
            ]
        }
        return DesignEditSection.allCases.compactMap { section in
            fields[section].map { DesignEditGroup(section: section, fields: $0) }
        }
    }
}

/// A heading of the panel's Change tab for a picked element; `more` is folded until opened.
enum DesignEditSection: CaseIterable {
    case image, text, color, spacing, more
}

struct DesignEditGroup: Equatable, Identifiable {
    let section: DesignEditSection
    let fields: [DesignEditControl]
    var id: DesignEditSection { section }
}

/// One field of the edit view.
enum DesignEditControl: Hashable {
    case size, weight, alignment, color, background, padding, margin, radius, gap, layout
    /// A picture's: choose another file, how it fills its box, its description for screen readers.
    case imageReplace, imageFit, altText
}

/// Bold as one switch: the weights from semibold up read as on.
enum DesignFontWeight {
    /// The Bold toggle reads on from the semibold weights up, and writes 700 or 400.
    static let boldThreshold = 600

    static func isBold(_ css: String) -> Bool {
        switch css.trimmingCharacters(in: .whitespaces).lowercased() {
        case "bold", "bolder": return true
        case let value: return Int(value).map { $0 >= boldThreshold } ?? false
        }
    }

    /// What the Bold toggle writes for a weight: bold becomes normal, anything else bold.
    static func toggled(_ css: String) -> String { isBold(css) ? "400" : "700" }
}

enum DesignFontSize {
    static let range = 6...200

    /// The size the stepper shows: whole pixels of the computed `font-size`.
    static func points(_ css: String) -> Int {
        Int((DesignStyleLength.pixels(css) ?? 16).rounded())
    }

    static func stepped(_ css: String, by delta: Int) -> String {
        "\(min(max(points(css) + delta, range.lowerBound), range.upperBound))px"
    }
}

/// The page's color tokens as swatches, and which one a property shows now.
enum DesignColorChoice {
    /// How many of `total` swatches show in `rows` rows of `perRow`: all of them, or — when they do not fit —
    /// one cell less, which becomes "+N" (a chevron once everything is shown).
    static func shown(total: Int, perRow: Int, rows: Int, expanded: Bool) -> Int {
        let limit = max(1, perRow) * rows
        return total > limit && !expanded ? limit - 1 : total
    }

    /// A token whose own value is a color the picker can draw.
    static func swatches(_ tokens: [DesignToken]) -> [DesignToken] {
        tokens.filter { $0.kind == .color && DesignCSSColor.parse($0.value) != nil }
    }

    /// What a swatch writes: the reference, so the element keeps following the token.
    static func reference(_ token: DesignToken) -> String { "var(\(token.name))" }

    /// The token a property's value is: the reference it was set to, else the token drawing the same color.
    static func token(of css: String, in tokens: [DesignToken]) -> DesignToken? {
        let value = css.trimmingCharacters(in: .whitespaces)
        if value.hasPrefix("var("), let named = tokens.first(where: { $0.kind == .color && reference($0) == value }) { return named }
        guard let drawn = DesignCSSColor.parse(value) else { return nil }
        return swatches(tokens).first { DesignCSSColor.parse($0.value).map { sameColor($0, drawn) } ?? false }
    }

    private static func sameColor(_ a: DesignCSSColor.RGBA, _ b: DesignCSSColor.RGBA) -> Bool {
        func bytes(_ c: DesignCSSColor.RGBA) -> [Int] { [c.red, c.green, c.blue].map { Int(($0 * 255).rounded()) } + [Int((c.alpha * 100).rounded())] }
        return bytes(a) == bytes(b)
    }
}

extension DesignCSSColor {
    /// `#RRGGBB` of a parsed color (alpha is not shown).
    static func hex(_ color: RGBA) -> String {
        let channel = { (value: Double) in String(format: "%02X", Int((max(0, min(1, value)) * 255).rounded())) }
        return "#" + channel(color.red) + channel(color.green) + channel(color.blue)
    }
}

extension DesignElementName {
    /// The element's name without the text its label carries (`h1 · Welcome` is "Heading"): the panel shows
    /// that text as its own caption.
    static func title(_ label: String) -> String {
        let named = plain(label)
        return named.components(separatedBy: " · ").first ?? named
    }
}

enum DesignEditChanges {
    /// The text of a picked element as the panel's caption: its first line, cut at `limit` characters.
    static func excerpt(of target: DesignEditTarget, limit: Int = 80) -> String? {
        let whole = target.text ?? target.runs?.joined()
        guard let line = whole?.split(whereSeparator: \.isNewline).first.map({ $0.trimmingCharacters(in: .whitespaces) }),
              !line.isEmpty else { return nil }
        return line.count > limit ? String(line.prefix(limit)) + "…" : line
    }

    /// A token's name as the user reads it (`--accent` is "accent").
    static func tokenTitle(_ name: String) -> String {
        String(name.drop { $0 == "-" })
    }
}
