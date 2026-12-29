// Views/Onboarding/OnboardingKeyDialog.swift
// "Add key": the provider's own credential fields, a model fetch with that
// key, a checklist of what came back, Save. The same dialog adds any
// OpenAI-compatible server (`ProviderDef.customServer`): address, optional key
// and name instead of a provider's key field. The onboarding view dims and
// blurs everything behind it (`shellBackdrop`).

import SwiftUI

struct OnboardingKeyDialog: View {
    let model: OnboardingViewModel
    let provider: ProviderDef

    @Environment(MokunAPIService.self) private var apiService
    @State private var checked: Set<String> = []
    @State private var isSaving = false
    @State private var previous: AppSettings?
    @State private var fetched = false
    @State private var customName = ""
    @State private var preparedCustomSlot = false

    private static let modelRowHeight = MokunControlSize.row
    private static let checklistMaxHeight: CGFloat = 220

    private var providers: ProvidersViewModel { model.providers }
    private var hasModels: Bool { !providers.availableModels.isEmpty }
    private var isCustomServer: Bool { provider.id == ProviderDef.customServer.id }
    /// The address typed so far when it can be saved; nil while it is empty or not an http(s) URL.
    private var customURL: String? { CustomServerURL.validated(providers.bindingBaseUrl()) }
    private var canFetch: Bool {
        !providers.isTesting && providers.settings != nil && providers.canFetchModels(for: provider)
            && (!isCustomServer || customURL != nil)
    }

    var body: some View {
        ZStack {
            Color.clear
                .mokunDismissScrim { close() }
            card
                .background {
                    Button("") { close() }
                        .keyboardShortcut(.cancelAction)
                        .mokunShortcutCarrier()
                }
        }
        .ignoresSafeArea()
        .task {
            if isCustomServer { return prepareCustomSlot() }
            previous = providers.settings
            providers.selectProvider(provider.id)
            if provider.usesChatgptPlanSignIn {
                await providers.chatgptPlan.refresh(api: apiService)
                if providers.chatgptPlan.canFetchModels { fetch() }
            } else if apiService.cachedSettings?.hasApiKey(forProvider: provider.id) == true {
                fetch()
            }
        }
        .onChange(of: providers.chatgptPlan.status.state) { old, new in
            if provider.usesChatgptPlanSignIn, old == .signingIn, new == .signedIn { fetch() }
        }
        .onChange(of: providers.settings == nil) { _, _ in
            if isCustomServer { prepareCustomSlot() }
        }
        .onChange(of: providers.availableModels) { _, models in preselect(models) }
    }

    // MARK: - Card

    private var card: some View {
        VStack(alignment: .leading, spacing: 16) {
            header
            if providers.settings != nil {
                ProviderCredentialFields(vm: providers, def: provider)
                if isCustomServer { customServerFields }
            }
            fetchRow
            if hasModels { checklist }
            if let message = providers.errorMessage {
                Label(message, systemImage: "exclamationmark.triangle.fill")
                    .font(MokunType.chrome(MokunType.body))
                    .foregroundStyle(MokunTheme.danger)
                    .fixedSize(horizontal: false, vertical: true)
            }
            footer
        }
        .padding(20)
        .frame(width: 480)
        .background(MokunTheme.windowBackground)
        .clipShape(RoundedRectangle(cornerRadius: ShellModalMetrics.cornerRadius, style: .continuous))
        .overlay(
            RoundedRectangle(cornerRadius: ShellModalMetrics.cornerRadius, style: .continuous)
                .stroke(MokunTheme.borderSoft.opacity(MokunOpacity.strong), lineWidth: 1)
        )
        .mokunElevation(.modal)
        .accessibilityAddTraits(.isModal)
    }

    private var header: some View {
        HStack(spacing: 12) {
            OnboardingLogoTile(isHighlighted: true) {
                ProviderIconView(icon: provider.icon, size: MokunIconSize.prominent, isActive: true)
            }
            Text(isCustomServer ? String(localized: "Add an OpenAI-compatible server") : String(localized: "Connect \(provider.name)"))
                .font(MokunType.chrome(MokunType.sectionTitle, weight: .semibold))
                .foregroundStyle(MokunTheme.ink)
            Spacer()
            if let url = provider.keyPageUrl {
                Link(destination: url) { Label("Get API key", systemImage: "arrow.up.right.square") }
                    .buttonStyle(MokunSecondaryButtonStyle(size: .compact))
            }
        }
    }

    private var customServerFields: some View {
        VStack(alignment: .leading, spacing: 8) {
            ProviderField(
                label: String(localized: "Name (optional)"),
                placeholder: String(localized: "My server"),
                monospaced: false,
                value: $customName
            )
            if !providers.bindingBaseUrl().trimmingCharacters(in: .whitespaces).isEmpty, customURL == nil {
                Text("Enter an address that starts with http:// or https://.")
                    .font(MokunType.chrome(MokunType.bodySmall))
                    .foregroundStyle(MokunTheme.danger)
            }
        }
    }

    private var fetchRow: some View {
        HStack(spacing: 10) {
            Button {
                fetch()
            } label: {
                if providers.isTesting {
                    MokunSpinner()
                    Text("Fetching…")
                } else {
                    Label("Fetch models", systemImage: "arrow.down.circle")
                }
            }
            .buttonStyle(MokunSecondaryButtonStyle(size: .regular))
            .disabled(!canFetch)
            if let result = providers.testResult, result.success {
                Label(result.successBadgeText, systemImage: "checkmark.circle.fill")
                    .font(MokunType.chrome(MokunType.body, weight: .medium))
                    .foregroundStyle(MokunTheme.success)
            }
        }
    }

    private var checklist: some View {
        VStack(alignment: .leading, spacing: 8) {
            Text("Models to use")
                .font(MokunType.chrome(MokunType.label, weight: .semibold))
                .foregroundStyle(MokunTheme.inkSecondary)
            ScrollView {
                LazyVStack(spacing: 0) {
                    ForEach(providers.availableModels, id: \.self) { name in
                        modelRow(name)
                    }
                }
            }
            .mokunScrollCue()
            .frame(height: min(CGFloat(providers.availableModels.count) * Self.modelRowHeight, Self.checklistMaxHeight))
            .background(RoundedRectangle(cornerRadius: MokunRadius.control, style: .continuous).fill(MokunTheme.panelBackground))
            .overlay(RoundedRectangle(cornerRadius: MokunRadius.control, style: .continuous).stroke(MokunTheme.borderSoft, lineWidth: 1))
        }
    }

    private func modelRow(_ name: String) -> some View {
        Toggle(isOn: Binding(
            get: { checked.contains(name) },
            set: { isOn in
                if isOn { checked.insert(name) } else { checked.remove(name) }
            }
        )) {
            Text(name)
                .font(MokunType.mono(MokunType.caption))
                .foregroundStyle(MokunTheme.ink)
                .lineLimit(1)
                .truncationMode(.middle)
        }
        .toggleStyle(.mokunCheckbox)
        .padding(.horizontal, 12)
        .frame(height: Self.modelRowHeight)
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    private var footer: some View {
        HStack {
            Spacer()
            Button("Cancel") { close() }
                .buttonStyle(MokunSecondaryButtonStyle(size: .large))
                .disabled(isSaving)
            Button {
                save()
            } label: {
                if isSaving { MokunSpinner() } else { Text("Save") }
            }
            .buttonStyle(MokunPrimaryButtonStyle(size: .large))
            .keyboardShortcut(.defaultAction)
            .disabled(checked.isEmpty || isSaving)
        }
    }

    // MARK: - Actions

    /// Models the user already enabled stay checked; with none, the first listed one is the default pick.
    private func preselect(_ models: [String]) {
        let enabled = models.filter { providers.isModelEnabled($0) }
        checked = enabled.isEmpty ? Set(models.prefix(1)) : Set(enabled)
    }

    private func save() {
        isSaving = true
        let chosen = providers.availableModels.filter(checked.contains)
        let hasLiveModel = apiService.cachedSettings?.hasSelectedProvider == true
        Task {
            let saved = await providers.commitModelSelection(chosen, makeLive: !hasLiveModel, apiService: apiService)
            isSaving = false
            if saved { close(keepingEdits: true) }
        }
    }

    /// The runtime has no fetch with an unsaved key: fetching saves the key
    /// first, so a dialog closed without Save puts the earlier credentials back.
    private func fetch() {
        if isCustomServer {
            guard let url = customURL else { return }
            providers.setEditingBaseUrl(url)
            providers.renameEditingSlot(resolvedCustomName(for: url))
            providers.availableModels = []
            checked = []
        }
        fetched = true
        providers.testConnection(apiService: apiService)
    }

    /// The new slot is added to the working settings only; fetching saves it, Cancel drops it.
    private func prepareCustomSlot() {
        guard !preparedCustomSlot, providers.settings != nil else { return }
        preparedCustomSlot = true
        previous = providers.settings
        providers.appendCustomSlot()
    }

    private func resolvedCustomName(for url: String) -> String {
        let typed = customName.trimmingCharacters(in: .whitespacesAndNewlines)
        return typed.isEmpty ? (CustomServerURL.defaultName(for: url) ?? providers.editingSlotName()) : typed
    }

    /// Cancel puts the settings back as they were when the dialog opened: a
    /// key typed but never saved must not ride along with a later save.
    /// A save in flight finishes first: Cancel and Esc cannot close the dialog under it.
    private func close(keepingEdits: Bool = false) {
        guard keepingEdits || !isSaving else { return }
        if !keepingEdits, let previous {
            providers.settings = previous
            if fetched { providers.saveSettings(apiService: apiService) }
        }
        model.keyRequest = nil
    }
}
