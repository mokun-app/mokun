// Chat/ComposerChip.swift
// The chips of the composer's context strip: what travels with the next
// message, framed by `MokunChip`.

import SwiftUI

/// The small dot that marks a skill working on this turn; still under Reduce Motion.
struct ComposerLiveDot: View {
    @State private var dim = false

    var body: some View {
        Circle()
            .fill(MokunTheme.accent)
            .frame(width: MokunIconSize.statusDot, height: MokunIconSize.statusDot)
            .opacity(dim ? 0.35 : 1)
            .onAppear { withAnimation(MokunMotion.pulse) { dim = true } }
            .accessibilityHidden(true)
    }
}

/// Skills chip: the live dot and the names of the skills working in the running turn.
struct ComposerSkillsChip: View {
    let skills: [SkillState]
    let activeNames: [String]
    let showsLabel: Bool
    let onInvoke: (String) -> Void
    let onManage: () -> Void

    @State private var isOpen = false

    var body: some View {
        Button { isOpen.toggle() } label: {
            MokunChip(tone: .accent) {
                ComposerLiveDot()
                Text(label)
                    .lineLimit(1)
                    .truncationMode(.tail)
                    .frame(maxWidth: 200, alignment: .leading)
            }
        }
        .buttonStyle(.plain)
        .focusable(false)
        .help(help)
        .accessibilityLabel(help)
        .popover(isPresented: $isOpen, arrowEdge: .top) {
            ComposerSkillsPanel(
                skills: skills,
                onInvoke: { skillId in
                    isOpen = false
                    onInvoke(skillId)
                },
                onManage: {
                    isOpen = false
                    onManage()
                }
            )
        }
    }

    private var label: String {
        showsLabel ? activeNames.joined(separator: ", ") : "\(activeNames.count)"
    }

    private var help: String {
        String(localized: "Active this turn: \(activeNames.joined(separator: ", ")). Skill instructions are in the model context; file and shell tools are enabled when needed.")
    }
}

/// MCP chip: the servers pinned to this chat.
struct ComposerMcpChip: View {
    let servers: [ChatComposerMcpEntry]
    let pinned: Set<String>
    let showsLabel: Bool
    let isSaving: Bool
    let onToggle: (String) -> Void
    let onManage: () -> Void

    @State private var isOpen = false

    var body: some View {
        Button { isOpen.toggle() } label: {
            MokunChip(tone: .neutral) {
                MokunSymbolImage(name: MokunSymbol.mcp, pointSize: MokunIconSize.inline, weight: .medium)
                Text(label)
                    .lineLimit(1)
                    .truncationMode(.tail)
                    .frame(maxWidth: 160, alignment: .leading)
            }
        }
        .buttonStyle(.plain)
        .focusable(false)
        .allowsHitTesting(!isSaving)
        .help(ComposerPickerHelp.mcp(servers: servers, pinned: pinned))
        .accessibilityLabel(ComposerPickerHelp.mcp(servers: servers, pinned: pinned))
        .popover(isPresented: $isOpen, arrowEdge: .top) {
            ComposerMcpPanel(servers: servers, pinned: pinned, onToggle: onToggle) {
                isOpen = false
                onManage()
            }
        }
    }

    private var label: String {
        if !showsLabel || pinned.count > 1 {
            return showsLabel ? String(localized: "\(pinned.count) servers") : "\(pinned.count)"
        }
        return pinned.first.map(ChatComposerMcpCatalog.displayName(for:)) ?? ""
    }
}

/// The active `/command`: its id and name; the remove button takes it out of the draft.
struct ComposerCommandChip: View {
    let command: ComposerSlashCommand
    let onRemove: () -> Void

    var body: some View {
        MokunChip(tone: .accent) {
            Image(systemName: command.icon)
                .font(MokunType.glyph(MokunIconSize.inline, weight: .semibold))
                .accessibilityHidden(true)
            Text("/\(command.id)")
                .font(MokunType.mono(MokunType.monoCaption, weight: .semibold))
            Button(action: onRemove) {
                Image(systemName: "xmark")
                    .font(MokunType.glyph(MokunIconSize.tiny, weight: .bold))
                    .accessibilityHidden(true)
            }
            .buttonStyle(.plain)
            .help("Remove command")
            .accessibilityLabel("Remove command")
        }
        .help("/\(command.id) · \(command.label) — \(command.detail)")
    }
}

/// Replaces the old banner: this draft rewrites a sent message. Esc or the chip cancels.
struct ComposerEditingChip: View {
    let showsLabel: Bool
    let messageId: String
    let onCancel: () -> Void

    var body: some View {
        Button(action: onCancel) {
            MokunChip(tone: .accent) {
                MokunSymbolImage(name: MokunSymbol.edit, pointSize: MokunIconSize.inline, weight: .medium)
                if showsLabel {
                    Text("Editing message — resubmits from here")
                        .lineLimit(1)
                }
                Text("esc")
                    .font(MokunType.mono(MokunType.badge, weight: .semibold))
                    .foregroundStyle(MokunTheme.inkMuted)
            }
        }
        .buttonStyle(.plain)
        .focusable(false)
        .help("Cancel edit (\(messageId))")
        .accessibilityLabel("Cancel editing message")
    }
}
