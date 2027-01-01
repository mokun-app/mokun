// ChatDestination.swift
// Destinations: the pages shown in the main area in place of the chat (Library, Automations, Skills and
// Connectors rows under "New chat", a project's home from its sidebar row, Archive from the list's end).

import SwiftUI

/// A page shown in the main area instead of the chat. Skills and Connectors are the app's own lists and switches;
/// the rest of the app's settings stay a dialog.
enum ChatDestination: String, CaseIterable, Identifiable, Hashable {
    /// One chat project's home (`MokunAppState.projectHomeId`); reached from the project's sidebar row, never a nav row.
    case projectHome
    /// The Code tab with no workspace open: a prompt box and the folder it starts in (`MokunAppState.showCodeStart`).
    case codeStart
    case library
    case agents
    case skills
    case connectors
    /// Reached from the list-end row and the palette, never from a nav row.
    case archive

    var id: String { rawValue }

    var title: String {
        switch self {
        case .projectHome: return String(localized: "Project")
        case .codeStart: return String(localized: "New chat")
        case .library: return String(localized: "Library", comment: "Promoted chat files")
        case .agents: return String(localized: "Automations", comment: "Saved recipes that run on request, on a schedule or when a file arrives")
        case .skills: return String(localized: "Skills & Plugins", comment: "Sidebar row and page: ready-made know-how")
        case .connectors: return String(localized: "Connectors", comment: "Sidebar row and page: apps and services Mokun can use")
        case .archive: return String(localized: "archive.title")
        }
    }

    /// Skills and Connectors speak for the app, on every tab and whichever project is open behind the page
    /// (`ContentView.paneScope`): their switches and lists are the app's, a project only deviates from them.
    var speaksForApp: Bool { self == .skills || self == .connectors }

    /// The page a project-less entry point for `pane` lands on; nil for panes without an app page.
    static func appPage(for pane: CustomizePane?) -> ChatDestination? {
        switch pane {
        case .skills: return .skills
        case .mcp: return .connectors
        default: return nil
        }
    }

    var systemImage: String {
        switch self {
        case .projectHome: return "folder"
        case .codeStart: return "square.and.pencil"
        case .library: return "books.vertical"
        case .agents: return "bolt"
        case .skills: return MokunSymbol.skill
        case .connectors: return MokunSymbol.mcp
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

    /// Skills or Connectors from outside the page (a Settings window, a card, a menu): the window closes.
    func presentAppPage(_ destination: ChatDestination) {
        setChatDestination(destination)
        dismissModal()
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

    /// The home of another workspace has nothing to show once `root`'s runtime is the window's: its chat takes over.
    func leaveCodeHome(unlessOf root: URL) {
        guard chatDestination == .projectHome, projectHomeKind == .code,
              projectHomeId != SessionListCatalog.standardizedRoot(root.path) else { return }
        showChat()
    }

    /// The page the main area shows instead of the chat: the Chat tab's pages, and Agents, Skills, Connectors
    /// and Archive in the Code tab too (plus a workspace's home and its start page); never the Design tab (its Archive row switches to the Chat tab first).
    /// A home stays open across a tab switch but shows only on the surface of its kind: the other surface shows
    /// its chat, and switching back finds the home again.
    func visibleChatDestination(designTab: Bool) -> ChatDestination? {
        guard !designTab, let chatDestination else { return nil }
        if chatDestination == .projectHome, projectHomeKind != surfaceMode.projectKind { return nil }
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

    /// The project folder or chat's own copy the Code tab's files and changes come from. The project
    /// home speaks for the project folder, whatever chat is open behind it.
    func shownFiles(of scope: SessionScope?) -> (root: String, profile: ExplorerProfile)? {
        guard let scope else { return nil }
        guard let copy = scope.workingCopyRoot, visibleProjectHomeId(designTab: false) == nil else {
            return (scope.workspaceRoot, .workspace)
        }
        return (copy, .workingCopy)
    }

    /// The sidebar rows under "Search": Library first in Chat, then Automations, Skills and Connectors in both.
    var chatDestinationRows: [ChatDestination] {
        (surfaceMode.capabilities.showsChatProjects ? [.library] : []) + [.agents, .skills, .connectors]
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
        case .skills: SkillsPage()
        case .connectors: ConnectorsPage()
        case .archive: ArchivePage()
        }
    }
}

/// Page chrome shared by Library, Automations, Skills, Connectors and Archive: prose heading, one line of
/// context, a trailing action, then the content in the composer column. A page whose content scrolls
/// itself (`scrolls: false`) gets the column's full height instead of a scroll view around it.
struct ChatDestinationScaffold<Accessory: View, Content: View>: View {
    let title: String
    var subtitle: String? = nil
    var scrolls = true
    @ViewBuilder let accessory: () -> Accessory
    @ViewBuilder let content: () -> Content

    var body: some View {
        if scrolls {
            ScrollView { column.windowAxisCentered() }.scrollIndicators(.automatic)
        } else {
            column.frame(maxHeight: .infinity, alignment: .top).windowAxisCentered()
        }
    }

    private var column: some View {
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
        .padding(.bottom, scrolls ? 48 : 0)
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
