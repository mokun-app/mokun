// Views/Settings/SettingsProviderSearch.swift
// Settings search results that land on a provider or on a row of the Providers pane: each connected provider by
// name and by its key, "Add a provider with a key", "Model limits".

import Foundation

struct ProviderSearchHit: Identifiable, Equatable {
    let id: String
    let title: String
    /// "Providers › Anthropic": where the hit lands.
    let place: String
    let subtitle: String?
    let target: ProvidersTarget

    var blob: String { [title, place, subtitle].compactMap { $0 }.joined(separator: " ").lowercased() }
}

enum ProviderSearch {
    static func hits(matching query: String, rows: [ProviderSourceRow]) -> [ProviderSearchHit] {
        let tokens = SettingsSearchIndex.searchTokens(query)
        guard !tokens.isEmpty else { return [] }
        return all(rows: rows).filter { hit in tokens.allSatisfy { hit.blob.contains($0) } }
    }

    static func all(rows: [ProviderSourceRow]) -> [ProviderSearchHit] {
        let providers = String(localized: "Providers")
        var hits: [ProviderSearchHit] = rows.map { row in
            let status = ProviderStatusText.trailing(row)
            let isKey = row.kind == .apiKey || row.kind == .custom
            return ProviderSearchHit(
                id: "provider.\(row.id)",
                title: isKey ? String(localized: "\(row.name) · API key") : row.name,
                place: "\(providers) › \(row.name)",
                subtitle: status.flatMap { $0.tone.isProblem ? $0.text : nil },
                target: .provider(row.id)
            )
        }
        hits.append(ProviderSearchHit(
            id: "provider.add", title: String(localized: "Add a provider with a key"),
            place: "\(providers) › \(String(localized: "Add provider"))", subtitle: nil, target: .addProvider
        ))
        hits.append(ProviderSearchHit(
            id: "provider.limits", title: String(localized: "Model limits"),
            place: "\(providers) › \(String(localized: "All models"))", subtitle: nil, target: .allModels
        ))
        return hits
    }
}
