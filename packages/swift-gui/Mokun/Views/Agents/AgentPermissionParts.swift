// Agents/AgentPermissionParts.swift
// Small pieces of the permission editor: the dry run's access glyph, a rule chip with its level menu and change
// mark, the dashed add chip and its inline entry. Layout only; the runtime decides what is unused.

import AppKit
import SwiftUI

/// What a dry run's built-in call would have done, as a glyph and a word, never colour alone; delete is the one red.
struct AgentAccessIcon: View {
    let access: AgentToolAccess
    var pointSize: CGFloat = MokunIconSize.inline

    var body: some View {
        MokunSymbolImage(name: name, pointSize: pointSize, weight: .semibold)
            .foregroundStyle(access == .delete ? MokunTheme.danger : MokunTheme.inkSecondary)
            .accessibilityLabel(label)
            .help(label)
    }

    private var name: String {
        switch access {
        case .read: return "eye"
        case .write: return "square.and.pencil"
        case .delete: return "trash"
        }
    }

    private var label: String {
        switch access {
        case .read: return String(localized: "Reads")
        case .write: return String(localized: "Creates or changes")
        case .delete: return String(localized: "Deletes")
        }
    }
}

extension EnvironmentValues {
    /// A new agent never ran, so "Not used yet" under every rule is noise there.
    @Entry var agentShowsUsage = true
}

extension AgentGrantRow {
    /// "Last used 3 days ago" or "Not used yet" for the chip's tooltip; nil once the stale warning says it.
    var usageText: String? {
        switch usage {
        case .neverUsed: return String(localized: "Not used yet")
        case .used(let date): return String(localized: "Last used \(date.formatted(.relative(presentation: .named)))")
        case .unused: return nil
        }
    }
}

extension AgentGrantItem.ToolScope {
    var text: String {
        switch self {
        case .all: return String(localized: "All tools")
        case .tools(let count): return String(localized: "\(count) tools")
        }
    }
}

/// A rule as an editable chip on one line: its words, the folder's level as a trailing menu, the
/// New / Edited mark against the saved agent, and Remove (Undo while it is struck through).
/// Usage and a stale rule's warning sit in the tooltip and the mark, not on a second line.
struct AgentGrantChip: View {
    let chip: AgentGrantItem
    let row: AgentGrantRow
    var locked = false
    /// Nil: the chip has no tool list; otherwise whether that list is open.
    var toolsExpanded: Bool?
    let onSetAccess: (AgentGrantItem.Access) -> Void
    let onRemove: () -> Void
    let onUndo: () -> Void
    var onToggleTools: () -> Void = {}
    @Environment(\.agentShowsUsage) private var showsUsage

    private var removed: Bool { chip.status == .removed }
    private var stale: Bool { row.usage == .unused && showsUsage && !removed }

    var body: some View {
        HStack(spacing: 6) {
            if let toolsExpanded {
                Button(action: onToggleTools) {
                    MokunSymbolImage(name: toolsExpanded ? "chevron.down" : "chevron.right", pointSize: MokunIconSize.chevron, weight: .bold)
                        .foregroundStyle(MokunTheme.inkMuted)
                        .frame(width: MokunControlSize.miniIcon, height: MokunControlSize.miniIcon)
                }
                .buttonStyle(.plain)
                .help(String(localized: "Show the tools"))
                .accessibilityLabel(String(localized: "Show the tools of \(chip.label)"))
                .accessibilityValue(toolsExpanded ? String(localized: "Expanded") : String(localized: "Collapsed"))
            }
            words
            if chip.pattern {
                Text(String(localized: "Placeholder")).font(MokunType.chrome(MokunType.caption)).foregroundStyle(MokunTheme.inkMuted)
            }
            if let scope { Text(scope).font(MokunType.chrome(MokunType.caption)).foregroundStyle(MokunTheme.inkMuted) }
            if chip.access != nil { levelMenu }
            if stale {
                MokunSymbolImage(name: "exclamationmark.triangle", pointSize: MokunIconSize.caption, weight: .semibold)
                    .foregroundStyle(MokunTheme.warning)
                    .help(String(localized: "Not used in 30 days — remove?"))
                    .accessibilityLabel(String(localized: "Not used in 30 days — remove?"))
            }
            if let tag { Text(tag).font(MokunType.chrome(MokunType.badge, weight: .semibold)).foregroundStyle(MokunTheme.accent) }
            if removed {
                Button("Undo", action: onUndo)
                    .buttonStyle(MokunSecondaryButtonStyle(size: .mini))
            } else if !locked {
                AgentRemoveButton(
                    help: String(localized: "Remove this permission"),
                    label: String(localized: "Remove \(chip.label)"),
                    action: onRemove
                )
            }
        }
        .agentChipChrome(tone: tone)
        .help(showsUsage && !removed ? row.usageText ?? "" : "")
        .accessibilityElement(children: .contain)
    }

    private var words: some View {
        HStack(spacing: 6) {
            if case .browser = chip.kind {
                MokunSymbolImage(name: "cursorarrow", pointSize: MokunIconSize.caption, weight: .semibold)
                    .foregroundStyle(MokunTheme.inkSecondary)
                    .help(String(localized: "May operate this site in the browser"))
            }
            Text(chip.label)
                .font(monospaced ? MokunType.mono(MokunType.monoCaption) : MokunType.chrome(MokunType.bodySmall, weight: .medium))
                .foregroundStyle(MokunTheme.ink)
                .strikethrough(removed)
                .lineLimit(1)
                .truncationMode(.middle)
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel(spoken)
    }

    /// What the visuals leave unsaid: reading is the unmarked default of a site.
    private var spoken: String {
        switch chip.kind {
        case .fetch: return String(localized: "\(chip.label), the agent may read pages")
        case .browser: return String(localized: "\(chip.label), the agent may operate it in the browser")
        default: return chip.label
        }
    }

    /// "· 3 tools" after a connection's name, or why it has none.
    private var scope: String? {
        guard case .connection = chip.kind, !removed else { return nil }
        if !chip.connected { return "· " + String(localized: "Not connected") }
        return chip.toolScope.map { "· " + $0.text }
    }

    private var monospaced: Bool {
        switch chip.kind {
        case .command: return true
        case .other: return chip.label == chip.rules.first
        default: return false
        }
    }

    private var tag: String? {
        switch chip.status {
        case .added: return String(localized: "New")
        case .edited: return String(localized: "Edited")
        case .unchanged, .removed: return nil
        }
    }

    private var tone: MokunChipTone {
        switch chip.status {
        case .added, .edited: return .accent
        case .removed: return .danger
        case .unchanged: return .neutral
        }
    }

    private var levelMenu: some View {
        let level = chip.access ?? .read
        var choices: [(AgentGrantItem.Access, String)] = [(.read, String(localized: "Read")), (.readWrite, String(localized: "Read & write"))]
        if case .folder = chip.kind { choices.append((.delete, String(localized: "Read, write and delete"))) }
        return MokunMenuButton {
            ForEach(choices, id: \.0) { access, title in
                Button(title) { onSetAccess(access) }
            }
        } label: {
            HStack(spacing: 4) {
                Text(level == .delete ? String(localized: "Can also delete") : level == .readWrite ? String(localized: "Read & write") : String(localized: "Read"))
                    .font(MokunType.chrome(MokunType.caption, weight: .medium))
                MokunSymbolImage(name: "chevron.down", pointSize: MokunIconSize.chevron, weight: .bold)
            }
            .foregroundStyle(level == .delete ? MokunTheme.danger : MokunTheme.inkSecondary)
        }
        .fixedSize()
        .disabled(removed || locked)
        .accessibilityLabel(String(localized: "Access to \(chip.label)"))
    }
}

/// A dashed "+ …" chip: an add action, an offer or the skills' picker, one look everywhere.
struct AgentAddButton: View {
    let title: String
    var hint: String?
    var locked = false
    let accessibilityTitle: String
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            AgentAddLabel(title: title, hint: hint)
        }
        .buttonStyle(.plain)
        .disabled(locked)
        .agentDashedChipChrome()
        .accessibilityLabel(accessibilityTitle)
    }
}

/// The "+ title" words of a dashed chip.
struct AgentAddLabel: View {
    let title: String
    var hint: String?

    var body: some View {
        HStack(spacing: 6) {
            MokunSymbolImage(name: "plus", pointSize: MokunIconSize.chevron, weight: .bold)
                .accessibilityHidden(true)
            Text(title)
                .font(MokunType.chrome(MokunType.bodySmall, weight: .medium))
                .foregroundStyle(MokunTheme.ink)
                .lineLimit(1)
                .truncationMode(.middle)
            if let hint {
                Text(hint)
                    .font(MokunType.chrome(MokunType.caption))
                    .foregroundStyle(MokunTheme.inkMuted)
                    .lineLimit(1)
            }
        }
        .foregroundStyle(MokunTheme.inkSecondary)
        .contentShape(Rectangle())
    }
}

/// An add chip turned into a text field: Return adds, Esc cancels; `accessory` is the compact choice beside the text.
struct AgentInlineEntry<Accessory: View>: View {
    let placeholder: String
    let accessibilityTitle: String
    var monospaced = false
    /// Returns false when the text named nothing usable.
    let onAdd: (String) async -> Bool
    let onCancel: () -> Void
    @ViewBuilder let accessory: () -> Accessory

    @State private var text = ""
    @State private var rejected = false
    @FocusState private var focused: Bool

    var body: some View {
        HStack(spacing: 8) {
            MokunSymbolImage(name: "plus", pointSize: MokunIconSize.chevron, weight: .bold)
                .foregroundStyle(MokunTheme.inkSecondary)
                .accessibilityHidden(true)
            TextField("", text: $text, prompt: Text(verbatim: placeholder))
                .textFieldStyle(.plain)
                .font(monospaced ? MokunType.mono(MokunType.monoCaption) : MokunType.chrome(MokunType.bodySmall, weight: .medium))
                .foregroundStyle(MokunTheme.ink)
                .frame(width: 150)
                .focused($focused)
                .onSubmit(add)
                .onKeyPress(.escape) {
                    onCancel()
                    return .handled
                }
                .onChange(of: text) { _, _ in rejected = false }
                .accessibilityLabel(accessibilityTitle)
            accessory()
        }
        .agentDashedChipChrome(invalid: rejected)
        .mokunFocusOnAppear { focused = true }
    }

    private func add() {
        let entry = text.trimmingCharacters(in: .whitespaces)
        guard !entry.isEmpty else { return }
        Task { @MainActor in
            if await onAdd(entry) { onCancel() } else { rejected = true }
        }
    }
}

/// The small "x" that removes a chip, rule or trigger.
struct AgentRemoveButton: View {
    let help: String
    let label: String
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            MokunSymbolImage(name: "xmark", pointSize: MokunIconSize.chevron, weight: .bold)
                .foregroundStyle(MokunTheme.inkMuted)
                .frame(width: MokunControlSize.miniIcon, height: MokunControlSize.miniIcon)
                .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .help(help)
        .accessibilityLabel(label)
    }
}

extension View {
    /// The pill behind a removable chip; `tone` tints it for a rule the draft added, changed or dropped.
    func agentChipChrome(tone: MokunChipTone = .neutral) -> some View {
        let tint: Color? = switch tone {
        case .neutral: nil
        case .danger: MokunTheme.danger
        default: MokunTheme.accent
        }
        let shape = RoundedRectangle(cornerRadius: MokunRadius.control, style: .continuous)
        return padding(.horizontal, 10)
            .frame(minHeight: MokunControlSize.row)
            .background(
                shape
                    .fill((tint ?? MokunTheme.panelMuted).opacity(tint == nil ? MokunOpacity.strong : MokunOpacity.tint))
                    .overlay(shape.stroke(tint?.opacity(MokunOpacity.faint) ?? MokunTheme.borderSoft, lineWidth: 1))
            )
    }

    /// The dashed outline of an add action, offer or inline entry; `invalid` rims a refused entry in red.
    func agentDashedChipChrome(invalid: Bool = false) -> some View {
        let shape = RoundedRectangle(cornerRadius: MokunRadius.control, style: .continuous)
        return padding(.horizontal, 10)
            .frame(minHeight: MokunControlSize.row)
            .background(shape.strokeBorder(invalid ? MokunTheme.danger : MokunTheme.borderSoft, style: StrokeStyle(lineWidth: 1, dash: [3, 3])))
    }
}
