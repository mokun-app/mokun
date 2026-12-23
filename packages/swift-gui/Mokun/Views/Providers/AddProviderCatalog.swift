// Views/Providers/AddProviderCatalog.swift
// What can be connected, in the order a person reaches for it: a server found on this Mac, a plan to sign in with,
// a custom endpoint, a provider with an API key. The Add-provider sheet lists all of it; the empty Providers pane
// is the same catalog with a few key providers and a way to the rest.

import SwiftUI

struct AddProviderCatalog: View {
    let vm: ProvidersViewModel
    let catalog: [ProviderInfo]
    let connectedIds: Set<String>
    let query: String
    /// The empty pane lists a few key providers and a button for the rest; the sheet lists them all.
    var keyLimit: Int?
    let onMore: () -> Void
    let onDone: () -> Void

    @Environment(MokunAPIService.self) private var apiService
    @State private var servers = OnboardingLocalServersModel()

    private func matches(_ name: String) -> Bool {
        query.isEmpty || name.localizedCaseInsensitiveContains(query)
    }

    private var foundServers: [DiscoveredLocalServer] {
        OnboardingFeatured.local(servers.servers).filter { $0.status != .notRunning && matches($0.name) }
    }

    private var plans: [ProviderInfo] { catalog.filter { $0.usesChatgptPlanSignIn && matches($0.name) } }

    private var keyed: [ProviderInfo] {
        catalog.filter { !$0.isLocal && !$0.usesChatgptPlanSignIn && !$0.id.hasPrefix("custom") && matches($0.name) }
    }

    private var shownKeyed: [ProviderInfo] {
        guard let keyLimit else { return keyed }
        let featured = ["openrouter", "anthropic", "openai", "gemini"].compactMap { id in keyed.first { $0.id == id } }
        return Array((featured.isEmpty ? keyed : featured).prefix(keyLimit))
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 24) {
            // The sheet lies over the pane, which says its own failures.
            if let message = servers.errorMessage ?? (keyLimit == nil ? nil : vm.errorMessage) {
                MokunNoticeCard(tone: .danger) { MokunNoticeText(message) }
            }
            if !foundServers.isEmpty { section(String(localized: "Found on this Mac")) { foundRows } }
            if !plans.isEmpty { section(String(localized: "Sign in with a plan")) { planRows } }
            if matches(String(localized: "Custom endpoint")) { section(String(localized: "Any OpenAI-compatible server")) { customRow } }
            if !shownKeyed.isEmpty { section(String(localized: "With an API key")) { keyGrid } }
            if keyLimit != nil, keyed.count > shownKeyed.count {
                Button(String(localized: "All \(keyed.count) providers with an API key…"), action: onMore)
                    .buttonStyle(.mokunFocusablePlain(cornerRadius: MokunRadius.segment))
                    .font(MokunType.chrome(MokunType.label, weight: .medium))
                    .foregroundStyle(MokunTheme.accent)
            }
            if foundServers.isEmpty, plans.isEmpty, shownKeyed.isEmpty, !matches(String(localized: "Custom endpoint")) {
                MokunEmptyState(compact: "No provider matches your search.")
            }
        }
        .task { await servers.watch(apiService: apiService) }
    }

    private func section<Content: View>(_ title: String, @ViewBuilder content: () -> Content) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            Text(title).mokunTier(.section).accessibilityAddTraits(.isHeader)
            content()
        }
    }

    // MARK: - Found on this Mac

    private var foundRows: some View {
        SettingsCard {
            ForEach(foundServers) { server in
                let state = LocalServerRowState(server)
                let connected = server.configuredProviderId.map(connectedIds.contains) ?? false
                catalogRow(
                    icon: ProviderIcon.resolve(providerId: server.builtInProviderId ?? ""), name: server.name, detail: serverDetail(server, state)
                ) {
                    if connected {
                        Text("Connected").font(MokunType.chrome(MokunType.label)).foregroundStyle(MokunTheme.inkSecondary)
                    } else if state.canBeUsed {
                        Button("Connect") { connect(server) }
                            .buttonStyle(MokunSecondaryButtonStyle(size: .compact))
                            .disabled(servers.busyId != nil)
                    }
                }
            }
        }
    }

    private func serverDetail(_ server: DiscoveredLocalServer, _ state: LocalServerRowState) -> String {
        guard case .running(let count, _, _) = state else { return String(localized: "Running, no model loaded") }
        guard let port = URL(string: server.baseUrl)?.port else { return ProviderStatusText.modelCount(count) }
        return String(localized: "Answers on port \(port) · \(ProviderStatusText.modelCount(count))")
    }

    private func connect(_ server: DiscoveredLocalServer) {
        Task {
            await servers.use(server, providers: vm, apiService: apiService, makeLive: vm.liveProviderId.isEmpty)
            if servers.errorMessage == nil { onDone() }
        }
    }

    // MARK: - Plan, custom, keys

    private var planRows: some View {
        SettingsCard {
            ForEach(plans) { info in
                catalogRow(icon: ProviderIcon.resolve(providerId: info.id), name: info.name, detail: nil) {
                    if connectedIds.contains(info.id) {
                        Text("Connected").font(MokunType.chrome(MokunType.label)).foregroundStyle(MokunTheme.inkSecondary)
                    } else {
                        Button("Sign in…") { pick(info.id) }.buttonStyle(MokunSecondaryButtonStyle(size: .compact))
                    }
                }
            }
        }
    }

    private var customRow: some View {
        SettingsCard {
            catalogRow(icon: .system("plus"), name: String(localized: "Custom endpoint"), detail: nil) {
                Button("Add…") {
                    vm.addCustomSlot(apiService: apiService)
                    vm.pendingProviderIds.append(vm.editingProviderId)
                    onDone()
                }
                .buttonStyle(MokunSecondaryButtonStyle(size: .compact))
            }
        }
    }

    private var keyGrid: some View {
        LazyVGrid(columns: [GridItem(.adaptive(minimum: 150), spacing: 8, alignment: .leading)], alignment: .leading, spacing: 8) {
            ForEach(shownKeyed) { info in
                let done = connectedIds.contains(info.id)
                Button { pick(info.id) } label: {
                    HStack(spacing: 8) {
                        ProviderIconView(icon: ProviderIcon.resolve(providerId: info.id), size: MokunIconSize.control, isActive: true, monoTint: MokunTheme.ink)
                            .frame(width: MokunIconSize.title).accessibilityHidden(true)
                        Text(info.name).font(MokunType.chrome(MokunType.body)).foregroundStyle(MokunTheme.ink).lineLimit(1)
                        Spacer(minLength: 0)
                        if done {
                            MokunSymbolImage(name: "checkmark", pointSize: MokunIconSize.caption, weight: .semibold)
                                .foregroundStyle(MokunTheme.inkMuted)
                                .accessibilityHidden(true)
                        }
                    }
                    .padding(.horizontal, 10)
                    .frame(maxWidth: .infinity, minHeight: MokunControlSize.regularIcon, alignment: .leading)
                    .background(MokunTheme.panelMuted.opacity(MokunOpacity.dimmed), in: RoundedRectangle(cornerRadius: MokunRadius.control, style: .continuous))
                    .contentShape(RoundedRectangle(cornerRadius: MokunRadius.control, style: .continuous))
                }
                .buttonStyle(.mokunFocusablePlain(cornerRadius: MokunRadius.control))
                .accessibilityLabel(Text(verbatim: info.name))
                .accessibilityValue(done ? Text("Connected") : Text(verbatim: ""))
            }
        }
    }

    private func pick(_ id: String) {
        vm.startProvider(id)
        onDone()
    }

    private func catalogRow<Trailing: View>(icon: ProviderIcon, name: String, detail: String?, @ViewBuilder trailing: () -> Trailing) -> some View {
        HStack(spacing: 10) {
            ProviderIconView(icon: icon, size: MokunIconSize.title, isActive: true, monoTint: MokunTheme.ink)
                .frame(width: MokunIconSize.large).accessibilityHidden(true)
            VStack(alignment: .leading, spacing: 1) {
                Text(name).font(MokunType.chrome(MokunType.body, weight: .medium)).foregroundStyle(MokunTheme.ink)
                if let detail {
                    Text(detail).font(MokunType.chrome(MokunType.caption)).foregroundStyle(MokunTheme.inkMuted)
                }
            }
            Spacer(minLength: 8)
            trailing()
        }
        .frame(minHeight: MokunControlSize.compactIcon)
    }
}
