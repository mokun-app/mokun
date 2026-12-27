// What the permission editor shows: the runtime's `describeAgentGrants.sections`, decoded
// tolerantly. The rule grammar lives in the runtime; this file only reads the answer and
// words the usage line.
import Foundation

enum AgentFolderLevel: String, Decodable, Hashable, Sendable {
    case read, readWrite, delete

    init(from decoder: Decoder) throws {
        let raw = try? decoder.singleValueContainer().decode(String.self)
        // A level this build does not know shows as the widest one: the safe misreading.
        self = raw.flatMap(Self.init(rawValue:)) ?? .delete
    }
}

enum AgentWebKind: String, Hashable, Sendable {
    case fetch, browser
}

/// When a run last used the rules of one row, for the line under it.
enum AgentGrantUsage {
    enum Status: Equatable {
        case neverUsed
        case used(Date)
        /// The runtime's verdict: no run used it for a long time ("Not used in 30 days — remove?").
        case unused
    }

    static func status(unused: Bool, lastUsedAt: Date?) -> Status {
        if unused { return .unused }
        return lastUsedAt.map(Status.used) ?? .neverUsed
    }

    /// The newest use among the rules of one row (epoch milliseconds in the ledger).
    static func lastUsed(of rules: [String], in usage: [String: Double]) -> Date? {
        rules.compactMap { usage[$0] }.max().map { Date(timeIntervalSince1970: $0 / 1000) }
    }
}

/// The change the runtime sent to give a row back, handed to `editAgentGrants` as it came.
struct AgentGrantRestore: Decodable, Hashable, Sendable {
    private let wire: Data

    init(from decoder: Decoder) throws {
        let value = try AnyCodable(from: decoder).value
        guard value is [String: Any] else {
            throw DecodingError.dataCorrupted(.init(codingPath: decoder.codingPath, debugDescription: "A restore change is an object"))
        }
        wire = try JSONSerialization.data(withJSONObject: value, options: [.sortedKeys])
    }

    var json: [String: Any] { (try? JSONSerialization.jsonObject(with: wire)) as? [String: Any] ?? [:] }
}

/// The runtime's comparison of the grants with the saved agent's, by row id.
struct AgentGrantChanges: Decodable, Sendable {
    var added: Set<String>
    var changed: Set<String>
    /// The saved rows that are gone.
    var removed: AgentGrantSections
}

/// A row of the editor with the rules it stands for.
struct AgentGrantRow: Hashable, Identifiable, Sendable {
    var id: String
    var rules: [String]
    var unused = false
    var lastUsedAt: Date?

    var usage: AgentGrantUsage.Status { AgentGrantUsage.status(unused: unused, lastUsedAt: lastUsedAt) }
}

/// Web search, a website, a command or a rule the editor lists as a chip.
struct AgentGrantEntry: Hashable, Identifiable, Sendable {
    /// The row's identity, the same for the same subject in any list of grants.
    var id: String
    /// The domain, command or rule; nil for web search and for "any website".
    var text: String?
    var label: String
    var rules: [String]
    var unused: Bool
    var restore: AgentGrantRestore
    /// A command row whose rule covers more than the command spelled (`*` stands for anything).
    var pattern = false
}

struct AgentGrantSections: Decodable, Sendable {
    struct Tool: Hashable, Identifiable, Sendable {
        var name: String
        var label: String
        var allowed: Bool
        /// What the server says about the tool; nil when it said nothing. A claim, it never decides what is allowed.
        var hint: AgentToolHint?

        var id: String { name }
    }

    struct Connection: Hashable, Identifiable, Sendable {
        var rowId: String
        var restore: AgentGrantRestore
        var server: String
        var label: String
        /// False: configured but not listing tools now (offer "Connect").
        var connected: Bool
        /// The server-wide rule holds: every tool, also ones added later.
        var allTools: Bool
        var tools: [Tool]
        var rules: [String]
        var unused: Bool

        var id: String { server }
        /// The agent holds a rule for this connection, so it is a chip, not an offer.
        var isGranted: Bool { !rules.isEmpty }
        var allowedCount: Int { tools.filter(\.allowed).count }
    }

    struct Folder: Hashable, Identifiable, Sendable {
        var rowId: String
        var restore: AgentGrantRestore
        var path: String
        var label: String
        var level: AgentFolderLevel
        var rules: [String]
        var unused: Bool

        var id: String { path }
    }

    var connections: [Connection] = []
    var folders: [Folder] = []
    var search: AgentGrantEntry?
    var fetch: [AgentGrantEntry] = []
    var browser: [AgentGrantEntry] = []
    var commands: [AgentGrantEntry] = []
    var other: [AgentGrantEntry] = []

    init() {}

    private enum CodingKeys: String, CodingKey { case connections, folders, web, commands, other }
    private enum WebKeys: String, CodingKey { case search, sites }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        connections = c.decodeLossy(Connection.self, forKey: .connections)
        folders = c.decodeLossy(Folder.self, forKey: .folders)
        if let w = try? c.nestedContainer(keyedBy: WebKeys.self, forKey: .web) {
            search = (try? w.decodeIfPresent(EntryWire.self, forKey: .search))?.entry
            let sites = w.decodeLossy(EntryWire.self, forKey: .sites)
            fetch = sites.filter { $0.mode == .fetch }.map(\.entry)
            browser = sites.filter { $0.mode == .browser }.map(\.entry)
        }
        commands = c.decodeLossy(EntryWire.self, forKey: .commands).map(\.entry)
        other = c.decodeLossy(EntryWire.self, forKey: .other).map(\.entry)
    }

    /// One row without tools or a level: its subject is the host, command or rule, whichever it has.
    private struct EntryWire: Decodable {
        var entry: AgentGrantEntry
        var mode: AgentWebKind?

        init(from decoder: Decoder) throws {
            let c = try decoder.container(keyedBy: Keys.self)
            let text = [Keys.host, .command, .rule].lazy
                .compactMap { (try? c.decodeIfPresent(String.self, forKey: $0)) ?? nil }.first
            mode = ((try? c.decodeIfPresent(String.self, forKey: .mode)) ?? nil).flatMap(AgentWebKind.init(rawValue:))
            entry = AgentGrantEntry(
                id: try c.decode(String.self, forKey: .rowId),
                text: text,
                label: ((try? c.decodeIfPresent(String.self, forKey: .label)) ?? nil) ?? text ?? "",
                rules: (try? c.decodeIfPresent([String].self, forKey: .rules)) ?? [],
                unused: (try? c.decodeIfPresent(Bool.self, forKey: .unused)) ?? false,
                restore: try c.decode(AgentGrantRestore.self, forKey: .restore),
                pattern: (try? c.decodeIfPresent(Bool.self, forKey: .pattern)) ?? false
            )
        }

        private enum Keys: String, CodingKey { case rowId, restore, host, mode, command, rule, rules, label, unused, pattern }
    }
}

extension AgentGrantSections.Tool: Decodable {
    private enum CodingKeys: String, CodingKey { case name, label, allowed, hint }
    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        name = try c.decode(String.self, forKey: .name)
        label = (try? c.decodeIfPresent(String.self, forKey: .label)) ?? name
        allowed = (try? c.decodeIfPresent(Bool.self, forKey: .allowed)) ?? false
        hint = try? c.decodeIfPresent(AgentToolHint.self, forKey: .hint)
    }
}

extension AgentGrantSections.Connection: Decodable {
    private enum CodingKeys: String, CodingKey { case rowId, restore, server, label, connected, allTools, tools, rules, unused }
    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        rowId = try c.decode(String.self, forKey: .rowId)
        restore = try c.decode(AgentGrantRestore.self, forKey: .restore)
        server = try c.decode(String.self, forKey: .server)
        label = (try? c.decodeIfPresent(String.self, forKey: .label)) ?? server
        connected = (try? c.decodeIfPresent(Bool.self, forKey: .connected)) ?? false
        allTools = (try? c.decodeIfPresent(Bool.self, forKey: .allTools)) ?? false
        tools = c.decodeLossy(AgentGrantSections.Tool.self, forKey: .tools)
        rules = (try? c.decodeIfPresent([String].self, forKey: .rules)) ?? []
        unused = (try? c.decodeIfPresent(Bool.self, forKey: .unused)) ?? false
    }
}

extension AgentGrantSections.Folder: Decodable {
    private enum CodingKeys: String, CodingKey { case rowId, restore, path, label, level, rules, unused }
    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        rowId = try c.decode(String.self, forKey: .rowId)
        restore = try c.decode(AgentGrantRestore.self, forKey: .restore)
        path = try c.decode(String.self, forKey: .path)
        label = (try? c.decodeIfPresent(String.self, forKey: .label)) ?? path
        level = (try? c.decodeIfPresent(AgentFolderLevel.self, forKey: .level)) ?? .read
        rules = (try? c.decodeIfPresent([String].self, forKey: .rules)) ?? []
        unused = (try? c.decodeIfPresent(Bool.self, forKey: .unused)) ?? false
    }
}

/// One change the editor asks the runtime to apply to the grants (`editAgentGrants.change`).
enum AgentGrantChange {
    case tool(server: String, tool: String, allowed: Bool)
    /// The server-wide rule: every tool of the server, also ones added later.
    case serverWide(server: String, on: Bool)
    case removeServer(server: String)
    /// A nil level removes the folder.
    case folder(path: String, level: AgentFolderLevel?)
    case webSearch(Bool)
    /// A nil `text` is "any website".
    case domain(kind: AgentWebKind, text: String?, on: Bool)
    /// One command, meant literally: a `*` in it stands for itself.
    case command(text: String, on: Bool)
    /// A command rule whose `*` and `:*` are placeholders.
    case commandPattern(text: String, on: Bool)
    case removeRule(String)
    case addRules([String])
    /// A change the runtime named itself, sent back as it came.
    case runtime(AgentGrantRestore)

    /// What a group's inline entry adds: a site (read unless the user chose the browser) or a command; other groups have no entry.
    static func entry(in group: AgentGrantGroup, web kind: AgentWebKind = .fetch, placeholder: Bool = false, text: String) -> AgentGrantChange? {
        switch group {
        case .web: return .domain(kind: kind, text: text, on: true)
        case .commands: return placeholder ? .commandPattern(text: text, on: true) : .command(text: text, on: true)
        case .connections, .files: return nil
        }
    }

    var json: [String: Any] {
        switch self {
        case .tool(let server, let tool, let allowed): return ["kind": "tool", "server": server, "tool": tool, "allowed": allowed]
        case .serverWide(let server, let on): return ["kind": "serverWide", "server": server, "on": on]
        case .removeServer(let server): return ["kind": "removeServer", "server": server]
        case .folder(let path, let level):
            let wire: [String: Any] = ["kind": "folder", "path": path, "level": level?.rawValue ?? NSNull()]
            return wire
        case .webSearch(let on): return ["kind": "webSearch", "on": on]
        case .domain(let kind, let text, let on):
            var json: [String: Any] = ["kind": "domain", "mode": kind.rawValue, "add": on]
            if let text { json["host"] = text }
            return json
        case .command(let text, let on): return ["kind": "command", "text": text, "add": on]
        case .commandPattern(let text, let on): return ["kind": "commandPattern", "text": text, "add": on]
        case .removeRule(let rule): return ["kind": "removeRule", "rule": rule]
        case .addRules(let rules): return ["kind": "addRules", "rules": rules]
        case .runtime(let change): return change.json
        }
    }
}

/// `editAgentGrants` result.
struct AgentGrantEditResult: Decodable, Sendable {
    var success: Bool
    var grants: [String]

    init(success: Bool, grants: [String] = []) {
        self.success = success
        self.grants = grants
    }

    private enum CodingKeys: String, CodingKey { case success, grants }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        success = (try? c.decodeIfPresent(Bool.self, forKey: .success)) ?? false
        grants = (try? c.decodeIfPresent([String].self, forKey: .grants)) ?? []
    }
}
