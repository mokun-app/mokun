// Models/LocalServerDiscovery.swift
// The runtime's `discoverLocalServers` answer and the decisions the onboarding
// derives from it: how a row reads, what "Use" does, which URLs may be saved.
// The runtime owns the probing; nothing here touches the network.

import Foundation

struct LocalServerDiscovery: Decodable, Equatable {
    var servers: [DiscoveredLocalServer]
}

struct DiscoveredLocalServer: Decodable, Identifiable, Equatable {
    enum Status: String, Decodable {
        case running
        case runningNoModels = "running-no-models"
        case notRunning = "not-running"

        /// A status this client does not know reads as not running.
        init(from decoder: Decoder) throws {
            let raw = try decoder.singleValueContainer().decode(String.self)
            self = Status(rawValue: raw) ?? .notRunning
        }
    }

    let kind: String
    let name: String
    let baseUrl: String
    /// Listed even when it is not running (LM Studio, Ollama).
    let always: Bool
    let status: Status
    let models: [String]
    let contextTokens: Int?
    /// The provider that already points at this URL (`lmstudio`, `custom:<id>`).
    let configuredProviderId: String?

    /// Two rows of one kind (generic servers on different ports) stay distinct.
    var id: String { "\(kind)@\(baseUrl)" }

    /// The built-in provider this server is, when it is one.
    var builtInProviderId: String? {
        switch kind {
        case "lmstudio": return "lmstudio"
        case "ollama": return "ollama"
        case "llamacpp": return "llamacpp"
        default: return nil
        }
    }
}

/// How a discovered server reads in its row.
enum LocalServerRowState: Equatable {
    case running(modelCount: Int, firstModel: String?, contextTokens: Int?)
    case needsModel
    case notRunning

    init(_ server: DiscoveredLocalServer) {
        switch server.status {
        case .running: self = .running(modelCount: server.models.count, firstModel: server.models.first, contextTokens: server.contextTokens)
        case .runningNoModels: self = .needsModel
        case .notRunning: self = .notRunning
        }
    }

    var canBeUsed: Bool {
        if case .running(let count, _, _) = self { return count > 0 }
        return false
    }
}

/// What "Use" does for a found server. The recommended flow: reuse the
/// provider that already points at it, else move LM Studio / Ollama / llama.cpp
/// to its address, else save it as a custom OpenAI-compatible slot.
enum LocalServerUsePlan: Equatable {
    case select(providerId: String)
    case pointBuiltIn(providerId: String, baseUrl: String)
    case addSlot(name: String, baseUrl: String)

    static func make(for server: DiscoveredLocalServer, settings: AppSettings?) -> LocalServerUsePlan {
        if let configured = server.configuredProviderId, !configured.isEmpty { return .select(providerId: configured) }
        if let builtIn = server.builtInProviderId { return .pointBuiltIn(providerId: builtIn, baseUrl: server.baseUrl) }
        if let settings, let existing = customProviderId(forBaseURL: server.baseUrl, in: settings) { return .select(providerId: existing) }
        return .addSlot(name: server.name, baseUrl: server.baseUrl)
    }

    /// The settings field holding a built-in provider's base URL: its own field for
    /// LM Studio and Ollama, the per-provider map for the catalog providers.
    static func baseUrlSetting(forProvider id: String) -> String {
        switch id {
        case "lmstudio": return "lmStudioBaseUrl"
        case "ollama": return "ollamaBaseUrl"
        default: return "map:providerBaseUrls:\(id)"
        }
    }

    /// The wire id of the custom slot saved at this address, if any.
    static func customProviderId(forBaseURL url: String, in settings: AppSettings) -> String? {
        let wanted = normalized(url)
        guard let slot = settings.customProviders.first(where: { normalized($0.baseUrl) == wanted }) else { return nil }
        return slot.id == AppSettings.legacyCustomSlotId ? "custom" : "custom:\(slot.id)"
    }

    /// Addresses compare without a trailing slash or the "localhost" spelling.
    static func normalized(_ url: String) -> String {
        var value = url.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        while value.hasSuffix("/") { value.removeLast() }
        return value.replacingOccurrences(of: "localhost", with: "127.0.0.1")
    }
}

/// The custom-server dialog accepts any http(s) address: loopback, LAN or hosted.
enum CustomServerURL {
    /// The trimmed address when it is an http(s) URL with a host, else nil.
    static func validated(_ input: String) -> String? {
        let trimmed = input.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty, !trimmed.contains(where: \.isWhitespace),
              let url = URL(string: trimmed),
              let scheme = url.scheme?.lowercased(), scheme == "http" || scheme == "https",
              let host = url.host, !host.isEmpty else { return nil }
        return trimmed
    }

    /// Name for a slot the user left unnamed: the address's host.
    static func defaultName(for url: String) -> String? {
        URL(string: url.trimmingCharacters(in: .whitespacesAndNewlines))?.host
    }
}
