// ChatProjectRecords.swift
// The wire records of a chat project (runtime `chat-project-index.ts`): the project, its
// documents, read-only paths, design fact and working folder. Decoding is lenient so a newer
// runtime's extra or malformed field never drops the project.

import Foundation

struct ChatProjectDocument: Codable, Identifiable, Equatable {
    let id: String
    var name: String
    var originalPath: String
    var storedPath: String
    var sizeBytes: Int64
    var createdAt: TimeInterval
    /// A project file marked In context: its `library/…` ref. Nil for an older copy under `documents/`.
    var ref: String? = nil
}

extension ChatProjectDocument {
    /// Runtime-sanitized entries may omit everything but `storedPath`.
    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        storedPath = try c.decode(String.self, forKey: .storedPath)
        id = try c.decodeIfPresent(String.self, forKey: .id) ?? storedPath
        name = try c.decodeIfPresent(String.self, forKey: .name)
            ?? (storedPath as NSString).lastPathComponent
        originalPath = try c.decodeIfPresent(String.self, forKey: .originalPath) ?? ""
        sizeBytes = try c.decodeIfPresent(Int64.self, forKey: .sizeBytes) ?? 0
        createdAt = try c.decodeIfPresent(TimeInterval.self, forKey: .createdAt) ?? 0
        ref = try? c.decodeIfPresent(String.self, forKey: .ref)
    }
}

struct ChatProjectReadOnlyPath: Codable, Identifiable, Equatable {
    let id: String
    var label: String
    var path: String
    var enabled: Bool
    var isDirectory: Bool
    var createdAt: TimeInterval

    /// The shape `updateChatProject {readOnlyPaths}` accepts.
    var wireValue: [String: Any] {
        ["id": id, "label": label, "path": path, "enabled": enabled, "isDirectory": isDirectory, "createdAt": createdAt]
    }
}

extension ChatProjectReadOnlyPath {
    /// Entries written by older runtimes carried only `path` (+ label/isDirectory).
    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        path = try c.decode(String.self, forKey: .path)
        id = try c.decodeIfPresent(String.self, forKey: .id) ?? path
        label = try c.decodeIfPresent(String.self, forKey: .label)
            ?? (path as NSString).lastPathComponent
        enabled = try c.decodeIfPresent(Bool.self, forKey: .enabled) ?? true
        isDirectory = try c.decodeIfPresent(Bool.self, forKey: .isDirectory) ?? false
        createdAt = try c.decodeIfPresent(TimeInterval.self, forKey: .createdAt) ?? 0
    }
}

/// A Design tab project's fact (runtime `DesignProjectFact`): what the user
/// designs there. Pack ids are validated by the runtime; the client only shows them.
struct ChatProjectDesign: Codable, Equatable {
    var outputType: String
    var template: String?
    var designSystem: String?
    /// Title of a design system the user imported (runtime `importDesignSystem`);
    /// set by the runtime only, so `wireValue` never sends it.
    var importedDesignSystem: String?
    /// The design folder it belongs to; nil is a loose design.
    var folderId: String?
    /// The design picked its own system and no longer inherits its folder's
    /// (runtime-set; `wireValue` never sends it).
    var ownDesignSystem: Bool?

    /// Where a design came from (runtime `openInDesign`): the chat page it was
    /// seeded from. Runtime-set; never sent.
    var origin: DesignOrigin?

    /// The `design` param of `createChatProject`: the only call that names a folder.
    var wireValue: [String: Any] {
        var value = updateWireValue
        if let folderId { value["folderId"] = folderId }
        return value
    }

    /// The `design` param of `updateChatProject`. The runtime sets `folderId`
    /// (create, `moveDesignToFolder`) and ignores a client's, so it is not sent;
    /// `ownDesignSystem: false` alone says "follow the folder's system again".
    var updateWireValue: [String: Any] {
        var value: [String: Any] = ["outputType": outputType]
        if let template { value["template"] = template }
        if let designSystem { value["designSystem"] = designSystem }
        if ownDesignSystem == false { value["ownDesignSystem"] = false }
        return value
    }
}

/// The chat a design was opened from; every field is optional on the wire.
struct DesignOrigin: Codable, Equatable {
    var projectId: String?
    var sessionId: String?
    var title: String?
}

extension ChatProjectDesign {
    /// Newer runtimes add design facts: a malformed one must not drop the project.
    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        outputType = try c.decode(String.self, forKey: .outputType)
        template = try? c.decodeIfPresent(String.self, forKey: .template)
        designSystem = try? c.decodeIfPresent(String.self, forKey: .designSystem)
        importedDesignSystem = try? c.decodeIfPresent(String.self, forKey: .importedDesignSystem)
        folderId = try? c.decodeIfPresent(String.self, forKey: .folderId)
        ownDesignSystem = try? c.decodeIfPresent(Bool.self, forKey: .ownDesignSystem)
        origin = try? c.decodeIfPresent(DesignOrigin.self, forKey: .origin)
    }
}

/// The one folder every chat of a project may read and write (runtime `setChatProjectWorkingFolder`); a chat
/// that picked its own folder keeps that. Runtime-set: the client names a path, the runtime validates it.
struct ChatProjectWorkingFolder: Codable, Equatable {
    var path: String
    var label: String
    var createdAt: TimeInterval

    var name: String { label.isEmpty ? (path as NSString).lastPathComponent : label }

    init(path: String, label: String? = nil, createdAt: TimeInterval = 0) {
        self.path = path
        self.label = label ?? (path as NSString).lastPathComponent
        self.createdAt = createdAt
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        path = try c.decode(String.self, forKey: .path)
        label = try c.decodeIfPresent(String.self, forKey: .label) ?? (path as NSString).lastPathComponent
        createdAt = try c.decodeIfPresent(TimeInterval.self, forKey: .createdAt) ?? 0
    }
}

struct ChatProject: Codable, Identifiable, Equatable {
    let id: String
    var name: String
    var summary: String
    /// Multi-paragraph standing instructions injected into every request for
    /// this project (the Claude/ChatGPT-Projects "custom instructions" field).
    var instructions: String?
    /// Pinned projects sort to the top of the picker.
    var pinned: Bool?
    /// Chosen Phosphor icon id (see `PhosphorIcons`). Nil: folder, except shared
    /// chat chrome which uses `PhosphorIcons.displayId` → chat-circle.
    var icon: String? = nil
    /// Chosen palette color id (see `ProjectPalette`). Nil falls back to the theme accent.
    var color: String? = nil
    var rootPath: String
    var createdAt: TimeInterval
    var updatedAt: TimeInterval
    var documents: [ChatProjectDocument]
    var readOnlyPaths: [ChatProjectReadOnlyPath]
    /// Other chat-project IDs whose memories may be read (not written) while
    /// this project is active. Flat explicit links only.
    var memoryLinks: [String]? = nil
    /// Set for Design tab projects only.
    var design: ChatProjectDesign? = nil
    /// When a client last opened the project (ms epoch, runtime `markChatProjectViewed`).
    var lastViewedAt: TimeInterval? = nil
    /// A chat project's design system: the pack system's id, or the title of
    /// the library system copied into the project (never both; runtime-set).
    var designSystem: String? = nil
    var importedDesignSystem: String? = nil
    /// Runtime-set (`setChatProjectWorkingFolder`); nil: the project names none.
    var workingFolder: ChatProjectWorkingFolder? = nil
    /// Runtime-set (`updateChatProject {archived}`): hidden from the lists, its automations paused, nothing deleted.
    var archived: Bool? = nil
    /// When it was archived (seconds since the epoch).
    var archivedAt: TimeInterval? = nil
    /// Place in the runtime's display order (pinned group first, then the user's order); nil from an older runtime.
    var order: Int? = nil

    /// The generic chat space every install has. Its `rootURL` is the shared Chat
    /// Workspace — also the iOS companion's workspace — so it is not deletable and
    /// not linkable as a memory source. Every check for it goes through
    /// `isSharedChatSpace`; do not re-spell the literal.
    static let sharedChatId = "default-chat"

    var isSharedChatSpace: Bool { id == Self.sharedChatId }

    /// The root the runtime keys per-project settings, skills and MCP by: a real chat project
    /// in Chat mode. The shared space and Code (one project per runtime) send none.
    static func settingsRoot(mode: MokunSurfaceMode, project: ChatProject?) -> String? {
        guard mode == .chat, let project, !project.isSharedChatSpace, !project.rootPath.isEmpty else { return nil }
        return project.rootPath
    }

    var rootURL: URL { URL(fileURLWithPath: rootPath, isDirectory: true) }
    var documentCount: Int { documents.count }
    var readOnlyPathCount: Int { readOnlyPaths.filter(\.enabled).count }
    var memoryLinkIds: [String] { memoryLinks ?? [] }
    var isPinned: Bool { pinned == true }
    var isArchived: Bool { archived == true || archivedAt != nil }
    /// Total bytes of stored project documents (for the storage-usage display).
    var storageBytes: Int64 {
        documents.reduce(Int64(0)) { $0 + $1.sizeBytes }
    }

    /// Pinned first, then most recently updated. Shared by the Projects grid
    /// and the sidebar switcher so the two lists cannot drift.
    static func pinnedThenRecent(_ projects: [ChatProject]) -> [ChatProject] {
        projects.sorted { left, right in
            if left.isPinned != right.isPinned { return left.isPinned }
            return left.updatedAt > right.updatedAt
        }
    }

    /// Stand-in for the shared chat space until the runtime has written it.
    static func sharedChatPlaceholder(rootPath: String) -> ChatProject {
        ChatProject(
            id: sharedChatId,
            name: "Mokun Chat",
            summary: "A general chat space for questions, files, and useful side quests.",
            instructions: nil,
            pinned: nil,
            rootPath: rootPath,
            createdAt: 0,
            updatedAt: 0,
            documents: [],
            readOnlyPaths: []
        )
    }
}

extension ChatProject {
    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        id = try c.decode(String.self, forKey: .id)
        name = try c.decode(String.self, forKey: .name)
        summary = try c.decodeIfPresent(String.self, forKey: .summary) ?? ""
        instructions = try c.decodeIfPresent(String.self, forKey: .instructions)
        pinned = try c.decodeIfPresent(Bool.self, forKey: .pinned)
        icon = try c.decodeIfPresent(String.self, forKey: .icon)
        color = try c.decodeIfPresent(String.self, forKey: .color)
        rootPath = try c.decode(String.self, forKey: .rootPath)
        createdAt = try c.decodeIfPresent(TimeInterval.self, forKey: .createdAt) ?? 0
        updatedAt = try c.decodeIfPresent(TimeInterval.self, forKey: .updatedAt) ?? createdAt
        documents = (try? c.decodeIfPresent([ChatProjectDocument].self, forKey: .documents)) ?? []
        readOnlyPaths = (try? c.decodeIfPresent([ChatProjectReadOnlyPath].self, forKey: .readOnlyPaths)) ?? []
        memoryLinks = try c.decodeIfPresent([String].self, forKey: .memoryLinks)
        design = try? c.decodeIfPresent(ChatProjectDesign.self, forKey: .design)
        lastViewedAt = try? c.decodeIfPresent(TimeInterval.self, forKey: .lastViewedAt)
        designSystem = try? c.decodeIfPresent(String.self, forKey: .designSystem)
        importedDesignSystem = try? c.decodeIfPresent(String.self, forKey: .importedDesignSystem)
        workingFolder = try? c.decodeIfPresent(ChatProjectWorkingFolder.self, forKey: .workingFolder)
        archived = try? c.decodeIfPresent(Bool.self, forKey: .archived)
        archivedAt = try? c.decodeIfPresent(TimeInterval.self, forKey: .archivedAt)
        order = try? c.decodeIfPresent(Int.self, forKey: .order)
    }
}
