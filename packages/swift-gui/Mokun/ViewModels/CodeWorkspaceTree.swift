import Foundation

/// One code workspace the Code sidebar lists: a folder Mokun opened before, or one the runtime reports chats for.
struct CodeWorkspace: Identifiable, Equatable {
    /// The standardized folder path.
    let id: String
    let name: String
    let lastOpened: Date?
    let isPinned: Bool
    /// Place among the workspaces the person ordered by hand; nil for one never placed.
    var rank: Int? = nil

    var path: String { id }
}

/// The Code tab's sidebar before layout: the known workspaces with their chats, in the order the tree shows them.
/// Pure — built from the client's list of opened folders and the runtime's list of every workspace's chats.
struct CodeWorkspaceTree: Equatable, ProjectTreeModel {
    var projects: [ProjectTreeNode] = []

    /// The workspaces the person opened (`recents`, last opened first) plus every workspace the runtime reports a
    /// chat for (the runtime lists only workspaces whose folder still exists), minus those removed from the list. A removed workspace that still has chats stays gone until its
    /// folder is opened again.
    static func known(
        recents: [(path: String, name: String, lastOpened: Date)],
        sessions: [SessionSummary],
        forgotten: Set<String>,
        pinned: Set<String>,
        placement: [String] = []
    ) -> [CodeWorkspace] {
        let rank = Dictionary(placement.enumerated().map { ($1, $0) }, uniquingKeysWith: { first, _ in first })
        var byRoot: [String: CodeWorkspace] = [:]
        var order: [String] = []
        func add(_ path: String, name: String, lastOpened: Date?) {
            let root = SessionListCatalog.standardizedRoot(path)
            guard byRoot[root] == nil, !forgotten.contains(root) else { return }
            byRoot[root] = CodeWorkspace(id: root, name: name, lastOpened: lastOpened, isPinned: pinned.contains(root), rank: rank[root])
            order.append(root)
        }
        for recent in recents { add(recent.path, name: recent.name, lastOpened: recent.lastOpened) }
        for session in sessions {
            guard let root = session.workspaceRoot?.nilIfEmpty else { continue }
            add(root, name: session.projectName?.nilIfEmpty ?? URL(fileURLWithPath: root).lastPathComponent, lastOpened: nil)
        }
        return order.compactMap { byRoot[$0] }
    }

    /// `sessions` are the unarchived rows in sidebar order; each lands under the workspace holding its folder.
    /// The pinned group leads; inside each group the workspaces the person placed come in their order, then the
    /// others, most recently active first (the name breaks ties).
    static func build(workspaces: [CodeWorkspace], sessions: [SessionSummary]) -> CodeWorkspaceTree {
        var byRoot: [String: [SessionSummary]] = [:]
        for session in sessions {
            guard let root = session.workspaceRoot?.nilIfEmpty else { continue }
            byRoot[SessionListCatalog.standardizedRoot(root), default: []].append(session)
        }
        let rankById = Dictionary(workspaces.map { ($0.id, $0.rank) }, uniquingKeysWith: { first, _ in first })
        let nodes = workspaces.map { workspace -> ProjectTreeNode in
            let rows = byRoot[workspace.id] ?? []
            let newest = rows.map(\.recencyMillis).max()
            return ProjectTreeNode(
                id: workspace.id,
                name: workspace.name,
                rootPath: workspace.path,
                iconId: PhosphorIcons.defaultId,
                colorId: displayColorId(forName: workspace.name),
                isPinned: workspace.isPinned,
                sessions: SessionListCatalog.sortedForSidebar(rows),
                activityMillis: newest ?? (workspace.lastOpened?.timeIntervalSince1970 ?? 0) * 1000
            )
        }
        let ordered = nodes.sorted { left, right in
            if left.isPinned != right.isPinned { return left.isPinned }
            let leftRank = rankById[left.id] ?? nil, rightRank = rankById[right.id] ?? nil
            if (leftRank != nil) != (rightRank != nil) { return leftRank != nil }
            if let leftRank, let rightRank, leftRank != rightRank { return leftRank < rightRank }
            if left.activityMillis != right.activityMillis { return left.activityMillis > right.activityMillis }
            return left.name.localizedStandardCompare(right.name) == .orderedAscending
        }
        return CodeWorkspaceTree(projects: ordered)
    }

    /// A workspace has no colour of its own: the palette entry its name picks, the same on every launch.
    static func displayColorId(forName name: String) -> String {
        var hash: UInt64 = 14_695_981_039_346_656_037
        for byte in name.utf8 { hash = (hash ^ UInt64(byte)) &* 1_099_511_628_211 }
        return ProjectPalette.colors[Int(hash % UInt64(ProjectPalette.colors.count))].id
    }
}

/// What a workspace row says about its runtime: asleep (none pooled), idle or working. Pure — the facts come
/// from the pool and from `sessionActivity` / the busy probe.
enum CodeWorkspaceState: Equatable {
    case asleep
    case ready
    case working

    /// `pooled`: a running runtime of the workspace is in the pool (the open one always is). `working`: a chat
    /// there is generating or waiting on the person.
    static func make(pooled: Bool, working: Bool) -> CodeWorkspaceState {
        guard pooled else { return .asleep }
        return working ? .working : .ready
    }

    var title: String {
        switch self {
        case .asleep: return String(localized: "Asleep")
        case .ready: return String(localized: "Ready")
        case .working: return String(localized: "Working")
        }
    }
}
