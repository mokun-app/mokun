import Foundation

// What the editor shows of the saved agent's runs and how it starts one.

extension AgentEditorModel {
    // MARK: Check

    /// What the agent row and the editor list as wrong: the fresh verdict, else what the list carried.
    var diagnostics: [AgentDiagnostic] { checkResult?.problems ?? draft.diagnostics }

    /// "Check now": the runtime's preflight on the saved definition; nothing starts.
    func checkNow() {
        guard let name = draft.savedName ?? (isReadOnly ? draft.name : nil), !isChecking else { return }
        isChecking = true
        launch { [weak self] in
            guard let self else { return }
            defer { self.isChecking = false }
            do {
                let result = try await self.api.checkAgent(name: name, projectId: self.projectKey)
                guard !Task.isCancelled else { return }
                self.checkResult = result
                self.clearFailure(.check)
            } catch {
                self.fail(.check, error)
            }
        }
    }

    // MARK: Delivery

    /// The file the newest delivered run wrote ("library/agent-runs/<agent>/<stamp>.md").
    var lastDeliveredFile: String? { runs.first { $0.deliveredFile?.isEmpty == false }?.deliveredFile }

    /// The newest run could not write its answer as a file.
    var deliveryProblem: String? { runs.first?.deliveryError }

    // MARK: Pause

    func setPaused(_ paused: Bool) {
        guard let name = draft.savedName, !isReadOnly else { return }
        let before = draft.paused
        draft.paused = paused
        launch { [weak self] in
            guard let self else { return }
            do {
                try await self.api.setAgentPaused(name: name, scope: self.fileScope, projectId: self.projectKey, paused: paused)
                self.clearFailure(.pause)
            } catch {
                self.draft.paused = before
                self.fail(.pause, error)
            }
        }
    }

    // MARK: Runs

    /// The newest run, as the Runs section leads with it.
    var latestRun: AgentRunHistoryRow? { runs.first.map { AgentRunHistoryRow.make($0) } }

    /// Used tools of the newest run, in the words a grant carries where it has any.
    var latestRunToolLabels: [String] {
        AgentRunHistoryRow.toolLabels(latestRunDigest?.tools ?? [], labels: draft.grantLabels)
    }

    /// Earlier runs, newest first.
    var earlierRuns: [AgentRunHistoryRow] {
        runs.dropFirst().prefix(Self.earlierRunLimit).map { AgentRunHistoryRow.make($0) }
    }

    static let earlierRunLimit = 8

    // MARK: Grants

    func setGrant(_ rule: String, enabled: Bool) {
        apply(enabled ? .addRules([rule]) : .removeRule(rule))
    }

    /// Reads the agent's runs: the latest test run for the panel and the grants, the newest run for the Runs section (saved agents only).
    func loadTestRunTools() {
        guard let name = draft.savedName else { return }
        launch { [weak self] in
            guard let self else { return }
            let list: [AgentRunInfo]
            do {
                list = try await self.api.listAgentRuns(name: name, projectId: self.projectKey)
            } catch {
                // The panel is a convenience; without it the grants list stays as written.
                self.latestTest = nil
                return
            }
            guard !Task.isCancelled else { return }
            self.runs = list
            if let newest = list.first { self.latestRunDigest = try? await self.api.runDigest(sessionId: newest.sessionId) }
            if let newest = list.first(where: { $0.dryRun == true }) {
                self.launch { [weak self] in await self?.adoptDryRun(newest) }
            }
            guard let test = list.first(where: { $0.trigger == .test && $0.dryRun != true }) else { return }
            var digest = test.sessionId == list.first?.sessionId ? self.latestRunDigest : nil
            if digest == nil { digest = try? await self.api.runDigest(sessionId: test.sessionId) }
            guard !Task.isCancelled, let digest else { return }
            self.latestTest = AgentTestRun(
                sessionId: test.sessionId,
                status: test.status,
                startedAt: test.startedAt,
                endedAt: test.endedAt,
                digest: digest
            )
        }
    }
    /// Runs the agent once as a manual run and opens its chat. With edits pending it saves first; a failed save starts nothing.
    func runNow() {
        guard canStartRun else { return }
        isStartingRun = true
        launch { [weak self] in
            guard let self else { return }
            defer { self.isStartingRun = false }
            guard await self.saveIfEdited() else { return }
            guard let name = self.draft.savedName ?? (self.isReadOnly ? self.draft.name : nil) else { return }
            do {
                let sessionId = try await AgentStartRouting.start(AgentRunRequest(name: name, projectId: self.projectKey), on: self.api, chatRuntime: self.chatRuntime)
                guard !Task.isCancelled else { return }
                self.clearFailure(.run)
                self.onOpenSession?(sessionId)
            } catch {
                self.fail(.run, error)
            }
        }
    }

    /// Starts a test run chat and opens it; with edits pending it saves first, and a failed save starts nothing.
    func testRun() {
        guard canTestRun else { return }
        isTesting = true
        launch { [weak self] in
            guard let self else { return }
            defer { self.isTesting = false }
            guard await self.saveIfEdited() else { return }
            do {
                let sessionId = try await AgentStartRouting.start(AgentRunRequest(name: self.draft.name, projectId: self.projectKey, test: true), on: self.api, chatRuntime: self.chatRuntime)
                guard !Task.isCancelled else { return }
                self.clearFailure(.run)
                self.loadTestRunTools()
                self.onOpenSession?(sessionId)
            } catch {
                self.fail(.run, error)
            }
        }
    }

    /// A test run starts from the saved version or from a form that can be saved.
    var canTestRun: Bool { startsAfterSaving ? canSave : (draft.savedName != nil && !isTesting && !isSaving && !isStartingRun) }
}
