import SwiftUI

/// `query:line` parsing for quick open (`app.ts:42` jumps to line 42).
/// Splits `name:line`, `name:line:column` and `name:line-line`.
enum QuickOpenQuery {
    static func parse(_ raw: String) -> (query: String, line: Int?) {
        let trimmed = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        guard let match = trimmed.firstMatch(of: /:([0-9]+)(?:[:-][0-9]+)?$/),
              let line = Int(match.1), line > 0 else { return (trimmed, nil) }
        return (String(trimmed[..<match.range.lowerBound]), line)
    }
}

/// Hosts the ⌘P palette over the whole window (code mode only).
struct WorkspaceQuickOpenHost: View {
    @Environment(MokunAppState.self) private var appState
    @Environment(MokunAPIService.self) private var apiService
    @Environment(WorkspaceEditorStore.self) private var editorStore
    @State private var isPresented = false

    private var workspaceRoot: String? {
        guard appState.surfaceMode == .code,
              let root = apiService.scope?.filesRoot, !root.isEmpty else { return nil }
        return root
    }

    var body: some View {
        ZStack(alignment: .top) {
            if isPresented, let workspaceRoot {
                Color.clear
                    .ignoresSafeArea()
                    .mokunDismissScrim { isPresented = false }
                QuickOpenPalette(
                    workspaceRoot: workspaceRoot,
                    recentPaths: editorStore.recentPaths.filter { $0 != editorStore.activeTab?.relativePath },
                    onOpen: { path, line, pinned in
                        isPresented = false
                        appState.dismissModal()
                        editorStore.openFile(workspaceRoot: workspaceRoot, relativePath: path, pinned: pinned, lines: line.map { $0...$0 })
                    },
                    onDismiss: { isPresented = false }
                )
                .padding(.top, 96)
                .transition(.opacity.combined(with: .scale(scale: 0.98, anchor: .top)))
            }
        }
        .animation(MokunMotion.quick, value: isPresented)
        .holdsShellBackdrop(isPresented && workspaceRoot != nil)
        .onReceive(NotificationCenter.default.publisher(for: .mokunQuickOpen)) { _ in
            guard workspaceRoot != nil else { return }
            isPresented.toggle()
        }
    }
}

private struct QuickOpenPalette: View {
    let workspaceRoot: String
    let recentPaths: [String]
    let onOpen: (_ path: String, _ line: Int?, _ pinned: Bool) -> Void
    let onDismiss: () -> Void

    @Environment(MokunAPIService.self) private var apiService
    @State private var query = ""
    @State private var hits: [WorkspaceFileSearchHit] = []
    @State private var selected = 0
    @State private var isSearching = false
    @State private var searchFailed = false

    private var parsed: (query: String, line: Int?) { QuickOpenQuery.parse(query) }

    /// Recent files while the query is empty, ranked hits otherwise.
    private var items: [WorkspaceFileSearchHit] {
        if parsed.query.isEmpty {
            return recentPaths.prefix(12).map { WorkspaceFileSearchHit(path: $0, score: 0, positions: []) }
        }
        return hits
    }

    var body: some View {
        PaletteCard {
            PaletteSearchField(
                placeholder: "Go to file… (append :line to jump)",
                text: $query,
                isSearching: isSearching,
                onKey: handle,
                onSubmit: { openSelected(pinned: true) },
                onExit: onDismiss
            )
            if !items.isEmpty {
                MokunDivider(strength: .section)
                PaletteResults(selectedId: items.indices.contains(selected) ? items[selected].id : nil) {
                    if parsed.query.isEmpty {
                        PaletteGroupHeader(title: String(localized: "Recently opened"), isFirst: true)
                    }
                    ForEach(Array(items.enumerated()), id: \.element.id) { index, hit in
                        row(hit, isSelected: index == selected)
                            .id(hit.id)
                            .onPalettePointerMove { selected = index }
                            .mokunTapAction(takesFocus: false) { selected = index; openSelected(pinned: true) }
                    }
                }
            } else if !parsed.query.isEmpty && !isSearching {
                MokunDivider(strength: .section)
                PaletteMessage(
                    text: searchFailed
                        ? String(localized: "Search is unavailable — is the runtime running?")
                        : String(localized: "No matching files")
                )
            }
            MokunDivider(strength: .section)
            PaletteFooter(hints: [Text("↑↓ Navigate"), Text("↵ Open")])
        }
        .task(id: parsed.query) { await search(parsed.query) }
    }

    private func handle(_ press: KeyPress) -> KeyPress.Result {
        switch press.key {
        case .downArrow: move(1)
        case .upArrow: move(-1)
        default: return .ignored
        }
        return .handled
    }

    private func row(_ hit: WorkspaceFileSearchHit, isSelected: Bool) -> some View {
        PaletteRow(isSelected: isSelected) {
            MokunIconTile(systemImage: WorkspaceFileTreeBuilder.fileIcon(for: hit.name), size: MokunControlSize.compactIcon)
        } content: {
            HStack(spacing: 8) {
                Text(QuickOpenHighlight.attributed(
                    hit.name,
                    positions: hit.positions,
                    offset: hit.path.utf16.count - hit.name.utf16.count
                ))
                .font(MokunType.chrome(MokunType.body, weight: .medium))
                .foregroundStyle(MokunTheme.ink)
                .lineLimit(1)
                Text(hit.directory)
                    .font(MokunType.chrome(MokunType.caption))
                    .foregroundStyle(MokunTheme.inkMuted)
                    .lineLimit(1)
                    .truncationMode(.head)
            }
        } trailing: {
            if isSelected, let line = parsed.line {
                Text("Line \(String(line))")
                    .font(MokunType.chrome(MokunType.badge, weight: .semibold))
                    .foregroundStyle(MokunTheme.accent)
            }
        }
    }

    private func move(_ delta: Int) {
        guard !items.isEmpty else { return }
        selected = min(max(0, selected + delta), items.count - 1)
    }

    private func openSelected(pinned: Bool) {
        guard items.indices.contains(selected) else { return }
        onOpen(items[selected].path, parsed.line, pinned)
    }

    private func search(_ text: String) async {
        selected = 0
        guard !text.isEmpty else {
            hits = []
            searchFailed = false
            isSearching = false
            return
        }
        isSearching = true
        try? await Task.sleep(for: .milliseconds(60))
        guard !Task.isCancelled else { return }
        let results = try? await apiService.searchWorkspaceFiles(query: text, limit: 50, root: apiService.chatFileRoot)
        guard !Task.isCancelled else { return }
        searchFailed = results == nil
        hits = results ?? []
        selected = 0
        isSearching = false
    }
}

extension Notification.Name {
    static let mokunQuickOpen = Notification.Name("mokunQuickOpen")
}
