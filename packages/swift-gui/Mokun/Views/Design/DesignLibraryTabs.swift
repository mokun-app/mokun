import SwiftUI

/// The start page's lower half: Projects (cards with covers or a list,
/// starred first, by last viewed / edited / name), Design systems (pack +
/// imported, as specimen cards) and Templates (a gallery of every pack
/// template with its example page). Picks feed the composer's draft.
struct DesignLibraryTabs: View {
    let onOpen: (ChatProject) -> Void

    @Environment(DesignTabStore.self) private var store
    @Environment(ChatProjectStore.self) private var chatProjects
    @State private var query = ""
    @State private var systemQuery = ""
    @State private var templateQuery = ""

    var body: some View {
        VStack(alignment: .leading, spacing: 16) {
            // Tabs and the tab's controls share a row while it fits; a
            // narrow window moves the controls below instead of squeezing them.
            ViewThatFits(in: .horizontal) {
                HStack(spacing: 12) {
                    libraryTabs
                    Spacer(minLength: 12)
                    trailingControls
                }
                VStack(alignment: .leading, spacing: 12) {
                    libraryTabs
                    HStack(spacing: 12) { trailingControls }
                }
            }
            switch store.libraryTab {
            case .projects:
                projects
                    .onChange(of: chatProjects.projects, initial: true) { _, all in store.retireLegacyLastViewed(all) }
            case .systems: systems
            case .templates: templates
            }
        }
    }

    private var libraryTabs: some View {
        MokunSegmentedControl(
            segments: DesignLibraryTab.allCases.map { .init(value: $0, title: .verbatim($0.title), help: .verbatim($0.help)) },
            selection: store.libraryTab,
            scale: .settings,
            accessibilityLabel: "Library"
        ) { store.libraryTab = $0 }
    }

    /// A filter applies only while its field is on screen: a list that shrank under the field's
    /// threshold must not stay filtered by text nobody can see or clear.
    private func filter(_ text: String, fieldShown: Bool) -> String { fieldShown ? text : "" }

    @ViewBuilder
    private var trailingControls: some View {
        switch store.libraryTab {
        case .projects:
            if DesignTabStore.designProjects(chatProjects.projects).count > 1 {
                SettingsSearchField(prompt: String(localized: "Search designs"), text: $query)
                    .frame(width: 160)
                MokunToolbarLabelMenu(title: .verbatim(store.projectSort.label), systemImage: "arrow.up.arrow.down", help: "Order designs") {
                    ForEach(DesignProjectSort.allCases) { sort in
                        Button {
                            store.setProjectSort(sort)
                        } label: {
                            if sort == store.projectSort { Label(sort.label, systemImage: "checkmark") } else { Text(sort.label) }
                        }
                    }
                }
                MokunSegmentedControl(
                    segments: DesignProjectLayout.allCases.map { .init(value: $0, systemImage: $0.systemImage, help: .verbatim($0.help)) },
                    selection: store.projectLayout,
                    accessibilityLabel: "Layout"
                ) { store.setProjectLayout($0) }
            }
        case .systems:
            if store.pack.designSystems.count > 6 {
                SettingsSearchField(prompt: String(localized: "Search design systems"), text: $systemQuery)
                    .frame(width: 180)
            }
            Button("Create design system") { store.openDesignSystemSetup() }
                .buttonStyle(MokunSecondaryButtonStyle())
                .disabled(store.pack.outputType(DesignTabStore.designSystemOutputType) == nil)
                .help("Set up a design system from your code, Figma files, logos and notes")
            Button("Import…") { DesignSystemImport.run(store) }
                .buttonStyle(MokunSecondaryButtonStyle())
                .disabled(store.isImporting)
                .help("A design system folder, a .zip archive, a Markdown file, a Figma .fig file or a PowerPoint template (.pptx, .potx)")
        case .templates:
            if store.pack.templates.count > 6 {
                SettingsSearchField(prompt: String(localized: "Search templates"), text: $templateQuery)
                    .frame(width: 180)
            }
        }
    }

    // MARK: Projects

    @ViewBuilder
    private var projects: some View {
        let all = DesignTabStore.sorted(
            DesignTabStore.designProjects(chatProjects.projects), by: store.projectSort, legacyViewed: store.legacyLastViewed
        )
        let query = filter(self.query, fieldShown: all.count > 1)
        let shown = DesignTabStore.matching(all, query: query)
        if let error = store.projectsError {
            Text(error)
                .font(MokunType.chrome(MokunType.caption))
                .foregroundStyle(MokunTheme.danger)
                .fixedSize(horizontal: false, vertical: true)
        }
        if all.isEmpty {
            MokunEmptyState(
                systemImage: "paintpalette",
                title: "Your designs appear here",
                text: "Describe one above. It opens with a live preview beside the chat."
            )
        } else if shown.isEmpty {
            MokunEmptyState(compact: "No design matches “\(query)”.")
        } else if store.projectLayout == .list {
            LazyVStack(alignment: .leading, spacing: 2) {
                ForEach(shown) { project in
                    DesignProjectRow(
                        project: project,
                        cover: store.covers[project.id],
                        typeTitle: store.pack.outputTypeTitle(project.design?.outputType),
                        lastViewed: DesignTabStore.viewedAt(project, legacy: store.legacyLastViewed).map { $0 / 1_000 },
                        onStar: { store.toggleStar(project, projects: chatProjects) }
                    ) { onOpen(project) }
                    .modifier(DesignProjectActions(project: project, showsMenuButton: true))
                }
            }
        } else {
            LazyVGrid(columns: [GridItem(.adaptive(minimum: 220, maximum: 300), spacing: 16)], spacing: 16) {
                ForEach(shown) { project in
                    DesignProjectCard(
                        project: project,
                        cover: store.covers[project.id],
                        isCoverLoading: !store.coversAnswered.contains(project.id),
                        typeTitle: store.pack.outputTypeTitle(project.design?.outputType),
                        onStar: { store.toggleStar(project, projects: chatProjects) }
                    ) { onOpen(project) }
                    .modifier(DesignProjectActions(project: project, showsMenuButton: true))
                }
            }
        }
    }

    // MARK: Design systems

    private var systems: some View {
        let systemQuery = filter(self.systemQuery, fieldShown: store.pack.designSystems.count > 6)
        let shown = DesignTabStore.matchingSystems(store.pack.designSystems, query: systemQuery)
        return VStack(alignment: .leading, spacing: 16) {
            if let error = store.importError {
                Text(error)
                    .font(MokunType.chrome(MokunType.caption))
                    .foregroundStyle(MokunTheme.danger)
            }
            if let preview = store.systemPreview, preview.id == store.draft.designSystem {
                DesignSystemPreviewPanel(preview: preview)
            }
            if let notice = store.packNotice {
                DesignPackNoticeView(state: notice)
            } else if store.pack.designSystems.isEmpty {
                MokunEmptyState(
                    systemImage: "swatchpalette",
                    title: "No design systems yet",
                    text: "Create one from your code, Figma files and logos, or import one you already have."
                )
            } else if shown.isEmpty {
                MokunEmptyState(compact: "No design system matches “\(systemQuery)”.")
            } else {
                DesignSystemSectionsGrid(
                    sections: DesignSystemSection.sections(shown),
                    columns: [GridItem(.adaptive(minimum: 200, maximum: 280), spacing: 12)]
                ) { system in
                    DesignSystemCard(system: system, isSelected: store.draft.designSystem == system.id) {
                        store.draft.designSystem = store.draft.designSystem == system.id ? nil : system.id
                    }
                }
            }
        }
        .task(id: store.draft.designSystem) { await store.loadSystemPreview(store.draft.designSystem) }
    }

    // MARK: Templates

    /// A gallery: every pack template with its example page, by output type.
    @ViewBuilder
    private var templates: some View {
        let groups = store.pack.outputTypes.compactMap { type -> (DesignOutputTypeEntry, [DesignTemplateEntry])? in
            let entries = DesignTabStore.matchingTemplates(
                store.pack.templates(for: type.id), typeTitle: type.title, query: templateQuery
            )
            return entries.isEmpty ? nil : (type, entries)
        }
        if let notice = store.packNotice {
            DesignPackNoticeView(state: notice)
        } else if groups.isEmpty, !templateQuery.isEmpty {
            MokunEmptyState(compact: "No template matches “\(templateQuery)”.")
        } else if groups.isEmpty {
            MokunEmptyState(
                systemImage: "square.grid.2x2",
                title: "Templates come with the design pack",
                text: "Every kind of design above also starts from the brief alone."
            )
        } else {
            VStack(alignment: .leading, spacing: 24) {
                ForEach(groups, id: \.0.id) { type, entries in
                    VStack(alignment: .leading, spacing: 10) {
                        HStack(spacing: 8) {
                            PhosphorGlyph(scalar: PhosphorIcons.resolve(type.icon).scalar, size: 15)
                                .foregroundStyle(MokunTheme.inkSecondary)
                            Text(type.title)
                                .font(MokunType.chrome(MokunType.label, weight: .semibold))
                                .foregroundStyle(MokunTheme.ink)
                            Text("\(entries.count)")
                                .font(MokunType.chrome(MokunType.caption))
                                .foregroundStyle(MokunTheme.inkMuted)
                        }
                        .help(type.description)
                        LazyVGrid(columns: [GridItem(.adaptive(minimum: 200, maximum: 260), spacing: 14)], spacing: 14) {
                            ForEach(entries) { entry in
                                DesignTemplateCard(
                                    entry: entry,
                                    typeIcon: type.icon,
                                    isSelected: store.draft.selectedTemplate(in: store.pack) == entry.id
                                ) {
                                    store.draft.toggleTemplate(entry)
                                    store.focusComposer()
                                }
                            }
                        }
                    }
                }
            }
        }
    }
}
