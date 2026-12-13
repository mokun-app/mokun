import Foundation
import Observation

/// The tabs of a project's home: a chat project has Chats, Files, Knowledge and Settings; a code workspace
/// Chats, Changes, Knowledge and Settings.
enum ProjectHomeTab: String, CaseIterable, Identifiable {
    case chats
    case files
    /// Code only: the workspace's changed files.
    case changes
    case knowledge
    case settings

    /// The tabs `kind`'s home offers, in order.
    static func tabs(for kind: ProjectKind) -> [ProjectHomeTab] {
        kind == .chat ? [.chats, .files, .knowledge, .settings] : [.chats, .changes, .knowledge, .settings]
    }

    var id: String { rawValue }

    var title: String {
        switch self {
        case .chats: return String(localized: "Chats")
        case .files: return String(localized: "Files")
        case .changes: return String(localized: "Changes")
        case .knowledge: return String(localized: "Knowledge")
        case .settings: return String(localized: "Settings")
        }
    }

    /// The tab control's label: Chats and Files carry how many they hold; none is not written.
    func label(chatCount: Int, fileCount: Int) -> String {
        switch self {
        case .chats: return countedLabel(chatCount)
        case .files: return countedLabel(fileCount)
        case .changes, .knowledge, .settings: return title
        }
    }

    func countedLabel(_ count: Int) -> String {
        count > 0 ? "\(title) \(count.formatted())" : title
    }
}

/// The roots the panes of the Settings family send. `settingsRoot` keys settings, skills and MCP (nil: the
/// app-wide level, the shared space); `dataRoot` names the project whose memories and index the panes
/// read — the shared space by its own root, never by omission (omitted means the focused chat's project).
struct ProjectPaneScope: Equatable {
    var settingsRoot: String?
    var dataRoot: String?
    /// The panes are the app's own (Settings › Skills and Connectors): their calls name the `global` level, so
    /// no runtime reads the missing root as the open code folder or the shared space.
    var isApp = false

    static let app = ProjectPaneScope(settingsRoot: nil, dataRoot: nil, isApp: true)

    /// The panes of the code project's own home. A code runtime serves one project and names none, so the
    /// settings root is a key (`MokunAPIService.codeProjectKey`) the calls turn into `scope: "project"` without a
    /// root; it keeps this project's caches apart from the app's.
    static let codeProject = ProjectPaneScope(settingsRoot: MokunAPIService.codeProjectKey, dataRoot: nil)
}

/// Which project the panes of the Settings family speak for: an open design speaks for itself, an open
/// project home for its project, otherwise the Chat tab's active project.
enum ProjectHomeScope {
    static func project(design: ChatProject?, home: ChatProject?, active: ChatProject?) -> ChatProject? {
        design ?? home ?? active
    }

    /// The shared space of the chats of no project, from any surface: the one scope the chat mode gives its record.
    static func sharedSpace(shared: ChatProject?) -> ProjectPaneScope {
        scope(mode: .chat, project: shared, shared: shared)
    }

    /// The roots for `project` in `mode`; `shared` is the shared space's record. Code has one project per
    /// runtime and names none.
    static func scope(mode: MokunSurfaceMode, project: ChatProject?, shared: ChatProject?) -> ProjectPaneScope {
        let settingsRoot = ChatProject.settingsRoot(mode: mode, project: project)
        guard mode == .chat else { return ProjectPaneScope(settingsRoot: nil, dataRoot: nil) }
        let sharedRoot = shared?.rootPath.nilIfEmpty
        return ProjectPaneScope(settingsRoot: settingsRoot, dataRoot: settingsRoot ?? sharedRoot)
    }
}

/// The name, purpose and instructions of the open project home: edited in place and saved as they are
/// edited. A pause after the last keystroke writes the changed fields (and only those, so a manifest edit an
/// agent made meanwhile to another field survives); leaving the tab or the home writes at once.
@MainActor
@Observable
final class ProjectHomeModel {
    private enum Field: CaseIterable { case name, summary, instructions }

    let projectId: String
    var name = "" { didSet { noteEdit(.name, oldValue != name) } }
    var summary = "" { didSet { noteEdit(.summary, oldValue != summary) } }
    var instructions = "" { didSet { noteEdit(.instructions, oldValue != instructions) } }
    /// A refused write, in the runtime's words; cleared by the next one that lands.
    private(set) var saveFailure: String?

    @ObservationIgnored private(set) weak var store: ChatProjectStore?
    /// Where a refused mutation is worded for the person, and what lets a live runtime of the project pick a change up.
    @ObservationIgnored private(set) var report: (@MainActor (String) -> Void)?
    @ObservationIgnored private(set) var refreshRuntime: (@MainActor () -> Void)?
    @ObservationIgnored private var edited: Set<Field> = []
    @ObservationIgnored private var isAdopting = false
    @ObservationIgnored private var debounceTask: Task<Void, Never>?
    @ObservationIgnored private let writes = SerialTaskQueue()
    @ObservationIgnored private let debounce: Duration

    init(projectId: String, debounce: Duration = MokunTiming.saveDebounce) {
        self.projectId = projectId
        self.debounce = debounce
    }

    var hasUnsavedEdit: Bool { !edited.isEmpty }

    func attach(
        _ store: ChatProjectStore,
        report: @escaping @MainActor (String) -> Void = { _ in },
        refreshRuntime: @escaping @MainActor () -> Void = {}
    ) {
        self.store = store
        self.report = report
        self.refreshRuntime = refreshRuntime
        if let project = store.project(with: projectId) { adopt(project) }
    }

    /// The runtime's record changed (our own write, an agent's manifest edit): fields the person is not in
    /// the middle of editing follow it.
    func adopt(_ project: ChatProject) {
        isAdopting = true
        defer { isAdopting = false }
        if !edited.contains(.name), name != project.name { name = project.name }
        if !edited.contains(.summary), summary != project.summary { summary = project.summary }
        let stored = project.instructions ?? ""
        if !edited.contains(.instructions), instructions != stored { instructions = stored }
    }

    private func noteEdit(_ field: Field, _ changed: Bool) {
        guard !isAdopting, changed else { return }
        edited.insert(field)
        debounceTask?.cancel()
        debounceTask = Task { [weak self, debounce] in
            try? await Task.sleep(for: debounce)
            guard !Task.isCancelled else { return }
            self?.enqueueWrite()
        }
    }

    /// Writes what is edited now (leaving the tab or the home) and waits for it.
    func flush() async {
        debounceTask?.cancel()
        debounceTask = nil
        enqueueWrite(final: true)
        await writes.waitUntilIdle()
    }

    /// Fire-and-forget form for `onDisappear`.
    func flushInBackground() {
        Task { await flush() }
    }

    func cancelPendingWork() {
        debounceTask?.cancel()
        debounceTask = nil
    }

    private func enqueueWrite(final: Bool = false) {
        writes.enqueue { [weak self] in await self?.write(final: final) }
    }

    /// An empty name is never written: while typing it waits, on leaving the field falls back to the stored one.
    private func write(final: Bool) async {
        guard let store, let project = store.project(with: projectId), !edited.isEmpty else { return }
        let trimmedName = name.trimmingCharacters(in: .whitespacesAndNewlines)
        if final, edited.contains(.name), trimmedName.isEmpty {
            edited.remove(.name)
            adopt(project)
        }
        var sent: [Field: String] = [:]
        if edited.contains(.name), !trimmedName.isEmpty { sent[.name] = trimmedName }
        if edited.contains(.summary) { sent[.summary] = summary }
        if edited.contains(.instructions) { sent[.instructions] = instructions }
        guard !sent.isEmpty else { return }
        do {
            try await store.updateDetails(
                project, name: sent[.name], summary: sent[.summary], instructions: sent[.instructions]
            )
            saveFailure = nil
            // A field typed into while the write was in flight stays edited and is written next.
            for (field, value) in sent where value == draft(field) { edited.remove(field) }
            if let fresh = store.project(with: projectId) { adopt(fresh) }
        } catch {
            saveFailure = error.localizedDescription
        }
    }

    private func draft(_ field: Field) -> String {
        switch field {
        case .name: return name.trimmingCharacters(in: .whitespacesAndNewlines)
        case .summary: return summary
        case .instructions: return instructions
        }
    }
}
