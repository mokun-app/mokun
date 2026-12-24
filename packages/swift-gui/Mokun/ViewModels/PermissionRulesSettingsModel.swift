import Foundation
import Observation

/// State of the Permission rules card: one load on appear and on Reload, plus
/// add / remove in the layers the runtime reports as editable (user and
/// project-local). The runtime validates and writes; this model only carries
/// the draft and shows the runtime's refusal.
@MainActor
@Observable
final class PermissionRulesSettingsModel {
    private(set) var snapshot: PermissionRulesSnapshot?
    private(set) var isLoading = false
    private(set) var isSaving = false
    private(set) var failure: String?
    private(set) var editFailure: String?
    var draftRule = ""
    var draftDecision: PermissionRuleDecision = .deny
    var draftLayer: PermissionRuleSource = .user
    private var loadTask: Task<Void, Never>?
    private var editTask: Task<Void, Never>?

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
            apply(next)
            failure = nil
        } catch {
            guard !Task.isCancelled else { return }
            failure = String(localized: "Failed to load permission rules: \(error.localizedDescription)")
        }
    }

    /// Editable layers the runtime reported, in its order.
    var editableLayers: [EditablePermissionLayer] { snapshot?.editableLayers ?? [] }

    /// Why the draft cannot be added as-is (allow into a layer whose allows are ignored).
    var draftBlockedReason: String? {
        guard draftDecision == .allow,
              let layer = snapshot?.editableLayer(draftLayer),
              !layer.allowHonored
        else { return nil }
        let layerName = draftLayer.editTitle.lowercased()
        return String(localized: "Allow rules in the \(layerName) file are ignored — a project cannot grant itself access. Add allow rules to User instead.")
    }

    var canAddDraft: Bool {
        !isSaving
            && !draftRule.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
            && snapshot?.editableLayer(draftLayer) != nil
            && draftBlockedReason == nil
    }

    func addDraft(_ api: PermissionRulesReading) {
        guard canAddDraft else { return }
        let rule = draftRule.trimmingCharacters(in: .whitespacesAndNewlines)
        startEdit(api, .add, layer: draftLayer, decision: draftDecision, rule: rule, clearsDraft: true)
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
            apply(next)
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

    private func apply(_ next: PermissionRulesSnapshot) {
        snapshot = next
        // Keep the draft on a layer that still exists.
        if !next.editableLayers.isEmpty, next.editableLayer(draftLayer) == nil {
            draftLayer = next.editableLayers[0].source
        }
    }

    /// The runtime's refusal text, without the transport prefix.
    private static func message(of error: Error) -> String {
        if case let APIError.serverError(message) = error { return message }
        return error.localizedDescription
    }
}
