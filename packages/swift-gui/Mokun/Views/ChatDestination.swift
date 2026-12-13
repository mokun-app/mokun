// ChatDestination.swift
// Chat tab destinations: the pages shown in the main area in place of the chat (Library and Automations
// rows under "New chat", a project's home from its sidebar row, Archive from the list's end).

import SwiftUI

/// A page of the Chat tab. Content, not configuration (Settings stays a dialog).
enum ChatDestination: String, CaseIterable, Identifiable, Hashable {
    /// One chat project's home (`MokunAppState.projectHomeId`); reached from the project's sidebar row, never a nav row.
    case projectHome
    /// The Code tab with no workspace open: a prompt box and the folder it starts in (`MokunAppState.showCodeStart`).
    case codeStart
    case library
    case agents
    /// Reached from the list-end row and the palette, never from a nav row.
    case archive

    var id: String { rawValue }

    var title: String {
        switch self {
        case .projectHome: return String(localized: "Project")
        case .codeStart: return String(localized: "New chat")
        case .library: return String(localized: "Library", comment: "Promoted chat files")
        case .agents: return String(localized: "Automations", comment: "Saved recipes that run on request, on a schedule or when a file arrives")
        case .archive: return String(localized: "archive.title")
        }
    }

    var systemImage: String {
        switch self {
        case .projectHome: return "folder"
        case .codeStart: return "square.and.pencil"
        case .library: return "books.vertical"
        case .agents: return "bolt"
        case .archive: return "archivebox"
        }
    }
}

extension MokunAppState {
    func presentLibrary() {
        setChatDestination(.library)
    }

    func presentAgents() {
        setChatDestination(.agents)
    }

    /// The Automations page with a new automation open, at home in `projectId`.
    func presentNewAutomation(inProject projectId: String) {
        agentsIntent = .new(AgentDraftSeed(title: "", instruction: "", tools: [], homeProjectId: projectId))
        presentAgents()
    }

    func presentArchive() {
        setChatDestination(.archive)
    }

    /// The "New project" sheet.
    func presentNewProject() {
        isNewProjectPresented = true
    }

    /// Back to the conversation (a chat was picked or created).
    func showChat() {
        setChatDestination(nil)
    }

    /// The page the main area shows instead of the chat: the Chat tab's pages, and Agents and Archive
    /// in the Code tab too (plus a workspace's home and its start page); never the Design tab (its Archive row switches to the Chat tab first).
    func visibleChatDestination(designTab: Bool) -> ChatDestination? {
        guard !designTab, let chatDestination else { return nil }
        if surfaceMode.capabilities.showsChatProjects { return chatDestination == .codeStart ? nil : chatDestination }
        return chatDestination == .library ? nil : chatDestination
    }

    /// The archived chat projects the Archive page lists with the archived chats: Chat only (Code has none).
    func archivedProjectsShown(in store: ChatProjectStore) -> [ChatProject] {
        surfaceMode.capabilities.showsChatProjects ? store.archivedProjects : []
    }

    /// The project whose home is on screen, if one is.
    func visibleProjectHomeId(designTab: Bool) -> String? {
        visibleChatDestination(designTab: designTab) == .projectHome ? projectHomeId : nil
    }

    /// The sidebar rows under "Search": Library and Automations in Chat, Automations alone in Code.
    var chatDestinationRows: [ChatDestination] {
        surfaceMode.capabilities.showsChatProjects ? [.library, .agents] : [.agents]
    }
}

/// The main-area page for a destination (ContentView swaps it in for the chat).
struct ChatDestinationPage: View {
    let destination: ChatDestination

    var body: some View {
        switch destination {
        case .projectHome: ProjectHomeHost()
        case .codeStart: CodeStartPage()
        case .library: LibraryPage()
        case .agents: AgentsPage()
        case .archive: ArchivePage()
        }
    }
}

/// Page chrome shared by Library, Automations and Archive: prose heading, one line of
/// context, a trailing action, then the content in the composer column.
struct ChatDestinationScaffold<Accessory: View, Content: View>: View {
    let title: String
    var subtitle: String? = nil
    @ViewBuilder let accessory: () -> Accessory
    @ViewBuilder let content: () -> Content

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 24) {
                HStack(alignment: .bottom, spacing: 16) {
                    VStack(alignment: .leading, spacing: 8) {
                        Text(title)
                            .mokunText(.displayTitle)
                            .foregroundStyle(MokunTheme.ink)
                            .accessibilityAddTraits(.isHeader)
                        if let subtitle {
                            Text(subtitle)
                                .font(MokunType.chrome(MokunType.body))
                                .foregroundStyle(MokunTheme.inkSecondary)
                                .fixedSize(horizontal: false, vertical: true)
                        }
                    }
                    Spacer(minLength: 0)
                    accessory()
                }
                content()
            }
            .frame(maxWidth: MokunTheme.composerMaxWidth, alignment: .leading)
            .padding(.horizontal, 28)
            .padding(.top, 40)
            .padding(.bottom, 48)
            .windowAxisCentered()
        }
        .scrollIndicators(.automatic)
    }
}

/// The actions of a chat project, shared by the Chat sidebar's rows and the project home's header; a nil
/// closure hides its item.
struct ChatProjectMenuItems: View {
    let project: ChatProject
    var moves = ProjectMoveActions.none
    var onNewChat: (() -> Void)? = nil
    var onSettings: (() -> Void)? = nil
    /// Starts a new automation whose home is this project; nil hides the item.
    var onNewAutomation: (() -> Void)? = nil
    let onTogglePin: () -> Void
    var onReveal: (() -> Void)? = nil
    var onCopyPath: (() -> Void)? = nil
    var onArchive: (() -> Void)? = nil
    var onDelete: (() -> Void)? = nil

    var body: some View {
        if let onNewChat {
            Button(action: onNewChat) { Label("New chat in \(project.name)", systemImage: "plus") }
        }
        if let onSettings {
            Button(action: onSettings) { Label("Project Settings…", systemImage: "gearshape") }
        }
        if let onNewAutomation {
            Button(action: onNewAutomation) { Label("New automation in \(project.name)", systemImage: "bolt") }
        }
        Button(action: onTogglePin) {
            Label(
                project.isPinned ? String(localized: "Unpin") : String(localized: "Pin to top"),
                systemImage: project.isPinned ? "pin.slash" : "pin"
            )
        }
        ProjectMoveMenuItems(moves: moves)
        if let onReveal {
            Button(action: onReveal) { Label("Reveal project storage", systemImage: "folder") }
        }
        if let onCopyPath {
            Button(action: onCopyPath) { Label("Copy project storage path", systemImage: "doc.on.doc") }
        }
        if onArchive != nil || onDelete != nil { Divider() }
        if let onArchive {
            Button(action: onArchive) { Label("Archive project", systemImage: "archivebox") }
        }
        if let onDelete {
            Button(role: .destructive, action: onDelete) { Label("Delete project…", systemImage: "trash") }
        }
    }
}
