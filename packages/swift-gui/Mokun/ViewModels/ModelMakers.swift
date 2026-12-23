// ViewModels/ModelMakers.swift
// Names and logos of the people and companies behind local models. Rows show at once with the account's
// name; what the runtime knows or finds out about it follows.

import Foundation
import Observation

@MainActor
@Observable
final class ModelMakers {
    private(set) var known: [String: HubMaker] = [:]
    @ObservationIgnored private var asking: Set<String> = []

    func name(_ id: String) -> String { known[id]?.name ?? id }

    /// Asks for those that are not known yet; one that does not answer is asked for again next time.
    func learn(_ ids: [String], _ api: any LocalModelsServing) async {
        let new = Set(ids).subtracting(asking).filter { !$0.isEmpty && known[$0] == nil }
        guard !new.isEmpty else { return }
        asking.formUnion(new)
        defer { asking.subtract(new) }
        for maker in (try? await api.modelMakers(new.sorted())) ?? [] { known[maker.id] = maker }
    }
}
