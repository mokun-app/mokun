import MokunGUIKit
import Foundation

/// A generated file surfaced as an inline card in the chat timeline.
struct ChatCreatedFile: Identifiable, Hashable {
    let id: String
    let path: String
    let displayName: String
    let kindLabel: String
    let iconName: String
    let isSkill: Bool

    var url: URL { URL(fileURLWithPath: path) }

    /// Decided by the file type, never by the localized `kindLabel`.
    var isHTMLPage: Bool { ["html", "htm", "xhtml"].contains(url.pathExtension.lowercased()) }

    /// A PowerPoint file Open in Design turns into a deck (`CodeDesignSeed.isPresentation`).
    var isPresentation: Bool { CodeDesignSeed.isPresentation(path) }

    /// Folder to install as a skill: the directory containing SKILL.md.
    var skillInstallPath: String {
        url.lastPathComponent.lowercased() == "skill.md"
            ? url.deletingLastPathComponent().path
            : path
    }
}

enum ChatCreatedFileScan {
    /// The cards of a finished turn: the runtime's `deliverableFiles` placed on this disk.
    /// `keptRedirects` follows a file the chat kept to where it is now; a file that is gone
    /// has no card.
    static func cards(
        for deliverables: [TurnDeliverableFile]?,
        workspaceRoot: String,
        sessionId: String?,
        keptRedirects: [String: String] = [:]
    ) -> [ChatCreatedFile] {
        guard let deliverables, !deliverables.isEmpty else { return [] }
        var byPath: [String: ChatCreatedFile] = [:]
        for file in deliverables {
            guard let named = ChatDeliverablePolicy.absolutePath(
                file.path,
                workspaceRoot: workspaceRoot,
                sessionId: sessionId
            ) else { continue }
            let absolute = keptRedirects[ChatDeliverablePolicy.standardizedAbsolutePath(named)] ?? named
            guard FileManager.default.fileExists(atPath: absolute) else { continue }
            let key = URL(fileURLWithPath: absolute).standardizedFileURL.path
            byPath[key] = ChatCreatedFile(
                id: key,
                path: key,
                displayName: URL(fileURLWithPath: key).lastPathComponent,
                kindLabel: ChatDeliverablePolicy.kindLabel(forKind: file.kind),
                iconName: ChatDeliverablePolicy.iconName(forKind: file.kind),
                isSkill: looksLikeSkill(key)
            )
        }
        return byPath.values
            .sorted { $0.displayName.localizedCaseInsensitiveCompare($1.displayName) == .orderedAscending }
    }

    static func looksLikeSkill(_ path: String) -> Bool {
        let lower = path.lowercased()
        return lower.hasSuffix("/skill.md") || lower.contains("/skills/")
    }
}
