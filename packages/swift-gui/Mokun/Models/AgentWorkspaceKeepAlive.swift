import Foundation

/// Which scheduled code workspaces get a code runtime kept alive, as the runtime plans it
/// (`listScheduledWorkspaces.plan`): the pool is the only limit, the rest are named, not dropped silently.
struct AgentWorkspacePlan: Decodable, Equatable, Sendable {
    /// Workspaces that get a runtime, most recently opened first.
    var keep: [String]
    /// Scheduled workspaces that do not fit the pool.
    var dropped: [String]

    static let empty = AgentWorkspacePlan(keep: [], dropped: [])

    var total: Int { keep.count + dropped.count }

    init(keep: [String], dropped: [String]) {
        self.keep = keep
        self.dropped = dropped
    }

    private enum CodingKeys: String, CodingKey { case keep, dropped }

    /// A workspace is a path string or an object with a `path`.
    private struct Path: Decodable {
        let value: String?
        init(from decoder: Decoder) throws {
            if let text = try? decoder.singleValueContainer().decode(String.self) {
                value = text
            } else {
                value = try? decoder.container(keyedBy: Keys.self).decode(String.self, forKey: .path)
            }
        }
        private enum Keys: String, CodingKey { case path }
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        keep = ((try? c.decode([Path].self, forKey: .keep)) ?? []).compactMap(\.value)
        dropped = ((try? c.decode([Path].self, forKey: .dropped)) ?? []).compactMap(\.value)
    }

    /// The non-blocking note of the Agents page; nil when everything fits.
    var note: String? {
        guard !dropped.isEmpty else { return nil }
        return String(localized: "\(total) code projects with schedules; only \(keep.count) can run in the background.")
    }
}
