import Foundation

// The permission editor's actions. Each change goes to the runtime (`editAgentGrants`), which owns
// the rule grammar and answers with the new grants; the sections and the sentence come from
// `describeAgentGrants`.

extension AgentEditorModel {
    /// A section row with the date a run last used its rules (display only; the verdict is the runtime's).
    func row(_ id: String, rules: [String], unused: Bool) -> AgentGrantRow {
        AgentGrantRow(id: id, rules: rules, unused: unused, lastUsedAt: AgentGrantUsage.lastUsed(of: rules, in: draft.grantLastUsedAt))
    }

    /// Words for a rule: the runtime's label, else the one `listAgents` sent, else the rule.
    func words(for rule: String) -> String {
        if let label = permissions.labels[rule], !label.isEmpty { return label }
        return AgentGrantText.line(for: rule, labels: draft.grantLabels).primary
    }

    /// Broader read rules the runtime suggests that the agent does not hold and the user did not dismiss.
    var grantSuggestions: [AgentGrantSuggestion] {
        draft.grantSuggestions.filter { !draft.grants.contains($0.rule) && !permissions.dismissedSuggestions.contains($0.rule) }
    }

    /// Tools the latest test run used that no grant holds yet (nothing is checked for the user).
    var testRunSuggestions: [String] {
        suggestedTools.filter { !draft.grants.contains($0) }
    }

    /// Asks the runtime for the sections, the sentence and the words of the current grants, after the user stopped changing them.
    func refreshGrantsSummary(debounce: Duration = .milliseconds(250)) {
        summaryTask?.cancel()
        let grants = draft.grants
        let offers = (grantSuggestions.map(\.rule) + testRunSuggestions).filter { !grants.contains($0) }
        let saved = draft.isNew || isReadOnly ? nil : savedGrants
        summaryTask = Task { [weak self] in
            if debounce > .zero { try? await Task.sleep(for: debounce) }
            guard let self, !Task.isCancelled else { return }
            guard let description = try? await self.api.describeGrants(grants, saved: saved), !Task.isCancelled else { return }
            self.permissions.summary = description.summary
            self.permissions.sections = description.sections
            self.permissions.diff = saved.flatMap { saved in description.diff.map { AgentSavedDiff(saved: saved, changes: $0) } }
            for item in description.items {
                self.permissions.labels[item.rule] = item.label
                self.permissions.items[item.rule] = item
            }
            if !offers.isEmpty, let extra = try? await self.api.describeGrants(offers, saved: nil), !Task.isCancelled {
                for item in extra.items {
                    self.permissions.labels[item.rule] = item.label
                    self.permissions.items[item.rule] = item
                }
            }
        }
    }

    /// Applies one change through the runtime, one at a time so quick clicks build on each other. False when the runtime refused it (the editor shows its sentence where `kind` belongs).
    @discardableResult
    func edit(_ change: AgentGrantChange, failing kind: AgentEditorFailure.Kind = .grants) async -> Bool {
        guard !isReadOnly else { return false }
        let previous = editTask
        let work = Task { @MainActor [weak self] () -> Bool in
            _ = await previous?.value
            guard let self, !Task.isCancelled else { return false }
            do {
                let result = try await self.api.editGrants(self.draft.grants, change: change)
                guard result.success else {
                    self.fail(kind, String(localized: "That change could not be applied."))
                    return false
                }
                self.draft.grants = result.grants
                self.clearFailure(kind)
                self.refreshGrantsSummary(debounce: .zero)
                return true
            } catch {
                // The runtime's sentence says why (a refused host, an unknown folder), so the user can fix it.
                if case APIError.serverError(let sentence) = error { self.fail(kind, sentence) } else { self.fail(kind, error) }
                return false
            }
        }
        // Cancelling the queue slot (`cancelPendingWork`) must reach the unstructured work.
        editTask = Task {
            await withTaskCancellationHandler { _ = await work.value } onCancel: { work.cancel() }
        }
        return await work.value
    }

    func apply(_ change: AgentGrantChange) {
        launch { [weak self] in _ = await self?.edit(change) }
    }

    func removeRules(_ rules: [String]) {
        for rule in rules { apply(.removeRule(rule)) }
        permissions.proposed.removeAll { rules.contains($0) }
    }

    /// A rule the runtime or a dry run proposed: added; the editor marks it as new until the agent is saved.
    func allow(_ rules: [String]) {
        apply(.addRules(rules))
        permissions.proposed.removeAll { rules.contains($0) }
    }

    func apply(_ changes: [AgentGrantChange]) {
        var removed: [String] = []
        for change in changes {
            apply(change)
            if case .removeRule(let rule) = change { removed.append(rule) }
        }
        permissions.proposed.removeAll { removed.contains($0) }
    }

    /// The grants of the last saved definition.
    var savedGrants: [String] { baseline["grants"] as? [String] ?? [] }

    /// The editor's chips, marked against the saved grants (a never-saved agent has nothing to compare with).
    var grantDiff: AgentGrantDiff {
        let current = draft.isNew || isReadOnly || permissions.diff?.saved != savedGrants ? nil : permissions.diff?.changes
        return AgentGrantDiff.make(draft: permissions.sections, changes: current)
    }

    /// Puts the grants back to the saved ones; changes already on their way finish first.
    func revertGrants() {
        let saved = savedGrants
        launch { [weak self] in
            await self?.editTask?.value
            guard let self else { return }
            self.draft.grants = saved
            self.permissions.proposed = []
            self.refreshGrantsSummary(debounce: .zero)
        }
    }

    func dismissSuggestion(_ suggestion: AgentGrantSuggestion) {
        permissions.dismissedSuggestions.insert(suggestion.rule)
    }

    /// Everything the editor offers instead of granting it: suggestions, a dry run's needs, connections not yet allowed.
    func grantOffers(diff: AgentGrantDiff) -> [AgentGrantOffer] {
        let held = Set(draft.grants)
        let sections = permissions.sections
        let groupOf = { (rule: String) in
            AgentGrantGroup(section: self.permissions.items[rule]?.section ?? self.dryRunNeeds?.items.first { $0.rule == rule }?.section ?? "")
        }
        var offers = grantSuggestions.map { suggestion in
            AgentGrantOffer(
                id: "suggestion|\(suggestion.rule)",
                group: permissions.items[suggestion.rule].map { AgentGrantGroup(section: $0.section) } ?? (suggestion.basis == "folder" ? .files : .web),
                label: words(for: suggestion.rule),
                hint: suggestion.examples.isEmpty ? nil : suggestion.examples.joined(separator: ", "),
                change: .addRules([suggestion.rule]),
                rules: [suggestion.rule],
                dismissal: .suggestion(suggestion)
            )
        }
        offers += testRunSuggestions.map { tool in
            AgentGrantOffer(id: "testRun|\(tool)", group: groupOf(tool), label: words(for: tool), hint: String(localized: "Used in the last test run"), change: .addRules([tool]), rules: [tool])
        }
        offers += permissions.proposed.filter { !held.contains($0) }.map { rule in
            AgentGrantOffer(id: "proposed|\(rule)", group: groupOf(rule), label: words(for: rule), hint: String(localized: "Needed by the dry run"), change: .addRules([rule]), rules: [rule])
        }
        offers += sections.connections.filter { $0.connected && !$0.isGranted }.map { connection in
            AgentGrantOffer(
                id: "connection|\(connection.server)",
                group: .connections,
                label: connection.label,
                hint: nil,
                change: nil,
                chipKind: .connection(server: connection.server),
                listsToolsOf: connection.server
            )
        }
        if sections.search == nil {
            offers.append(AgentGrantOffer(id: "search", group: .web, label: String(localized: "Web search"), hint: nil, change: .webSearch(true), chipKind: .search))
        }
        if !sections.fetch.contains(where: { $0.text == nil }) {
            offers.append(AgentGrantOffer(id: "fetch|any", group: .web, label: String(localized: "All websites"), hint: nil, change: .domain(kind: .fetch, text: nil, on: true), chipKind: .fetch(host: nil)))
        }
        let removed = Set(diff.items.filter { $0.status == .removed }.map(\.kind))
        var seen = Set<String>()
        return offers.filter { offer in
            if let kind = offer.chipKind, removed.contains(kind) { return false }
            return seen.insert(offer.id).inserted
        }
    }

    /// Takes an offer: the rule is granted and its proposal is closed.
    func accept(_ offer: AgentGrantOffer) {
        if let change = offer.change { apply(change) }
        permissions.proposed.removeAll { offer.rules.contains($0) }
    }
}
