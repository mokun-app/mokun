import SwiftUI

// MARK: - Web preview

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
    enum Kind: String, Hashable { case searchResults, pageSummary }

    let id: String
    let queryLabel: String?
    let results: [ToolWebResultItem]
    var kind: Kind = .searchResults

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

    /// The runtime's sources of a web step (`MessageCitation`, entities already decoded): title,
    /// site and excerpt per page.
    static func fromCitations(_ citations: [MessageCitation], toolName: String?) -> ToolWebPreviewData? {
        var seen = Set<String>()
        let items: [ToolWebResultItem] = citations.compactMap { citation in
            guard citation.webURL != nil, seen.insert(citation.url).inserted else { return nil }
            let title = citation.title?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
            let snippet = citation.snippet?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
            return ToolWebResultItem(
                id: citation.url,
                title: title.isEmpty ? citation.chipLabel : title,
                url: citation.url,
                snippet: snippet.isEmpty ? nil : snippet
            )
        }
        guard !items.isEmpty else { return nil }
        let name = toolName?.lowercased() ?? ""
        let fetched = name == "web_fetch" || name == "download_file"
        return ToolWebPreviewData(
            id: "cite-\(items.count)-\(items[0].url)",
            queryLabel: nil,
            results: Array(items.prefix(12)),
            kind: fetched ? .pageSummary : .searchResults
        )
    }

    /// The step's cited sources; nil when it has none.
    static func resolve(toolName: String?, citations: [MessageCitation]?) -> ToolWebPreviewData? {
        guard isWebTool(toolName), let citations else { return nil }
        return fromCitations(citations, toolName: toolName)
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
    @Environment(\.openURL) private var openURL

    var body: some View {
        VStack(alignment: .leading, spacing: CompanionSpace.s8) {
            if showsChromeHeader {
                HStack(spacing: CompanionSpace.s6) {
                    Image(systemName: "globe")
                        .companionFont(MokunType.railGlyph)
                        .foregroundStyle(MokunTheme.inkMuted)
                    Text(preview.summaryLine)
                        .companionFont(MokunType.railTitle)
                        .foregroundStyle(MokunTheme.inkMuted)
                    if let query = preview.queryLabel, !query.isEmpty {
                        Text("·").foregroundStyle(MokunTheme.inkMuted.opacity(CompanionOpacity.faint))
                        Text(query)
                            .companionFont(MokunType.railTitle)
                            .foregroundStyle(MokunTheme.inkMuted.opacity(CompanionOpacity.dimmed))
                            .lineLimit(1)
                            .truncationMode(.tail)
                    }
                    Spacer(minLength: 0)
                }
            }

            if preview.results.isEmpty {
                Text("No readable sources in this result.")
                    .companionFont(MokunType.railTitle)
                    .foregroundStyle(MokunTheme.inkMuted.opacity(CompanionOpacity.dimmed))
            } else {
                VStack(alignment: .leading, spacing: CompanionSpace.s10) {
                    ForEach(preview.results) { item in
                        row(item)
                    }
                }
            }
        }
        .padding(.vertical, showsChromeHeader ? 4 : 0)
    }

    /// Site mark, title (two lines), host and excerpt; the whole row opens the page.
    private func row(_ item: ToolWebResultItem) -> some View {
        let hostLike = item.title.contains("://")
            || item.title.lowercased().replacingOccurrences(of: "www.", with: "") == item.host.lowercased()
        let caption = MokunType.railDetail
        return Button {
            if let url = URL(string: item.url) { openURL(url) }
        } label: {
            HStack(alignment: .top, spacing: CompanionSpace.s10) {
                WebSourceMark(host: item.host)
                VStack(alignment: .leading, spacing: CompanionSpace.s2) {
                    if !hostLike {
                        Text(item.title)
                            .companionFont(MokunType.railTitle)
                            .foregroundStyle(CompanionTheme.ink)
                            .lineLimit(2)
                            .multilineTextAlignment(.leading)
                    }
                    Text(item.host)
                        .companionFont(caption)
                        .foregroundStyle(hostLike ? CompanionTheme.ink : CompanionTheme.inkMuted)
                        .lineLimit(1)
                    if let snippet = item.snippet, !snippet.isEmpty {
                        Text(snippet)
                            .companionFont(caption)
                            .foregroundStyle(CompanionTheme.inkSecondary)
                            .lineLimit(2)
                            .multilineTextAlignment(.leading)
                    }
                }
                .frame(maxWidth: .infinity, alignment: .leading)
            }
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityHint("Opens the source")
    }
}

/// A site's letter tile, tinted by host. The runtime sends no icons for search results and the
/// phone does not fetch them: a favicon request would tell each site what the model searched.
private struct WebSourceMark: View {
    let host: String

    var body: some View {
        let tints = CompanionTheme.markTints
        let tint = tints[BrowserPaneFavicon.tintIndex(host: host, count: tints.count)]
        Text(BrowserPaneFavicon.letter(host: host))
            .companionFont(CompanionTheme.chrome(CompanionType.caption, weight: .semibold))
            .foregroundStyle(tint)
            .frame(width: CompanionIconSize.prominent, height: CompanionIconSize.prominent)
            .background(
                tint.opacity(CompanionOpacity.tintStrong),
                in: RoundedRectangle(cornerRadius: CompanionRadius.badge, style: .continuous)
            )
            .accessibilityHidden(true)
    }
}
