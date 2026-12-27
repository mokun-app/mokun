import Foundation

// Writing the definition. A save names what it expects of the file (`create` for a new agent, the digest of
// the definition the editor loaded for an existing one); the runtime refuses when the file moved on, and
// the editor says so instead of overwriting.

extension AgentEditorModel {
    /// The form is on disk when the caller starts something: true when nothing needed saving or the save went through.
    func saveIfEdited() async -> Bool {
        guard startsAfterSaving else { return true }
        guard await persist() else { return false }
        savedByUser = true
        onListChanged?()
        return !Task.isCancelled
    }

    /// Writes the definition and stays in the editor: saving is the user's consent to the agent's powers, so it
    /// is always explicit. `thenDryRun` ("Create and dry run") starts the dry run once the file is written.
    func save(thenDryRun: Bool = false) {
        guard canSave else { return }
        isSaving = true
        launch { [weak self] in
            guard let self else { return }
            defer { self.isSaving = false }
            guard await self.persist() else { return }
            self.savedByUser = true
            self.onListChanged?()
            if thenDryRun { self.startDryRun() }
        }
    }

    /// "Save anyway": the file changed since the editor loaded it, and the form wins.
    func saveAnyway() {
        guard canSave else { return }
        isSaving = true
        launch { [weak self] in
            guard let self else { return }
            defer { self.isSaving = false }
            guard await self.persist(overwriting: true) else { return }
            self.savedByUser = true
            self.onListChanged?()
        }
    }

    /// A read-only agent becomes a project agent of the same name (it then wins over the import).
    func copyToMokun() {
        guard isReadOnly, !isSaving else { return }
        draft.home = AgentHomeChoice(projectId: homes?.onScreenProjectId)
        isSaving = true
        launch { [weak self] in
            guard let self else { return }
            defer { self.isSaving = false }
            if await self.persist() { self.onSaved?() }
        }
    }

    /// What the runtime checks before it writes this form.
    var savePrecondition: AgentSavePrecondition {
        if draft.savedName == nil { return .create }
        return draft.trustDigest.map { .unchangedSince(digest: $0) } ?? .none
    }

    /// Writes the definition; after the first save the agent is no longer new. `overwriting` skips the digest check.
    func persist(overwriting: Bool = false) async -> Bool {
        isSaving = true
        clearFailure(.save)
        defer { isSaving = false }
        // What was sent is what was saved: edits made while the save was in flight stay unsaved changes.
        let sent = draft.definition()
        let sentName = draft.name
        let onlyTheHomeChanged = draft.savedName != nil && homeChanged && baseline.isEqual(to: sent as [AnyHashable: Any])
        do {
            if !onlyTheHomeChanged {
                let place = writeLocation
                let trust = try await api.saveAgentReportingTrust(
                    scope: place.scope, home: place.home, definition: sent,
                    precondition: overwriting ? .none : savePrecondition
                )
                if draft.savedName == nil {
                    draft.savedName = sentName
                    draft.savedHome = draft.home
                    draft.projectKey = Self.projectKey(of: draft.home)
                }
                saveConflict = false
                handleRefusal = nil
                await adoptTrust(trust)
                baseline = NSDictionary(dictionary: sent)
                refreshGrantsSummary(debounce: .zero)
            }
            if homeChanged, !(await moveToChosenHome()) { return false }
            return !Task.isCancelled
        } catch let refusal as AgentCodedError where refusal.code == AgentCodedError.agentChanged {
            saveConflict = true
            return false
        } catch let refusal as AgentCodedError where refusal.code == AgentCodedError.agentExists {
            handleRefusal = (draft.name, refusal.message)
            if draft.nameWasEdited {
                checkHandle(debounce: .zero)
            } else {
                suggestName(for: draft.title, debounce: .zero)
            }
            return false
        } catch {
            fail(.save, error)
            return false
        }
    }

    /// Where a write goes: a new agent to the chosen home, a saved one to the home its file is at. A code runtime
    /// has no home to name, so the project on screen stays implied.
    var writeLocation: AgentHomeLocation {
        var place = (draft.savedName == nil ? draft.home : (draft.savedHome ?? draft.home)).location
        if homes == nil { place.home = .onScreen }
        return place
    }

    /// The key the runtime addresses an automation of `home` by: its project, else the shared chat space.
    static func projectKey(of home: AgentHomeChoice) -> String {
        home.projectId ?? ChatProject.sharedChatId
    }

    /// The saved automation moves to the home the form chose. A refusal changes nothing and is shown as the runtime says it.
    private func moveToChosenHome() async -> Bool {
        guard let from = draft.savedHome else { return true }
        do {
            let trust = try await api.moveAgent(name: draft.name, from: from.location, to: draft.home.location)
            draft.savedHome = draft.home
            draft.projectKey = Self.projectKey(of: draft.home)
            await adoptTrust(trust)
            clearFailure(.save)
            return !Task.isCancelled
        } catch let refusal as AgentCodedError {
            fail(.save, AgentHomeRefusal.text(for: refusal))
            return false
        } catch {
            fail(.save, error)
            return false
        }
    }

    /// The saved agent as the runtime lists it now: by handle, in its home.
    private func listedAgent(named name: String) async throws -> AgentSummary? {
        let listed = homes == nil ? try await api.listAgents() : try await api.listAgentsOfEveryProject()
        return listed.first {
            $0.name.caseInsensitiveCompare(name) == .orderedSame
                && (homes == nil || draft.savedHome == nil || $0.homeProjectId == draft.savedHome?.projectId)
        }
    }

    /// "Reload": takes the file from disk and drops the form. The view asks first when the form has edits.
    func reloadFromDisk() {
        guard let name = draft.savedName else { return }
        launch { [weak self] in
            guard let self else { return }
            do {
                let found = try await self.listedAgent(named: name)
                guard !Task.isCancelled else { return }
                guard let agent = found else {
                    self.fail(.save, String(localized: "Could not find @\(name). It may have been deleted."))
                    return
                }
                self.adopt(agent)
            } catch {
                self.fail(.save, error)
            }
        }
    }

    private func adopt(_ agent: AgentSummary) {
        draft = AgentDraft(editing: agent)
        baseline = NSDictionary(dictionary: draft.definition())
        saveConflict = false
        savedByUser = false
        checkResult = nil
        clearFailure(.save)
        loadTriggerSummaries()
        refreshGrantsSummary(debounce: .zero)
        refreshServing()
        refreshThinking()
    }

    /// A save that leaves the file untrusted (or changed) shows the trust card at once; the digest to echo is read
    /// with it. When that read fails the card stays and says so, and "Trust this automation" reads the digest again.
    private func adoptTrust(_ trust: AgentTrust) async {
        draft.trust = trust
        draft.trustDigest = nil
        await loadSavedFacts(failureMatters: trust.needsTrust)
    }

    func loadTrustDigest() async {
        await loadSavedFacts(failureMatters: true)
    }

    /// The facts the runtime holds about the saved file: the digest the next save checks against, the notify mode and
    /// whether the saved grants cover the saved script.
    private func loadSavedFacts(failureMatters: Bool) async {
        do {
            guard let agent = try await listedAgent(named: draft.name) else { return }
            draft.trustDigest = agent.trustDigest
            draft.scriptGranted = agent.scriptGranted
            draft.runtimeNotifyMode = AgentNotifyMode(rawValue: agent.notifyMode)
        } catch {
            if failureMatters { fail(.trust, error) }
        }
    }
}
