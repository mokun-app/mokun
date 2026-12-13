import Foundation

/// What a code workspace home's Chats tab says about the workspace, from facts the client already holds: the
/// instruction file on disk, and — while the workspace's runtime is the attached one — its memory and index counts.
struct CodeProjectHomeGlance: Equatable {
    let instructionFile: String?
    let memoryCount: Int?
    let indexState: ProjectHomeGlance.IndexState?
    /// Folders linked to the index besides the repository itself.
    let linkedFolderCount: Int?

    /// One line of the Context card.
    enum Fact: Hashable {
        case index(ProjectHomeGlance.IndexState)
        case memories(Int)
        case linkedFolders(Int)
    }

    /// Only what the attached runtime reports and is not zero.
    var facts: [Fact] {
        var facts: [Fact] = []
        if let indexState { facts.append(.index(indexState)) }
        if let memoryCount, memoryCount > 0 { facts.append(.memories(memoryCount)) }
        if let linkedFolderCount, linkedFolderCount > 0 { facts.append(.linkedFolders(linkedFolderCount)) }
        return facts
    }

    /// `status` and `memoryCount` are nil while the workspace's runtime is not the attached one.
    static func make(
        instructionFile: String?,
        memoryCount: Int?,
        status: MokunAPIService.ProjectKnowledgeStatus?
    ) -> CodeProjectHomeGlance {
        CodeProjectHomeGlance(
            instructionFile: instructionFile,
            memoryCount: memoryCount,
            indexState: status.map { $0.enabled ? .files($0.fileCount) : .off },
            linkedFolderCount: status?.sources.map { $0.filter { $0.kind == "read-only" }.count }
        )
    }
}

/// Which runtime a code home's panes talk to: the window holds one connection, so a workspace's panes work
/// while its runtime is the attached one and otherwise ask to start it.
enum CodeHomeScope: Equatable {
    /// The workspace's runtime is attached: the panes act on it.
    case attached
    /// Its runtime is pooled or starting: attaching is under way.
    case attaching
    /// No runtime: the panes show "Start".
    case asleep

    static func make(root: String, activeRoot: String?, isConnected: Bool, pooledRoots: Set<String>) -> CodeHomeScope {
        let key = SessionListCatalog.standardizedRoot(root)
        if isConnected, activeRoot.map({ SessionListCatalog.standardizedRoot($0) }) == key { return .attached }
        return pooledRoots.contains(key) ? .attaching : .asleep
    }
}
