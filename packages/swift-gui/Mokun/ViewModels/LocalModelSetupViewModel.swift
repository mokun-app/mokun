// ViewModels/LocalModelSetupViewModel.swift
// Customizing one local model: the choices being tried, what the runtime says they come to, and the
// other versions of the model.

import Foundation
import Observation

@MainActor
@Observable
final class LocalModelSetupViewModel {
    let id: String
    /// What the choices come to; the last answer stays until the next one is there.
    private(set) var setup: LocalModelSetup?
    /// The versions that run here; empty until measured, and where Hugging Face cannot be reached.
    private(set) var versions: [LocalModelVersion] = []
    private(set) var isReadingVersions = false
    var choices = LocalModelChoices() { didSet { if choices != oldValue { changes += 1 } } }
    /// A version to download instead of the one on this Mac.
    private(set) var otherVersion: LocalModelVersion? { didSet { if otherVersion != oldValue { changes += 1 } } }
    /// Counts what is tried; the page asks again after a pause.
    private(set) var changes = 0
    private(set) var isApplying = false
    private(set) var errorMessage: String?
    private var saved = LocalModelChoices()

    @ObservationIgnored private let setupSlot = LatestTaskSlot()
    @ObservationIgnored private let versionsSlot = LatestTaskSlot()

    init(id: String) { self.id = id }

    var isChanged: Bool { choices != saved || otherVersion != nil }
    var isTooLarge: Bool { (setup?.need?.overMiB ?? 0) > 0 }
    var selectedVersion: String? { otherVersion?.version ?? setup?.version }

    // MARK: - Reading

    func open(_ api: any LocalModelsServing) {
        setupSlot.start({ [weak self] isCurrent in
            guard let id = self?.id else { return }
            do {
                let answer = try await api.localModelSetup(id, choices: nil, downloadBytes: nil)
                guard let self, isCurrent() else { return }
                setup = answer
                saved = answer.choices
                choices = answer.choices
                readVersions(answer.repo, api)
            } catch {
                guard let self, isCurrent() else { return }
                errorMessage = LocalModelText.refusal(error)
            }
        })
    }

    /// Asks what the tried choices come to.
    func work(_ api: any LocalModelsServing) {
        guard setup != nil else { return }
        let tried = choices
        let bytes = otherVersion?.downloadBytes
        setupSlot.start({ [weak self] isCurrent in
            guard let id = self?.id, let answer = try? await api.localModelSetup(id, choices: tried, downloadBytes: bytes) else { return }
            guard let self, isCurrent() else { return }
            setup = answer
        })
    }

    private func readVersions(_ repo: String, _ api: any LocalModelsServing) {
        isReadingVersions = true
        versionsSlot.start({ [weak self] isCurrent in
            guard let answer = try? await api.localModelVersions(repo: repo, measure: true), let self, isCurrent(), !answer.gated else { return }
            versions = answer.versions
                .filter { $0.version == self.setup?.version || ($0.main && $0.fit != .tooLarge) }
                .sorted { $0.downloadBytes < $1.downloadBytes }
        }, finally: { [weak self] in self?.isReadingVersions = false })
    }

    // MARK: - Choosing

    func choose(_ version: LocalModelVersion) {
        otherVersion = version.version == setup?.version ? nil : version
    }

    func discard() {
        choices = saved
        otherVersion = nil
        errorMessage = nil
    }

    /// The id of the version the choices are for.
    var target: String {
        otherVersion.map(idOf) ?? id
    }

    func idOf(_ version: LocalModelVersion) -> String { "\(setup?.repo ?? ""):\(version.version)" }

    /// Saves the choices, and fetches the version they are for when it is not here; false when that did not work.
    func apply(_ api: any LocalModelsServing) async -> Bool {
        guard let setup else { return false }
        isApplying = true
        errorMessage = nil
        defer { isApplying = false }
        do {
            try await api.customizeLocalModel(target, choices: choices)
            if let otherVersion {
                try await api.downloadLocalModel(repo: setup.repo, version: otherVersion.version)
            }
            saved = choices
            otherVersion = nil
            return true
        } catch {
            errorMessage = LocalModelText.refusal(error)
            return false
        }
    }

    func waitUntilIdle() async {
        await setupSlot.waitUntilIdle()
        await versionsSlot.waitUntilIdle()
    }

    func cancelPendingWork() {
        setupSlot.cancel()
        versionsSlot.cancel()
    }
}
