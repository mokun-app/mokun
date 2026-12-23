// ViewModels/ProvidersViewModel+Autosave.swift
// Autosave of the Providers pane: a field saves when it is valid, an invalid one shows its error and is not saved.
// And the removal of a provider: the runtime drops it and its models, then its key leaves the Keychain.

import Foundation

/// Field-level rules of the setup form. Empty is always valid: an optional field falls back to its default.
enum ProviderFieldValidation {
    static func error(kind: String, value: String) -> String? {
        let text = value.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !text.isEmpty else { return nil }
        switch kind {
        case "baseUrl", "endpoint":
            guard CustomServerURL.validated(text) != nil else {
                return String(localized: "Enter an address that starts with http:// or https://.", comment: "Provider form: invalid address")
            }
            if let port = URLComponents(string: text)?.port, !(1...65_535).contains(port) {
                return String(localized: "Port must be between 1 and 65535. Nothing is saved until the address is valid.", comment: "Provider form: invalid port")
            }
            return nil
        case "apiKey":
            return text.contains(where: \.isWhitespace)
                ? String(localized: "A key has no spaces. Paste it again.", comment: "Provider form: key with whitespace")
                : nil
        default:
            return nil
        }
    }
}

/// The field being typed in, with what to do to take its text.
@MainActor
final class ProviderOpenField {
    private var take: (() -> Void)?

    func note(_ take: @escaping () -> Void) { self.take = take }
    func close() { take = nil }

    func commit() {
        let open = take
        take = nil
        open?()
    }
}

extension ProvidersViewModel {
    func showAllModels() {
        openField.commit()
        showsAllModels = true
    }

    /// A provider just added from the catalog: listed and selected, though nothing is saved for it yet.
    func startProvider(_ id: String) {
        if !pendingProviderIds.contains(id) { pendingProviderIds.append(id) }
        selectProvider(id)
    }

    /// Commits a declared field. A key or an address also re-checks the connection, which saves first.
    func commitDeclaredField(_ field: ProviderFieldSpec, value: String, apiService: MokunAPIService) {
        let text = value.trimmingCharacters(in: .whitespacesAndNewlines)
        if let message = ProviderFieldValidation.error(kind: field.kind, value: text) {
            fieldErrors[field.setting] = message
            return
        }
        fieldErrors[field.setting] = nil
        guard settings?.textValue(forSetting: field.setting) != text else { return }
        settings?.setTextValue(text, forSetting: field.setting)
        persist(rechecking: field.kind == "apiKey" || field.kind == "baseUrl" || field.kind == "endpoint", apiService: apiService)
    }

    enum CustomField: String { case name, baseUrl, apiKey }

    /// Commits a field of the custom endpoint being edited.
    func commitCustomField(_ field: CustomField, value: String, apiService: MokunAPIService) {
        let text = value.trimmingCharacters(in: .whitespacesAndNewlines)
        if field != .name, let message = ProviderFieldValidation.error(kind: field == .baseUrl ? "baseUrl" : "apiKey", value: text) {
            fieldErrors[field.rawValue] = message
            return
        }
        fieldErrors[field.rawValue] = nil
        switch field {
        case .name:
            guard text != editingSlotName(), !text.isEmpty else { return }
            renameEditingSlot(text)
        case .baseUrl:
            guard text != bindingBaseUrl() else { return }
            setEditingBaseUrl(text)
        case .apiKey:
            guard text != bindingApiKey() else { return }
            setEditingApiKey(text)
        }
        persist(rechecking: field != .name, apiService: apiService)
    }

    private func persist(rechecking: Bool, apiService: MokunAPIService) {
        if rechecking { testConnection(apiService: apiService) } else { saveSettings(apiService: apiService) }
    }

    // MARK: - Remove

    /// What removing a provider did; nil when the key could not be dropped or the settings did not save.
    struct RemovalResult: Equatable {
        let switchedTo: ModelSuccessor.Pick?
    }

    /// Asks the runtime to drop the provider, its checked models and every field it was set up with, then deletes
    /// its stored keys. The pane's copy of the settings is never written back here: a stale or partly read copy
    /// would replace every other provider's models and slots. A runtime error keeps the provider and shows in
    /// `errorMessage`.
    func removeProvider(_ def: ProviderDef, successor: ModelSuccessor.Pick?, apiService: MokunAPIService) async -> RemovalResult? {
        guard settings != nil else { return nil }
        isRemoving = true
        defer { isRemoving = false }
        // A field edit still saving lands before the removal, never after it.
        await saves.waitUntilIdle()
        var landed = successor
        do {
            let outcome = try await apiService.removeProvider(def.id)
            landed = outcome.switchedTo.map { target in
                successor.flatMap { $0.provider == target.provider && $0.model == target.model ? $0 : nil }
                    ?? ModelSuccessor.Pick(provider: target.provider, providerLabel: nil, model: target.model, name: ComposerModelsPopover.displayName(target.model))
            }
        } catch {
            errorMessage = error.localizedDescription
            return nil
        }
        KeychainService.extractAndStore(
            from: Self.forgottenKeys(fields: def.credentialFields, customSlotId: parseCustomSlotId(def.id)),
            origin: .userEdit
        )
        pendingProviderIds.removeAll { $0 == def.id }
        if let fresh = try? await apiService.refreshSettingsCache() { applyLoadedSettings(fresh) }
        if editingProviderId == def.id { editingProviderId = "" }
        showsAllModels = false
        return RemovalResult(switchedTo: landed)
    }

    /// Only the provider's own key fields, blanked. A user edit makes the Keychain drop exactly the fields a dict
    /// names, so no other provider's key is touched.
    nonisolated static func forgottenKeys(fields: [ProviderFieldSpec], customSlotId: String?) -> [String: Any] {
        var dict: [String: Any] = [:]
        var keyed: [String: String] = [:]
        for field in fields where field.secret == true {
            if let (map, id) = AppSettings.mapSetting(field.setting) {
                if map == "providerApiKeys" { keyed[id] = "" }
            } else {
                dict[field.setting] = ""
            }
        }
        if !keyed.isEmpty { dict["providerApiKeys"] = keyed }
        if let customSlotId {
            dict["customProviders"] = [["id": customSlotId, "apiKey": ""]]
            if customSlotId == AppSettings.legacyCustomSlotId { dict["customProviderApiKey"] = "" }
        }
        return dict
    }
}

extension ProvidersViewModel {
    /// Turns off the model chats run on: they move to `pick` first, so the save below never writes the old live
    /// model back. False (with `errorMessage`) when the switch failed and the model stays on.
    @discardableResult
    func turnOffLiveModel(provider: String, model: String, switchingTo pick: ModelSuccessor.Pick, apiService: MokunAPIService) async -> Bool {
        do {
            _ = try await apiService.setModel(pick.model, provider: pick.provider)
        } catch {
            errorMessage = error.localizedDescription
            return false
        }
        if let fresh = try? await apiService.refreshSettingsCache() { applyLoadedSettings(fresh) }
        removeEnabledModel(EnabledProviderModel(provider: provider, model: model), apiService: apiService)
        return true
    }
}
