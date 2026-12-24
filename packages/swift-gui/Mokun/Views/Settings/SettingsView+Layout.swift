import SwiftUI

extension SettingsView {
    func settingsLayout(_ settings: AppSettings) -> some View {
        GeometryReader { geometry in
            let showsCategories = geometry.size.width >= 720
            HStack(spacing: 0) {
                if showsCategories {
                    settingsCategorySidebar(height: geometry.size.height)
                }
                VStack(spacing: 0) {
                    if !showsCategories {
                        HStack(spacing: 10) {
                            SettingsMenuButton(
                                label: String(localized: "Category"),
                                selection: $destination,
                                options: compactDestinations.map {
                                    SettingsSegmentOption(value: $0, label: $0.title)
                                },
                                icon: { $0.systemImage }
                            )
                            settingsSearchField()
                        }
                        .padding(.leading, 20)
                        .padding(.trailing, 64)
                        .padding(.top, 14)
                    }
                    detailPage(settings)
                }
                .frame(minWidth: 0, maxWidth: .infinity, maxHeight: .infinity)
            }
        }
    }

    @ViewBuilder
    private func detailPage(_ settings: AppSettings) -> some View {
        if !isSearching, case .project(let pane) = destination {
            projectPaneColumn(pane, settings: settings)
        } else if !isSearching, case .app(let category) = destination, category.hasOwnColumn {
            ownColumn(category)
        } else {
            appPageColumn(settings)
        }
    }

    private func appPageColumn(_ settings: AppSettings) -> some View {
        VStack(spacing: 0) {
            MokunPageHeader(
                title: isSearching ? String(localized: "Search results") : destination.title,
                subtitle: isSearching ? nil : appPageSubtitle
            )
            if !isSearching && destination == .app(.providers) {
                ProvidersView()
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
            } else {
                ScrollViewReader { proxy in
                    SettingsPage {
                        if isSearching {
                            settingsSearchResults(proxy: proxy)
                        }
                        ForEach(detailCategories(for: settings)) { category in
                            VStack(alignment: .leading, spacing: SettingsMetrics.sectionSpacing) {
                                categoryContent(category, settings: settings)
                            }
                            .id(category.id)
                        }
                        if isSearching && filteredCategories.isEmpty && projectHits.isEmpty && providerHits.isEmpty {
                            MokunEmptyState(
                                title: "No matches",
                                message: "Try another keyword — search covers setting names and categories.",
                                systemImage: "magnifyingglass"
                            )
                            .frame(maxWidth: .infinity)
                            .padding(.top, 40)
                        }
                    }
                    .overlay(alignment: .topTrailing) { statusOverlay }
                }
            }
        }
    }

    private var appPageSubtitle: String? {
        guard case .app(let category) = destination else { return nil }
        return category.subtitle
    }

    /// The density follows the whole list, so a search that shortens it does not move the rows.
    func settingsCategorySidebar(height: CGFloat) -> some View {
        let groups = SettingsCategory.groups
        let sizes = groups.map(\.count) + (projectGroupPanes.isEmpty ? [] : [projectGroupPanes.count])
        return ShellModalSidebar(
            label: isSearching ? String(localized: "Matches") : String(localized: "Settings"),
            density: .fitting(height: height, groupSizes: sizes)
        ) {
            settingsSearchField(isNavigation: true)
        } groups: {
            if isSearching {
                if !filteredCategories.isEmpty { categoryGroup(filteredCategories) }
            } else {
                ForEach(groups, id: \.first) { categoryGroup($0) }
            }
            projectGroupRows
        }
    }

    private func categoryGroup(_ categories: [SettingsCategory]) -> some View {
        ShellModalSidebarGroup {
            ForEach(categories) { category in
                ShellModalSidebarRow(
                    title: category.title,
                    systemImage: category.systemImage,
                    isSelected: destination == .app(category),
                    badgeCount: isSearching ? searchHits.filter { $0.category == category }.count : 0
                ) {
                    destination = .app(category)
                    if !isSearching { settingsSearch = "" }
                }
            }
        }
    }

    private func settingsSearchField(isNavigation: Bool = false) -> some View {
        SettingsSearchField(
            prompt: String(localized: "Search"), text: $settingsSearch,
            accessibilityLabel: String(localized: "Search settings"), isNavigation: isNavigation
        )
    }
}
