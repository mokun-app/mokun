import Foundation

// Pure words and decisions of the preflight ("Check now", the problem pill of an
// agent row, the Results "Problems" reason). The runtime
// sends language-free `code` + `subject`; this is where they become sentences.

/// `checkAgent` result: the doctor's verdict on the saved definition.
struct AgentCheckResult: Decodable, Equatable, Sendable {
    var ok: Bool
    var problems: [AgentDiagnostic]
    /// Epoch milliseconds.
    var checkedAt: Double?

    private enum CodingKeys: String, CodingKey { case ok, problems, checkedAt }

    init(ok: Bool, problems: [AgentDiagnostic] = [], checkedAt: Double? = nil) {
        self.ok = ok
        self.problems = problems
        self.checkedAt = checkedAt
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        let problems = AgentDiagnostic.lossy(try? c.decodeIfPresent([Lossy<AgentDiagnostic>].self, forKey: .problems))
        self.problems = problems
        ok = (try? c.decodeIfPresent(Bool.self, forKey: .ok)) ?? problems.isEmpty
        checkedAt = try? c.decodeIfPresent(Double.self, forKey: .checkedAt)
    }
}

enum AgentDiagnosticText {
    /// One sentence for one fact that stops an unattended start. A code this client does not know reads as a
    /// generic sentence, never as the code itself.
    static func sentence(_ diagnostic: AgentDiagnostic) -> String {
        let subject = diagnostic.subject
        switch diagnostic.code {
        case "needs_trust": return String(localized: "You have not trusted this automation yet. Review it and trust it so it can run.")
        case "model_no_endpoint": return String(localized: "No server address is set for the model \(subject).")
        case "model_unreachable": return String(localized: "The model \(subject) cannot be reached.")
        case "mcp_not_connected", "mcp_disconnected": return String(localized: "\(subject) is not connected.")
        case "script_not_granted": return String(localized: "The command \(subject) is not allowed when unattended.")
        case "folder_missing": return String(localized: "The folder \(subject) does not exist.")
        case "folder_unreadable": return String(localized: "Mokun cannot read the folder \(subject).")
        case "agent_busy": return String(localized: "The previous run is still going.")
        case "lane_busy": return String(localized: "Another run is using the same model.")
        case "queue_removed": return String(localized: "This queued run was removed before it started.")
        case "missed": return String(localized: "Mokun was not running when it was due.")
        case "start_failed": return String(localized: "The run could not be started.")
        default: return String(localized: "Mokun cannot start this automation right now.")
        }
    }

    /// The first problem, and how many more there are: the line under an agent row.
    static func summary(_ diagnostics: [AgentDiagnostic]) -> String? {
        guard let first = diagnostics.first else { return nil }
        let more = diagnostics.count - 1
        return more > 0 ? String(localized: "\(sentence(first)) +\(more) more") : sentence(first)
    }

    /// Facts out of a blocked run's `error` (`code:subject; code:subject`), for a runtime that sent no list.
    static func parse(blockedReason: String) -> [AgentDiagnostic] {
        blockedReason.split(separator: ";").compactMap { part in
            let pieces = part.split(separator: ":", maxSplits: 1, omittingEmptySubsequences: false)
            guard let code = pieces.first?.trimmingCharacters(in: .whitespaces), knownCodes.contains(code) else { return nil }
            let subject = pieces.count > 1 ? pieces[1].trimmingCharacters(in: .whitespaces) : ""
            return AgentDiagnostic(code: code, subject: subject)
        }
    }

    private static let knownCodes: Set<String> = [
        "needs_trust", "model_no_endpoint", "model_unreachable", "mcp_not_connected", "mcp_disconnected",
        "script_not_granted", "folder_missing", "folder_unreadable", "agent_busy", "lane_busy", "queue_removed", "missed", "start_failed"
    ]

    /// Whether this problem is the trust gate (the way out is "Review and trust", not a retry).
    static func needsTrust(_ problems: [AgentDiagnostic]) -> Bool {
        problems.contains { $0.code == "needs_trust" }
    }

    /// A runtime message in words: known facts become sentences; a bare machine code becomes a generic
    /// sentence; any other text (an ordinary error) is kept.
    static func humanize(_ text: String) -> String {
        let facts = parse(blockedReason: text)
        if !facts.isEmpty { return facts.map(sentence).joined(separator: " ") }
        return looksLikeCode(text) ? String(localized: "Mokun cannot start this automation right now.") : text
    }

    private static func looksLikeCode(_ text: String) -> Bool {
        let trimmed = text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard trimmed.contains("_"), !trimmed.contains(" ") else { return false }
        return trimmed.allSatisfy { $0.isLowercase || $0.isNumber || $0 == "_" || $0 == ":" || $0 == ";" }
    }

    /// Why a run in Results counts as a problem, in words; nil for a run that is none.
    static func reason(for run: AgentInboxRun) -> String? {
        guard run.problem else { return nil }
        if !run.problems.isEmpty { return run.problems.map(sentence).joined(separator: " ") }
        if let delivery = run.deliveryError?.nilIfEmpty {
            return String(localized: "The answer could not be saved as a file: \(delivery)")
        }
        guard let reason = run.reason?.nilIfEmpty else { return nil }
        switch reason {
        case "missed": return String(localized: "Skipped: Mokun was not running when it was due.")
        case "agent_busy": return String(localized: "Skipped: the previous run was still going.")
        default:
            if let cause = missedCause(reason) { return String(localized: "Missed: \(humanize(cause))") }
            return humanize(reason)
        }
    }

    /// The `<code:subject>` list after `missed:` (a slot that was neither made up nor run); nil for any other reason.
    static func missedCause(_ reason: String) -> String? {
        let prefix = "missed:"
        guard reason.hasPrefix(prefix) else { return nil }
        return String(reason.dropFirst(prefix.count)).nilIfEmpty
    }

    /// "Skipped 12×" for a skip record that stands for several identical skips; nil for a single one.
    static func skipText(count: Int?) -> String? {
        guard let count, count > 1 else { return nil }
        return String(localized: "Skipped \(count)×")
    }
}

/// A `runAgent` refusal in words (`blocked.problems`, else the runtime's `error`); never a raw code.
struct AgentRunRefusal: LocalizedError, Equatable {
    var problems: [AgentDiagnostic]
    var fallback: String?

    init(problems: [AgentDiagnostic], fallback: String?) {
        self.problems = problems
        self.fallback = fallback
    }

    /// Reads `{success:false, error, blocked:{problems:[{code,subject}]}}`; nil when the answer carries neither.
    init?(result: [String: Any]) {
        let wired = ((result["blocked"] as? [String: Any])?["problems"] as? [[String: Any]] ?? []).compactMap { entry -> AgentDiagnostic? in
            guard let code = entry["code"] as? String else { return nil }
            return AgentDiagnostic(code: code, subject: entry["subject"] as? String ?? "")
        }
        let error = result["error"] as? String ?? result["reason"] as? String
        guard !wired.isEmpty || error != nil else { return nil }
        self.init(problems: wired, fallback: error)
    }

    var needsTrust: Bool {
        AgentDiagnosticText.needsTrust(problems) || (fallback.map(AgentDiagnosticText.parse(blockedReason:)).map(AgentDiagnosticText.needsTrust) ?? false)
    }

    var errorDescription: String? {
        if !problems.isEmpty { return problems.map(AgentDiagnosticText.sentence).joined(separator: " ") }
        guard let fallback = fallback?.nilIfEmpty else { return String(localized: "The runtime refused.") }
        return AgentDiagnosticText.humanize(fallback)
    }
}
