import Foundation

/// Where "Save" puts a file a chat made: into the chat's project, or — for a chat that has none — into the
/// Library. Only the UI wording differs; the runtime call is the same one.
enum FileSaveTarget: Equatable, Sendable {
    case project
    case library

    init(project: ChatProject?) {
        self = project?.isSharedChatSpace == true ? .library : .project
    }

    /// The action on a file ("Save to project").
    var actionTitle: String {
        switch self {
        case .project: return String(localized: "Save to project")
        case .library: return String(localized: "Save to Library")
        }
    }

    /// The Library's own symbol: an arrow into a tray reads as Export or Download, which stand beside it.
    static let actionSymbol = ChatDestination.library.systemImage

    /// The state chip of a saved file.
    var stateTitle: String {
        switch self {
        case .project: return String(localized: "In project")
        case .library: return String(localized: "In Library")
        }
    }

    /// The link to the files a chat kept there.
    var showTitle: String {
        switch self {
        case .project: return String(localized: "Show in project")
        case .library: return String(localized: "Show in Library")
        }
    }

    var savedToast: String {
        switch self {
        case .project: return String(localized: "Saved to the project.")
        case .library: return String(localized: "Saved to the Library.")
        }
    }

    /// The state of a file that is still only in its chat.
    static var onlyInChat: String { String(localized: "Only in its chat") }
}
