// ViewModels/FindModelsViewModel.swift
// "Find models": the results of a search on Hugging Face, or good picks for this Mac without one, and the
// versions of the selected repository. The versions show at once; what each needs here follows.

import Foundation
import Observation

@MainActor
@Observable
final class FindModelsViewModel {
    var query = "" { didSet { if query != oldValue { needsSearch += 1 } } }
    /// Changes with the words; the sheet searches after a pause.
    private(set) var needsSearch = 0
    var onlyFitting = true
    private(set) var results: [LocalSearchResult] = []
    /// The results belong to words, not to an empty field.
    private(set) var isAnswer = false
    private(set) var isSearching = false
    private(set) var searchError: String?

    /// The selected row; its files may come from another repository, `repo`.
    private(set) var selectedRepo: String?
    private(set) var repo: String?
    private(set) var repository: LocalRepository?
    private(set) var isMeasuring = false
    private(set) var versionsError: String?
    var showsAllVersions = false
    private(set) var selectedVersion: String?
    @ObservationIgnored private var versionIsChosen = false

    @ObservationIgnored private let searchSlot = LatestTaskSlot()
    @ObservationIgnored private let versionsSlot = LatestTaskSlot()

    var shown: [LocalSearchResult] {
        onlyFitting ? results.filter { $0.fit != .tooLarge } : results
    }

    /// The few versions that differ noticeably, or all of them.
    var shownVersions: [LocalModelVersion] {
        let versions = (repository?.versions ?? []).sorted { $0.downloadBytes < $1.downloadBytes }
        return showsAllVersions ? versions : versions.filter { $0.main || $0.version == selectedVersion }
    }

    var version: LocalModelVersion? { repository?.versions.first { $0.version == selectedVersion } }
    var selected: LocalSearchResult? { results.first { $0.repo == selectedRepo } }
    var packing: LocalModelPacking? { selected?.packings.first { $0.repo == repo } }

    // MARK: - Search

    func search(_ api: any LocalModelsServing) {
        let words = query.trimmingCharacters(in: .whitespacesAndNewlines)
        isSearching = true
        searchError = nil
        searchSlot.start({ [weak self] isCurrent in
            do {
                let found = try await api.searchLocalModels(words)
                guard let self, isCurrent() else { return }
                results = found
                isAnswer = !words.isEmpty
                if !shown.contains(where: { $0.repo == self.selectedRepo }) { select(shown.first?.repo, api) }
            } catch {
                guard let self, isCurrent() else { return }
                // Those of the words before would pass for the answer to these.
                results = []
                select(nil, api)
                searchError = LocalModelText.refusal(error)
            }
        }, finally: { [weak self] in self?.isSearching = false })
    }

    func show(onlyFitting: Bool, _ api: any LocalModelsServing) {
        self.onlyFitting = onlyFitting
        if !shown.contains(where: { $0.repo == selectedRepo }) { select(shown.first?.repo, api) }
    }

    // MARK: - Versions

    func select(_ row: String?, _ api: any LocalModelsServing) {
        guard row != selectedRepo || versionsError != nil else { return }
        selectedRepo = row
        open(row, api)
    }

    /// Takes the selected model's files from another repository.
    func take(from repo: String, _ api: any LocalModelsServing) {
        if repo != self.repo { open(repo, api) }
    }

    private func open(_ repo: String?, _ api: any LocalModelsServing) {
        self.repo = repo
        repository = nil
        versionsError = nil
        showsAllVersions = false
        selectedVersion = nil
        versionIsChosen = false
        guard let repo else { return versionsSlot.cancel() }
        read(repo, api)
    }

    /// Asks again about a repository that waits for the user's agreement, which is given outside Mokun.
    func lookAgain(_ api: any LocalModelsServing) {
        if let repo, repository?.gated == true { read(repo, api) }
    }

    private func read(_ repo: String, _ api: any LocalModelsServing) {
        isMeasuring = true
        versionsSlot.start({ [weak self] isCurrent in
            do {
                for measure in [false, true] {
                    let answer = try await api.localModelVersions(repo: repo, measure: measure)
                    guard let self, isCurrent() else { return }
                    take(answer)
                    if answer.gated { return }
                }
            } catch {
                guard let self, isCurrent() else { return }
                // The versions are there; only what they need here stays open.
                if repository == nil { versionsError = LocalModelText.refusal(error) }
            }
        }, finally: { [weak self] in self?.isMeasuring = false })
    }

    func choose(_ version: String) {
        selectedVersion = version
        versionIsChosen = true
    }

    private func take(_ answer: LocalRepository) {
        repository = answer
        guard !versionIsChosen else { return }
        selectedVersion = answer.recommended ?? (isMeasuringDone(answer) ? shownVersions.first?.version : nil)
    }

    private func isMeasuringDone(_ answer: LocalRepository) -> Bool {
        answer.versions.contains { $0.fit != nil }
    }

    func waitUntilIdle() async {
        await searchSlot.waitUntilIdle()
        await versionsSlot.waitUntilIdle()
    }

    func cancelPendingWork() {
        searchSlot.cancel()
        versionsSlot.cancel()
        isSearching = false
        isMeasuring = false
    }
}
