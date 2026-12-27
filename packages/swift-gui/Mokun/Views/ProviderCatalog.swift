// Views/ProviderCatalog.swift
// Provider rows of the Providers pane, built from the runtime's provider list
// (`listProviders`, the registry in `provider-registry.ts`) — the Mac keeps no
// copy of it. Credential fields come from the runtime's field layout; only the
// custom endpoint slots are edited through view-model state.

import AppKit
import SwiftUI

/// Describes where a provider's icon comes from.
enum ProviderIcon {
    /// SF Symbol fallback (name passed to Image(systemName:))
    case system(String)
    /// Asset catalog imageset — `color: true` → .original rendering, false → .template
    case asset(String, color: Bool)

    /// The brand mark `provider-<id>` when the asset catalog has one; whether
    /// it is a colour mark is the imageset's own rendering intent.
    static func resolve(providerId: String) -> ProviderIcon {
        if providerId == LocalEngineChoices.providerId { return .asset("mokun-logo", color: true) }
        let name = "provider-\(providerId)"
        guard !providerId.hasPrefix("custom"), let image = NSImage(named: name) else {
            return .system(MokunSymbol.tools)
        }
        return .asset(name, color: !image.isTemplate)
    }
}

struct ProviderDef: Identifiable {
    let id: String
    let name: String
    let icon: ProviderIcon
    let isLocal: Bool
    let requiresApiKey: Bool
    let defaultBaseUrl: String
    let docsUrl: String?
    /// Catalog provider (runtime `ProviderMeta.keyedCredentials`): key in
    /// `providerApiKeys[id]`, base URL override in `providerBaseUrls[id]`.
    var keyedCredentials = false
    /// Official alternative endpoints (regions, plans) for the base URL.
    var baseUrlChoices: [ProviderBaseUrlChoice] = []
    /// Sign-in flow instead of an API key (runtime `ProviderMeta.signIn`).
    var signIn: String?
    /// Runtime-declared setup fields and note (`ProviderInfo.credentialFields` / `providerNotice`).
    var credentialFields: [ProviderFieldSpec] = []
    var notice: String?

    var usesChatgptPlanSignIn: Bool { signIn == chatgptPlanSignInKind }

    /// Where a key is issued: a hosted provider's page. A local server has no key, and its catalog `docsUrl` is
    /// the product's home page, so it offers none.
    var keyPageUrl: URL? {
        guard !isLocal, !usesChatgptPlanSignIn else { return nil }
        return docsUrl.flatMap { URL(string: $0) }
    }
}

extension ProviderDef {
    /// "Add an OpenAI-compatible server": a custom slot the user fills in, not a catalog provider.
    static let customServer = ProviderDef(
        id: "custom",
        name: String(localized: "OpenAI-compatible server"),
        icon: .system("plus"),
        isLocal: false,
        requiresApiKey: false,
        defaultBaseUrl: "",
        docsUrl: nil
    )

    init(info: ProviderInfo) {
        self.init(
            id: info.id,
            name: info.name,
            icon: ProviderIcon.resolve(providerId: info.id),
            isLocal: info.isLocal,
            requiresApiKey: info.requiresApiKey,
            defaultBaseUrl: info.defaultBaseUrl,
            docsUrl: info.docsUrl,
            keyedCredentials: info.keyedCredentials ?? false,
            baseUrlChoices: info.baseUrlChoices ?? [],
            signIn: info.signIn,
            // A custom slot's `slot:` fields are not settings names: the slot editor draws and forgets them.
            credentialFields: info.id == "custom" || info.id.hasPrefix("custom:") ? [] : info.credentialFields ?? [],
            notice: info.providerNotice
        )
    }
}

/// Credential / endpoint fields for the provider being edited: the runtime's declared fields,
/// the sign-in card, or the view model's custom-endpoint slot.
struct ProviderCredentialFields: View {
    let vm: ProvidersViewModel
    /// The row being edited.
    let def: ProviderDef

    var body: some View {
        if vm.editingProviderId == "custom" || vm.editingProviderId.hasPrefix("custom:") {
            ProviderField(label: String(localized: "Base URL"), placeholder: "https://your-endpoint/v1",
                value: Binding(get: { vm.bindingBaseUrl() },
                               set: { vm.setEditingBaseUrl($0) }))
            ProviderField(label: String(localized: "API key (optional)"), placeholder: "…", isSecret: true,
                value: Binding(get: { vm.bindingApiKey() },
                               set: { vm.setEditingApiKey($0) }))
        } else if def.usesChatgptPlanSignIn {
            ChatgptPlanSignInView(vm: vm.chatgptPlan)
        } else {
            DeclaredProviderFields(vm: vm, def: def)
        }
    }
}

/// The fields a provider row declares, the official base URL choices (regions, plans) and its note.
struct DeclaredProviderFields: View {
    let vm: ProvidersViewModel
    let def: ProviderDef

    var body: some View {
        ForEach(def.credentialFields, id: \.setting) { field in
            ProviderField(label: ProviderFieldText.label(field), placeholder: field.placeholder,
                isSecret: field.secret == true,
                value: Binding(get: { vm.settings?.textValue(forSetting: field.setting) ?? "" },
                               set: { vm.settings?.setTextValue($0, forSetting: field.setting) }))
            if field.kind == "baseUrl", !def.baseUrlChoices.isEmpty {
                baseUrlChoiceButtons(for: field)
            }
        }
        if let notice = ProviderFieldText.notice(def.notice) {
            Text(notice)
                .font(MokunType.chrome(MokunType.body))
                .foregroundStyle(MokunTheme.inkSecondary)
        }
    }

    private func baseUrlChoiceButtons(for field: ProviderFieldSpec) -> some View {
        let current = vm.settings?.textValue(forSetting: field.setting).flatMap { $0.isEmpty ? nil : $0 }
            ?? def.defaultBaseUrl
        return HStack(spacing: 6) {
            ForEach(def.baseUrlChoices, id: \.self) { choice in
                Button(choice.label) { vm.settings?.setTextValue(choice.baseUrl, forSetting: field.setting) }
                    .buttonStyle(MokunSecondaryButtonStyle(size: .compact))
                    .help(choice.baseUrl)
                    .accessibilityAddTraits(current == choice.baseUrl ? .isSelected : [])
            }
        }
    }
}

/// Localized wording for the runtime's field kinds and note ids; unknown ids render nothing / the kind.
enum ProviderFieldText {
    static func label(_ field: ProviderFieldSpec) -> String {
        let optional = field.optional == true
        switch field.kind {
        case "apiKey": return optional ? String(localized: "API key (optional)") : String(localized: "API key")
        case "baseUrl": return optional ? String(localized: "Base URL (optional)") : String(localized: "Base URL")
        case "endpoint": return String(localized: "Endpoint")
        case "deployments": return String(localized: "Deployments")
        case "providerOrder": return String(localized: "Provider order (optional)")
        default: return field.kind
        }
    }

    static func notice(_ id: String?) -> String? {
        switch id {
        case "azure_deployment_names":
            return String(localized: "Model = your Azure deployment name. Add =model (my-coder=gpt-5.4) when the name differs from the model, so Mokun knows its context window from the start.")
        case "openrouter_provider_order":
            return String(localized: "Set: requests go only to these hosts, in this order, with no fallback.")
        case "opencodego_models":
            return String(localized: "Models with “Contributor” in their name are used by their provider for training: keep private code out of them. The free models (“-free”) only work inside OpenCode itself and fail here with a 403.")
        default:
            return nil
        }
    }
}
