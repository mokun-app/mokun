import Foundation

/// The `clientMessageId` of a send whose outcome the client never learned (deadline, dropped
/// connection). The runtime admits an id once, so a manual resend of the same text reuses it
/// instead of minting a second message.
struct UnknownSendLedger {
    private struct Entry {
        let text: String
        let id: String
    }

    private var entries: [String: Entry] = [:]

    /// The id to send `text` under in `session`: the earlier unknown attempt's, else a fresh one.
    func id(for text: String, session: String) -> String {
        if let entry = entries[session], entry.text == text { return entry.id }
        return UUID().uuidString
    }

    mutating func remember(id: String, text: String, session: String) {
        entries[session] = Entry(text: text, id: id)
    }

    /// The runtime answered, so the id is settled either way.
    mutating func settle(session: String) {
        entries[session] = nil
    }
}
