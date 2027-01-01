// RunningWork.swift
// What a runtime says a quit would end (`GET /api/activity` `running`), and its line in the question.

import Foundation

struct RunningWork: Equatable, Decodable {
    enum Kind: String, Decodable {
        case chat, command, terminal, download
    }

    let kind: Kind
    /// Empty for a chat without a title.
    let name: String

    /// Lines shown before "+N". @provenance contract
    static let namedLimit = 5

    /// The rows of an activity answer; one of a kind this app does not know is left out.
    static func rows(activityJSON data: Data) -> [RunningWork] {
        guard let body = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
              let rows = body["running"] as? [[String: Any]]
        else { return [] }
        return rows.compactMap { row in
            guard let kind = (row["kind"] as? String).flatMap(Kind.init), let name = row["name"] as? String else { return nil }
            return RunningWork(kind: kind, name: name)
        }
    }

    var line: String {
        switch kind {
        case .chat: name.isEmpty ? String(localized: "An untitled chat") : String(localized: "Chat: \(name)")
        case .command: String(localized: "Command: \(name)")
        case .terminal: String(localized: "Terminal: \(name)")
        case .download: String(localized: "Download: \(name)")
        }
    }

    /// One line each, the rest as a number.
    static func list(_ rows: [RunningWork]) -> String {
        var lines = rows.prefix(namedLimit).map { "• " + $0.line }
        if rows.count > namedLimit { lines.append("+\(rows.count - namedLimit)") }
        return lines.joined(separator: "\n")
    }
}
