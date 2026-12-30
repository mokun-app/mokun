import Foundation

/// One labelled fact of a tool result, already in the UI language.
public struct StepDetailFact: Codable, Hashable, Sendable {
    public let label: String
    public let value: String

    public init(label: String, value: String) {
        self.label = label
        self.value = value
    }
}

/// One verified check of a result (runtime `StepDetailCheck`); failed ones come first.
public struct StepDetailCheck: Codable, Hashable, Sendable {
    public let label: String
    public let passed: Bool
    /// The label is a selector or expression, drawn monospaced.
    public var code: Bool?
    /// Why a failed check failed, one line.
    public var note: String?
    /// Where a failed test failed (`test/tint.test.ts:12`) and the file link that opens it.
    public var place: String?
    public var url: String?

    public init(
        label: String, passed: Bool, code: Bool? = nil, note: String? = nil, place: String? = nil, url: String? = nil
    ) {
        self.label = label
        self.passed = passed
        self.code = code
        self.note = note
        self.place = place
        self.url = url
    }
}

/// One record of a listed result: its name and a few readable values.
public struct StepDetailRecord: Codable, Hashable, Sendable {
    public struct Field: Codable, Hashable, Sendable {
        public let label: String
        public let value: String

        public init(label: String, value: String) {
            self.label = label
            self.value = value
        }
    }

    public let title: String
    public var fields: [Field]?
    /// A short excerpt of the page.
    public var snippet: String?
    /// The page this record opens: its title is a link, `site` (its host) sits quietly after it.
    public var url: String?
    public var site: String?

    public init(
        title: String, fields: [Field]? = nil, snippet: String? = nil, url: String? = nil, site: String? = nil
    ) {
        self.title = title
        self.fields = fields
        self.snippet = snippet
        self.url = url
        self.site = site
    }
}

/// A result that lists records, read for people; `rawLabel` reveals the verbatim output.
public struct StepDetailList: Codable, Hashable, Sendable {
    public let records: [StepDetailRecord]
    /// "+3 more" when the result lists more records than shown.
    public var moreLabel: String?
    public let rawLabel: String

    public init(records: [StepDetailRecord], moreLabel: String? = nil, rawLabel: String) {
        self.records = records
        self.moreLabel = moreLabel
        self.rawLabel = rawLabel
    }
}

/// Verbatim output cut to a preview; `fetchMessageDetails` returns it whole.
public struct StepDetailOutput: Codable, Hashable, Sendable {
    public let preview: String
    public let truncated: Bool
    public var command: String?
    public var exitCode: Int?
    /// Set when the output is verbatim data behind a control of its own, with or without a list.
    public var rawLabel: String?

    public init(
        preview: String, truncated: Bool = false, command: String? = nil, exitCode: Int? = nil,
        rawLabel: String? = nil
    ) {
        self.preview = preview
        self.truncated = truncated
        self.command = command
        self.exitCode = exitCode
        self.rawLabel = rawLabel
    }
}

/// What a finished tool row shows when it opens (runtime `StepDetail`, `contracts/step-detail.json`).
/// The `…Phrase` catalog keys beside the runtime's own words are not decoded: the text arrives in the
/// client's language and no client branches on them.
public struct StepDetail: Codable, Hashable, Sendable {
    public var facts: [StepDetailFact]?
    public var checks: [StepDetailCheck]?
    public var list: StepDetailList?
    /// What a research run found, one line each.
    public var findings: [String]?
    public var output: StepDetailOutput?
    public var failure: String?
    public var failureTruncated: Bool?
    public var images: [String]?

    public init(
        facts: [StepDetailFact]? = nil, checks: [StepDetailCheck]? = nil, list: StepDetailList? = nil,
        findings: [String]? = nil, output: StepDetailOutput? = nil, failure: String? = nil,
        failureTruncated: Bool? = nil, images: [String]? = nil
    ) {
        self.facts = facts
        self.checks = checks
        self.list = list
        self.findings = findings
        self.output = output
        self.failure = failure
        self.failureTruncated = failureTruncated
        self.images = images
    }

    /// The failure's own first line: the row says what really went wrong, not a stock sentence. A run
    /// whose failed check says why carries no failure text: that check's reason is the line, after its
    /// label unless the label is code.
    public var failureHeadline: String? {
        let line = failure?.split(whereSeparator: \.isNewline).first
            .map { $0.trimmingCharacters(in: .whitespaces) }
        if let line, !line.isEmpty { return line }
        guard let check = checks?.first(where: { !$0.passed && !($0.note ?? "").isEmpty }),
              let note = check.note else { return nil }
        return check.code == true ? note : "\(check.label): \(note)"
    }

    /// The raw control's label when the output sits behind it; `nil` when it is shown directly.
    public var rawControlLabel: String? {
        StepDetailRawControl.label(
            hasOutput: output != nil,
            hasList: list != nil,
            outputRawLabel: output?.rawLabel,
            listRawLabel: list?.rawLabel
        )
    }

    public var hasFacts: Bool { !(facts ?? []).isEmpty }
    public var hasChecks: Bool { !(checks ?? []).isEmpty }
    public var hasFailure: Bool { !(failure ?? "").isEmpty }
    public var hasPictures: Bool { !(images ?? []).isEmpty }
    public var hasFindings: Bool { !(findings ?? []).isEmpty }
    public var hasBody: Bool {
        hasFacts || hasChecks || list != nil || hasFindings || hasFailure || output != nil || hasPictures
    }
}
