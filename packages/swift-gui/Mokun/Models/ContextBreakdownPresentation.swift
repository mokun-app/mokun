// Models/ContextBreakdownPresentation.swift
// The context popover's breakdown, ready to draw: labels, metas, tints and the
// window arithmetic. The runtime already scaled the parts to the prompt size, so
// nothing here rescales, re-sorts or classifies; an unknown kind is skipped, an unknown item
// key reads "Other".

import Foundation

struct ContextBreakdownPresentation: Equatable {
    /// Categorical hue of a part; the view maps it to the palette tint.
    enum Tint: Equatable { case indigo, orange, teal, blue, purple, pink }

    struct ItemRow: Equatable, Identifiable {
        let id: String
        let label: String
        let meta: String?
        let tokens: Int
        /// Share of its part, 0…1.
        let share: Double
    }

    struct PartRow: Equatable, Identifiable {
        let id: String
        let label: String
        let meta: String?
        let tint: Tint
        let tokens: Int
        /// Share of the window, 0…1 — also the width of its segment in the bar.
        let windowShare: Double
        let items: [ItemRow]
    }

    let rows: [PartRow]
    let windowTokens: Int
    let freeTokens: Int
    let freeShare: Double
    /// Where the hatched region of the bar starts, 0…1 of the window.
    let compactShare: Double
    let compactAtTokens: Int
    let leftUntilCompaction: Int

    /// Nil while the window is unknown: shares have nothing to be a share of.
    init?(_ breakdown: ContextBreakdown, contextTokens: Int, windowTokens: Int) {
        guard windowTokens > 0 else { return nil }
        let window = Double(windowTokens)
        self.windowTokens = windowTokens
        rows = breakdown.parts.compactMap { Self.row($0, window: window) }
        freeTokens = max(0, windowTokens - contextTokens)
        freeShare = Double(freeTokens) / window
        compactAtTokens = breakdown.compactAtTokens
        compactShare = min(1, max(0, Double(breakdown.compactAtTokens) / window))
        leftUntilCompaction = max(0, breakdown.compactAtTokens - contextTokens)
    }

    /// Whole percent of a 0…1 share; a share that rounds to 0 but exists reads "<1 %", never "0 %" or "1 %".
    static func percentText(_ share: Double, locale: Locale) -> String {
        let whole = (share * 100).rounded() / 100
        if share > 0, whole == 0 { return "<" + 0.01.formatted(.percent.locale(locale)) }
        return whole.formatted(.percent.locale(locale))
    }

    // MARK: - Parts

    private static func row(_ part: ContextBreakdown.Part, window: Double) -> PartRow? {
        guard part.tokens > 0, let style = style(of: part.kind) else { return nil }
        let items = part.items.compactMap { item($0, partTokens: part.tokens) }
        return PartRow(
            id: part.kind,
            label: style.label,
            meta: meta(of: part),
            tint: style.tint,
            tokens: part.tokens,
            windowShare: Double(part.tokens) / window,
            items: items
        )
    }

    private static func style(of kind: String) -> (label: String, tint: Tint)? {
        switch kind {
        case "system": (String(localized: "System prompt"), .indigo)
        case "tools": (String(localized: "Tools"), .orange)
        case "context": (String(localized: "Background"), .teal)
        case "conversation": (String(localized: "Conversation"), .blue)
        case "toolResults": (String(localized: "Tool results"), .purple)
        case "attachments": (String(localized: "Attachments"), .pink)
        default: nil
        }
    }

    private static func meta(of part: ContextBreakdown.Part) -> String? {
        switch part.kind {
        case "tools":
            let count = part.items.reduce(0) { $0 + ($1.count ?? 0) }
            return count > 0 ? String(localized: "\(count) tools") : nil
        case "toolResults":
            let count = part.items.filter { $0.key.hasPrefix("tool:") }.reduce(0) { $0 + ($1.count ?? 0) }
            return count > 0 ? String(localized: "\(count) calls") : nil
        case "attachments":
            let count = part.items.first { $0.key == "images" }?.count ?? 0
            return count > 0 ? String(localized: "\(count) images") : nil
        default:
            return nil
        }
    }

    // MARK: - Items

    private static func item(_ item: ContextBreakdown.Item, partTokens: Int) -> ItemRow? {
        guard item.tokens > 0 else { return nil }
        return ItemRow(
            id: item.key,
            label: label(of: item),
            meta: itemMeta(item),
            tokens: item.tokens,
            share: min(1, Double(item.tokens) / Double(partTokens))
        )
    }

    private static func label(of item: ContextBreakdown.Item) -> String {
        if item.key.hasPrefix("mcp:") { return String(localized: "MCP · \(String(item.key.dropFirst(4)))") }
        if item.key.hasPrefix("tool:") { return String(item.key.dropFirst(5)) }
        switch item.key {
        case "rules": return String(localized: "Mokun’s rules")
        case "project": return String(localized: "Project & environment")
        case "builtin": return String(localized: "Built-in")
        case "memory": return String(localized: "Memories")
        case "skills": return String(localized: "Loaded skills")
        case "sessionContext": return String(localized: "Date, folder & skill list")
        case "notices": return String(localized: "Notes from Mokun")
        case "user": return String(localized: "Your messages")
        case "assistant": return String(localized: "Replies")
        case "toolCalls": return String(localized: "Tool calls")
        case "reasoning": return String(localized: "Reasoning")
        case "summary": return String(localized: "Summary")
        case "otherTools": return String(localized: "\(item.count ?? 0) more")
        case "images": return String(localized: "Images")
        default: return String(
            localized: "contextBreakdown.unknownItem", defaultValue: "Other",
            comment: "A part of the context a newer runtime sends that this app cannot name"
        )
        }
    }

    private static func itemMeta(_ item: ContextBreakdown.Item) -> String? {
        guard let count = item.count, count > 0, item.key != "otherTools" else { return nil }
        return item.key.hasPrefix("tool:") ? String(localized: "\(count)×") : count.formatted()
    }
}
