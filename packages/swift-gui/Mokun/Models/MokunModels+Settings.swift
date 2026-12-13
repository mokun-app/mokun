// Models/MokunModels+Settings.swift
// App settings (AppSettings), split out of MokunModels.swift.

import Foundation

// MARK: - App Settings

struct AppSettings: Codable {
    var themeId: String
    var maxContextTokens: Int
    var autoDetectContextLength: Bool
    var autoRefreshModels: Bool
    var showTokenCounts: Bool
    var providerUrl: String
    var providerApiKey: String
    var requestTimeoutMs: Int
    var maxRetries: Int
    var safetyBufferPercent: Int
    var maxTurns: Int
    var maxImageSizeMb: Int
    var defaultModel: String
    var docSyncEnabled: Bool
    var docSyncTech: String
    var mcpEnabled: Bool
    var cavemanLevel: String
    var toonOutput: String
    var toonDelimiter: String
    var sessionAutoSave: Bool
    var sessionPath: String
    var maxContextMessages: Int
    var skillsEnabled: Bool
    var chatThinkingMode: String
    var chatStreamRevealMode: String
    var companionPetEnabled: Bool
    /// Online place lookup for `show_places` cards (MapKit search on the Mac); absent means on.
    var mapLookupOnline: Bool
    /// OS notifications: off / important / all (`contracts/notification-levels.json`).
    var notificationLevel: String
    var chatMcpServers: [String]
    var exaEnabled: Bool
    var exaApiKey: String
    var autoMemoryEnabled: Bool
    /// Memory in the general Mokun Chat space — opt-in, off by default (projects always have memory).
    var chatSpaceMemoryEnabled: Bool
    var semanticMemoryEnabled: Bool
    var searchBackend: String
    var braveApiKey: String
    var searxngBaseUrl: String
    var webFetchEngine: String
    var donsetchSearch: Bool
    var browserDeveloperMode: Bool = false
    /// What the browser pane's address bar searches with: an engine id of the runtime catalog (`browser-pane-search-engines.ts`).
    var browserSearchEngine: String = "duckduckgo"
    /// The `custom` engine's URL template; `%s` stands for the search terms.
    var browserSearchEngineCustomUrl: String = ""
    var designEverywhere: Bool = true
    /// The design system every design and (with `designEverywhere`) every plain chat starts from — a catalog id; absent = none.
    var defaultDesignSystem: String? = nil
    /// Chat builtins switched off in Settings › Active tools: off the chat's tool block, loaded when a chat calls one.
    var chatDisabledTools: [String] = []
    var allowedCommands: [String]
    var shellAutoApprove: Bool
    var shellOsSandboxMode: String
    var shellSandboxFullNetwork: Bool
    var shellSandboxLocalServers: Bool = true
    var shellSandboxDockerAccess: Bool = false
    var shellSandboxFilesystem: String = "workspace-write"
    var modelReliabilityTierOverride: String
    var projectKnowledgeEnabled: Bool
    var projectRerankerEnabled: Bool
    var npmIgnoreScripts: Bool
    var maxConcurrentSubAgents: Int
    /// Opt-in: the agent may spawn sub-agents (explore / general) and message them.
    var subAgentsEnabled: Bool
    /// Model for spawned sub-agents; empty = main model.
    var subAgentModel: String
    /// Provider for spawned sub-agents; empty = default provider.
    var subAgentProvider: String

    // ── Multi-provider fields ─────────────────────────────────────────────
    var provider: String
    var anthropicApiKey: String
    var anthropicBaseUrl: String
    var openRouterApiKey: String
    var openRouterBaseUrl: String
    /// OpenRouter upstream hosts in order (`anthropic, google-vertex`); set = pinned, no fallback.
    var openRouterProviderOrder: String
    /// Catalog providers (`ProviderDef.keyedCredentials`): API key by provider id.
    /// Keychain-only — `KeychainService` flattens them as `providerApiKey:<id>`.
    var providerApiKeys: [String: String]
    /// Catalog providers: base URL override (region, plan) by provider id.
    var providerBaseUrls: [String: String]
    var openAiApiKey: String
    var azureApiKey: String
    var azureEndpoint: String
    var azureDeployments: String
    var geminiApiKey: String
    var deepSeekApiKey: String
    var mistralApiKey: String
    var xAiApiKey: String
    var groqApiKey: String
    var togetherApiKey: String
    var fireworksApiKey: String
    var ollamaBaseUrl: String
    var lmStudioBaseUrl: String
    var customProviderBaseUrl: String
    var customProviderApiKey: String
    var customProviders: [CustomProviderSlot]
    var enabledModels: [EnabledProviderModel]

    // ── Personalization (absent on a runtime that predates the fields) ────
    var answerLength: String? = nil
    var answerTone: String? = nil
    var answerStructure: Bool? = nil
    var answerEmoji: Bool? = nil
    var answerLanguage: String? = nil
    var preferredName: String? = nil
    var aboutUser: String? = nil
    var responseInstructions: String? = nil

    enum CodingKeys: String, CodingKey {
        case themeId, maxContextTokens, autoDetectContextLength, autoRefreshModels, showTokenCounts
        case providerUrl, providerApiKey, requestTimeoutMs, maxRetries, safetyBufferPercent
        case maxTurns, maxImageSizeMb, defaultModel
        case docSyncEnabled, docSyncTech, mcpEnabled
        case cavemanLevel, toonOutput, toonDelimiter, sessionAutoSave
        case sessionPath, maxContextMessages, skillsEnabled
        case chatThinkingMode, chatStreamRevealMode, chatMcpServers, exaEnabled, exaApiKey
        case companionPetEnabled, mapLookupOnline, notificationLevel
        case autoMemoryEnabled, chatSpaceMemoryEnabled, semanticMemoryEnabled
        case searchBackend, braveApiKey, searxngBaseUrl, webFetchEngine, donsetchSearch, browserDeveloperMode, browserSearchEngine, browserSearchEngineCustomUrl, designEverywhere, defaultDesignSystem, chatDisabledTools
        case projectKnowledgeEnabled
        case projectRerankerEnabled
        case npmIgnoreScripts, maxConcurrentSubAgents
        case subAgentsEnabled, subAgentModel, subAgentProvider
        case provider
        case anthropicApiKey, anthropicBaseUrl
        case openRouterApiKey, openRouterBaseUrl, openRouterProviderOrder
        case providerApiKeys, providerBaseUrls
        case openAiApiKey, azureApiKey, azureEndpoint, azureDeployments
        case geminiApiKey, deepSeekApiKey, mistralApiKey, xAiApiKey
        case groqApiKey, togetherApiKey, fireworksApiKey
        case ollamaBaseUrl, lmStudioBaseUrl
        case customProviderBaseUrl, customProviderApiKey, customProviders, enabledModels
        case answerLength, answerTone, answerStructure, answerEmoji, answerLanguage, preferredName, aboutUser, responseInstructions
        case allowedCommands, shellAutoApprove, shellOsSandboxMode, shellSandboxFullNetwork, shellSandboxLocalServers, shellSandboxDockerAccess, shellSandboxFilesystem, modelReliabilityTierOverride
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        themeId             = try c.decode(String.self,    forKey: .themeId)
        maxContextTokens    = try c.decode(Int.self,       forKey: .maxContextTokens)
        autoDetectContextLength = (try? c.decode(Bool.self, forKey: .autoDetectContextLength)) ?? true
        autoRefreshModels   = try c.decode(Bool.self,      forKey: .autoRefreshModels)
        showTokenCounts     = try c.decode(Bool.self,      forKey: .showTokenCounts)
        providerUrl         = (try? c.decode(String.self,  forKey: .providerUrl)) ?? "http://localhost:1234/v1"
        providerApiKey      = (try? c.decode(String.self,  forKey: .providerApiKey)) ?? "lm-studio"
        requestTimeoutMs    = try c.decode(Int.self,       forKey: .requestTimeoutMs)
        maxRetries          = try c.decode(Int.self,       forKey: .maxRetries)
        safetyBufferPercent = try c.decode(Int.self,       forKey: .safetyBufferPercent)
        maxTurns            = try c.decode(Int.self,       forKey: .maxTurns)
        maxImageSizeMb      = try c.decode(Int.self,       forKey: .maxImageSizeMb)
        defaultModel        = try c.decode(String.self,    forKey: .defaultModel)
        docSyncEnabled      = try c.decode(Bool.self,      forKey: .docSyncEnabled)
        docSyncTech         = try c.decode(String.self,    forKey: .docSyncTech)
        mcpEnabled          = try c.decode(Bool.self,      forKey: .mcpEnabled)
        cavemanLevel        = try c.decode(String.self,    forKey: .cavemanLevel)
        toonOutput          = try c.decode(String.self,    forKey: .toonOutput)
        toonDelimiter       = try c.decode(String.self,    forKey: .toonDelimiter)
        sessionAutoSave     = try c.decode(Bool.self,      forKey: .sessionAutoSave)
        sessionPath         = try c.decode(String.self,    forKey: .sessionPath)
        maxContextMessages  = try c.decode(Int.self,       forKey: .maxContextMessages)
        skillsEnabled       = try c.decode(Bool.self,      forKey: .skillsEnabled)
        chatThinkingMode    = (try? c.decode(String.self,   forKey: .chatThinkingMode)) ?? "auto"
        chatStreamRevealMode = (try? c.decode(String.self, forKey: .chatStreamRevealMode)) ?? "smooth"
        companionPetEnabled = (try? c.decode(Bool.self, forKey: .companionPetEnabled)) ?? false
        mapLookupOnline = (try? c.decode(Bool.self, forKey: .mapLookupOnline)) ?? true
        notificationLevel = MokunUserNotification.Level(
            rawValue: (try? c.decode(String.self, forKey: .notificationLevel)) ?? ""
        )?.rawValue ?? MokunUserNotification.Level.defaultLevel.rawValue
        chatMcpServers      = c.decodeLossy(String.self, forKey: .chatMcpServers)
        exaEnabled          = (try? c.decode(Bool.self,     forKey: .exaEnabled)) ?? false
        exaApiKey           = (try? c.decode(String.self,   forKey: .exaApiKey)) ?? ""
        autoMemoryEnabled   = (try? c.decode(Bool.self,     forKey: .autoMemoryEnabled)) ?? true
        chatSpaceMemoryEnabled = (try? c.decode(Bool.self, forKey: .chatSpaceMemoryEnabled)) ?? false
        semanticMemoryEnabled = (try? c.decode(Bool.self, forKey: .semanticMemoryEnabled)) ?? true
        searchBackend       = (try? c.decode(String.self,   forKey: .searchBackend)) ?? "duckduckgo"
        braveApiKey         = (try? c.decode(String.self,   forKey: .braveApiKey)) ?? ""
        searxngBaseUrl      = (try? c.decode(String.self,   forKey: .searxngBaseUrl)) ?? ""
        webFetchEngine      = (try? c.decode(String.self,   forKey: .webFetchEngine)) ?? "auto"
        donsetchSearch      = (try? c.decode(Bool.self,     forKey: .donsetchSearch)) ?? false
        browserDeveloperMode = (try? c.decode(Bool.self,    forKey: .browserDeveloperMode)) ?? false
        browserSearchEngine = (try? c.decode(String.self,   forKey: .browserSearchEngine)) ?? "duckduckgo"
        browserSearchEngineCustomUrl = (try? c.decode(String.self, forKey: .browserSearchEngineCustomUrl)) ?? ""
        designEverywhere    = (try? c.decode(Bool.self,     forKey: .designEverywhere)) ?? true
        defaultDesignSystem = try? c.decodeIfPresent(String.self, forKey: .defaultDesignSystem)
        chatDisabledTools   = c.decodeLossy(String.self, forKey: .chatDisabledTools)
        projectKnowledgeEnabled = (try? c.decode(Bool.self, forKey: .projectKnowledgeEnabled)) ?? true
        projectRerankerEnabled = (try? c.decode(Bool.self, forKey: .projectRerankerEnabled)) ?? false
        npmIgnoreScripts    = (try? c.decode(Bool.self,     forKey: .npmIgnoreScripts)) ?? false
        maxConcurrentSubAgents = (try? c.decode(Int.self, forKey: .maxConcurrentSubAgents)) ?? 2
        subAgentsEnabled    = (try? c.decode(Bool.self,     forKey: .subAgentsEnabled)) ?? false
        subAgentModel       = (try? c.decode(String.self,   forKey: .subAgentModel)) ?? ""
        subAgentProvider    = (try? c.decode(String.self,   forKey: .subAgentProvider)) ?? ""
        provider            = (try? c.decode(String.self,   forKey: .provider)) ?? ""
        anthropicApiKey     = (try? c.decode(String.self,   forKey: .anthropicApiKey)) ?? ""
        anthropicBaseUrl    = (try? c.decode(String.self,   forKey: .anthropicBaseUrl)) ?? ""
        openRouterApiKey    = (try? c.decode(String.self,   forKey: .openRouterApiKey)) ?? ""
        openRouterBaseUrl   = (try? c.decode(String.self,   forKey: .openRouterBaseUrl)) ?? ""
        openRouterProviderOrder = (try? c.decode(String.self, forKey: .openRouterProviderOrder)) ?? ""
        providerApiKeys = (try? c.decode([String: String].self, forKey: .providerApiKeys)) ?? [:]
        providerBaseUrls = (try? c.decode([String: String].self, forKey: .providerBaseUrls)) ?? [:]
        openAiApiKey        = (try? c.decode(String.self,   forKey: .openAiApiKey)) ?? ""
        azureApiKey         = (try? c.decode(String.self,   forKey: .azureApiKey)) ?? ""
        azureEndpoint       = (try? c.decode(String.self,   forKey: .azureEndpoint)) ?? ""
        azureDeployments    = (try? c.decode(String.self,   forKey: .azureDeployments)) ?? ""
        geminiApiKey        = (try? c.decode(String.self,   forKey: .geminiApiKey)) ?? ""
        deepSeekApiKey      = (try? c.decode(String.self,   forKey: .deepSeekApiKey)) ?? ""
        mistralApiKey       = (try? c.decode(String.self,   forKey: .mistralApiKey)) ?? ""
        xAiApiKey           = (try? c.decode(String.self,   forKey: .xAiApiKey)) ?? ""
        groqApiKey          = (try? c.decode(String.self,   forKey: .groqApiKey)) ?? ""
        togetherApiKey      = (try? c.decode(String.self,   forKey: .togetherApiKey)) ?? ""
        fireworksApiKey     = (try? c.decode(String.self,   forKey: .fireworksApiKey)) ?? ""
        ollamaBaseUrl       = (try? c.decode(String.self,   forKey: .ollamaBaseUrl)) ?? ""
        lmStudioBaseUrl     = (try? c.decode(String.self,   forKey: .lmStudioBaseUrl)) ?? ""
        customProviderBaseUrl = (try? c.decode(String.self, forKey: .customProviderBaseUrl)) ?? ""
        customProviderApiKey  = (try? c.decode(String.self, forKey: .customProviderApiKey)) ?? ""
        // Row by row: this object is saved back whole, so a list emptied by one bad row would erase it on disk.
        let decodedSlots      = c.decodeLossy(CustomProviderSlot.self, forKey: .customProviders)
        customProviders       = decodedSlots
        // The default slot carries the address and key; the flat fields of an older runtime only fill what it lacks.
        if let slot = decodedSlots.first(where: { $0.id == Self.legacyCustomSlotId }) {
            if slot.baseUrl.isEmpty == false { customProviderBaseUrl = slot.baseUrl }
            if slot.apiKey.isEmpty == false { customProviderApiKey = slot.apiKey }
        }
        enabledModels         = c.decodeLossy(EnabledProviderModel.self, forKey: .enabledModels)
        answerLength          = try? c.decodeIfPresent(String.self, forKey: .answerLength)
        answerTone            = try? c.decodeIfPresent(String.self, forKey: .answerTone)
        answerStructure       = try? c.decodeIfPresent(Bool.self,   forKey: .answerStructure)
        answerEmoji           = try? c.decodeIfPresent(Bool.self,   forKey: .answerEmoji)
        answerLanguage        = try? c.decodeIfPresent(String.self, forKey: .answerLanguage)
        preferredName         = try? c.decodeIfPresent(String.self, forKey: .preferredName)
        aboutUser             = try? c.decodeIfPresent(String.self, forKey: .aboutUser)
        responseInstructions  = try? c.decodeIfPresent(String.self, forKey: .responseInstructions)
        allowedCommands       = c.decodeLossy(String.self, forKey: .allowedCommands)
        shellAutoApprove      = (try? c.decode(Bool.self,     forKey: .shellAutoApprove)) ?? false
        shellOsSandboxMode    = (try? c.decode(String.self,   forKey: .shellOsSandboxMode)) ?? "prefer"
        shellSandboxFullNetwork = (try? c.decode(Bool.self,   forKey: .shellSandboxFullNetwork)) ?? false
        shellSandboxLocalServers = (try? c.decode(Bool.self,  forKey: .shellSandboxLocalServers)) ?? true
        shellSandboxDockerAccess = (try? c.decode(Bool.self,  forKey: .shellSandboxDockerAccess)) ?? false
        shellSandboxFilesystem = (try? c.decode(String.self, forKey: .shellSandboxFilesystem)) ?? "workspace-write"
        modelReliabilityTierOverride = (try? c.decode(String.self, forKey: .modelReliabilityTierOverride)) ?? "auto"
    }
}

extension AppSettings {
    static let legacyCustomSlotId = "default"

    static func isLocalServingProvider(_ id: String) -> Bool {
        id == "lmstudio" || id == "ollama" || id == "llamacpp"
    }

    /// The provider chats run on; empty while none is chosen (the runtime's explicit "unset" state).
    var liveProviderId: String {
        provider.trimmingCharacters(in: .whitespacesAndNewlines)
    }

    var hasSelectedProvider: Bool { !liveProviderId.isEmpty }

    /// The chat model as a catalog entry, seeded only while a provider is chosen.
    var seededLiveModel: [EnabledProviderModel] {
        hasSelectedProvider && !defaultModel.isEmpty
            ? [EnabledProviderModel(provider: liveProviderId, model: defaultModel)]
            : []
    }

    /// The checked models as Providers lists them: the saved list, or the chat model while nothing is saved.
    var shownEnabledModels: [EnabledProviderModel] {
        (enabledModels.isEmpty ? seededLiveModel : enabledModels).filter { !$0.provider.isEmpty }
    }

    /// The name of a checked model as the user chose to read it (their label, else the shortened id).
    func shownModelName(provider: String, model: String) -> String {
        enabledModels.shownName(provider: provider, model: model)
    }

    /// Settings with a checked model renamed / removed; an empty saved list is first seeded with the chat model,
    /// as a toggle does.
    func renamingEnabledModel(provider: String, model: String, to name: String) -> AppSettings {
        var next = self
        next.enabledModels = shownEnabledModels.renaming(provider: provider, model: model, to: name)
        return next
    }

    func removingEnabledModel(provider: String, model: String) -> AppSettings {
        var next = self
        next.enabledModels = shownEnabledModels.removing(provider: provider, model: model)
        return next
    }

    func isLocalServingProvider(_ id: String? = nil) -> Bool {
        Self.isLocalServingProvider(id ?? liveProviderId)
    }

    /// `catalog` = the runtime's provider list (`MokunAPIService.cachedProviderCatalog`), for group names;
    /// `unavailable` = the snapshot's `unavailableModels`, which the list omits.
    func catalogGroups(catalog: [ProviderInfo], hiding unavailable: [UnavailableModelRef] = []) -> [ProviderModelGroup] {
        let seeded = shownEnabledModels
        var order: [String] = []
        var buckets: [String: [EnabledProviderModel]] = [:]
        for entry in seeded {
            if buckets[entry.provider] == nil {
                order.append(entry.provider)
            }
            buckets[entry.provider, default: []].append(entry)
        }
        return order.map { pid in
            ProviderModelGroup(
                providerId: pid,
                providerName: ProviderLabels.label(for: pid, slots: customProviders, catalog: catalog),
                models: buckets[pid] ?? []
            )
        }
        .hiding(unavailable)
    }

    func isCatalogModelEnabled(_ model: String, provider: String) -> Bool {
        if enabledModels.isEmpty {
            return hasSelectedProvider && provider == liveProviderId && model == defaultModel
        }
        return enabledModels.contains { $0.provider == provider && $0.model == model }
    }
}


/// The two switches whose app value a project may override (`switches` of `listSkills` / `listMcpServers`).
enum SwitchKey: String, CaseIterable, Equatable {
    case mcpEnabled
    case skillsEnabled
}

/// Which switches a project decides itself (`origin: "project"`); every other one follows the app.
struct SwitchOrigins: Equatable {
    var ownKeys: Set<SwitchKey> = []

    init(ownKeys: Set<SwitchKey> = []) { self.ownKeys = ownKeys }

    init(wire: Any?) {
        guard let dict = wire as? [String: Any] else { return }
        for key in SwitchKey.allCases {
            if let entry = dict[key.rawValue] as? [String: Any], entry["origin"] as? String == "project" {
                ownKeys.insert(key)
            }
        }
    }

    /// The keys among `keys` the project overrides; the quiet note under a switch and its "use the app setting" link.
    func overridden(_ keys: [SwitchKey]) -> [SwitchKey] { keys.filter(ownKeys.contains) }
}
