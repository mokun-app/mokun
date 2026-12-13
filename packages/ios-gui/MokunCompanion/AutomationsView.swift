import SwiftUI

/// Automations on the phone: runs that wait for an answer, the results inbox and
/// the roster with Run now and pause. The Mac owns every decision; this view
/// reads `agentsStatus` (pushed with each state frame) and calls the agent
/// methods the companion tier allows. Opening a run chat goes through
/// `api.pendingOpenSessionId`, the same path a tapped notification takes.
struct AutomationsView: View {
    @EnvironmentObject var api: CompanionAPI
    @State private var filter: CompanionAgentInboxFilter = .all
    @State private var runs: [CompanionAgentInboxRun] = []
    @State private var runsLoaded = false
    @State private var runsFailed = false
    @State private var agents: [CompanionAgentSummary] = []
    @State private var agentsFailed = false
    @State private var busy: Set<String> = []
    @State private var notice: String?
    /// The waiting run whose "End run" waits for a second tap: ending cannot be taken back.
    @State private var ending: CompanionAgentWaiting?

    private var status: CompanionAgentsStatus { api.state.agentsStatus ?? CompanionAgentsStatus() }

    var body: some View {
        List {
            if status.paused { pausedBanner }
            if !status.waiting.isEmpty { waitingSection }
            resultsSection
            agentsSection
        }
        .scrollContentBackground(.hidden)
        .companionGroundBackground()
        .navigationTitle("Automations")
        .navigationBarTitleDisplayMode(.large)
        .toolbar {
            ToolbarItem(placement: .topBarTrailing) {
                Menu {
                    Button {
                        setAllPaused(!status.paused)
                    } label: {
                        Label(
                            status.paused ? String(localized: "Resume all automations") : String(localized: "Pause all automations"),
                            systemImage: status.paused ? "play.circle" : "pause.circle")
                    }
                    .disabled(busy.contains(Self.allKey))
                } label: {
                    Image(systemName: "ellipsis.circle")
                        .accessibilityLabel(Text("More actions for all automations"))
                }
            }
        }
        .refreshable { await reload() }
        .task { await reload() }
        // One load per input state: a newer filter's task cancels the older one, so a slow old answer never lands.
        .task(id: RunsInput(filter: filter, unread: status.unreadCount, waiting: status.waiting)) { await loadRuns() }
        .confirmationDialog(
            "End this run?",
            isPresented: Binding(get: { ending != nil }, set: { if !$0 { ending = nil } }),
            titleVisibility: .visible,
            presenting: ending
        ) { item in
            Button("End run", role: .destructive) { answer(item, .end) }
            Button("Cancel", role: .cancel) {}
        } message: { item in
            Text("The run of \(item.title) stops here.")
        }
        .alert(
            "Mokun", isPresented: Binding(get: { notice != nil }, set: { if !$0 { notice = nil } })
        ) {
            Button("OK", role: .cancel) { notice = nil }
        } message: {
            Text(notice ?? "")
        }
    }

    private static let allKey = "*all*"

    private struct RunsInput: Equatable {
        let filter: CompanionAgentInboxFilter
        let unread: Int
        let waiting: [CompanionAgentWaiting]
    }

    // MARK: Sections

    private var pausedBanner: some View {
        Section {
            VStack(alignment: .leading, spacing: CompanionSpace.s4) {
                Label("All automations are paused", systemImage: "pause.circle")
                    .companionFont(CompanionTheme.chrome(CompanionType.sectionTitle, weight: .semibold))
                    .foregroundStyle(CompanionTheme.ink)
                Text("No schedule or folder starts an automation. @ and Run now still work.")
                    .companionFont(CompanionTheme.chrome(CompanionType.caption))
                    .foregroundStyle(CompanionTheme.inkSecondary)
                Button("Resume all automations") { setAllPaused(false) }
                    .buttonStyle(.bordered)
                    .controlSize(.small)
                    .disabled(busy.contains(Self.allKey))
            }
            .listRowBackground(CompanionTheme.panelBackground)
        }
    }

    private var waitingSection: some View {
        Section {
            ForEach(status.waiting) { item in
                VStack(alignment: .leading, spacing: CompanionSpace.s8) {
                    Button { open(item.sessionId) } label: {
                        VStack(alignment: .leading, spacing: CompanionSpace.s2) {
                            Text(item.title)
                                .companionFont(CompanionTheme.chrome(CompanionIconSize.toolbar, weight: .semibold))
                                .foregroundStyle(CompanionTheme.ink)
                            if let ask = item.askLabel {
                                Text(ask)
                                    .companionFont(CompanionTheme.chrome(CompanionType.label))
                                    .foregroundStyle(CompanionTheme.inkSecondary)
                            }
                            if let reason = item.reason, !reason.isEmpty {
                                Text(reason)
                                    .companionFont(CompanionTheme.chrome(CompanionType.caption))
                                    .foregroundStyle(CompanionTheme.inkMuted)
                                    .lineLimit(3)
                            }
                        }
                    }
                    .buttonStyle(.plain)
                    if let dryRun = item.dryRun {
                        dryRunAnswers(item, dryRun)
                    } else {
                        HStack(spacing: CompanionSpace.s10) {
                            Button("Only this time") { answer(item, .once) }
                                .buttonStyle(.companionProminent)
                                .accessibilityLabel(Text("Allow once for \(item.title)"))
                            Button("End run", role: .destructive) { ending = item }
                                .buttonStyle(.bordered)
                                .accessibilityLabel(Text("End the run of \(item.title)"))
                        }
                        .controlSize(.small)
                        .disabled(busy.contains(item.sessionId))
                        Text("Allow once here, or always on your \(HostKind.current.name).")
                            .companionFont(CompanionTheme.chrome(CompanionType.sectionLabel))
                            .foregroundStyle(CompanionTheme.inkMuted)
                    }
                }
                .padding(.vertical, CompanionSpace.s2)
                .listRowBackground(CompanionTheme.panelBackground)
            }
        } header: {
            Text("Waiting for you")
        } footer: {
            Text("A waiting run is paused, not cancelled. It asked for something its permissions do not cover and continues once you answer.")
                .companionFont(CompanionTheme.chrome(CompanionType.sectionLabel))
        }
    }

    /// A dry run's question about a tool of a connected app: two answers, nothing to remember.
    @ViewBuilder
    private func dryRunAnswers(_ item: CompanionAgentWaiting, _ dryRun: CompanionAgentWaiting.DryRunAsk) -> some View {
        if let hint = dryRun.hint {
            Text(hint == .reads ? String(localized: "The server says it only reads.") : String(localized: "The server says it deletes or overwrites."))
                .companionFont(CompanionTheme.chrome(CompanionType.caption))
                .foregroundStyle(CompanionTheme.inkMuted)
        }
        HStack(spacing: CompanionSpace.s10) {
            Button("Run for real") { answer(item, .once) }
                .buttonStyle(.bordered)
                .accessibilityLabel(Text("Run for real for \(item.title)"))
            Button("Skip") { answer(item, .skip) }
                .buttonStyle(.bordered)
                .accessibilityLabel(Text("Skip for \(item.title)"))
        }
        .controlSize(.small)
        .disabled(busy.contains(item.sessionId))
        Text("It is a tool of a connected app; Mokun cannot tell what it changes.")
            .companionFont(CompanionTheme.chrome(CompanionType.sectionLabel))
            .foregroundStyle(CompanionTheme.inkMuted)
    }

    private var resultsSection: some View {
        Section {
            Picker("Results", selection: $filter) {
                Text("All").tag(CompanionAgentInboxFilter.all)
                Text("Unread")
                    .tag(CompanionAgentInboxFilter.unread)
                Text("Problems").tag(CompanionAgentInboxFilter.problems)
            }
            .pickerStyle(.segmented)
            .listRowBackground(Color.clear)
            if runs.isEmpty, runsFailed {
                emptyState(String(localized: "Couldn't load results"), retry: { Task { await loadRuns() } })
            } else if runs.isEmpty, runsLoaded {
                emptyState(String(localized: "No runs yet. Finished runs of your automations show up here."), showsConnectionNote: true)
            }
            ForEach(runs) { run in
                Button { if run.hasChat { open(run.sessionId) } } label: { runRow(run) }
                    .buttonStyle(.plain)
                    .disabled(!run.hasChat)
                    .listRowBackground(CompanionTheme.panelBackground)
            }
        } header: {
            Text("Results")
        }
    }

    /// A message with its way out: Retry after a failed read, the connection note under the first empty state.
    private func emptyState(_ message: String, retry: (() -> Void)? = nil, showsConnectionNote: Bool = false) -> some View {
        VStack(alignment: .leading, spacing: CompanionSpace.s6) {
            Text(message)
                .companionFont(CompanionTheme.chrome(CompanionType.label))
                .foregroundStyle(CompanionTheme.inkMuted)
            if let retry {
                Button("Retry", action: retry)
                    .buttonStyle(.bordered)
                    .controlSize(.small)
            }
            if showsConnectionNote {
                Text(Self.connectionNote)
                    .companionFont(CompanionTheme.chrome(CompanionType.sectionLabel))
                    .foregroundStyle(CompanionTheme.inkMuted)
            }
        }
        .listRowBackground(CompanionTheme.panelBackground)
    }

    private static let connectionNote = String(localized: "Notifications arrive while this app is connected to your \(HostKind.current.name).")

    private func runRow(_ run: CompanionAgentInboxRun) -> some View {
        HStack(alignment: .top, spacing: CompanionSpace.s10) {
            Circle()
                .fill(run.unread ? CompanionTheme.accent : Color.clear)
                .frame(width: 8, height: 8)
                .padding(.top, CompanionSpace.s6)
                .accessibilityHidden(true)
            VStack(alignment: .leading, spacing: CompanionSpace.s2) {
                Text(run.title.isEmpty ? run.agent : run.title)
                    .companionFont(CompanionTheme.chrome(CompanionType.sectionTitle, weight: run.unread ? .semibold : .regular))
                    .foregroundStyle(CompanionTheme.ink)
                    .lineLimit(1)
                Text(runSubtitle(run))
                    .companionFont(CompanionTheme.chrome(CompanionType.caption))
                    .foregroundStyle(run.problem ? CompanionTheme.danger : CompanionTheme.inkMuted)
                    .lineLimit(2)
            }
            Spacer(minLength: 0)
        }
        .accessibilityElement(children: .combine)
        .accessibilityValue(run.unread ? Text("Unread") : Text(verbatim: ""))
    }

    private func runSubtitle(_ run: CompanionAgentInboxRun) -> String {
        let when = Date(timeIntervalSince1970: (run.endedAt ?? run.startedAt) / 1000)
            .formatted(.relative(presentation: .named))
        switch run.status {
        case "running": return "\(String(localized: "Running")) · \(when)"
        case "waiting": return "\(String(localized: "Waiting for you")) · \(when)"
        default:
            if run.problem {
                let why = run.reason?.nilIfEmpty.map(CompanionAgentProblemText.humanize) ?? String(localized: "Failed")
                return "\([why, CompanionAgentProblemText.skipped(run.skipCount)].compactMap { $0 }.joined(separator: " ")) · \(when)"
            }
            if run.status == "skipped", let skipped = CompanionAgentProblemText.skipped(run.skipCount) { return "\(skipped) · \(when)" }
            return when
        }
    }

    private var agentsSection: some View {
        Section {
            if agents.isEmpty {
                if agentsFailed {
                    emptyState(String(localized: "Couldn't load automations"), retry: { Task { await loadAgents() } })
                } else {
                    emptyState(String(localized: "No automations yet. Create automations on your \(HostKind.current.name)."))
                }
            }
            ForEach(agents) { agent in
                VStack(alignment: .leading, spacing: CompanionSpace.s8) {
                    HStack(alignment: .firstTextBaseline) {
                        VStack(alignment: .leading, spacing: CompanionSpace.s2) {
                            Text(agent.title)
                                .companionFont(CompanionTheme.chrome(CompanionIconSize.toolbar, weight: .semibold))
                                .foregroundStyle(CompanionTheme.ink)
                            if needsTrust(agent) {
                                Label("Trust on your \(HostKind.current.name)", systemImage: "lock.shield")
                                    .companionFont(CompanionTheme.chrome(CompanionType.caption, weight: .semibold))
                                    .foregroundStyle(CompanionTheme.warning)
                                Text("It does not run on its own, and Run now is refused, until you trust it on your \(HostKind.current.name).")
                                    .companionFont(CompanionTheme.chrome(CompanionType.sectionLabel))
                                    .foregroundStyle(CompanionTheme.inkMuted)
                            } else if let next = nextRun(agent) {
                                Text(next)
                                    .companionFont(CompanionTheme.chrome(CompanionType.caption))
                                    .foregroundStyle(CompanionTheme.inkMuted)
                            }
                        }
                        Spacer(minLength: 8)
                        if agent.writeScope != nil {
                            // The switch says what it does; a paused automation reads as an off "Active".
                            Toggle("Active", isOn: Binding(
                                get: { !isPaused(agent) }, set: { setPaused(agent, !$0) }
                            ))
                            .companionFont(CompanionTheme.chrome(CompanionType.caption))
                            .foregroundStyle(CompanionTheme.inkSecondary)
                            .fixedSize()
                            .disabled(busy.contains(agent.id))
                            .accessibilityLabel(Text("\(agent.title) active"))
                        }
                    }
                    Button("Run now") { run(agent) }
                        .buttonStyle(.bordered)
                        .controlSize(.small)
                        .accessibilityLabel(Text("Run \(agent.title) now"))
                        .disabled(busy.contains(agent.id))
                }
                .padding(.vertical, CompanionSpace.s2)
                .listRowBackground(CompanionTheme.panelBackground)
            }
        } header: {
            Text("Your automations")
        } footer: {
            // The first empty state carries this note already.
            if !runs.isEmpty || !runsLoaded {
                Text(Self.connectionNote)
                    .companionFont(CompanionTheme.chrome(CompanionType.sectionLabel))
            }
        }
    }

    // MARK: Data

    private func needsTrust(_ agent: CompanionAgentSummary) -> Bool {
        agent.needsTrust || status.entry(for: agent)?.needsTrust == true
    }

    private func isPaused(_ agent: CompanionAgentSummary) -> Bool {
        status.entry(for: agent)?.paused ?? agent.paused
    }

    private func nextRun(_ agent: CompanionAgentSummary) -> String? {
        let iso = status.entry(for: agent)?.nextRunAt ?? agent.nextRunAt
        guard !isPaused(agent), let iso,
              let date = (try? Date(iso, strategy: Date.ISO8601FormatStyle(includingFractionalSeconds: true)))
                ?? (try? Date(iso, strategy: .iso8601))
        else { return nil }
        return String(localized: "Next run \(date.formatted(date: .abbreviated, time: .shortened))")
    }

    private func reload() async {
        async let runsDone: Void = loadRuns()
        async let agentsDone: Void = loadAgents()
        _ = await (runsDone, agentsDone)
    }

    private func loadRuns() async {
        if let loaded = await api.listAgentInbox(filter: filter) {
            runs = loaded
            runsFailed = false
        } else {
            runsFailed = true
        }
        runsLoaded = true
    }

    private func loadAgents() async {
        if let loaded = await api.listAgents() {
            agents = loaded
            agentsFailed = false
        } else {
            agentsFailed = true
        }
    }

    private func open(_ sessionId: String) {
        Haptics.tap()
        api.pendingOpenSessionId = sessionId
    }

    private func answer(_ item: CompanionAgentWaiting, _ choice: CompanionWaitingChoice) {
        if choice == .end { Haptics.warning() } else { Haptics.success() }
        busy.insert(item.sessionId)
        Task {
            defer { busy.remove(item.sessionId) }
            if let failure = await api.answerWaiting(item, choice) { report(failure) }
            await loadRuns()
        }
    }

    private func run(_ agent: CompanionAgentSummary) {
        Haptics.tap()
        busy.insert(agent.id)
        Task {
            defer { busy.remove(agent.id) }
            let started = await api.runAgent(agent)
            if let failure = started.failure { report(failure); return }
            if let id = started.sessionId { api.pendingOpenSessionId = id }
        }
    }

    private func setPaused(_ agent: CompanionAgentSummary, _ paused: Bool) {
        Haptics.selection()
        busy.insert(agent.id)
        Task {
            defer { busy.remove(agent.id) }
            if let failure = await api.setAgentPaused(agent, paused: paused) { report(failure) }
            await loadAgents()
        }
    }

    private func setAllPaused(_ paused: Bool) {
        Haptics.selection()
        busy.insert(Self.allKey)
        Task {
            defer { busy.remove(Self.allKey) }
            if let failure = await api.setAgentsPaused(paused) { report(failure) }
        }
    }

    private func report(_ failure: CompanionAgentsFailure) {
        Haptics.warning()
        notice = failure.message.isEmpty ? String(localized: "No answer from the \(HostKind.current.name).") : failure.message
    }
}
