import Foundation

/// The editable content of an e-mail draft: what `updateEmailDraft` sends.
public struct EmailDraftFields: Hashable, Sendable {
    public var to: [String]
    public var cc: [String]
    public var bcc: [String]
    public var subject: String
    public var body: String

    public init(to: [String] = [], cc: [String] = [], bcc: [String] = [], subject: String = "", body: String = "") {
        self.to = to
        self.cc = cc
        self.bcc = bcc
        self.subject = subject
        self.body = body
    }

    /// Addresses typed into a recipient row (`contracts/email-recipients.json`): split on "," / ";"
    /// outside quotes and `<…>` (`"Doe, Jane" <jane@example.com>` is one) and at a newline outside
    /// quotes, trimmed, empties dropped. A backslash escapes the next character inside quotes; a quote that never
    /// closes is read as a plain character so it cannot swallow the rest of the row.
    public static func recipients(from text: String) -> [String] {
        let parts = split(text, honoringQuotes: true) ?? split(text, honoringQuotes: false) ?? []
        return parts
            .map { $0.trimmingCharacters(in: .whitespacesAndNewlines) }
            .filter { !$0.isEmpty }
    }

    /// nil when `honoringQuotes` and a quote is left open.
    private static func split(_ text: String, honoringQuotes: Bool) -> [String]? {
        var parts: [String] = []
        var current = ""
        var quoted = false
        var angle = false
        var escaped = false
        for char in text {
            if escaped {
                escaped = false
                current.append(char)
                continue
            }
            if honoringQuotes, quoted, char == "\\" {
                escaped = true
            } else if honoringQuotes, char == "\"" {
                quoted.toggle()
            } else if !quoted, char == "<" {
                angle = true
            } else if !quoted, char == ">" {
                angle = false
            }
            // "\r\n" is one Character in Swift.
            let lineBreak = char == "\n" || char == "\r\n"
            if !quoted, lineBreak || (!angle && (char == "," || char == ";")) {
                parts.append(current)
                current = ""
            } else {
                current.append(char)
            }
        }
        if quoted { return nil }
        parts.append(current)
        return parts
    }

    /// The text a recipient row shows for a stored address list. A display name
    /// holding a separator is quoted so the row parses back to the same list.
    public static func recipientText(_ addresses: [String]) -> String {
        addresses.map(quotingDisplayName).joined(separator: ", ")
    }

    private static func quotingDisplayName(_ address: String) -> String {
        guard recipients(from: address).count > 1, let open = address.lastIndex(of: "<") else { return address }
        let name = address[..<open].trimmingCharacters(in: .whitespacesAndNewlines)
        guard !name.isEmpty, !name.hasPrefix("\"") else { return address }
        let escaped = name.replacingOccurrences(of: "\\", with: "\\\\").replacingOccurrences(of: "\"", with: "\\\"")
        return "\"\(escaped)\" " + address[open...]
    }

    public var wireParams: [String: Any] {
        ["to": to, "cc": cc, "bcc": bcc, "subject": subject, "body": body]
    }
}

/// `presentation.emailDraft` on the `draft_email` tool row (runtime
/// `agent/presentation/email-draft.ts`). The runtime owns the `mailto:`
/// encoding; clients only open `mailtoUrl`.
public struct EmailDraftPresentation: Codable, Hashable, Sendable {
    public var to: [String]
    public var cc: [String]
    public var bcc: [String]
    public var subject: String
    public var body: String
    public var mailtoUrl: String
    /// ms epoch of the user's last saved edit; absent = as the model drafted it.
    public var editedAt: Double?

    public init(
        to: [String], cc: [String], bcc: [String], subject: String, body: String,
        mailtoUrl: String, editedAt: Double? = nil
    ) {
        self.to = to
        self.cc = cc
        self.bcc = bcc
        self.subject = subject
        self.body = body
        self.mailtoUrl = mailtoUrl
        self.editedAt = editedAt
    }

    public var fields: EmailDraftFields {
        EmailDraftFields(to: to, cc: cc, bcc: bcc, subject: subject, body: body)
    }
}

/// The runtime's answer to one `updateEmailDraft` (`{ success, reason?, mailtoUrl? }`).
public struct EmailDraftSaveResult: Equatable, Sendable {
    public let success: Bool
    public let reason: String?
    /// The `mailto:` URL the runtime built for the saved fields.
    public let mailtoUrl: String?

    public init(success: Bool, reason: String? = nil, mailtoUrl: String? = nil) {
        self.success = success
        self.reason = reason
        self.mailtoUrl = mailtoUrl
    }
}
