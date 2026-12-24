// Views/LocalModels/FindModelsVersions.swift
// The versions of the model selected in "Find models": how exact each is, its size and what it takes here.

import SwiftUI

struct FindModelsVersions: View {
    let model: FindModelsViewModel

    var body: some View {
        if let error = model.versionsError {
            Text(error).font(MokunType.chrome(MokunType.body)).foregroundStyle(MokunTheme.danger)
        } else if let repository = model.repository {
            if repository.gated {
                MokunNoticeCard(tone: .info, systemImage: "lock") { MokunNoticeText(LocalModelText.gated) }
            } else {
                VStack(alignment: .leading, spacing: 8) {
                    FindModelsVersionColumns {
                        EmptyView()
                    } quality: {
                        Text("Quality", comment: "How exact a model version is")
                    } download: {
                        Text("Size")
                    } memory: {
                        Text(LocalModelText.memoryHeading)
                    } fit: {
                        if model.isMeasuring { MokunSpinner() }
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
            column(mark).frame(width: 22, alignment: .leading)
            column(quality).frame(maxWidth: .infinity, alignment: .leading)
            column(download).frame(width: 64, alignment: .leading)
            column(memory).frame(width: 96, alignment: .leading)
            column(fit).frame(width: 96, alignment: .leading)
        }
    }

    /// A stack keeps its width while it is empty; an absent view would let the other columns move over.
    private func column(_ content: () -> some View) -> some View {
        HStack(spacing: 0, content: content)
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
