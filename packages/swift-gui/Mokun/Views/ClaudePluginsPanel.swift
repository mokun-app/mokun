import SwiftUI

/// Skills → Plugins: what is installed, what the marketplaces offer, and one field that searches them or takes
/// a GitHub address. Everything opens in a sheet first; nothing is installed from a row.
struct ClaudePluginsPanel: View {
    @Environment(MokunAPIService.self) private var api
    @Environment(MokunAppState.self) private var appState
    @State private var model: ClaudePluginsViewModel

    init(model: ClaudePluginsViewModel = ClaudePluginsViewModel()) {
        _model = State(initialValue: model)
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 20) {
            HStack(spacing: 10) {
                SettingsSearchField(prompt: String(localized: "Search plugins or paste a GitHub address"), text: $model.query) {
                    if model.isWorking { MokunSpinner(size: .mini) }
                }
                .onSubmit { if let address = model.address { model.open(address, api: api) } }
                ClaudeMarketplaceMenu(model: model)
            }
            if let failure = model.failure, model.opened == nil, !model.isAddingMarketplace {
                Text(failure)
                    .font(MokunType.chrome(MokunType.bodySmall))
                    .foregroundStyle(MokunTheme.danger)
                    .fixedSize(horizontal: false, vertical: true)
            }
            if !model.isSearching, !model.installed.isEmpty || !model.claudeCode.isEmpty { installedSection }
            if model.hasLoaded { offers }
        }
        .task { model.load(api) }
        .onDisappear { model.cancelPendingWork() }
        .mokunSheet(item: $model.opened, onDismiss: model.clearFailure) { opened in
            ClaudePluginSheet(opened: opened, model: model)
        }
        .mokunSheet(isPresented: $model.isAddingMarketplace, onDismiss: model.clearFailure) {
            ClaudeMarketplaceAddSheet(model: model)
        }
    }

    private var installedSection: some View {
        VStack(alignment: .leading, spacing: 10) {
            Text("Installed").mokunSectionTitle()
            ClaudePluginRows {
                ForEach(model.installed) { plugin in
                    installedRow(plugin)
                    if plugin != model.installed.last || !model.claudeCode.isEmpty { MokunDivider(strength: .section) }
                }
                ForEach(model.claudeCode, id: \.self) { plugin in
                    ClaudePluginRow(
                        title: plugin.name,
                        detail: Self.line(plugin.version, String(localized: "installed in Claude Code"))
                    ) { EmptyView() }
                    if plugin != model.claudeCode.last { MokunDivider(strength: .section) }
                }
            }
        }
    }

    private func installedRow(_ plugin: MokunPlugin) -> some View {
        ClaudePluginRow(
            title: plugin.name,
            detail: plugin.active
                ? Self.line(plugin.version, plugin.source.place)
                : String(localized: "Claude Code's copy of this plugin is used instead")
        ) {
            if let update = model.updates[plugin.name] {
                let isOpening = model.opening == plugin.source.request
                Button(update.version.map { String(localized: "Update to \($0)") } ?? String(localized: "Update")) {
                    model.open(plugin.source.request, api: api)
                }
                .buttonStyle(MokunPrimaryButtonStyle(size: .compact))
                .disabled(isOpening)
            } else if plugin.hooksWait {
                Button("Allow hooks") { model.setHooks(plugin, allowed: true, api: api) }
                    .buttonStyle(MokunSecondaryButtonStyle(size: .compact))
                    .help("Allow its hooks in every project")
                    .disabled(model.isWorking)
            }
            MokunToolbarMenu(help: "Actions for \(plugin.name)") {
                if plugin.hasHooks, plugin.hooksAllowed == true {
                    Section {
                        Button("Stop its hooks") { model.setHooks(plugin, allowed: false, api: api) }
                    }
                }
                Button("Uninstall", role: .destructive) { model.uninstall(plugin, api: api, appState: appState) }
            }
            .disabled(model.isWorking)
        }
    }

    @ViewBuilder private var offers: some View {
        let rows = model.rows
        VStack(alignment: .leading, spacing: 10) {
            HStack(spacing: 10) {
                Text(heading).mokunSectionTitle()
                Spacer(minLength: 8)
                if model.canKeepChoice, let choice = model.choice {
                    Button("Keep as marketplace") { model.addMarketplace(url: choice.url, api: api) }
                        .buttonStyle(MokunSecondaryButtonStyle(size: .compact))
                        .disabled(model.isWorking)
                }
            }
            if let address = model.address {
                ClaudePluginRows {
                    ClaudePluginRow(title: address.url, detail: nil) { viewButton(address) }
                }
            } else if rows.isEmpty {
                noOffers
            } else {
                Text("Plugins come from third parties. Mokun has not checked them, so look at one before you install it.")
                    .font(MokunType.chrome(MokunType.bodySmall))
                    .foregroundStyle(MokunTheme.inkMuted)
                    .fixedSize(horizontal: false, vertical: true)
                ClaudePluginRows {
                    ForEach(rows) { row in
                        offerRow(row)
                        if row.id != rows.last?.id { MokunDivider(strength: .section) }
                    }
                }
            }
        }
    }

    private var heading: String {
        if let choice = model.choice { return String(localized: "\(choice.plugins.count) plugins at \(choice.repo)") }
        return model.isSearching ? String(localized: "Results") : String(localized: "Discover")
    }

    @ViewBuilder private var noOffers: some View {
        if model.isSearching {
            Text("No plugin matches. Paste a GitHub address to install from there.")
                .font(MokunType.chrome(MokunType.body))
                .foregroundStyle(MokunTheme.inkMuted)
        } else if model.isLooking {
            MokunSpinner()
        } else {
            MokunEmptyState(
                systemImage: "puzzlepiece.extension",
                title: "No marketplace yet",
                text: "A marketplace is a list of plugins on GitHub."
            )
            Button("Add marketplace…") { model.isAddingMarketplace = true }
                .buttonStyle(MokunSecondaryButtonStyle(size: .medium))
                .frame(maxWidth: .infinity)
        }
    }

    private func offerRow(_ row: ClaudePluginsViewModel.OfferRow) -> some View {
        ClaudePluginRow(
            title: row.offer.title,
            tag: Self.line(row.offer.category, row.marketplace),
            detail: row.offer.description
        ) {
            if row.isInstalled {
                state(String(localized: "Installed"))
            } else if let request = row.request {
                viewButton(request)
            } else {
                state(String(localized: "Only in Claude Code"))
            }
        }
    }

    private func viewButton(_ request: ClaudePluginRequest) -> some View {
        Button("View") { model.open(request, api: api) }
            .buttonStyle(MokunSecondaryButtonStyle(size: .compact))
            .opacity(model.opening == request ? 0 : 1)
            .overlay { if model.opening == request { MokunSpinner(size: .mini) } }
            .disabled(model.opening != nil)
    }

    private func state(_ text: String) -> some View {
        Text(text).font(MokunType.chrome(MokunType.bodySmall)).foregroundStyle(MokunTheme.inkMuted)
    }

    /// What there is of both, with a dot between.
    static func line(_ first: String?, _ second: String?) -> String {
        [first, second].compactMap { $0 }.joined(separator: " · ")
    }
}

/// The card around a list of plugins; its rows are built as they scroll in.
private struct ClaudePluginRows<Content: View>: View {
    @ViewBuilder let content: () -> Content

    var body: some View {
        let shape = RoundedRectangle(cornerRadius: MokunRadius.card, style: .continuous)
        LazyVStack(spacing: 0, content: content)
            .background(shape.fill(MokunTheme.panelBackground))
            .overlay(shape.stroke(MokunTheme.borderSoft.opacity(MokunOpacity.nearSolid), lineWidth: 1))
    }
}

private struct ClaudePluginRow<Trailing: View>: View {
    let title: String
    var tag = ""
    let detail: String?
    @ViewBuilder let trailing: () -> Trailing

    var body: some View {
        HStack(spacing: 12) {
            MokunIconTile(systemImage: "puzzlepiece.extension")
            VStack(alignment: .leading, spacing: 2) {
                HStack(alignment: .firstTextBaseline, spacing: 6) {
                    Text(title)
                        .font(MokunType.chrome(MokunType.body, weight: .semibold))
                        .foregroundStyle(MokunTheme.ink)
                        .truncationMode(.middle)
                    if !tag.isEmpty {
                        Text(tag)
                            .font(MokunType.chrome(MokunType.bodySmall))
                            .foregroundStyle(MokunTheme.inkMuted)
                    }
                }
                .lineLimit(1)
                if let detail, !detail.isEmpty {
                    Text(detail)
                        .font(MokunType.chrome(MokunType.bodySmall))
                        .foregroundStyle(MokunTheme.inkSecondary)
                        .lineLimit(1)
                        .help(detail)
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            trailing()
        }
        .padding(.horizontal, 14)
        .padding(.vertical, 12)
        .accessibilityElement(children: .contain)
    }
}
