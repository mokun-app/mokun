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

    /// The general Mokun Chat space has memory only after its opt-in (the switch above this view).
    private var memoryDisabled: Bool { vm.memoryDisabled(apiService: apiService) }

    /// Category → count, derived from stats (falls back to what's loaded).
    var body: some View {
        VStack(spacing: 0) {
            panelHeader

            if memoryDisabled {
                MokunEmptyState(
                    title: "Memory is off in general chats",
                    message: "Turn on Use memory in general chats above to let Mokun remember across your general chats, or create a project — projects always have memory.",
                    systemImage: "memorychip"
                )
                .frame(maxWidth: .infinity, maxHeight: .infinity)
            } else if apiService.isConnected {
                VStack(spacing: 0) {
                    overviewStrip
                    searchBar
                    listArea
                }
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

    // MARK: - Header

    private var panelHeader: some View {
        MokunPaneHeader(inset: .page) {
            if memoryDisabled {
                Text("Off in general chats")
            }
        } actions: {
            if !memoryDisabled {
                infoButton
                MokunToolbarButton(systemImage: "plus", help: "Add memory") {
                    isAdding = true
                }
                MokunToolbarButton(systemImage: "square.and.arrow.up", help: "Export memories as Markdown") {
                    vm.exportMarkdown(apiService: apiService, appState: appState)
                }
                .disabled(vm.isLoading || vm.totalCount == 0)
                MokunToolbarButton(systemImage: "arrow.clockwise", help: "Refresh memories") {
                    vm.loadMemories(apiService: apiService, appState: appState, force: true)
                }
                .disabled(vm.isLoading)

                MokunToolbarButton(systemImage: "trash", help: "Clear all memories for this project") {
                    showClearConfirm = true
                }
                .disabled(vm.isLoading || vm.totalCount == 0)
            }
        }
    }

    private var infoButton: some View {
        MokunToolbarButton(systemImage: "info.circle", help: "How memory works", isActive: showInfo) {
            showInfo.toggle()
        }
        .popover(isPresented: $showInfo, arrowEdge: .bottom) { infoPopover }
    }

    private var infoPopover: some View {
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

            if let obs = vm.stats?.observability {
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
        }
        .padding(16)
        .frame(width: 320)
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

    // MARK: - Overview / category filters

    private var overviewStrip: some View {
        MokunHorizontalStrip {
            HStack(spacing: 6) {
                filterChip(label: String(localized: "All", comment: "Filter: all memory categories"), count: vm.totalCount, isSelected: vm.selectedCategory == nil, color: MokunTheme.accent) {
                    vm.selectedCategory = nil
                }
                ForEach(vm.categoryCounts, id: \.key) { entry in
                    filterChip(
                        label: memoryCategoryLabel(entry.key),
                        count: entry.count,
                        isSelected: vm.selectedCategory == entry.key,
                        color: categoryColor(entry.key)
                    ) {
                        vm.selectedCategory = (vm.selectedCategory == entry.key) ? nil : entry.key
                    }
                }
            }
            .padding(.horizontal, ShellModalMetrics.contentInset)
            .padding(.top, 12)
            .padding(.bottom, 8)
        }
    }

    private func filterChip(label: String, count: Int, isSelected: Bool, color: Color, action: @escaping () -> Void) -> some View {
        let shape = RoundedRectangle(cornerRadius: MokunRadius.row, style: .continuous)
        return Button(action: action) {
            HStack(spacing: 6) {
                Circle().fill(color).frame(width: 6, height: 6)
                Text(label)
                    .font(MokunType.chrome(MokunType.body, weight: .medium))
                Text("\(count)")
                    .font(MokunType.mono(MokunType.caption))
                    .foregroundStyle(MokunTheme.inkMuted)
            }
            .foregroundStyle(isSelected ? MokunTheme.ink : MokunTheme.inkSecondary)
            .padding(.horizontal, 10)
            .frame(height: 32)
            .background(
                shape
                    .fill(isSelected ? MokunTheme.panelBackground : MokunTheme.panelMuted.opacity(MokunOpacity.faint))
                    .overlay(shape.stroke(isSelected ? color.opacity(MokunOpacity.dimmed) : MokunTheme.borderSoft.opacity(0.65), lineWidth: 1))
                    .shadow(color: isSelected ? MokunTheme.shadowInk.opacity(MokunOpacity.hoverFill) : .clear, radius: 2, y: 1)
            )
            .contentShape(shape)
        }
        .buttonStyle(.mokunFocusablePlain)
        .animation(MokunMotion.standard, value: isSelected)
        .accessibilityLabel("\(label), \(count)")
        .accessibilityAddTraits(isSelected ? .isSelected : [])
    }

    // MARK: - Search bar

    private var searchBar: some View {
        SettingsSearchField(prompt: String(localized: "Search memories…"), text: $vm.searchText)
            .onChange(of: vm.searchText) { _, _ in
                vm.handleSearchTextChange(apiService: apiService, appState: appState)
            }
            .padding(.horizontal, ShellModalMetrics.contentInset)
            .padding(.bottom, 4)
    }

    // MARK: - List

    @ViewBuilder
    private var listArea: some View {
        if vm.isLoading && vm.memories.isEmpty {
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
                LazyVStack(alignment: .leading, spacing: 8) {
                    ForEach(vm.visibleMemories) { memoryRow($0) }
                }
                .padding(.horizontal, ShellModalMetrics.contentInset)
                .padding(.vertical, 12)
            }
        }
    }

    private func memoryRow(_ memory: MokunAPIService.MemoryRecord) -> some View {
        MemoryRowView(
            memory: memory,
            isDeleting: vm.deletingId == memory.id,
            onEdit: { editing = memory },
            onDelete: { deleteCandidate = memory }
        )
    }
}
