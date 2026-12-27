// The permission editor's rules as chips, marked against the saved agent. "Removed" is never stored:
// a rule is removed when the saved grants hold it and the draft grants do not, so the draft the
// editor hands its parent stays the plain rule list.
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
    /// Puts the rule back as the saved agent held it (for a removed chip's Undo).
    var restore: AgentGrantChange
    var removal: [AgentGrantChange]

    var id: String {
        switch kind {
        case .connection(let server): return "connection|\(server)"
        case .folder(let path): return "folder|\(path)"
        case .search: return "search"
        case .fetch(let host): return "fetch|\(host ?? "any")"
        case .browser(let host): return "browser|\(host ?? "any")"
        case .command(let text): return "command|\(text)"
        case .other(let id): return "other|\(id)"
        }
    }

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

    /// Whether the saved chip and this one differ in what the agent may do with the rule.
    fileprivate func differs(from saved: AgentGrantItem) -> Bool {
        switch kind {
        case .connection: return Set(rules) != Set(saved.rules)
        case .folder: return access != saved.access
        case .command: return pattern != saved.pattern
        default: return false
        }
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
    /// The chip a removed rule left; the offer waits for its Undo instead of repeating it.
    var chipID: String?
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

    /// `saved` is nil for an agent that was never saved: nothing is new or removed then.
    static func make(
        saved: AgentGrantSections?,
        draft: AgentGrantSections,
        otherLabel: (AgentGrantEntry) -> String
    ) -> AgentGrantDiff {
        let now = items(of: draft, otherLabel: otherLabel)
        guard let saved else { return AgentGrantDiff(items: now) }
        let before = items(of: saved, otherLabel: otherLabel)
        let beforeByID = Dictionary(before.map { ($0.id, $0) }, uniquingKeysWith: { first, _ in first })
        let marked = now.map { chip -> AgentGrantItem in
            var chip = chip
            guard let old = beforeByID[chip.id] else {
                chip.status = .added
                return chip
            }
            if chip.differs(from: old) { chip.status = .edited }
            return chip
        }
        let nowIDs = Set(now.map(\.id))
        let gone = before.filter { !nowIDs.contains($0.id) }.map { chip -> AgentGrantItem in
            var chip = chip
            chip.status = .removed
            return chip
        }
        return AgentGrantDiff(items: marked + gone)
    }

    private static func items(of sections: AgentGrantSections, otherLabel: (AgentGrantEntry) -> String) -> [AgentGrantItem] {
        var items: [AgentGrantItem] = []
        for connection in sections.connections where connection.isGranted {
            items.append(AgentGrantItem(
                kind: .connection(server: connection.server),
                label: connection.label,
                toolScope: connection.allTools ? .all : .tools(connection.allowedCount),
                rules: connection.rules,
                unused: connection.unused,
                connected: connection.connected,
                restore: .addRules(connection.rules),
                removal: [.removeServer(server: connection.server)]
            ))
        }
        for folder in sections.folders {
            items.append(AgentGrantItem(
                kind: .folder(path: folder.path),
                label: folder.label,
                access: folder.level.access,
                rules: folder.rules,
                unused: folder.unused,
                restore: .folder(path: folder.path, level: folder.level),
                removal: [.folder(path: folder.path, level: nil)]
            ))
        }
        if sections.searchOn {
            items.append(AgentGrantItem(
                kind: .search,
                label: String(localized: "Web search"),
                rules: [],
                unused: sections.searchUnused,
                restore: .webSearch(true),
                removal: [.webSearch(false)]
            ))
        }
        for (kind, entries) in [(AgentWebKind.fetch, sections.fetch), (.browser, sections.browser)] {
            for entry in entries {
                let label = entry.text == nil ? String(localized: "All websites") : entry.label
                items.append(entryChip(entry, kind: kind == .fetch ? .fetch(host: entry.text) : .browser(host: entry.text), web: kind, label: label))
            }
        }
        for entry in sections.commands {
            items.append(entryChip(entry, kind: .command(text: entry.text ?? ""), web: nil, label: entry.text ?? ""))
        }
        for entry in sections.other {
            items.append(entryChip(entry, kind: .other(id: entry.id), web: nil, label: otherLabel(entry)))
        }
        return items
    }

    /// A website, command or other rule: removed by its rules when the runtime sent them, else by its text.
    private static func entryChip(_ entry: AgentGrantEntry, kind: AgentGrantItem.Kind, web: AgentWebKind?, label: String) -> AgentGrantItem {
        let byText: AgentGrantChange
        let back: AgentGrantChange
        if let web {
            byText = .domain(kind: web, text: entry.text, on: false)
            back = .domain(kind: web, text: entry.text, on: true)
        } else {
            byText = .command(text: entry.text ?? "", on: false)
            back = entry.pattern ? .commandPattern(text: entry.text ?? "", on: true) : .command(text: entry.text ?? "", on: true)
        }
        return AgentGrantItem(
            kind: kind,
            label: label,
            rules: entry.rules,
            unused: entry.unused,
            pattern: entry.pattern,
            restore: entry.rules.isEmpty ? back : .addRules(entry.rules),
            removal: entry.rules.isEmpty ? [byText] : entry.rules.map(AgentGrantChange.removeRule)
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
