// Models/RestoredFolderGrants.swift
// Folder access a backup restore holds back until the user allows it on this Mac
// (`pendingFolderGrants`, `listRestoredFolderGrants`), and how Settings › Backup groups it.

import Foundation

struct RestoredFolderGrant: Decodable, Equatable, Identifiable, Sendable {
    let id: String
    /// `working-folder` | `read-only` | `memory-link` | `allowed-path` | `worktree` | `document` | `permission-rule`.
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
    /// `path` is the text of an allow rule, not a folder.
    var isPermissionRule: Bool { kind == "permission-rule" }

    func folderText(home: String) -> String {
        if isPermissionRule { return path }
        if isMemoryLink, let linkName, !linkName.isEmpty { return linkName }
        return KnowledgeIndexPresentation.abbreviate(path, home: home)
    }

    /// Nil for a permission rule: its group names it, and the rule itself says what it allows.
    var accessText: String? {
        if isPermissionRule { return nil }
        let rights = access == "write"
            ? String(localized: "Read & write")
            : String(localized: "Read-only")
        let what: String? = switch kind {
        case "memory-link": String(localized: "Memory")
        case "worktree": String(localized: "Worktree")
        case "document": String(localized: "Document")
        default: nil
        }
        return what.map { "\($0) · \(rights)" } ?? rights
    }
}

/// The reply of the list, confirm and drop calls; `failed` only comes with a confirm.
struct RestoredFolderGrantsReply: Decodable, Equatable, Sendable {
    struct Failure: Decodable, Equatable, Sendable {
        let id: String
        /// The runtime's own English sentence.
        let error: String
        /// `folder_changed` | `path_missing` | `not_allowed` | `owner_gone` | `unavailable` | `failed`.
        var code: String?

        /// What the entry says: what happened and what the user can do; the runtime's text for a code not known here.
        var message: String {
            switch code {
            case "folder_changed": String(localized: "Another folder has been set here since. Choose this one again if you still want it.")
            case "path_missing": String(localized: "Not found on this Mac. Connect the drive or put it back, then try again.")
            case "not_allowed": String(localized: "Mokun cannot give access to this place. Choose another folder.")
            case "owner_gone": String(localized: "What this belonged to has been deleted. Choose “Don't allow” to remove it.")
            case "unavailable": String(localized: "Not possible here. Try again from the Chat tab.")
            case "failed": String(localized: "That did not work. Try again.")
            default: error
            }
        }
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
            let key = "\(grant.ownerType)/\(grant.ownerId)" + (grant.isPermissionRule ? "/rules" : "")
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
            : kind ?? (first.isPermissionRule ? String(localized: "Permission rules") : String(localized: "Remembered folders"))
        return RestoredGrantGroup(
            id: id, title: name ?? unnamed, kindText: name == nil && first.ownerType != "chat" ? nil : kind, grants: [first]
        )
    }
}
