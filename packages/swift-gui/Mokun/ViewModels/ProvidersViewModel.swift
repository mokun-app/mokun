import Foundation
import Observation

/// Owns provider settings load/save, connection test, and model list flights for `ProvidersView`.
@MainActor
@Observable
final class ProvidersViewModel {
    var settings: AppSettings?
    var isLoading = false
    /// Saves enqueued or running; a save is never dropped by a newer one.
    private var pendingSaves = 0
    var isSaving: Bool { pendingSaves > 0 }
    /// Outcome of the most recent save attempt; a dropped or failed save leaves it false.
    private(set) var lastSaveSucceeded = true
    var isTesting = false
    var testResult: TestConnectionResult?
    var availableModels: [String] = []
    var isLoadingModels = false
    var isRecheckingCatalog = false
    var errorMessage: String?
    /// All models (every provider's checked ones) instead of one provider's detail.
    var showsAllModels = false
    /// Providers added here that the runtime does not list as connected yet (nothing saved for them).
    var pendingProviderIds: [String] = []
    /// Field-level validation errors by setting id; an invalid value is never saved.
    var fieldErrors: [String: String] = [:]
    var isRemoving = false
    var modelSearch = ""
    /// Card being configured — independent of the live chat `settings.provider`.
    var editingProviderId = ""
    private var didApplyInitialEditingProvider = false
    /// Sign-in state of the ChatGPT-plan provider (no API key to check instead).
    let chatgptPlan = ChatgptPlanViewModel()

    @ObservationIgnored private let loadSlot = LatestTaskSlot()
    @ObservationIgnored let saves = SerialTaskQueue()
    @ObservationIgnored private let testSlot = LatestTaskSlot()
    @ObservationIgnored private let modelsSlot = LatestTaskSlot()
    @ObservationIgnored private let recheckSlot = LatestTaskSlot()

    var liveProviderId: String { settings?.liveProviderId ?? "" }

    var extraCustomSlots: [CustomProviderSlot] {
        (settings?.customProviders ?? []).filter { $0.id != AppSettings.legacyCustomSlotId && !$0.id.isEmpty }
    }

    var filteredModels: [String] {
        guard !modelSearch.isEmpty else { return availableModels }
        return availableModels.filter { $0.localizedCaseInsensitiveContains(modelSearch) }
    }

    func cancelPendingWork() {
        loadSlot.cancel()
        saves.cancelAll()
        testSlot.cancel()
        modelsSlot.cancel()
        recheckSlot.cancel()
        chatgptPlan.stopPolling()
        pendingSaves = 0
        isLoading = false
        isTesting = false
        isLoadingModels = false
        isRecheckingCatalog = false
    }

    func loadSettings(apiService: MokunAPIService) {
        loadSlot.start({ [weak self] isCurrent in
            await self?.performLoadSettings(apiService: apiService, isCurrent: isCurrent)
        }, finally: { [weak self] in self?.isLoading = false })
    }

    /// A fresh read never replaces settings while a save of local edits is pending.
    private func performLoadSettings(apiService: MokunAPIService, isCurrent: @MainActor () -> Bool) async {
        if let cached = apiService.cachedSettings {
            if !isSaving { applyLoadedSettings(cached) }
            isLoading = false
            if let fresh = try? await apiService.refreshSettingsCache() {
                guard isCurrent(), !isSaving else { return }
                applyLoadedSettings(fresh)
                errorMessage = nil
            }
            return
        }
        isLoading = true
        do {
            let fresh = try await apiService.refreshSettingsCache()
            guard isCurrent(), !isSaving else { return }
            applyLoadedSettings(fresh)
            errorMessage = nil
        } catch {
            guard isCurrent() else { return }
            errorMessage = error.localizedDescription
        }
    }

    func applyLoadedSettings(_ loaded: AppSettings) {
        var next = loaded
        if next.enabledModels.isEmpty {
            next.enabledModels = next.seededLiveModel
        }
        settings = next
        if !didApplyInitialEditingProvider {
            editingProviderId = next.liveProviderId
            didApplyInitialEditingProvider = true
        }
        if !next.defaultModel.isEmpty, availableModels.count <= 1 {
            availableModels = [next.defaultModel]
        }
    }

    /// Quietly lists a local server's models for the edited provider so the page shows what it can serve without
    /// "Fetch models". It only fills the available list; which models are enabled stays the user's choice.
    func listLocalModels(apiService: MokunAPIService) {
        let provider = editingProviderId
        guard AppSettings.isLocalServingProvider(provider) else { return }
        Task { [weak self] in
            guard let models = try? await apiService.getModelsForProvider(provider), !models.isEmpty else { return }
            guard let self, provider == self.editingProviderId, self.availableModels.count <= 1 else { return }
            self.availableModels = models
        }
    }

    func selectProvider(_ id: String) {
        editingProviderId = id
        showsAllModels = false
        fieldErrors = [:]
        didApplyInitialEditingProvider = true
        testResult = nil
        errorMessage = nil
        availableModels = []
        modelSearch = ""
    }

    /// "Fetch models" needs credentials: a keyed provider tries and reports a
    /// missing key itself, a sign-in provider has nothing to try before the sign-in.
    func canFetchModels(for def: ProviderDef) -> Bool {
        !def.usesChatgptPlanSignIn || chatgptPlan.canFetchModels
    }

    func addCustomSlot(apiService: MokunAPIService) {
        guard appendCustomSlot() != nil else { return }
        saveSettings(apiService: apiService)
    }

    /// Adds a custom slot to the working settings and starts editing it; the
    /// caller saves. Returns the slot's provider id, nil while settings are not loaded.
    @discardableResult
    func appendCustomSlot(name: String? = nil, baseUrl: String = "") -> String? {
        guard var snapshot = settings else { return nil }
        let slot = CustomProviderSlot(
            id: UUID().uuidString.lowercased(),
            name: name ?? CustomProviderSlot.nextExtraDisplayName(existing: snapshot.customProviders),
            baseUrl: baseUrl
        )
        snapshot.customProviders.append(slot)
        settings = snapshot
        selectProvider("custom:\(slot.id)")
        return "custom:\(slot.id)"
    }

    func removeCustomSlot(_ slotId: String, apiService: MokunAPIService) {
        guard var snapshot = settings else { return }
        snapshot.customProviders.removeAll { $0.id == slotId }
        let wireId = "custom:\(slotId)"
        snapshot.enabledModels.removeAll { $0.provider == wireId }
        if snapshot.provider == wireId {
            let legacyUrl = snapshot.customProviderBaseUrl.trimmingCharacters(in: .whitespacesAndNewlines)
            snapshot.provider = legacyUrl.isEmpty ? "" : "custom"
        }
        settings = snapshot
        if editingProviderId == wireId {
            editingProviderId = "custom"
        }
        saveSettings(apiService: apiService)
    }

    func renameEditingSlot(_ name: String) {
        mutateEditingSlot { slot in
            slot.name = name
        }
    }

    func saveSettings(apiService: MokunAPIService) {
        guard var snapshot = settings else { return }
        for index in snapshot.customProviders.indices {
            snapshot.customProviders[index].name = snapshot.customProviders[index].displayName
        }
        syncLegacyCustomFields(&snapshot)
        settings = snapshot
        pendingSaves += 1
        lastSaveSucceeded = false
        saves.enqueue { [weak self] in
            await self?.performSaveSettings(snapshot, apiService: apiService)
        }
    }

    func performSaveSettings(_ snapshot: AppSettings, apiService: MokunAPIService) async {
        errorMessage = nil
        do {
            _ = try await apiService.updateSettings(snapshot)
            lastSaveSucceeded = true
        } catch {
            lastSaveSucceeded = false
            if !Task.isCancelled { errorMessage = error.localizedDescription }
        }
        pendingSaves = max(0, pendingSaves - 1)
    }

    func testConnection(apiService: MokunAPIService) {
        let provider = editingProviderId
        isTesting = true
        testResult = nil
        errorMessage = nil
        testSlot.start({ [weak self] isCurrent in
            await self?.performTestConnection(provider: provider, apiService: apiService, isCurrent: isCurrent)
        }, finally: { [weak self] in self?.isTesting = false })
    }

    private func performTestConnection(
        provider: String,
        apiService: MokunAPIService,
        isCurrent: @MainActor () -> Bool
    ) async {
        if let snapshot = settings {
            pendingSaves += 1
            await performSaveSettings(snapshot, apiService: apiService)
        }
        guard isCurrent() else { return }
        do {
            let result = try await apiService.testConnection(provider: provider)
            guard isCurrent(), provider == editingProviderId else { return }
            testResult = result
            if result.success, let models = result.models, !models.isEmpty {
                availableModels = models
            }
            if let err = result.error {
                errorMessage = err
            }
        } catch {
            guard isCurrent(), provider == editingProviderId else { return }
            testResult = TestConnectionResult(success: false, models: nil, error: error.localizedDescription)
            errorMessage = error.localizedDescription
        }
    }

    func refreshModels(apiService: MokunAPIService) {
        let provider = editingProviderId
        isLoadingModels = true
        errorMessage = nil
        modelsSlot.start({ [weak self] isCurrent in
            await self?.performRefreshModels(provider: provider, apiService: apiService, isCurrent: isCurrent)
        }, finally: { [weak self] in self?.isLoadingModels = false })
    }

    private func performRefreshModels(
        provider: String,
        apiService: MokunAPIService,
        isCurrent: @MainActor () -> Bool
    ) async {
        do {
            let models = try await apiService.getModelsForProvider(provider)
            guard isCurrent(), provider == editingProviderId else { return }
            if !models.isEmpty { availableModels = models }
        } catch {
            guard isCurrent(), provider == editingProviderId else { return }
            errorMessage = error.localizedDescription
        }
    }

    /// Explicit re-check of one provider's model list (the runtime bypasses its
    /// retry backoff for it). The banner reads the outcome from `providerCatalogStatus`.
    func recheckCatalog(provider: String, apiService: MokunAPIService) {
        isRecheckingCatalog = true
        recheckSlot.start({ [weak self] isCurrent in
            await self?.performRecheckCatalog(provider: provider, apiService: apiService, isCurrent: isCurrent)
        }, finally: { [weak self] in self?.isRecheckingCatalog = false })
    }

    private func performRecheckCatalog(
        provider: String,
        apiService: MokunAPIService,
        isCurrent: @MainActor () -> Bool
    ) async {
        do {
            let models = try await apiService.getModelsForProvider(provider)
            guard isCurrent() else { return }
            if provider == editingProviderId, !models.isEmpty { availableModels = models }
        } catch {
            guard isCurrent() else { return }
            if provider == editingProviderId { errorMessage = error.localizedDescription }
        }
    }

    /// Onboarding "Save": the edited provider's catalog entries become exactly
    /// `chosen` (overrides of kept ones stay), written and awaited. With
    /// `makeLive` the first chosen model also becomes the live one. Returns
    /// false when saving or switching failed (`errorMessage` says why).
    func commitModelSelection(_ chosen: [String], makeLive: Bool, apiService: MokunAPIService) async -> Bool {
        guard var snapshot = settings else { return false }
        if snapshot.enabledModels.isEmpty { snapshot.enabledModels = snapshot.seededLiveModel }
        let previous = snapshot.enabledModels.filter { $0.provider == editingProviderId }
        let kept = previous.filter { chosen.contains($0.model) }
        let added = chosen
            .filter { model in !kept.contains { $0.model == model } }
            .map { EnabledProviderModel(provider: editingProviderId, model: $0) }
        snapshot.enabledModels = snapshot.enabledModels.filter { $0.provider != editingProviderId } + kept + added
        settings = snapshot
        saveSettings(apiService: apiService)
        await saves.waitUntilIdle()
        guard lastSaveSucceeded, errorMessage == nil else { return false }
        if makeLive, let first = chosen.first {
            do {
                _ = try await apiService.setModel(first, provider: editingProviderId)
                if let fresh = try? await apiService.refreshSettingsCache() { applyLoadedSettings(fresh) }
            } catch {
                errorMessage = error.localizedDescription
                return false
            }
        }
        return true
    }

    func isModelEnabled(_ model: String) -> Bool {
        settings?.isCatalogModelEnabled(model, provider: editingProviderId) ?? false
    }

    func isLiveModel(_ model: String) -> Bool {
        guard let settings else { return false }
        return settings.liveProviderId == editingProviderId && settings.defaultModel == model
    }

    func toggleEnabledModel(_ model: String, apiService: MokunAPIService) {
        guard var snapshot = settings else { return }
        if snapshot.enabledModels.isEmpty {
            snapshot.enabledModels = snapshot.seededLiveModel
        }
        if let index = snapshot.enabledModels.firstIndex(where: {
            $0.provider == editingProviderId && $0.model == model
        }) {
            snapshot.enabledModels.remove(at: index)
        } else {
            snapshot.enabledModels.append(EnabledProviderModel(provider: editingProviderId, model: model))
        }
        settings = snapshot
        saveSettings(apiService: apiService)
    }

    /// "Your models" overview: rename or drop one checked model of any provider.
    func renameEnabledModel(_ entry: EnabledProviderModel, to name: String, apiService: MokunAPIService) {
        guard let current = settings else { return }
        settings = current.renamingEnabledModel(provider: entry.provider, model: entry.model, to: name)
        saveSettings(apiService: apiService)
    }

    func removeEnabledModel(_ entry: EnabledProviderModel, apiService: MokunAPIService) {
        guard let current = settings else { return }
        settings = current.removingEnabledModel(provider: entry.provider, model: entry.model)
        saveSettings(apiService: apiService)
    }

    /// The checked entry of `model` under the provider being edited, with its overrides.
    func enabledEntry(_ model: String) -> EnabledProviderModel? {
        settings?.enabledModels.first { $0.provider == editingProviderId && $0.model == model }
    }

    func setModelOverrides(
        _ model: String,
        contextTokens: Int?,
        outputTokens: Int?,
        ref: String?,
        apiService: MokunAPIService
    ) {
        guard var snapshot = settings,
              let index = snapshot.enabledModels.firstIndex(where: {
                  $0.provider == editingProviderId && $0.model == model
              }) else { return }
        let trimmedRef = ref?.trimmingCharacters(in: .whitespacesAndNewlines)
        snapshot.enabledModels[index].contextTokens = contextTokens
        snapshot.enabledModels[index].outputTokens = outputTokens
        snapshot.enabledModels[index].ref = (trimmedRef?.isEmpty ?? true) || trimmedRef == model ? nil : trimmedRef
        settings = snapshot
        saveSettings(apiService: apiService)
    }

    func setReliabilityTierOverride(_ value: String, apiService: MokunAPIService) {
        settings?.modelReliabilityTierOverride = value
        saveSettings(apiService: apiService)
    }

    var editingCustomSlotId: String? {
        parseCustomSlotId(editingProviderId)
    }

    func editingSlotName() -> String {
        guard let slotId = parseCustomSlotId(editingProviderId) else { return "" }
        if slotId == AppSettings.legacyCustomSlotId { return String(localized: "Custom") }
        return settings?.customProviders.first(where: { $0.id == slotId })?.name ?? ""
    }

    func bindingBaseUrl() -> String {
        if editingProviderId == "custom" {
            return settings?.customProviderBaseUrl ?? ""
        }
        if let slotId = parseCustomSlotId(editingProviderId) {
            return settings?.customProviders.first(where: { $0.id == slotId })?.baseUrl ?? ""
        }
        return ""
    }

    func setEditingBaseUrl(_ value: String) {
        if editingProviderId == "custom" {
            settings?.customProviderBaseUrl = value
            mutateEditingSlot { $0.baseUrl = value }
            return
        }
        mutateEditingSlot { $0.baseUrl = value }
    }

    func bindingApiKey() -> String {
        if editingProviderId == "custom" {
            return settings?.customProviderApiKey ?? ""
        }
        if let slotId = parseCustomSlotId(editingProviderId) {
            return settings?.customProviders.first(where: { $0.id == slotId })?.apiKey ?? ""
        }
        return ""
    }

    func setEditingApiKey(_ value: String) {
        if editingProviderId == "custom" {
            settings?.customProviderApiKey = value
            mutateEditingSlot { $0.apiKey = value }
            return
        }
        mutateEditingSlot { $0.apiKey = value }
    }

    private func mutateEditingSlot(_ update: (inout CustomProviderSlot) -> Void) {
        guard var snapshot = settings, let slotId = parseCustomSlotId(editingProviderId) else { return }
        ensureDefaultCustomSlot(&snapshot)
        if let index = snapshot.customProviders.firstIndex(where: { $0.id == slotId }) {
            update(&snapshot.customProviders[index])
        } else if slotId == AppSettings.legacyCustomSlotId {
            var slot = CustomProviderSlot(id: AppSettings.legacyCustomSlotId, name: "Custom")
            update(&slot)
            snapshot.customProviders.insert(slot, at: 0)
        }
        syncLegacyCustomFields(&snapshot)
        settings = snapshot
    }

    private func ensureDefaultCustomSlot(_ snapshot: inout AppSettings) {
        if !snapshot.customProviders.contains(where: { $0.id == AppSettings.legacyCustomSlotId }) {
            snapshot.customProviders.insert(
                CustomProviderSlot(
                    id: AppSettings.legacyCustomSlotId,
                    name: "Custom",
                    baseUrl: snapshot.customProviderBaseUrl,
                    apiKey: snapshot.customProviderApiKey
                ),
                at: 0
            )
        }
    }

    private func syncLegacyCustomFields(_ snapshot: inout AppSettings) {
        if let def = snapshot.customProviders.first(where: { $0.id == AppSettings.legacyCustomSlotId }) {
            snapshot.customProviderBaseUrl = def.baseUrl
            snapshot.customProviderApiKey = def.apiKey
        }
    }

    func parseCustomSlotId(_ provider: String) -> String? {
        if provider == "custom" { return AppSettings.legacyCustomSlotId }
        if provider.hasPrefix("custom:") {
            let id = String(provider.dropFirst("custom:".count))
            return id.isEmpty ? AppSettings.legacyCustomSlotId : id
        }
        return nil
    }
}
