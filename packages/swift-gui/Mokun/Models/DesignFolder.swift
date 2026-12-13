// DesignFolder.swift
// A design folder (UI: "Project"): the group a design belongs to and the owner
// of its shared design system. Runtime `DesignFolderSummary`, listed beside the
// chat projects in the one project index; this client only reads it.
// Mirrors Tauri `domain/design-folder.ts`.

import Foundation

struct DesignFolder: Codable, Identifiable, Equatable {
    let id: String
    var name: String
    /// Phosphor icon id (`PhosphorIcons`); nil shows the folder glyph.
    var icon: String?
    /// Palette color id (`ProjectPalette`); nil falls back to the theme accent.
    var color: String?
    var pinned: Bool?
    var createdAt: TimeInterval
    var updatedAt: TimeInterval
    var lastViewedAt: TimeInterval?
    var rootPath: String?
    /// Pack or library id of the folder's design system; its designs inherit it.
    var designSystem: String?
    /// Title of a design system the user imported, set by the runtime only.
    var importedDesignSystem: String?
    var readOnlyPathCount: Int
    var documentCount: Int

    var isPinned: Bool { pinned == true }

    /// The folder names a system its designs can follow.
    var hasDesignSystem: Bool { designSystem != nil || importedDesignSystem?.isEmpty == false }

    /// The recency the sidebar orders by, in seconds: last opened (the runtime
    /// stamps milliseconds), else last changed.
    var recency: TimeInterval { lastViewedAt.map { $0 / 1000 } ?? updatedAt }

    init(
        id: String, name: String, icon: String? = nil, color: String? = nil, pinned: Bool? = nil,
        createdAt: TimeInterval = 0, updatedAt: TimeInterval = 0, lastViewedAt: TimeInterval? = nil,
        rootPath: String? = nil, designSystem: String? = nil, importedDesignSystem: String? = nil,
        readOnlyPathCount: Int = 0, documentCount: Int = 0
    ) {
        self.id = id
        self.name = name
        self.icon = icon
        self.color = color
        self.pinned = pinned
        self.createdAt = createdAt
        self.updatedAt = updatedAt
        self.lastViewedAt = lastViewedAt
        self.rootPath = rootPath
        self.designSystem = designSystem
        self.importedDesignSystem = importedDesignSystem
        self.readOnlyPathCount = readOnlyPathCount
        self.documentCount = documentCount
    }

    /// Only `id` and `name` are required: a newer runtime may add fields and an
    /// older one omit them.
    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        id = try c.decode(String.self, forKey: .id)
        name = try c.decode(String.self, forKey: .name)
        icon = try? c.decodeIfPresent(String.self, forKey: .icon)
        color = try? c.decodeIfPresent(String.self, forKey: .color)
        pinned = try? c.decodeIfPresent(Bool.self, forKey: .pinned)
        createdAt = (try? c.decodeIfPresent(TimeInterval.self, forKey: .createdAt)) ?? 0
        updatedAt = (try? c.decodeIfPresent(TimeInterval.self, forKey: .updatedAt)) ?? createdAt
        lastViewedAt = try? c.decodeIfPresent(TimeInterval.self, forKey: .lastViewedAt)
        rootPath = try? c.decodeIfPresent(String.self, forKey: .rootPath)
        designSystem = try? c.decodeIfPresent(String.self, forKey: .designSystem)
        importedDesignSystem = try? c.decodeIfPresent(String.self, forKey: .importedDesignSystem)
        readOnlyPathCount = (try? c.decodeIfPresent(Int.self, forKey: .readOnlyPathCount)) ?? 0
        documentCount = (try? c.decodeIfPresent(Int.self, forKey: .documentCount)) ?? 0
    }

    /// The pack entry of the folder's design system: by id, else the imported
    /// system of the same title.
    func designSystemEntry(in pack: DesignPack) -> DesignSystemEntry? {
        if let designSystem, let entry = pack.designSystems.first(where: { $0.id == designSystem }) { return entry }
        guard let importedDesignSystem, !importedDesignSystem.isEmpty else { return nil }
        return pack.designSystems.first { $0.imported && $0.title == importedDesignSystem }
    }

    /// The folder's design system as the sidebar names it: the imported title,
    /// else the pack entry's, else nil.
    func designSystemTitle(in pack: DesignPack) -> String? {
        if let importedDesignSystem, !importedDesignSystem.isEmpty { return importedDesignSystem }
        return designSystemEntry(in: pack)?.title
    }

    /// A `listProjects` `designFolders` value; one undecodable entry must not
    /// hide the others.
    static func lossyList(_ value: Any?) -> [DesignFolder] {
        (value as? [Any] ?? []).compactMap { entry in
            guard JSONSerialization.isValidJSONObject(entry),
                  let data = try? JSONSerialization.data(withJSONObject: entry) else { return nil }
            return try? JSONDecoder().decode(DesignFolder.self, from: data)
        }
    }

    /// The same entry-by-entry tolerance for the launch-time index read.
    struct Lossy: Decodable {
        let folder: DesignFolder?
        init(from decoder: Decoder) throws { folder = try? DesignFolder(from: decoder) }
    }
}
