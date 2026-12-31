import Foundation

// The form of the editor: title and handle, what is missing before Save, triggers, model and notify choices.

enum AgentScriptGrantState: Equatable {
    /// The saved grants cover the saved command (the runtime's verdict).
    case granted
    case notGranted
    /// The script or the grants carry unsaved edits, the agent was never saved, or the runtime did not say.
    case checkedWhenSaved
}

extension AgentEditorModel {
    // MARK: Form

    /// Typing a title asks the runtime for a handle until the user edits the handle itself; a title set by the app
    /// (`debounce: .zero`) is asked for at once.
    func setTitle(_ title: String, debounce: Duration? = nil) {
        draft.title = title
        guard draft.isNew, !draft.nameWasEdited else { return }
        if title.trimmingCharacters(in: .whitespaces).isEmpty {
            nameTask?.cancel()
            draft.name = ""
            return
        }
        suggestName(for: title, debounce: debounce ?? nameDebounce)
    }

    func setName(_ name: String) {
        draft.name = name
        draft.nameWasEdited = true
        handleRefusal = nil
        checkHandle(debounce: nameDebounce)
    }

    /// A handle the app proposes (a template's): the runtime's free one takes its place when it cannot be saved.
    func adoptName(_ name: String) {
        setName(name)
        checkHandle(debounce: .zero, replacing: true)
    }

    /// Asks `suggestAgentName`; a failed or missing route keeps the last answer and the handle stays editable.
    func suggestName(for title: String, debounce: Duration) {
        nameTask?.cancel()
        nameTask = Task { [weak self] in
            if debounce > .zero { try? await Task.sleep(for: debounce) }
            guard let self, !Task.isCancelled else { return }
            guard let free = try? await self.api.suggestAgentName(title: title, handle: nil, projectId: self.formProjectKey),
                  !free.name.isEmpty, !Task.isCancelled, self.draft.title == title, self.draft.isNew, !self.draft.nameWasEdited
            else { return }
            self.draft.name = free.name
        }
    }

    /// Asks the runtime whether the form's handle can be saved.
    func checkHandle(debounce: Duration, replacing: Bool = false) {
        nameTask?.cancel()
        let handle = draft.name
        guard draft.isNew, !handle.isEmpty else { return }
        nameTask = Task { [weak self] in
            if debounce > .zero { try? await Task.sleep(for: debounce) }
            guard let self, !Task.isCancelled else { return }
            guard let check = try? await self.api.suggestAgentName(title: self.draft.title, handle: handle, projectId: self.formProjectKey),
                  !Task.isCancelled, self.draft.name == handle, !check.valid
            else { return }
            if replacing {
                self.draft.name = check.name
            } else if let reason = check.reason?.nilIfEmpty {
                self.handleRefusal = (handle, reason)
            }
        }
    }

    var problem: AgentDraftProblem? {
        if draft.isNew {
            if draft.name.isEmpty { return .name(nil) }
            if let refusal = handleRefusal, refusal.handle == draft.name { return .name(refusal.reason) }
        }
        if draft.title.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty { return .title }
        if draft.usesScript {
            if draft.trimmedScript.isEmpty { return .script }
        } else if draft.prompt.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
            return .instruction
        }
        if draft.triggers.contains(where: Self.isIncomplete) { return .folderMissing }
        return nil
    }

    var canSave: Bool { !isReadOnly && problem == nil && !isSaving && !isTesting && !isStartingRun }

    /// The quiet "Saved" beside the button: an explicit Save went through and the form still equals the file.
    var showsSaved: Bool { savedByUser && !hasUnsavedChanges }

    /// "Run now" and "Test run" never start a version the user is not looking at: with edits pending they save first.
    var startsAfterSaving: Bool { !isReadOnly && (draft.savedName == nil || hasUnsavedChanges) }

    /// Whether "Run now" / "Save and run" can start: an agent that exists on disk, with its edits saveable.
    var canStartRun: Bool {
        guard !isStartingRun, draft.savedName != nil || isReadOnly else { return false }
        return startsAfterSaving ? canSave : true
    }

    /// The pending occurrences of the saved agent in words, soonest due first.
    var pendingLines: [AgentPendingLine] { AgentPendingLine.lines(pending) }

    /// "Did not run at 08:00 — …"; none while occurrences are pending.
    var didNotRunLine: AgentDidNotRunLine? { AgentDidNotRunLine.shown(didNotRun, pending: pending) }

    /// The form differs from the file: replacing the editor would lose that.
    var hasUnsavedChanges: Bool {
        !isReadOnly && (!baseline.isEqual(to: draft.definition() as [AnyHashable: Any]) || homeChanged)
    }

    /// A saved automation's home was picked anew: saving moves it.
    var homeChanged: Bool {
        homes != nil && draft.savedName != nil && draft.savedHome.map { $0 != draft.home } == true
    }

    /// A code project is the one place with a repository whose pull requests can be watched.
    var offersPullRequests: Bool { homes == nil }

    /// The project the runtime addresses calls about the saved agent to; absent in a code runtime and for a new one.
    var projectKey: String? { homes == nil ? nil : draft.projectKey }

    /// The folder the saved file is in; a new agent has none yet, so the form's choice.
    var fileScope: AgentScope { draft.savedHome?.scope ?? draft.scope }

    /// The project key of the form's chosen home, for a run of the form itself: nil in a code runtime and for a
    /// callable automation, the shared space's id without a project.
    var formProjectKey: String? {
        guard homes != nil, !draft.home.callable else { return nil }
        return draft.home.projectId ?? ChatProject.sharedChatId
    }

    /// The folder trigger that still lacks its folder.
    var firstIncompleteTriggerIndex: Int? { draft.triggers.firstIndex(where: Self.isIncomplete) }

    static func isIncomplete(_ trigger: AgentTrigger) -> Bool {
        if case .folder(let folder) = trigger { return folder.path.trimmingCharacters(in: .whitespaces).isEmpty }
        return false
    }

    // MARK: Triggers

    func addTrigger(_ trigger: AgentTrigger) {
        draft.triggers.append(trigger)
        loadTriggerSummaries()
    }

    func replaceTrigger(at index: Int, with trigger: AgentTrigger) {
        guard draft.triggers.indices.contains(index) else { return }
        draft.triggers[index] = trigger
        loadTriggerSummaries()
    }

    /// The runtime's wording of a trigger; its kind until the runtime has answered (`previewAgentTrigger` in flight or failed).
    func summary(of trigger: AgentTrigger) -> String {
        draft.triggerSummaries[trigger.id].flatMap { $0.isEmpty ? nil : $0 } ?? trigger.kindTitle
    }

    /// Asks the runtime to word every trigger it has not worded yet (new, edited and template triggers).
    func loadTriggerSummaries() {
        let missing = draft.triggers.filter { $0.isEditable && draft.triggerSummaries[$0.id] == nil && !Self.isIncomplete($0) }
        guard !missing.isEmpty else { return }
        launch { [weak self] in
            guard let self else { return }
            for trigger in missing {
                guard let preview = try? await self.api.previewTrigger(trigger, count: 1), preview.valid, !preview.summary.isEmpty,
                      !Task.isCancelled
                else { continue }
                self.draft.triggerSummaries[trigger.id] = preview.summary
            }
        }
    }

    func removeTrigger(at index: Int) {
        guard draft.triggers.indices.contains(index) else { return }
        draft.triggers.remove(at: index)
    }

    // MARK: Model

    /// The runtime's verdict: a background run competes with the chat on the chosen model's server.
    var modelWarning: Bool { servingInfo?.warn ?? false }

    /// Unattended runs of this agent wait their turn on the chosen model's server.
    var modelGated: Bool { servingInfo?.gated ?? false }

    /// A level belongs to the model it was picked for, so a new model starts at the app setting.
    func selectModel(_ model: AgentModelRef?) {
        draft.model = model
        draft.thinking = nil
        refreshServing()
        refreshThinking()
    }

    func selectThinking(_ level: String?) {
        draft.thinking = level
    }

    /// Asks which levels the model offers; a failed lookup shows no picker.
    func refreshThinking() {
        thinkingCapabilities = nil
        let pick = draft.model
        launch { [weak self] in
            guard let self else { return }
            let capabilities = try? await self.api.thinkingCapabilities(provider: pick?.provider, model: pick?.id)
            guard !Task.isCancelled, self.draft.model == pick else { return }
            self.thinkingCapabilities = capabilities
        }
    }

    /// Asks where the chosen model is served; a failed lookup shows no warning.
    func refreshServing() {
        servingInfo = nil
        guard let model = draft.model else { return }
        launch { [weak self] in
            guard let self else { return }
            let info = try? await self.api.modelServingSlots(provider: model.provider, model: model.id)
            guard !Task.isCancelled, self.draft.model == model else { return }
            self.servingInfo = info
        }
    }

    // MARK: Notify

    /// What the Afterwards card shows: the written choice, else the mode the runtime computed for the saved agent.
    var effectiveNotifyMode: AgentNotifyMode {
        draft.notifyMode ?? draft.runtimeNotifyMode ?? .always
    }

    /// The runtime has not named a default yet (a new agent): the card says it is chosen when saved.
    var notifyDefaultPending: Bool { draft.notifyMode == nil && draft.runtimeNotifyMode == nil }

    func setNotifyMode(_ mode: AgentNotifyMode) {
        draft.notifyMode = mode
    }

    // MARK: Script

    /// A script agent runs unattended only with a matching `Bash(...)` grant. The verdict is the runtime's, about
    /// the saved agent: with unsaved edits to the script or the grants it waits for Save.
    var scriptGrantState: AgentScriptGrantState {
        guard !draft.isNew, let granted = draft.scriptGranted, !scriptOrGrantsEdited else { return .checkedWhenSaved }
        return granted ? .granted : .notGranted
    }

    private var scriptOrGrantsEdited: Bool {
        let now = draft.definition() as NSDictionary
        return ["mode", "script", "grants"].contains { key in
            !((baseline[key] as AnyObject?) ?? NSNull()).isEqual(now[key] ?? NSNull())
        }
    }

    /// "Allow this command when unattended": the runtime adds the one rule the run needs, or says why it cannot.
    func allowScriptCommand() {
        guard !draft.trimmedScript.isEmpty else { return }
        let change = AgentGrantChange.command(text: draft.trimmedScript, on: true)
        launch { [weak self] in _ = await self?.edit(change, failing: .scriptGrant) }
    }
}
