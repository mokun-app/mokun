import Foundation
import MokunGUIKit

/// One starter pill under the empty composer.
enum EmptyStarter: Hashable, Identifiable {
    /// Fills the composer with `text` and focuses it.
    case prefill(label: String, text: String)
    /// Opens the composer's file picker.
    case chooseFile(label: String)
    /// Attaches a file of the chat's project.
    case projectFile(ProjectArtifactEntry)

    var id: String {
        switch self {
        case .prefill(let label, _), .chooseFile(let label): return label
        case .projectFile(let entry): return entry.id
        }
    }
}

/// What an incognito chat says in place of starters: a title and three facts, none of them interactive.
enum IncognitoEmptyCopy {
    struct Fact: Equatable {
        let label: String
        /// Spoken and shown as the fact's tooltip; the label is what is on screen.
        let detail: String
    }

    /// Runtime contract: `agent/session/incognito-sessions.ts`.
    static let title = String(localized: "Incognito. Nothing sticks.")
    static let facts = [
        Fact(label: String(localized: "Not saved"), detail: String(localized: "Never shows up in the sidebar, search or a backup.")),
        Fact(label: String(localized: "Not remembered"), detail: String(localized: "Mokun won't add memories or learn from this chat.")),
        Fact(label: String(localized: "Gone after"), detail: String(localized: "Uploads and files it made are deleted with it."))
    ]
}

struct SurfaceModeCapabilities: Equatable {
    let mode: MokunSurfaceMode
    let requiresWorkspace: Bool
    let showsTerminal: Bool
    let showsInspector: Bool
    let showsCodeTools: Bool
    /// Thinking level control — same in chat and code (provider/model gated at runtime).
    let showsThinkingControls: Bool
    /// Skills + MCP composer pickers (not thinking / the chat tool hint).
    let showsComposerSkillsAndMcp: Bool
    let showsChatProjects: Bool
    /// Chat Cowork folder picker (Mac chat mode). Hidden in code mode.
    let showsWorkingFolder: Bool
    let customizePanes: [CustomizePane]
    /// The pills under the empty composer.
    let emptyStarters: [EmptyStarter]
    let runtimeLoadingTitle: String
    let runtimeLoadingSubtitle: String
}

extension SurfaceModeCapabilities {
    static let mcpGlobalTitle = String(localized: "All chats", comment: "MCP server scope: every chat and project")
    static let mcpGlobalDetail = String(localized: "In every chat and project")
    static let mcpGlobalSystemImage = "globe"
    // A project's home lists the connectors of that project; the Settings page lists the app's, all of them global.
    static let mcpScopeTitle = String(localized: "This project", comment: "MCP server scope: the open project")
    static let mcpScopeDetail = String(localized: "This project only")
    static let mcpScopeSystemImage = "folder"
}

extension MokunSurfaceMode {
    /// The face of chat body text on this surface.
    var proseFace: ProseFace { .body(isCodeSurface: self == .code) }

    /// The kind of project this surface lists and opens homes for: chat projects, or code workspaces.
    var projectKind: ProjectKind { capabilities.showsChatProjects ? .chat : .code }

    var capabilities: SurfaceModeCapabilities {
        switch self {
        case .code:
            return SurfaceModeCapabilities(
                mode: self,
                requiresWorkspace: true,
                showsTerminal: true,
                showsInspector: true,
                showsCodeTools: true,
                showsThinkingControls: true,
                showsComposerSkillsAndMcp: true,
                showsChatProjects: false,
                showsWorkingFolder: false,
                customizePanes: CustomizePane.codePanes,
                emptyStarters: [
                    .prefill(label: String(localized: "Review", comment: "Starter pill under the empty composer"), text: String(localized: "Find the sharp edges in this project.")),
                    .prefill(label: String(localized: "Fix a bug", comment: "Starter pill under the empty composer"), text: String(localized: "Explain this bug and patch it.")),
                    .prefill(label: String(localized: "Ship an idea", comment: "Starter pill under the empty composer"), text: String(localized: "Turn this rough idea into code."))
                ],
                runtimeLoadingTitle: String(localized: "Opening \(Self.workspaceDisplayNameFallback)"),
                runtimeLoadingSubtitle: String(localized: "Starting the local runtime and preparing this project.")
            )
        case .chat:
            return SurfaceModeCapabilities(
                mode: self,
                requiresWorkspace: false,
                showsTerminal: false,
                showsInspector: true,
                showsCodeTools: false,
                showsThinkingControls: true,
                showsComposerSkillsAndMcp: true,
                showsChatProjects: true,
                showsWorkingFolder: true,
                customizePanes: CustomizePane.chatPanes,
                emptyStarters: [
                    .prefill(label: String(localized: "Think it through", comment: "Starter pill under the empty composer"), text: String(localized: "Turn a half-baked idea into something worth keeping.")),
                    .chooseFile(label: String(localized: "Read a file…", comment: "Starter pill under the empty composer: opens the file picker")),
                    .prefill(label: String(localized: "Make a page", comment: "Starter pill under the empty composer"), text: String(localized: "Draft a small file — HTML, prose, a clean table."))
                ],
                runtimeLoadingTitle: String(localized: "Opening Chat"),
                runtimeLoadingSubtitle: String(localized: "Preparing saved chats, uploads, and files.")
            )
        }
    }

    private static let workspaceDisplayNameFallback = String(localized: "Project")
}
