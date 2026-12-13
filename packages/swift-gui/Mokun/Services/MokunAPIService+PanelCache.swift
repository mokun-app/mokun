import Foundation

/// Coalesces concurrent refreshes of one cached resource into a single in-flight
/// fetch. Lives on `@MainActor` with `MokunAPIService` so fetch closures may
/// capture the service without crossing an actor boundary (Swift 6 `sending`).
/// Concurrent cold callers (e.g. `warmPanelCaches` racing a panel's own load)
/// still share one network request. `Value: Sendable` because results are stored
/// and returned across `async` suspension points.
///
/// A flight belongs to its `key` (the inputs the fetch reads: workspace, search)
/// and to an epoch. A caller with another key, a `forceFresh` caller or
/// `invalidate()` (a write the cache's data depends on) bumps the epoch: the
/// older flight still answers its own callers but never `commit`s, so an older
/// GET cannot overwrite newer state.
@MainActor
final class SingleFlightCache<Value: Sendable> {
    private struct Flight {
        let key: AnyHashable
        let task: Task<Value, Error>
    }

    private var flight: Flight?
    private var epoch = 0

    /// Awaits the in-flight fetch when one exists for `key`, otherwise starts
    /// `fetch`. `commit` stores the result and runs only while the flight is
    /// still the newest.
    func run(
        key: AnyHashable = 0,
        forceFresh: Bool = false,
        _ fetch: @escaping () async throws -> Value,
        commit: (@MainActor (Value) -> Void)? = nil
    ) async throws -> Value {
        if !forceFresh, let flight, flight.key == key {
            return try await flight.task.value
        }
        epoch += 1
        let startEpoch = epoch
        let task = Task { try await fetch() }
        flight = Flight(key: key, task: task)
        defer { if epoch == startEpoch { flight = nil } }
        let value = try await task.value
        if epoch == startEpoch { commit?(value) }
        return value
    }

    /// A write changed what this cache reads: nothing started so far may commit
    /// or be joined.
    func invalidate() {
        epoch += 1
        flight = nil
    }

    /// Cancels and drops any in-flight fetch so the next `run` starts clean.
    func reset() {
        flight?.task.cancel()
        invalidate()
    }
}

/// A dictionary that keeps only the `limit` most recently used entries, for
/// per-row bodies fetched on demand and otherwise held for the app's lifetime.
struct BoundedCache<Key: Hashable, Value> {
    private var storage: [Key: Value] = [:]
    private var order: [Key] = []
    let limit: Int

    init(limit: Int) { self.limit = max(1, limit) }

    var count: Int { storage.count }

    subscript(key: Key) -> Value? {
        mutating get {
            guard let value = storage[key] else { return nil }
            touch(key)
            return value
        }
        set {
            guard let newValue else {
                storage.removeValue(forKey: key)
                order.removeAll { $0 == key }
                return
            }
            storage[key] = newValue
            touch(key)
            while order.count > limit { storage.removeValue(forKey: order.removeFirst()) }
        }
    }

    mutating func removeAll(where shouldRemove: (Key) -> Bool) {
        order.removeAll(where: shouldRemove)
        storage = storage.filter { !shouldRemove($0.key) }
    }

    private mutating func touch(_ key: Key) {
        order.removeAll { $0 == key }
        order.append(key)
    }
}

/// The panel caches a runtime write makes stale.
enum PanelCacheDomain: CaseIterable {
    case settings, mcp, skills, sessions, memories

    /// Methods that change what a cache's list call returns. A method not named
    /// here leaves every flight alone.
    static func affected(byWrite method: String) -> Set<PanelCacheDomain> {
        switch method {
        case "updateSettings", "resetSettings", "addAllowedCommand", "addAllowedCommands", "removeAllowedCommands",
             "speechSetPreferences":
            return [.settings]
        case "addMcpServer", "addMcpServerGlobal", "removeMcpServer", "toggleMcpServer", "updateMcpServer",
             "setMcpDisabledTools", "allowMcpTools", "blockMcpProjectServer", "trustMcpProjectServer",
             "reconnectMcpServer":
            return [.mcp]
        case "deleteSkill", "installSkill", "installFromRegistry", "revokeSkillHookTrust",
             "trustImportedHooks":
            return [.skills]
        case "updateMemory", "deleteMemory", "clearMemories":
            return [.memories]
        case "createSession", "renameSession", "deleteSession", "forkSession", "setSessionPinned",
             "setSessionArchived", "patchSessionPins", "deleteProject":
            return [.sessions]
        default:
            return []
        }
    }
}

struct SettingsSnapshot: Sendable {
    let settings: AppSettings
    let catalog: [ProviderInfo]?
}

private struct SkillsFlightKey: Hashable {
    let version: Int
    let listCount: Int
    let root: String?
}

private struct MemoriesFlightKey: Hashable {
    let root: String?
    let search: String
}

/// Stale-while-revalidate caches for side panels (Settings, Providers, MCP,
/// Skills, Sessions). Chat still streams via WebSocket; these panels rarely
/// change and should open from memory instead of blocking on HTTP.
extension MokunAPIService {

    // MARK: - Clear / warm

    /// A write reached the runtime: every flight of an affected cache is stale.
    @MainActor
    func invalidatePanelFlights(afterWrite method: String) {
        for domain in PanelCacheDomain.affected(byWrite: method) {
            switch domain {
            case .settings: settingsFlight.invalidate()
            case .mcp: mcpFlight.invalidate()
            case .skills: skillsFlight.invalidate()
            case .sessions: sessionsFlight.invalidate()
            case .memories: memoriesFlight.invalidate()
            }
        }
    }

    @MainActor
    func clearPanelCaches() {
        cachedSettings = nil
        cachedProjectSettings = [:]
        cachedMcpServersByRoot = [:]
        cachedSkills = nil
        cachedSkillsRoot = nil
        cachedSkillsVersion = -1
        cachedSkillsListUpdateCount = -1
        cachedSessions = nil
        cachedSessionsListUpdateCount = -1
        cachedSessionsWorkspaceRoot = nil
        cachedMemories = nil
        cachedMemoryStats = nil
        cachedMemoryWorkspaceRoot = nil
        cachedMemorySearch = ""
        settingsFlight.reset()
        mcpFlight.reset()
        skillsFlight.reset()
        sessionsFlight.reset()
        memoriesFlight.reset()
    }

    /// Prefetch panel data after connect so the first tab open paints instantly.
    /// The sidebar loads alone first: it is the first visible surface, and
    /// firing all five RPCs at once contends with the initial full-state frame
    /// on the main actor.
    @MainActor
    func warmPanelCaches() {
        guard isConnected || !baseURL.isEmpty else { return }
        Task {
            _ = try? await self.refreshSessionsCache(allProjects: self.warmsAllProjectSessions)
            async let settings: Void = { _ = try? await self.refreshSettingsCache() }()
            async let mcp: Void = { _ = try? await self.refreshMcpServersCache() }()
            async let skills: Void = { _ = try? await self.refreshSkillsCache() }()
            async let memories: Void = { _ = try? await self.refreshMemoriesCache() }()
            _ = await (settings, mcp, skills, memories)
        }
    }

    // MARK: - Settings (shared by SettingsView + ProvidersView)

    @MainActor
    func setCachedSettings(_ settings: AppSettings) {
        cachedSettings = settings
    }

    /// The panels share these caches, but a chat project's effective settings (its own
    /// project-scoped keys) never enter `cachedSettings`: an app-wide editor saves that
    /// whole object without a root, which would store one project's values for every project.
    @MainActor
    func cachedSettings(forProjectRoot root: String?) -> AppSettings? {
        guard let root else { return cachedSettings }
        return cachedProjectSettings[root]
    }

    /// A successful save: the cache of the level it was written at is the saved object. A
    /// project save also moved app-wide keys, so the app-wide copy is read again.
    @MainActor
    func storeSettings(_ settings: AppSettings, projectRoot root: String?) {
        guard let root else {
            cachedSettings = settings
            return
        }
        cachedProjectSettings[root] = settings
        Task { _ = try? await self.refreshSettingsCache() }
    }

    /// The panes of the Settings family now speak for `scope` (see `ProjectHomeScope.scope`).
    @MainActor
    func bindProjectScope(_ scope: ProjectPaneScope) {
        if projectScopeRoot != scope.settingsRoot { projectScopeRoot = scope.settingsRoot }
        if projectScopeIsApp != scope.isApp { projectScopeIsApp = scope.isApp }
        if projectDataRoot != scope.dataRoot { projectDataRoot = scope.dataRoot }
    }

    /// Returns cached settings immediately when present; refreshes in the
    /// background unless `force`. Skeleton only needed when the cache is empty.
    func loadSettingsCached(
        force: Bool = false,
        projectRoot: String? = nil
    ) async -> (settings: AppSettings?, usedCache: Bool) {
        if !force, let cached = await MainActor.run(body: { cachedSettings(forProjectRoot: projectRoot) }) {
            Task { _ = try? await self.refreshSettingsCache(projectRoot: projectRoot) }
            return (cached, true)
        }
        do {
            let fresh = try await refreshSettingsCache(projectRoot: projectRoot)
            return (fresh, false)
        } catch {
            let fallback = await MainActor.run(body: { cachedSettings(forProjectRoot: projectRoot) })
            return (fallback, fallback != nil)
        }
    }

    @discardableResult
    func refreshSettingsCache(projectRoot: String? = nil) async throws -> AppSettings {
        try await settingsFlight.run(key: projectRoot ?? "", {
            let settings = try await self.getSettings(workspaceRoot: projectRoot)
            // Provider rows come from the runtime registry; an older runtime
            // without the method keeps the last list.
            var catalog: [ProviderInfo]?
            if projectRoot == nil { catalog = try? await self.listProviders() }
            return SettingsSnapshot(settings: settings, catalog: catalog)
        }, commit: { snapshot in
            if let projectRoot {
                self.cachedProjectSettings[projectRoot] = snapshot.settings
            } else {
                self.cachedSettings = snapshot.settings
            }
            if let catalog = snapshot.catalog { self.cachedProviderCatalog = catalog }
        }).settings
    }

    // MARK: - Switch origins

    func storeSwitchOrigins(_ wire: Any?, root: String?) async {
        guard wire != nil else { return }
        let origins = SwitchOrigins(wire: wire)
        await MainActor.run { if switchOrigins[root ?? ""] != origins { switchOrigins[root ?? ""] = origins } }
    }

    /// A switch changed (here or in the other runtime process): the lists and origins read again.
    @MainActor
    func refetchSwitches() async {
        invalidateMcpServersCache()
        skillListUpdateCount += 1
        _ = try? await listSkills()
    }

    /// The switches the open project overrides; empty at the app level and until a list has answered.
    @MainActor
    var currentSwitchOrigins: SwitchOrigins { switchOrigins[projectScopeRoot ?? ""] ?? SwitchOrigins() }

    // MARK: - MCP

    /// Where the MCP list is cached: the project on screen. A project switch must not show
    /// the previous project's servers.
    @MainActor
    private var mcpCacheRoot: String { projectScopeRoot ?? projectDataRoot ?? scope?.workspaceRoot ?? "" }

    /// The list for the project on screen.
    @MainActor
    var cachedMcpServers: [McpServerInfo]? {
        get { cachedMcpServersByRoot[mcpCacheRoot] }
        set { cachedMcpServersByRoot[mcpCacheRoot] = newValue }
    }

    /// A mutation may change the global list every project shows, so every root drops its copy.
    @MainActor
    func invalidateMcpServersCache() {
        cachedMcpServersByRoot = [:]
    }

    func loadMcpServersCached(force: Bool = false) async -> [McpServerInfo] {
        if !force, let cached = await MainActor.run(body: { cachedMcpServers }) {
            Task { _ = try? await self.refreshMcpServersCache() }
            return cached
        }
        if let fresh = try? await refreshMcpServersCache() {
            return fresh
        }
        return await MainActor.run { cachedMcpServers ?? [] }
    }

    @discardableResult
    func refreshMcpServersCache() async throws -> [McpServerInfo] {
        let root = mcpCacheRoot
        return try await mcpFlight.run(key: root, {
            try await self.listMcpServers()
        }, commit: { self.cachedMcpServersByRoot[root] = $0 })
    }

    // MARK: - Skills

    func loadSkillsCached(force: Bool = false) async -> [SkillState] {
        let version = await MainActor.run { currentState?.skillsVersion ?? 0 }
        let listCount = await MainActor.run { skillListUpdateCount }
        if !force,
           let cached = await MainActor.run(body: { cachedSkills }),
           await MainActor.run(body: {
               cachedSkillsVersion == version && cachedSkillsListUpdateCount == listCount
                   && cachedSkillsRoot == projectScopeRoot
           }) {
            return cached
        }
        if let fresh = try? await refreshSkillsCache() {
            return fresh
        }
        return await MainActor.run { cachedSkills ?? [] }
    }

    @discardableResult
    func refreshSkillsCache() async throws -> [SkillState] {
        let version = await MainActor.run { currentState?.skillsVersion ?? 0 }
        let listCount = await MainActor.run { skillListUpdateCount }
        let root = await MainActor.run { projectScopeRoot }
        return try await skillsFlight.run(key: SkillsFlightKey(version: version, listCount: listCount, root: root), {
            try await self.listSkills()
        }, commit: { skills in
            self.cachedSkills = skills
            self.cachedSkillsRoot = root
            self.cachedSkillsVersion = version
            self.cachedSkillsListUpdateCount = listCount
        })
    }

    // MARK: - Sessions

    @MainActor
    func invalidateSessionsCache() {
        cachedSessions = nil
        cachedSessionsListUpdateCount = -1
        cachedSessionsWorkspaceRoot = nil
        sessionsFlight.reset()
    }

    /// True when the session list cache matches the list counter **and** workspace scope.
    @MainActor
    func sessionsCacheIsFresh(workspaceRoot: String?) -> Bool {
        guard cachedSessions != nil else { return false }
        return cachedSessionsWorkspaceRoot == workspaceRoot
            && cachedSessionsListUpdateCount == sessionListUpdateCount
    }

    /// The cache key of the Chat tree's list of every project's chats. A folder path never equals it, so a
    /// Code list and the Chat tree never serve each other's rows.
    nonisolated static let allProjectsSessionsScope = "scope:all-projects"

    /// The one place the list's cache key is decided: the all-projects key, else the given or current folder.
    nonisolated static func sessionsScopeKey(allProjects: Bool, workspaceRoot: String?, current: String?) -> String? {
        if allProjects { return allProjectsSessionsScope }
        return workspaceRoot ?? current
    }

    func loadSessionsCached(
        force: Bool = false,
        workspaceRoot: String? = nil,
        allProjects: Bool = false
    ) async throws -> [SessionSummary] {
        let scope = Self.sessionsScopeKey(
            allProjects: allProjects,
            workspaceRoot: workspaceRoot,
            current: await MainActor.run { self.scope?.workspaceRoot }
        )
        if !force,
           await MainActor.run(body: { sessionsCacheIsFresh(workspaceRoot: scope) }),
           let cached = await MainActor.run(body: { cachedSessions }) {
            return cached
        }
        return try await refreshSessionsCache(force: force, workspaceRoot: scope, allProjects: allProjects)
    }

    @discardableResult
    func refreshSessionsCache(
        force: Bool = false,
        workspaceRoot: String? = nil,
        allProjects: Bool = false
    ) async throws -> [SessionSummary] {
        let scope = Self.sessionsScopeKey(
            allProjects: allProjects,
            workspaceRoot: workspaceRoot,
            current: await MainActor.run { self.scope?.workspaceRoot }
        )
        let listCount = await MainActor.run { sessionListUpdateCount }
        // Coalesce only non-forced refreshes onto an in-flight fetch. A forced
        // reload (new message / rename) must not reuse a response that
        // started before the disk write — that leaves the sidebar sorted by
        // outdated updatedAt until the next counter bump.
        return try await sessionsFlight.run(key: scope, forceFresh: force, {
            try await self.listSessions(allProjects: allProjects)
        }, commit: { sessions in
            self.cachedSessions = sessions
            self.cachedSessionsListUpdateCount = listCount
            self.cachedSessionsWorkspaceRoot = scope
        })
    }

    // MARK: - Memories

    @MainActor
    func invalidateMemoriesCache() {
        cachedMemories = nil
        cachedMemoryStats = nil
        cachedMemoryWorkspaceRoot = nil
        cachedMemorySearch = ""
    }

    @MainActor
    func memoriesCacheIsFresh(workspaceRoot: String?, search: String) -> Bool {
        guard cachedMemories != nil else { return false }
        return cachedMemoryWorkspaceRoot == workspaceRoot && cachedMemorySearch == search
    }

    func loadMemoriesCached(
        workspaceRoot: String?,
        search: String = "",
        force: Bool = false
    ) async throws -> (records: [MemoryRecord], stats: MemoryStats?) {
        if !force,
           await MainActor.run(body: { memoriesCacheIsFresh(workspaceRoot: workspaceRoot, search: search) }),
           let cached = await MainActor.run(body: { cachedMemories }) {
            let stats = await MainActor.run(body: { cachedMemoryStats })
            return (cached, stats)
        }
        return try await refreshMemoriesCache(workspaceRoot: workspaceRoot, search: search)
    }

    @discardableResult
    func refreshMemoriesCache(
        workspaceRoot: String? = nil,
        search: String = ""
    ) async throws -> (records: [MemoryRecord], stats: MemoryStats?) {
        let root = workspaceRoot
        let query = search
        return try await memoriesFlight.run(key: MemoriesFlightKey(root: root, search: query), {
            let records = try await self.listMemories(
                workspaceRoot: root,
                search: query.isEmpty ? nil : query
            )
            let stats = try? await self.getMemoryStats(workspaceRoot: root)
            return (records, stats)
        }, commit: { result in
            self.cachedMemories = result.records
            self.cachedMemoryStats = result.stats
            self.cachedMemoryWorkspaceRoot = root
            self.cachedMemorySearch = query
        })
    }
}
