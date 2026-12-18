// SkillRegistryBrowseView.swift
// Browse and install skills from the skills.sh directory.

import SwiftUI

struct SkillRegistryBrowseView: View {
    @Environment(MokunAPIService.self) private var apiService
    @Environment(MokunAppState.self) private var appState

    @Binding var installScope: SkillsView.SkillInstallScope
    var onInstalled: (String?) -> Void

    @State private var searchText = ""
    @State private var skills: [RegistrySkillSummary] = []
    @State private var pagination = RegistryPagination(currentPage: 1, pageSize: 20, totalPages: 1, totalCount: 0)
    @State private var isLoading = false
    @State private var loadGeneration = 0
    @State private var loadError: String?
    @State private var selectedSkill: RegistrySkillSummary?
    @State private var searchDebounce: Task<Void, Never>?

    var body: some View {
        VStack(alignment: .leading, spacing: 16) {
            registryHeader
            searchBar
            content
        }
        .mokunSheet(item: $selectedSkill) { skill in
            RegistrySkillDetailSheet(
                skill: skill,
                installScope: $installScope,
                onClose: { selectedSkill = nil },
                onInstalled: { skillId in
                    selectedSkill = nil
                    onInstalled(skillId)
                }
            )
            .environment(apiService)
            .environment(appState)
        }
        .task {
            if skills.isEmpty {
                await load(page: 1)
            }
        }
        .onChange(of: searchText) { _, _ in
            scheduleSearch()
        }
        .onDisappear {
            searchDebounce?.cancel()
        }
    }

    private func scheduleSearch() {
        searchDebounce?.cancel()
        searchDebounce = Task {
            try? await Task.sleep(for: .milliseconds(300))
            guard !Task.isCancelled else { return }
            await load(page: 1)
        }
    }

    private var registryHeader: some View {
        HStack(alignment: .center, spacing: 12) {
            MokunIconTile(systemImage: "storefront")
            VStack(alignment: .leading, spacing: 2) {
                Text("skills.sh skill registry")
                    .font(MokunType.chrome(MokunType.sectionTitle, weight: .semibold))
                    .foregroundStyle(MokunTheme.ink)
                Text("Discover community skills from skills.sh. An installed skill is available at once, so review it first.")
                    .font(MokunType.chrome(MokunType.body))
                    .foregroundStyle(MokunTheme.inkMuted)
                    .fixedSize(horizontal: false, vertical: true)
            }
            Spacer(minLength: 8)
            if pagination.totalCount > 0 {
                Text("\(pagination.totalCount) skills")
                    .font(MokunType.chrome(MokunType.body, weight: .medium))
                    .foregroundStyle(MokunTheme.inkMuted)
            }
        }
        .padding(14)
        .background(
            RoundedRectangle(cornerRadius: MokunRadius.card, style: .continuous)
                .fill(MokunTheme.panelBackground)
                .overlay(
                    RoundedRectangle(cornerRadius: MokunRadius.card, style: .continuous)
                        .stroke(MokunTheme.borderSoft.opacity(MokunOpacity.strong), lineWidth: 1)
                )
        )
    }

    private var searchBar: some View {
        SettingsSearchField(prompt: String(localized: "Search registry"), text: $searchText) {
            if isLoading {
                MokunSpinner()
            }
        }
    }

    @ViewBuilder
    private var content: some View {
        if isLoading && skills.isEmpty {
            MokunListSkeleton(rows: 5, rowHeight: 88)
        } else if let loadError, skills.isEmpty {
            MokunEmptyState(
                systemImage: "wifi.exclamationmark",
                title: "Registry unavailable",
                text: .verbatim(loadError)
            )
            .padding(.top, 24)
        } else if skills.isEmpty {
            MokunEmptyState(
                systemImage: "magnifyingglass",
                title: "No skills found",
                text: "Try a different search term."
            )
            .padding(.top, 24)
        } else {
            LazyVStack(spacing: 10) {
                ForEach(skills) { skill in
                    RegistrySkillCard(skill: skill) {
                        selectedSkill = skill
                    }
                }
            }

            if pagination.totalPages > 1 {
                HStack {
                    Button("Previous") {
                        Task { await load(page: max(1, pagination.currentPage - 1)) }
                    }
                    .buttonStyle(MokunSecondaryButtonStyle(size: .medium))
                    .disabled(pagination.currentPage <= 1 || isLoading)

                    Spacer()

                    Text("Page \(pagination.currentPage) of \(pagination.totalPages)")
                        .font(MokunType.chrome(MokunType.body))
                        .foregroundStyle(MokunTheme.inkMuted)

                    Spacer()

                    Button("Next") {
                        Task { await load(page: min(pagination.totalPages, pagination.currentPage + 1)) }
                    }
                    .buttonStyle(MokunSecondaryButtonStyle(size: .medium))
                    .disabled(pagination.currentPage >= pagination.totalPages || isLoading)
                }
                .padding(.top, 4)
            }
        }
    }

    /// Latest request wins: a slower earlier response never overwrites a newer one.
    private func load(page: Int) async {
        loadGeneration += 1
        let mine = loadGeneration
        isLoading = true
        loadError = nil
        do {
            let result = try await apiService.searchSkillRegistry(query: searchText, page: page)
            guard mine == loadGeneration else { return }
            skills = result.skills
            pagination = result.pagination
        } catch {
            guard mine == loadGeneration else { return }
            loadError = error.localizedDescription
        }
        isLoading = false
    }
}

private struct RegistrySkillCard: View {
    let skill: RegistrySkillSummary
    let onSelect: () -> Void

    @State private var isHovered = false

    var body: some View {
        Button(action: onSelect) {
            HStack(alignment: .top, spacing: 12) {
                MokunIconTile(systemImage: MokunSymbol.skill)

                VStack(alignment: .leading, spacing: 6) {
                    Text(skill.displayName)
                        .font(MokunType.chrome(MokunType.sectionTitle, weight: .semibold))
                        .foregroundStyle(MokunTheme.ink)
                    HStack(spacing: 10) {
                        Text(skill.namespace)
                        RegistryInstallCount(installs: skill.installs)
                    }
                    .font(MokunType.chrome(MokunType.body))
                    .foregroundStyle(MokunTheme.inkMuted)
                }

                Spacer()

                MokunSymbolImage(name: "chevron.right", pointSize: MokunIconSize.tiny, weight: .semibold)
                    .foregroundStyle(MokunTheme.inkMuted)
                    .padding(.top, 10)
            }
            .padding(12)
            .background(
                RoundedRectangle(cornerRadius: MokunRadius.card, style: .continuous)
                    .fill(MokunTheme.panelBackground)
                    .overlay(
                        RoundedRectangle(cornerRadius: MokunRadius.card, style: .continuous)
                            .stroke(MokunTheme.borderSoft.opacity(isHovered ? 0.95 : 0.75), lineWidth: 1)
                    )
            )
            .contentShape(Rectangle())
        }
        .buttonStyle(.mokunFocusablePlain)
        .onHover { isHovered = $0 }
        .animation(MokunMotion.quick, value: isHovered)
    }
}

/// How often the skills.sh CLI installed a skill; nothing when skills.sh counts none.
struct RegistryInstallCount: View {
    let installs: Int?

    var body: some View {
        if let installs, installs > 0 {
            Label {
                Text(installs, format: .number)
            } icon: {
                MokunSymbolImage(name: "arrow.down.circle", pointSize: MokunIconSize.inline)
            }
            .accessibilityElement(children: .ignore)
            .accessibilityLabel(Text("\(installs) installs"))
        }
    }
}
