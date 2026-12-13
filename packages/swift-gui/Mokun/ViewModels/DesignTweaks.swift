// DesignTweaks.swift
// The controls a design page declares for itself (runtime
// `design/design-tweaks.ts`, read by `getDesignPageTokens`): one native control
// per entry in Fine-tune, in front of the page's raw tokens. The runtime
// validates every declaration and converts a value to its CSS or attribute
// text; this decodes what it sent, keeps the user's unsaved values, and merges
// the previews of several tweaks into the one stylesheet and one attribute set
// the page agent can show. Mirrors Tauri `domain/design-tweaks.ts`.

import Foundation

/// A tweak's value by kind: range number, select option value, toggle state, color text.
enum DesignTweakValue: Equatable {
    case number(Double)
    case text(String)
    case flag(Bool)

    /// The JSON value `editDesignPage` takes.
    var wireValue: Any {
        switch self {
        case .number(let number): return number
        case .text(let text): return text
        case .flag(let flag): return flag
        }
    }

    var number: Double? { if case .number(let number) = self { return number } else { return nil } }
    var text: String? { if case .text(let text) = self { return text } else { return nil } }
    var flag: Bool? { if case .flag(let flag) = self { return flag } else { return nil } }

    static func decode(_ value: Any?) -> DesignTweakValue? {
        guard let value, !(value is NSNull) else { return nil }
        // A JSON boolean arrives as an NSNumber too: ask for the boolean first.
        if let number = value as? NSNumber {
            if CFGetTypeID(number) == CFBooleanGetTypeID() { return .flag(number.boolValue) }
            return number.doubleValue.isFinite ? .number(number.doubleValue) : nil
        }
        if let text = value as? String { return .text(text) }
        return nil
    }
}

/// A control the page declares (`DesignPageTweak`): its label is already in the user's language.
struct DesignTweak: Equatable, Identifiable {
    enum Kind: String { case range, select, toggle, color }

    struct Option: Equatable, Identifiable {
        let label: String
        let value: String
        var id: String { value }
    }

    let id: String
    let label: String
    let kind: Kind
    /// The `:root` custom property the tweak sets, or the `<html>` data attribute (exactly one).
    let cssVariable: String?
    let attribute: String?
    let min: Double
    let max: Double
    let step: Double
    let unit: String
    let options: [Option]
    /// What the page holds now (its own value, else the declared default).
    let value: DesignTweakValue?

    /// The value the control shows while the user has not changed it.
    var shownValue: DesignTweakValue {
        if let value { return value }
        switch kind {
        case .range: return .number(min)
        case .select: return .text(options.first?.value ?? "")
        case .toggle: return .flag(false)
        case .color: return .text("#000000")
        }
    }

    static func decodeList(_ value: Any?) -> [DesignTweak] {
        ((value as? [String: Any])?["tweaks"] as? [[String: Any]] ?? []).compactMap(decode)
    }

    /// Tolerant: an entry without an id, a label or a known kind is left out; the runtime already validated the rest.
    private static func decode(_ entry: [String: Any]) -> DesignTweak? {
        guard let id = entry["id"] as? String, !id.isEmpty,
              let label = entry["label"] as? String, !label.isEmpty,
              let kind = Kind(rawValue: entry["kind"] as? String ?? "") else { return nil }
        let cssVariable = (entry["var"] as? String).flatMap { $0.hasPrefix("--") ? $0 : nil }
        let attribute = (entry["attribute"] as? String).flatMap { $0.isEmpty ? nil : $0 }
        guard (cssVariable == nil) != (attribute == nil) else { return nil }
        let options = (entry["options"] as? [[String: Any]] ?? []).compactMap { option -> Option? in
            guard let label = option["label"] as? String, let value = option["value"] as? String else { return nil }
            return Option(label: label, value: value)
        }
        let low = DesignPreviewWire.number(entry["min"]) ?? 0
        let high = DesignPreviewWire.number(entry["max"]) ?? low
        if kind == .range, high <= low { return nil }
        if kind == .select, options.count < 2 { return nil }
        return DesignTweak(
            id: id,
            label: label,
            kind: kind,
            cssVariable: cssVariable,
            attribute: attribute,
            min: low,
            max: high,
            step: DesignPreviewWire.number(entry["step"]).flatMap { $0 > 0 ? $0 : nil } ?? Swift.max((high - low) / 20, 0.0001),
            unit: entry["unit"] as? String ?? "",
            options: options,
            value: DesignTweakValue.decode(entry["value"]) ?? DesignTweakValue.decode(entry["default"])
        )
    }

    /// A range value as the control prints it: step-sized decimals plus the unit.
    func formatted(_ number: Double) -> String {
        let decimals = step >= 1 ? 0 : Swift.min(4, Int((-log10(step)).rounded(.up)))
        return number.formatted(.number.precision(.fractionLength(0...decimals))) + unit
    }
}

/// What `getDesignPageTokens` answers: the `:root` tokens and the page's own controls.
struct DesignPageTokens: Equatable {
    var tokens: [DesignToken] = []
    var tweaks: [DesignTweak] = []

    /// Anything for Fine-tune to show.
    var count: Int { tokens.count + tweaks.count }

    static func decode(_ value: Any?) -> DesignPageTokens {
        DesignPageTokens(tokens: DesignToken.decodeList(value), tweaks: DesignTweak.decodeList(value))
    }

    /// Tokens a tweak already controls are not offered a second time.
    var untweakedTokens: [DesignToken] {
        let controlled = Set(tweaks.compactMap(\.cssVariable))
        return tokens.filter { !controlled.contains($0.name) }
    }
}

/// The user's unsaved tweak values and their live preview. The runtime answers
/// one tweak per preview request (saved edits plus that tweak), so a set of
/// drafts is merged here: each custom property tweak contributes its own
/// declaration, each attribute tweak its attribute.
struct DesignTweakDrafts: Equatable {
    private(set) var values: [String: DesignTweakValue] = [:]
    private var declarations: [String: String] = [:]
    private var attributeValues: [String: String] = [:]
    private var removedAttributes: Set<String> = []
    /// The newest preview stylesheet of a raw token draft and of a tweak draft.
    private(set) var tokensCSS: String?
    private var tweakCSS: String?

    var isEmpty: Bool { values.isEmpty }

    mutating func set(_ tweak: DesignTweak, _ value: DesignTweakValue) {
        values[tweak.id] = value
    }

    func value(for tweak: DesignTweak) -> DesignTweakValue { values[tweak.id] ?? tweak.shownValue }

    mutating func setTokensCSS(_ css: String?) {
        tokensCSS = css
    }

    /// Takes the runtime's preview answer for `tweak`.
    mutating func record(_ answer: DesignEditAnswer, for tweak: DesignTweak) {
        tweakCSS = answer.css
        if let name = tweak.cssVariable {
            if let declaration = answer.css.flatMap({ Self.declaration(of: name, in: $0) }) {
                declarations[tweak.id] = declaration
            } else {
                declarations[tweak.id] = nil
            }
        }
        if let name = tweak.attribute, let attributes = answer.attributes, let entry = attributes[name] {
            if let text = entry {
                attributeValues[name] = text
                removedAttributes.remove(name)
            } else {
                attributeValues[name] = nil
                removedAttributes.insert(name)
            }
        }
    }

    /// The stylesheet to show: the raw token drafts' (else the newest tweak's, which carries the saved edits),
    /// with every drafted custom property tweak on top.
    var composedCSS: String? {
        let base = (tokensCSS ?? tweakCSS).flatMap { $0.isEmpty ? nil : $0 }
        let overlay = declarations.keys.sorted().compactMap { declarations[$0] }
        guard !overlay.isEmpty else { return base }
        let rule = ":root { " + overlay.joined(separator: " ") + " }"
        return [base, rule].compactMap { $0 }.joined(separator: "\n")
    }

    /// The `<html>` attributes to show; nil when no attribute tweak is drafted.
    var composedAttributes: [String: String?]? {
        guard !attributeValues.isEmpty || !removedAttributes.isEmpty else { return nil }
        var merged: [String: String?] = [:]
        for (name, text) in attributeValues { merged.updateValue(text, forKey: name) }
        for name in removedAttributes { merged.updateValue(nil, forKey: name) }
        return merged
    }

    /// `--name: value;` out of the preview stylesheet (the runtime renders `name: value;`
    /// and never lets a value hold `;`); the last one wins, as in CSS.
    static func declaration(of name: String, in css: String) -> String? {
        var found: String?
        var search = css.startIndex
        while let range = css.range(of: "\(name):", range: search..<css.endIndex) {
            search = range.upperBound
            let before = range.lowerBound == css.startIndex ? " " : css[css.index(before: range.lowerBound)]
            guard before == " " || before == "{" || before == "\n" else { continue }
            guard let end = css[range.upperBound...].firstIndex(of: ";") else { continue }
            let value = css[range.upperBound..<end].trimmingCharacters(in: .whitespaces)
            if !value.isEmpty { found = "\(name): \(value);" }
            search = end
        }
        return found
    }
}
