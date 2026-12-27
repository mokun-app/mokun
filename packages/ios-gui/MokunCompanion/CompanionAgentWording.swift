import SwiftUI

// What the runtime words about agents for a phone (`agent/agent-runs/agent-wire-text.ts`): the client shows
// the sentences and labels as received and reads codes and status keys only to shape the UI.

/// A preflight fact; its subject stays undecoded because it can name a path of the computer.
struct CompanionAgentProblem: Decodable, Equatable {
    let code: String
    /// The sentence in the phone's language, without paths; an older Mac sends none.
    var text: String?

    private enum CodingKeys: String, CodingKey { case code, text }

    init(code: String, text: String? = nil) {
        self.code = code
        self.text = text
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        code = try c.decode(String.self, forKey: .code)
        text = c.lenient(String.self, .text)
    }
}

enum CompanionAgentProblemText {
    /// Stands in where the Mac sent a code without words.
    static var unknown: String { String(localized: "Mokun cannot start this automation right now.") }

    /// The sentences of a refused start, each said once.
    static func sentences(_ problems: [CompanionAgentProblem]) -> String {
        var said: [String] = []
        for text in problems.compactMap({ $0.text?.nilIfEmpty }) where !said.contains(text) { said.append(text) }
        return said.isEmpty ? unknown : said.joined(separator: " ")
    }

    static func skipped(_ count: Int?) -> String? {
        guard let count, count > 1 else { return nil }
        return String(localized: "Skipped \(count)×")
    }
}

/// The status line of a roster row: the runtime's label with the glyph and tint of its status key.
struct CompanionAgentRowStatus: Equatable {
    enum Tone { case attention, danger, neutral }

    let key: String
    let label: String

    init?(_ agent: CompanionAgentSummary) {
        guard let key = agent.status, let label = agent.statusLabel?.nilIfEmpty else { return nil }
        self.key = key
        self.label = label
    }

    var systemImage: String {
        switch key {
        case "waiting": return "hand.raised"
        case "needs_trust": return "lock.shield"
        case "failed", "needs_fix": return "exclamationmark.triangle"
        case "paused": return "pause.circle"
        case "running": return "play.circle"
        case "completed": return "checkmark.circle"
        case "cancelled": return "stop.circle"
        case "idle": return "circle.dashed"
        default: return "questionmark.circle"
        }
    }

    var tone: Tone {
        switch key {
        case "waiting", "needs_trust", "needs_fix": return .attention
        case "failed": return .danger
        default: return .neutral
        }
    }

    var color: Color {
        switch tone {
        case .attention: return CompanionTheme.warning
        case .danger: return CompanionTheme.danger
        case .neutral: return CompanionTheme.inkMuted
        }
    }
}
