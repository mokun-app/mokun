import MokunGUIKit
import AppKit
import Foundation

/// Paths and card chrome of the chat’s created-file cards. Which files get a card is the
/// runtime’s call (`TurnDeliverableFile`).
enum ChatDeliverablePolicy {
    /// Identity for prefix checks. `standardizedFileURL` does not resolve
    /// `/var` → `/private/var`; directory walks and Node `path.resolve` often
    /// do, which dropped chat-scoped artifacts from the inspector catalog.
    static func standardizedAbsolutePath(_ path: String) -> String {
        URL(fileURLWithPath: path).resolvingSymlinksInPath().standardizedFileURL.path
    }

    /// Resolve a model-facing / display path onto disk (chat layout, see `ChatFileRoots`).
    static func absolutePath(
        _ path: String,
        workspaceRoot: String,
        sessionId: String?
    ) -> String? {
        ChatFileRoots(projectRoot: workspaceRoot, sessionId: sessionId).absolutePath(path)
    }

    /// The card's kind word, by the runtime's `TurnDeliverableFile.kind`.
    static func kindLabel(forKind kind: String) -> String {
        switch kind {
        case "html": return "HTML"
        case "pdf": return "PDF"
        case "document": return String(localized: "Document")
        case "presentation": return String(localized: "Presentation")
        case "spreadsheet": return String(localized: "Spreadsheet")
        case "image": return String(localized: "Image")
        case "archive": return String(localized: "Archive")
        default: return String(localized: "File")
        }
    }

    static func iconName(forKind kind: String) -> String {
        switch kind {
        case "html": return "safari"
        case "pdf": return "doc.richtext"
        case "document": return "doc.text"
        case "presentation": return "rectangle.on.rectangle"
        case "spreadsheet": return "tablecells"
        case "image": return "photo"
        case "archive": return "archivebox"
        default: return "doc"
        }
    }
}

/// Where a chat's files live. The session folder `chats/<sessionId>/` is the
/// chat's workspace (`artifacts/`, `skill_output/`, `uploads/`); `library/`
/// holds the files chats kept in the project. The runtime reports both roots in
/// `listChatFiles`; before the first listing they derive from the project root
/// with the same layout. Transcript tool results name session files by ref
/// (`artifacts/…`) and library files by absolute path.
struct ChatFileRoots: Hashable, Sendable {
    static let sessionAreas = ["artifacts", "skill_output", "uploads"]
    static let libraryFolder = "library"

    let projectRoot: String
    /// nil without a session (no chat-scoped refs resolve).
    let sessionRoot: String?
    let libraryRoot: String?

    init(projectRoot: String, sessionId: String?) {
        let project = projectRoot.isEmpty ? "" : ChatDeliverablePolicy.standardizedAbsolutePath(projectRoot)
        self.projectRoot = project
        if !project.isEmpty, let sessionId, !sessionId.isEmpty {
            sessionRoot = ChatDeliverablePolicy.standardizedAbsolutePath(
                URL(fileURLWithPath: project)
                    .appendingPathComponent("chats", isDirectory: true)
                    .appendingPathComponent(sessionId, isDirectory: true)
                    .path
            )
        } else {
            sessionRoot = nil
        }
        libraryRoot = project.isEmpty
            ? nil
            : ChatDeliverablePolicy.standardizedAbsolutePath(
                URL(fileURLWithPath: project).appendingPathComponent(Self.libraryFolder, isDirectory: true).path
            )
    }

    init(listing: ChatFilesListing, projectRoot: String) {
        self.projectRoot = projectRoot.isEmpty ? "" : ChatDeliverablePolicy.standardizedAbsolutePath(projectRoot)
        sessionRoot = ChatDeliverablePolicy.standardizedAbsolutePath(listing.sessionRoot)
        libraryRoot = ChatDeliverablePolicy.standardizedAbsolutePath(listing.libraryRoot)
    }

    /// Ref or absolute path → standardized absolute path. `artifacts/…`,
    /// `skill_output/…` and `uploads/…` resolve in the session folder,
    /// `library/…` in the project library, other relative paths in the chat's
    /// workspace (the session folder, or the project without a session).
    func absolutePath(_ path: String) -> String? {
        let trimmed = path.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else { return nil }
        if trimmed.hasPrefix("/") { return ChatDeliverablePolicy.standardizedAbsolutePath(trimmed) }
        let top = trimmed.split(separator: "/", maxSplits: 1).first.map(String.init) ?? trimmed
        let base: String?
        let rest: String
        if top == Self.libraryFolder {
            base = libraryRoot
            rest = String(trimmed.dropFirst(top.count)).trimmingCharacters(in: CharacterSet(charactersIn: "/"))
        } else {
            base = sessionRoot ?? projectRoot.nilIfEmpty
            rest = trimmed
        }
        guard let base else { return nil }
        let joined = rest.isEmpty ? base : (base as NSString).appendingPathComponent(rest)
        let resolved = ChatDeliverablePolicy.standardizedAbsolutePath(joined)
        // A `../` in a reported path must not escape the root it was resolved in.
        guard resolved == base || resolved.hasPrefix(base + "/") else { return nil }
        return resolved
    }

    /// Absolute path → runtime ref (`artifacts/…`, `skill_output/…`,
    /// `uploads/…`, `library/…`), or nil outside the session areas and library.
    func ref(forAbsolutePath path: String) -> String? {
        let standardized = ChatDeliverablePolicy.standardizedAbsolutePath(path)
        if let libraryRoot, standardized.hasPrefix(libraryRoot + "/") {
            return Self.libraryFolder + "/" + standardized.dropFirst(libraryRoot.count + 1)
        }
        guard let sessionRoot, standardized.hasPrefix(sessionRoot + "/") else { return nil }
        let relative = String(standardized.dropFirst(sessionRoot.count + 1))
        let top = relative.split(separator: "/", maxSplits: 1).first.map(String.init) ?? relative
        guard Self.sessionAreas.contains(top), relative.count > top.count else { return nil }
        return relative
    }
}
