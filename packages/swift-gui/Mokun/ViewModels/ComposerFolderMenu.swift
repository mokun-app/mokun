import Foundation

/// What the working-folder chip's menu offers, by whose folder the runtime says it is. A project's folder is
/// not the chat's to remove: the chat can pick its own instead, or go to the project's settings.
enum ComposerFolderMenu {
    enum Item: Hashable {
        /// Pick another folder for the chat (the chat's own folder).
        case change
        /// A project folder is showing: the same pick, worded as an override.
        case useAnotherForChat
        case indexDetails
        case openProjectSettings
        /// `fallsBackToProjectFolder`: the project names a folder the chat returns to.
        case remove(fallsBackToProjectFolder: Bool)
    }

    /// `origin` nil (no answer yet, or no origin on the wire) reads as the chat's own folder.
    static func items(origin: WorkingFolderStatus.Origin?, hasProject: Bool, projectHasFolder: Bool) -> [Item] {
        switch origin {
        case .project:
            return [.useAnotherForChat, .indexDetails] + (hasProject ? [.openProjectSettings] : [])
        case .chat, nil:
            return [.change, .indexDetails, .remove(fallsBackToProjectFolder: hasProject && projectHasFolder)]
        }
    }
}
