// DesignTabStore+Folders.swift
// The Design tab's sidebar tree: design folders (UI: "Projects") with their
// designs nested below, the loose designs after them. The folders themselves
// are the runtime's (`ChatProjectStore.designFolders`); this file owns only
// what the client decides — the order, which folders are open — and the pure
// tree builder, so the views stay layout.
// Mirrors Tauri `features/design/design-folder-tree.ts`.

import Foundation
import Observation

/// Which folders of the sidebar tree are open. Client view state, persisted
/// per folder across launches.
@MainActor
@Observable
final class DesignFolderViewState {

    private(set) var expanded: Set<String>
    @ObservationIgnored private let defaults: UserDefaults

    init(defaults: UserDefaults = .standard) {
        self.defaults = defaults
        expanded = Set(defaults.object(forKey: MokunDefaultsKey.designFolderExpanded) as? [String] ?? [])
    }

    func isExpanded(_ folderId: String) -> Bool { expanded.contains(folderId) }

    func setExpanded(_ folderId: String, _ open: Bool) {
        guard expanded.contains(folderId) != open else { return }
        if open { expanded.insert(folderId) } else { expanded.remove(folderId) }
        defaults.set(expanded.sorted(), forKey: MokunDefaultsKey.designFolderExpanded)
    }

    func toggle(_ folderId: String) { setExpanded(folderId, !isExpanded(folderId)) }
}

/// One folder of the tree with the designs inside it.
struct DesignTreeFolder: Identifiable, Equatable {
    let folder: DesignFolder
    let designs: [ChatProject]
    var id: String { folder.id }
}

/// The sidebar's rows before layout: folders (pinned, then most recent), each
/// with its designs, then the designs that belong to no folder.
struct DesignSidebarModel: Equatable {
    var folders: [DesignTreeFolder] = []
    var loose: [ChatProject] = []

    var designCount: Int { folders.reduce(loose.count) { $0 + $1.designs.count } }

    /// A design naming a folder the index does not list (deleted elsewhere,
    /// an older runtime) is loose rather than lost.
    static func build(folders: [DesignFolder], designs: [ChatProject]) -> DesignSidebarModel {
        let known = Set(folders.map(\.id))
        let sorted = ChatProject.pinnedThenRecent(designs.filter { $0.design != nil })
        return DesignSidebarModel(
            folders: ordered(folders).map { folder in
                DesignTreeFolder(folder: folder, designs: sorted.filter { $0.design?.folderId == folder.id })
            },
            loose: sorted.filter { $0.design?.folderId.map(known.contains) != true }
        )
    }

    /// Pinned folders first, then the most recently opened or changed.
    static func ordered(_ folders: [DesignFolder]) -> [DesignFolder] {
        folders.sorted { left, right in
            if left.isPinned != right.isPinned { return left.isPinned }
            return left.recency > right.recency
        }
    }

    func folderId(containing designId: String?) -> String? {
        guard let designId else { return nil }
        return folders.first { $0.designs.contains { $0.id == designId } }?.id
    }
}

extension DesignTabStore {
    /// "+" on a folder row (or "New design"): the start page with its brief
    /// focused; the next design is created in `folderId`, nil for a loose one.
    func startDesign(inFolder folderId: String?) {
        draft.folderId = folderId
        open(nil)
        focusComposer()
    }

    /// One mark for a design from its chats: what needs the user outranks a
    /// failure, which outranks a run in progress.
    static func rolledUp(_ statuses: [SessionRowStatus]) -> SessionRowStatus {
        let ranked = statuses.sorted { rank($0) > rank($1) }
        return ranked.first ?? .idle
    }

    private static func rank(_ status: SessionRowStatus) -> Int {
        switch status {
        case .needsApproval: return 4
        case .needsInput: return 3
        case .failed: return 2
        case .running: return 1
        case .idle: return 0
        }
    }

    /// The output type as the sidebar names it: the pack's title, else the id
    /// spelled out (the pack loads with the runtime; a design shows before that).
    static func outputTypeCaption(_ id: String?, pack: DesignPack) -> String {
        let title = pack.outputTypeTitle(id)
        if !title.isEmpty { return title }
        guard let id, !id.isEmpty else { return "" }
        let spelled = id.replacingOccurrences(of: "_", with: " ").replacingOccurrences(of: "-", with: " ")
        return spelled.prefix(1).uppercased() + spelled.dropFirst()
    }

    /// The Phosphor icon of a design's output type, for a cover that has not loaded.
    static func outputTypeIcon(_ id: String?, pack: DesignPack) -> String {
        pack.outputType(id)?.icon ?? "palette"
    }
}
