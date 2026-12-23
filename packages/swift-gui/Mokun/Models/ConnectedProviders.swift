// Models/ConnectedProviders.swift
// The runtime's `connectedProviders` snapshot rows and the pure rules the Providers pane derives from them:
// the source list's rows and their state words, the model a chat falls back to. Nothing here touches the view.

import Foundation

/// One row of the runtime's `connectedProviders` field (a state snapshot field and a patch key). The order is the
/// order the providers were added; an older runtime sends no field and the pane derives the rows instead.
struct ConnectedProviderRow: Codable, Hashable, Identifiable {
    /// A kind a newer runtime adds reads as an API-key provider.
    enum Kind: String, Codable, Hashable {
        case local, apiKey, plan, custom

        init(from decoder: Decoder) throws {
            let raw = try decoder.singleValueContainer().decode(String.self)
            self = Kind(rawValue: raw) ?? .apiKey
        }
    }

    /// A credential state a newer runtime adds reads as working.
    enum Credential: String, Codable, Hashable {
        case ok, missing, rejected, expired, notRequired

        init(from decoder: Decoder) throws {
            let raw = try decoder.singleValueContainer().decode(String.self)
            self = Credential(rawValue: raw) ?? .ok
        }

        /// The provider's checked models are paused until a working key or sign-in exists.
        var pausesModels: Bool { self == .missing || self == .rejected || self == .expired }
    }

    let provider: String
    let label: String
    let kind: Kind
    let enabledModelCount: Int
    let credential: Credential
    let isLive: Bool
    /// A local server, or an endpoint on loopback, the LAN or the tailnet. A runtime without the key sends false.
    let selfHosted: Bool

    var id: String { provider }

    init(provider: String, label: String, kind: Kind, enabledModelCount: Int, credential: Credential, isLive: Bool, selfHosted: Bool = false) {
        self.provider = provider
        self.label = label
        self.kind = kind
        self.enabledModelCount = enabledModelCount
        self.credential = credential
        self.isLive = isLive
        self.selfHosted = selfHosted
    }

    init(from decoder: Decoder) throws {
        let container = try decoder.container(keyedBy: CodingKeys.self)
        provider = try container.decode(String.self, forKey: .provider)
        label = try container.decode(String.self, forKey: .label)
        kind = try container.decode(Kind.self, forKey: .kind)
        enabledModelCount = try container.decode(Int.self, forKey: .enabledModelCount)
        credential = try container.decode(Credential.self, forKey: .credential)
        isLive = try container.decode(Bool.self, forKey: .isLive)
        selfHosted = try container.decodeIfPresent(Bool.self, forKey: .selfHosted) ?? false
    }
}

/// One row of the Providers source list, whichever side it came from.
struct ProviderSourceRow: Identifiable, Hashable {
    let id: String
    let name: String
    let kind: ConnectedProviderRow.Kind
    let modelCount: Int
    let credential: ConnectedProviderRow.Credential
    let isLive: Bool
    let catalog: ProviderCatalogStatusRow?
    var selfHosted = false

    var pausedCount: Int { credential.pausesModels ? modelCount : 0 }
}

struct ProviderSourceGroup: Equatable {
    let title: String
    let rows: [ProviderSourceRow]
}

enum ProviderSourceRows {
    /// The runtime's rows in its order, then the providers just added here that it does not list yet. Mokun's own
    /// engine is always there (`hasOwnEngine`): it needs no setup, only a model.
    static func rows(
        connected: [ConnectedProviderRow],
        pending: [String],
        settings: AppSettings?,
        catalog: [ProviderInfo],
        status: [ProviderCatalogStatusRow],
        hasOwnEngine: Bool = false
    ) -> [ProviderSourceRow] {
        let statusById = Dictionary(status.map { ($0.provider, $0) }, uniquingKeysWith: { first, _ in first })
        var rows = connected.map { row in
            ProviderSourceRow(
                id: row.provider, name: row.label, kind: row.kind, modelCount: row.enabledModelCount,
                credential: row.credential, isLive: row.isLive, catalog: statusById[row.provider], selfHosted: row.selfHosted
            )
        }
        for id in pending where !rows.contains(where: { $0.id == id }) {
            let info = catalog.first { $0.id == id }
            let kind = kind(of: id, info: info)
            rows.append(ProviderSourceRow(
                id: id,
                name: ProviderLabels.label(for: id, slots: settings?.customProviders ?? [], catalog: catalog),
                kind: kind, modelCount: 0,
                credential: kind == .apiKey || kind == .plan ? .missing : .notRequired,
                isLive: false, catalog: statusById[id], selfHosted: kind == .local
            ))
        }
        let own = LocalEngineChoices.providerId
        if hasOwnEngine, !rows.contains(where: { $0.id == own }) {
            rows.insert(ProviderSourceRow(
                id: own, name: LocalEngineChoices.displayName, kind: .local, modelCount: 0, credential: .notRequired, isLive: false, catalog: nil, selfHosted: true
            ), at: 0)
        }
        return rows
    }

    /// Whether a model can answer or a provider waits for its setup; Mokun's own engine without a model is neither.
    static func hasProvider(_ rows: [ProviderSourceRow]) -> Bool {
        rows.contains { $0.id != LocalEngineChoices.providerId || $0.modelCount > 0 }
    }

    /// The source list's groups in display order: self-hosted first, then cloud; an empty group is left out and
    /// the rows keep the runtime's order within a group.
    static func groups(_ rows: [ProviderSourceRow]) -> [ProviderSourceGroup] {
        [
            ProviderSourceGroup(title: String(localized: "Self-hosted", comment: "Providers list group: servers on this Mac or your network"), rows: rows.filter(\.selfHosted)),
            ProviderSourceGroup(title: String(localized: "Cloud", comment: "Providers list group: hosted services"), rows: rows.filter { !$0.selfHosted })
        ].filter { !$0.rows.isEmpty }
    }

    static func kind(of id: String, info: ProviderInfo?) -> ConnectedProviderRow.Kind {
        if id == "custom" || id.hasPrefix("custom:") { return .custom }
        if info?.usesChatgptPlanSignIn == true { return .plan }
        if info?.isLocal == true || AppSettings.isLocalServingProvider(id) { return .local }
        return .apiKey
    }
}

/// The model chats continue with when the one they run on goes away: the first checked, not paused model of the
/// runtime's order that is not leaving.
enum ModelSuccessor {
    struct Pick: Equatable {
        let provider: String
        /// The runtime's provider label; nil when the pick came from the settings, which carry ids only.
        let providerLabel: String?
        let model: String
        let name: String
    }

    static func next(
        choices: [WireModelChoice]?,
        settings: AppSettings?,
        leaving: (_ provider: String, _ model: String) -> Bool
    ) -> Pick? {
        if let choices, !choices.isEmpty {
            return choices.first { $0.paused == nil && !leaving($0.provider, $0.model) }
                .map { Pick(provider: $0.provider, providerLabel: $0.providerLabel, model: $0.model, name: $0.displayName ?? ComposerModelsPopover.displayName($0.model)) }
        }
        return settings?.shownEnabledModels.first { !leaving($0.provider, $0.model) }
            .map { Pick(provider: $0.provider, providerLabel: nil, model: $0.model, name: $0.shownName) }
    }
}
