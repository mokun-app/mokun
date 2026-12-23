// ViewModels/LocalModelOffer.swift
// What Mokun's own engine puts in front of someone without a model: the search for one that suits this
// Mac, the suggestion, its download, the finished model. Pure; the card that shows it is `LocalModelOfferCard`.

import Foundation

enum LocalModelOffer: Equatable {
    case looking
    /// Hugging Face did not answer.
    case unreachable
    /// No good model fits this Mac.
    case none
    case suggested(LocalSuggestion, isSmaller: Bool)
    case downloading(LocalDownload)
    case installed(LocalModel, isInUse: Bool)

    /// nil in a build without the engine and until the first answer is there.
    static func make(
        status: LocalEngineStatus?,
        library: LocalLibrary?,
        arriving: LocalDownload?,
        inUse: String?,
        prefersSmaller: Bool
    ) -> LocalModelOffer? {
        guard let status else { return nil }
        if let download = status.downloads.first ?? arriving { return .downloading(download) }
        let own = library?.models.filter { $0.source == .own } ?? []
        if let model = own.first(where: { $0.id == inUse }) ?? own.first {
            return .installed(model, isInUse: model.id == inUse)
        }
        guard let suggestions = status.suggestions else { return nil }
        switch suggestions.phase {
        case .looking: return .looking
        case .failed: return .unreachable
        case .ready:
            if prefersSmaller, let smaller = suggestions.smaller { return .suggested(smaller, isSmaller: true) }
            return suggestions.best.map { .suggested($0, isSmaller: false) } ?? LocalModelOffer.none
        }
    }

    /// The suggestion needs more space than the chosen drive has.
    static func lacksSpace(_ suggestion: LocalSuggestion, in library: LocalLibrary?) -> Bool {
        guard let folder = library?.folder else { return false }
        return folder.freeBytes < suggestion.downloadBytes
    }
}

/// The rows of "Why this one?".
struct LocalModelReason: Identifiable, Equatable {
    let title: String
    let text: String
    var id: String { title }

    static func rows(_ suggestion: LocalSuggestion) -> [LocalModelReason] {
        var rows: [LocalModelReason] = []
        if suggestion.tests > 0 {
            rows.append(LocalModelReason(
                title: String(localized: "Strength", comment: "Why this model: heading"),
                text: String(localized: "Ahead of the other open models that run well here, compared in \(suggestion.tests) public tests", comment: "Why this model: how strong it is")
            ))
        }
        if let quality = LocalModelText.quality(bits: suggestion.bits), let step = LocalModelText.step(bits: suggestion.bits) {
            rows.append(LocalModelReason(title: String(localized: "Quality", comment: "How exact a model version is"), text: "\(quality) (\(step))"))
        }
        if let speed = suggestion.tokensPerSecond {
            // An English word is about three quarters of a token.
            let words = Int((speed * 0.75 / 5).rounded()) * 5
            if words > 0 {
                rows.append(LocalModelReason(
                    title: String(localized: "Speed", comment: "Why this model: heading"),
                    text: String(localized: "About \(words) words a second", comment: "Why this model: how fast it writes")
                ))
            }
        }
        rows.append(LocalModelReason(title: String(localized: "On disk", comment: "Why this model: heading"), text: disk(suggestion)))
        return rows
    }

    private static func disk(_ suggestion: LocalSuggestion) -> String {
        let size = LocalModelText.disk(suggestion.downloadBytes)
        guard suggestion.memory.tableMiB > 0 else { return size }
        let table = LocalModelText.disk(suggestion.memory.tableMiB * 1_048_576)
        return String(
            localized: "\(size). \(table) of it is a word table that is read from the SSD when needed, so it takes no memory.",
            comment: "Why this model: both arguments are sizes, e.g. 52 GB"
        )
    }

    /// "The model takes 31 GB, and a conversation of up to 200 pages takes 7 GB. The rest stays free."
    static func memory(_ memory: LocalMemoryUse, contextTokens: Int) -> String {
        String(
            localized: "The model takes \(LocalModelText.memory(memory.modelMiB)), and a conversation of up to \(LocalModelText.pages(tokens: contextTokens)) pages takes \(LocalModelText.memory(memory.conversationMiB)). The rest stays free.",
            comment: "Why this model: size, number of pages, size"
        )
    }
}
