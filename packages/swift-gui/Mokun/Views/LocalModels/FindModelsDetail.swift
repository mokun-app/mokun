// Views/LocalModels/FindModelsDetail.swift
// The right side of "Find models": the selected model with its maker and facts, its versions and the one button.

import SwiftUI

struct FindModelsDetail: View {
    let model: FindModelsViewModel
    let local: LocalModelsViewModel
    let onDownload: (_ repo: String, _ version: String) -> Void

    @Environment(MokunAPIService.self) private var apiService

    var body: some View {
        if let result = model.selected {
            VStack(spacing: 0) {
                ScrollView {
                    VStack(alignment: .leading, spacing: 16) {
                        header(result)
                        about(result)
                        FindModelsVersions(model: model, local: local)
                        usage
                    }
                    .padding(.horizontal, 24)
                    .padding(.vertical, 20)
                }
                MokunDivider(strength: .section)
                footer
            }
        } else {
            Color.clear
        }
    }

    // MARK: - Header

    private func header(_ result: LocalSearchResult) -> some View {
        HStack(alignment: .top, spacing: 12) {
            ModelMakerLogo(maker: result.maker, model: result.name, makers: local.makers, size: 44)
            VStack(alignment: .leading, spacing: 2) {
                Text(result.name).mokunText(.panelTitle).foregroundStyle(MokunTheme.ink).accessibilityAddTraits(.isHeader)
                origin(result)
            }
            Spacer(minLength: 8)
            if let repo = model.repo, let url = URL(string: "https://huggingface.co/\(repo)") {
                Link(destination: url) {
                    HStack(spacing: 4) {
                        Text("Model card", comment: "Link to a model's page on Hugging Face")
                        MokunSymbolImage(name: "arrow.up.right", pointSize: MokunIconSize.chevron, weight: .semibold)
                    }
                    .font(MokunType.chrome(MokunType.bodySmall, weight: .semibold))
                    .foregroundStyle(MokunTheme.accent)
                    .fixedSize()
                }
                .padding(.top, 6)
            }
        }
    }

    /// Who made it, and who packed the files where that is somebody else or there is a choice.
    private func origin(_ result: LocalSearchResult) -> some View {
        HStack(spacing: 4) {
            if !result.maker.isEmpty { Text(verbatim: local.makers.name(result.maker)) }
            if let packing = model.packing, result.packings.count > 1 || packing.packer != result.maker {
                if !result.maker.isEmpty { Text(verbatim: "·") }
                let label = Text("Packed by \(packing.packer)", comment: "Model on Hugging Face: who made the downloadable files")
                if result.packings.count > 1 {
                    MokunMenuButton { packings(result) } label: {
                        HStack(spacing: 4) {
                            label
                            MokunSymbolImage(name: "chevron.down", pointSize: MokunIconSize.tiny, weight: .semibold)
                        }
                    }
                } else {
                    label
                }
            }
        }
        .font(MokunType.chrome(MokunType.bodySmall))
        .foregroundStyle(MokunTheme.inkSecondary)
        .lineLimit(1)
    }

    private func packings(_ result: LocalSearchResult) -> some View {
        ForEach(result.packings) { packing in
            Toggle(isOn: Binding(get: { packing.repo == model.repo }, set: { _ in model.take(from: packing.repo, apiService) })) {
                Text(verbatim: "\(packing.packer) · \(LocalModelText.downloads(packing.downloads))")
            }
        }
    }

    @ViewBuilder private func about(_ result: LocalSearchResult) -> some View {
        if let description = result.description {
            Text(description)
                .font(MokunType.chrome(MokunType.body))
                .foregroundStyle(MokunTheme.inkSecondary)
                .fixedSize(horizontal: false, vertical: true)
        }
        let abilities = LocalModelAbility.of(result)
        if !abilities.isEmpty {
            HStack(spacing: 6) {
                ForEach(abilities) { ability in
                    MokunChip(systemImage: ability.symbol) { Text(ability.title) }
                }
            }
        }
        FindModelsFacts(facts: LocalModelText.facts(result))
    }

    @ViewBuilder private var usage: some View {
        if let packing = model.packing {
            Text(LocalModelText.usage(packing))
                .font(MokunType.chrome(MokunType.caption))
                .foregroundStyle(MokunTheme.inkMuted)
        }
    }

    // MARK: - Footer

    private var footer: some View {
        let version = model.version
        let folder = local.library?.folder
        let lacksSpace = version.map { $0.downloadBytes > (folder?.freeBytes ?? .infinity) } ?? false
        let isLoading = apiService.chromeState?.localEngine?.downloads.contains { $0.id == "\(model.repo ?? ""):\(version?.version ?? "")" } ?? false
        let refusal = local.errorId == model.repo ? local.errorMessage : nil
        return HStack(spacing: 12) {
            Text(refusal ?? hint(version, folder: folder, lacksSpace: lacksSpace) ?? "")
                .font(MokunType.chrome(MokunType.bodySmall))
                .foregroundStyle(refusal == nil ? MokunTheme.inkSecondary : MokunTheme.danger)
                .fixedSize(horizontal: false, vertical: true)
            Spacer(minLength: 0)
            let label = ImportBusyLabel(title: title(version, isLoading: isLoading), isBusy: local.busyId == model.repo)
            let action = { if let repo = model.repo, let version { onDownload(repo, version.version) } }
            Group {
                if version?.fit == .tooLarge {
                    Button(action: action) { label }.buttonStyle(MokunSecondaryButtonStyle(size: .large))
                } else {
                    Button(action: action) { label }.buttonStyle(MokunPrimaryButtonStyle(size: .large))
                }
            }
            .disabled(version == nil || version?.installed == true || isLoading || lacksSpace || local.busyId != nil || model.repository?.gated == true)
        }
        .padding(.horizontal, 24)
        .padding(.vertical, 14)
        .background(MokunTheme.sidebarBackground)
    }

    private func title(_ version: LocalModelVersion?, isLoading: Bool) -> String {
        if version?.installed == true { return String(localized: "Already here", comment: "Button of a model version that is on this computer") }
        if isLoading { return String(localized: "Downloading", comment: "Download state") }
        return version?.fit == .tooLarge ? String(localized: "Download anyway") : String(localized: "Download")
    }

    private func hint(_ version: LocalModelVersion?, folder: LocalLibrary.Folder?, lacksSpace: Bool) -> String? {
        if model.repository?.gated == true { return String(localized: "Needs your agreement first.", comment: "Beside the disabled Download button of a model") }
        guard let version, !version.installed else { return nil }
        if lacksSpace, let folder {
            return String(
                localized: "Needs \(LocalModelText.disk(version.downloadBytes)). \(LocalModelText.place(folder)).",
                comment: "Not enough space: size of the download, then e.g. On this Mac, 21 GB free"
            )
        }
        if version.fit == .tooLarge, let memory = version.memory, let computer = local.library?.computer {
            let needed = LocalModelText.memory(memory.modelMiB + memory.conversationMiB)
            return String(
                localized: "Needs \(needed) of memory. This Mac can give a model \(LocalModelText.memory(computer.budgetMiB)).",
                comment: "Model too large; both arguments are sizes"
            )
        }
        if version.slow == true {
            return String(localized: "Answers slowly on this computer.", comment: "Beside the Download button of a model that fits but writes slowly here")
        }
        if version.fit == .tight, let tokens = version.contextTokens {
            return String(
                localized: "Conversations can get about \(LocalModelText.pages(tokens: tokens)) pages long.",
                comment: "Model that fits only with a short conversation; the argument is a number of pages"
            )
        }
        guard let folder, folder.freeBytes > 0 else { return nil }
        return String(
            localized: "Leaves \(LocalModelText.disk(folder.freeBytes - version.downloadBytes)) free.",
            comment: "Free space after the download"
        )
    }
}

/// Facts side by side, each under its name.
private struct FindModelsFacts: View {
    let facts: [LocalModelText.Fact]

    var body: some View {
        if !facts.isEmpty {
            VStack(spacing: 0) {
                MokunDivider()
                HStack(spacing: 0) {
                    ForEach(Array(facts.enumerated()), id: \.element.name) { index, fact in
                        if index > 0 { Rectangle().fill(MokunTheme.borderSoft).frame(width: 1).accessibilityHidden(true) }
                        VStack(alignment: .leading, spacing: 1) {
                            Text(fact.name).font(MokunType.chrome(MokunType.caption)).foregroundStyle(MokunTheme.inkMuted)
                            Text(fact.value).font(MokunType.chrome(MokunType.bodySmall, weight: .semibold)).foregroundStyle(MokunTheme.ink)
                        }
                        .lineLimit(1)
                        .padding(.leading, index > 0 ? 12 : 0)
                        .padding(.vertical, 6)
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .accessibilityElement(children: .combine)
                    }
                }
                .fixedSize(horizontal: false, vertical: true)
                MokunDivider()
            }
        }
    }
}
