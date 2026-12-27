// The permission editor's rules as chips, marked as the runtime compared them with the saved agent.
// "Removed" is never stored: the draft the editor hands its parent stays the plain rule list.
import Foundation

/// The four groups of the permission editor; "other" rules sit with the commands.
enum AgentGrantGroup: String, CaseIterable, Sendable {
    case connections, files, web, commands

    /// The runtime's `section` of a rule (`connections`, `files`, `web`, `commands` or `other`).
    init(section: String) {
        self = Self(rawValue: section) ?? .commands
    }
}

/// One granted rule of the editor, as the chip that shows it.
struct AgentGrantItem: Identifiable {
    enum Kind: Hashable {
        case connection(server: String)
        case folder(path: String)
        case search
        /// A nil host is "any website".
        case fetch(host: String?)
        case browser(host: String?)
        case command(text: String)
        case other(id: String)
    }

    /// What a folder chip's switch shows.
    enum Access: Hashable {
        case read, readWrite, delete
    }

    /// What a connection chip reaches: the server-wide rule, or that many tools by name.
    enum ToolScope: Hashable {
        case all
        case tools(Int)
    }

    enum Status: Equatable {
        case unchanged, added, edited, removed
    }

    /// The runtime's row id.
    var id: String
    var kind: Kind
    var label: String
    /// Nil: the rule has no access to switch.
    var access: Access?
    /// Set on a connection chip.
    var toolScope: ToolScope?
    var rules: [String]
    var unused: Bool
    /// False: a connection that is granted but not listing tools now.
    var connected = true
    /// Set on a command chip that allows more than the command spelled.
    var pattern = false
    var status = Status.unchanged
    /// The runtime's change that gives the row back (for a removed chip's Undo).
    var restore: AgentGrantChange
    var removal: [AgentGrantChange]

    var group: AgentGrantGroup {
        switch kind {
        case .connection: return .connections
        case .folder: return .files
        case .search, .fetch, .browser: return .web
        case .command, .other: return .commands
        }
    }

    /// The change that moves this chip's rule to `access`; nil for a rule without a switch.
    func setting(_ access: Access) -> AgentGrantChange? {
        guard case .folder(let path) = kind else { return nil }
        let level: AgentFolderLevel = access == .delete ? .delete : access == .readWrite ? .readWrite : .read
        return .folder(path: path, level: level)
    }

}

/// A rule the editor offers (a suggestion, a dry run's need, a connection not yet allowed), shown as a dashed chip in its group.
struct AgentGrantOffer: Identifiable {
    enum Dismissal {
        case suggestion(AgentGrantSuggestion)
    }

    var id: String
    var group: AgentGrantGroup
    var label: String
    var hint: String?
    /// Nil for a connection: a click opens its tool list and grants nothing.
    var change: AgentGrantChange?
    /// The rules a proposal or suggestion stands for, to forget once taken.
    var rules: [String] = []
    var dismissal: Dismissal?
    /// The chip this offer would grant; while that one is removed, the offer waits for its Undo instead of repeating it.
    var chipKind: AgentGrantItem.Kind?
    /// A connection: the offer opens its tool list for choosing instead of granting.
    var listsToolsOf: String?
}

/// The rules of the editor with their change marks, and the counts of the bar under it.
struct AgentGrantDiff {
    private(set) var items: [AgentGrantItem]

    init(items: [AgentGrantItem] = []) {
        self.items = items
    }

    var added: Int { items.filter { $0.status == .added }.count }
    var removed: Int { items.filter { $0.status == .removed }.count }
    var changed: Int { items.filter { $0.status == .edited }.count }
    var isEmpty: Bool { added + removed + changed == 0 }
    /// Rules the agent holds now, removed ones not counted.
    var allowedCount: Int { items.count - removed }
    /// The header counts what is allowed; at zero the empty row says it already.
    var showsAllowedCount: Bool { allowedCount > 0 }

    /// The rules of one group: the rules the draft holds, then the ones it dropped.
    func items(in group: AgentGrantGroup) -> [AgentGrantItem] {
        items.filter { $0.group == group }
    }

    /// `changes` is nil for an agent that was never saved: nothing is new or removed then.
    static func make(draft: AgentGrantSections, changes: AgentGrantChanges?) -> AgentGrantDiff {
        let now = items(of: draft)
        guard let changes else { return AgentGrantDiff(items: now) }
        let marked = now.map { chip -> AgentGrantItem in
            var chip = chip
            if changes.added.contains(chip.id) { chip.status = .added }
            if changes.changed.contains(chip.id) { chip.status = .edited }
            return chip
        }
        let gone = items(of: changes.removed).map { chip -> AgentGrantItem in
            var chip = chip
            chip.status = .removed
            return chip
        }
        return AgentGrantDiff(items: marked + gone)
    }

    private static func items(of sections: AgentGrantSections) -> [AgentGrantItem] {
        var items: [AgentGrantItem] = []
        for connection in sections.connections where connection.isGranted {
            items.append(AgentGrantItem(
                id: connection.rowId,
                kind: .connection(server: connection.server),
                label: connection.label,
                toolScope: connection.allTools ? .all : .tools(connection.allowedCount),
                rules: connection.rules,
                unused: connection.unused,
                connected: connection.connected,
                restore: .runtime(connection.restore),
                removal: [.removeServer(server: connection.server)]
            ))
        }
        for folder in sections.folders {
            items.append(AgentGrantItem(
                id: folder.rowId,
                kind: .folder(path: folder.path),
                label: folder.label,
                access: folder.level.access,
                rules: folder.rules,
                unused: folder.unused,
                restore: .runtime(folder.restore),
                removal: [.folder(path: folder.path, level: nil)]
            ))
        }
        if let search = sections.search {
            items.append(chip(search, kind: .search, label: String(localized: "Web search"), removal: [.webSearch(false)]))
        }
        for entry in sections.fetch {
            items.append(chip(entry, kind: .fetch(host: entry.text), label: entry.text ?? String(localized: "All websites")))
        }
        for entry in sections.browser {
            items.append(chip(entry, kind: .browser(host: entry.text), label: entry.text ?? String(localized: "All websites")))
        }
        for entry in sections.commands {
            items.append(chip(entry, kind: .command(text: entry.text ?? ""), label: entry.text ?? ""))
        }
        for entry in sections.other {
            items.append(chip(entry, kind: .other(id: entry.id), label: entry.label))
        }
        return items
    }

    /// A chip without tools or a level: removing it removes its rules, unless the caller names another change.
    private static func chip(_ entry: AgentGrantEntry, kind: AgentGrantItem.Kind, label: String, removal: [AgentGrantChange]? = nil) -> AgentGrantItem {
        AgentGrantItem(
            id: entry.id,
            kind: kind,
            label: label,
            rules: entry.rules,
            unused: entry.unused,
            pattern: entry.pattern,
            restore: .runtime(entry.restore),
            removal: removal ?? entry.rules.map(AgentGrantChange.removeRule)
        )
    }
}

private extension AgentFolderLevel {
    var access: AgentGrantItem.Access {
        switch self {
        case .read: return .read
        case .readWrite: return .readWrite
        case .delete: return .delete
        }
    }
}
