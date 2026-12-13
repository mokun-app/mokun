import SwiftUI

/// The Archive page: every archived chat of every project, filterable by
/// project, restorable one by one or in bulk, and in Chat the archived projects above them. A row opens the chat through the
/// palette's routing (`ChatHitRouter`).
struct ArchivePage: View {
    @Environment(MokunAppState.self) private var appState
    @Environment(MokunAPIService.self) private var apiService
    @Environment(RuntimeManager.self) private var runtimeManager
    @Environment(RecentProjectsStore.self) private var recentProjects
    @Environment(ChatProjectStore.self) private var chatProjects
    @Environment(DesignTabStore.self) private var designStore: DesignTabStore?
    @State private var model = ArchiveViewModel()

    private var router: ChatHitRouter {
        ChatHitRouter(
            appState: appState,
            apiService: apiService,
            runtimeManager: runtimeManager,
            recentProjects: recentProjects,
            chatProjects: chatProjects,
            designStore: designStore
        )
    }

    /// Reloads when the runtime's chat list changes (an archive, restore or delete anywhere).
    private var trigger: Int { apiService.sessionListUpdateCount &+ (apiService.isConnected ? 1 : 0) }

    var body: some View {
        ChatDestinationScaffold(title: String(localized: "archive.title")) {
            Button {
                NotificationCenter.default.post(name: .mokunSearchEverything, object: GlobalSearchScope.archived)
            } label: {
                HStack(spacing: 8) {
                    Text("Search archive")
                    Text(MokunHotKeys.displayLabel(for: .searchEverything))
                        .foregroundStyle(MokunTheme.inkMuted)
                }
            }
            .buttonStyle(MokunSecondaryButtonStyle())
            .disabled(!apiService.isConnected)
        } content: {
            if !archivedProjects.isEmpty {
                section(String(localized: "Projects"), showsTitle: showsChats) { ArchivedProjectsSection(projects: archivedProjects) }
            }
            if showsChats {
                section(String(localized: "Chats"), showsTitle: !archivedProjects.isEmpty) {
                    projectChips
                    bulkBar
                    content
                }
            }
        }
        .task(id: trigger) { await model.load(apiService: apiService, fresh: true) }
        .mokunAlert(
            LocalizedStringResource("Delete \(model.selectedHits.count) chats?"),
            action: .sessionDelete,
            isPresented: $model.showDeleteAlert
        ) {
            Button("Delete", role: .destructive) { model.deleteSelected(apiService: apiService, appState: appState) }
            Button("Cancel", role: .cancel) {}
        } message: {
            Text("The selected chats will be permanently deleted. This cannot be undone.")
        }
    }

    private var archivedProjects: [ChatProject] { appState.archivedProjectsShown(in: chatProjects) }

    /// With no archived chat the page is the projects alone; the empty state shows only when both are empty.
    private var showsChats: Bool {
        archivedProjects.isEmpty || !model.hits.isEmpty || model.isLoading || model.loadError != nil
    }

    private func section<Body: View>(_ title: String, showsTitle: Bool, @ViewBuilder body: () -> Body) -> some View {
        VStack(alignment: .leading, spacing: 12) {
            if showsTitle {
                Text(title)
                    .font(MokunType.chrome(MokunType.body, weight: .semibold))
                    .foregroundStyle(MokunTheme.ink)
                    .accessibilityAddTraits(.isHeader)
            }
            body()
        }
    }

    // MARK: Filters and bulk bar

    @ViewBuilder
    private var projectChips: some View {
        let names = model.projectNames
        if names.count > 1 {
            MokunHorizontalStrip {
                HStack(spacing: 8) {
                    DesignChoiceChip(title: String(localized: "All projects"), isSelected: model.projectFilter == nil) {
                        model.projectFilter = nil
                    }
                    ForEach(names, id: \.self) { name in
                        DesignChoiceChip(title: name, isSelected: model.projectFilter == name) {
                            model.projectFilter = model.projectFilter == name ? nil : name
                        }
                    }
                }
            }
        }
    }

    private var bulkBar: some View {
        let count = model.selection.count
        // Always laid out: a bar that appears on the first pick would push every row down under the cursor.
        return HStack(spacing: 12) {
            Text("\(count) selected")
                .font(MokunType.chrome(MokunType.body, weight: .medium))
                .foregroundStyle(MokunTheme.ink)
            Spacer(minLength: 0)
            Button("Restore") {
                model.restore(model.selectedHits, apiService: apiService, appState: appState)
            }
            .buttonStyle(MokunSecondaryButtonStyle(size: .compact))
            Button("Delete…") { model.showDeleteAlert = true }
                .buttonStyle(MokunSecondaryButtonStyle(size: .compact))
        }
        .opacity(count > 0 ? 1 : 0)
        .allowsHitTesting(count > 0)
        .accessibilityHidden(count == 0)
    }

    // MARK: List

    @ViewBuilder
    private var content: some View {
        let rows = model.visible
        if model.isLoading && model.hits.isEmpty {
            MokunListSkeleton(rows: 4, rowHeight: 44)
        } else if let error = model.loadError, model.hits.isEmpty {
            MokunEmptyState(
                title: "Couldn't load the archive",
                message: .verbatim(error),
                systemImage: "exclamationmark.triangle",
                scale: .panel
            ) {
                Button("Retry") { Task { await model.load(apiService: apiService, fresh: true) } }
                    .buttonStyle(MokunSecondaryButtonStyle())
            }
        } else if rows.isEmpty {
            MokunEmptyState(
                title: "No archived chats",
                systemImage: "archivebox",
                scale: .panel
            )
        } else {
            LazyVStack(spacing: 2) {
                ForEach(rows) { hit in
                    ArchiveRow(
                        hit: hit,
                        isSelected: Binding(
                            get: { model.selection.contains(hit.id) },
                            set: { isOn in
                                if isOn { model.selection.insert(hit.id) } else { model.selection.remove(hit.id) }
                            }
                        ),
                        onOpen: { router.openChat(sessionId: hit.sessionId ?? hit.hitId, projectId: hit.projectId) },
                        onRestore: { model.restore([hit], apiService: apiService, appState: appState) }
                    )
                }
            }
        }
    }
}

/// One archived chat: checkbox, title over project and archive date, Restore.
private struct ArchiveRow: View {
    let hit: GlobalSearchHit
    @Binding var isSelected: Bool
    let onOpen: () -> Void
    let onRestore: () -> Void
    @State private var isHovered = false

    private var detail: String {
        let date = (hit.archivedAt ?? hit.modifiedAt) > 0
            ? sidebarSessionDateLabel(for: Date(timeIntervalSince1970: (hit.archivedAt ?? hit.modifiedAt) / 1000))
            : nil
        return [hit.projectName, date].compactMap { $0?.nilIfEmpty }.joined(separator: " · ")
    }

    var body: some View {
        let shape = RoundedRectangle(cornerRadius: MokunRadius.control, style: .continuous)
        HStack(spacing: 12) {
            Toggle(isOn: $isSelected) { EmptyView() }
                .toggleStyle(.mokunCheckbox)
                .accessibilityLabel(hit.title)
            Button(action: onOpen) {
                VStack(alignment: .leading, spacing: 2) {
                    Text(hit.title)
                        .font(MokunType.chrome(MokunType.body, weight: .medium))
                        .foregroundStyle(MokunTheme.ink)
                        .lineLimit(1)
                    if !detail.isEmpty {
                        Text(detail)
                            .font(MokunType.chrome(MokunType.caption))
                            .foregroundStyle(MokunTheme.inkMuted)
                            .lineLimit(1)
                    }
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .accessibilityHint("Open chat")
            Button("Restore", action: onRestore)
                .buttonStyle(MokunSecondaryButtonStyle(size: .compact))
        }
        .padding(.horizontal, 12)
        .frame(minHeight: MokunControlSize.row + 8)
        .background(shape.fill(isHovered || isSelected ? MokunTheme.panelBackground : Color.clear))
        .onHover { isHovered = $0 }
    }
}
