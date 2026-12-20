// SkillsView.swift
// Skills management view

import SwiftUI
import UniformTypeIdentifiers

struct SkillsView: View {
    @Environment(MokunAPIService.self) private var apiService
    @Environment(MokunAppState.self) private var appState
    @State private var vm = SkillsViewModel()
    @State private var showingImporter = false

    enum SkillsPanel: String, CaseIterable, Identifiable {
        case installed
        case browse
        case plugins

        var id: String { rawValue }

        var label: String {
            switch self {
            case .installed: return String(localized: "Installed", comment: "Skills panel tab")
            case .browse: return String(localized: "Browse", comment: "Skills panel tab")
            case .plugins: return String(localized: "Plugins", comment: "Skills panel tab")
            }
        }

        var icon: String {
            switch self {
            case .installed: return MokunSymbol.skill
            case .browse: return "storefront"
            case .plugins: return "puzzlepiece.extension"
            }
        }

        var help: String {
            switch self {
            case .installed: return String(localized: "Skills installed on this Mac or project")
            case .browse: return String(localized: "Browse the skills.sh skill registry")
            case .plugins: return String(localized: "Install Claude Code plugins from GitHub")
            }
        }
    }

    enum SkillInstallScope: String, CaseIterable {
        case global
        case project

        var label: String {
            switch self {
            case .global: return String(localized: "All chats")
            case .project: return String(localized: "This project")
            }
        }

        var shortLabel: String {
            switch self {
            case .global: return String(localized: "All chats", comment: "Skill install scope")
            case .project: return String(localized: "This project", comment: "Skill install scope")
            }
        }

        var hint: String {
            switch self {
            case .global: return String(localized: "Installed for every chat and project.")
            case .project: return String(localized: "Installed only in the current project folder.")
            }
        }
    }

    /// The Settings page installs for the app, a project's home for that project.
    private var installDefault: SkillInstallScope { apiService.projectScopeIsApp ? .global : .project }

    private var skillPackageTypes: [UTType] {
        var types: [UTType] = [.folder, .zip, .plainText]
        if let skillType = UTType(filenameExtension: "skill") {
            types.append(skillType)
        }
        return types
    }

    var body: some View {
        Group {
            if let selected = vm.selectedSkill {
                SkillDetailView(skill: selected) {
                    vm.selectedSkill = nil
                    vm.loadSkills(apiService: apiService, appState: appState, force: true)
                }
            } else if apiService.currentState != nil {
                ScrollView {
                    VStack(alignment: .leading, spacing: 20) {
                        if apiService.projectScopeIsApp {
                            HStack(alignment: .center, spacing: 10) {
                                MokunSegmentedControl(
                                    segments: SkillsPanel.allCases.map { panel in
                                        .init(value: panel, systemImage: panel.icon, title: .verbatim(panel.label), help: .verbatim(panel.help))
                                    },
                                    selection: vm.skillsPanel,
                                    onSelect: { vm.skillsPanel = $0 }
                                )
                                Spacer(minLength: 0)
                                MokunToolbarButton(systemImage: "arrow.clockwise", help: "Refresh skills") {
                                    vm.loadSkills(apiService: apiService, appState: appState, force: true)
                                }
                            }
                        }

                        if apiService.projectScopeIsApp && vm.skillsPanel == .plugins {
                            ClaudePluginsPanel()
                        } else if apiService.projectScopeIsApp && vm.skillsPanel == .browse {
                            SkillRegistryBrowseView(installScope: $vm.installScope) { installedSkillId in
                                vm.skillsPanel = .installed
                                vm.loadSkills(apiService: apiService, appState: appState, force: true)
                                if let installedSkillId,
                                   let installed = vm.skills.first(where: { $0.id == installedSkillId }) {
                                    vm.selectedSkill = installed
                                }
                            }
                        } else {
                            skillInstallPanel

                            if !apiService.projectScopeIsApp {
                                Text("In this project").mokunSectionTitle()
                            }
                            SettingsSearchField(prompt: String(localized: "Search skills"), text: $vm.searchText)

                        if vm.isLoading {
                            MokunListSkeleton(rows: 5, rowHeight: 52)
                                .frame(maxHeight: 280)
                        } else if vm.filteredSkills.isEmpty {
                            MokunEmptyState(
                                systemImage: MokunSymbol.skill,
                                title: "No skills found",
                                text: "Add a skill above, or find one under Browse."
                            )
                            .padding(.top, 24)
                        } else {
                            LazyVStack(spacing: 10) {
                                ForEach(vm.filteredSkills) { skill in
                                    SkillRow(
                                        skill: skill,
                                        onSelect: { vm.selectedSkill = skill },
                                        onToggle: apiService.projectScopeIsApp ? nil : { enabled in
                                            vm.setEnabled(skill.id, enabled: enabled, apiService: apiService, appState: appState)
                                        }
                                    )
                                }
                            }
                        }
                        }
                    }
                    .frame(maxWidth: .infinity, alignment: .leading)
                }
                .padding(.horizontal, ShellModalMetrics.contentInset)
                .padding(.top, 4)
                .padding(.bottom, 28)
                .frame(maxWidth: .infinity, alignment: .topLeading)
            } else {
                MokunEmptyState(
                    title: "No skills data",
                    message: "Connect to the Mokun runtime to view available skills.",
                    systemImage: "star"
                )
            }
        }
        .task {
            vm.installScope = installDefault
            vm.loadSkills(apiService: apiService, appState: appState, force: false)
        }
        .onChange(of: apiService.projectScopeIsApp) { _, _ in vm.installScope = installDefault }
        // Live-refresh: app-initiated install/delete bumps skillListUpdateCount;
        // external/agent edits bump the runtime's skillsVersion (via watcher).
        .onChange(of: apiService.skillListUpdateCount) { _, _ in
            vm.loadSkills(apiService: apiService, appState: appState, force: true)
        }
        .onChange(of: apiService.currentState?.skillsVersion) { _, _ in
            vm.loadSkills(apiService: apiService, appState: appState, force: true)
        }
        .onChange(of: apiService.projectScopeRoot) { _, _ in
            vm.loadSkills(apiService: apiService, appState: appState, force: true)
        }
        .onDisappear { vm.cancelPendingWork() }
        .fileImporter(
            isPresented: $showingImporter,
            allowedContentTypes: skillPackageTypes,
            allowsMultipleSelection: false
        ) { result in
            guard case .success(let urls) = result, let url = urls.first else { return }
            vm.installSkillPackage(from: url, apiService: apiService, appState: appState)
        }
    }

    /// One compact drop row: the whole card accepts a dropped skill.
    private var skillInstallPanel: some View {
        VStack(alignment: .leading, spacing: 8) {
            HStack(spacing: 14) {
                Group {
                    if vm.isInstalling {
                        MokunSpinner()
                    } else {
                        MokunSymbolImage(name: "tray.and.arrow.down", pointSize: MokunIconSize.control, weight: .semibold)
                            .foregroundStyle(MokunTheme.accent)
                    }
                }
                .frame(width: 32, height: 32)
                .background(
                    MokunTheme.accent.opacity(MokunOpacity.tint),
                    in: RoundedRectangle(cornerRadius: MokunRadius.tile, style: .continuous)
                )

                VStack(alignment: .leading, spacing: 4) {
                    HStack(spacing: 4) {
                        Text(vm.isInstalling ? String(localized: "Installing skill…") : String(localized: "Add a skill"))
                            .font(MokunType.chrome(MokunType.sectionTitle, weight: .semibold))
                            .foregroundStyle(MokunTheme.ink)
                        SettingsInfoButton(title: String(localized: "Where skills come from"), sections: [
                            (title: String(localized: "Formats", comment: "Skill package formats"), body: String(localized: "A Claude-style .skill or .zip package, a skill folder, or a single SKILL.md file.")),
                            (title: String(localized: "Found automatically"), body: String(localized: "Mokun also picks up skills from .mokun/skills and .claude/skills in the project, and from ~/.claude/skills, ~/.cursor/skills, ~/.agents and ~/.config/mokun/skills."))
                        ])
                    }
                    Text("Drop a skill file or folder here, or choose one.")
                        .font(MokunType.chrome(MokunType.body))
                        .foregroundStyle(MokunTheme.inkSecondary)
                }

                Spacer(minLength: 8)

                Button {
                    showingImporter = true
                } label: {
                    Label("Choose…", systemImage: "doc.badge.plus")
                }
                .buttonStyle(MokunSecondaryButtonStyle(size: .medium))
                .disabled(vm.isInstalling)
            }
            .padding(.horizontal, 16)
            .padding(.vertical, 14)
            .background(
                RoundedRectangle(cornerRadius: MokunRadius.card, style: .continuous)
                    .fill(MokunTheme.panelBackground)
                    .overlay(
                        RoundedRectangle(cornerRadius: MokunRadius.card, style: .continuous)
                            .strokeBorder(
                                vm.installError == nil ? MokunTheme.borderSoft.opacity(MokunOpacity.nearSolid) : MokunTheme.danger.opacity(0.65),
                                style: StrokeStyle(lineWidth: 1.5, dash: [7, 5])
                            )
                    )
            )
            .onDrop(of: [.fileURL], isTargeted: nil) { providers in
                guard !vm.isInstalling else { return false }
                guard let provider = providers.first else { return false }
                provider.loadItem(forTypeIdentifier: UTType.fileURL.identifier, options: nil) { item, _ in
                    guard let data = item as? Data,
                          let url = URL(dataRepresentation: data, relativeTo: nil) else { return }
                    Task { @MainActor in
                        vm.installSkillPackage(from: url, apiService: apiService, appState: appState)
                    }
                }
                return true
            }

            if let installError = vm.installError {
                Label(installError, systemImage: "exclamationmark.triangle.fill")
                    .font(MokunType.chrome(MokunType.body))
                    .foregroundStyle(MokunTheme.danger)
            }
        }
    }
}

private struct SkillRow: View {
    let skill: SkillState
    let onSelect: () -> Void
    /// Set inside a project: the row shows its origin and this project's switch.
    var onToggle: ((Bool) -> Void)?

    @State private var isHovered = false

    var body: some View {
        HStack(alignment: .center, spacing: 12) {
            MokunIconTile(systemImage: MokunSymbol.skill)

            VStack(alignment: .leading, spacing: 4) {
                HStack(spacing: 6) {
                    Text(skill.name)
                        .font(MokunType.chrome(MokunType.sectionTitle, weight: .semibold))
                        .foregroundStyle(MokunTheme.ink)
                    if onToggle != nil {
                        McpScopeBadge(title: skill.origin.label, tint: MokunTheme.inkSecondary)
                    }
                }
                Text(skill.description.isEmpty ? String(localized: "No description provided yet.") : skill.description)
                    .font(MokunType.chrome(MokunType.body))
                    .foregroundStyle(MokunTheme.inkSecondary)
                    .lineLimit(2)
            }

            Spacer()

            if let onToggle {
                Toggle("", isOn: Binding(get: { skill.projectSwitchOn }, set: onToggle))
                    .labelsHidden()
                    .toggleStyle(.mokunSwitch)
                    .controlSize(.small)
                    .accessibilityLabel("Enable \(skill.name)")
            }

            MokunSymbolImage(name: "chevron.right", pointSize: MokunIconSize.tiny, weight: .semibold)
                .foregroundStyle(MokunTheme.inkMuted)
                .accessibilityHidden(true)
        }
        .padding(12)
        .background(
            RoundedRectangle(cornerRadius: MokunRadius.card, style: .continuous)
                .fill(isHovered ? MokunTheme.panelBackground : MokunTheme.panelBackground)
                .overlay(
                    RoundedRectangle(cornerRadius: MokunRadius.card, style: .continuous)
                        .stroke(MokunTheme.borderSoft.opacity(isHovered ? 0.95 : 0.75), lineWidth: 1)
                )
        )
        .mokunTapAction(perform: onSelect)
        .onHover { isHovered = $0 }
        .accessibilityElement(children: .contain)
        .accessibilityAction(named: "Show details", onSelect)
        .animation(MokunMotion.quick, value: isHovered)
    }
}
