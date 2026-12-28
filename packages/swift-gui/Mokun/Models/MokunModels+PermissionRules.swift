// Models/MokunModels+PermissionRules.swift
// Snapshot of the layered permission rules (IPC `getPermissionRules`, runtime
// `permissions/permission-settings.ts`). The runtime owns parsing, precedence
// (deny > ask > allow), which layers may grant and which the user may edit
// (`editableLayers`; writes via `addPermissionRule` / `removePermissionRule`,
// runtime `permission-settings-writer.ts`); the Mac only lists what it
// reports. Decoding is tolerant: a missing or malformed field reads as empty
// instead of failing the whole pane.

import Foundation

/// Which settings layer a file or rule came from.
enum PermissionRuleSource: String, CaseIterable, Equatable, Sendable {
    case managed
    case user
    case project
    case local
    case claudeImport = "claude-import"
    case session

    var title: String {
        switch self {
        case .managed: return String(localized: "Managed", comment: "Permission settings layer")
        case .user: return String(localized: "User", comment: "Permission settings layer")
        case .project: return String(localized: "Project", comment: "Permission settings layer")
        case .local: return String(localized: "Local", comment: "Permission settings layer")
        case .claudeImport: return "Claude Code"
        case .session: return String(localized: "Session", comment: "Permission settings layer")
        }
    }

    /// Only managed / user layers may grant (allow rules, default mode), and only they count in every project.
    var mayGrant: Bool { self == .managed || self == .user }

    func isShown(at level: ShellSecurityLevel) -> Bool { mayGrant == (level == .app) }
}

enum PermissionRuleDecision: String, CaseIterable, Equatable, Sendable {
    case deny
    case ask
    case allow

    var title: String {
        switch self {
        case .deny: return String(localized: "Deny", comment: "Permission rule decision")
        case .ask: return String(localized: "Ask", comment: "Permission rule decision")
        case .allow: return String(localized: "Allow", comment: "Permission rule decision")
        }
    }

    var systemImage: String {
        switch self {
        case .deny: return "nosign"
        case .ask: return "questionmark.circle"
        case .allow: return "checkmark.circle"
        }
    }
}

struct PermissionRuleFile: Equatable, Identifiable, Sendable {
    let path: String
    let source: PermissionRuleSource
    let exists: Bool
    var id: String { path }
}

struct PermissionRule: Equatable, Identifiable, Sendable {
    let raw: String
    let decision: PermissionRuleDecision
    let source: PermissionRuleSource
    /// A project restriction its file no longer holds; the runtime keeps applying it here until the user removes it.
    var kept = false
    /// A website the user allowed: listed among the standing grants, not here.
    var isSite = false
    var id: String { "\(decision.rawValue)|\(source.rawValue)|\(raw)" }
}

/// A layer the user may edit from Settings (runtime `EDITABLE_PERMISSION_LAYERS`).
struct EditablePermissionLayer: Equatable, Identifiable, Sendable {
    let source: PermissionRuleSource
    let path: String
    /// False when allow rules of this layer are ignored — the runtime refuses to write them.
    let allowHonored: Bool
    var id: String { source.rawValue }
}

struct PermissionRulesSnapshot: Equatable, Sendable {
    var files: [PermissionRuleFile] = []
    var editableLayers: [EditablePermissionLayer] = []
    var rules: [PermissionRule] = []
    var ignoredAllowRules: [String] = []
    var defaultMode: ApprovalMode?
    var errors: [String] = []

    static let empty = PermissionRulesSnapshot()

    /// What one level's page lists, deny before ask before allow: the app's page the layers that count everywhere,
    /// a project's page the layers that live with it.
    func rules(at level: ShellSecurityLevel) -> [PermissionRule] {
        PermissionRuleDecision.allCases.flatMap { decision in
            rules.filter { $0.decision == decision && $0.source.isShown(at: level) && !$0.isSite }
        }
    }

    /// The file a rule of `source` came from.
    func path(of source: PermissionRuleSource) -> String? { files.first { $0.source == source }?.path }

    /// The rule lives in a layer the user edits here, or only this Mac still holds it
    /// (managed / project / imported / session rows in their file stay read-only).
    func isRemovable(_ rule: PermissionRule) -> Bool {
        rule.kept || editableLayers.contains { $0.source == rule.source }
    }

    func editableLayer(_ source: PermissionRuleSource) -> EditablePermissionLayer? {
        editableLayers.first { $0.source == source }
    }

    /// Tolerant decode of the raw IPC result: rows with an unknown source or
    /// decision (newer runtime) or without a path / rule text are dropped.
    static func decode(from result: Any?) -> PermissionRulesSnapshot {
        guard let dict = result as? [String: Any] else { return .empty }
        let files: [PermissionRuleFile] = (dict["files"] as? [Any] ?? []).compactMap { entry in
            guard let row = entry as? [String: Any],
                  let path = row["path"] as? String, !path.isEmpty,
                  let source = (row["source"] as? String).flatMap(PermissionRuleSource.init(rawValue:))
            else { return nil }
            return PermissionRuleFile(path: path, source: source, exists: row["exists"] as? Bool ?? false)
        }
        let rules: [PermissionRule] = (dict["rules"] as? [Any] ?? []).compactMap { entry in
            guard let row = entry as? [String: Any],
                  let raw = row["raw"] as? String, !raw.isEmpty,
                  let decision = (row["decision"] as? String).flatMap(PermissionRuleDecision.init(rawValue:)),
                  let source = (row["source"] as? String).flatMap(PermissionRuleSource.init(rawValue:))
            else { return nil }
            return PermissionRule(raw: raw, decision: decision, source: source, kept: row["kept"] as? Bool ?? false, isSite: row["site"] as? Bool ?? false)
        }
        let editableLayers: [EditablePermissionLayer] = (dict["editableLayers"] as? [Any] ?? []).compactMap { entry in
            guard let row = entry as? [String: Any],
                  let path = row["path"] as? String, !path.isEmpty,
                  let source = (row["source"] as? String).flatMap(PermissionRuleSource.init(rawValue:))
            else { return nil }
            return EditablePermissionLayer(source: source, path: path, allowHonored: row["allowHonored"] as? Bool ?? false)
        }
        return PermissionRulesSnapshot(
            files: files,
            editableLayers: editableLayers,
            rules: rules,
            ignoredAllowRules: (dict["ignoredAllowRules"] as? [Any] ?? []).compactMap { $0 as? String },
            defaultMode: (dict["defaultMode"] as? String).flatMap(ApprovalMode.init(rawValue:)),
            errors: (dict["errors"] as? [Any] ?? []).compactMap { $0 as? String }
        )
    }
}

enum PermissionRuleEditOp: Equatable, Sendable {
    case add
    case remove

    var method: String {
        switch self {
        case .add: return "addPermissionRule"
        case .remove: return "removePermissionRule"
        }
    }
}

/// The settings port. Injected so the model is testable without IPC.
@MainActor
protocol PermissionRulesReading: AnyObject {
    func getPermissionRules() async throws -> PermissionRulesSnapshot
    /// Add / remove one rule in an editable layer; returns the refreshed view.
    func editPermissionRule(
        _ op: PermissionRuleEditOp,
        layer: PermissionRuleSource,
        decision: PermissionRuleDecision,
        rule: String
    ) async throws -> PermissionRulesSnapshot
}
