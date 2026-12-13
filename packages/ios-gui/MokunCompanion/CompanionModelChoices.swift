import Foundation

/// One checked model of the Mac's Providers settings (`modelChoices` of the state snapshot).
struct CompanionModelChoice: Codable, Equatable, Hashable {
    let provider: String
    let providerLabel: String
    let model: String
    /// Set by a Mac that pauses the models of a provider whose credential is gone; older Macs omit it.
    var paused: CompanionModelPause? = nil
}

/// Why a checked model is paused on the Mac; it comes back by itself once a working key or sign-in is saved.
enum CompanionModelPause: String, Codable, Equatable, Hashable {
    case needsKey, keyRejected, signInExpired

    /// A reason a newer Mac adds later still pauses the row: unselectable is the safe reading.
    init(from decoder: Decoder) throws {
        let raw = try decoder.singleValueContainer().decode(String.self)
        self = Self(rawValue: raw) ?? .needsKey
    }

    var reason: String {
        switch self {
        case .needsKey, .keyRejected: String(localized: "Needs key on Mac")
        case .signInExpired: String(localized: "Sign in again on Mac")
        }
    }

    func accessibilityLabel(model: String) -> String {
        switch self {
        case .needsKey, .keyRejected: String(localized: "\(model), paused, needs key on Mac")
        case .signInExpired: String(localized: "\(model), paused, sign in again on Mac")
        }
    }
}

/// One provider's models in the picker; an empty `provider` is the flat list of an older Mac.
struct CompanionModelGroup: Identifiable, Equatable {
    let provider: String
    let label: String
    let models: [String]
    var paused: [String: CompanionModelPause] = [:]
    var id: String { provider }
}

enum CompanionModelChoices {
    /// Providers by first appearance and models in the order sent — the runtime already sorts them the way the
    /// Mac picker does. Without `choices` (older Mac) the flat `availableModels` list is one unlabeled group.
    static func groups(choices: [CompanionModelChoice]?, availableModels: [String]?) -> [CompanionModelGroup] {
        guard let choices else {
            let flat = availableModels ?? []
            return flat.isEmpty ? [] : [CompanionModelGroup(provider: "", label: "", models: flat)]
        }
        var order: [String] = []
        var labels: [String: String] = [:]
        var models: [String: [String]] = [:]
        var paused: [String: [String: CompanionModelPause]] = [:]
        for choice in choices {
            if models[choice.provider] == nil {
                order.append(choice.provider)
                labels[choice.provider] = choice.providerLabel
            }
            models[choice.provider, default: []].append(choice.model)
            if let pause = choice.paused { paused[choice.provider, default: [:]][choice.model] = pause }
        }
        return order.map { CompanionModelGroup(provider: $0, label: labels[$0] ?? $0, models: models[$0] ?? [], paused: paused[$0] ?? [:]) }
    }

    /// The group's model is the chat's own when the model matches and, for a provider-aware list, so does the provider.
    static func isActive(provider: String, model: String, activeProvider: String?, activeModel: String?) -> Bool {
        guard model == activeModel else { return false }
        return provider.isEmpty || provider == activeProvider
    }
}

extension CompanionModelChoices {
    private static let separator: Character = "\u{1F}"

    /// A list row id that carries both halves of the pick, since one model id can sit under two providers.
    static func rowId(provider: String, model: String) -> String { "\(provider)\(separator)\(model)" }

    static func parseRowId(_ id: String) -> (provider: String, model: String) {
        guard let cut = id.firstIndex(of: separator) else { return ("", id) }
        return (String(id[..<cut]), String(id[id.index(after: cut)...]))
    }
}

extension CompanionState {
    var modelGroups: [CompanionModelGroup] {
        CompanionModelChoices.groups(choices: modelChoices, availableModels: availableModels)
    }
}
