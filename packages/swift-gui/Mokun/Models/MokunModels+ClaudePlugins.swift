// Claude Code plugins and their marketplaces, as the runtime describes them.

import Foundation

enum ClaudePluginKind: String, Decodable, CaseIterable, Sendable {
    case skill, command, agent, mcp, hook

    /// The heading of a row that lists all of a kind.
    var title: String {
        switch self {
        case .skill: return String(localized: "Skills")
        case .command: return String(localized: "Commands")
        case .agent: return String(localized: "Sub-agents")
        case .mcp: return String(localized: "MCP servers")
        case .hook: return String(localized: "Hooks")
        }
    }
}

/// One part of a plugin; of a kind this app version does not know, `kind` is nil.
struct ClaudePluginComponent: Decodable, Hashable, Sendable {
    let kind: ClaudePluginKind?
    let name: String

    enum CodingKeys: CodingKey { case kind, name }

    init(kind: ClaudePluginKind?, name: String) {
        self.kind = kind
        self.name = name
    }

    init(from decoder: Decoder) throws {
        let container = try decoder.container(keyedBy: CodingKeys.self)
        kind = ClaudePluginKind(rawValue: try container.decode(String.self, forKey: .kind))
        name = try container.decode(String.self, forKey: .name)
    }
}

struct ClaudePluginHook: Decodable, Hashable, Sendable {
    let event: String
    let command: String

    var moment: String { ProjectHookEntry.moment(of: event) }
}

struct ClaudePluginWarning: Decodable, Hashable, Sendable {
    let code: String
    /// The file or MCP server it is about.
    var subject: String?
}

struct ClaudePluginSource: Decodable, Hashable, Sendable {
    let url: String
    let owner: String
    let repo: String
    let ref: String
    let dir: String
    let commit: String?
    var marketplace: String?
    var plugin: String?

    /// `owner/repo`, with the folder when the plugin is not at the top.
    var place: String { dir.isEmpty ? "\(owner)/\(repo)" : "\(owner)/\(repo)/\(dir)" }

    var request: ClaudePluginRequest { ClaudePluginRequest(url: url, marketplace: marketplace, plugin: plugin) }
}

/// Which plugin: an address, or an entry of a marketplace.
struct ClaudePluginRequest: Hashable, Sendable {
    let url: String
    var marketplace: String?
    var plugin: String?

    var params: [String: Any] {
        var params: [String: Any] = ["url": url]
        if let marketplace, let plugin {
            params["marketplace"] = marketplace
            params["plugin"] = plugin
        }
        return params
    }
}

struct ClaudePluginChanges: Decodable, Hashable, Sendable {
    let added: [ClaudePluginComponent]
    let changed: [ClaudePluginComponent]
    let removed: [ClaudePluginComponent]
    let hooksChanged: Bool
}

struct ClaudePluginPreview: Decodable, Sendable {
    struct Existing: Decodable, Sendable {
        var version: String?
        let sameSource: Bool
        let unchanged: Bool
        let hooksAllowed: Bool
        var changes: ClaudePluginChanges?
    }

    let name: String
    var description: String?
    var version: String?
    let source: ClaudePluginSource
    let digest: String
    let components: [ClaudePluginComponent]
    let hooks: [ClaudePluginHook]
    let warnings: [ClaudePluginWarning]
    var existing: Existing?

    /// An installed version this one would replace.
    var updates: Existing? { existing.flatMap { $0.sameSource && !$0.unchanged ? $0 : nil } }

    /// Hooks the user allowed stay allowed while neither they nor what they run changed.
    var keepsHooksAllowed: Bool { updates.map { $0.hooksAllowed && $0.changes?.hooksChanged == false } ?? false }

    func names(_ kind: ClaudePluginKind) -> [String] { components.filter { $0.kind == kind }.map(\.name) }

    /// Files with commands the runtime's check pointed at, each once.
    var filesToReview: [String] { subjects("dangerous_pattern") }
    var serversToSignIn: [String] { subjects("mcp_needs_sign_in") }

    private func subjects(_ code: String) -> [String] {
        var seen: Set<String> = []
        return warnings.filter { $0.code == code }.compactMap(\.subject).filter { seen.insert($0).inserted }
    }

    private func warns(_ code: String) -> Bool { warnings.contains { $0.code == code } }

    /// Why it cannot be installed; nil when it can.
    var obstacle: String? {
        if existing?.sameSource == false { return String(localized: "A plugin of this name is installed from another address. Uninstall it first.") }
        if warns("symlink_escape") { return String(localized: "This plugin links to files outside its own folder, so Mokun does not install it.") }
        if !components.contains(where: { $0.kind != nil }) { return String(localized: "Nothing in this plugin works in Mokun.") }
        return nil
    }

    var isShadowed: Bool { warns("shadowed_by_claude_code") }
}

/// A plugin a marketplace or an address offers.
struct ClaudePluginOffer: Decodable, Hashable, Sendable {
    let name: String
    var displayName: String?
    var description: String?
    var category: String?
    /// Absent when it is not on GitHub: only Claude Code can install it.
    var url: String?

    var title: String { displayName ?? name }

    /// Every word of `query` appears somewhere in what the row says.
    func matches(_ query: String) -> Bool {
        let text = [name, displayName, category, description].compactMap { $0 }.joined(separator: "\n")
        return query.split(whereSeparator: \.isWhitespace).allSatisfy { text.localizedStandardContains($0) }
    }
}

/// The plugins of one address, to pick from.
struct ClaudePluginChoice: Decodable, Sendable {
    let repo: String
    let url: String
    /// Set when the address is a marketplace.
    var marketplace: String?
    let plugins: [ClaudePluginOffer]
}

enum ClaudePluginAnswer: Sendable {
    case preview(ClaudePluginPreview)
    case choice(ClaudePluginChoice)
}

struct ClaudeMarketplace: Decodable, Identifiable, Sendable {
    let name: String
    /// `claude-code` or `mokun`: who added it, and so who can remove it.
    let origin: String
    var repo: String?
    let plugins: [ClaudePluginOffer]
    var id: String { name }
    var isOwn: Bool { origin == "mokun" }
}

struct ClaudeMarketplaceList: Decodable, Sendable {
    struct Suggestion: Decodable, Sendable, Hashable { let name: String; let owner: String; let url: String }
    let marketplaces: [ClaudeMarketplace]
    var suggested: [Suggestion] = []
}

struct MokunPlugin: Decodable, Identifiable, Hashable, Sendable {
    let name: String
    var version: String?
    let source: ClaudePluginSource
    /// False while Claude Code's own copy is used.
    let active: Bool
    let hasHooks: Bool
    var hooksAllowed: Bool?
    var id: String { name }
    /// Its hooks run only once the user allows them.
    var hooksWait: Bool { active && hasHooks && hooksAllowed != true }
}

/// A plugin Claude Code installed; it works in Mokun and is managed there.
struct ClaudeCodePlugin: Decodable, Hashable, Sendable {
    let name: String
    let marketplace: String
    var version: String?
}

struct InstalledClaudePlugins: Decodable, Sendable {
    let plugins: [MokunPlugin]
    let claudeCode: [ClaudeCodePlugin]
}

struct ClaudePluginUpdates: Decodable, Sendable {
    struct Update: Decodable, Sendable { let name: String; var version: String? }
    struct Failure: Decodable, Sendable { let name: String }
    let updates: [Update]
    let failed: [Failure]
    /// Default marketplaces the check put on the list.
    var newMarketplaces: [String]?
}
