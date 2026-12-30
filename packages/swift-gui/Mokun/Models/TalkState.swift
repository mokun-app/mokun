import Foundation

/// The runtime's talk-mode state of one chat (`AgentState.talk`); the being and captions render it.
struct TalkState: Codable, Equatable {
    let active: Bool
    /// `listening`, `thinking`, `speaking` or `interrupted`.
    let phase: String
    let locale: String
    /// `audio` (the runtime synthesizes) or `text` (the client does).
    let output: String
    let streamId: String
    /// When the session began (ms); its messages carry the same `talk.startedAt`.
    let startedAt: Double?
    let lastUserText: String?
    /// The running tool step's title while the answer is silent.
    let status: String?
    /// The running step's icon family (`PresentationIcon` raw value).
    let statusIcon: String?
    let interruptedMessageId: String?
}
