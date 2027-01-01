// Models/MokunModels+ProjectHooks.swift
// Project hook payload and trust models, split out of MokunModels+Settings.swift.

import Foundation

struct ProjectHooksPayload: Codable {
    let path: String
    let json: String
    /// Runtime consent state — hooks only run once the user saved exactly this file here.
    let trust: ProjectHooksTrust?
    /// Hooks imported read-only from Claude Code settings files, translated to
    /// Mokun tool names. Absent when no import file declares hooks (and on older
    /// runtimes); a malformed block decodes as absent rather than failing the pane.
    let imported: ImportedProjectHooks?

    init(path: String, json: String, trust: ProjectHooksTrust?, imported: ImportedProjectHooks? = nil) {
        self.path = path
        self.json = json
        self.trust = trust
        self.imported = imported
    }

    init(from decoder: Decoder) throws {
        let container = try decoder.container(keyedBy: CodingKeys.self)
        path = try container.decode(String.self, forKey: .path)
        json = try container.decode(String.self, forKey: .json)
        trust = try? container.decodeIfPresent(ProjectHooksTrust.self, forKey: .trust)
        imported = try? container.decodeIfPresent(ImportedProjectHooks.self, forKey: .imported)
    }

    /// Consent note for a loaded config; nil when nothing needs the user.
    var trustNote: String? {
        switch trust?.state {
        case "untrusted":
            return String(localized: "Not approved — these hooks do not run. Review the commands, then Save to approve them.")
        case "changed":
            return String(localized: "Changed since you approved it — hooks are off. Review the commands, then Save to approve.")
        default:
            return nil
        }
    }

    var isTrusted: Bool { trust?.state == "trusted" }
}

struct ProjectHooksTrust: Codable, Equatable {
    /// `inactive` | `untrusted` | `changed` | `trusted`
    let state: String
    /// Hash of the config the user would approve; `trustImportedHooks` echoes it back.
    var hooksHash: String? = nil
}

/// Claude Code hooks shown read-only in Project Hooks. They run only after the
/// user approves exactly this config (`trustImportedHooks` with `trust.hooksHash`).
struct ImportedProjectHooks: Codable, Equatable {
    /// Settings files the hooks came from (e.g. `~/.claude/settings.json`).
    let sources: [String]
    /// The translated config, pretty-printed by the runtime.
    let json: String
    let trust: ProjectHooksTrust?
    /// Declared hooks Mokun has no equivalent for; they do not run after the approval either.
    let skipped: [SkippedHook]

    struct SkippedHook: Codable, Equatable {
        let event: String
        /// The matcher, type or field that is not supported; absent when it is the event itself.
        var what: String? = nil

        var name: String { what.map { "\(event) (\($0))" } ?? event }
    }

    init(sources: [String], json: String, trust: ProjectHooksTrust?, skipped: [SkippedHook] = []) {
        self.sources = sources
        self.json = json
        self.trust = trust
        self.skipped = skipped
    }

    init(from decoder: Decoder) throws {
        let container = try decoder.container(keyedBy: CodingKeys.self)
        sources = (try? container.decodeIfPresent([String].self, forKey: .sources)) ?? []
        json = (try? container.decodeIfPresent(String.self, forKey: .json)) ?? ""
        trust = try? container.decodeIfPresent(ProjectHooksTrust.self, forKey: .trust)
        skipped = (try? container.decodeIfPresent([SkippedHook].self, forKey: .skipped)) ?? []
    }

    /// Names what never runs in Mokun; nil when everything does.
    var skippedNote: String? {
        guard !skipped.isEmpty else { return nil }
        return String(localized: "Not supported, so never run: \(skipped.map(\.name).formatted(.list(type: .and, width: .narrow)))")
    }

    var isTrusted: Bool { trust?.state == "trusted" }

    /// Approval is offered only for a config the user has not approved as shown.
    var needsApproval: Bool {
        guard let state = trust?.state, trust?.hooksHash?.isEmpty == false else { return false }
        return state == "untrusted" || state == "changed"
    }

    /// Consent note in the Project Hooks wording; nil when nothing needs the user.
    var trustNote: String? {
        switch trust?.state {
        case "untrusted":
            return String(localized: "Not approved — these imported hooks do not run. Review the commands, then approve them.")
        case "changed":
            return String(localized: "Some are new or changed since you approved them. Those do not run until you approve.")
        default:
            return nil
        }
    }
}


/// One command of a hooks file, with the moment it runs.
struct ProjectHookEntry: Equatable, Identifiable {
    let id: Int
    let event: String
    let command: String

    /// The commands of a hooks file in the order the agent's work reaches them; none for a file switched off or
    /// one that does not parse.
    static func entries(json: String) -> [ProjectHookEntry] {
        guard let config = try? JSONSerialization.jsonObject(with: Data(json.utf8)) as? [String: Any],
              config["enabled"] as? Bool != false,
              let events = config["hooks"] as? [String: Any] else { return [] }
        let order = Moment.allCases.map(\.rawValue)
        let names = events.keys.sorted { (order.firstIndex(of: $0) ?? order.count, $0) < (order.firstIndex(of: $1) ?? order.count, $1) }
        let commands = names.flatMap { event in
            (events[event] as? [[String: Any]] ?? [])
                .flatMap { $0["hooks"] as? [[String: Any]] ?? [] }
                .compactMap { ($0["command"] as? String).map { (event, $0) } }
        }
        return commands.enumerated().map { ProjectHookEntry(id: $0.offset, event: $0.element.0, command: $0.element.1) }
    }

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
