import Foundation

// "Dry run": a watched run of the form as it stands, where read-class tools run and write- and
// delete-class tools are only listed. Nothing is written, not even the agent's file, and no trust is needed.
// The editor stays open; the result lands in the inspector.

extension AgentEditorModel {
    /// Rules the dry run needs that the grants do not hold yet.
    var dryRunMissing: [String] { dryRun?.missing(in: draft.grants) ?? [] }

    var canDryRun: Bool { canSave && !isDryRunning }

    /// The dry run's open question about an MCP tool, from the Agents status: answered here without opening the chat.
    var dryRunQuestion: AgentsStatus.Waiting? {
        guard let sessionId = dryRun?.sessionId, dryRun?.isFinished == false else { return nil }
        return waitingRuns().first { $0.sessionId == sessionId && $0.dryRun != nil }
    }

    /// Starts a dry run of the form and follows it until it ends.
    func startDryRun() {
        guard canDryRun else { return }
        isDryRunning = true
        dryRunWatchStopped = false
        launch { [weak self] in
            guard let self else { return }
            defer { self.isDryRunning = false }
            // A finished dry run lands in the run list; a watch that was stopped or cancelled must not be picked up again.
            defer { if !Task.isCancelled, self.dryRun?.isFinished == true { self.loadTestRunTools() } }
            do {
                let request = AgentRunRequest(
                    name: self.draft.name, projectId: self.formProjectKey, test: true, dryRun: true,
                    definition: AgentDefinitionPayload(json: self.draft.definition()), scope: self.draft.scope
                )
                let sessionId = try await AgentStartRouting.start(request, on: self.api, chatRuntime: self.chatRuntime)
                self.dryRun = AgentDryRunResult(sessionId: sessionId, status: .running, startedAt: Date().timeIntervalSince1970 * 1000, wouldDo: [], neededGrants: [])
                self.dryRunNeeds = nil
                self.dryRunSteps = []
                self.clearFailure(.dryRun)
                await self.follow(sessionId: sessionId)
            } catch {
                self.fail(.dryRun, error)
            }
        }
    }

    /// Picks up a dry run found in the run list: a finished one is shown, a live one is followed.
    /// A dry run this editor is already following is left alone.
    func adoptDryRun(_ run: AgentRunInfo) async {
        guard !(isDryRunning && dryRun?.sessionId == run.sessionId) else { return }
        let result = AgentDryRunResult.make(run)
        dryRun = result
        await loadNeeds(result)
        if dryRunSteps.isEmpty, let digest = try? await api.runDigest(sessionId: run.sessionId) { dryRunSteps = digest.steps }
        if !result.isFinished, !isDryRunning {
            isDryRunning = true
            defer { isDryRunning = false }
            await follow(sessionId: run.sessionId)
        }
    }

    /// "Stop watching": the poll ends and the button is free again; the run itself is left alone.
    func stopWatchingDryRun() {
        dryRunWatchStopped = true
    }

    /// Re-reads the run record until the dry run is no longer running or waiting; backs off while it works
    /// or while the runtime does not answer, and gives up after a run of failed reads or the watch limit.
    private func follow(sessionId: String) async {
        var backoff = PollBackoff(start: Self.dryRunPollStart, ceiling: Self.dryRunPollCeiling, failureLimit: Self.dryRunPollFailureLimit)
        let deadline = ContinuousClock.now.advanced(by: Self.dryRunWatchLimit)
        while !Task.isCancelled, !dryRunWatchStopped {
            try? await Task.sleep(for: backoff.wait)
            guard !Task.isCancelled, !dryRunWatchStopped else { return }
            if ContinuousClock.now >= deadline {
                fail(.dryRun, String(localized: "The dry run is taking long. It is still running in its chat; Dry run starts a new one."))
                return
            }
            guard let runs = try? await api.listAgentRuns(name: draft.name, projectId: projectKey),
                  let run = runs.first(where: { $0.sessionId == sessionId })
            else {
                if backoff.failed() {
                    fail(.dryRun, String(localized: "Lost track of the dry run. It may still be running in its chat."))
                    return
                }
                continue
            }
            backoff.answered()
            let result = AgentDryRunResult.make(run)
            dryRun = result
            if let digest = try? await api.runDigest(sessionId: sessionId) { dryRunSteps = digest.steps }
            if result.isFinished {
                await loadNeeds(result)
                return
            }
        }
    }

    private func loadNeeds(_ result: AgentDryRunResult) async {
        guard !result.neededGrants.isEmpty else {
            dryRunNeeds = nil
            return
        }
        dryRunNeeds = try? await api.describeGrants(result.neededGrants, saved: nil)
    }

    /// First poll, then doubling up to the ceiling: a dry run is usually over in seconds.
    static let dryRunPollStart: Duration = .seconds(1)
    static let dryRunPollCeiling: Duration = .seconds(4)
    static let dryRunPollFailureLimit = 6
    static let dryRunWatchLimit: Duration = .seconds(900)

    // MARK: Needs

    /// "This agent needs: …" in the runtime's words for the rules still missing.
    var dryRunNeedsSummary: String? {
        guard !dryRunMissing.isEmpty else { return nil }
        return dryRunNeeds?.summary.isEmpty == false ? dryRunNeeds?.summary : dryRunMissing.map(words(for:)).joined(separator: ", ")
    }

    /// "Allow all": merges the needed rules into the grants; saved only with Save.
    func allowAllNeeded() {
        allow(dryRunMissing)
    }

    /// "Review": the permission editor shows the missing rules as proposals and the page moves there.
    func reviewNeeded() {
        permissions.proposed = dryRunMissing
        permissions.revealToken += 1
    }
}
