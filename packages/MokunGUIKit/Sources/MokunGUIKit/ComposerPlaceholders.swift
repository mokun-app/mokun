import Foundation

/// The rotating placeholder lines of an empty composer: the surface picks the base pool, what the last
/// submit was about (the runtime's `submitTopic`, never the person's words) puts a themed set in front.
/// Tauri keeps the same lines as catalog keys `chat.placeholders.*`.
public enum ComposerPlaceholders {
    public enum Surface: Equatable, Sendable { case chat, code }

    public enum Topic: Equatable, Sendable { case research, bug }

    /// The static line for a composer with no whimsical one to show.
    public static func fallback(surface: Surface) -> String {
        switch surface {
        case .code: return String(localized: "Ask Mokun to inspect, edit, or explain this project", bundle: .module)
        case .chat: return String(localized: "Ask anything", bundle: .module)
        }
    }

    public static func pool(surface: Surface, topic: Topic? = nil) -> [String] {
        let base = surface == .code ? codeBase : chatBase
        switch topic {
        case .research: return research + base
        case .bug: return bug + base
        case nil: return base
        }
    }

    public static func pick(surface: Surface, topic: Topic? = nil) -> String {
        pool(surface: surface, topic: topic).randomElement() ?? fallback(surface: surface)
    }

    // Design flavor: no language-free signal says "design", so those lines ride the code pool.
    private static var codeBase: [String] {
        [
            String(localized: "Ask for the small sharp fix", bundle: .module),
            String(localized: "Point me at the weird bit", bundle: .module),
            String(localized: "Tell me what should feel smoother", bundle: .module),
            String(localized: "Drop a file, a hunch, or a bug", bundle: .module),
            String(localized: "Ask for a careful pass", bundle: .module),
            String(localized: "Hand me the messy part", bundle: .module),
            String(localized: "What should feel more polished?", bundle: .module),
            String(localized: "Point me at the awkward part", bundle: .module),
            String(localized: "Ask for the calmer version", bundle: .module),
            String(localized: "Tell me what still feels off", bundle: .module)
        ]
    }

    private static var chatBase: [String] {
        [
            String(localized: "Ask anything", bundle: .module),
            String(localized: "Start with the half-formed thought", bundle: .module),
            String(localized: "Drop the question you keep circling", bundle: .module),
            String(localized: "Tell me the thing in plain words", bundle: .module),
            String(localized: "Ask for the useful version", bundle: .module),
            String(localized: "Bring me a messy idea", bundle: .module),
            String(localized: "Let's make sense of it", bundle: .module),
            String(localized: "What are we untangling?", bundle: .module)
        ]
    }

    private static var research: [String] {
        [
            String(localized: "What should I verify next?", bundle: .module),
            String(localized: "Ask for the sourced version", bundle: .module),
            String(localized: "Tell me what to look up", bundle: .module),
            String(localized: "Bring me the question with receipts", bundle: .module)
        ]
    }

    private static var bug: [String] {
        [
            String(localized: "Where does it misbehave?", bundle: .module),
            String(localized: "Tell me the symptom", bundle: .module),
            String(localized: "Point me at the failing path", bundle: .module),
            String(localized: "Ask for the boring reliable fix", bundle: .module)
        ]
    }
}
