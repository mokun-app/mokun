// Views/Providers/LocalModelSettingsRow.swift
// The rows of Settings › Providers › Mokun: a model on this Mac, a download, and what the engine is doing.

import AppKit
import SwiftUI

/// What the engine is doing with a model; nothing while none is loaded.
struct LocalEngineStateLine: Equatable {
    let text: String
    var isWorking = false
    var failed = false
    /// The engine's own words can be asked for.
    var hasLog = false

    static func make(_ status: LocalEngineStatus?, library: LocalLibrary?) -> LocalEngineStateLine? {
        guard let status else { return nil }
        switch status.phase {
        case .off, .stopping: return nil
        case .waiting: return LocalEngineStateLine(text: String(localized: "Waiting for another chat to finish…"), isWorking: true)
        case .loading: return LocalEngineStateLine(text: status.loadingText ?? String(localized: "Loading the model…"), isWorking: true)
        case .failed:
            return LocalEngineStateLine(text: status.failureText ?? String(localized: "The model could not start."), failed: true, hasLog: status.hasLog == true)
        case .ready:
            guard let used = status.usedMiB, let total = library?.computer.totalMiB else {
                return LocalEngineStateLine(text: String(localized: "Loaded", comment: "A local model is in memory"))
            }
            return LocalEngineStateLine(text: String(
                localized: "Loaded · \(LocalModelText.memory(used)) of \(LocalModelText.memory(total)) memory",
                comment: "A local model is in memory; both arguments are sizes"
            ))
        }
    }
}

struct LocalEngineStateText: View {
    let line: LocalEngineStateLine
    var onUnload: (() -> Void)?

    @Environment(MokunAPIService.self) private var apiService
    @State private var log: String?

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            state
            if line.hasLog, let log {
                ScrollView {
                    Text(verbatim: log)
                        .font(MokunType.mono(MokunType.monoCaption))
                        .foregroundStyle(MokunTheme.inkSecondary)
                        .textSelection(.enabled)
                        .frame(maxWidth: .infinity, alignment: .leading)
                }
                .frame(maxHeight: Self.logHeight)
                .fixedSize(horizontal: false, vertical: true)
                .accessibilityLabel(Text("Engine log", comment: "The local engine's own messages"))
            }
        }
    }

    /// About eight lines; the rest scrolls.
    private static let logHeight: CGFloat = 140

    private func showLog() {
        if log != nil {
            log = nil
        } else {
            Task { log = try? await apiService.localEngineLog() }
        }
    }

    private var state: some View {
        HStack(spacing: 6) {
            if line.isWorking {
                MokunSpinner()
            } else {
                MokunStatusDot(kind: line.failed ? .failed : .done, tint: line.failed ? MokunTheme.danger : MokunTheme.success)
            }
            Text(line.text)
                .foregroundStyle(line.failed ? MokunTheme.danger : MokunTheme.inkSecondary)
                .fixedSize(horizontal: false, vertical: true)
                .accessibilityAddTraits(.updatesFrequently)
            if let onUnload, !line.isWorking, !line.failed {
                Button("Unload", action: onUnload)
                    .buttonStyle(.mokunFocusablePlain(cornerRadius: MokunRadius.segment))
                    .fontWeight(.semibold)
                    .foregroundStyle(MokunTheme.accent)
                    .help("Frees the memory. The model loads again with your next message.")
            }
            if line.hasLog {
                Button(action: showLog) {
                    if log == nil {
                        Text("Show log", comment: "Opens the local engine's own messages")
                    } else {
                        Text("Hide log", comment: "Closes the local engine's own messages")
                    }
                }
                .buttonStyle(.mokunFocusablePlain(cornerRadius: MokunRadius.segment))
                .fontWeight(.semibold)
                .foregroundStyle(MokunTheme.accent)
            }
        }
        .font(MokunType.chrome(MokunType.bodySmall))
    }
}

struct LocalDownloadRow: View {
    let download: LocalDownload
    let local: LocalModelsViewModel

    var body: some View {
        HStack(spacing: 12) {
            ModelMakerLogo(maker: download.maker, model: download.name, makers: local.makers)
            VStack(alignment: .leading, spacing: 6) {
                Text(download.name).font(MokunType.chrome(MokunType.body, weight: .medium)).foregroundStyle(MokunTheme.ink).lineLimit(1)
                ProgressView(value: download.fraction).tint(MokunTheme.accent).accessibilityLabel(Text(download.name))
                Text(download.phase == .failed ? LocalModelText.failure(download) : LocalModelText.progress(download))
                    .font(MokunType.chrome(MokunType.bodySmall))
                    .monospacedDigit()
                    .foregroundStyle(download.phase == .failed ? MokunTheme.danger : MokunTheme.inkSecondary)
                    .fixedSize(horizontal: false, vertical: true)
            }
            LocalDownloadControls(download: download, local: local)
        }
    }
}

struct LocalModelSettingsRow: View {
    let model: LocalModel
    /// What the engine is doing with it; nil while it only lies on the disk.
    let state: LocalEngineStateLine?
    let vm: ProvidersViewModel
    let local: LocalModelsViewModel
    let onCustomize: () -> Void

    @Environment(MokunAPIService.self) private var apiService
    @State private var turnOffAsk: ProviderTurnOffAsk?
    @State private var asksToDelete = false

    private var isOn: Bool { vm.settings?.isCatalogModelEnabled(model.id, provider: LocalEngineChoices.providerId) ?? false }

    var body: some View {
        HStack(spacing: 12) {
            ModelMakerLogo(maker: model.maker, model: model.name, makers: local.makers)
            VStack(alignment: .leading, spacing: 2) {
                HStack(spacing: 8) {
                    Text(model.name).font(MokunType.chrome(MokunType.body, weight: .medium)).foregroundStyle(MokunTheme.ink).lineLimit(1)
                    if vm.isLiveModel(model.id) {
                        Text("In chat").font(MokunType.chrome(MokunType.caption, weight: .semibold)).foregroundStyle(MokunTheme.accent).fixedSize()
                    }
                }
                if let state {
                    LocalEngineStateText(line: state) { Task { await local.unload(apiService) } }
                } else {
                    Text(LocalModelText.facts(model, isCustomized: vm.settings?.localEngine?.models?[model.id]?.isAutomatic == false))
                        .font(MokunType.chrome(MokunType.bodySmall))
                        .foregroundStyle(MokunTheme.inkSecondary)
                        .fixedSize(horizontal: false, vertical: true)
                }
            }
            Spacer(minLength: 8)
            if model.fit == .tooLarge { LocalModelFitLabel(fit: .tooLarge) }
            Toggle(isOn: Binding(get: { isOn }, set: { toggle($0) })) { Text(verbatim: model.name) }
                .labelsHidden()
                .toggleStyle(.mokunSwitch)
                .controlSize(.small)
                .help("Show in the chat menu")
                .accessibilityLabel(Text("\(model.name) in the chat menu", comment: "Switch of a local model"))
                .popover(item: $turnOffAsk, arrowEdge: .bottom) { ask in
                    ProviderTurnOffPopover(ask: ask, onKeep: { turnOffAsk = nil }, onConfirm: { confirmTurnOff(ask) })
                }
            MokunToolbarMenu(help: "More") {
                Button(action: onCustomize) { Label("Customize…", systemImage: "slider.horizontal.3") }
                Button { NSWorkspace.shared.activateFileViewerSelecting([URL(fileURLWithPath: model.file)]) } label: {
                    Label("Reveal in Finder", systemImage: "folder")
                }
                if model.source == .own {
                    Button(role: .destructive) { asksToDelete = true } label: { Label("Delete…", systemImage: "trash") }
                }
            }
            .accessibilityLabel(Text("More for \(model.name)", comment: "Menu of a local model"))
        }
        .frame(minHeight: MokunControlSize.row)
        .accessibilityElement(children: .contain)
        .mokunAlert("Delete \(model.name)?", action: .localModelDelete, isPresented: $asksToDelete) {
            Button("Delete", role: .destructive) { delete() }
            Button("Cancel", role: .cancel) {}
        } message: {
            Text(verbatim: deleteMessage)
        }
    }

    private var deleteMessage: String {
        let size = LocalModelText.disk(model.sizeBytes)
        let frees = model.isFromRepository
            ? String(localized: "Frees \(size). You can download it again any time.", comment: "Deleting a local model; the argument is a size")
            : String(localized: "Frees \(size). You put this file here yourself, so Mokun cannot bring it back.", comment: "Deleting a local model file the user copied into the folder; the argument is a size")
        return vm.isLiveModel(model.id) ? "\(frees) \(ProviderRemoveCopy.whereChatsGo(successor))" : frees
    }

    // MARK: - Actions

    private var successor: ModelSuccessor.Pick? {
        ModelSuccessor.next(choices: apiService.chromeState?.modelChoices, settings: vm.settings) { provider, id in
            provider == LocalEngineChoices.providerId && id == model.id
        }
    }

    private func toggle(_ on: Bool) {
        if !on, vm.isLiveModel(model.id) {
            turnOffAsk = ProviderTurnOffAsk(model: model.id, successor: successor)
        } else {
            vm.toggleEnabledModel(model.id, apiService: apiService)
        }
    }

    private func confirmTurnOff(_ ask: ProviderTurnOffAsk) {
        turnOffAsk = nil
        guard let pick = ask.successor else { return }
        Task { await vm.turnOffLiveModel(provider: LocalEngineChoices.providerId, model: model.id, switchingTo: pick, apiService: apiService) }
    }

    private func delete() {
        let pick = vm.isLiveModel(model.id) ? successor : nil
        Task {
            if let pick {
                await vm.turnOffLiveModel(provider: LocalEngineChoices.providerId, model: model.id, switchingTo: pick, apiService: apiService)
            }
            await local.remove(model, apiService)
        }
    }
}
