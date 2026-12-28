import Foundation
import Observation

/// State of the Permission rules row: one load on appear, plus add / remove in
/// the file its level edits (the user file for the app, the local one for a project). The runtime validates and writes; this model only carries
/// the draft and shows the runtime's refusal.
@MainActor
@Observable
final class PermissionRulesSettingsModel {
    let level: ShellSecurityLevel
    private(set) var snapshot: PermissionRulesSnapshot?
    private(set) var isLoading = false
    private(set) var isSaving = false
    private(set) var failure: String?
    private(set) var editFailure: String?
    var draftRule = ""
    var draftDecision: PermissionRuleDecision = .deny
    private var loadTask: Task<Void, Never>?
    private var editTask: Task<Void, Never>?

    init(level: ShellSecurityLevel) { self.level = level }

    /// The layer whose rules are added here.
    var editedLayer: PermissionRuleSource { level == .app ? .user : .local }

    func load(_ api: PermissionRulesReading) {
        loadTask?.cancel()
        loadTask = Task { [weak self] in
            await self?.refresh(api)
        }
    }

    func cancelPendingWork() {
        loadTask?.cancel()
        loadTask = nil
        editTask?.cancel()
        editTask = nil
    }

    func refresh(_ api: PermissionRulesReading) async {
        isLoading = true
        defer { isLoading = false }
        do {
            let next = try await api.getPermissionRules()
            guard !Task.isCancelled else { return }
            snapshot = next
            failure = nil
        } catch {
            guard !Task.isCancelled else { return }
            failure = String(localized: "Failed to load permission rules: \(error.localizedDescription)")
        }
    }

    /// What a rule added here can say: nothing where the runtime edits no file, never "allow" where it is ignored.
    var draftDecisions: [PermissionRuleDecision] {
        guard let layer = snapshot?.editableLayer(editedLayer) else { return [] }
        return PermissionRuleDecision.allCases.filter { $0 != .allow || layer.allowHonored }
    }

    var shownRules: [PermissionRule] { snapshot?.rules(at: level) ?? [] }

    /// Allow rules without effect; only a project's files can hold them.
    var ignoredRules: [String] { level == .app ? [] : snapshot?.ignoredAllowRules ?? [] }

    var canAddDraft: Bool {
        !isSaving
            && !draftRule.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
            && draftDecisions.contains(draftDecision)
    }

    func addDraft(_ api: PermissionRulesReading) {
        guard canAddDraft else { return }
        let rule = draftRule.trimmingCharacters(in: .whitespacesAndNewlines)
        startEdit(api, .add, layer: editedLayer, decision: draftDecision, rule: rule, clearsDraft: true)
    }

    func remove(_ rule: PermissionRule, _ api: PermissionRulesReading) {
        guard snapshot?.isRemovable(rule) == true, !isSaving else { return }
        startEdit(api, .remove, layer: rule.source, decision: rule.decision, rule: rule.raw, clearsDraft: false)
    }

    func edit(
        _ api: PermissionRulesReading,
        _ op: PermissionRuleEditOp,
        layer: PermissionRuleSource,
        decision: PermissionRuleDecision,
        rule: String,
        clearsDraft: Bool
    ) async {
        isSaving = true
        defer { isSaving = false }
        do {
            let next = try await api.editPermissionRule(op, layer: layer, decision: decision, rule: rule)
            guard !Task.isCancelled else { return }
            snapshot = next
            editFailure = nil
            if clearsDraft { draftRule = "" }
        } catch {
            guard !Task.isCancelled else { return }
            editFailure = Self.message(of: error)
        }
    }

    private func startEdit(
        _ api: PermissionRulesReading,
        _ op: PermissionRuleEditOp,
        layer: PermissionRuleSource,
        decision: PermissionRuleDecision,
        rule: String,
        clearsDraft: Bool
    ) {
        editTask?.cancel()
        editTask = Task { [weak self] in
            await self?.edit(api, op, layer: layer, decision: decision, rule: rule, clearsDraft: clearsDraft)
        }
    }

    /// The runtime's refusal text, without the transport prefix.
    private static func message(of error: Error) -> String {
        if case let APIError.serverError(message) = error { return message }
        return error.localizedDescription
    }
}
