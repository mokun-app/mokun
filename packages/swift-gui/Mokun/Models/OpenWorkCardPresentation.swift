import Foundation

/// The still-open note of a delivered answer, as the runtime sends it
/// (`openWorkCard` on an assistant message): words already in the UI
/// language, one tone key per item — the client keeps no label table.
struct OpenWorkCardPresentation: Codable, Hashable {
    let heading: String
    let items: [OpenWorkCardItem]
    /// The rest of the list, counted ("…und 2 weitere").
    var more: String? = nil
}

struct OpenWorkCardItem: Codable, Hashable {
    /// `pending` | `in_progress` | `completed` | `cancelled` | `unverified`; an unknown value reads neutral.
    let status: String
    let statusLabel: String
    let text: String
}
