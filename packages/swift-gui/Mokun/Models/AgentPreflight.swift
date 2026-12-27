import Foundation

// The preflight ("Check now", the problem line of an agent row, a refused start). The runtime words every fact
// (`text`, `reasonText`) beside its language-free `code` and `subject`; the client shows the sentence and
// branches on the code.

/// A fact that stopped an unattended start (`AgentDiagnosticWire`): a runtime `code`, its `subject` (model, MCP
/// server or folder) and the runtime's sentence in the app's language.
struct AgentDiagnostic: Codable, Hashable, Sendable {
    let code: String
    let subject: String
    let text: String?

    init(code: String, subject: String = "", text: String? = nil) {
        self.code = code
        self.subject = subject
        self.text = text
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        code = try c.decode(String.self, forKey: .code)
        subject = (try? c.decodeIfPresent(String.self, forKey: .subject)) ?? ""
        text = try? c.decodeIfPresent(String.self, forKey: .text)
    }

    /// A list that drops entries it cannot read.
    static func lossy(_ list: [Lossy<AgentDiagnostic>]?) -> [AgentDiagnostic] { list?.compactMap(\.value) ?? [] }
}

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
    /// The runtime's sentence; a generic one, never the code, when it sent none.
    static func sentence(_ text: String?) -> String {
        text?.nilIfEmpty ?? String(localized: "Mokun cannot start this automation right now.")
    }

    static func sentence(_ diagnostic: AgentDiagnostic) -> String { sentence(diagnostic.text) }

    /// The first problem, and how many more there are: the line under an agent row.
    static func summary(_ diagnostics: [AgentDiagnostic]) -> String? {
        guard let first = diagnostics.first else { return nil }
        let more = diagnostics.count - 1
        return more > 0 ? String(localized: "\(sentence(first)) +\(more) more") : sentence(first)
    }

    /// Whether this problem is the trust gate (the way out is "Review and trust", not a retry).
    static func needsTrust(_ problems: [AgentDiagnostic]) -> Bool {
        problems.contains { $0.code == "needs_trust" }
    }

    /// "Skipped 12×" for a skip record that stands for several identical skips; nil for a single one.
    static func skipText(count: Int?) -> String? {
        guard let count, count > 1 else { return nil }
        return String(localized: "Skipped \(count)×")
    }
}

/// A `runAgent` refusal in words (`blocked.problems`, else the runtime's `error`).
struct AgentRunRefusal: LocalizedError, Equatable {
    var problems: [AgentDiagnostic]
    var fallback: String?

    init(problems: [AgentDiagnostic], fallback: String?) {
        self.problems = problems
        self.fallback = fallback
    }

    /// Reads `{success:false, error, blocked:{problems:[{code,subject,text}]}}`; nil when the answer carries neither.
    init?(result: [String: Any]) {
        let wired = ((result["blocked"] as? [String: Any])?["problems"] as? [[String: Any]] ?? []).compactMap { entry -> AgentDiagnostic? in
            guard let code = entry["code"] as? String else { return nil }
            return AgentDiagnostic(code: code, subject: entry["subject"] as? String ?? "", text: entry["text"] as? String)
        }
        let error = result["error"] as? String ?? result["reason"] as? String
        guard !wired.isEmpty || error != nil else { return nil }
        self.init(problems: wired, fallback: error)
    }

    var needsTrust: Bool { AgentDiagnosticText.needsTrust(problems) }

    var errorDescription: String? {
        if !problems.isEmpty { return problems.map { AgentDiagnosticText.sentence($0) }.joined(separator: " ") }
        return fallback?.nilIfEmpty ?? String(localized: "The runtime refused.")
    }
}
