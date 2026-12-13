import Foundation
import Observation

/// The Overview's table of contents: Plan, Files, Sources.
enum OverviewSection: String, CaseIterable {
    case plan
    case files
    case sources
}

/// Which sections of one chat's Overview are open. Sources are a long list the
/// reader opens on purpose.
struct OverviewDisclosure: Equatable {
    static let initiallyOpen: Set<OverviewSection> = [.plan, .files]

    private(set) var open = OverviewDisclosure.initiallyOpen

    func isOpen(_ section: OverviewSection) -> Bool { open.contains(section) }

    mutating func toggle(_ section: OverviewSection) {
        if open.contains(section) { open.remove(section) } else { open.insert(section) }
    }
}

/// Per-chat disclosure state, kept in memory for the life of the app.
@MainActor
@Observable
final class OverviewDisclosureStore {
    private var bySession: [String: OverviewDisclosure] = [:]

    func isOpen(_ section: OverviewSection, in sessionId: String?) -> Bool {
        (bySession[sessionId ?? ""] ?? OverviewDisclosure()).isOpen(section)
    }

    func toggle(_ section: OverviewSection, in sessionId: String?) {
        var disclosure = bySession[sessionId ?? ""] ?? OverviewDisclosure()
        disclosure.toggle(section)
        bySession[sessionId ?? ""] = disclosure
    }
}
