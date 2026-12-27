// Chat/StepDetailListViews.swift
// The listed records and research findings of an opened tool row (`StepDetail.list` / `findings`).

import MokunGUIKit
import SwiftUI

extension StepDetailRecord {
    /// The title as a link to its page, then the site in muted text unless the title
    /// or a field spelling out the address already names it;
    /// the plain title without a web address.
    var titleText: AttributedString {
        var text = AttributedString(title)
        guard let url, let target = URL(string: url), target.scheme == "http" || target.scheme == "https" else {
            return text
        }
        text.link = target
        text.foregroundColor = MokunTheme.accent
        let spellsAddress = (fields ?? []).contains { $0.value == url }
        if let site, !site.isEmpty, !spellsAddress, !title.localizedCaseInsensitiveContains(site) {
            var suffix = AttributedString(" · \(site)")
            suffix.foregroundColor = MokunTheme.inkMuted
            text.append(suffix)
        }
        return text
    }
}

/// The records of a listed result: a name per row, its excerpt and a few quiet values below it.
struct StepRecordList: View {
    let list: StepDetailList
    @Environment(\.chatFontSize) private var fontSize

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            ForEach(Array(list.records.enumerated()), id: \.offset) { _, record in
                VStack(alignment: .leading, spacing: 1) {
                    Text(record.titleText)
                        .foregroundStyle(MokunTheme.inkSecondary)
                        .accessibilityLabel(record.title)
                    if let snippet = record.snippet, !snippet.isEmpty {
                        Text(snippet)
                            .foregroundStyle(MokunTheme.inkMuted)
                            .lineLimit(3)
                    }
                    if let fields = record.fields, !fields.isEmpty {
                        Text(fields.map { "\($0.label): \($0.value)" }.joined(separator: " · "))
                            .foregroundStyle(MokunTheme.inkMuted)
                    }
                }
                .font(MokunType.chatCaption(fontSize))
                .textSelection(.enabled)
                .frame(maxWidth: .infinity, alignment: .leading)
            }
            if let more = list.moreLabel {
                Text(more)
                    .font(MokunType.chatCaption(fontSize))
                    .foregroundStyle(MokunTheme.inkMuted)
            }
        }
    }
}

/// What a research run found, one line each under a quiet heading.
struct StepFindingsList: View {
    let findings: [String]
    @Environment(\.chatFontSize) private var fontSize

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            Text("Key findings")
                .fontWeight(.semibold)
            ForEach(Array(findings.enumerated()), id: \.offset) { _, finding in
                Text(finding)
                    .textSelection(.enabled)
                    .fixedSize(horizontal: false, vertical: true)
            }
        }
        .font(MokunType.chatCaption(fontSize))
        .foregroundStyle(MokunTheme.inkMuted)
        .frame(maxWidth: .infinity, alignment: .leading)
    }
}

/// Plain-text helpers of the detail body.
enum StepDetailText {
    private static let linkDetector = try? NSDataDetector(
        types: NSTextCheckingResult.CheckingType.link.rawValue
    )

    /// A value with its http(s) links made clickable.
    static func linked(_ value: String) -> AttributedString {
        var text = AttributedString(value)
        guard let detector = linkDetector else { return text }
        let range = NSRange(value.startIndex..., in: value)
        for match in detector.matches(in: value, range: range) {
            guard let url = match.url, url.scheme == "http" || url.scheme == "https",
                  let span = Range<AttributedString.Index>(match.range, in: text) else { continue }
            text[span].link = url
            text[span].foregroundColor = MokunTheme.accent
            text[span].underlineStyle = .single
        }
        return text
    }

    /// Whether a text takes more than `rows` rows of the block, long lines counted as they wrap.
    static func exceeds(_ text: String, rows: Int) -> Bool {
        var used = 0
        for line in text.split(separator: "\n", omittingEmptySubsequences: false) {
            used += max(1, (line.count + charactersPerRow - 1) / charactersPerRow)
            if used > rows { return true }
        }
        return false
    }

    /// Code characters on one row at the usual chat column width.
    private static let charactersPerRow = 80
}
