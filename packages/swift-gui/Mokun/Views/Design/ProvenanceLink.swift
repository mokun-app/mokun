import SwiftUI

/// The `provenance` chip of the Design preview and Canvas bars: where the shown page was copied from, in
/// plain words ("From your chat “Pitch Q4”"), that the other side has a newer version ("Newer version in
/// “Pitch Q4” · View") or changed ("Changed in Design · View"). A click leads to the other side; a source
/// that is no longer reachable says so and is no button. A copy also offers "Disconnect" in the chip's
/// menu. A "Newer version" chip opens the take-over sheet, and its menu keeps the way to the source.
/// Mirrors Tauri `ProvenanceChip.tsx`.
struct ProvenanceLink: View {
    let lineage: ArtifactLineage?
    let facts: ArtifactLineageFacts?
    /// The chat and ref the page is listed under, to cut its link.
    let sessionId: String?
    let ref: String?
    /// Shows a page of the same chat (the variant "Keep both" wrote).
    var openPage: ((String) -> Void)?

    @State private var takeOver: TakeOverSheetStore?

    @Environment(MokunAppState.self) private var appState
    @Environment(MokunAPIService.self) private var apiService
    @Environment(RuntimeManager.self) private var runtimeManager
    @Environment(RecentProjectsStore.self) private var recentProjects
    @Environment(ChatProjectStore.self) private var chatProjects
    @Environment(ChatCanvasStore.self) private var canvasStore
    @Environment(DesignTabStore.self) private var designStore: DesignTabStore?

    /// The widest the words get; the tooltip and accessible name keep them whole.
    private static let maxWidth: CGFloat = 200

    private var provenance: ArtifactProvenance? {
        ArtifactProvenance.chip(lineage: lineage, facts: facts, world: .init(
            chatProjectIds: Set(chatProjects.projects.filter { $0.design == nil }.map(\.id)),
            designProjectIds: Set(chatProjects.projects.filter { $0.design != nil }.map(\.id)),
            activeChatProjectId: chatProjects.activeProject?.id,
            folderExists: { path in
                var isDirectory: ObjCBool = false
                return FileManager.default.fileExists(atPath: path, isDirectory: &isDirectory) && isDirectory.boolValue
            }
        ))
    }

    var body: some View {
        if let provenance {
            Group {
                if let route = provenance.route {
                    reachable(provenance.text, route: route, state: provenance.state)
                } else {
                    unreachable(provenance.text)
                }
            }
            .mokunSheet(item: $takeOver) { store in
                TakeOverSheet(store: store) { closeTakeOver(store) }
            }
        }
    }

    /// The sheet is closed (an answer landed, or "Not now"); "Keep both" shows the variant it wrote.
    private func closeTakeOver(_ store: TakeOverSheetStore) {
        takeOver = nil
        if let variant = store.variantRef { openPage?(variant) }
    }

    private func openTakeOver(_ target: (sessionId: String, ref: String)) {
        guard let lineage else { return }
        takeOver = TakeOverSheetStore(
            sessionId: target.sessionId, ref: target.ref,
            from: ArtifactProvenance.text(for: lineage.source), provider: apiService)
    }

    private func follow(_ route: ArtifactProvenance.Route) {
        ChatHitRouter(
            appState: appState, apiService: apiService, runtimeManager: runtimeManager,
            recentProjects: recentProjects, chatProjects: chatProjects, designStore: designStore
        ).follow(route, canvasStore: canvasStore)
    }

    /// Only a copy can be disconnected; the page's chat and ref say which.
    private var disconnectTarget: (sessionId: String, ref: String)? {
        guard lineage != nil, let sessionId, let ref else { return nil }
        return (sessionId, ref)
    }

    @ViewBuilder
    private func reachable(_ text: String, route: ArtifactProvenance.Route, state: ArtifactProvenance.State) -> some View {
        let symbol = state == .changed ? "arrow.triangle.2.circlepath" : "doc.on.doc"
        if let target = disconnectTarget {
            let takingOver = state == .newer
            MokunToolbarLabelMenu(
                title: .verbatim(text), systemImage: symbol, help: .verbatim(text),
                maxTitleWidth: Self.maxWidth,
                primaryAction: { if takingOver { openTakeOver(target) } else { follow(route) } }
            ) {
                if takingOver { Button("Show the original") { follow(route) } }
                Button("Disconnect") { disconnect(target) }
            }
        } else {
            MokunToolbarLabelButton(title: .verbatim(text), systemImage: symbol, help: .verbatim(text)) { follow(route) }
                .lineLimit(1)
                .frame(maxWidth: Self.maxWidth)
        }
    }

    @ViewBuilder
    private func unreachable(_ text: String) -> some View {
        if let target = disconnectTarget {
            MokunToolbarLabelMenu(
                title: .verbatim(text), systemImage: nil, help: .verbatim(text), maxTitleWidth: Self.maxWidth
            ) {
                Button("Disconnect") { disconnect(target) }
            }
        } else {
            McpScopeBadge(title: text, tint: MokunTheme.inkMuted)
                .lineLimit(1)
                .frame(maxWidth: Self.maxWidth)
                .help(text)
                .accessibilityLabel(text)
        }
    }

    private func disconnect(_ target: (sessionId: String, ref: String)) {
        runtimeManager.runReporting(String(localized: "Could not disconnect the page")) { [apiService] in
            try await apiService.disconnectArtifactCopy(sessionId: target.sessionId, ref: target.ref)
        }
    }
}
