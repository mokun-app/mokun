import SwiftUI

/// Everything the user adds to a message, behind one "+": attachments, the
/// working folder, skills, MCP servers and the two typing shortcuts (commands,
/// file mentions). Skills and MCP open their own panel inside the same popover,
/// with a back chevron to the menu.
struct ComposerAddButton: View {
    let showsWorkingFolder: Bool
    let showsSkillsAndMcp: Bool
    let skills: [SkillState]
    let mcpServers: [ChatComposerMcpEntry]
    let pinnedMcp: Set<String>
    let workingFolder: String?
    let showsCommands: Bool
    let onAttach: () -> Void
    let onPickWorkingFolder: () -> Void
    let onInsertCommandTrigger: () -> Void
    let onInsertFileTrigger: () -> Void
    let onInvokeSkill: (String) -> Void
    let onToggleMcpServer: (String) -> Void
    let onOpenSkillsSettings: () -> Void
    let onOpenMcpSettings: () -> Void

    @State private var isOpen = false
    @State private var panel: Panel = .menu

    private enum Panel { case menu, skills, mcp }

    var body: some View {
        Button {
            panel = .menu
            isOpen.toggle()
        } label: {
            MokunSymbolImage(name: "plus", pointSize: MokunIconSize.toolbar, weight: .medium)
        }
        .buttonStyle(MokunIconButtonStyle(
            size: MokunControlSize.regularIcon,
            cornerRadius: MokunRadius.control,
            isActive: isOpen
        ))
        .help("Attach files, pick a folder, skills or connectors")
        .accessibilityLabel("Add files, folder, skills or connectors")
        .popover(isPresented: $isOpen, arrowEdge: .top) {
            switch panel {
            case .menu: menu
            case .skills:
                ComposerSkillsPanel(
                    skills: skills,
                    onInvoke: { skillId in pick { onInvokeSkill(skillId) }() },
                    onManage: pick(onOpenSkillsSettings),
                    onBack: { panel = .menu }
                )
            case .mcp:
                ComposerMcpPanel(
                    servers: mcpServers,
                    pinned: pinnedMcp,
                    onToggle: onToggleMcpServer,
                    onManage: pick(onOpenMcpSettings),
                    onBack: { panel = .menu }
                )
            }
        }
    }

    private func pick(_ action: @escaping () -> Void) -> () -> Void {
        { isOpen = false; action() }
    }

    private var menu: some View {
        ComposerPopoverScaffold(title: String(localized: "Add to this message"), width: 280) {
            VStack(alignment: .leading, spacing: 2) {
                ComposerMenuRow(
                    icon: "paperclip",
                    title: String(localized: "Attach files"),
                    subtitle: String(localized: "Images, PDFs, documents, code"),
                    action: pick(onAttach)
                )
                if showsWorkingFolder {
                    ComposerMenuRow(
                        icon: workingFolder == nil ? "folder" : "folder.fill",
                        title: workingFolder == nil ? String(localized: "Work in a folder") : String(localized: "Change working folder"),
                        subtitle: workingFolder.map { URL(fileURLWithPath: $0).lastPathComponent }
                            ?? String(localized: "Let Mokun read and write a local folder"),
                        action: pick(onPickWorkingFolder)
                    )
                }
                if showsSkillsAndMcp {
                    ComposerMenuRow(
                        icon: MokunSymbol.skill,
                        title: String(localized: "Skills"),
                        subtitle: ComposerPickerHelp.skills(skills),
                        showsChevron: true
                    ) { panel = .skills }
                    ComposerMenuRow(
                        icon: MokunSymbol.mcp,
                        title: String(localized: "Connectors"),
                        subtitle: ComposerPickerHelp.mcp(servers: mcpServers, pinned: pinnedMcp),
                        badge: pinnedMcp.isEmpty ? nil : "\(pinnedMcp.count)",
                        showsChevron: true
                    ) { panel = .mcp }
                }
                if showsCommands {
                    ComposerMenuRow(
                        icon: "command",
                        title: String(localized: "Commands"),
                        subtitle: "/",
                        action: pick(onInsertCommandTrigger)
                    )
                }
                ComposerMenuRow(
                    icon: MokunAction.fileMention.symbol,
                    title: MokunAction.fileMention.text(),
                    subtitle: "#",
                    action: pick(onInsertFileTrigger)
                )
            }
        }
    }
}
