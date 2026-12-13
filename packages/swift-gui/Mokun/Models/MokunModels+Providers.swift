// Models/MokunModels+Providers.swift
// Provider info and custom-provider models, split out of MokunModels+Settings.swift.

import Foundation

// MARK: - Provider Info (returned by listProviders IPC call)

/// One provider row of the runtime registry (`PROVIDER_REGISTRY`) plus the
/// extra custom slots — the only provider list the Mac renders.
struct ProviderInfo: Codable, Identifiable, Equatable {
    let id: String
    let name: String
    let description: String
    let isLocal: Bool
    let requiresApiKey: Bool
    let defaultBaseUrl: String
    let docsUrl: String?
    let isActive: Bool
    /// Catalog provider: key in `providerApiKeys[id]`, base URL in `providerBaseUrls[id]`.
    var keyedCredentials: Bool?
    /// Official alternative endpoints (regions, plans) for the base URL.
    var baseUrlChoices: [ProviderBaseUrlChoice]?
    /// Sign-in flow instead of an API key (`"chatgpt-plan"`); nil for keyed and local providers.
    var signIn: String?
    /// Credential / endpoint fields the setup form shows (`provider-credential-fields.ts`).
    var credentialFields: [ProviderFieldSpec]?
    /// Explanatory note id shown under the fields.
    var providerNotice: String?

    var usesChatgptPlanSignIn: Bool { signIn == chatgptPlanSignInKind }
}

/// One field of a provider's setup form, declared by the runtime. `setting` is an `AppSettings`
/// field name or `map:<settings map>:<provider id>`.
struct ProviderFieldSpec: Codable, Hashable {
    let kind: String
    let setting: String
    let placeholder: String
    var optional: Bool?
    var secret: Bool?
}

struct ProviderBaseUrlChoice: Codable, Hashable {
    let label: String
    let baseUrl: String
}

struct TestConnectionResult: Codable {
    let success: Bool
    let models: [String]?
    let error: String?

    /// Success badge beside "Fetch models": the fetched model count when the
    /// provider listed any, else plain "Connected".
    var successBadgeText: String {
        guard let count = models?.count, count > 0 else { return String(localized: "Connected") }
        return String(localized: "\(count) models")
    }
}

struct CustomProviderSlot: Codable, Equatable, Identifiable {
    var id: String
    var name: String
    var baseUrl: String
    var apiKey: String

    init(id: String, name: String, baseUrl: String = "", apiKey: String = "") {
        self.id = id
        self.name = name
        self.baseUrl = baseUrl
        self.apiKey = apiKey
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        id = (try? c.decode(String.self, forKey: .id)) ?? ""
        name = (try? c.decode(String.self, forKey: .name)) ?? "Custom"
        baseUrl = (try? c.decode(String.self, forKey: .baseUrl)) ?? ""
        apiKey = (try? c.decode(String.self, forKey: .apiKey)) ?? ""
    }

    var displayName: String {
        let trimmed = name.trimmingCharacters(in: .whitespacesAndNewlines)
        return trimmed.isEmpty ? "Custom" : trimmed
    }

    /// Extra OpenAI-compatible slots sit after the built-in Custom tile.
    /// Names start at "Custom 2" so they don't collide with that tile.
    static func nextExtraDisplayName(existing: [CustomProviderSlot]) -> String {
        let extras = existing.filter { $0.id != AppSettings.legacyCustomSlotId && !$0.id.isEmpty }
        let taken = Set(extras.map(\.displayName))
        var n = extras.count + 2
        var candidate = String(localized: "Custom \(n)", comment: "Default name of a new custom provider")
        while taken.contains(candidate) {
            n += 1
            candidate = String(localized: "Custom \(n)", comment: "Default name of a new custom provider")
        }
        return candidate
    }
}

struct EnabledProviderModel: Codable, Equatable, Identifiable, Hashable {
    var provider: String
    var model: String
    /// Optional per-model overrides; the runtime owns their meaning
    /// (`models/model-identity.ts`). Nil = automatic.
    var contextTokens: Int?
    var outputTokens: Int?
    var ref: String?
    /// The user's own name for the model; identity stays provider + model. Nil = the default name.
    var label: String?

    var id: String { "\(provider)\u{0}\(model)" }

    init(
        provider: String, model: String, contextTokens: Int? = nil, outputTokens: Int? = nil, ref: String? = nil,
        label: String? = nil
    ) {
        self.provider = provider
        self.model = model
        self.contextTokens = contextTokens
        self.outputTokens = outputTokens
        self.ref = ref
        self.label = label
    }

    /// The name the user reads: their label, else the id as `ComposerModelsPopover.displayName` shortens it.
    var shownName: String { label ?? ComposerModelsPopover.displayName(model) }

    var hasOverrides: Bool { contextTokens != nil || outputTokens != nil || ref != nil }
}

extension Array where Element == EnabledProviderModel {
    /// One entry's shown name (label or default); the plain default name when it is not in the list.
    func shownName(provider: String, model: String) -> String {
        first { $0.provider == provider && $0.model == model }?.shownName ?? ComposerModelsPopover.displayName(model)
    }

    /// The list with one entry's label set; a blank label, or one equal to the id, clears it. Other entries and the
    /// entry's limits stay as they are.
    func renaming(provider: String, model: String, to name: String) -> [EnabledProviderModel] {
        let trimmed = name.trimmingCharacters(in: .whitespacesAndNewlines)
        return map { entry in
            guard entry.provider == provider, entry.model == model else { return entry }
            var renamed = entry
            renamed.label = trimmed.isEmpty || trimmed == model ? nil : trimmed
            return renamed
        }
    }

    func removing(provider: String, model: String) -> [EnabledProviderModel] {
        filter { !($0.provider == provider && $0.model == model) }
    }
}

struct ProviderModelGroup: Identifiable, Equatable {
    let providerId: String
    let providerName: String
    var models: [EnabledProviderModel]
    /// The runtime's facts per model id, when the list came from `modelChoices`.
    var choices: [String: WireModelChoice] = [:]
    var id: String { providerId }
}

extension Array where Element == ProviderModelGroup {
    /// The groups without the checked models a live provider listing proves
    /// gone (`UnavailableModelRef`); a group left empty goes too.
    func hiding(_ unavailable: [UnavailableModelRef]) -> [ProviderModelGroup] {
        guard !unavailable.isEmpty else { return self }
        let gone = Set(unavailable)
        return compactMap { group in
            let kept = group.models.filter { !gone.contains(UnavailableModelRef(provider: $0.provider, model: $0.model)) }
            return kept.isEmpty
                ? nil
                : ProviderModelGroup(providerId: group.providerId, providerName: group.providerName, models: kept)
        }
    }
}

extension Array where Element == ProviderModelGroup {
    /// The chat picker's list: the runtime's `modelChoices` as sent (provider labels included) when the snapshot
    /// carries them, else the settings' checked models; the chat's own model is always listed, so the pick can be
    /// undone from the picker.
    static func pickerGroups(
        choices: [WireModelChoice]?,
        settingsGroups: [ProviderModelGroup],
        activeProvider: String,
        activeModel: String
    ) -> [ProviderModelGroup] {
        var groups = settingsGroups
        if let choices, !choices.isEmpty {
            var order: [String] = []
            var labels: [String: String] = [:]
            var models: [String: [EnabledProviderModel]] = [:]
            var facts: [String: [String: WireModelChoice]] = [:]
            for choice in choices {
                facts[choice.provider, default: [:]][choice.model] = choice
                if models[choice.provider] == nil {
                    order.append(choice.provider)
                    labels[choice.provider] = choice.providerLabel
                }
                models[choice.provider, default: []].append(EnabledProviderModel(provider: choice.provider, model: choice.model))
            }
            groups = order.map {
                ProviderModelGroup(
                    providerId: $0, providerName: labels[$0] ?? $0, models: models[$0] ?? [], choices: facts[$0] ?? [:])
            }
        }
        guard !activeProvider.isEmpty, !activeModel.isEmpty,
              !groups.contains(where: { $0.providerId == activeProvider && $0.models.contains { $0.model == activeModel } })
        else { return groups.orderedForPicker(activeProvider: activeProvider) }
        let own = EnabledProviderModel(provider: activeProvider, model: activeModel)
        if let index = groups.firstIndex(where: { $0.providerId == activeProvider }) {
            let group = groups[index]
            groups[index] = ProviderModelGroup(
                providerId: group.providerId, providerName: group.providerName, models: group.models + [own],
                choices: group.choices)
        } else {
            let name = settingsGroups.first { $0.providerId == activeProvider }?.providerName
                ?? ProviderLabels.label(for: activeProvider)
            groups.append(ProviderModelGroup(providerId: activeProvider, providerName: name, models: [own]))
        }
        return groups.orderedForPicker(activeProvider: activeProvider)
    }

    /// The chat's own provider first, the others in the runtime's order; within a group the models a server
    /// reports as not loaded go last (stable, so a runtime without the fact keeps its order).
    func orderedForPicker(activeProvider: String) -> [ProviderModelGroup] {
        let sorted = map { group -> ProviderModelGroup in
            var group = group
            let idle = group.models.filter { group.choices[$0.model]?.loaded == false }
            if !idle.isEmpty { group.models = group.models.filter { group.choices[$0.model]?.loaded != false } + idle }
            return group
        }
        return sorted.filter { $0.providerId == activeProvider } + sorted.filter { $0.providerId != activeProvider }
    }
}

/// Display names of provider ids, read from the runtime's provider list
/// (`MokunAPIService.cachedProviderCatalog`) — no client-side mirror of the
/// registry. Custom slots use their own name.
enum ProviderLabels {
    static func label(
        for id: String,
        slots: [CustomProviderSlot] = [],
        catalog: [ProviderInfo] = []
    ) -> String {
        if id.hasPrefix("custom:") {
            let slotId = String(id.dropFirst("custom:".count))
            if let slot = slots.first(where: { $0.id == slotId }) {
                return slot.displayName
            }
            return String(localized: "Custom")
        }
        return catalog.first(where: { $0.id == id })?.name ?? id
    }
}

