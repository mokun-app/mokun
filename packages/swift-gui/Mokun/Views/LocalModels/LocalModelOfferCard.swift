// Views/LocalModels/LocalModelOfferCard.swift
// The card that brings a model to someone who has none: the suggestion for this Mac, its download, the
// finished model. The onboarding's model step and the empty Mokun page of Settings › Providers show it.

import SwiftUI

struct LocalModelOfferCard: View {
    enum Place {
        case onboarding, settings
    }

    let offer: LocalModelOffer
    let local: LocalModelsViewModel
    let place: Place
    let onUse: (LocalModel) -> Void
    let onFindModels: () -> Void
    let onChooseFolder: () -> Void

    @Environment(MokunAPIService.self) private var apiService
    @State private var showsReasons = false

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            HStack(spacing: 16) {
                // The settings page has Mokun's cup in its header.
                if place == .onboarding {
                    OnboardingLogoTile(isHighlighted: true, size: MokunControlSize.heroButton + 8) {
                        ProviderIconView(icon: ProviderIcon.resolve(providerId: LocalEngineChoices.providerId), size: MokunIconSize.display + 8, isActive: true)
                    }
                    .accessibilityHidden(true)
                }
                VStack(alignment: .leading, spacing: 2) {
                    if let eyebrow {
                        Text(eyebrow)
                            .font(MokunType.chrome(MokunType.caption, weight: .semibold))
                            .foregroundStyle(MokunTheme.accent)
                    }
                    Text(title)
                        .font(MokunType.chrome(MokunType.heading, weight: .semibold))
                        .foregroundStyle(MokunTheme.ink)
                        .lineLimit(2)
                    line
                }
                Spacer(minLength: 8)
                trailing
            }
            .padding(.horizontal, 20)
            .padding(.vertical, 16)
            if let message = local.errorMessage {
                Text(message)
                    .font(MokunType.chrome(MokunType.bodySmall))
                    .foregroundStyle(MokunTheme.danger)
                    .padding(.horizontal, 20)
                    .padding(.bottom, 12)
            }
            if let folder = targetFolder {
                MokunDivider().padding(.horizontal, 20)
                folderLine(folder)
                    .padding(.horizontal, 20)
                    .padding(.vertical, 10)
            }
            if note != nil || suggestion != nil {
                MokunDivider().padding(.horizontal, 20)
                footer
                    .padding(.horizontal, 20)
                    .padding(.vertical, 10)
            }
        }
        .frame(maxWidth: .infinity)
        .onboardingPanel(highlighted: true)
        .mokunElevation(.raised)
        .accessibilityElement(children: .contain)
    }

    // MARK: - Words

    private var suggestion: LocalSuggestion? {
        if case .suggested(let suggestion, _) = offer { return suggestion }
        return nil
    }

    private var lacksSpace: Bool { suggestion.map { LocalModelOffer.lacksSpace($0, in: local.library) } ?? false }

    private var eyebrow: String? {
        switch offer {
        case .looking, .unreachable, .none: nil
        case .suggested(_, let isSmaller):
            isSmaller ? String(localized: "Smaller download") : String(localized: "Recommended for this Mac")
        case .downloading(let download):
            switch download.phase {
            case .paused: String(localized: "Paused", comment: "Download state")
            case .failed: String(localized: "Download stopped", comment: "Download state")
            case .waiting, .running: String(localized: "Downloading", comment: "Download state")
            }
        case .installed: String(localized: "Ready on this Mac", comment: "Local model: downloaded and usable")
        }
    }

    private var title: String {
        switch offer {
        case .looking: String(localized: "Looking for the model that suits this Mac…")
        case .unreachable: String(localized: "Hugging Face cannot be reached.")
        case .none: String(localized: "On this Mac, the cloud is the better start")
        case .suggested(let suggestion, _): suggestion.name
        case .downloading(let download): download.name
        case .installed(let model, _): model.name
        }
    }

    @ViewBuilder private var line: some View {
        switch offer {
        case .looking:
            detail(String(localized: "This takes about half a minute."))
        case .unreachable:
            detail(String(localized: "Models come from there. Check your internet connection."))
        case .none:
            detail(noneText)
        case .suggested(let suggestion, _):
            if lacksSpace, let folder = local.library?.folder {
                HStack(spacing: 6) {
                    MokunStatusDot(kind: .warning, tint: MokunTheme.warning)
                    detail(String(
                        localized: "Needs \(LocalModelText.disk(suggestion.downloadBytes)). \(LocalModelText.place(folder)).",
                        comment: "Not enough space: size of the download, then e.g. On this Mac, 21 GB free"
                    ))
                }
            } else {
                detail("\(LocalModelText.what(images: suggestion.images)) · \(LocalModelText.download(suggestion.downloadBytes))")
            }
        case .downloading(let download):
            VStack(alignment: .leading, spacing: 6) {
                ProgressView(value: download.fraction)
                    .tint(MokunTheme.accent)
                    .accessibilityLabel(Text(download.name))
                if download.phase == .failed {
                    detail(LocalModelText.failure(download))
                } else {
                    detail(LocalModelText.progress(download)).monospacedDigit()
                }
            }
            .padding(.top, 2)
        case .installed(let model, _):
            detail(LocalModelText.what(images: model.images))
        }
    }

    private func detail(_ text: String) -> some View {
        Text(text)
            .font(MokunType.chrome(MokunType.bodySmall))
            .foregroundStyle(MokunTheme.inkSecondary)
            .fixedSize(horizontal: false, vertical: true)
    }

    private var noneText: String {
        guard let total = local.library?.computer.totalMiB else {
            return String(localized: "Models that can work with your files and tools need more memory; smaller ones answer simple questions.")
        }
        return String(
            localized: "It has \(LocalModelText.memory(total)) of memory. Models that can work with your files and tools need more than that; smaller ones answer simple questions.",
            comment: "Shown where no good local model fits; the argument is the computer's memory, e.g. 8 GB"
        )
    }

    // MARK: - Buttons

    @ViewBuilder private var trailing: some View {
        switch offer {
        case .looking:
            MokunSpinner()
        case .unreachable:
            Button("Try again") { local.prepare(apiService) }.buttonStyle(MokunSecondaryButtonStyle(size: .large))
        case .none:
            Button("Small models…", action: onFindModels).buttonStyle(MokunSecondaryButtonStyle(size: .large))
        case .suggested(let suggestion, _):
            if lacksSpace {
                Button("Choose a drive…", action: onChooseFolder).buttonStyle(MokunPrimaryButtonStyle(size: .large))
            } else {
                Button {
                    Task { await local.download(repo: suggestion.repo, version: suggestion.version, apiService) }
                } label: {
                    ImportBusyLabel(title: String(localized: "Download"), isBusy: local.busyId == suggestion.repo)
                }
                .buttonStyle(MokunPrimaryButtonStyle(size: .large))
                .disabled(local.busyId != nil)
            }
        case .downloading(let download):
            LocalDownloadControls(download: download, local: local)
        case .installed(let model, let isInUse):
            if isInUse {
                OnboardingStatusChip(text: String(localized: "In use", comment: "Local server is the live provider"))
            } else {
                Button("Use") { onUse(model) }.buttonStyle(MokunPrimaryButtonStyle(size: .large))
            }
        }
    }

    // MARK: - Folder

    /// Where the download will go, to be settled before it starts. Settings lists the folders below the card,
    /// and a drive without enough space is named above.
    private var targetFolder: LocalLibrary.Folder? {
        place == .onboarding && suggestion != nil && !lacksSpace ? local.library?.folder : nil
    }

    private func folderLine(_ folder: LocalLibrary.Folder) -> some View {
        HStack(spacing: 8) {
            MokunSymbolImage(name: "folder", pointSize: MokunIconSize.toolbar, weight: .medium)
                .foregroundStyle(MokunTheme.inkSecondary)
                .accessibilityHidden(true)
            Text("Model folder", comment: "Where a model that is downloaded will be kept")
                .font(MokunType.chrome(MokunType.bodySmall, weight: .semibold))
                .foregroundStyle(MokunTheme.ink)
            Text(verbatim: "\(LocalModelText.place(folder)) · \(String(localized: "Mokun also finds models you put there"))")
                .font(MokunType.chrome(MokunType.bodySmall))
                .foregroundStyle(MokunTheme.inkSecondary)
                .lineLimit(1)
                .help(folder.path)
            Spacer(minLength: 8)
            link(String(localized: "Change…"), action: onChooseFolder)
        }
    }

    // MARK: - Footer

    /// Who runs it, said once: Settings has it in the page's header and shows what the model takes instead.
    private var note: String? {
        switch offer {
        case .none, .unreachable: return nil
        case .downloading(let download):
            guard place == .onboarding, download.phase == .running || download.phase == .waiting else { return nil }
            return String(localized: "Go ahead with the setup. Your first chat can start as soon as the model is here.")
        case .looking, .suggested, .installed: break
        }
        switch place {
        case .onboarding: return String(localized: "Mokun runs it on this Mac · powered by llama.cpp")
        case .settings:
            guard let suggestion, let total = local.library?.computer.totalMiB else { return nil }
            return LocalModelMemoryBar.words(suggestion.memory, totalMiB: total)
        }
    }

    private var footer: some View {
        HStack(spacing: 16) {
            if let note {
                Text(note)
                    .font(MokunType.chrome(MokunType.caption))
                    .foregroundStyle(MokunTheme.inkMuted)
                    .fixedSize(horizontal: false, vertical: true)
            }
            Spacer(minLength: 0)
            if let suggestion {
                link(String(localized: "Why this one?")) { showsReasons = true }
                    .popover(isPresented: $showsReasons, arrowEdge: .bottom) {
                        LocalModelReasons(suggestion: suggestion, isSmaller: local.prefersSmaller, computer: local.library?.computer)
                    }
                if apiService.chromeState?.localEngine?.suggestions?.smaller != nil {
                    link(local.prefersSmaller ? String(localized: "Recommended model") : String(localized: "Smaller download")) { local.prefersSmaller.toggle() }
                }
                if place == .onboarding { link(String(localized: "All models"), action: onFindModels) }
            }
        }
    }

    private func link(_ title: String, action: @escaping () -> Void) -> some View {
        Button(title, action: action)
            .buttonStyle(.mokunFocusablePlain(cornerRadius: MokunRadius.segment))
            .font(MokunType.chrome(MokunType.bodySmall, weight: .semibold))
            .foregroundStyle(MokunTheme.accent)
            .fixedSize()
    }
}

/// Pause or resume, and stop. Stopping deletes what has arrived, so it asks first.
struct LocalDownloadControls: View {
    let download: LocalDownload
    let local: LocalModelsViewModel

    @Environment(MokunAPIService.self) private var apiService
    @State private var asksToStop = false

    private var stands: Bool { download.phase == .paused || download.phase == .failed }

    var body: some View {
        HStack(spacing: 4) {
            MokunToolbarButton(systemImage: stands ? "play.fill" : "pause.fill", help: stands ? "Resume" : "Pause") {
                Task { await local.pauseOrResume(download, apiService) }
            }
            MokunToolbarButton(systemImage: "xmark", help: "Stop the download") { asksToStop = true }
        }
        .disabled(local.busyId == download.id)
        .mokunAlert("Stop the download?", action: .localModelDelete, isPresented: $asksToStop) {
            Button("Stop and delete", role: .destructive) { Task { await local.cancel(download, apiService) } }
            Button("Keep it", role: .cancel) {}
        } message: {
            Text("The \(LocalModelText.disk(download.bytes)) of \(download.name) already downloaded will be deleted.", comment: "Stopping a model download: size, then the model's name")
        }
    }
}
