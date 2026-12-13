// Models/AppSettings+Credentials.swift
// Whether a provider already has an API key, across the per-provider fields
// and the catalog's `providerApiKeys` — the same fields `ProviderCredentialFields` edits.

import Foundation

extension AppSettings {
    func hasApiKey(forProvider id: String) -> Bool {
        let key: String
        switch id {
        case "anthropic": key = anthropicApiKey
        case "openai": key = openAiApiKey
        case "azure": key = azureApiKey
        case "openrouter": key = openRouterApiKey
        case "gemini": key = geminiApiKey
        case "deepseek": key = deepSeekApiKey
        case "mistral": key = mistralApiKey
        case "xai": key = xAiApiKey
        case "groq": key = groqApiKey
        case "together": key = togetherApiKey
        case "fireworks": key = fireworksApiKey
        default: key = providerApiKeys[id] ?? ""
        }
        return !key.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
    }
}

extension AppSettings {
    /// Text settings a runtime-declared provider field can name (`ProviderFieldSpec.setting`).
    private static var textFieldPaths: [String: WritableKeyPath<AppSettings, String>] { [
        "lmStudioBaseUrl": \.lmStudioBaseUrl, "ollamaBaseUrl": \.ollamaBaseUrl,
        "anthropicApiKey": \.anthropicApiKey, "anthropicBaseUrl": \.anthropicBaseUrl,
        "openAiApiKey": \.openAiApiKey,
        "azureEndpoint": \.azureEndpoint, "azureApiKey": \.azureApiKey, "azureDeployments": \.azureDeployments,
        "openRouterApiKey": \.openRouterApiKey, "openRouterBaseUrl": \.openRouterBaseUrl,
        "openRouterProviderOrder": \.openRouterProviderOrder,
        "geminiApiKey": \.geminiApiKey, "deepSeekApiKey": \.deepSeekApiKey, "mistralApiKey": \.mistralApiKey,
        "xAiApiKey": \.xAiApiKey, "groqApiKey": \.groqApiKey, "togetherApiKey": \.togetherApiKey,
        "fireworksApiKey": \.fireworksApiKey
    ] }

    /// `map:<settings map>:<provider id>` → (map name, id).
    static func mapSetting(_ setting: String) -> (map: String, id: String)? {
        let parts = setting.split(separator: ":", maxSplits: 2, omittingEmptySubsequences: false)
        guard parts.count == 3, parts[0] == "map" else { return nil }
        return (String(parts[1]), String(parts[2]))
    }

    func textValue(forSetting setting: String) -> String? {
        if let (map, id) = Self.mapSetting(setting) {
            switch map {
            case "providerApiKeys": return providerApiKeys[id] ?? ""
            case "providerBaseUrls": return providerBaseUrls[id] ?? ""
            default: return nil
            }
        }
        return Self.textFieldPaths[setting].map { self[keyPath: $0] }
    }

    mutating func setTextValue(_ value: String, forSetting setting: String) {
        if let (map, id) = Self.mapSetting(setting) {
            switch map {
            case "providerApiKeys": providerApiKeys[id] = value
            case "providerBaseUrls": providerBaseUrls[id] = value
            default: break
            }
        } else if let path = Self.textFieldPaths[setting] {
            self[keyPath: path] = value
        }
    }
}
