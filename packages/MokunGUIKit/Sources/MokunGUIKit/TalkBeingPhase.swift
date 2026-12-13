import Foundation

/// What the being in talk mode is doing. The runtime sends the phase; `idle` is the being
/// before a conversation has started.
public enum TalkBeingPhase: String, CaseIterable, Sendable {
    case idle
    case listening
    case thinking
    case speaking
    case interrupted

    /// The VoiceOver label: one element that names the phase.
    public var label: String {
        switch self {
        case .idle:
            String(localized: "Ready", bundle: .module, comment: "Talk mode: the being before the conversation starts")
        case .listening:
            String(localized: "Listening", bundle: .module, comment: "Talk mode: the being hears the user")
        case .thinking:
            String(localized: "Thinking", bundle: .module, comment: "Talk mode: the being works on an answer")
        case .speaking:
            String(localized: "Speaking", bundle: .module, comment: "Talk mode: the being reads its answer aloud")
        case .interrupted:
            String(localized: "Interrupted", bundle: .module, comment: "Talk mode: the user spoke over the being")
        }
    }
}
