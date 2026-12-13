import SwiftUI

/// The editor's "Project" row: the chat project the automation is at home in, or none; without one, whether
/// every chat can start it. Absent in a code runtime, where an automation belongs to its workspace.
struct AgentHomeRows: View {
    @Bindable var model: AgentEditorModel
    @State private var isHovered = false

    var body: some View {
        if let homes = model.homes, !model.isReadOnly {
            SettingsRow(title: String(localized: "Project")) {
                picker(homes)
            }
            if homes.offersCallable(model.draft.home) {
                SettingsRow(title: String(localized: "Use in every project")) {
                    Toggle(
                        String(localized: "Use in every project"),
                        isOn: Binding(get: { model.draft.home.callable }, set: { model.draft.home.setCallable($0) })
                    )
                    .labelsHidden()
                    .toggleStyle(.mokunSwitch)
                    .controlSize(.small)
                    .tint(MokunTheme.accent)
                }
            }
        }
    }

    private func picker(_ homes: AgentHomeCatalog) -> some View {
        MokunMenuButton {
            AgentHomeMenuRows(model: model, homes: homes)
        } label: {
            SettingsPickerFieldLabel(
                text: homes.title(for: model.draft.home),
                projectBadge: homes.project(model.draft.home.projectId),
                isHovered: isHovered
            )
        }
        .onHover { isHovered = $0 }
        .accessibilityLabel("Project")
        .accessibilityValue(homes.title(for: model.draft.home))
    }
}

/// What the picker lists: every chat project in the sidebar's order, a divider, "No project".
struct AgentHomeMenuRows: View {
    @Bindable var model: AgentEditorModel
    let homes: AgentHomeCatalog

    var body: some View {
        ForEach(homes.projects) { project in
            Button { model.draft.home.choose(project: project.id) } label: { row(project) }
        }
        if !homes.projects.isEmpty { MokunDivider() }
        Button { model.draft.home.choose(project: nil) } label: { row(nil) }
    }

    private func row(_ project: AgentHomeProject?) -> some View {
        let isChosen = model.draft.home.projectId == project?.id
        return Label {
            Text(project?.name ?? String(localized: "No project"))
        } icon: {
            if isChosen { Image(systemName: "checkmark") }
        }
    }
}

/// A list row's quiet project tag: the project's badge and name. An automation without a project has none.
struct AgentHomeTag: View {
    let project: AgentHomeProject

    var body: some View {
        HStack(spacing: 4) {
            ProjectIconBadge(iconId: project.iconId, colorId: project.colorId, size: 14, glyphSize: MokunIconSize.chevron)
                .accessibilityHidden(true)
            Text(project.name)
                .font(MokunType.chrome(MokunType.caption))
                .foregroundStyle(MokunTheme.inkMuted)
                .lineLimit(1)
        }
        .fixedSize()
    }
}

/// The list's filter by home project: "All projects", each home, "No project".
struct AgentHomeFilterMenu: View {
    @Bindable var viewModel: AgentsViewModel

    var body: some View {
        MokunMenuButton {
            Button { viewModel.homeFilter = .all } label: { row(.all) }
            MokunDivider()
            ForEach(viewModel.homeFilterOptions, id: \.self) { option in
                Button { viewModel.homeFilter = option } label: { row(option) }
            }
        } label: {
            HStack(spacing: 4) {
                Text(title(viewModel.homeFilter))
                    .font(MokunType.chrome(MokunType.caption, weight: .medium))
                    .foregroundStyle(MokunTheme.inkSecondary)
                MokunSymbolImage(name: "chevron.up.chevron.down", pointSize: MokunIconSize.chevron, weight: .bold)
                    .foregroundStyle(MokunTheme.inkMuted)
            }
            .frame(height: MokunControlSize.compactIcon)
            .contentShape(Rectangle())
        }
        .accessibilityLabel("Filter by project")
        .accessibilityValue(title(viewModel.homeFilter))
    }

    private func row(_ filter: AgentHomeFilter) -> some View {
        Label {
            Text(title(filter))
        } icon: {
            if viewModel.homeFilter == filter { Image(systemName: "checkmark") }
        }
    }

    private func title(_ filter: AgentHomeFilter) -> String {
        switch filter {
        case .all: return String(localized: "All projects")
        case .noProject: return String(localized: "No project")
        case .project(let id): return viewModel.homes.project(id)?.name ?? id
        }
    }
}
