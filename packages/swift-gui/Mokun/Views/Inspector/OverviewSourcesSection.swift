import MokunGUIKit
import SwiftUI
import AppKit

/// Sources: every cited source of the chat, newest first, as panel list rows like the files.
struct OverviewSourcesSection: View {
    let sources: [MessageCitation]
    let isOpen: Bool
    let onToggle: () -> Void
    @State private var showsAll = false

    private static let collapsedCount = 6

    var body: some View {
        let visible = showsAll ? sources : Array(sources.prefix(Self.collapsedCount))
        MokunSectionHeader(title: String(localized: "Sources"), count: sources.count, isOpen: isOpen, onToggle: onToggle)
        if isOpen {
            VStack(alignment: .leading, spacing: 0) {
                ForEach(visible) { source in
                    OverviewSourceRow(source: source)
                }
            }
            if sources.count > Self.collapsedCount {
                Button(showsAll ? String(localized: "Show fewer") : String(localized: "Show all \(sources.count)")) {
                    withAnimation(MokunMotion.standard) { showsAll.toggle() }
                }
                .buttonStyle(.plain)
                .font(MokunType.chrome(MokunType.caption, weight: .medium))
                .foregroundStyle(MokunTheme.accent)
                .frame(minHeight: MokunPanelListMetrics.headerHeight)
            }
        }
    }
}

/// One source: a neutral tile with the site's icon, else the domain's letter (a document glyph for a file),
/// the title over the domain. A title that only repeats the domain stands alone.
struct OverviewSourceRow: View {
    let source: MessageCitation

    private var isFile: Bool { URL(string: source.url)?.isFileURL == true }
    private var title: String { source.title?.nilIfEmpty ?? source.domain }

    /// A citation URL is model text: it opens only as `ChatLinkOpenPolicy` allows.
    private func open() {
        if let url = URL(string: source.url) { _ = ChatLinkOpenPolicy.open(url) }
    }

    private var tile: MokunIconTile {
        if isFile { return .listRow(systemImage: "doc") }
        if let icon = BrowserFavicon.image(source.favicon) { return .listRow(image: icon) }
        return .listRow(letter: String(source.domain.prefix(1)).uppercased())
    }

    var body: some View {
        MokunListRow(
            tile: tile,
            title: title,
            detail: title == source.domain ? nil : source.domain,
            titleTruncation: .tail,
            action: open
        )
        .help(source.url)
        .mokunContextMenu {
            Button("Open") { open() }
            Button("Copy link") {
                NSPasteboard.general.clearContents()
                NSPasteboard.general.setString(source.url, forType: .string)
            }
        }
    }
}


/// Sources of the transcript and the Overview's content rule.
enum ChatOverviewSources {
    /// Every cited source in the transcript, newest first, one row per URL.
    /// Web sources ride on the tool results (`web_search` / `web_fetch`) — the
    /// same set the transcript's answer Sources row pairs with its reply. A
    /// site's icon, which only a loaded page carries, shows on every source of
    /// that site.
    static func collect(from messages: [StoreMessage]) -> [MessageCitation] {
        var seen = Set<String>()
        var result: [MessageCitation] = []
        var icons: [String: String] = [:]
        for message in messages.reversed() where message.isTool || message.isAssistant {
            for citation in message.citations ?? [] {
                if let favicon = citation.favicon, icons[citation.domain] == nil { icons[citation.domain] = favicon }
                guard seen.insert(citation.url).inserted else { continue }
                result.append(citation)
            }
        }
        guard !icons.isEmpty else { return result }
        return result.map { citation in
            var shown = citation
            shown.favicon = citation.favicon ?? icons[citation.domain]
            return shown
        }
    }

    /// Whether the chat inspector has anything to show: evidence of work — plan, this chat's files, sources,
    /// shell work or agents. Feeds `MainShellLayout` (auto keeps an empty one closed). A working folder or the
    /// project library alone does not open it.
    static func hasContent(facts: TranscriptFacts, catalog: ChatFileCatalog) -> Bool {
        facts.todoCount > 0 || facts.sourceCount > 0 || facts.hasShellToolRows || facts.hasSubAgentRuns
            || !catalog.chatFiles.isEmpty
    }
}
