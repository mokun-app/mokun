import Foundation
import Observation

/// Which projects of a sidebar tree (Chat's or Code's) are unfolded. The unfolded set is the one thing kept across
/// launches; the "Show more" choices and the opened automation folds last as long as the window.
@MainActor
@Observable
final class ProjectTreeDisclosure {
    private(set) var expanded: Set<String>
    /// "Show N more" of the project list was taken.
    var showsAllProjects = false
    /// Projects whose chat list is shown in full.
    private(set) var fullyListed: Set<String> = []
    /// Automation folds (`AutomationRuns.id`) opened in place; in memory only.
    private(set) var openFolds: Set<String> = []
    @ObservationIgnored private let defaults: UserDefaults
    @ObservationIgnored private let defaultsKey: String

    init(kind: ProjectKind = .chat, defaults: UserDefaults = .standard) {
        self.defaults = defaults
        defaultsKey = kind == .chat ? MokunDefaultsKey.chatProjectExpanded : MokunDefaultsKey.codeProjectExpanded
        expanded = Set(defaults.object(forKey: defaultsKey) as? [String] ?? [])
    }

    func isExpanded(_ projectId: String) -> Bool { expanded.contains(projectId) }

    func setExpanded(_ projectId: String, _ open: Bool) {
        guard expanded.contains(projectId) != open else { return }
        if open { expanded.insert(projectId) } else { expanded.remove(projectId) }
        defaults.set(expanded.sorted(), forKey: defaultsKey)
    }

    func toggle(_ projectId: String) { setExpanded(projectId, !isExpanded(projectId)) }

    func showsAllChats(of projectId: String) -> Bool { fullyListed.contains(projectId) }

    func showAllChats(of projectId: String) { fullyListed.insert(projectId) }

    func showFewerChats(of projectId: String) { fullyListed.remove(projectId) }

    /// The fold holding the open chat is always open: the open chat never hides behind a fold.
    func isFoldOpen(_ runs: AutomationRuns, openSessionId: String?) -> Bool {
        openFolds.contains(runs.id) || runs.contains(openSessionId)
    }

    func toggleFold(_ id: String) {
        if openFolds.contains(id) { openFolds.remove(id) } else { openFolds.insert(id) }
    }
}
