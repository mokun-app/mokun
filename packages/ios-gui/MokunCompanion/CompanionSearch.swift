import Foundation
import SwiftUI

/// Which chats the drawer search looks through. The Mac's "Workspace" scope needs a served code workspace,
/// which a companion runtime never has, so the phone offers the two scopes that can answer.
enum CompanionSearchScope: String, CaseIterable, Identifiable {
    case all, archived
    var id: String { rawValue }

    var kinds: [String] { self == .all ? ["chat", "project", "artifact"] : ["chat"] }
}

/// One `searchEverything` hit (`agent/global-search.ts`), read leniently: a field a newer Mac reshapes
/// reads as absent instead of dropping the whole result.
struct CompanionSearchHit: Decodable, Identifiable, Equatable {
    let kind: String
    let id: String
    let title: String
    let subtitle: String
    let modifiedAt: Double
    let projectId: String?
    let projectName: String?
    let sessionId: String?
    let archived: Bool
    let archivedAt: Double?
    let icon: String?
    let color: String?
    let chatCount: Int?
    /// The hit belongs to a Design-tab project.
    let design: Bool

    private enum CodingKeys: String, CodingKey {
        case kind, id, title, subtitle, modifiedAt, projectId, projectName, sessionId, archived, archivedAt
        case icon, color, chatCount, design
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        kind = (try? c.decode(String.self, forKey: .kind)) ?? ""
        id = (try? c.decode(String.self, forKey: .id)) ?? ""
        title = (try? c.decode(String.self, forKey: .title)) ?? ""
        subtitle = (try? c.decode(String.self, forKey: .subtitle)) ?? ""
        modifiedAt = (try? c.decode(Double.self, forKey: .modifiedAt)) ?? 0
        projectId = try? c.decodeIfPresent(String.self, forKey: .projectId)
        projectName = try? c.decodeIfPresent(String.self, forKey: .projectName)
        sessionId = try? c.decodeIfPresent(String.self, forKey: .sessionId)
        archived = (try? c.decodeIfPresent(Bool.self, forKey: .archived)) ?? false
        archivedAt = try? c.decodeIfPresent(Double.self, forKey: .archivedAt)
        icon = try? c.decodeIfPresent(String.self, forKey: .icon)
        color = try? c.decodeIfPresent(String.self, forKey: .color)
        chatCount = try? c.decodeIfPresent(Int.self, forKey: .chatCount)
        design = (try? c.decodeIfPresent(Bool.self, forKey: .design)) ?? false
    }

    /// The chat a tap opens: the chat itself, or the one that made a file.
    var chatId: String? { kind == "chat" ? id : sessionId }
    var date: Date { Date(timeIntervalSince1970: modifiedAt / 1000) }
}

struct CompanionSearchResult: Decodable, Equatable {
    var chats: [CompanionSearchHit] = []
    var projects: [CompanionSearchHit] = []
    var artifacts: [CompanionSearchHit] = []

    var isEmpty: Bool { chats.isEmpty && projects.isEmpty && artifacts.isEmpty }

    private enum CodingKeys: String, CodingKey { case chats, projects, artifacts }

    init() {}

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        chats = (try? c.decode([CompanionSearchHit].self, forKey: .chats)) ?? []
        projects = (try? c.decode([CompanionSearchHit].self, forKey: .projects)) ?? []
        artifacts = (try? c.decode([CompanionSearchHit].self, forKey: .artifacts)) ?? []
    }

    /// The result without the hits of Design-tab projects.
    var withoutDesign: CompanionSearchResult {
        var kept = self
        kept.chats.removeAll(where: \.design)
        kept.projects.removeAll(where: \.design)
        kept.artifacts.removeAll(where: \.design)
        return kept
    }

    static func decode(reply data: Data) -> CompanionSearchResult? {
        struct Reply: Decodable { let result: CompanionSearchResult? }
        return (try? JSONDecoder().decode(Reply.self, from: data))?.result
    }
}

extension CompanionAPI {
    /// Hits per group; a phone screen reads a handful, the runtime caps it anyway.
    nonisolated static let searchLimit = 12

    nonisolated static func searchParams(query: String, scope: CompanionSearchScope) -> [String: Any] {
        ["query": query, "scope": scope.rawValue, "kinds": scope.kinds, "limit": searchLimit]
    }

    /// nil: the Mac did not answer (offline, refused); an empty result is a real "nothing found".
    func searchEverything(query: String, scope: CompanionSearchScope) async -> CompanionSearchResult? {
        guard let reply = await rawAction("searchEverything", params: Self.searchParams(query: query, scope: scope)),
              reply.status == 200 else { return nil }
        return CompanionSearchResult.decode(reply: reply.data).map {
            ChatProjectCatalog.withoutDeleted($0.withoutDesign, catalog: projectCatalog)
        }
    }
}

/// The match of a query inside a hit's title or snippet, marked with the apricot wash. Case and accents
/// fold, so "hausmeister" finds "Hausmeister"; a query that matches nothing leaves the text plain.
enum CompanionSearchHighlight {
    static func attributed(_ text: String, query: String) -> AttributedString {
        var result = AttributedString(text)
        let needle = query.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !needle.isEmpty else { return result }
        var from = text.startIndex
        while from < text.endIndex,
              let found = text.range(of: needle, options: [.caseInsensitive, .diacriticInsensitive], range: from..<text.endIndex),
              let lower = AttributedString.Index(found.lowerBound, within: result),
              let upper = AttributedString.Index(found.upperBound, within: result) {
            result[lower..<upper].backgroundColor = CompanionTheme.rowSelectedFill
            from = found.upperBound
        }
        return result
    }

    /// Ranges (as plain strings) the wash covers, for tests.
    static func matches(_ text: String, query: String) -> [String] {
        let marked = attributed(text, query: query)
        return marked.runs.filter { $0.backgroundColor != nil }.map { String(marked[$0.range].characters) }
    }
}
