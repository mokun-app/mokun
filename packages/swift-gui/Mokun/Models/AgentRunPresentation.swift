import Foundation

// Pure decisions of agent runs on the Mac: the trigger bubble that opens a run
// chat, the sidebar row of a listed run, the "done" notification rule and the
// keep-alive mirror. Views and the notification router render and apply them.

// MARK: - Trigger bubble

/// What the first message of a run chat shows in place of the user bubble.
struct AgentTriggerBubble: Equatable {
    /// SF Symbol of the trigger kind: clock (schedule), folder, `@` (mention).
    let systemImage: String
    /// "Weekdays at 08:00 · caught up at 08:12", "New files: a.pdf, b.pdf", or the `@` text.
    let text: String
    /// Agent handle for the "View @handle's instruction" link.
    let agent: String

    /// A message timestamp (epoch seconds or milliseconds) as a date.
    static func date(epoch: TimeInterval) -> Date {
        Date(timeIntervalSince1970: epoch > 1_000_000_000_000 ? epoch / 1000 : epoch)
    }

    /// A start later than this behind its slot reads as "caught up".
    static let caughtUpAfter: TimeInterval = 120

    /// - Parameters:
    ///   - messageText: the run chat's first user message (instruction plus whatever the start added).
    ///   - startedAt: when the run began (the message's timestamp).
    ///   - agent: the definition, nil once it was deleted.
    static func make(
        origin: SessionRunOrigin,
        messageText: String,
        startedAt: Date,
        agent: AgentSummary?,
        calendar: Calendar = .current,
        locale: Locale = .current
    ) -> AgentTriggerBubble {
        switch origin.trigger {
        case "schedule":
            return AgentTriggerBubble(
                systemImage: "clock",
                text: scheduleText(origin: origin, startedAt: startedAt, agent: agent, calendar: calendar, locale: locale),
                agent: origin.agent
            )
        case "folder":
            let files = newFileNames(origin: origin, messageText: messageText)
            let text = files.isEmpty
                ? String(localized: "New file in a watched folder")
                : String(localized: "New files: \(files.joined(separator: ", "))")
            return AgentTriggerBubble(systemImage: "folder", text: text, agent: origin.agent)
        case "pull_request":
            return AgentTriggerBubble(systemImage: "arrow.triangle.pull", text: pullRequestText(origin.pullRequest), agent: origin.agent)
        case "mention":
            let typed = typedText(origin: origin, messageText: messageText, instruction: agent?.prompt)
            return AgentTriggerBubble(
                systemImage: "at",
                text: typed.isEmpty ? String(localized: "Started with @\(origin.agent)") : typed,
                agent: origin.agent
            )
        case "test":
            return AgentTriggerBubble(systemImage: "play", text: String(localized: "Test run"), agent: origin.agent)
        case "external":
            let typed = typedText(origin: origin, messageText: messageText, instruction: agent?.prompt)
            return AgentTriggerBubble(
                systemImage: "arrow.up.forward.app",
                text: typed.isEmpty ? String(localized: "Started from a link or the command line") : typed,
                agent: origin.agent
            )
        default:
            return AgentTriggerBubble(systemImage: "play", text: String(localized: "Started by you"), agent: origin.agent)
        }
    }

    /// "#12 Add a legend · A check fails".
    private static func pullRequestText(_ pullRequest: SessionRunPullRequest?) -> String {
        guard let pullRequest else { return String(localized: "Pull request") }
        let occasions = pullRequest.occasions.compactMap { AgentPullRequestOccasion(rawValue: $0)?.title }
        return (["#\(pullRequest.number) \(pullRequest.title)"] + occasions).joined(separator: " · ")
    }

    private static func scheduleText(
        origin: SessionRunOrigin,
        startedAt: Date,
        agent: AgentSummary?,
        calendar: Calendar,
        locale: Locale
    ) -> String {
        let index = agent?.triggers.firstIndex { if case .schedule = $0 { return true } else { return false } }
        let said = index.flatMap { agent?.triggerSummaries.indices.contains($0) == true ? agent?.triggerSummaries[$0] : nil }
        let base = said?.nilIfEmpty ?? String(localized: "Scheduled run")
        guard AgentCaughtUp.isCaughtUp(startedAt: startedAt, scheduledFor: origin.scheduledFor.flatMap(AgentTriggerFormat.parseISO))
        else { return base }
        let formatter = DateFormatter()
        formatter.locale = locale
        formatter.calendar = calendar
        formatter.timeZone = calendar.timeZone
        formatter.timeStyle = .short
        formatter.dateStyle = .none
        return String(localized: "\(base) · caught up at \(formatter.string(from: startedAt))")
    }

    /// Names of the files a folder run was started for: the origin's list, or for a
    /// chat stored without one the block in the run's first message.
    static func newFileNames(origin: SessionRunOrigin, messageText: String) -> [String] {
        (origin.newFiles ?? filesInPrompt(messageText))
            .map { path in path.split(separator: "/").last.map(String.init) ?? path }
            .filter { !$0.isEmpty }
    }

    /// The `<new_files>` block of the run prompt: the paths as a one-line JSON array.
    static func filesInPrompt(_ text: String) -> [String] {
        guard let open = text.range(of: "<new_files>\n"),
              let close = text.range(of: "\n</new_files>", range: open.upperBound..<text.endIndex)
        else { return [] }
        let block = Data(text[open.upperBound..<close.lowerBound].utf8)
        return (try? JSONDecoder().decode([String].self, from: block)) ?? []
    }

    /// The typed or sent text of an `@` or outside start: the origin's, else read from the message.
    static func typedText(origin: SessionRunOrigin, messageText: String, instruction: String?) -> String {
        origin.extraText?.nilIfEmpty ?? extraText(in: messageText, instruction: instruction)
    }

    /// What the user typed after `@handle`: the message minus the agent's instruction.
    static func extraText(in messageText: String, instruction: String?) -> String {
        let text = messageText.trimmingCharacters(in: .whitespacesAndNewlines)
        guard let instruction = instruction?.trimmingCharacters(in: .whitespacesAndNewlines),
              !instruction.isEmpty, text.hasPrefix(instruction)
        else { return "" }
        return String(text.dropFirst(instruction.count)).trimmingCharacters(in: .whitespacesAndNewlines)
    }
}

// MARK: - Sidebar row

/// The short note after the title of a listed automation run in the chat list.
enum AgentRunRow {
    enum Tone: Equatable { case neutral, danger }

    struct Note: Equatable {
        let text: String
        let tone: Tone
    }

    /// Nil for a chat the user started.
    static func note(origin: SessionRunOrigin?, status: SessionRowStatus) -> Note? {
        guard let origin else { return nil }
        switch status {
        case .needsApproval, .needsInput:
            return Note(text: String(localized: "paused"), tone: .danger)
        case .failed:
            return Note(text: String(localized: "failed"), tone: .danger)
        case .running:
            return Note(text: String(localized: "running"), tone: .neutral)
        case .idle:
            switch origin.trigger {
            case "schedule":
                let text = AgentCaughtUp.isCaughtUp(origin: origin) ? String(localized: "caught up") : String(localized: "scheduled")
                return Note(text: text, tone: .neutral)
            case "folder": return Note(text: String(localized: "new files"), tone: .neutral)
            case "pull_request": return Note(text: String(localized: "Pull request"), tone: .neutral)
            case "mention": return Note(text: String(localized: "from @\(origin.agent)"), tone: .neutral)
            case "external": return Note(text: String(localized: "from a link"), tone: .neutral)
            default: return Note(text: String(localized: "automation run"), tone: .neutral)
            }
        }
    }
}

// MARK: - Keep alive

enum AgentKeepAlive {
    /// The agents status the app acts on. Only the chat runtime plans and runs
    /// agents, so a code runtime's status never replaces it; while another surface
    /// is active the chat runtime is asked directly (`probed`, nil when it is down).
    static func mirrored(incoming: AgentsStatus?, activeMode: MokunSurfaceMode, probed: AgentsStatus?) -> AgentsStatus? {
        activeMode == .chat ? incoming : probed
    }

    /// The app (and its runtime) stays up with no window while an agent has a schedule or folder trigger.
    static func keepsRunning(_ status: AgentsStatus?) -> Bool {
        status?.keepAlive == true
    }

    /// The menu bar item shows while the app is kept alive for agents, when a run waits for the user, or while
    /// the global pause is on (its menu is the only place to resume). With no status at all (the chat runtime
    /// is down) it stays while agents were known, so "Open Mokun Chat" is reachable.
    static func showsMenuBar(_ status: AgentsStatus?, agentsKnown: Bool = false) -> Bool {
        guard let status else { return agentsKnown }
        return keepsRunning(status) || !status.waiting.isEmpty || status.paused
    }

    /// Whether `status` shows agents (or the pause), for remembering them across a chat runtime that went away.
    static func hasAgents(_ status: AgentsStatus?) -> Bool {
        guard let status else { return false }
        return showsMenuBar(status) || !(status.tray?.agents.isEmpty ?? true)
    }

    /// The remembered "agents are known": a status settles it, no status keeps the last verdict.
    static func agentsKnown(after status: AgentsStatus?, previous: Bool) -> Bool {
        status == nil ? previous : hasAgents(status)
    }

    static func needsAttention(_ status: AgentsStatus?) -> Bool {
        status?.waiting.isEmpty == false
    }
}
