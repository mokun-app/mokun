// Views/LocalModels/FindModelsDetail.swift
// The right side of "Find models": the selected repository, its versions and the one button.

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
                        versions
                    }
                    .padding(.horizontal, 24)
                    .padding(.vertical, 20)
                }
                MokunDivider(strength: .section)
                footer(result)
            }
        } else {
            Color.clear
        }
    }

    // MARK: - Header

    private func header(_ result: LocalSearchResult) -> some View {
        HStack(alignment: .firstTextBaseline, spacing: 12) {
            VStack(alignment: .leading, spacing: 4) {
                Text(result.name).mokunText(.panelTitle).foregroundStyle(MokunTheme.ink).accessibilityAddTraits(.isHeader)
                Text(facts(result))
                    .font(MokunType.chrome(MokunType.bodySmall))
                    .foregroundStyle(MokunTheme.inkSecondary)
                    .fixedSize(horizontal: false, vertical: true)
            }
            Spacer(minLength: 8)
            if let url = URL(string: "https://huggingface.co/\(result.repo)") {
                Link(destination: url) {
                    HStack(spacing: 4) {
                        Text("Model card", comment: "Link to a model's page on Hugging Face")
                        MokunSymbolImage(name: "arrow.up.right", pointSize: MokunIconSize.chevron, weight: .semibold)
                    }
                    .font(MokunType.chrome(MokunType.bodySmall, weight: .semibold))
                    .foregroundStyle(MokunTheme.accent)
                    .fixedSize()
                }
            }
        }
    }

    private func facts(_ result: LocalSearchResult) -> String {
        [
            String(localized: "Packed by \(result.packer)", comment: "Model on Hugging Face: who made the downloadable files"),
            model.repository?.trainedTokens.map(LocalModelText.context),
            LocalModelText.license(result.license)
        ].compactMap { $0 }.joined(separator: " · ")
    }

    // MARK: - Versions

    @ViewBuilder private var versions: some View {
        if let error = model.versionsError {
            Text(error).font(MokunType.chrome(MokunType.body)).foregroundStyle(MokunTheme.danger)
        } else if let repository = model.repository {
            if repository.gated {
                MokunNoticeCard(tone: .info, systemImage: "lock") { MokunNoticeText(LocalModelText.gated) }
            } else {
                VStack(alignment: .leading, spacing: 8) {
                    FindModelsVersionColumns {
                        Color.clear.frame(height: 0)
                    } quality: {
                        Text("Quality", comment: "How exact a model version is")
                    } download: {
                        Text("Size")
                    } memory: {
                        Text(LocalModelText.memoryHeading)
                    } fit: {
                        if model.isMeasuring { MokunSpinner() } else { Color.clear.frame(height: 0) }
                    }
                    .font(MokunType.chrome(MokunType.caption))
                    .foregroundStyle(MokunTheme.inkMuted)
                    .padding(.horizontal, 14)
                    versionList(repository)
                    if repository.versions.count > model.shownVersions.count || model.showsAllVersions {
                        allLink(repository)
                    }
                }
            }
        } else {
            HStack(spacing: 10) {
                MokunSpinner()
                Text("Reading the versions…").font(MokunType.chrome(MokunType.bodySmall)).foregroundStyle(MokunTheme.inkMuted)
            }
        }
    }

    private func versionList(_ repository: LocalRepository) -> some View {
        let rows = model.shownVersions
        return VStack(spacing: 0) {
            ForEach(Array(rows.enumerated()), id: \.element.id) { index, version in
                if index > 0 { MokunDivider() }
                FindModelsVersionRow(
                    version: version,
                    isSelected: version.version == model.selectedVersion,
                    isRecommended: version.version == repository.recommended,
                    showsFullName: model.showsAllVersions
                ) { model.choose(version.version) }
            }
        }
        .clipShape(RoundedRectangle(cornerRadius: MokunRadius.card, style: .continuous))
        .onboardingPanel()
        .accessibilityElement(children: .contain)
        .accessibilityLabel(Text("Quality", comment: "How exact a model version is"))
    }

    private func allLink(_ repository: LocalRepository) -> some View {
        Button(model.showsAllVersions
            ? String(localized: "Show fewer")
            : String(localized: "All \(repository.versions.count) versions", comment: "Expands the list of a model's versions; the argument is their number")
        ) { model.showsAllVersions.toggle() }
            .buttonStyle(.mokunFocusablePlain(cornerRadius: MokunRadius.segment))
            .font(MokunType.chrome(MokunType.bodySmall, weight: .semibold))
            .foregroundStyle(MokunTheme.accent)
    }

    // MARK: - Footer

    private func footer(_ result: LocalSearchResult) -> some View {
        let version = model.version
        let folder = local.library?.folder
        let lacksSpace = version.map { $0.downloadBytes > (folder?.freeBytes ?? .infinity) } ?? false
        let isLoading = apiService.chromeState?.localEngine?.downloads.contains { $0.id == "\(result.repo):\(version?.version ?? "")" } ?? false
        return HStack(spacing: 12) {
            Text(local.errorMessage ?? hint(version, folder: folder, lacksSpace: lacksSpace) ?? "")
                .font(MokunType.chrome(MokunType.bodySmall))
                .foregroundStyle(local.errorMessage == nil ? MokunTheme.inkSecondary : MokunTheme.danger)
                .fixedSize(horizontal: false, vertical: true)
            Spacer(minLength: 0)
            let label = ImportBusyLabel(title: title(version, isLoading: isLoading), isBusy: local.busyId == result.repo)
            let action = { if let version { onDownload(result.repo, version.version) } }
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

/// The columns the heading and the rows of the version table share.
struct FindModelsVersionColumns<Mark: View, Quality: View, Download: View, Memory: View, Fit: View>: View {
    @ViewBuilder let mark: () -> Mark
    @ViewBuilder let quality: () -> Quality
    @ViewBuilder let download: () -> Download
    @ViewBuilder let memory: () -> Memory
    @ViewBuilder let fit: () -> Fit

    var body: some View {
        HStack(spacing: 10) {
            mark().frame(width: 22, alignment: .leading)
            quality().frame(maxWidth: .infinity, alignment: .leading)
            download().frame(width: 64, alignment: .leading)
            memory().frame(width: 96, alignment: .leading)
            fit().frame(width: 96, alignment: .leading)
        }
    }
}

struct FindModelsVersionRow: View {
    let version: LocalModelVersion
    let isSelected: Bool
    let isRecommended: Bool
    let showsFullName: Bool
    let onChoose: () -> Void

    var body: some View {
        Button(action: onChoose) {
            FindModelsVersionColumns {
                Circle()
                    .strokeBorder(isSelected ? MokunTheme.accentFill : MokunTheme.inkMuted, lineWidth: isSelected ? 5 : 1.5)
                    .frame(width: 16, height: 16)
            } quality: {
                VStack(alignment: .leading, spacing: 1) {
                    Text(name).font(MokunType.chrome(MokunType.bodySmall, weight: .semibold)).foregroundStyle(MokunTheme.ink).lineLimit(1)
                    if let note {
                        Text(note)
                            .font(MokunType.chrome(MokunType.caption))
                            .foregroundStyle(isRecommended ? MokunTheme.accent : MokunTheme.inkMuted)
                            .lineLimit(1)
                    }
                }
            } download: {
                Text(LocalModelText.disk(version.downloadBytes))
            } memory: {
                Text(version.memory.map { LocalModelText.memory($0.modelMiB + $0.conversationMiB) } ?? "–")
            } fit: {
                if let fit = version.fit { LocalModelFitLabel(fit: fit) }
            }
            .font(MokunType.chrome(MokunType.bodySmall))
            .monospacedDigit()
            .foregroundStyle(MokunTheme.ink)
            .padding(.horizontal, 14)
            .padding(.vertical, 10)
            .background(isSelected ? MokunTheme.accentFill.opacity(MokunOpacity.tint) : .clear)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityAddTraits(isSelected ? .isSelected : [])
    }

    private var name: String {
        guard let quality = LocalModelText.quality(bits: version.bits), let step = LocalModelText.step(bits: version.bits) else { return version.version }
        return "\(quality), \(showsFullName ? version.quant ?? step : step)"
    }

    private var note: String? {
        if version.installed { return String(localized: "Already here", comment: "Button of a model version that is on this computer") }
        return isRecommended ? String(localized: "Recommended for this Mac") : LocalModelText.qualityNote(bits: version.bits)
    }
}
