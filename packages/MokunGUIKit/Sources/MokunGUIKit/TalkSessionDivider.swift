import Foundation

/// "Conversation · N min." above the first message of a talk session. The runtime stamps the
/// messages (`talk.startedAt`); each client only draws one divider per session.
public enum TalkSessionDivider {
    /// What the grouping needs of a message; stamps are epoch seconds or milliseconds.
    public struct Entry {
        public let id: String
        public let startedAt: Double?
        public let createdAt: Double?

        public init(id: String, startedAt: Double?, createdAt: Double?) {
            self.id = id
            self.startedAt = startedAt
            self.createdAt = createdAt
        }
    }

    /// Message id → divider title, for the first stamped message of each session.
    public static func titles(for entries: [Entry]) -> [String: String] {
        var first: [Double: String] = [:]
        var last: [Double: Double] = [:]
        for entry in entries {
            guard let started = entry.startedAt else { continue }
            if first[started] == nil { first[started] = entry.id }
            last[started] = max(last[started] ?? 0, entry.createdAt ?? started)
        }
        var titles: [String: String] = [:]
        for (started, id) in first {
            titles[id] = title(minutes: minutes(startedAt: started, lastAt: last[started] ?? started))
        }
        return titles
    }

    /// Whole minutes the conversation lasted, at least one.
    public static func minutes(startedAt: Double, lastAt: Double) -> Int {
        let seconds = max(0, epochSeconds(lastAt) - epochSeconds(startedAt))
        return max(1, Int((seconds / 60).rounded(.up)))
    }

    public static func title(minutes: Int) -> String {
        String(
            localized: "Conversation · \(minutes) min.", bundle: .module,
            comment: "Divider above the first message of a spoken conversation; the number is minutes")
    }

    /// Epoch stamps arrive in seconds or milliseconds; anything past this is milliseconds.
    private static func epochSeconds(_ stamp: Double) -> Double {
        stamp > 1_000_000_000_000 ? stamp / 1000 : stamp
    }
}
