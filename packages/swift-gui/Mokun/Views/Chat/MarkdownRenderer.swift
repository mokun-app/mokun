// Chat/MarkdownRenderer.swift
// Full block-aware Markdown renderer extracted from ChatView.
// Handles headings, horizontal rules, bullet/numbered lists, fenced code blocks,
// blockquotes, tables, and inline markdown (bold, italic, `code`, links).

import MokunGUIKit
import SwiftUI

private struct MarkdownProseForegroundKey: EnvironmentKey {
    static let defaultValue: Color? = nil
}

private struct MarkdownProseItalicKey: EnvironmentKey {
    static let defaultValue = false
}

private struct MarkdownPreferUiFontKey: EnvironmentKey {
    static let defaultValue = false
}

private struct ProseFaceKey: EnvironmentKey {
    static let defaultValue = ProseFace.serif
}

private struct MarkdownLiveContentKey: EnvironmentKey {
    static let defaultValue = false
}

private struct MarkdownCitationSourcesKey: EnvironmentKey {
    static let defaultValue: [MessageCitation] = []
}

extension EnvironmentValues {
    var markdownProseForeground: Color? {
        get { self[MarkdownProseForegroundKey.self] }
        set { self[MarkdownProseForegroundKey.self] = newValue }
    }

    var markdownProseItalic: Bool {
        get { self[MarkdownProseItalicKey.self] }
        set { self[MarkdownProseItalicKey.self] = newValue }
    }

    /// Thinking / tool chrome: sans at the quieter rhythm. Answers leave this false.
    var markdownPreferUiFont: Bool {
        get { self[MarkdownPreferUiFontKey.self] }
        set { self[MarkdownPreferUiFontKey.self] = newValue }
    }

    /// The face of chat body text on this surface, set once at the window root.
    var proseFace: ProseFace {
        get { self[ProseFaceKey.self] }
        set { self[ProseFaceKey.self] = newValue }
    }

    /// The face markdown body text is set in: thinking and tool chrome are
    /// always sans, answers follow the surface.
    var markdownBodyFace: ProseFace {
        markdownPreferUiFont ? .sans : proseFace
    }

    /// Set under live tails so nested prose skips the memo caches too.
    var markdownLiveContent: Bool {
        get { self[MarkdownLiveContentKey.self] }
        set { self[MarkdownLiveContentKey.self] = newValue }
    }

    var markdownCitationSources: [MessageCitation] {
        get { self[MarkdownCitationSourcesKey.self] }
        set { self[MarkdownCitationSourcesKey.self] = newValue }
    }
}

extension View {
    @ViewBuilder
    func markdownProseItalic(_ active: Bool) -> some View {
        if active {
            self.italic()
        } else {
            self
        }
    }

    func markdownPreferUiFont(_ active: Bool = true) -> some View {
        environment(\.markdownPreferUiFont, active)
    }

    func markdownCitationSources(_ citations: [MessageCitation]) -> some View {
        environment(\.markdownCitationSources, citations)
    }
}

// MARK: - MarkdownText

/// Parse-result memoization: finalized messages and frozen streaming segments
/// render the same string many times (every unrelated state change re-runs
/// view bodies) — re-tokenizing a multi-KB document each time is wasted work.
/// NSCache evicts under memory pressure automatically.
private final class ParsedBlocksBox: Sendable {
    let blocks: [MarkdownText.Block]
    init(_ blocks: [MarkdownText.Block]) { self.blocks = blocks }
}

// NSCache is thread-safe; `nonisolated(unsafe)` covers only the global binding
// under Swift 6 complete concurrency (parse may run from detached timeline rebuilds).
private nonisolated(unsafe) let parsedBlocksCache: NSCache<NSString, ParsedBlocksBox> = {
    let cache = NSCache<NSString, ParsedBlocksBox>()
    cache.countLimit = 256
    return cache
}()

struct MarkdownText: View {
    let value: String
    /// Live tails (streaming answer tail, live reasoning window) are new strings
    /// on every frame: caching them only evicts finished messages from the LRU.
    let cachesParse: Bool
    @Environment(\.markdownCitationSources) private var citationSources
    @Environment(\.markdownLiveContent) private var insideLiveContent

    init(_ value: String, stripXml: Bool = true, cachesParse: Bool = true) {
        self.value = stripXml ? stripXmlToolMarkup(value, memoize: cachesParse) : value
        self.cachesParse = cachesParse
    }

    nonisolated static func parseBlocksCached(_ input: String, cachesParse: Bool = true) -> [Block] {
        guard cachesParse else { return parseBlocks(input) }
        let key = input as NSString
        if let hit = parsedBlocksCache.object(forKey: key) {
            return hit.blocks
        }
        let blocks = parseBlocks(input)
        parsedBlocksCache.setObject(ParsedBlocksBox(blocks), forKey: key)
        return blocks
    }

    var body: some View {
        let live = !cachesParse || insideLiveContent
        let blocks = MarkdownText.parseBlocksCached(value, cachesParse: !live)
        MarkdownBlockStack(blocks: blocks, sectionDividers: true)
            .markdownCitationSources(citationSources)
            .environment(\.markdownLiveContent, live)
    }

    // MARK: Block types

    enum Block: Identifiable, Sendable {
        case prose(String)
        case code(lang: String, code: String)
        case mermaid(String)
        case math(String)
        case image(alt: String, url: String)
        case html(String)
        case details(summary: String, blocks: [Block])
        case heading(level: Int, text: String)
        case rule
        case bulletList(items: [ListItem])
        case numberedList(items: [(Int, ListItem)])
        case table(headers: [String], alignments: [TableAlignment], rows: [[String]])
        case blockquote(blocks: [Block])
        case footnotes([Footnote])

        var id: String {
            switch self {
            case .prose(let text): return "prose:\(text.hashValue)"
            case .code(let lang, let code): return "code:\(lang):\(code.hashValue)"
            case .mermaid(let code): return "mermaid:\(code.hashValue)"
            case .math(let expr): return "math:\(expr.hashValue)"
            case .image(let alt, let url): return "image:\(alt):\(url.hashValue)"
            case .html(let html): return "html:\(html.hashValue)"
            case .details(let summary, let blocks):
                return "details:\(summary.hashValue):\(blocks.map(\.id).joined(separator: ","))"
            case .heading(let level, let text): return "heading:\(level):\(text.hashValue)"
            case .rule: return "rule"
            case .bulletList(let items): return "bullets:\(items.map(\.id).joined(separator: ","))"
            case .numberedList(let items):
                return "numbered:\(items.map { "\($0.0):\($0.1.id)" }.joined(separator: ","))"
            case .table(let headers, _, let rows):
                return "table:\(headers.hashValue):\(rows.hashValue)"
            case .blockquote(let blocks):
                return "quote:\(blocks.map(\.id).joined(separator: ","))"
            case .footnotes(let notes):
                return "footnotes:\(notes.map(\.id).joined(separator: ","))"
            }
        }
    }

    nonisolated static func shouldShowSectionSeparator(before block: Block, at index: Int, in blocks: [Block]) -> Bool {
        guard index > 0 else { return false }
        guard case .heading(let level, _) = block, level <= 2 else { return false }

        let previous = blocks[index - 1]
        switch previous {
        case .heading, .rule:
            return false
        default:
            return true
        }
    }

    enum TableAlignment: Sendable {
        case leading, center, trailing
    }

    struct Footnote: Identifiable, Sendable {
        let id: String
        let number: Int
        let text: String
    }

    /// A list item — may be a task item or plain text, optionally with nested children.
    struct ListItem: Identifiable, Sendable {
        enum Kind: Sendable { case plain, taskUnchecked, taskChecked }
        let kind: Kind
        let text: String
        /// Source number of a numbered item nested below another item; top-level
        /// numbers live in `Block.numberedList`.
        let number: Int?
        var children: [ListItem]

        init(kind: Kind, text: String, number: Int? = nil, children: [ListItem] = []) {
            self.kind = kind
            self.text = text
            self.number = number
            self.children = children
        }

        var id: String {
            "\(kind):\(number ?? 0):\(text.hashValue):\(children.map(\.id).joined(separator: ","))"
        }
    }

}

// MARK: - Block View Router

struct MarkdownSectionDivider: View {
    var body: some View {
        Divider()
            .overlay(MokunTheme.border.opacity(MokunOpacity.dimmed))
            .padding(.top, 2)
            .padding(.bottom, -2)
    }
}

/// Renders one island block of `MarkdownBlockStack`. Text kinds (prose,
/// heading, lists, quote) reach it only when they hold KaTeX inline math —
/// everything else of theirs renders in a flow run.
struct MarkdownBlockView: View {
    let block: MarkdownText.Block

    var body: some View {
        switch block {
        case .prose(let text):
            let trimmed = text.trimmingCharacters(in: .whitespacesAndNewlines)
            if !trimmed.isEmpty {
                MarkdownProseView(trimmed)
            }
        case .code(let lang, let code):
            let normalizedLang = lang.lowercased().trimmingCharacters(in: .whitespacesAndNewlines)
            if normalizedLang == "html" || normalizedLang == "htm" {
                HTMLSnippetBlock(html: code)
            } else {
                CodeBlock(language: lang, code: code)
            }
        case .mermaid(let code):
            MermaidBlock(code: code)
        case .math(let expression):
            MathBlock(expression: expression)
        case .image(let alt, let url):
            MarkdownImageBlock(alt: alt, url: url)
        case .html(let html):
            HTMLSnippetBlock(html: html)
        case .details(let summary, let blocks):
            DetailsBlock(summary: summary, blocks: blocks)
        case .heading(let level, let text):
            HeadingBlock(level: level, text: text)
        case .rule:
            Divider().padding(.vertical, 2)
        case .bulletList(let items):
            BulletListBlock(items: items)
        case .numberedList(let items):
            NumberedListBlock(items: items)
        case .table(let headers, let alignments, let rows):
            TableBlock(headers: headers, alignments: alignments, rows: rows)
        case .blockquote(let inner):
            BlockquoteBlock(blocks: inner)
        case .footnotes(let footnotes):
            FootnotesBlock(footnotes: footnotes)
        }
    }
}

// MARK: - Heading Block

struct HeadingBlock: View {
    let level: Int
    let text: String
    @Environment(\.chatFontSize) private var fontSize

    var body: some View {
        MarkdownProseView(
            text,
            font: headingFont,
            foreground: MokunTheme.ink
        )
            .padding(.top, topPadding)
            .frame(maxWidth: .infinity, alignment: .leading)
    }

    private var headingFont: Font {
        switch level {
        case 1: return MokunTheme.proseFont(MokunType.chatSize(fontSize, offset: 8, min: 22, max: 30), weight: .semibold)
        case 2: return MokunTheme.proseFont(MokunType.chatSize(fontSize, offset: 4, min: 18, max: 24), weight: .semibold)
        default: return MokunTheme.proseFont(MokunType.chatSize(fontSize, offset: 1, min: 15, max: 20), weight: .semibold)
        }
    }
    private var topPadding: CGFloat { level == 1 ? 6 : 3 }
}
