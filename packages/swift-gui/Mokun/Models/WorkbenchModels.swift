import Foundation

// Wire models of the workbench scalars (runtime `ipc/workspace-git-strip.ts`,
// `tools/browser-pane/browser-pane-types.ts`, `agent/presentation/conversation-outline.ts`).
// The runtime decides every value; the client only renders them. Closed string
// sets stay `String` on the wire so a newer runtime value never fails a decode.

// MARK: - Git strip

struct GitStripSnapshot: Codable, Hashable, Sendable {
    let root: String
    let repoName: String
    /// Nil when HEAD is detached.
    let branch: String?
    let additions: Int
    let deletions: Int
    let changedFiles: Int
    let hasRemote: Bool
    /// Commits not on the upstream yet; nil without an upstream.
    let ahead: Int?
    let ghAvailable: Bool
    let pullRequest: GitPullRequestStatus?
}

struct GitPullRequestStatus: Codable, Hashable, Sendable {
    let number: Int
    let url: String
    let title: String
    /// `open` / `draft` / `merged` / `closed`.
    let state: String
    let branch: String
    let checks: GitPullRequestChecks

    var isOpenOrDraft: Bool { state == "open" || state == "draft" }
}

struct GitPullRequestChecks: Codable, Hashable, Sendable {
    /// `none` / `pending` / `passing` / `failing`.
    let state: String
    let total: Int
    let passed: Int
    let failed: Int
    let pending: Int
    let failing: [GitFailingCheck]
}

struct GitFailingCheck: Codable, Hashable, Sendable {
    let name: String
    var url: String? = nil
}

// MARK: - Browser pane

struct BrowserPaneViewport: Codable, Hashable, Sendable {
    let width: Double
    let height: Double
}

struct BrowserPaneLastAction: Codable, Hashable, Sendable {
    /// `agent` / `user`.
    let actor: String
    let label: String
    /// Epoch milliseconds.
    let at: Double
    /// How long ago it ran by the runtime's clock when the state was built.
    var ageMs: Double? = nil

    var withoutAge: BrowserPaneLastAction { BrowserPaneLastAction(actor: actor, label: label, at: at) }
}

/// One tab of the pane's browser; `active` is the one shown and driven.
struct BrowserPaneTab: Codable, Hashable, Sendable, Identifiable {
    let id: String
    let title: String
    let url: String
    let active: Bool
    /// The renderer crashed; `reload` reopens the tab.
    var crashed: Bool? = nil
    /// The page's icon as a `data:` URL of a small raster image (`BrowserFavicon`).
    var favicon: String? = nil

    /// Title, else host, else "New tab" (blank page).
    var displayTitle: String {
        if !title.isEmpty { return title }
        if let host = URL(string: url)?.host, !host.isEmpty { return host }
        return String(localized: "New tab")
    }
}

struct BrowserPaneState: Codable, Hashable, Sendable {
    let url: String
    let title: String
    let loading: Bool
    let canGoBack: Bool
    let canGoForward: Bool
    let viewport: BrowserPaneViewport
    /// The active tab is shown as another device or colour scheme (the agent's
    /// `viewport` action); `viewport` is then the emulated size. The user
    /// resets it with `browserPaneNavigate` `resetEmulation`.
    var emulation: BrowserPaneEmulation? = nil
    /// Open tabs in order; nil from a runtime without tabs.
    var tabs: [BrowserPaneTab]? = nil
    /// The user is picking an element (`browserPanePick`); absent = not picking.
    var picking: Bool? = nil
    /// Rises when the agent opens a page while no client watches the pane.
    var revealSeq: Int? = nil
    var lastAction: BrowserPaneLastAction? = nil
    /// Sign-ins from the user's own browsers: `offer` = ask now, `available` =
    /// from the menu; nil where the pane keeps none (incognito chats).
    var cookieImport: String? = nil
    /// What the active tab asks of the browser's own UI (dialog, passkey,
    /// dropdown list, file chooser); answered with `browserPanePrompt`.
    var prompt: BrowserPanePrompt? = nil
    /// The active tab's navigation stopped at an untrusted certificate; the
    /// user answers with `browserPaneNavigate` `proceedUnsafe` / `dismissWarning`.
    var certificate: BrowserPaneCertificate? = nil
    /// Page zoom factor (1.25 = 125 %); absent at 100 %.
    var zoom: Double? = nil
    /// The agent is running an action right now.
    var agentActing: Bool? = nil
    /// The tab the agent works in while `agentActing`; its tab carries the Agent badge.
    var agentTabId: String? = nil
    /// Where the agent is about to act; the cursor and target frame follow it.
    var agentIntent: BrowserPaneAgentIntent? = nil
    /// The user drives ("Selbst steuern"): the agent's next page call waits for "Weiter".
    var userDriving: Bool? = nil
    /// The last navigation failed; the page shows an error view.
    var loadError: BrowserPaneLoadError? = nil
    var downloads: [BrowserPaneDownload]? = nil
    /// Rises whenever the active tab's console or network log changes.
    var logRevision: Int? = nil
    /// A picture of the active tab from before the agent's first write, when one was kept.
    var baseline: BrowserPaneBaseline? = nil

    /// Equality that ignores the action's age, which changes with every read.
    func equalsIgnoringActionAge(_ other: BrowserPaneState?) -> Bool {
        guard let other else { return false }
        var a = self
        var b = other
        a.lastAction = a.lastAction?.withoutAge
        b.lastAction = b.lastAction?.withoutAge
        a.agentIntent = a.agentIntent?.withoutAge
        b.agentIntent = b.agentIntent?.withoutAge
        return a == b
    }

    var activeTabCrashed: Bool { tabs?.first(where: \.active)?.crashed == true }
}

/// The kept "before" of the active tab (`browserPaneCompareBefore` compares it with the page now).
struct BrowserPaneBaseline: Codable, Hashable, Sendable {
    /// Epoch milliseconds the picture was taken.
    let at: Double
    let device: String?
}

struct BrowserPaneLoadError: Codable, Hashable, Sendable {
    let url: String
    let message: String
    var code: String? = nil
    /// The dev-server task of this chat that serves the failed address.
    var task: BrowserPaneLoadTask? = nil
}

/// The task behind a load error on a dev-server port: its state and last log lines.
struct BrowserPaneLoadTask: Codable, Hashable, Sendable {
    let taskId: String
    let command: String
    /// `running` / `exited`.
    let status: String
    var exitCode: Int? = nil
    var signal: String? = nil
    var log: [String]? = nil

    var isRunning: Bool { status == "running" }
}

struct BrowserPaneDownload: Codable, Hashable, Sendable, Identifiable {
    let id: String
    let name: String
    /// `running` / `done` / `failed`.
    let state: String
    var bytes: Int? = nil
    var path: String? = nil
    var error: String? = nil
}

/// What the active tab is shown as (runtime `BrowserPaneEmulationStatus`).
/// `device` comes with the CSS-px size; a colour scheme alone has neither.
struct BrowserPaneEmulation: Codable, Hashable, Sendable {
    /// `mobile` / `tablet` / `custom`.
    var device: String? = nil
    var width: Int? = nil
    var height: Int? = nil
    /// `light` / `dark`.
    var colorScheme: String? = nil

    /// "Mobile · 375×812 · Dark" — what the pane's indicator reads.
    var summary: String {
        var parts: [String] = []
        switch device {
        case "mobile": parts.append(String(localized: "Mobile"))
        case "tablet": parts.append(String(localized: "Tablet"))
        default: break
        }
        if device != nil, let width, let height { parts.append("\(width)×\(height)") }
        switch colorScheme {
        case "dark": parts.append(String(localized: "Dark"))
        case "light": parts.append(String(localized: "Light"))
        default: break
        }
        return parts.joined(separator: " · ")
    }

    var symbolName: String {
        switch device {
        case "mobile": "iphone"
        case "tablet": "ipad"
        case "custom": "macwindow"
        default: "circle.lefthalf.filled"
        }
    }
}

/// A navigation the browser refused over its TLS certificate
/// (runtime `BrowserPaneCertificateWarning`).
struct BrowserPaneCertificate: Codable, Hashable, Sendable {
    /// Host (and port when not the default) the certificate was presented for.
    let host: String
    /// `untrusted` / `hostname` / `expired` / `other`.
    let kind: String
    /// Chromium's error name, e.g. `ERR_CERT_AUTHORITY_INVALID`.
    let code: String
    /// False for errors no user may accept: the page stays closed.
    let canProceed: Bool
}

/// One option of a page's dropdown list.
struct BrowserPaneSelectOption: Codable, Hashable, Sendable {
    let label: String
    let disabled: Bool
    /// `<optgroup>` label.
    var group: String? = nil
}

/// A box in viewport CSS px.
struct BrowserPaneRect: Codable, Hashable, Sendable {
    let x: Double
    let y: Double
    let width: Double
    let height: Double
}

/// A page prompt (runtime `browser-pane-prompts.ts`): `kind` = `dialog` |
/// `passkey` | `select` | `file`; `site` is the asking page's host.
struct BrowserPanePrompt: Codable, Hashable, Sendable, Identifiable {
    let id: String
    let kind: String
    let site: String
    /// dialog: `alert` / `confirm` / `prompt` / `beforeunload`.
    var dialog: String? = nil
    var message: String? = nil
    var defaultValue: String? = nil
    /// passkey: `sign_in` / `create`.
    var operation: String? = nil
    /// select: the list, the current choice and the `<select>` box.
    var options: [BrowserPaneSelectOption]? = nil
    var selected: Int? = nil
    var anchor: BrowserPaneRect? = nil
    /// file: several files allowed; the input's `accept` list.
    var multiple: Bool? = nil
    var accept: String? = nil
    /// auth: the server's own realm text.
    var realm: String? = nil
}

// MARK: Browser cookie import (`browserPaneCookies`)

/// One browser profile on this Mac the pane can import sign-ins from.
struct BrowserCookieSource: Codable, Hashable, Sendable, Identifiable {
    let id: String
    let browser: String
    let browserName: String
    /// The profile's own name ("Mein Chrome"); empty when the browser has none.
    let profileName: String
    /// The app's bundle id, for its icon.
    var bundleId: String? = nil
}

/// The pane's shared sign-ins: "stay signed in" and what it holds.
struct BrowserCookieStatus: Codable, Hashable, Sendable {
    let persist: Bool
    let persistAvailable: Bool
    let cookies: Int
    let sites: Int
}

/// One website of a scan, for the user's selection.
struct BrowserCookieSite: Codable, Hashable, Sendable, Identifiable {
    let site: String
    let cookies: Int
    var id: String { site }
}

/// Any `browserPaneCookies` answer — names, sites and counts, never a cookie value.
struct BrowserCookieAnswer: Decodable, Sendable {
    struct Imported: Decodable, Hashable, Sendable {
        let cookies: Int
        let sites: Int
    }

    let success: Bool
    var error: String? = nil
    var code: String? = nil
    var sources: [BrowserCookieSource]? = nil
    var status: BrowserCookieStatus? = nil
    var token: String? = nil
    var sites: [BrowserCookieSite]? = nil
    var unreadable: Int? = nil
    var imported: Imported? = nil

    static func failure(_ reason: String) -> BrowserCookieAnswer {
        BrowserCookieAnswer(success: false, error: reason)
    }

    static func parse(_ raw: Any?) -> BrowserCookieAnswer {
        guard let dict = raw as? [String: Any],
              let data = try? JSONSerialization.data(withJSONObject: dict),
              let answer = try? JSONDecoder().decode(BrowserCookieAnswer.self, from: data)
        else { return .failure(String(localized: "The runtime sent no result.")) }
        return answer
    }
}

/// Head of one screencast frame from `GET /api/browser-pane/frame`; the image
/// bytes travel beside it (`BrowserPaneFrameRead`). `width` / `height` are CSS
/// px — the viewport sent with `browserPaneResize`, the input space — while
/// the image itself has device pixels.
struct BrowserPaneFrame: Codable, Hashable, Sendable {
    let seq: Int
    /// `image/jpeg` while the page moves, `image/png` once it is still.
    let mime: String
    let width: Double
    let height: Double
    let url: String
    let title: String
}

// MARK: - Conversation outline

struct ConversationOutline: Codable, Hashable, Sendable {
    let entries: [ConversationOutlineEntry]
}

struct ConversationOutlineEntry: Codable, Hashable, Sendable, Identifiable {
    /// Message to scroll to (a chapter's tool row, or a user message).
    let anchorMessageId: String
    let title: String
    var summary: String? = nil
    /// `chapter` / `request`.
    let kind: String

    var id: String { anchorMessageId }
    var isChapter: Bool { kind == "chapter" }
}

/// `presentation.chapter` on the `mark_chapter` tool row.
struct ChapterPresentation: Codable, Hashable, Sendable {
    let title: String
    var summary: String? = nil
}

/// `presentation.sideTask` on the `suggest_side_task` tool row.
struct SideTaskPresentation: Codable, Hashable, Sendable {
    let title: String
    let summary: String
    let prompt: String
    /// `offered` / `started` / `dismissed`.
    let status: String
    var sessionId: String? = nil
}

/// The runtime's `agentsStatus` state field (`agent/agent-runs/agents-wire.ts` `AgentsStatusWire`).
struct AgentsStatus: Codable, Hashable, Sendable {
    struct Waiting: Codable, Hashable, Sendable, Identifiable {
        let sessionId: String
        let agent: String
        let title: String
        let projectId: String
        var toolName: String? = nil
        /// `toolName` as a person reads it (runtime presentation plane).
        var toolLabel: String? = nil
        var reason: String? = nil
        /// The rule "Always allow" adds to the agent's grants.
        var rememberRule: String? = nil
        /// The pending ask's tool call id: an answer names it so a replaced ask is not answered by mistake.
        var askId: String? = nil
        /// Present on a dry run's question about one MCP tool: run it for real or skip it. Nothing to remember.
        var dryRun: AgentDryRunAsk? = nil
        var id: String { sessionId }
    }

    struct NextRun: Codable, Hashable, Sendable {
        let agent: String
        let title: String
        let projectId: String
        let nextRunAt: String
    }

    /// One agent of the visible scopes (the menu bar lists each with Run now).
    struct Entry: Codable, Hashable, Sendable {
        let name: String
        let title: String
        let projectId: String
        var nextRunAt: String? = nil
        var paused: Bool = false
        /// Preflight problems of the current definition; a notification source.
        var diagnostics: [AgentDiagnostic] = []
        /// Triggers that fired and wait to start ("why did it not run").
        var pending: [AgentPending] = []
        /// The effective notify mode (`always`, `when_result`, `never`) as the runtime computes it; nil from an older runtime.
        var notifyMode: String? = nil
        /// The latest occurrence that did not run and has no later run.
        var didNotRun: AgentDidNotRun? = nil

        init(
            name: String,
            title: String,
            projectId: String,
            nextRunAt: String? = nil,
            paused: Bool = false,
            diagnostics: [AgentDiagnostic] = [],
            pending: [AgentPending] = [],
            notifyMode: String? = nil,
            didNotRun: AgentDidNotRun? = nil
        ) {
            self.notifyMode = notifyMode
            self.didNotRun = didNotRun
            self.name = name
            self.title = title
            self.projectId = projectId
            self.nextRunAt = nextRunAt
            self.paused = paused
            self.diagnostics = diagnostics
            self.pending = pending
        }

        init(from decoder: Decoder) throws {
            let c = try decoder.container(keyedBy: CodingKeys.self)
            name = try c.decode(String.self, forKey: .name)
            title = (try? c.decodeIfPresent(String.self, forKey: .title)) ?? name
            projectId = (try? c.decodeIfPresent(String.self, forKey: .projectId)) ?? ""
            nextRunAt = try? c.decodeIfPresent(String.self, forKey: .nextRunAt)
            paused = (try? c.decodeIfPresent(Bool.self, forKey: .paused)) ?? false
            diagnostics = AgentDiagnostic.lossy(try? c.decodeIfPresent([Lossy<AgentDiagnostic>].self, forKey: .diagnostics))
            pending = c.decodeLossy(AgentPending.self, forKey: .pending)
            notifyMode = try? c.decodeIfPresent(String.self, forKey: .notifyMode)
            didNotRun = try? c.decodeIfPresent(AgentDidNotRun.self, forKey: .didNotRun)
        }
    }

    /// A settled unattended run: `notifies` is the runtime's verdict (not quiet, not muted by the notify mode).
    struct RunEnd: Codable, Hashable, Sendable {
        let sessionId: String
        let agent: String
        let title: String
        var projectId: String = ""
        /// `completed`, `failed` or `blocked` (no chat behind it: the `sessionId` is synthetic).
        let status: String
        /// Epoch milliseconds the run settled.
        let endedAt: Double
        let notifies: Bool

        var failed: Bool { status != "completed" }

        init(sessionId: String, agent: String, title: String, projectId: String = "", status: String, endedAt: Double, notifies: Bool) {
            self.sessionId = sessionId
            self.agent = agent
            self.title = title
            self.projectId = projectId
            self.status = status
            self.endedAt = endedAt
            self.notifies = notifies
        }

        init(from decoder: Decoder) throws {
            let c = try decoder.container(keyedBy: CodingKeys.self)
            sessionId = try c.decode(String.self, forKey: .sessionId)
            agent = try c.decode(String.self, forKey: .agent)
            title = (try? c.decodeIfPresent(String.self, forKey: .title)) ?? agent
            projectId = (try? c.decodeIfPresent(String.self, forKey: .projectId)) ?? ""
            status = (try? c.decodeIfPresent(String.self, forKey: .status)) ?? "completed"
            endedAt = try c.decode(Double.self, forKey: .endedAt)
            notifies = (try? c.decodeIfPresent(Bool.self, forKey: .notifies)) ?? false
        }
    }

    /// What the menu bar lists, composed by the runtime (`agentsStatus.tray`).
    struct Tray: Codable, Hashable, Sendable {
        struct WaitingRow: Codable, Hashable, Sendable, Identifiable {
            let sessionId: String
            let projectId: String
            let title: String
            /// What the run asks for, in the runtime's words.
            let label: String
            var id: String { sessionId }

            init(sessionId: String, projectId: String = "", title: String, label: String = "") {
                self.sessionId = sessionId
                self.projectId = projectId
                self.title = title
                self.label = label
            }

            init(from decoder: Decoder) throws {
                let c = try decoder.container(keyedBy: CodingKeys.self)
                sessionId = try c.decode(String.self, forKey: .sessionId)
                projectId = (try? c.decodeIfPresent(String.self, forKey: .projectId)) ?? ""
                title = (try? c.decodeIfPresent(String.self, forKey: .title)) ?? sessionId
                label = (try? c.decodeIfPresent(String.self, forKey: .label)) ?? ""
            }
        }

        struct AgentRow: Codable, Hashable, Sendable, Identifiable {
            let name: String
            let title: String
            let projectId: String
            let paused: Bool
            /// "Tomorrow, 08:00" in the app's language; nil when nothing is planned.
            let nextRunText: String?
            /// The file changed since it was last trusted: it does not start unattended until reviewed.
            let needsTrust: Bool
            var id: String { "\(projectId)|\(name)" }

            init(name: String, title: String? = nil, projectId: String = "", paused: Bool = false, nextRunText: String? = nil, needsTrust: Bool = false) {
                self.name = name
                self.title = title ?? name
                self.projectId = projectId
                self.paused = paused
                self.nextRunText = nextRunText
                self.needsTrust = needsTrust
            }

            init(from decoder: Decoder) throws {
                let c = try decoder.container(keyedBy: CodingKeys.self)
                name = try c.decode(String.self, forKey: .name)
                title = (try? c.decodeIfPresent(String.self, forKey: .title)) ?? name
                projectId = (try? c.decodeIfPresent(String.self, forKey: .projectId)) ?? ""
                paused = (try? c.decodeIfPresent(Bool.self, forKey: .paused)) ?? false
                nextRunText = try? c.decodeIfPresent(String.self, forKey: .nextRunText)
                needsTrust = (try? c.decodeIfPresent(Bool.self, forKey: .needsTrust)) ?? false
            }
        }

        var waiting: [WaitingRow] = []
        var agents: [AgentRow] = []
        /// Global pause: no schedule or folder start anywhere.
        var pausedAll = false

        static let empty = Tray()

        init(waiting: [WaitingRow] = [], agents: [AgentRow] = [], pausedAll: Bool = false) {
            self.waiting = waiting
            self.agents = agents
            self.pausedAll = pausedAll
        }

        private enum CodingKeys: String, CodingKey { case waiting, agents, pausedAll }

        init(from decoder: Decoder) throws {
            let c = try decoder.container(keyedBy: CodingKeys.self)
            waiting = c.decodeLossy(WaitingRow.self, forKey: .waiting)
            agents = c.decodeLossy(AgentRow.self, forKey: .agents)
            pausedAll = (try? c.decodeIfPresent(Bool.self, forKey: .pausedAll)) ?? false
        }
    }

    let waiting: [Waiting]
    /// Finished unattended runs the user has not opened (quiet ones excluded).
    let unreadCount: Int
    /// Global pause: no schedule or folder start anywhere.
    let paused: Bool
    let nextRuns: [NextRun]
    /// Every agent of the chat projects and the app-wide ones, soonest next run first.
    let agents: [Entry]
    /// An agent has a schedule or folder trigger: keep the runtime (and the app) alive.
    let keepAlive: Bool
    /// Set by a code runtime: the workspace whose agents it serves (keep it alive while `keepAlive`).
    var workspace: String? = nil
    var tray: Tray? = nil
    /// The latest settled unattended runs of this runtime, newest first (at most 16); a client notifies for each it has not seen.
    var recentEnds: [RunEnd] = []

    init(
        waiting: [Waiting],
        unreadCount: Int = 0,
        paused: Bool = false,
        nextRuns: [NextRun],
        agents: [Entry] = [],
        keepAlive: Bool,
        tray: Tray? = nil,
        recentEnds: [RunEnd] = []
    ) {
        self.recentEnds = recentEnds
        self.waiting = waiting
        self.unreadCount = unreadCount
        self.paused = paused
        self.nextRuns = nextRuns
        self.agents = agents
        self.keepAlive = keepAlive
        self.tray = tray
    }

    private enum CodingKeys: String, CodingKey {
        case waiting, unreadCount, paused, nextRuns, agents, keepAlive, workspace, tray, recentEnds
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        waiting = try c.decode([Waiting].self, forKey: .waiting)
        unreadCount = (try? c.decodeIfPresent(Int.self, forKey: .unreadCount)) ?? 0
        paused = (try? c.decodeIfPresent(Bool.self, forKey: .paused)) ?? false
        nextRuns = try c.decode([NextRun].self, forKey: .nextRuns)
        agents = (try? c.decodeIfPresent([Entry].self, forKey: .agents)) ?? []
        keepAlive = try c.decode(Bool.self, forKey: .keepAlive)
        workspace = try? c.decodeIfPresent(String.self, forKey: .workspace)
        tray = try? c.decodeIfPresent(Tray.self, forKey: .tray)
        recentEnds = c.decodeLossy(RunEnd.self, forKey: .recentEnds)
    }
}
