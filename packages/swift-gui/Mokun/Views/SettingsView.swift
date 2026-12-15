import SwiftUI
import AppKit
import MokunGUIKit
import CoreImage.CIFilterBuiltins
import UniformTypeIdentifiers

struct SettingsView: View {
    // Internal (not private): SettingsView+* extensions in other files read these.
    @Environment(MokunAPIService.self) var apiService
    @Environment(ChatProjectStore.self) var chatProjects
    @Environment(MokunAppState.self) var appState
    @Environment(RuntimeManager.self) var runtimeManager
    @Environment(RecentProjectsStore.self) var recentProjects
    @Environment(DesignTabStore.self) var designStore: DesignTabStore?
    @AppStorage(MokunDefaultsKey.companionEnabled) var companionEnabled = MokunDefaultsKey.Default.companionEnabled
    @AppStorage(MokunDefaultsKey.companionPort) var companionPort = MokunDefaultsKey.Default.companionPort
    @AppStorage(MokunDefaultsKey.companionAllowNetwork) var companionAllowNetwork = MokunDefaultsKey.Default.companionAllowNetwork
    @AppStorage(MokunDefaultsKey.appearanceMode) var appearanceModeRaw: String = MokunDefaultsKey.Default.appearanceMode

    @State var viewModel = SettingsViewModel()
    /// Dismisses the Settings dialog (`ShellModalHost`).
    var onClose: () -> Void = {}
    /// A code workspace's home shows one project pane of its own without the window around it.
    var embeddedPane: CustomizePane?

    var settings: AppSettings? {
        get { viewModel.settings }
        nonmutating set { viewModel.settings = newValue }
    }
    var isLoading: Bool {
        get { viewModel.isLoading }
        nonmutating set { viewModel.isLoading = newValue }
    }
    var isSaving: Bool {
        get { viewModel.isSaving }
        nonmutating set { viewModel.isSaving = newValue }
    }
    var saveRevision: Int {
        get { viewModel.saveRevision }
        nonmutating set { viewModel.saveRevision = newValue }
    }
    var errorMessage: String? {
        get { viewModel.errorMessage }
        nonmutating set { viewModel.errorMessage = newValue }
    }

    // Pane state — owned by SettingsViewModel (AGENTS: Views stay thin).
    var languageServers: [LspServerStatus] {
        get { viewModel.languageServers }
        nonmutating set { viewModel.languageServers = newValue }
    }
    var languageServersLoading: Bool {
        get { viewModel.languageServersLoading }
        nonmutating set { viewModel.languageServersLoading = newValue }
    }
    var languageServerInstalling: String? {
        get { viewModel.languageServerInstalling }
        nonmutating set { viewModel.languageServerInstalling = newValue }
    }
    var languageServerMessage: String? {
        get { viewModel.languageServerMessage }
        nonmutating set { viewModel.languageServerMessage = newValue }
    }
    var hooksJson: String {
        get { viewModel.hooksJson }
        nonmutating set { viewModel.hooksJson = newValue }
    }
    var hooksPath: String {
        get { viewModel.hooksPath }
        nonmutating set { viewModel.hooksPath = newValue }
    }
    var hooksLoading: Bool {
        get { viewModel.hooksLoading }
        nonmutating set { viewModel.hooksLoading = newValue }
    }
    var hooksSaving: Bool {
        get { viewModel.hooksSaving }
        nonmutating set { viewModel.hooksSaving = newValue }
    }
    var hooksMessage: String? {
        get { viewModel.hooksMessage }
        nonmutating set { viewModel.hooksMessage = newValue }
    }
    var newCommandText: String {
        get { viewModel.newCommandText }
        nonmutating set { viewModel.newCommandText = newValue }
    }
    var isResetting: Bool {
        get { viewModel.isResetting }
        nonmutating set { viewModel.isResetting = newValue }
    }

    @AppStorage(MokunDefaultsKey.showTokenCounts) var showTokenCountsCache: Bool = MokunDefaultsKey.Default.showTokenCounts
    @AppStorage(MokunDefaultsKey.companionPetEnabled) var companionPetEnabledCache: Bool = MokunDefaultsKey.Default.companionPetEnabled
    @AppStorage(MokunDefaultsKey.dictationAudioDeviceId) var dictationAudioDeviceId: String = MokunDefaultsKey.Default.dictationAudioDeviceId
    @AppStorage(MokunDefaultsKey.dictationLanguage) var dictationLanguage: String = MokunDefaultsKey.Default.dictationLanguage
    @AppStorage(MokunDefaultsKey.readAloudAudioDeviceId) var readAloudAudioDeviceId: String = MokunDefaultsKey.Default.readAloudAudioDeviceId
    @State var dictationInputDevices: [VoiceService.DictationInputDevice] = []
    @State var dictationLanguages: [VoiceService.DictationLanguage] = []
    @State var speechOutputDevices: [VoiceService.SpeechOutputDevice] = []
    @State var isLoadingVoiceDevices = false
    @State var speechSettings = SpeechSettingsModel()

    /// The page shown: an app category, or a pane of the project group.
    @State var destination: SettingsDestination = .app(.providers)
    /// The segment of a paired page (`SettingsPairs`).
    @State var scope: SettingsScope = .allProjects
    @State var settingsSearch = ""
    @State var showResetConfirm = false
    @State var showBackupReplaceConfirm = false
    @State var pendingSettingsImport: URL?
    @AppStorage(MokunDefaultsKey.chatFontSize) var chatFontSize: Double = MokunDefaultsKey.Default.chatFontSize
    @AppStorage(MokunDefaultsKey.chatToolDensity) var chatToolDensityRaw: String = MokunDefaultsKey.Default.chatToolDensity
    @AppStorage(MokunDefaultsKey.runtimePoolSlots) var runtimePoolSlots: Int = MokunDefaultsKey.Default.runtimePoolSlots
    @State var uiLanguageChoice = UiLanguageChoice.current()

    var filteredCategories: [SettingsCategory] {
        SettingsSearchIndex.categories(matching: settingsSearch)
    }

    var searchHits: [SettingsSearchHit] {
        SettingsSearchIndex.hits(matching: settingsSearch)
    }

    var projectHits: [CustomizeSearchHit] {
        SettingsSearchIndex.customizeHits(
            matching: settingsSearch,
            panes: CustomizePane.panes(for: appState.surfaceMode)
        )
    }

    /// Providers and rows of the Providers pane the query names; each lands on that provider or row.
    var providerHits: [ProviderSearchHit] {
        guard isSearching else { return [] }
        let state = apiService.chromeState
        let rows = ProviderSourceRows.rows(
            connected: state?.connectedProviders ?? [], pending: [], settings: settings,
            catalog: apiService.cachedProviderCatalog, status: state?.providerCatalogStatus ?? []
        )
        return ProviderSearch.hits(matching: settingsSearch, rows: rows)
    }

    var isSearching: Bool {
        !settingsSearch.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
    }

    var body: some View {
        content
        .task {
            await reloadSettings()
            await reloadHooks()
        }
        .onChange(of: apiService.isConnected) { _, connected in
            if connected {
                Task {
                    async let settingsLoad: Void = reloadSettings()
                    async let hooks: Void = reloadHooks()
                    _ = await (settingsLoad, hooks)
                }
            }
        }
        // Providers saves through its own view model; pick its result up
        // before the next edit here.
        .onChange(of: destination) { old, _ in
            if old == .app(.providers) { Task { await reloadSettings() } }
            rememberLanding()
        }
        .onChange(of: scope) { _, _ in rememberLanding() }
        // Another project's panes: its own values, and an edit in flight stays with the project it was made for.
        .onChange(of: apiService.projectScopeRoot) { _, _ in
            viewModel.flushPendingSave(apiService: apiService)
            Task { await reloadSettings() }
        }
        .onChange(of: apiService.currentState?.skillsVersion) { _, _ in
            Task { await reloadSettings() }
        }
        .onChange(of: settings?.showTokenCounts) { _, newValue in
            showTokenCountsCache = newValue ?? true
        }
        .onChange(of: settings?.companionPetEnabled) { _, newValue in
            companionPetEnabledCache = newValue ?? false
        }
        .onChange(of: appState.settingsLanding) { _, landing in
            if let landing { land(on: landing) }
        }
        .onAppear {
            if let landing = appState.settingsLanding { land(on: landing) }
        }
        .onDisappear {
            // Flush a pending debounced save instead of cancelling it —
            // cancelling silently dropped the last <400 ms of edits when the
            // pane closed right after a change.
            viewModel.flushPendingSave(apiService: apiService)
            if embeddedPane == nil { appState.settingsPage = nil }
        }
        .mokunAlert("Reset Settings?", action: .settingsReset, isPresented: $showResetConfirm) {
            Button("Cancel", role: .cancel) {}
            Button("Reset", role: .destructive) {
                Task { await resetToDefaults() }
            }
        } message: {
            Text("Restores preferences to defaults. API keys and provider URLs are kept. Role model overrides are cleared.")
        }
        .mokunAlert("Replace local Mokun data?", action: .backupReplace, isPresented: $showBackupReplaceConfirm) {
            Button("Cancel", role: .cancel) {}
            Button("Replace", role: .destructive) {
                presentBackupImport(mode: "replace")
            }
        } message: {
            Text("Overwrites matching chats and replaces memories. All or nothing: if anything fails, your data stays as it was. Extra local chats are kept. API keys in the Keychain are not changed.")
        }
        .mokunAlert(
            "Import these settings?", action: .settingsImport,
            isPresented: Binding(get: { pendingSettingsImport != nil }, set: { if !$0 { pendingSettingsImport = nil } })
        ) {
            Button("Cancel", role: .cancel) {}
            Button("Import", role: .destructive) {
                if let url = pendingSettingsImport { Task { await runSettingsImport(from: url) } }
            }
        } message: {
            Text("The file replaces your allowed shell commands and every other setting it contains. Your saved API keys are kept.")
        }
        .mokunAlert("Password of this backup", isPresented: $viewModel.backupAskImportPassword) {
            Button("Cancel", role: .cancel) {
                viewModel.backupPendingImport = nil
                viewModel.backupImportPassword = ""
            }
            Button("Import") {
                Task { await viewModel.retryPendingImport(apiService: apiService, appState: appState, afterRestore: { await chatProjects.refresh() }) }
            }
            .disabled(viewModel.backupImportPassword.isEmpty)
        } message: {
            VStack(alignment: .leading, spacing: 10) {
                Text(viewModel.backupImportPasswordWrong
                    ? String(localized: "That password does not open the backup. Check it and import again.")
                    : String(localized: "This backup is password protected. Enter its password, then import again."))
                SecureField("Password of this backup", text: $viewModel.backupImportPassword)
                    .settingsTextFieldChrome()
            }
        }
    }

    var content: some View {
        modeContent
            .toggleStyle(.mokunRow)
            .environment(\.settingsPaneTitle, paneTitle)
    }

    private var paneTitle: String? {
        isSearching ? nil : destination.title
    }

    private func rememberLanding() {
        appState.lastSettingsLanding = SettingsLanding(destination: destination, scope: scope)
        if embeddedPane == nil { appState.settingsPage = destination }
    }

    /// Takes the landing a caller left in `appState` (once).
    func land(on landing: SettingsLanding) {
        settingsSearch = ""
        if case .project(let pane) = landing.destination, !projectGroupPanes.contains(pane) {
            destination = .app(.providers)
            scope = .allProjects
        } else {
            destination = landing.destination
            scope = landing.scope
        }
        appState.settingsLanding = nil
        rememberLanding()
    }

    private var modeContent: some View {
        Group {
            if let settings, let embeddedPane {
                embeddedProjectPane(embeddedPane, settings: settings)
            } else if let settings {
                settingsLayout(settings)
            } else if isLoading {
                MokunSettingsSkeleton()
            } else {
                MokunEmptyState(
                    title: "Settings unavailable",
                    message: "Connect to the Mokun runtime to load preferences.",
                    systemImage: "gear.badge.questionmark"
                )
            }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .controlSize(.large)
        .overlay(alignment: .topTrailing) {
            if embeddedPane == nil { ShellModalCloseButton(action: onClose) }
        }
    }

    func detailCategories(for _: AppSettings) -> [SettingsCategory] {
        if !isSearching, case .app(let category) = destination {
            return [category]
        }
        return filteredCategories.filter { !$0.hasOwnColumn }
    }

    @ViewBuilder
    func settingsSearchResults(proxy: ScrollViewProxy) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            Text(searchHits.count + providerHits.count == 0
                ? String(localized: "No matching settings")
                : String(localized: "\(searchHits.count + providerHits.count) matching settings"))
                .font(MokunType.chrome(MokunType.label, weight: .semibold))
                .foregroundStyle(MokunTheme.inkSecondary)
                .padding(.horizontal, 4)

            ForEach(providerHits) { hit in
                searchResultRow(systemImage: "network", title: hit.title, place: hit.place, subtitle: hit.subtitle) {
                    appState.providersTarget = hit.target
                    destination = .app(.providers)
                    scope = .allProjects
                    settingsSearch = ""
                }
            }

            ForEach(searchHits.prefix(24)) { hit in
                searchResultRow(
                    systemImage: hit.category.systemImage,
                    title: hit.title,
                    place: hit.category.title,
                    subtitle: hit.subtitle
                ) {
                    destination = .app(hit.category)
                    scope = .allProjects
                    withAnimation(MokunMotion.standard) {
                        proxy.scrollTo(hit.category.id, anchor: .top)
                    }
                }
            }
            if searchHits.count > 24 {
                Text("Showing first 24 of \(searchHits.count) matches")
                    .font(MokunType.chrome(MokunType.bodySmall))
                    .foregroundStyle(MokunTheme.inkMuted)
            }

            if !projectHits.isEmpty {
                Text(SettingsProjectGroup.label(projectName: projectName))
                    .font(MokunType.chrome(MokunType.label, weight: .semibold))
                    .foregroundStyle(MokunTheme.inkSecondary)
                    .lineLimit(1)
                    .truncationMode(.middle)
                    .help(SettingsProjectGroup.label(projectName: projectName))
                    .padding(.horizontal, 4)
                    .padding(.top, 16)
                ForEach(projectHits) { hit in
                    searchResultRow(
                        systemImage: hit.pane.systemImage,
                        title: hit.title,
                        place: String(localized: "This project › \(hit.pane.title)", comment: "Settings search result: a project pane"),
                        subtitle: hit.subtitle
                    ) {
                        // A chat project's or code workspace's panes sit on its home, not in this window.
                        if onDesignTab { land(on: hit.landing) } else { appState.presentCustomize(hit.pane) }
                    }
                }
            }
        }
        .padding(.bottom, 8)
    }

    func searchResultRow(
        systemImage: String,
        title: String,
        place: String,
        subtitle: String?,
        action: @escaping () -> Void
    ) -> some View {
        Button(action: action) {
            HStack(spacing: 12) {
                MokunSymbolImage(name: systemImage, pointSize: MokunIconSize.control, weight: .medium)
                    .foregroundStyle(MokunTheme.accent)
                    .frame(width: 20)
                VStack(alignment: .leading, spacing: 2) {
                    Text(title)
                        .font(MokunType.chrome(MokunType.body, weight: .medium))
                        .foregroundStyle(MokunTheme.ink)
                    HStack(spacing: 6) {
                        Text(place)
                            .font(MokunType.chrome(MokunType.bodySmall, weight: .semibold))
                            .foregroundStyle(MokunTheme.accent)
                        if let subtitle, !subtitle.isEmpty {
                            Text("· \(subtitle)")
                                .font(MokunType.chrome(MokunType.bodySmall))
                                .foregroundStyle(MokunTheme.inkMuted)
                                .lineLimit(1)
                        }
                    }
                }
                Spacer(minLength: 0)
                MokunSymbolImage(name: "chevron.right", pointSize: MokunIconSize.tiny, weight: .semibold)
                    .foregroundStyle(MokunTheme.inkMuted)
            }
            .padding(.horizontal, SettingsMetrics.rowInset)
            .padding(.vertical, SettingsMetrics.rowVerticalInset)
            .frame(minHeight: MokunControlSize.row)
            .background(
                RoundedRectangle(cornerRadius: MokunRadius.card, style: .continuous)
                    .fill(MokunTheme.panelBackground)
                    .overlay(
                        RoundedRectangle(cornerRadius: MokunRadius.card, style: .continuous)
                            .stroke(MokunTheme.borderSoft.opacity(MokunOpacity.nearSolid), lineWidth: 1)
                    )
            )
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
    }

    @ViewBuilder
    func categoryContent(_ category: SettingsCategory, settings: AppSettings) -> some View {
        switch category {
        case .providers:
            // Outside search the pane is ProvidersView itself (settingsLayout).
            settingsSection(SettingsCategory.providers.title, subtitle: SettingsCategory.providers.subtitle) {
                deepLinkRow(String(localized: "Open Providers"), systemImage: "network") {
                    settingsSearch = ""
                    destination = .app(.providers)
                }
            }
        case .personalization:
            personalizationSection(settings)
        case .skills, .connectors, .memory, .dataImport:
            // Their lists need a page of their own; search lands on it from its hit row.
            EmptyView()
        case .context:
            contextSection(settings)
        case .appearance:
            appearanceSection(settings)
        case .chats:
            chatsSection(settings)
            OfficePackSettingsSection()
        case .activeTools:
            activeToolsSection(settings)
        case .webSearch:
            webSearchSection(settings)
        case .shell:
            shellPairContent(settings)
        case .voice:
            voiceSection
        case .languageServers:
            languageServersSection
        case .backup:
            backupSection
            ShareSetupSettingsSection()
            projectIndexSection
            backupDangerZone
        case .companion:
            companionSection
        case .privacy:
            SettingsPrivacyPane(
                hasProject: appState.surfaceMode == .code
                    || chatProjects.activeProject.map { !$0.isSharedChatSpace } == true,
                onOpenProjectPane: { appState.presentCustomize($0) },
                onOpenAppManagement: { AppManagementPermissionModel.shared.openSettings() }
            )
        case .keyboard:
            SettingsKeyboardPane()
        case .advanced:
            advancedSection(settings)
        }
    }

    // MARK: - Status Overlay

    @ViewBuilder
    var statusOverlay: some View {
        if let errorMessage {
            VStack(alignment: .leading, spacing: 8) {
                HStack(spacing: 8) {
                    MokunSymbolImage(name: "exclamationmark.triangle.fill", pointSize: MokunIconSize.control, weight: .medium)
                        .foregroundStyle(MokunTheme.danger)
                    Text(errorMessage)
                        .font(MokunType.chrome(MokunType.body))
                        .foregroundStyle(MokunTheme.danger)
                        .lineLimit(3)
                    Spacer()
                }
                HStack(spacing: 8) {
                    Button("Retry") { saveSettings() }
                        .font(MokunType.chrome(MokunType.body, weight: .semibold))
                        .foregroundStyle(MokunTheme.accent)
                    Button("Dismiss") { self.errorMessage = nil }
                        .font(MokunType.chrome(MokunType.body))
                        .foregroundStyle(MokunTheme.inkSecondary)
                }
            }
            .padding(12)
            .frame(width: 360)
            .background(MokunTheme.panelBackground, in: RoundedRectangle(cornerRadius: MokunRadius.row, style: .continuous))
            .overlay(RoundedRectangle(cornerRadius: MokunRadius.row, style: .continuous).stroke(MokunTheme.danger.opacity(MokunOpacity.tintStrong), lineWidth: 1))
            .padding(16)
        } else if isSaving {
            HStack(spacing: 6) {
                MokunSpinner(tint: MokunTheme.accent)
                Text("Saving…")
                    .font(MokunType.chrome(MokunType.body))
                    .foregroundStyle(MokunTheme.inkSecondary)
            }
            .padding(.horizontal, 10)
            .padding(.vertical, 6)
            .background(MokunTheme.panelBackground, in: Capsule())
            .overlay(Capsule().stroke(MokunTheme.borderSoft.opacity(MokunOpacity.nearSolid), lineWidth: 1))
            .padding(16)
        }
    }

    // MARK: - Data

    @MainActor
    func reloadSettings() async {
        // ViewModel owns the IPC + revision guard; View only applies theme normalization.
        await viewModel.reload(apiService: apiService) { value in
            applyLoadedSettings(value)
        }
    }

    @MainActor
    func applyLoadedSettings(_ value: AppSettings) {
        var normalized = value
        if MokunAppearanceMode(rawValue: value.themeId) == nil {
            // Legacy TUI palette ids → Swift appearance modes.
            switch value.themeId {
            case "rosepinedawn", "kawaii", "pastel", "bubblegum":
                normalized.themeId = MokunAppearanceMode.light.rawValue
            case "rosepine", "dark", "catppuccin", "dracula", "nord":
                normalized.themeId = MokunAppearanceMode.dark.rawValue
            default:
                normalized.themeId = MokunAppearanceMode.system.rawValue
            }
        }
        settings = normalized
        appearanceModeRaw = normalized.themeId
        showTokenCountsCache = normalized.showTokenCounts
        companionPetEnabledCache = normalized.companionPetEnabled
    }

    @MainActor
    func reloadVoiceDevices() async {
        isLoadingVoiceDevices = true
        defer { isLoadingVoiceDevices = false }
        async let inputs = VoiceService.loadAvailableDictationInputDevices()
        async let languages = VoiceService.loadAvailableDictationLanguages()
        async let outputs = VoiceService.loadAvailableSpeechOutputDevices()
        let (inputDevices, availableLanguages, outputDevices) = await (inputs, languages, outputs)
        dictationInputDevices = inputDevices
        dictationLanguages = availableLanguages
        speechOutputDevices = outputDevices
        if dictationAudioDeviceId != VoiceService.dictationAudioDeviceAuto,
           dictationAudioDeviceId != VoiceService.dictationAudioDeviceSystemDefault,
           !inputDevices.contains(where: { $0.id == dictationAudioDeviceId }) {
            dictationAudioDeviceId = VoiceService.dictationAudioDeviceAuto
        }
        if dictationLanguage != VoiceService.dictationLanguageAuto,
           !availableLanguages.contains(where: { $0.id == dictationLanguage }) {
            dictationLanguage = VoiceService.dictationLanguageAuto
        }
        if readAloudAudioDeviceId != VoiceService.readAloudAudioDeviceAuto,
           readAloudAudioDeviceId != VoiceService.readAloudAudioDeviceSystemDefault,
           !outputDevices.contains(where: { $0.id == readAloudAudioDeviceId }) {
            readAloudAudioDeviceId = VoiceService.readAloudAudioDeviceAuto
        }
    }

    func saveSettings() {
        viewModel.save(apiService: apiService)
    }

    /// The `!` in `SettingsViewModel.binding` holds because every caller sits inside `if let settings`.
    func binding<T>(_ keyPath: WritableKeyPath<AppSettings, T>) -> Binding<T> {
        viewModel.binding(keyPath, apiService: apiService)
    }

    /// Change several fields as one edit (one save, one rebase).
    func updateSettings(_ mutate: (inout AppSettings) -> Void) {
        viewModel.edit(apiService: apiService, mutate)
    }

    /// Bind string fields owned by `SettingsViewModel` (hooks JSON, shell allowlist input).
    func syncField(_ keyPath: ReferenceWritableKeyPath<SettingsViewModel, String>) -> Binding<String> {
        Binding(
            get: { viewModel[keyPath: keyPath] },
            set: { viewModel[keyPath: keyPath] = $0 }
        )
    }

    var appearanceBinding: Binding<MokunAppearanceMode> {
        Binding(
            get: { MokunAppearanceMode(rawValue: appearanceModeRaw) ?? .system },
            set: { newMode in
                appearanceModeRaw = newMode.rawValue
                guard var current = viewModel.editableSettings(latestSaved: apiService.cachedSettings(forProjectRoot: apiService.projectScopeRoot)) else { return }
                current.themeId = newMode.rawValue
                settings = current
                saveSettings()
            }
        )
    }
}
