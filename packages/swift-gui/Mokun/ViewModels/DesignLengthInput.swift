// DesignLengthInput.swift
// What a length field of the Design inspector shows and what it writes: computed values are shown with at
// most one decimal, a bare number means the unit the value is shown in, and anything that is not a value of
// the property is refused. Parts nobody touched are written back as they were. Pure.

import Foundation

enum DesignLengthInput {
    private static let units = ["px", "em", "rem", "%", "vw", "vh", "vmin", "vmax", "pt", "ex", "ch"]
    private static let functions = ["var(", "calc(", "min(", "max(", "clamp("]

    /// The value as the field shows it; `bare` drops the `px` of a single length (the font size).
    static func display(_ css: String, bare: Bool = false) -> String {
        let shown = parts(css).map(rounded)
        if bare, shown.count == 1, shown[0].hasSuffix("px") { return String(shown[0].dropLast(2)) }
        return shown.joined(separator: " ")
    }

    /// The CSS to write for `typed`, `current` being the value the field held; nil when it is none of
    /// the property's.
    static func css(_ typed: String, current: String, property: String) -> String? {
        let written = parts(typed)
        let before = parts(current)
        guard !written.isEmpty, written.count <= maxParts(property) else { return nil }
        var result: [String] = []
        for (index, part) in written.enumerated() {
            let old = index < before.count ? before[index] : before.last
            // What still reads as it was shown keeps its exact value.
            if let old, written.count == before.count, part == rounded(old) || part == display(old, bare: true) {
                result.append(old)
                continue
            }
            guard let value = value(part, shownAs: old, property: property) else { return nil }
            result.append(value)
        }
        return result.joined(separator: " ")
    }

    private static func maxParts(_ property: String) -> Int {
        switch property {
        case "padding", "margin", "border-radius": 4
        case "gap": 2
        default: 1
        }
    }

    private static func value(_ part: String, shownAs old: String?, property: String) -> String? {
        let lower = part.lowercased()
        if (property == "margin" && lower == "auto") || (property == "gap" && lower == "normal") { return lower }
        if functions.contains(where: { lower.hasPrefix($0) }) && lower.hasSuffix(")") { return part }
        guard let (number, suffix) = split(lower) else { return nil }
        guard number >= 0 || property == "margin" else { return nil }
        guard suffix.isEmpty || units.contains(suffix) else { return nil }
        let unit = suffix.isEmpty ? old.flatMap { split($0)?.unit }.flatMap { $0.isEmpty ? nil : $0 } ?? "px" : suffix
        if property == "font-size", unit == "px", !DesignFontSize.range.contains(Int(number.rounded())) { return nil }
        return text(number) + unit
    }

    /// A number and what follows it; a comma counts as the decimal point.
    private static func split(_ part: String) -> (number: Double, unit: String)? {
        let pointed = part.replacingOccurrences(of: ",", with: ".")
        let digits = pointed.prefix { $0.isASCII && ($0.isNumber || $0 == "." || $0 == "-") }
        guard let number = Double(digits), number.isFinite else { return nil }
        return (number, String(pointed.dropFirst(digits.count)))
    }

    private static func rounded(_ part: String) -> String {
        guard let (number, unit) = split(part), units.contains(unit) else { return part }
        return text((number * 10).rounded() / 10) + unit
    }

    private static func text(_ number: Double) -> String {
        number == number.rounded() && abs(number) < 1e9 ? String(Int(number)) : String(number)
    }

    /// Whitespace-separated parts, a function's arguments kept together.
    private static func parts(_ css: String) -> [String] {
        var found: [String] = []
        var current = ""
        var depth = 0
        for character in css {
            if character == "(" { depth += 1 }
            if character == ")" { depth = max(0, depth - 1) }
            if character.isWhitespace && depth == 0 {
                if !current.isEmpty { found.append(current) }
                current = ""
            } else {
                current.append(character)
            }
        }
        if !current.isEmpty { found.append(current) }
        return found
    }
}
