import CoreGraphics
import Foundation

extension SessionSummary {
    /// A chat of a Design-tab project: not a chat row of the phone, its pages are on the Designs page.
    var isDesignProject: Bool { projectDesign == true }
}

/// The project a draft chat starts in; nil on the draft means no project.
struct DraftProject: Hashable {
    let id: String
    let name: String
    let icon: String?
    let color: String?
    let workspaceRoot: String?

    init(_ group: ChatProjectGroup) {
        id = group.id
        name = group.name
        icon = group.icon
        color = group.color
        workspaceRoot = group.workspaceRoot
    }
}

/// A chat the Mac does not know yet: the first send creates it. Opening the app or tapping New chat
/// never creates a server chat.
struct DraftChat: Equatable, Identifiable {
    let id: UUID
    var project: DraftProject?
    var incognito: Bool
    /// Set on a code chat's draft: it starts in this repo, on that repo's own runtime, and is never incognito.
    var codeProject: CodeProject?

    init(project: DraftProject? = nil, incognito: Bool = false, codeProject: CodeProject? = nil, id: UUID = UUID()) {
        self.id = id
        self.project = project
        self.incognito = incognito
        self.codeProject = codeProject
    }
}

/// What the main screen shows.
enum ChatTarget: Equatable {
    case draft(DraftChat)
    case chat(SessionSummary)

    /// Stable while the same chat stays on screen, so the composer keeps its text. A draft that moves to
    /// another repo's runtime is a new view: it is bound to that runtime's client.
    var viewId: String {
        switch self {
        case .draft(let draft):
            return ChatDraftPolicy.placeholderId(draft) + (draft.codeProject.map { "-\($0.projectId)" } ?? "")
        case .chat(let session): return session.id
        }
    }
}

/// Where a draft starts: a chat project (nil: no project) or a repo's code runtime.
enum DraftDestination: Equatable {
    case chat(DraftProject?)
    case code(CodeProject)
}

/// What the composer holds when its draft moves to another surface; the new view starts with it.
struct DraftCarry: Equatable {
    var text = ""
    var attachments: [DraftAttachment] = []

    /// Uploads belong to the runtime that took them, so the new surface uploads again.
    var forNewSurface: DraftCarry {
        var copy = self
        copy.attachments = attachments.map { item in
            var fresh = item
            fresh.uploadedId = nil
            return fresh
        }
        return copy
    }
}

/// The one picker of a draft: chat projects, then (when the Mac allows code chats) the repos.
struct DraftPickerLayout: Equatable {
    let chatProjects: [DraftProject]
    /// Repos shown directly, in the order the runtime sent them (most recently used first).
    let repos: [CodeProject]
    /// The rest, behind a "More" submenu.
    let moreRepos: [CodeProject]

    /// Repos listed before the rest fold into "More" (a menu stays glanceable).
    static let visibleRepos = 8

    static func make(projects: [ChatProjectGroup], code: CodeProjectsReply) -> DraftPickerLayout {
        let repos = code.showsInDrawer ? code.projects : []
        return DraftPickerLayout(
            chatProjects: ChatDraftPolicy.projectChoices(projects),
            repos: Array(repos.prefix(visibleRepos)), moreRepos: Array(repos.dropFirst(visibleRepos)))
    }
}

enum ChatDraftPolicy {
    /// The draft after the picker chose `destination`: a repo makes it a code draft (never incognito), a chat
    /// project makes it a chat draft again. The composer is not part of the draft; `DraftCarry` moves it.
    static func retarget(_ draft: DraftChat, to destination: DraftDestination) -> DraftChat {
        var next = draft
        switch destination {
        case .chat(let project):
            next.project = project
            next.codeProject = nil
        case .code(let repo):
            next.project = nil
            next.codeProject = repo
            next.incognito = false
        }
        return next
    }

    /// The picker's title: the repo of a code draft, else the chat project, else `generic` (the chats without a project).
    static func pickerTitle(_ draft: DraftChat, generic: String) -> String {
        draft.codeProject?.name ?? draft.project?.name ?? generic
    }

    /// The chat projects a draft may start in besides no project (a draft whose project is nil). Design
    /// projects never qualify, nor does an archived one.
    static func projectChoices(_ projects: [ChatProjectGroup]) -> [DraftProject] {
        projects.filter { !$0.archived && !$0.sessions.contains(where: \.isDesignProject) }.map(DraftProject.init)
    }

    /// The `createSession` arguments (chat surface; a code draft is created on its repo's surface, by repo only): a chat without a project sends no project id, an incognito chat sends no project at all.
    static func createRequest(for draft: DraftChat) -> (chatProjectId: String?, incognito: Bool) {
        draft.incognito ? (nil, true) : (draft.project?.id, false)
    }

    static func placeholderId(_ draft: DraftChat) -> String { "draft-\(draft.id.uuidString)" }

    /// The row the chat view reads its project and MCP selection from while no server chat exists.
    static func placeholder(for draft: DraftChat, genericRoot: String?) -> SessionSummary {
        if let code = draft.codeProject {
            return SessionSummary(
                id: placeholderId(draft), title: nil, projectName: code.name, messageCount: 0,
                updatedAt: nil, projectId: code.projectId, workspaceRoot: nil, kind: "code",
                projectIcon: nil, projectColor: nil, projectPinned: nil)
        }
        return SessionSummary(
            id: placeholderId(draft), title: nil, projectName: draft.project?.name, messageCount: 0,
            updatedAt: nil, projectId: draft.project?.id,
            workspaceRoot: draft.project == nil ? genericRoot : draft.project?.workspaceRoot, kind: "chat",
            projectIcon: draft.project?.icon, projectColor: draft.project?.color, projectPinned: nil
        )
    }
}

enum ChatShellPolicy {
    /// The code chat the main screen shows, if it shows one: a code chat is read on its repo's own surface,
    /// which this client never focuses, so the shell is what says the user is looking at it.
    static func shownCodeSessionId(_ target: ChatTarget) -> String? {
        if case .chat(let session) = target, session.isCode { return session.id }
        return nil
    }

    /// Where a tapped notification goes: the chat's row in the list, which opens a code chat on its repo's
    /// own surface like any tap on it; nil while the list does not hold it (the caller refreshes once).
    static func notificationTarget(sessionId: String, sessions: [SessionSummary]) -> ChatTarget? {
        sessions.first { $0.id == sessionId }.map(ChatTarget.chat)
    }

    /// The open chat left the list (deleted) or was archived: the main screen falls back to a new draft.
    static func chatLeftList(id: String, old: [SessionSummary], new: [SessionSummary]) -> Bool {
        guard old.contains(where: { $0.id == id }) else { return false }
        guard let now = new.first(where: { $0.id == id }) else { return true }
        return now.isArchived
    }

    /// The question about leaving closed and the screen is not where it asked to go: the person stayed.
    static func declinedLeaving(pending: ChatTarget?, new: ChatTarget?, current: ChatTarget) -> Bool {
        guard let pending, new == nil else { return false }
        return current != pending
    }

    /// Switching away from an incognito chat deletes it, so it asks first; staying on it asks nothing.
    static func asksBeforeLeaving(current: ChatTarget, next: ChatTarget, currentIsIncognito: Bool) -> Bool {
        currentIsIncognito && current != next
    }
}

/// The drawer's geometry and gesture rules. Pure: the shell feeds it points and reads booleans.
/// The drawer lies behind the chat: opening slides the chat aside as a rounded card at full height.
enum DrawerGesture {
    static let widthFraction: CGFloat = 0.84
    /// A drag that starts in this share of the screen, from the left, may open the drawer.
    static let openZoneFraction: CGFloat = 0.35
    /// The chat card's corner at full open, near the phone's own screen corner. @provenance design
    static let cardRadius: CGFloat = 44
    /// How far behind the card the drawer starts, as a share of its width, so it drifts in under the card. @provenance design
    static let drawerParallax: CGFloat = 0.25
    /// A drag counts as horizontal when it travels this much further across than down.
    static let horizontalBias: CGFloat = 1.5
    static let minimumTravel: CGFloat = 12

    static func width(container: CGFloat) -> CGFloat { container * widthFraction }

    static func isHorizontal(_ translation: CGSize) -> Bool {
        abs(translation.width) > minimumTravel && abs(translation.width) > abs(translation.height) * horizontalBias
    }

    static func opens(startX: CGFloat, translation: CGSize, container: CGFloat) -> Bool {
        startX <= container * openZoneFraction && translation.width > 0 && isHorizontal(translation)
    }

    /// Content that scrolls sideways under the finger and can still scroll toward its start (a table, a
    /// code block, a chip row) keeps a rightward drag for itself. At its start, or when it fits, the drag
    /// opens the drawer as it would anywhere else.
    static func contentKeepsRightwardDrag(
        offsetX: CGFloat, leadingInset: CGFloat, contentWidth: CGFloat, viewportWidth: CGFloat
    ) -> Bool {
        contentWidth > viewportWidth + edgeSlack && offsetX > -leadingInset + edgeSlack
    }

    /// Sub-point offsets a settled scroll view rests at; not room to scroll. @provenance design
    static let edgeSlack: CGFloat = 1

    /// Rows in the drawer carry no swipes, so a leftward drag anywhere closes it.
    static func closes(translation: CGSize) -> Bool {
        translation.width < 0 && isHorizontal(translation)
    }

    /// Who owns a drag: the drawer or the content under the finger. Decided once, as soon as the drag
    /// has moved `minimumTravel` along either axis, so a scroll never turns into a drawer drag midway
    /// and a drawer drag never scrolls the list behind it.
    enum Owner: Equatable { case undecided, drawer, content }

    static func owner(open: Bool, startX: CGFloat, translation: CGSize, container: CGFloat) -> Owner {
        guard max(abs(translation.width), abs(translation.height)) > minimumTravel else { return .undecided }
        let drawer = open
            ? closes(translation: translation)
            : opens(startX: startX, translation: translation, container: container)
        return drawer ? .drawer : .content
    }

    /// The drawer's offset at `progress`: a quarter of its width behind, settling at 0 when open.
    static func drawerOffset(progress: Double, width: CGFloat) -> CGFloat {
        -width * drawerParallax * (1 - CGFloat(progress))
    }

    /// 0 closed … 1 open while the finger moves.
    static func progress(open: Bool, drag: CGFloat, width: CGFloat) -> Double {
        guard width > 0 else { return 0 }
        let position = (open ? width : 0) + drag
        return Double(min(max(position / width, 0), 1))
    }

    /// Where the drawer settles when the finger lifts: by its projected end, past the middle.
    static func settlesOpen(open: Bool, predictedTravel: CGFloat, width: CGFloat) -> Bool {
        (open ? width : 0) + predictedTravel > width / 2
    }
}
