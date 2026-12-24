// Models/RestoredFolderGrants.swift
// Folder access a backup restore holds back until the user allows it on this Mac
// (`pendingFolderGrants`, `listRestoredFolderGrants`), and how Settings › Backup groups it.

import Foundation

struct RestoredFolderGrant: Decodable, Equatable, Identifiable, Sendable {
    let id: String
    /// `working-folder` | `read-only` | `memory-link` | `allowed-path`.
    let kind: String
    /// `project` | `design-folder` | `chat` | `app`.
    let ownerType: String
    let ownerId: String
    let ownerName: String?
    let path: String
    /// `memory-link` naming a project: that project's name, shown in place of `path`.
    let linkName: String?
    /// `read` | `write`.
    let access: String

    var isMemoryLink: Bool { kind == "memory-link" }

    func folderText(home: String) -> String {
        if isMemoryLink, let linkName, !linkName.isEmpty { return linkName }
        return KnowledgeIndexPresentation.abbreviate(path, home: home)
    }

    var accessText: String {
        let rights = access == "write"
            ? String(localized: "Read & write")
            : String(localized: "Read-only")
        return isMemoryLink ? "\(String(localized: "Memory")) · \(rights)" : rights
    }
}

/// The reply of the list, confirm and drop calls; `failed` only comes with a confirm.
struct RestoredFolderGrantsReply: Decodable, Equatable, Sendable {
    struct Failure: Decodable, Equatable, Sendable {
        let id: String
        let error: String
    }

    let grants: [RestoredFolderGrant]
    let failed: [Failure]?
}

/// The grants of one project, design folder or chat, or the folders remembered for the whole app.
struct RestoredGrantGroup: Equatable, Identifiable {
    let id: String
    let title: String
    /// What the owner is; nil when the title already says it.
    let kindText: String?
    var grants: [RestoredFolderGrant]

    /// In the order the runtime lists them.
    static func make(_ grants: [RestoredFolderGrant]) -> [RestoredGrantGroup] {
        var groups: [RestoredGrantGroup] = []
        for grant in grants {
            let key = "\(grant.ownerType)/\(grant.ownerId)"
            if let index = groups.firstIndex(where: { $0.id == key }) {
                groups[index].grants.append(grant)
            } else {
                groups.append(group(id: key, first: grant))
            }
        }
        return groups
    }

    private static func group(id: String, first: RestoredFolderGrant) -> RestoredGrantGroup {
        let name = first.ownerName?.nilIfEmpty
        let kind: String?
        switch first.ownerType {
        case "project": kind = String(localized: "Project")
        case "design-folder": kind = String(localized: "Design")
        case "chat": kind = String(localized: "Chat")
        default: kind = nil
        }
        let unnamed = first.ownerType == "chat"
            ? String(localized: "Untitled chat")
            : kind ?? String(localized: "Remembered folders")
        return RestoredGrantGroup(
            id: id, title: name ?? unnamed, kindText: name == nil && first.ownerType != "chat" ? nil : kind, grants: [first]
        )
    }
}
