import Foundation

// What starts an automation on its own, as the agent routes send and take it.

struct AgentFolderTrigger: Codable, Hashable, Sendable {
    var path: String
    var pattern: String?
    var recursive: Bool?
}

/// What can happen on a pull request that starts a run.
enum AgentPullRequestOccasion: String, CaseIterable, Codable, Hashable, Sendable {
    case opened
    case checkFailed = "check_failed"
    case commented

    var title: String {
        switch self {
        case .opened: return String(localized: "A pull request is opened")
        case .checkFailed: return String(localized: "A check fails")
        case .commented: return String(localized: "Someone comments")
        }
    }
}

struct AgentPullRequestTrigger: Codable, Hashable, Sendable {
    /// In the order of `AgentPullRequestOccasion.allCases`; never empty.
    var on: [AgentPullRequestOccasion]
    /// Only the pull requests of the person signed in to GitHub.
    var mine: Bool?
}

/// A trigger this client cannot edit (a kind or shape a newer runtime adds). It
/// is shown read-only and written back exactly as the runtime sent it.
struct AgentOpaqueTrigger: Hashable, Sendable {
    /// The object as sorted-key JSON text (Hashable and Sendable without `Any`).
    let jsonText: String

    init(jsonText: String) { self.jsonText = jsonText }

    init(object: [String: Any]) {
        let data = (try? JSONSerialization.data(withJSONObject: object, options: [.sortedKeys])) ?? Data("{}".utf8)
        jsonText = String(decoding: data, as: UTF8.self)
    }

    var object: [String: Any] {
        (try? JSONSerialization.jsonObject(with: Data(jsonText.utf8))) as? [String: Any] ?? [:]
    }
}

/// The trigger kinds this client edits; anything else is kept as `.opaque`.
enum AgentTrigger: Hashable, Sendable, Identifiable {
    case schedule(AgentSchedule)
    case folder(AgentFolderTrigger)
    case pullRequest(AgentPullRequestTrigger)
    case opaque(AgentOpaqueTrigger)

    var id: String {
        switch self {
        case .schedule(let s):
            return "schedule|\(s.every.rawValue)|\(s.at)|\(s.hours ?? 0)|\((s.days ?? []).map(\.rawValue).joined(separator: ","))|\(s.cron ?? "")"
        case .folder(let f):
            return "folder|\(f.path)|\(f.pattern ?? "")|\(f.recursive == true)"
        case .pullRequest(let p):
            return "pull_request|\(p.on.map(\.rawValue).joined(separator: ","))|\(p.mine == true)"
        case .opaque(let o):
            return "opaque|\(o.jsonText)"
        }
    }

    /// It fires only while Mokun is running.
    var needsMokunRunning: Bool {
        switch self {
        case .schedule, .folder, .pullRequest: return true
        case .opaque: return false
        }
    }

    /// The form can change this trigger.
    var isEditable: Bool {
        if case .opaque = self { return false }
        return true
    }

    var systemImage: String {
        switch self {
        case .schedule: return "clock"
        case .folder: return "folder"
        case .pullRequest: return "arrow.triangle.pull"
        case .opaque: return "questionmark.circle"
        }
    }

    /// The wire object the writer expects (`kind` plus the kind's fields).
    var json: [String: Any] {
        switch self {
        case .schedule(let s):
            var object: [String: Any] = ["kind": "schedule", "every": s.every.rawValue]
            if s.every != .cron { object["at"] = s.at }
            if s.every == .cron, let cron = s.cron { object["cron"] = cron }
            if s.every == .hour, let hours = s.hours { object["hours"] = hours }
            if s.every == .week, let days = s.days { object["days"] = days.map(\.rawValue) }
            return object
        case .folder(let f):
            var object: [String: Any] = ["kind": "folder", "path": f.path]
            if let pattern = f.pattern, !pattern.isEmpty { object["pattern"] = pattern }
            if f.recursive == true { object["recursive"] = true }
            return object
        case .pullRequest(let p):
            var object: [String: Any] = ["kind": "pull_request", "on": p.on.map(\.rawValue)]
            if p.mine == true { object["mine"] = true }
            return object
        case .opaque(let o):
            return o.object
        }
    }
}

extension AgentTrigger: Decodable {
    private enum CodingKeys: String, CodingKey { case kind }

    init(from decoder: Decoder) throws {
        let kind = try? decoder.container(keyedBy: CodingKeys.self).decode(String.self, forKey: .kind)
        switch kind {
        case "schedule": self = (try? .schedule(AgentSchedule(from: decoder))) ?? Self.keep(decoder)
        case "folder": self = (try? .folder(AgentFolderTrigger(from: decoder))) ?? Self.keep(decoder)
        case "pull_request": self = (try? .pullRequest(AgentPullRequestTrigger(from: decoder))) ?? Self.keep(decoder)
        default: self = Self.keep(decoder)
        }
    }

    /// The trigger as the runtime sent it, for a kind or shape the form does not know.
    private static func keep(_ decoder: Decoder) -> AgentTrigger {
        let raw = (try? AnyCodable(from: decoder).value) as? [String: Any] ?? [:]
        return .opaque(AgentOpaqueTrigger(object: raw))
    }
}
