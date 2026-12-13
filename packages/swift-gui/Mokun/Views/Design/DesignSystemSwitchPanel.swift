import SwiftUI

/// Switch an open design's system (and template): the explicit "use this one"
/// of "Start with context" and of the page panel's design system row. The choice goes to the project owner.
struct DesignSystemSwitcher: View {
    let project: ChatProject
    let projects: ChatProjectStore
    var showsTemplates = true
    let onDone: () -> Void

    @Environment(DesignTabStore.self) private var store

    var body: some View {
        let design = project.design
        let templates = showsTemplates ? store.pack.templates(for: design?.outputType) : []
        DesignSystemCardPicker(
            current: DesignSystemSwitchPanel.current(in: store.pack, design)?.id,
            isNoneCurrent: design?.designSystem == nil && design?.importedDesignSystem == nil,
            isCurrent: { DesignSystemSwitchPanel.isCurrent($0, design) },
            onPick: { id in
                onDone()
                store.switchDesign(project, designSystem: id, template: nil, projects: projects)
            }
        ) { query in
            if !templates.isEmpty, query.isEmpty {
                Divider().padding(.vertical, 4)
                DesignMenuHeader(title: String(localized: "Template"))
                ForEach(templates) { template in
                    ComposerPickerRow(
                        selected: template.id == design?.template,
                        icon: "square.grid.2x2",
                        title: template.title
                    ) {
                        onDone()
                        store.switchDesign(
                            project, designSystem: design?.designSystem, template: template.id, projects: projects
                        )
                    }
                }
            }
        }
    }
}

/// The popover around the switcher (the page panel's "Change…").
struct DesignSystemSwitchPanel: View {
    let project: ChatProject
    let projects: ChatProjectStore
    var showsTemplates = true
    let onDone: () -> Void

    var body: some View {
        ComposerPopoverScaffold(
            title: String(localized: "The design system this design follows from its next change on"),
            width: DesignSystemCardPickerLayout.popoverWidth
        ) {
            DesignSystemSwitcher(project: project, projects: projects, showsTemplates: showsTemplates, onDone: onDone)
        }
    }

    /// A pack system is named by id; a library system the project uses is named by its title.
    static func isCurrent(_ system: DesignSystemEntry, _ design: ChatProjectDesign?) -> Bool {
        guard let design else { return false }
        if let id = design.designSystem { return system.id == id }
        return system.imported && system.title == design.importedDesignSystem
    }

    /// The catalog entry a design follows; nil when it follows none (or one the catalog no longer lists).
    static func current(in pack: DesignPack, _ design: ChatProjectDesign?) -> DesignSystemEntry? {
        pack.designSystems.first { isCurrent($0, design) }
    }
}

/// The "Design system" row of a chat project's details: the system every chat
/// of the project follows — HTML pages, dashboards and the Office documents
/// built on an imported PowerPoint template. The catalog is the Design tab's
/// (pack and imported systems); the runtime writes the choice into the project.
struct ProjectDesignSystemSection: View {
    let project: ChatProject
    let onSelect: (String?) -> Void

    @Environment(DesignTabStore.self) private var store: DesignTabStore?
    @State private var isPicking = false

    /// A pack system is named by id; a library system the project uses is named by its title.
    static func isCurrent(_ system: DesignSystemEntry, _ project: ChatProject) -> Bool {
        if let id = project.designSystem { return system.id == id }
        return system.imported && system.title == project.importedDesignSystem
    }

    var body: some View {
        if let store {
            HStack(alignment: .top, spacing: 12) {
                VStack(alignment: .leading, spacing: 4) {
                    Text("Design system")
                        .font(MokunType.chrome(MokunType.sectionTitle, weight: .semibold))
                        .foregroundStyle(MokunTheme.ink)
                    Text("Every chat in this project follows its colors, type and PowerPoint template.")
                        .font(MokunType.chrome(MokunType.body))
                        .foregroundStyle(MokunTheme.inkMuted)
                }
                Spacer(minLength: 0)
                Button { isPicking.toggle() } label: {
                    DesignComposerChipLabel(value: currentTitle(store), systemImage: "swatchpalette")
                }
                .buttonStyle(.plain)
                .popover(isPresented: $isPicking, arrowEdge: .bottom) {
                    ComposerPopoverScaffold(
                        width: DesignSystemCardPickerLayout.popoverWidth
                    ) {
                        DesignSystemCardPicker(
                            current: current(store)?.id,
                            isNoneCurrent: project.designSystem == nil && project.importedDesignSystem == nil,
                            isCurrent: { Self.isCurrent($0, project) },
                            onPick: { id in
                                isPicking = false
                                onSelect(id)
                            },
                            noneBlurb: String(localized: "Pages and documents keep their own look.")
                        ) { _ in EmptyView() }
                    }
                    .environment(store)
                }
            }
            .task { if store.pack.isEmpty { await store.loadPack() } }
        }
    }

    private func current(_ store: DesignTabStore) -> DesignSystemEntry? {
        store.pack.designSystems.first { Self.isCurrent($0, project) }
    }

    private func currentTitle(_ store: DesignTabStore) -> String {
        if let system = current(store) { return system.title }
        return project.importedDesignSystem ?? project.designSystem ?? String(localized: "None")
    }
}

/// The "Default design system" row of Settings > Chats & Attachments: the one
/// system designs (and, with "Design quality in every chat", plain chats) start
/// from when they have none of their own. The picker is the project page's.
struct DefaultDesignSystemRow: View {
    /// The catalog id in the saved settings; nil = none.
    let current: String?
    let onSelect: (String?) -> Void

    @Environment(DesignTabStore.self) private var store: DesignTabStore?
    @State private var isPicking = false

    var body: some View {
        if let store {
            SettingsRow(
                title: SettingsRowLabel.defaultDesignSystem.title,
                detail: String(localized: "New designs start from this system's colors and type, and so do plain chats while Design quality in every chat is on. A project or folder system comes first.")
            ) {
                Button { isPicking.toggle() } label: {
                    DesignComposerChipLabel(
                        value: entry(store)?.title ?? current ?? String(localized: "None"),
                        systemImage: "swatchpalette",
                        swatches: Array((entry(store)?.swatches ?? []).prefix(4))
                    )
                }
                .buttonStyle(.plain)
                .popover(isPresented: $isPicking, arrowEdge: .bottom) {
                    ComposerPopoverScaffold(
                        title: String(localized: "The design system new designs and chats start from"),
                        width: DesignSystemCardPickerLayout.popoverWidth
                    ) {
                        DesignSystemCardPicker(
                            current: entry(store)?.id,
                            isNoneCurrent: current == nil,
                            isCurrent: { $0.id == current },
                            onPick: { id in
                                isPicking = false
                                onSelect(id)
                            },
                            noneBlurb: String(localized: "Each design keeps its own look.")
                        ) { _ in EmptyView() }
                    }
                    .environment(store)
                }
            }
            .task { if store.pack.isEmpty { await store.loadPack() } }
        }
    }

    private func entry(_ store: DesignTabStore) -> DesignSystemEntry? {
        store.pack.designSystems.first { $0.id == current }
    }
}
