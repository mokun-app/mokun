import SwiftUI

/// Which marketplace the plugin page shows, and the ways to add one and to look for news.
struct ClaudeMarketplaceMenu: View {
    @Environment(MokunAPIService.self) private var api
    @Environment(MokunAppState.self) private var appState
    @Bindable var model: ClaudePluginsViewModel
    @State private var isHovered = false

    private var title: String { model.marketplace ?? String(localized: "All marketplaces") }

    var body: some View {
        MokunMenuButton {
            if !model.marketplaces.isEmpty {
                Section {
                    Toggle("All marketplaces", isOn: shows(nil))
                    ForEach(model.marketplaces) { marketplace in
                        Toggle(isOn: shows(marketplace.name)) {
                            VStack(alignment: .leading, spacing: 1) {
                                Text(marketplace.name)
                                Text(Self.detail(marketplace))
                                    .font(MokunType.chrome(MokunType.bodySmall))
                                    .opacity(MokunOpacity.strong)
                            }
                            .padding(.vertical, 4)
                        }
                    }
                }
            }
            Button { model.isAddingMarketplace = true } label: { Label("Add marketplace…", systemImage: "plus") }
            Button { model.refresh(api, appState: appState) } label: {
                Label("Look for new plugins", systemImage: "arrow.clockwise")
            }
            .disabled(model.isWorking)
            if let own = model.ownMarketplace {
                Button(role: .destructive) { model.removeMarketplace(own.name, api: api) } label: {
                    Label("Remove \(own.name)", systemImage: "trash")
                }
            }
        } label: {
            SettingsPickerFieldLabel(text: title, maxLabelWidth: 200, isHovered: isHovered)
        }
        .fixedSize()
        .onHover { isHovered = $0 }
        .accessibilityLabel("Marketplace")
        .accessibilityValue(title)
    }

    private func shows(_ name: String?) -> Binding<Bool> {
        Binding(get: { model.marketplace == name }, set: { _ in model.marketplace = name })
    }

    static func detail(_ marketplace: ClaudeMarketplace) -> String {
        ClaudePluginsPanel.line(
            String(localized: "\(marketplace.plugins.count) plugins"),
            marketplace.isOwn ? marketplace.repo : String(localized: "from Claude Code")
        )
    }
}

struct ClaudeMarketplaceAddSheet: View {
    @Environment(MokunAPIService.self) private var api
    @Bindable var model: ClaudePluginsViewModel
    @State private var address = ""
    @FocusState private var isFocused: Bool

    private var trimmed: String { address.trimmingCharacters(in: .whitespacesAndNewlines) }

    var body: some View {
        VStack(alignment: .leading, spacing: 16) {
            VStack(alignment: .leading, spacing: 4) {
                Text("Add marketplace").mokunSectionTitle()
                Text("A list of plugins on GitHub. Nothing is installed until you choose it.")
                    .font(MokunType.chrome(MokunType.body))
                    .foregroundStyle(MokunTheme.inkSecondary)
                    .fixedSize(horizontal: false, vertical: true)
            }
            TextField("GitHub address", text: $address, prompt: Text(verbatim: "owner/repository"))
                .textFieldStyle(.plain)
                .settingsTextFieldChrome()
                .focused($isFocused)
                .mokunFocusOnAppear { isFocused = true }
                .onSubmit(add)
            if !model.suggested.isEmpty {
                SettingsCard {
                    ForEach(model.suggested, id: \.self) { offer in
                        SettingsRow(title: offer.name, detail: String(localized: "By \(offer.owner)")) {
                            Button("Add") { model.addMarketplace(url: offer.url, api: api) }
                                .buttonStyle(MokunSecondaryButtonStyle(size: .compact))
                                .disabled(model.isWorking)
                        }
                    }
                }
            }
            if let failure = model.failure { ClaudePluginFailure(text: failure) }
            HStack(spacing: 10) {
                if model.isWorking { MokunSpinner() }
                Spacer()
                Button("Cancel") { model.isAddingMarketplace = false }
                    .buttonStyle(MokunSecondaryButtonStyle())
                    .keyboardShortcut(.cancelAction)
                Button("Add", action: add)
                    .buttonStyle(MokunPrimaryButtonStyle())
                    .keyboardShortcut(.defaultAction)
                    .disabled(trimmed.isEmpty || model.isWorking)
            }
            .mokunActionRow()
        }
        .padding(24)
        .frame(width: 520)
        .shellSheetBackground()
    }

    private func add() {
        guard !trimmed.isEmpty, !model.isWorking else { return }
        model.addMarketplace(url: trimmed, api: api)
    }
}

struct ClaudePluginFailure: View {
    let text: String

    var body: some View {
        Text(text)
            .font(MokunType.chrome(MokunType.bodySmall))
            .foregroundStyle(MokunTheme.danger)
            .fixedSize(horizontal: false, vertical: true)
            .frame(maxWidth: .infinity, alignment: .leading)
    }
}
