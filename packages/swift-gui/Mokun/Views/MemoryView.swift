// Views/MemoryView.swift
// Browse, search, filter, edit, and delete persistent agent memories.

import SwiftUI

struct MemoryView: View {
    @Environment(MokunAPIService.self) private var apiService
    @Environment(MokunAppState.self) private var appState
    @State private var vm: MemoryViewModel

    /// `viewModel` lets a project home share the list's state (its count) with this view.
    init(viewModel: MemoryViewModel = MemoryViewModel()) {
        _vm = State(initialValue: viewModel)
    }

    @State private var editing: MokunAPIService.MemoryRecord? = nil
    @State private var isAdding = false
    @State private var deleteCandidate: MokunAPIService.MemoryRecord? = nil
    @State private var showClearConfirm = false
    @State private var showInfo = false
    @State private var openIds: Set<String> = []
    @State private var isStacked = false

    /// The general Mokun Chat space has memory only after its opt-in (the switch above this view).
    private var memoryDisabled: Bool { vm.memoryDisabled(apiService: apiService) }

    var body: some View {
        VStack(spacing: 0) {
            if memoryDisabled {
                MokunEmptyState(
                    title: "Memory is off in general chats",
                    message: "Turn on Use memory in general chats above to let Mokun remember across your general chats, or create a project — projects always have memory.",
                    systemImage: "memorychip"
                )
                .frame(maxWidth: .infinity, maxHeight: .infinity)
            } else if apiService.isConnected {
                VStack(alignment: .leading, spacing: 12) {
                    toolbar
                    if !vm.categoryCounts.isEmpty { categoryFilter }
                }
                .padding(.horizontal, ShellModalMetrics.contentInset)
                .padding(.top, 8)
                .padding(.bottom, 4)
                listArea
            } else {
                MokunEmptyState(
                    title: "No memory data",
                    message: "Connect to the Mokun runtime to view memory.",
                    systemImage: "brain"
                )
                .frame(maxWidth: .infinity, maxHeight: .infinity)
            }
        }
        .task { vm.loadMemories(apiService: apiService, appState: appState, force: false) }
        // The Mokun Chat opt-in flips memory live: load the list once it is on.
        .onChange(of: apiService.cachedSettings?.chatSpaceMemoryEnabled) { _, enabled in
            if enabled == true { vm.loadMemories(apiService: apiService, appState: appState, force: true) }
        }
        .onChange(of: apiService.projectDataRoot) { _, _ in
            vm.resetForWorkspaceChange(apiService: apiService, appState: appState)
        }
        .onDisappear { vm.cancelPendingWork() }
        .mokunSheet(item: $editing) { memory in
            MemoryEditSheet(memory: memory) { draft in
                await vm.saveEdit(memory, draft, apiService: apiService, appState: appState)
            }
        }
        .mokunSheet(isPresented: $isAdding) {
            MemoryEditSheet { draft in
                await vm.addMemory(draft, apiService: apiService, appState: appState)
            }
        }
        .mokunAlert(
            "Delete this memory?", action: .memoryDelete,
            isPresented: Binding(get: { deleteCandidate != nil }, set: { if !$0 { deleteCandidate = nil } }),
            titleVisibility: .visible
        ) {
            Button("Delete", role: .destructive) {
                if let memory = deleteCandidate {
                    vm.deleteMemory(memory, apiService: apiService, appState: appState)
                }
                deleteCandidate = nil
            }
            Button("Cancel", role: .cancel) { deleteCandidate = nil }
        } message: {
            if let memory = deleteCandidate {
                Text("\"\(memory.topic)\" will be removed from the agent's memory.")
            }
        }
        .mokunAlert(
            "Clear all memories?", action: .memoryClearAll,
            isPresented: $showClearConfirm,
            titleVisibility: .visible
        ) {
            Button("Clear all", role: .destructive) { vm.clearAll(apiService: apiService, appState: appState) }
            Button("Cancel", role: .cancel) {}
        } message: {
            Text("This removes all \(vm.totalCount) stored records for this project. The agent will start fresh.")
        }
    }

    // MARK: - Toolbar

    /// Search, the one frequent action, and what memory is with the rare actions on the whole list.
    private var toolbar: some View {
        HStack(spacing: 8) {
            SettingsSearchField(prompt: String(localized: "Search memories…"), text: $vm.searchText)
                .onChange(of: vm.searchText) { _, _ in
                    vm.handleSearchTextChange(apiService: apiService, appState: appState)
                }
            HStack(spacing: 2) {
                MokunToolbarButton(systemImage: "plus", help: "Add memory") { isAdding = true }
                MokunToolbarButton(systemImage: "info.circle", help: "How memory works", isActive: showInfo) { showInfo.toggle() }
                    .popover(isPresented: $showInfo, arrowEdge: .bottom) { infoPopover }
            }
        }
    }

    /// Each action closes the popover first: the save panel and the alert it opens stand alone.
    private var infoPopover: some View {
        MemoryInfoPopover(
            observability: vm.stats?.observability,
            isLoading: vm.isLoading,
            isEmpty: vm.totalCount == 0,
            onExport: {
                showInfo = false
                vm.exportMarkdown(apiService: apiService, appState: appState)
            },
            onRefresh: {
                showInfo = false
                vm.loadMemories(apiService: apiService, appState: appState, force: true)
            },
            onClear: {
                showInfo = false
                showClearConfirm = true
            }
        )
    }

    // MARK: - Category filter

    private var categoryFilter: some View {
        FlowLayout(spacing: 6) {
            ForEach(vm.categoryCounts, id: \.key) { entry in
                MokunFilterChip(
                    title: memoryCategoryPluralLabel(entry.key),
                    count: entry.count,
                    isSelected: vm.selectedCategory == entry.key,
                    clearLabel: "Show all memories",
                    onSelect: { vm.selectCategory($0 ? entry.key : nil, apiService: apiService, appState: appState) }
                ) {
                    MemoryCategoryGlyph(category: entry.key, pointSize: MokunIconSize.inline)
                }
            }
        }
        .accessibilityElement(children: .contain)
        .accessibilityLabel("Filter by category")
    }

    // MARK: - List

    @ViewBuilder
    private var listArea: some View {
        if vm.visibleMemories.isEmpty && (vm.isLoading || vm.isLoadingMore) {
            MokunListSkeleton(rows: 8, rowHeight: 56)
                .padding(.horizontal, ShellModalMetrics.contentInset)
                .padding(.top, 12)
        } else if vm.visibleMemories.isEmpty {
            MokunEmptyState(
                systemImage: "memorychip",
                title: .verbatim(vm.searchText.isEmpty && vm.selectedCategory == nil ? String(localized: "No memories yet") : String(localized: "No results")),
                text: .verbatim(vm.searchText.isEmpty && vm.selectedCategory == nil
                    ? String(localized: "The agent stores facts, decisions, and conventions here as it works. Ask it to \"remember this\" to get started.")
                    : String(localized: "No memories match the current filter."))
            )
            .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .top)
            .padding(.top, 28)
        } else {
            ScrollView {
                LazyVStack(alignment: .leading, spacing: 0) {
                    ForEach(vm.sections) { sectionView($0) }
                    if vm.hasMore { moreRow }
                }
                .padding(.horizontal, ShellModalMetrics.contentInset)
                .padding(.top, 12)
                .padding(.bottom, 24)
            }
            // Another search or category is another list: it starts at its top.
            .id(vm.listIdentity)
            .onGeometryChange(for: Bool.self) { $0.size.width < MemoryListMetrics.stackedBelow } action: { isStacked = $0 }
        }
    }

    @ViewBuilder
    private func sectionView(_ section: MemorySection) -> some View {
        let first = section.memories.first?.id
        let last = section.memories.last?.id
        if let bucket = section.bucket {
            SettingsSectionHeader(title: bucket.title)
                .accessibilityAddTraits(.isHeader)
                .padding(.top, section.id == vm.sections.first?.id ? 0 : MemoryListMetrics.sectionSpacing)
                .padding(.bottom, 8)
        }
        ForEach(section.memories) { memory in
            memoryRow(memory).settingsCardSlice(isFirst: memory.id == first, isLast: memory.id == last)
        }
    }

    private var moreRow: some View {
        HStack(spacing: 8) {
            Button("Show more") { vm.showMore(apiService: apiService, appState: appState) }
                .buttonStyle(MokunSecondaryButtonStyle(size: .compact))
                .disabled(vm.isLoadingMore)
            if vm.isLoadingMore { MokunSpinner() }
        }
        .frame(maxWidth: .infinity)
        .padding(.top, MemoryListMetrics.sectionSpacing)
    }

    private func memoryRow(_ memory: MokunAPIService.MemoryRecord) -> some View {
        MemoryRowView(
            memory: memory,
            isOpen: openIds.contains(memory.id),
            isStacked: isStacked,
            isDeleting: vm.deletingId == memory.id,
            onToggle: {
                withAnimation(MokunMotion.standard) {
                    if openIds.remove(memory.id) == nil { openIds.insert(memory.id) }
                }
            },
            onEdit: { editing = memory },
            onDelete: { deleteCandidate = memory }
        )
    }
}

enum MemoryListMetrics {
    /// Air between two date groups. @provenance design
    static let sectionSpacing: CGFloat = 24
    /// Title column: one leading edge for every row's text. @provenance design
    static let titleWidth: CGFloat = 176
    /// Below this list width the title stands over its text. @provenance design
    static let stackedBelow: CGFloat = 560
    /// Lines of text a closed row shows. @provenance design
    static let closedLines = 2
}

/// What memory is, its maintenance counters, and the rare actions on the whole list.
struct MemoryInfoPopover: View {
    let observability: MokunAPIService.MemoryObservability?
    let isLoading: Bool
    let isEmpty: Bool
    let onExport: () -> Void
    let onRefresh: () -> Void
    let onClear: () -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            Text("How memory works")
                .font(MokunType.chrome(MokunType.sectionTitle, weight: .semibold))
                .foregroundStyle(MokunTheme.ink)
            Text("The agent saves facts, decisions, and conventions as it works. Before each message, the most relevant memories are retrieved (keyword + on-device semantic search) and added to the prompt — you don't manage context manually.")
                .font(MokunType.chrome(MokunType.body))
                .foregroundStyle(MokunTheme.inkSecondary)
                .fixedSize(horizontal: false, vertical: true)
            Text("Summary cards (e.g. “convention-summary”) are automatic compactions — Mokun merges related memories periodically to keep retrieval sharp.")
                .font(MokunType.chrome(MokunType.body))
                .foregroundStyle(MokunTheme.inkSecondary)
                .fixedSize(horizontal: false, vertical: true)

            if let obs = observability {
                MokunDivider()
                VStack(alignment: .leading, spacing: 4) {
                    Text("Maintenance (this session)")
                        .font(MokunType.chrome(MokunType.bodySmall, weight: .semibold))
                        .foregroundStyle(MokunTheme.inkMuted)
                    obsRow(String(localized: "Retrieved", comment: "Memory maintenance counter"), obs.retrievals)
                    obsRow(String(localized: "Written", comment: "Memory maintenance counter"), obs.writes)
                    obsRow(String(localized: "Merged (compaction)", comment: "Memory maintenance counter"), obs.compactedMerges)
                    obsRow(String(localized: "Superseded", comment: "Memory maintenance counter"), obs.superseded)
                }
            }
            MokunDivider()
            listActions
        }
        .padding(16)
        .frame(width: 320)
    }

    private var listActions: some View {
        VStack(alignment: .leading, spacing: 2) {
            MokunToolbarLabelButton(title: "Export as Markdown…", systemImage: "square.and.arrow.up", action: onExport)
                .disabled(isLoading || isEmpty)
            MokunToolbarLabelButton(title: "Refresh", systemImage: "arrow.clockwise", action: onRefresh)
                .disabled(isLoading)
            MokunToolbarLabelButton(title: "Clear all…", systemImage: "trash", action: onClear)
                .disabled(isLoading || isEmpty)
        }
        // The buttons' own padding: their icons stand on the text's edge.
        .padding(.leading, -MokunButtonSpec.Toolbar.labelledPaddingX)
    }

    private func obsRow(_ label: String, _ value: Int) -> some View {
        HStack {
            Text(label)
                .font(MokunType.chrome(MokunType.body))
                .foregroundStyle(MokunTheme.inkSecondary)
            Spacer()
            Text("\(value)")
                .font(MokunType.mono(MokunType.bodySmall))
                .foregroundStyle(MokunTheme.ink)
        }
    }
}
