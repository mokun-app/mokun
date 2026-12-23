// Views/Providers/ProviderConnectionSection.swift
// The "Connection" group of a provider's detail: the runtime's declared fields, the custom endpoint's own, or the
// ChatGPT plan sign-in. Every field saves itself.

import SwiftUI

struct ProviderConnectionSection: View {
    let vm: ProvidersViewModel
    let def: ProviderDef
    let credential: ConnectedProviderRow.Credential

    @Environment(MokunAPIService.self) private var apiService

    private var isCustom: Bool { def.id == "custom" || def.id.hasPrefix("custom:") }

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            Text("Connection").mokunTier(.section).accessibilityAddTraits(.isHeader)
            SettingsCard {
                if isCustom {
                    customRows
                } else if def.usesChatgptPlanSignIn {
                    ChatgptPlanSignInView(vm: vm.chatgptPlan)
                } else {
                    declaredRows
                }
                if AppSettings.isLocalServingProvider(def.id) { reliabilityRow }
            }
        }
        .id(def.id)
    }

    // MARK: - Custom endpoint

    @ViewBuilder
    private var customRows: some View {
        if vm.editingCustomSlotId != nil, def.id != "custom" {
            ProviderTextRow(
                label: String(localized: "Name"), placeholder: String(localized: "Custom", comment: "Placeholder name of a custom provider"),
                isMono: false, stored: vm.editingSlotName(), error: vm.fieldErrors["name"], takesDetailFocus: true
            ) { commitCustom(.name, $0) }
        }
        ProviderTextRow(
            label: String(localized: "Base URL"), placeholder: "https://your-endpoint/v1", stored: vm.bindingBaseUrl(),
            error: vm.fieldErrors["baseUrl"], takesDetailFocus: def.id == "custom"
        ) { commitCustom(.baseUrl, $0) }
        ProviderKeyRow(
            label: String(localized: "API key (optional)"), isStored: !vm.bindingApiKey().isEmpty, credential: credential,
            error: vm.fieldErrors["apiKey"]
        ) { commitKey(.apiKey, $0) }
    }

    /// The fields belong to whichever endpoint is edited; one that loses the keyboard late is not the next one's.
    private func commitCustom(_ field: ProvidersViewModel.CustomField, _ value: String) {
        if vm.editingProviderId == def.id { vm.commitCustomField(field, value: value, apiService: apiService) }
    }

    private func commitKey(_ field: ProvidersViewModel.CustomField, _ value: String) -> Bool {
        commitCustom(field, value)
        return vm.fieldErrors[field.rawValue] == nil
    }

    // MARK: - Declared fields

    @ViewBuilder
    private var declaredRows: some View {
        let fields = def.credentialFields
        ForEach(Array(fields.enumerated()), id: \.element.setting) { index, field in
            declaredRow(field, isFirst: index == 0, note: index == fields.count - 1 ? connectionNote : nil)
            if field.kind == "baseUrl", !def.baseUrlChoices.isEmpty { baseUrlChoices(for: field) }
        }
    }

    /// The provider's note under its last field; the OpenCode Go note guards its models, so it sits there.
    private var connectionNote: String? {
        def.notice == "opencodego_models" ? nil : ProviderFieldText.notice(def.notice)
    }

    @ViewBuilder
    private func declaredRow(_ field: ProviderFieldSpec, isFirst: Bool, note: String?) -> some View {
        let stored = vm.settings?.textValue(forSetting: field.setting) ?? ""
        if field.secret == true {
            ProviderKeyRow(
                label: ProviderFieldText.label(field), placeholder: field.placeholder.isEmpty ? "…" : field.placeholder,
                isStored: !stored.trimmingCharacters(in: .whitespaces).isEmpty, credential: credential, keyPage: def.keyPageUrl,
                note: note, error: vm.fieldErrors[field.setting], takesDetailFocus: isFirst
            ) { value in
                vm.commitDeclaredField(field, value: value, apiService: apiService)
                return vm.fieldErrors[field.setting] == nil
            }
        } else {
            ProviderTextRow(
                label: ProviderFieldText.label(field), placeholder: field.placeholder.isEmpty ? defaultPlaceholder(field) : field.placeholder,
                stored: stored, note: note, error: vm.fieldErrors[field.setting], takesDetailFocus: isFirst
            ) { vm.commitDeclaredField(field, value: $0, apiService: apiService) }
        }
    }

    private func defaultPlaceholder(_ field: ProviderFieldSpec) -> String {
        field.kind == "baseUrl" ? def.defaultBaseUrl : ""
    }

    /// The provider's official alternative endpoints; the one in use reads as selected.
    private func baseUrlChoices(for field: ProviderFieldSpec) -> some View {
        let current = vm.settings?.textValue(forSetting: field.setting).flatMap { $0.isEmpty ? nil : $0 } ?? def.defaultBaseUrl
        return HStack(spacing: 6) {
            ForEach(def.baseUrlChoices, id: \.self) { choice in
                Button {
                    vm.commitDeclaredField(field, value: choice.baseUrl, apiService: apiService)
                } label: {
                    MokunChip(isSelected: current == choice.baseUrl) { Text(choice.label) }
                }
                .buttonStyle(.mokunFocusablePlain(cornerRadius: MokunRadius.tile))
                .help(choice.baseUrl)
                .accessibilityAddTraits(current == choice.baseUrl ? .isSelected : [])
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    // MARK: - Local reliability tier

    private var reliabilityRow: some View {
        settingsPickerRow(
            String(localized: "Local reliability tier"),
            selection: Binding(
                get: { vm.settings?.modelReliabilityTierOverride ?? "auto" },
                set: { vm.setReliabilityTierOverride($0, apiService: apiService) }
            ),
            options: [
                SettingsSegmentOption(value: "auto", label: String(localized: "Auto (catalog)")),
                SettingsSegmentOption(value: "fragile", label: String(localized: "Fragile", comment: "Local model reliability tier")),
                SettingsSegmentOption(value: "capable", label: String(localized: "Capable", comment: "Local model reliability tier"))
            ]
        )
    }
}
