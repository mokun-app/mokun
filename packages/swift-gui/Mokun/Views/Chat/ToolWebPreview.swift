import Foundation
import SwiftUI

private extension String {
    /// `http://` or `https://` — a bare `http` prefix also admits `httpx:` and the like.
    var hasWebScheme: Bool {
        let lower = lowercased()
        return lower.hasPrefix("http://") || lower.hasPrefix("https://")
    }
}

/// One human-facing web hit — title, host, optional snippet (no raw JSON).
struct ToolWebResultItem: Identifiable, Hashable {
    let id: String
    let title: String
    let url: String
    let snippet: String?

    var host: String {
        if let host = URL(string: url)?.host, !host.isEmpty {
            return host.replacingOccurrences(of: #"^www\."#, with: "", options: .regularExpression)
        }
        return url
    }
}

struct ToolWebPreviewData: Identifiable, Hashable {
    enum Kind: String, Hashable {
        case searchResults
        case pageSummary
    }

    let id: String
    let queryLabel: String?
    let results: [ToolWebResultItem]
    var kind: Kind = .searchResults
    /// Deep-research digest lines — expand-only, below the source list.
    var findings: [String] = []

    var summaryLine: String {
        switch kind {
        case .pageSummary:
            return results.isEmpty ? String(localized: "No page summary") : String(localized: "Page summary")
        case .searchResults:
            let n = results.count
            if n == 0 { return String(localized: "No sources found") }
            return String(localized: "\(n) sources")
        }
    }

    /// True when expand would show more than the collapsed subtitle alone.
    var hasMeaningfulExpandContent: Bool {
        switch kind {
        case .searchResults:
            return !results.isEmpty
        case .pageSummary:
            guard let item = results.first else { return false }
            let snippet = item.snippet?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
            return snippet.count >= 40
                || !findings.isEmpty
                || (item.url.hasWebScheme && !item.url.contains("example.invalid"))
        }
    }

    /// Research plane: citations ship on the tool message (runtime `extractWebCitations`).
    static func fromCitations(
        _ citations: [MessageCitation],
        queryLabel: String?,
        kind: Kind = .searchResults
    ) -> ToolWebPreviewData? {
        guard !citations.isEmpty else { return nil }
        let items = citations.map { citation in
            ToolWebResultItem(
                id: citation.url,
                title: (citation.title?.trimmingCharacters(in: .whitespacesAndNewlines)).flatMap { $0.isEmpty ? nil : $0 }
                    ?? citation.domain,
                url: citation.url,
                snippet: citation.snippet
            )
        }
        return ToolWebPreviewData(
            id: "cite-\(items.count)-\(items.first?.url ?? "x")",
            queryLabel: queryLabel,
            results: Array(uniqueByID(items).prefix(8)),
            kind: kind
        )
    }

    /// `ForEach` ids are the result URLs; the same URL listed twice shows once.
    private static func uniqueByID(_ items: [ToolWebResultItem]) -> [ToolWebResultItem] {
        var seen = Set<String>()
        return items.filter { seen.insert($0.id).inserted }
    }

    /// Dual-channel expand-only actions (`presentation.actions` / `step.actions`).
    static func fromActions(_ actions: [String], queryLabel: String?, toolName: String?) -> ToolWebPreviewData? {
        guard !actions.isEmpty else { return nil }
        var results: [ToolWebResultItem] = []
        var findings: [String] = []
        let name = toolName?.lowercased() ?? ""

        for action in actions {
            let trimmed = action.trimmingCharacters(in: .whitespacesAndNewlines)
            guard !trimmed.isEmpty else { continue }
            if let parsed = parseActionSourceLine(trimmed) {
                results.append(parsed)
                continue
            }
            if name == "deep_research" {
                if trimmed.hasPrefix("Deep research complete:") {
                    continue
                }
                if trimmed.hasPrefix("URL:") || trimmed.hasPrefix("Path:") || trimmed.hasPrefix("Title:") {
                    continue
                }
                findings.append(trimmed)
            }
        }

        if results.isEmpty, findings.isEmpty { return nil }
        let kind: Kind = name == "web_fetch" || name == "download_file" ? .pageSummary : .searchResults
        return ToolWebPreviewData(
            id: "actions-\(results.count)-\(findings.count)",
            queryLabel: queryLabel,
            results: Array(uniqueByID(results).prefix(8)),
            kind: kind,
            findings: Array(findings.prefix(4))
        )
    }

    private static func parseActionSourceLine(_ line: String) -> ToolWebResultItem? {
        if line.hasPrefix("URL: ") {
            let url = String(line.dropFirst(5)).trimmingCharacters(in: .whitespacesAndNewlines)
            guard url.hasWebScheme else { return nil }
            return ToolWebResultItem(id: url, title: URL(string: url)?.host ?? url, url: url, snippet: nil)
        }
        if let dash = line.range(of: " — http", options: .backwards) {
            let title = String(line[..<dash.lowerBound]).trimmingCharacters(in: .whitespacesAndNewlines)
            let url = String(line[dash.lowerBound...])
                .replacingOccurrences(of: " — ", with: "")
                .trimmingCharacters(in: .whitespacesAndNewlines)
            guard url.hasWebScheme else { return nil }
            return ToolWebResultItem(
                id: url,
                title: title.isEmpty ? (URL(string: url)?.host ?? url) : title,
                url: url,
                snippet: nil
            )
        }
        if line.hasWebScheme {
            return ToolWebResultItem(
                id: line,
                title: URL(string: line)?.host ?? line,
                url: line,
                snippet: nil
            )
        }
        return nil
    }

    static func isWebTool(_ toolName: String?) -> Bool {
        switch toolName?.lowercased() {
        case "web_search", "web_fetch", "web_collect", "deep_research", "download_file":
            return true
        default:
            return false
        }
    }
}

struct ToolWebPreview: View {
    let preview: ToolWebPreviewData
    var showsChromeHeader: Bool = true
    @Environment(\.chatFontSize) private var fontSize
    @Environment(\.openURL) private var openURL

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            if showsChromeHeader {
                HStack(spacing: 6) {
                    Image(systemName: "globe")
                        .font(MokunType.glyph(MokunIconSize.chat(fontSize, offset: -4), weight: .medium))
                        .foregroundStyle(MokunTheme.inkMuted)
                        .accessibilityHidden(true)
                    Text(preview.summaryLine)
                        .font(MokunType.chatUi(fontSize))
                        .foregroundStyle(MokunTheme.inkMuted)
                    if let query = preview.queryLabel, !query.isEmpty {
                        Text("·")
                            .foregroundStyle(MokunTheme.inkMuted.opacity(MokunOpacity.faint))
                        Text(query)
                            .font(MokunType.chatUi(fontSize))
                            .foregroundStyle(MokunTheme.inkMuted.opacity(MokunOpacity.dimmed))
                            .lineLimit(1)
                            .truncationMode(.tail)
                    }
                    Spacer(minLength: 0)
                }
            } else {
                Text(preview.summaryLine)
                    .font(MokunType.chatUi(fontSize))
                    .foregroundStyle(MokunTheme.inkMuted)
            }

            if preview.results.isEmpty, preview.findings.isEmpty {
                MokunEmptyState(compact: "No readable sources in this result.")
            } else {
                VStack(alignment: .leading, spacing: 8) {
                    ForEach(preview.results) { item in
                        let row = VStack(alignment: .leading, spacing: 2) {
                            let normalizedTitle = item.title
                                .lowercased()
                                .replacingOccurrences(of: "www.", with: "")
                                .trimmingCharacters(in: .whitespacesAndNewlines)
                            let titleLooksLikeHost =
                                normalizedTitle == item.host.lowercased()
                                || item.title.contains("://")
                            if !titleLooksLikeHost {
                                Text(item.title)
                                    .font(MokunType.chatUi(fontSize))
                                    .foregroundStyle(MokunTheme.inkMuted)
                                    .lineLimit(2)
                                    .multilineTextAlignment(.leading)
                            }
                            if item.url.hasWebScheme {
                                Text(item.host)
                                    .font(MokunType.chatUi(max(11, fontSize - 1)))
                                    .foregroundStyle(MokunTheme.accent.opacity(MokunOpacity.nearSolid))
                                    .lineLimit(1)
                            } else if !item.host.isEmpty, item.host != item.title {
                                Text(item.host)
                                    .font(MokunType.chatUi(max(11, fontSize - 1)))
                                    .foregroundStyle(MokunTheme.inkMuted.opacity(MokunOpacity.dimmed))
                                    .lineLimit(1)
                            }
                            if let snippet = item.snippet, !snippet.isEmpty {
                                Text(snippet)
                                    .font(MokunType.chatUi(max(11, fontSize - 1)))
                                    .foregroundStyle(MokunTheme.inkMuted.opacity(MokunOpacity.dimmed))
                                    .lineLimit(3)
                                    .multilineTextAlignment(.leading)
                            }
                        }
                        .frame(maxWidth: .infinity, alignment: .leading)

                        if item.url.hasWebScheme, URL(string: item.url) != nil {
                            Button {
                                if let url = URL(string: item.url) {
                                    openURL(url)
                                }
                            } label: {
                                row
                                    .contentShape(Rectangle())
                            }
                            .buttonStyle(.plain)
                        } else {
                            row
                        }
                    }
                    if !preview.findings.isEmpty {
                        VStack(alignment: .leading, spacing: 4) {
                            Text("Key findings")
                                .font(MokunType.chatUi(max(11, fontSize - 1), weight: .semibold))
                                .foregroundStyle(MokunTheme.inkMuted)
                            ForEach(Array(preview.findings.enumerated()), id: \.offset) { _, finding in
                                Text(finding)
                                    .font(MokunType.chatUi(max(11, fontSize - 1)))
                                    .foregroundStyle(MokunTheme.inkMuted)
                                    .fixedSize(horizontal: false, vertical: true)
                            }
                        }
                        .padding(.top, 4)
                    }
                }
            }
        }
        .padding(.vertical, showsChromeHeader ? 4 : 0)
    }
}
