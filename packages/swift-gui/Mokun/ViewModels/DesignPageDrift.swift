// DesignPageDrift.swift
// A page written before its design's source changed:
// the runtime flags it on the preview listings (`ArtifactPreviewPage.drift`) with the names that
// changed. Report only — the client marks the page where its title shows and lists the names in the
// tooltip; nothing is regenerated. Mirrors Tauri `domain/design-drift.ts`.

import Foundation

/// The components and tokens of a design's source that changed after a page was written
/// (`ArtifactPreviewPage.drift`): the page shows the earlier version of them. Names as the runtime lists them.
struct DesignPageDrift: Equatable {
    let components: [String]
    let tokens: [String]

    /// Nil unless the runtime named something that changed.
    static func decode(_ value: Any?) -> DesignPageDrift? {
        guard let record = value as? [String: Any] else { return nil }
        func names(_ key: String) -> [String] {
            (record[key] as? [Any] ?? []).compactMap { ($0 as? String).flatMap { $0.isEmpty ? nil : $0 } }
        }
        let drift = DesignPageDrift(components: names("components"), tokens: names("tokens"))
        return drift.components.isEmpty && drift.tokens.isEmpty ? nil : drift
    }

    /// One drift for several pages (the board's header): every name once, in the order first seen; nil without any.
    static func merged(_ drifts: [DesignPageDrift]) -> DesignPageDrift? {
        guard !drifts.isEmpty else { return nil }
        func once(_ lists: [[String]]) -> [String] {
            var seen = Set<String>()
            return lists.joined().filter { seen.insert($0).inserted }
        }
        return DesignPageDrift(components: once(drifts.map(\.components)), tokens: once(drifts.map(\.tokens)))
    }

    /// The tooltip: what changed, in plain words, then the names that did.
    var help: String {
        var lines = [String(localized: "The design system changed after this page was made.")]
        if !components.isEmpty {
            lines.append(String(localized: "Components: \(components.joined(separator: ", "))"))
        }
        if !tokens.isEmpty {
            lines.append(String(localized: "Styles: \(tokens.joined(separator: ", "))"))
        }
        return lines.joined(separator: "\n")
    }
}
