import SwiftUI

/// The drawer's search results: one query over chats, projects and files, searched as you type (debounced).
/// The scope narrows it to all chats or the archive.
struct DrawerSearchResults: View {
    let query: String
    @Binding var scope: CompanionSearchScope
    let onOpenProject: (String) -> Void
    @EnvironmentObject private var api: CompanionAPI
    @Environment(\.chatShell) private var shell
    @State private var result = CompanionSearchResult()
    @State private var failed = false
    @State private var settled = false

    /// Waits for a pause in typing, like the Mac's inputs.
    private static let debounce: Duration = .milliseconds(300)

    private struct Request: Equatable { let query: String; let scope: CompanionSearchScope }

    var body: some View {
        List {
            Picker("Scope", selection: $scope) {
                Text("All").tag(CompanionSearchScope.all)
                Text("Archived").tag(CompanionSearchScope.archived)
            }
            .pickerStyle(.segmented)
            .drawerRow(top: CompanionSpace.s4, bottom: CompanionSpace.s4)
            if !result.chats.isEmpty {
                Section {
                    ChatGroupHeaderRow(title: String(localized: "Chats"))
                    ForEach(result.chats) { chatRow($0) }
                }
            }
            if !result.projects.isEmpty {
                Section {
                    ChatGroupHeaderRow(title: String(localized: "Projects"))
                    ForEach(result.projects) { projectRow($0) }
                }
            }
            if !result.artifacts.isEmpty {
                Section {
                    ChatGroupHeaderRow(title: String(localized: "Files"))
                    ForEach(result.artifacts) { fileRow($0) }
                }
            }
        }
        .drawerList()
        .overlay { placeholder }
        .task(id: Request(query: query, scope: scope)) { await run() }
    }

    private func run() async {
        // A new query or scope never shows the previous one's results or its verdict while it debounces.
        result = CompanionSearchResult()
        failed = false
        settled = false
        let trimmed = query.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else { return }
        try? await Task.sleep(for: Self.debounce)
        guard !Task.isCancelled else { return }
        let found = await api.searchEverything(query: trimmed, scope: scope)
        guard !Task.isCancelled else { return }
        failed = found == nil
        result = found ?? CompanionSearchResult()
        settled = true
    }

    @ViewBuilder
    private var placeholder: some View {
        if failed {
            CompanionEmptyState(title: Text("Search is unavailable"), systemImage: "wifi.exclamationmark")
        } else if settled && result.isEmpty {
            CompanionEmptyState(title: Text("No results"), systemImage: "magnifyingglass")
        }
    }

    private func session(for hit: CompanionSearchHit, id: String) -> SessionSummary {
        api.sessions.first { $0.id == id } ?? .agentRun(id: id, title: hit.kind == "chat" ? hit.title : hit.subtitle)
    }

    private func chatRow(_ hit: CompanionSearchHit) -> some View {
        hitButton(opens: { shell.openChat(session(for: hit, id: hit.id)) }) {
            hitLabel(title: hit.title,
                     badge: hit.archived ? String(localized: "Archived") : nil, date: hit.date)
        }
    }

    @ViewBuilder
    private func fileRow(_ hit: CompanionSearchHit) -> some View {
        if let chatId = hit.chatId {
            hitButton(opens: { shell.openChat(session(for: hit, id: chatId)) }) {
                hitLabel(title: hit.title, badge: nil, date: hit.date)
            }
        } else {
            hitLabel(title: hit.title, badge: nil, date: hit.date).searchHitRow()
        }
    }

    private func projectRow(_ hit: CompanionSearchHit) -> some View {
        hitButton(opens: { onOpenProject(hit.id) }) {
            hitLabel(title: hit.title, badge: nil)
        }
    }

    private func hitButton<Label: View>(opens: @escaping () -> Void, @ViewBuilder label: () -> Label) -> some View {
        Button {
            Haptics.selection()
            opens()
        } label: {
            label().contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .searchHitRow()
    }

    private func hitLabel(title: String, badge: String?, date: Date? = nil) -> some View {
        HStack(spacing: CompanionSpace.s8) {
            Text(CompanionSearchHighlight.attributed(title, query: query))
                .companionFont(CompanionTheme.chrome(DrawerMetrics.titleSize))
                .foregroundStyle(CompanionTheme.ink)
                .lineLimit(1)
            Spacer(minLength: CompanionSpace.s8)
            if let badge {
                Text(badge)
                    .companionFont(CompanionTheme.chrome(CompanionType.badge, weight: .medium))
                    .foregroundStyle(CompanionTheme.inkMuted)
            }
            if let date {
                Text(ChatAge.text(for: date))
                    .monospacedDigit()
                    .companionFont(CompanionTheme.chrome(CompanionType.caption))
                    .foregroundStyle(CompanionTheme.railInk)
            }
        }
        .hitTarget()
    }
}

private extension View {
    /// The chat list's row form, a little taller than its 44 pt hit target.
    func searchHitRow() -> some View {
        padding(.vertical, CompanionSpace.s2).drawerRow()
    }
}
