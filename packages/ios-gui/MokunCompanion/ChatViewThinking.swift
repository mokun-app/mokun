import Foundation

/// One selectable thinking level of the active model.
struct ThinkingChoice: Identifiable, Equatable {
    let id: String
    let label: String
    let systemImage: String
    let enabled: Bool
}

/// The thinking levels the "+" sheet offers, gated by the capabilities the Mac broadcasts for the
/// active model: its own level list, or auto / fast / deep until the capabilities arrive.
enum ChatThinkingChoices {
    static func choices(_ caps: ThinkingCapabilities?) -> [ThinkingChoice] {
        if let levels = caps?.levels, !levels.isEmpty {
            return levels.map { ThinkingChoice(id: $0.id, label: displayLabel($0.label), systemImage: icon(for: $0.id), enabled: true) }
        }
        // A model that names no levels has no control to offer.
        let enabled = caps == nil
        return [
            ThinkingChoice(id: "auto", label: String(localized: "Auto"), systemImage: icon(for: "auto"), enabled: enabled),
            ThinkingChoice(id: "fast", label: String(localized: "Fast"), systemImage: icon(for: "fast"), enabled: enabled),
            ThinkingChoice(id: "deep", label: String(localized: "Deep"), systemImage: icon(for: "deep"), enabled: enabled)
        ]
    }

    /// The level the picker marks: the runtime's resolved level; the stored app setting until a
    /// state with it arrives.
    static func effectiveMode(_ stored: String, effective: String?) -> String {
        if let effective, !effective.isEmpty { return effective }
        return stored
    }

    /// The row value: the current level's label, else the raw id.
    static func currentLabel(mode: String, caps: ThinkingCapabilities?, effective: String? = nil) -> String {
        let shown = effectiveMode(mode, effective: effective)
        return choices(caps).first { $0.id == shown }?.label ?? displayLabel(shown)
    }

    /// A level id or runtime label shown as a word: first letter up (scripts without case are untouched).
    static func displayLabel(_ raw: String) -> String {
        raw.prefix(1).uppercased() + raw.dropFirst()
    }

    static func icon(for id: String) -> String {
        switch id {
        case "fast", "off", "none": return "hare"
        case "deep", "high", "xhigh", "max": return "brain"
        case "on": return "lightbulb"
        default: return "wand.and.stars"
        }
    }
}
