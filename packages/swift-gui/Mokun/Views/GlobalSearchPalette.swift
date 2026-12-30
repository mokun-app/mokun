import SwiftUI

// The card the palette host (`GlobalSearchHost`) presents, built from the shared
// `PaletteCard` pieces. Tauri twin: `features/search/SearchPalette.tsx`.

/// The palette card: the search field, a filter row (kind tabs, scope), then grouped,
/// keyboard-navigable rows. ↑↓ move, Return opens, ⌘Return runs an automation, Tab / Shift-Tab cycle the
/// scope, ⌘1–3 jump to Chats / Projects / Files, ⌘⌫ archives the chat row, Esc closes.
struct GlobalSearchPalette: View {
    /// The served workspace's name (the middle scope); nil hides that scope.
    let workspaceName: String?
    /// The Chat tab is open: the only place an incognito chat can start.
    var offersIncognito = false
    /// A new chat can start from here: the "Ask Mokun" row exists.
    var offersAsk = false
    /// A code project is open: the text of its files can be searched.
    var offersText = false
    @Binding var kind: GlobalSearchKindFilter
    let onOpen: (GlobalSearchCatalog.Row) -> Void
    let onRun: (GlobalSearchAutomation) -> Void
    let onDismiss: () -> Void

    /// What one runtime request depends on; a change re-queries.
    private struct SearchKey: Equatable {
        var query: String
        var scope: GlobalSearchScope
        var kind: GlobalSearchKindFilter
    }

    /// The last "All" answer: where the tab totals come from, valid for its own query and scope.
    private struct TotalsSnapshot {
        var query: String
        var scope: GlobalSearchScope
        var result: GlobalSearchResult
    }

    @Environment(MokunAPIService.self) private var apiService
    @Environment(MokunAppState.self) private var appState
    @State private var query = ""
    @State private var result = GlobalSearchResult.empty
    @State private var lines = WorkspaceTextMatches()
    /// The tab `result` was requested for: its layout (caps, "Show all") follows the answer, not the click.
    @State private var answeredKind = GlobalSearchKindFilter.all
    @State private var totals: TotalsSnapshot?
    /// What exists, from the last answer that carried it; it stays across queries of one opening.
    @State private var inventory: GlobalSearchInventory?
    @State private var automations: [GlobalSearchAutomation] = []
    @State private var selected = 0
    @State private var isSearching = false
    @State private var errorMessage: String?
    /// The first request of an opening re-lists on the runtime; keystrokes reuse it.
    @State private var needsFresh = true

    private var trimmedQuery: String { query.trimmingCharacters(in: .whitespacesAndNewlines) }
    private var scopes: [GlobalSearchScope] { GlobalSearchScope.available(hasWorkspace: workspaceName != nil, inventory: inventory) }
    /// The requested scope while it is offered, else the first that is (no archive yet, nothing outside the workspace).
    private var scope: GlobalSearchScope { GlobalSearchScope.shown(appState.searchScope, in: scopes) }
    private var offeredKinds: [GlobalSearchKindFilter] { GlobalSearchKindFilter.offered(inventory, text: offersText) }
    /// The archive only holds chats: its tabs are hidden, so the request is "All"; so it is for a tab that no longer exists.
    private var activeKind: GlobalSearchKindFilter { scope == .archived ? .all : kind.shown(in: offeredKinds) }
    /// The files of one project have no scope to pick.
    private var offeredScopes: [GlobalSearchScope] { activeKind == .text ? [] : scopes }
    private var searchKey: SearchKey { SearchKey(query: trimmedQuery, scope: scope, kind: activeKind) }

    private var rows: [GlobalSearchCatalog.Row] {
        if answeredKind == .text { return GlobalSearchCatalog.rows(lines) }
        var extras = GlobalSearchCatalog.Extras()
        if scope == .all { extras.commands = GlobalSearchCatalog.commands(matching: trimmedQuery, offersIncognito: offersIncognito) }
        if !trimmedQuery.isEmpty, scope != .archived, answeredKind == .all {
            extras.automations = GlobalSearchCatalog.automations(matching: trimmedQuery, in: automations)
            extras.settings = SettingsSearchIndex.hits(matching: trimmedQuery)
            extras.ask = offersAsk ? trimmedQuery : nil
        }
        return GlobalSearchCatalog.rows(result, tab: answeredKind, extras: extras)
    }

    /// The tab totals, while they belong to what is typed.
    private var tabTotals: GlobalSearchResult? {
        guard let totals, totals.query == trimmedQuery, totals.scope == scope, !totals.result.totals.isEmpty else { return nil }
        return totals.result
    }

    var body: some View {
        let rows = self.rows
        PaletteCard {
            searchField
            GlobalSearchFilterBar(
                scope: Binding(get: { scope }, set: { appState.searchScope = $0 }),
                kind: Binding(get: { activeKind }, set: { kind = $0 }),
                scopes: offeredScopes,
                kinds: offeredKinds,
                workspaceName: workspaceName,
                totals: tabTotals
            )
            MokunDivider(strength: .section)
            results(rows: rows)
            MokunDivider(strength: .section)
            GlobalSearchFooter(slot: footerSlot(rows), scopeSwitch: GlobalSearchScope.showsControl(offeredScopes))
        }
        .task(id: searchKey) { await search(searchKey) }
        .task { await loadAutomations() }
    }

    /// The keys read `rows` when they are pressed: the field may still hold the actions of an earlier answer.
    private var searchField: some View {
        PaletteSearchField(
            placeholder: placeholder,
            text: $query,
            isSearching: isSearching,
            onKey: handle,
            onSubmit: { open(at: selected, in: rows) },
            onExit: onDismiss
        )
    }

    private var placeholder: LocalizedStringKey {
        if activeKind == .text { return LocalizedStringKey("Search in files") }
        return scope == .archived ? LocalizedStringKey("Search archived chats") : LocalizedStringKey("Search chats, projects and files…")
    }

    private func handle(_ press: KeyPress) -> KeyPress.Result {
        switch press.key {
        case .downArrow: move(1, count: rows.count)
        case .upArrow: move(-1, count: rows.count)
        case .tab:
            guard !offeredScopes.isEmpty else { return .handled }
            appState.searchScope = scope.cycled(hasWorkspace: workspaceName != nil, inventory: inventory, backward: press.modifiers.contains(.shift))
        case .delete:
            guard press.phase == .down, press.modifiers.contains(.command), let hit = archivableHit(in: rows) else { return .ignored }
            archive(hit)
        case .return:
            guard press.phase == .down, press.modifiers.contains(.command), let automation = automation(in: rows) else { return .ignored }
            onRun(automation)
        default:
            guard press.modifiers.contains(.command),
                  let key = press.characters.first,
                  let group = GlobalSearchCatalog.jumpGroups[key] else { return .ignored }
            if let index = GlobalSearchCatalog.firstIndex(of: group, in: rows) { selected = index }
        }
        return .handled
    }

    @ViewBuilder
    private func results(rows: [GlobalSearchCatalog.Row]) -> some View {
        if let errorMessage {
            GlobalSearchError(message: errorMessage) { Task { await search(searchKey, forceFresh: true) } }
        } else if let message = emptyMessage(rows: rows) {
            PaletteMessage(text: message)
        } else {
            PaletteResults(selectedId: rows.indices.contains(selected) ? rows[selected].id : nil) {
                if hasNoResults(rows: rows) {
                    GlobalSearchNoResults(query: trimmedQuery, scope: activeKind == .text ? .workspace : scope, workspaceName: workspaceName, canSearchEverywhere: scopes.contains(.all)) {
                        appState.searchScope = .all
                        if kind == .text { kind = .all }
                    }
                }
                ForEach(Array(rows.enumerated()), id: \.element.id) { index, row in
                    if index == 0 || rows[index - 1].group != row.group, row.group != .ask, row.group != .lines {
                        PaletteGroupHeader(
                            title: row.group.title(isRecent: trimmedQuery.isEmpty),
                            isFirst: index == 0,
                            keycap: GlobalSearchCatalog.jumpKey(of: row.group).map { "⌘\($0)" }
                        )
                    }
                    GlobalSearchRow(row: row, isSelected: index == selected, scope: scope) { restore(row) }
                        .id(row.id)
                        .onPalettePointerMove { selected = index }
                        .mokunTapAction(takesFocus: false) { open(at: index, in: rows) }
                }
            }
            // The answer for the last keystroke is still on its way: keep what is there, quieter.
            .opacity(isSearching && !rows.isEmpty ? MokunOpacity.dimmed : 1)
            .animation(MokunMotion.quick, value: isSearching)
        }
    }

    /// A typed query that matched nothing but the "Ask Mokun" row.
    private func hasNoResults(rows: [GlobalSearchCatalog.Row]) -> Bool {
        !isSearching && !trimmedQuery.isEmpty && rows.allSatisfy { $0.group == .ask }
    }

    /// The plain message of an empty list without a query.
    private func emptyMessage(rows: [GlobalSearchCatalog.Row]) -> String? {
        guard rows.isEmpty, !isSearching, trimmedQuery.isEmpty else { return nil }
        if activeKind == .text { return String(localized: "Type to find text in this project’s files.") }
        return scope == .archived
            ? String(localized: "No archived chats")
            : String(localized: "No chats, projects or files yet.")
    }

    private func footerSlot(_ rows: [GlobalSearchCatalog.Row]) -> GlobalSearchFooter.Slot {
        if archivableHit(in: rows) != nil { return .archive }
        return automation(in: rows) != nil ? .run : .none
    }

    private func move(_ delta: Int, count: Int) {
        guard count > 0 else { return }
        selected = (selected + delta + count) % count
    }

    private func open(at index: Int, in rows: [GlobalSearchCatalog.Row]) {
        guard rows.indices.contains(index) else { return }
        if case .showAll(let group, _, _) = rows[index].content {
            kind = GlobalSearchCatalog.tab(for: group)
            return
        }
        onOpen(rows[index])
    }

    /// The highlighted row's automation: the target of ⌘↵.
    private func automation(in rows: [GlobalSearchCatalog.Row]) -> GlobalSearchAutomation? {
        guard rows.indices.contains(selected), case .automation(let automation) = rows[selected].content else { return nil }
        return automation
    }

    /// The highlighted row's chat when it is a live (not archived) one: the target of ⌘⌫.
    private func archivableHit(in rows: [GlobalSearchCatalog.Row]) -> GlobalSearchHit? {
        guard rows.indices.contains(selected), case .hit(let hit) = rows[selected].content,
              hit.kind == .chat, !hit.archived else { return nil }
        return hit
    }

    /// ⌘⌫: archive the chat on the runtime, say so with an Undo, and list again.
    private func archive(_ hit: GlobalSearchHit) {
        let id = hit.sessionId ?? hit.hitId
        Task {
            do {
                _ = try await apiService.setSessionArchived(id: id, archived: true)
                apiService.invalidateSessionsCache()
                appState.showToast(
                    String(localized: "\u{201C}\(hit.title)\u{201D} archived"),
                    isError: false,
                    actionTitle: String(localized: "Undo")
                ) {
                    Task {
                        _ = try? await apiService.setSessionArchived(id: id, archived: false)
                        apiService.invalidateSessionsCache()
                    }
                }
            } catch {
                appState.showToast(String(localized: "Could not update chat — \(error.localizedDescription)"), isError: true)
            }
            await search(searchKey, forceFresh: true)
        }
    }

    /// An archived chat's Restore: un-archive on the runtime, then list again.
    private func restore(_ row: GlobalSearchCatalog.Row) {
        guard case .hit(let hit) = row.content, hit.kind == .chat else { return }
        Task {
            do {
                _ = try await apiService.setSessionArchived(id: hit.sessionId ?? hit.hitId, archived: false)
                apiService.invalidateSessionsCache()
            } catch {
                appState.showToast(String(localized: "Could not update chat — \(error.localizedDescription)"), isError: true)
            }
            await search(searchKey, forceFresh: true)
        }
    }

    /// The automations of the project list the Automations page shows, read once per opening.
    private func loadAutomations() async {
        let agents: [AgentSummary]?
        if appState.surfaceMode.capabilities.showsChatProjects {
            agents = try? await apiService.listAgentsOfEveryProject()
        } else {
            agents = try? await apiService.listAgents()
        }
        automations = (agents ?? []).map(GlobalSearchAutomation.init)
    }

    private func search(_ key: SearchKey, forceFresh: Bool = false) async {
        let opening = needsFresh || forceFresh
        isSearching = true
        if !opening {
            try? await Task.sleep(for: .milliseconds(120))
            guard !Task.isCancelled else { return }
        }
        do {
            if key.kind == .text {
                let found = key.query.isEmpty ? WorkspaceTextMatches() : try await apiService.searchWorkspaceText(
                    query: key.query, root: apiService.chatFileRoot, limit: GlobalSearchKindFilter.tabLimit
                )
                guard !Task.isCancelled else { return }
                needsFresh = false
                lines = found
                return settle(.text, error: found.error)
            }
            let next = try await apiService.searchEverything(
                query: key.query,
                fresh: opening,
                scope: key.scope,
                kinds: key.kind.kinds,
                limit: key.kind == .all ? nil : GlobalSearchKindFilter.tabLimit
            )
            guard !Task.isCancelled else { return }
            needsFresh = false
            result = next
            if let known = next.inventory { inventory = known }
            if key.kind == .all { totals = TotalsSnapshot(query: key.query, scope: key.scope, result: next) }
            settle(key.kind, error: nil)
        } catch {
            guard !Task.isCancelled else { return }
            needsFresh = false
            settle(answeredKind, error: error.localizedDescription)
        }
    }

    private func settle(_ kind: GlobalSearchKindFilter, error: String?) {
        answeredKind = kind
        errorMessage = error
        selected = 0
        isSearching = false
    }
}
