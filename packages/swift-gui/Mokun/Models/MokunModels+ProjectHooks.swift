// Models/MokunModels+ProjectHooks.swift
// The hooks of a project by who declares them, with their approval and their switches (runtime `getProjectHooks`).

import Foundation

struct ProjectHooksPayload: Decodable {
    /// `.mokun/hooks.json` and its text, for the JSON editor.
    let path: String
    let json: String
    /// The project's main switch.
    let enabled: Bool
    let sources: [ProjectHookSource]
    /// Declared hooks Mokun has no equivalent for; they never run.
    let skipped: [Skipped]

    struct Skipped: Codable, Equatable {
        let event: String
        /// The matcher, type or field that is not supported; absent when it is the event itself.
        var what: String? = nil

        var name: String { what.map { "\(event) (\($0))" } ?? event }
    }

    private enum CodingKeys: String, CodingKey { case path, json, enabled, sources, skipped }

    init(from decoder: Decoder) throws {
        let container = try decoder.container(keyedBy: CodingKeys.self)
        path = try container.decode(String.self, forKey: .path)
        json = try container.decode(String.self, forKey: .json)
        enabled = try container.decodeIfPresent(Bool.self, forKey: .enabled) ?? true
        sources = try container.decodeIfPresent([ProjectHookSource].self, forKey: .sources) ?? []
        skipped = try container.decodeIfPresent([Skipped].self, forKey: .skipped) ?? []
    }

    /// Names what never runs in Mokun; nil when everything does.
    var skippedNote: String? {
        guard !skipped.isEmpty else { return nil }
        return String(localized: "Not supported, so never run: \(skipped.map(\.name).formatted(.list(type: .and, width: .narrow)))")
    }
}

/// The hooks one file or plugin declares.
struct ProjectHookSource: Decodable, Identifiable, Equatable {
    let id: String
    /// `managed` | `user` | `project` | `claude` | `plugin` | `setup`
    let kind: String
    let path: String
    /// Plugins only.
    let name: String?
    /// `untrusted` | `changed` | `trusted`
    let state: String
    /// What allowing exactly these hooks sends back; nil when nothing waits for the user.
    let hash: String?
    let hooks: [ProjectHook]

    var title: String {
        switch kind {
        case "managed": return String(localized: "From your organization", comment: "Group of hooks")
        case "user": return String(localized: "Yours, in every project", comment: "Group of hooks")
        case "project": return String(localized: "Project")
        case "claude": return PermissionRuleSource.claudeImport.title
        case "setup": return String(localized: "From an imported setup", comment: "Group of hooks")
        default: return name ?? kind
        }
    }

    var runs: Bool { state == "trusted" }
    /// The organization's hooks run whatever the user switches.
    var canSwitch: Bool { kind != "managed" }

    /// Why the hooks do not run; nil when they do.
    var note: String? {
        switch state {
        case "untrusted": return String(localized: "These do not run until you allow them.")
        case "changed": return String(localized: "Changed since you allowed them, so they do not run.")
        default: return nil
        }
    }
}

/// One command, with the moment it runs.
struct ProjectHook: Decodable, Identifiable, Equatable {
    /// Names the hook's switch.
    let id: String
    let event: String
    /// The tools it runs for; nil for all of them, or for an event without tools.
    let matcher: String?
    let command: String
    let on: Bool

    var moment: String { Self.moment(of: event) }

    static func moment(of event: String) -> String { Moment(rawValue: event)?.title ?? event }

    private enum Moment: String, CaseIterable {
        case sessionStart = "SessionStart"
        case userPromptSubmit = "UserPromptSubmit"
        case preToolUse = "PreToolUse"
        case postToolUse = "PostToolUse"
        case postToolUseFailure = "PostToolUseFailure"
        case postToolBatch = "PostToolBatch"
        case preCompact = "PreCompact"
        case notification = "Notification"
        case subagentStop = "SubagentStop"
        case stop = "Stop"
        case sessionEnd = "SessionEnd"

        var title: String {
            switch self {
            case .sessionStart: return String(localized: "When a chat starts")
            case .userPromptSubmit: return String(localized: "With every message you send")
            case .preToolUse: return String(localized: "Before a tool runs")
            case .postToolUse: return String(localized: "After a tool has run")
            case .postToolUseFailure: return String(localized: "After a tool has failed")
            case .postToolBatch: return String(localized: "After several tools have run")
            case .preCompact: return String(localized: "Before a long chat is summarized")
            case .notification: return String(localized: "When Mokun needs you")
            case .subagentStop: return String(localized: "When a sub-agent is finished")
            case .stop: return String(localized: "When an answer is finished")
            case .sessionEnd: return String(localized: "When a chat ends")
            }
        }
    }
}
