// Models/ContextBreakdown.swift
// What the prompt is made of (runtime `contextBreakdown`): already scaled to add up to
// `contextTokens`, so clients neither rescale, re-sort nor classify. A kind or key a newer
// runtime adds still decodes; `ContextBreakdownPresentation` decides what to show.

import Foundation

struct ContextBreakdown: Codable, Equatable, Sendable {
    let totalTokens: Int
    /// The prompt size at which history is compacted.
    let compactAtTokens: Int
    let parts: [Part]

    struct Part: Codable, Equatable, Sendable {
        let kind: String
        let tokens: Int
        let items: [Item]

        init(kind: String, tokens: Int, items: [Item] = []) {
            self.kind = kind
            self.tokens = tokens
            self.items = items
        }

        init(from decoder: Decoder) throws {
            let c = try decoder.container(keyedBy: CodingKeys.self)
            kind = try c.decode(String.self, forKey: .kind)
            tokens = try c.decode(Int.self, forKey: .tokens)
            items = c.decodeLossy(Item.self, forKey: .items)
        }

        private enum CodingKeys: String, CodingKey { case kind, tokens, items }
    }

    struct Item: Codable, Equatable, Sendable {
        let key: String
        let tokens: Int
        /// Calls, tools, images or folded tool names, depending on the key.
        let count: Int?

        init(key: String, tokens: Int, count: Int? = nil) {
            self.key = key
            self.tokens = tokens
            self.count = count
        }
    }

    init(totalTokens: Int, compactAtTokens: Int, parts: [Part]) {
        self.totalTokens = totalTokens
        self.compactAtTokens = compactAtTokens
        self.parts = parts
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        totalTokens = try c.decode(Int.self, forKey: .totalTokens)
        compactAtTokens = try c.decode(Int.self, forKey: .compactAtTokens)
        parts = c.decodeLossy(Part.self, forKey: .parts)
    }

    private enum CodingKeys: String, CodingKey { case totalTokens, compactAtTokens, parts }
}
