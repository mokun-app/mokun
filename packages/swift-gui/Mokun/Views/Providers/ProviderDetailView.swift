// Views/Providers/ProviderDetailView.swift
// The right side of Settings › Providers for one provider: header with its state in words, the Connection form,
// the Models group. Check again and Remove sit beside the state line.

import SwiftUI

struct ProviderDetailView: View {
    let vm: ProvidersViewModel
    let def: ProviderDef
    let row: ProviderSourceRow?
    let description: String
    let choices: [WireModelChoice]
    let onRemove: () -> Void

    @Environment(MokunAPIService.self) private var apiService

    private var credential: ConnectedProviderRow.Credential { row?.credential ?? .notRequired }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: SettingsMetrics.sectionSpacing) {
                header
                if let unreachable = row?.catalog, unreachable.state == .unreachable { unreachableBanner(unreachable) }
                ProviderConnectionSection(vm: vm, def: def, credential: credential)
                ProviderModelsSection(vm: vm, def: def, credential: credential, choices: choices)
            }
            .frame(maxWidth: SettingsMetrics.pageMaxWidth, alignment: .leading)
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(.horizontal, ShellModalMetrics.contentInset)
            .padding(.top, 8)
            .padding(.bottom, 40)
        }
        .accessibilityElement(children: .contain)
    }

    // MARK: - Header

    private var header: some View {
        let status = ProviderStatusText.header(row, listed: vm.availableModels.count, isChecking: vm.isTesting)
        return VStack(alignment: .leading, spacing: 10) {
            HStack(alignment: .center, spacing: 12) {
                ProviderIconView(icon: def.icon, size: MokunIconSize.large, isActive: true, monoTint: MokunTheme.ink)
                    .frame(width: MokunTileSize.xl, height: MokunTileSize.xl)
                    .background(MokunTheme.panelMuted, in: RoundedRectangle(cornerRadius: MokunRadius.tile, style: .continuous))
                    .accessibilityHidden(true)
                VStack(alignment: .leading, spacing: 2) {
                    Text(def.name).mokunText(.heading).foregroundStyle(MokunTheme.ink).accessibilityAddTraits(.isHeader)
                    Text(description).font(MokunType.chrome(MokunType.bodySmall)).foregroundStyle(MokunTheme.inkSecondary)
                }
                Spacer(minLength: 8)
                if row?.isLive == true {
                    MokunChip(tone: .accent, size: .compact) { Text("Serves this chat") }
                }
            }
            ViewThatFits(in: .horizontal) {
                HStack(spacing: 10) {
                    statusLine(status).lineLimit(1)
                    Spacer(minLength: 8)
                    actions
                }
                VStack(alignment: .leading, spacing: 8) {
                    statusLine(status)
                    actions
                }
            }
        }
    }

    private func statusLine(_ status: ProviderStatusLine) -> some View {
        HStack(spacing: 10) {
            if status.tone.isProblem {
                MokunStatusDot(kind: status.tone == .danger ? .failed : .warning, tint: status.tone.color)
            }
            Text(status.text)
                .font(MokunType.chrome(MokunType.body, weight: .medium))
                .foregroundStyle(status.tone == .neutral ? MokunTheme.inkSecondary : status.tone.color)
                .accessibilityAddTraits(.updatesFrequently)
        }
    }

    private var actions: some View {
        HStack(spacing: 8) {
            if vm.isTesting {
                MokunSpinner()
            } else {
                Button("Check again") { vm.testConnection(apiService: apiService) }
                    .buttonStyle(MokunSecondaryButtonStyle(size: .compact))
                    .disabled(!canCheck)
            }
            Button(role: .destructive, action: onRemove) {
                Text("Remove…").foregroundStyle(MokunTheme.danger)
            }
            .buttonStyle(MokunSecondaryButtonStyle(size: .compact))
            .disabled(vm.isRemoving)
            .accessibilityLabel(Text("Remove \(def.name)"))
        }
    }

    private var canCheck: Bool { !def.usesChatgptPlanSignIn || vm.chatgptPlan.canFetchModels }

    private func unreachableBanner(_ status: ProviderCatalogStatusRow) -> some View {
        MokunNoticeCard(tone: .danger, title: unreachableTitle) {
            VStack(alignment: .leading, spacing: 4) {
                if let error = status.lastError, !error.isEmpty {
                    Text(error)
                        .font(MokunType.mono(MokunType.monoCaption))
                        .foregroundStyle(MokunTheme.ink)
                        .textSelection(.enabled)
                        .lineLimit(3)
                }
                MokunNoticeText(String(localized: "Is the server running? The model list below is from \(listAge(status)) and still usable once it answers."))
            }
        }
    }

    private var unreachableTitle: String {
        let host = URL(string: vm.bindingBaseUrl().isEmpty ? def.defaultBaseUrl : vm.bindingBaseUrl())
            .flatMap { url in url.host.map { host in url.port.map { "\(host):\($0)" } ?? host } }
        return host.map { String(localized: "No answer from \($0)") } ?? String(localized: "No answer from the server")
    }

    private func listAge(_ status: ProviderCatalogStatusRow) -> String {
        guard let fetched = status.catalogFetchedDate else { return String(localized: "earlier", comment: "Completes 'The model list below is from …' when the time of the list is unknown") }
        let formatter = RelativeDateTimeFormatter()
        formatter.unitsStyle = .full
        return formatter.localizedString(for: min(fetched, Date()), relativeTo: Date())
    }
}
