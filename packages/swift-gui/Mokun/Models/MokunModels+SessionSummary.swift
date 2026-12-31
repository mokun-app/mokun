// Models/MokunModels+SessionSummary.swift
// Session summary model, split out of MokunModels+Settings.swift.

import Foundation

/// The pull request a run was started for, and what happened on it.
struct SessionRunPullRequest: Codable, Equatable {
    let number: Int
    let title: String
    /// `AgentPullRequestOccasion` values, kept open so a newer runtime still decodes.
    let occasions: [String]
}

/// Which agent started a chat and how (`session-run-origin.ts`). Absent on chats the user started.
struct SessionRunOrigin: Codable, Equatable {
    let agent: String
    /// "mention" | "schedule" | "folder" | "pull_request" | "manual" | "test" — kept open so a newer runtime still decodes.
    let trigger: String
    /// ISO time of the occurrence a schedule run was made for.
    let scheduledFor: String?
    /// ISO time the run started; with `scheduledFor` it tells "caught up" from on time.
    var startedAt: String? = nil
    /// A preview: built-in writes were only listed.
    var dryRun: Bool? = nil
    /// Paths of the new files a folder run was started for.
    var newFiles: [String]? = nil
    var pullRequest: SessionRunPullRequest? = nil
    /// What was typed after `@name`, or what an outside start sent.
    var extraText: String? = nil
}

/// Where an imported chat came from (`SessionMeta.importedFrom`): the assistant and the import batch.
struct SessionImportOrigin: Codable, Equatable {
    let app: String
    let batchId: String

    var assistant: ImportApp { ImportApp(rawValue: app) ?? .other }
}

struct SessionSummary: Codable, Identifiable, Equatable {
    let id: String
    let title: String?          // auto-generated from first message
    /// Epoch timestamp from the runtime (`Date.now()` → milliseconds).
    /// Synthetic rows must also use milliseconds so sidebar recency
    /// sort stays comparable (seconds would always sink below every real chat).
    let updatedAt: TimeInterval
    let messageCount: Int?
    let projectName: String?
    let workspaceRoot: String?
    /// WS-K — git branch when session is bound to a worktree checkout.
    let gitBranch: String?
    let worktreePath: String?
    /// Filing from the runtime (`session-list-filing.ts`, ms epoch). Archived
    /// chats leave the main list; pinned ones lead it. The runtime sends rows in
    /// the one sidebar order — the client renders it.
    let archivedAt: TimeInterval?
    let pinnedAt: TimeInterval?
    /// Set on agent run chats; `openedAt` (ISO) is the first time the user opened one.
    let origin: SessionRunOrigin?
    let openedAt: String?
    /// The chat project the row belongs to, from `listSessions({ scope: "all" })` only: the project's id
    /// (`default-chat` is the shared space) and the look it carries (`projectName` above).
    let projectId: String?
    let projectIcon: String?
    let projectColor: String?
    let projectPinned: Bool?
    /// The start of the newest answer as one plain line (runtime `preview`); nil when the chat has none.
    let preview: String?
    /// Set on chats an import brought in; they are read-only and continue as a new chat.
    let importedFrom: SessionImportOrigin?

    var isArchived: Bool { archivedAt != nil }
    var isPinned: Bool { pinnedAt != nil }

    enum CodingKeys: String, CodingKey {
        case id, title, updatedAt, messageCount, projectName, workspaceRoot, gitBranch, worktreePath
        case archivedAt, pinnedAt, origin, openedAt
        case projectId, projectIcon, projectColor, projectPinned, preview, importedFrom
    }

    init(
        id: String,
        title: String?,
        updatedAt: TimeInterval,
        messageCount: Int?,
        projectName: String?,
        workspaceRoot: String?,
        gitBranch: String? = nil,
        worktreePath: String? = nil,
        archivedAt: TimeInterval? = nil,
        pinnedAt: TimeInterval? = nil,
        origin: SessionRunOrigin? = nil,
        openedAt: String? = nil,
        projectId: String? = nil,
        projectIcon: String? = nil,
        projectColor: String? = nil,
        projectPinned: Bool? = nil,
        preview: String? = nil,
        importedFrom: SessionImportOrigin? = nil
    ) {
        self.id           = id
        self.title        = title
        self.updatedAt    = updatedAt
        self.messageCount = messageCount
        self.projectName  = projectName
        self.workspaceRoot = workspaceRoot
        self.gitBranch    = gitBranch
        self.worktreePath = worktreePath
        self.archivedAt   = archivedAt
        self.pinnedAt     = pinnedAt
        self.origin       = origin
        self.openedAt     = openedAt
        self.projectId    = projectId
        self.projectIcon  = projectIcon
        self.projectColor = projectColor
        self.projectPinned = projectPinned
        self.preview = preview
        self.importedFrom = importedFrom
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        id            = try c.decode(String.self,       forKey: .id)
        title         = try? c.decode(String.self,       forKey: .title)
        updatedAt     = try c.decode(TimeInterval.self,  forKey: .updatedAt)
        messageCount  = try? c.decode(Int.self,          forKey: .messageCount)
        projectName   = try? c.decode(String.self,       forKey: .projectName)
        workspaceRoot = try? c.decode(String.self,       forKey: .workspaceRoot)
        gitBranch     = try? c.decode(String.self,       forKey: .gitBranch)
        worktreePath  = try? c.decode(String.self,       forKey: .worktreePath)
        archivedAt    = try? c.decode(TimeInterval.self, forKey: .archivedAt)
        pinnedAt      = try? c.decode(TimeInterval.self, forKey: .pinnedAt)
        origin        = try? c.decode(SessionRunOrigin.self, forKey: .origin)
        openedAt      = try? c.decode(String.self,       forKey: .openedAt)
        projectId     = try? c.decode(String.self,       forKey: .projectId)
        projectIcon   = try? c.decode(String.self,       forKey: .projectIcon)
        projectColor  = try? c.decode(String.self,       forKey: .projectColor)
        projectPinned = try? c.decode(Bool.self,         forKey: .projectPinned)
        preview       = (try? c.decode(String.self,      forKey: .preview))?.nilIfEmpty
        importedFrom  = try? c.decode(SessionImportOrigin.self, forKey: .importedFrom)
    }

    /// Current time in the same unit the runtime writes (`Date.now()` ms).
    static var nowMillis: TimeInterval {
        Date().timeIntervalSince1970 * 1000
    }

    /// Comparable recency across runtime ms and any legacy Swift-second values.
    var recencyMillis: TimeInterval {
        updatedAt > 1_000_000_000_000 ? updatedAt : updatedAt * 1000
    }

    var updatedDate: Date {
        Date(timeIntervalSince1970: recencyMillis / 1000)
    }

    func touchingRecency(
        now: TimeInterval = SessionSummary.nowMillis,
        messageCount: Int? = nil
    ) -> SessionSummary {
        copy(updatedAt: now, messageCount: messageCount ?? self.messageCount)
    }

    /// Optimistic copy after an archive / pin request; the next list refresh
    /// replaces it with the runtime's row (its timestamp and order).
    func filed(archived: Bool? = nil, pinned: Bool? = nil, now: TimeInterval = SessionSummary.nowMillis) -> SessionSummary {
        copy(
            archivedAt: archived.map { $0 ? (archivedAt ?? now) : nil } ?? archivedAt,
            pinnedAt: pinned.map { $0 ? (pinnedAt ?? now) : nil } ?? pinnedAt
        )
    }

    /// The row after a rename the runtime confirmed.
    func renamed(_ newTitle: String, now: TimeInterval = SessionSummary.nowMillis) -> SessionSummary {
        copy(title: newTitle, updatedAt: now)
    }

    /// The row as the list shows it once the runtime moved the chat into `project`.
    func moved(to project: ChatProject, root: String) -> SessionSummary {
        SessionSummary(
            id: id, title: title, updatedAt: updatedAt, messageCount: messageCount, projectName: project.name,
            workspaceRoot: root, gitBranch: gitBranch, worktreePath: worktreePath, archivedAt: archivedAt,
            pinnedAt: pinnedAt, origin: origin, openedAt: openedAt, projectId: project.id,
            projectIcon: project.icon, projectColor: project.color, projectPinned: project.isPinned ? true : nil, preview: preview,
            importedFrom: importedFrom
        )
    }

    private func copy(
        title: String? = nil,
        updatedAt: TimeInterval? = nil,
        messageCount: Int? = nil,
        archivedAt: TimeInterval?? = nil,
        pinnedAt: TimeInterval?? = nil
    ) -> SessionSummary {
        SessionSummary(
            id: id,
            title: title ?? self.title,
            updatedAt: updatedAt ?? self.updatedAt,
            messageCount: messageCount ?? self.messageCount,
            projectName: projectName,
            workspaceRoot: workspaceRoot,
            gitBranch: gitBranch,
            worktreePath: worktreePath,
            archivedAt: archivedAt ?? self.archivedAt,
            pinnedAt: pinnedAt ?? self.pinnedAt,
            origin: origin,
            openedAt: openedAt,
            projectId: projectId,
            projectIcon: projectIcon,
            projectColor: projectColor,
            projectPinned: projectPinned,
            preview: preview,
            importedFrom: importedFrom
        )
    }

    /// The runtime's sidebar comparator (`compareSessionListOrder`), for the rows this client changes before
    /// the next list arrives: active before archived, archived by archive time, active ones pinned first and
    /// then by recency, ties by `id` ascending. `contracts/session-list-order.json` pins both.
    static func precedesInSidebar(_ left: SessionSummary, _ right: SessionSummary) -> Bool {
        if left.isArchived != right.isArchived { return right.isArchived }
        if let leftFiled = left.archivedAt, let rightFiled = right.archivedAt {
            return leftFiled == rightFiled ? left.id < right.id : leftFiled > rightFiled
        }
        if left.isPinned != right.isPinned { return left.isPinned }
        return left.recencyMillis == right.recencyMillis
            ? left.id < right.id
            : left.recencyMillis > right.recencyMillis
    }
}
