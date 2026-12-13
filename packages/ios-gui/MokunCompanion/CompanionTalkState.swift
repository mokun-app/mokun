import MokunGUIKit
import Foundation

/// The runtime's talk-mode state of one chat (`talk` in the snapshot and in `statePatch`; absent or
/// `null` while talk mode is off). The being and the captions render it; the phone changes it only
/// through the talk calls (`CompanionAPI+Speech`).
struct CompanionTalkState: Codable, Equatable, Sendable {
    let active: Bool
    /// `listening`, `thinking`, `speaking` or `interrupted`.
    let phase: String
    /// BCP-47 tag of the latest user turn; the reply is spoken in it.
    let locale: String
    /// `audio` (the Mac synthesizes) or `text` (this phone does).
    let output: String
    let streamId: String
    /// When the session began (ms since 1970); its messages carry the same `talk.startedAt`.
    let startedAt: Double?
    /// The latest user turn as the Mac heard it (the live caption).
    let lastUserText: String?
    /// The running tool step's title while the answer is silent.
    let status: String?
    /// The running step's icon family (`PresentationIcon` raw value).
    let statusIcon: String?
    /// The assistant message a barge-in cut short or dropped.
    let interruptedMessageId: String?

    /// The being's phase; a phase this build does not know reads as listening.
    var beingPhase: TalkBeingPhase {
        switch phase {
        case "thinking": .thinking
        case "speaking": .speaking
        case "interrupted": .interrupted
        default: .listening
        }
    }
}
