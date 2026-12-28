import Foundation
import Observation

/// The list "Always allowed" of one level: search, filter, add, take back, clean up.
@MainActor
@Observable
final class StandingGrantsModel {
    let level: ShellSecurityLevel
    private(set) var list: StandingGrants?
    private(set) var failure: String?
    var query = ""
    var filter: StandingGrantFilter = .all
    var draft = ""
    @ObservationIgnored private let changes = SerialTaskQueue()

    init(level: ShellSecurityLevel) { self.level = level }

    /// The user's own entries; what Mokun ships allowed is a line of its own.
    var own: [StandingGrant] { list?.grants.filter { !$0.isShipped } ?? [] }
    var shipped: [StandingGrant] { list?.grants.filter(\.isShipped) ?? [] }

    var shown: [StandingGrant] {
        let needle = query.trimmingCharacters(in: .whitespacesAndNewlines)
        return own.filter { grant in
            activeFilter.includes(grant.kind)
                && (needle.isEmpty || grant.title.localizedCaseInsensitiveContains(needle) || grant.value.localizedCaseInsensitiveContains(needle))
        }
    }

    /// "All" and the kinds the list holds; a single kind needs no filter.
    var filters: [StandingGrantFilter] {
        let present = StandingGrantFilter.allCases.filter { filter in
            filter != .all && own.contains { filter.includes($0.kind) }
        }
        return present.count > 1 ? [.all] + present : []
    }

    /// The chosen filter, or all once its last entry is gone.
    var activeFilter: StandingGrantFilter { filters.contains(filter) ? filter : .all }

    var cleanable: [StandingGrant] { own.filter { $0.cleanup != nil } }

    func load(_ api: some ShellSecurityAPI) async {
        do {
            list = try await api.standingGrants(at: level)
            failure = nil
        } catch {
            if list == nil { failure = String(localized: "The list could not be loaded: \(error.localizedDescription)") }
        }
    }

    var canAdd: Bool { !draft.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty }

    func addDraft(_ api: some ShellSecurityAPI) {
        let prefix = draft.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !prefix.isEmpty else { return }
        draft = ""
        allow([prefix], api)
    }

    /// Takes `grants` back; `then` gets the prefixes adding again would restore.
    func revoke(_ grants: [StandingGrant], _ api: some ShellSecurityAPI, then: (([String]) -> Void)? = nil) {
        guard !grants.isEmpty else { return }
        changes.enqueue { [weak self] in
            guard let self else { return }
            do {
                list = try await api.revokeStandingGrants(grants, at: level)
                failure = nil
                then?(grants.filter(\.canBeRestored).map(\.value))
            } catch {
                failure = String(localized: "The entry could not be removed: \(error.localizedDescription)")
            }
        }
    }

    func allow(_ prefixes: [String], _ api: some ShellSecurityAPI) {
        changes.enqueue { [weak self] in
            guard let self else { return }
            do {
                try await api.allowCommands(prefixes, at: level)
                failure = nil
                await load(api)
            } catch {
                failure = String(localized: "Failed to add command: \(error.localizedDescription)")
            }
        }
    }

    func waitUntilSaved() async { await changes.waitUntilIdle() }
}
