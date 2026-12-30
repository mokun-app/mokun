import SwiftUI

/// Where a palette opening searches; the raw value is the runtime's `scope`.
enum GlobalSearchScope: String, CaseIterable, Hashable, Sendable {
    case all
    case workspace
    case archived

    /// The scopes a palette offers, in chip order: the workspace chip needs a served workspace, and the
    /// runtime's `inventory` (what exists) narrows the rest; unknown offers everything. Never empty.
    static func available(hasWorkspace: Bool, inventory: GlobalSearchInventory? = nil) -> [GlobalSearchScope] {
        let own = hasWorkspace ? allCases : [.all, .archived]
        guard let inventory else { return own }
        let offered = own.filter { inventory.scopes.contains($0) }
        return offered.isEmpty ? own : offered
    }

    /// A scope that is not offered falls back to the first one that is.
    static func shown(_ scope: GlobalSearchScope, in offered: [GlobalSearchScope]) -> GlobalSearchScope {
        offered.contains(scope) ? scope : offered.first ?? .all
    }

    /// A single scope is no choice: the control only shows from two.
    static func showsControl(_ offered: [GlobalSearchScope]) -> Bool { offered.count >= 2 }

    /// Tab (forward) / Shift-Tab (backward) over `available`, wrapping; a scope that is no
    /// longer offered restarts at the first offered one.
    func cycled(hasWorkspace: Bool, inventory: GlobalSearchInventory? = nil, backward: Bool = false) -> GlobalSearchScope {
        let scopes = Self.available(hasWorkspace: hasWorkspace, inventory: inventory)
        guard let index = scopes.firstIndex(of: self) else { return scopes.first ?? .all }
        return scopes[(index + (backward ? scopes.count - 1 : 1)) % scopes.count]
    }

    /// The palette's scope for a notification's object; a bare post means "everywhere".
    static func requested(by notification: Notification) -> GlobalSearchScope {
        notification.object as? GlobalSearchScope ?? .all
    }
}

/// What exists, as the runtime reports it with every answer (`inventory` of `searchEverything`): the scopes and
/// kinds worth offering. Tauri twin: `search-palette-inventory.ts`.
struct GlobalSearchInventory: Hashable, Sendable {
    var scopes: Set<GlobalSearchScope>
    var kinds: Set<GlobalSearchHit.Kind>

    /// nil from a runtime that sends none.
    init?(wire: Any?) {
        guard let wire = wire as? [String: Any], let scopes = wire["scopes"] as? [Any], let kinds = wire["kinds"] as? [Any] else { return nil }
        self.scopes = Set(scopes.compactMap { ($0 as? String).flatMap(GlobalSearchScope.init(rawValue:)) })
        self.kinds = Set(kinds.compactMap { ($0 as? String).flatMap(GlobalSearchHit.Kind.init(rawValue:)) })
    }

    init(scopes: Set<GlobalSearchScope>, kinds: Set<GlobalSearchHit.Kind>) {
        self.scopes = scopes
        self.kinds = kinds
    }
}

/// The kind tabs of the filter row; `kinds` is the runtime's `kinds` filter (nil = every group).
enum GlobalSearchKindFilter: CaseIterable, Hashable {
    case all
    case chats
    case projects
    case files
    /// The lines of the code project's files; only its own tab searches them.
    case text

    /// Rows a single-kind tab asks for: the runtime's per-group maximum.
    static let tabLimit = 50

    var kinds: [GlobalSearchHit.Kind]? {
        switch self {
        case .all: return nil
        case .chats: return [.chat]
        case .projects: return [.project]
        case .files: return [.artifact]
        case .text: return []
        }
    }

    var title: String {
        switch self {
        case .all: return String(localized: "All")
        case .chats: return String(localized: "Chats")
        case .projects: return String(localized: "Projects")
        case .files: return String(localized: "Files")
        case .text: return String(localized: "In files", comment: "Search palette tab: finds text inside the project's files")
        }
    }

    /// The tabs to show: "All" plus the kinds that exist, none below two kinds; unknown offers every tab.
    /// `text` needs an open code project.
    static func offered(_ inventory: GlobalSearchInventory?, text: Bool = false) -> [GlobalSearchKindFilter] {
        let own = existing(inventory)
        return text ? (own.isEmpty ? [.all] : own) + [.text] : own
    }

    private static func existing(_ inventory: GlobalSearchInventory?) -> [GlobalSearchKindFilter] {
        guard let inventory else { return allCases.filter { $0 != .text } }
        let existing = allCases.filter { tab in tab.kinds?.first.map(inventory.kinds.contains) ?? false }
        return existing.count < 2 ? [] : [.all] + existing
    }

    /// The tab a notification's object asks for; any other object means "All".
    static func requested(by notification: Notification) -> GlobalSearchKindFilter {
        notification.object as? GlobalSearchKindFilter ?? .all
    }

    /// The selected tab while it is still offered, else "All".
    func shown(in offered: [GlobalSearchKindFilter]) -> GlobalSearchKindFilter {
        offered.contains(self) ? self : .all
    }
}
