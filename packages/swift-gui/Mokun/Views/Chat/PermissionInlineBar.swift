// Chat/PermissionInlineBar.swift
// The approval section of the composer dock: what will run, Allow (⏎),
// Always allow (A) with its scope, Deny (Esc). Title, tool label, preview and
// the scopes come from the runtime (`PermissionPresentation`); the glyph sits in
// the dock header (`PermissionInlineCopy`). A dry run's question about an MCP
// tool has two answers only: Run for real, Skip (Esc).

import MokunGUIKit
import SwiftUI

enum PermissionInlineCopy {
    static func headerIcon(for permission: PendingPermission) -> String {
        if permission.isPathPrompt { return "folder.badge.questionmark" }
        if permission.toolName.hasPrefix("mcp_") { return "puzzlepiece.extension.fill" }
        if permission.toolName == "browser" { return "globe" }
        return "terminal.fill"
    }

    /// The runtime's title and tool label (`PermissionPresentation`); only the tool name when a runtime sent none.
    static func title(for permission: PendingPermission) -> String {
        permission.presentation?.title ?? permission.toolName
    }

    /// The tool line, or nil: the runtime sends "" when the title already names the action.
    static func subtitle(for permission: PendingPermission) -> String? {
        guard let subtitle = permission.presentation?.subtitle, !subtitle.isEmpty else { return nil }
        return subtitle
    }

    /// What will run: the runtime's preview, absent for a dry run's question.
    static func commandPreview(for permission: PendingPermission) -> String {
        permission.presentation?.preview ?? permission.reason
    }

    /// The call's arguments as a form (an MCP tool), or nil when the preview is a command.
    static func fields(for permission: PendingPermission) -> [PermissionField]? {
        guard let fields = permission.presentation?.fields, !fields.isEmpty else { return nil }
        return fields
    }

    /// What the card draws as the thing that will happen (form, diff, preview or a dry run's note).
    static func content(
        for permission: PendingPermission,
        parse: (String) -> [ToolDiffPreviewData] = PermissionCardContent.parse
    ) -> PermissionCardContent {
        PermissionCardContent.choose(
            isDryRun: permission.dryRun != nil, hasFields: fields(for: permission) != nil,
            diff: permission.presentation?.diff, parse: parse)
    }

    /// The runtime refused the call outright: answering only dismisses the card.
    static func isRefused(_ permission: PendingPermission) -> Bool {
        permission.presentation?.refused ?? (permission.safetyLevel == "secret_write")
    }

    static func canAllow(_ permission: PendingPermission) -> Bool {
        permission.presentation?.canAllow ?? !isRefused(permission)
    }

    /// The agent's stated reason, when it gave one; nil hides the row.
    static func agentPurpose(for permission: PendingPermission) -> String? {
        let purpose = permission.purpose?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
        return purpose.isEmpty ? nil : purpose
    }
}

struct PermissionInlineBar: View {
    let permission: PendingPermission
    /// Return / A / Esc act only while the draft is empty, so typing is never hijacked
    /// (Return and A also wait out `MokunKeyArming.delay`).
    var armsKeys = true
    @Environment(\.chatEscapeClaimed) private var escapeClaimed
    let onAllow: () -> Void
    let onAllowAlways: (PermissionAlwaysOption) -> Void
    let onAllowAlwaysPath: (String) -> Void
    let onAllowAlwaysRule: (String) -> Void
    let onAllowAlwaysMode: (String) -> Void
    let onDeny: () -> Void

    @State private var showsAlwaysOptions = false
    /// Return and A count only after `MokunKeyArming.delay`; the buttons never wait.
    @State private var isArmed = false
    @Environment(\.composerWindowHeight) private var windowHeight
    /// Height of what stands under the subject (purpose, warning, answers).
    @State private var footerHeight: CGFloat = 0
    @State private var diffMemo = PermissionDiffMemo()

    /// A very short window still shows a few lines of a diff.
    /// @provenance design
    private static let diffMinHeight: CGFloat = 72

    /// What the dock's share of the window leaves once the answers have their room.
    private var diffMaxHeight: CGFloat {
        max(Self.diffMinHeight, ComposerLayoutBudget.dockMaxHeight(windowHeight: windowHeight) - footerHeight - 10)
    }

    private var isRefused: Bool { PermissionInlineCopy.isRefused(permission) }
    private var isDryRunQuestion: Bool { permission.dryRun != nil }
    private var options: [PermissionAlwaysOption] { permission.presentation?.alwaysOptions ?? [] }

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            subject
            VStack(alignment: .leading, spacing: 10) {
                if let why = permission.presentation?.why { proseLine(why) }
                if let purpose = PermissionInlineCopy.agentPurpose(for: permission) { purposeRow(purpose) }
                if let warning = permission.safetyWarning, !warning.isEmpty { warningRow(warning) }
                actions
            }
            .onGeometryChange(for: CGFloat.self) { $0.size.height } action: { footerHeight = $0 }
        }
        .task(id: permission.toolCallId) {
            isArmed = false
            MokunAnnouncer.announce(
                [PermissionInlineCopy.title(for: permission), PermissionInlineCopy.subtitle(for: permission)]
                    .compactMap { $0 }
                    .joined(separator: ". ")
            )
            isArmed = await MokunKeyArming.waitUntilArmed()
        }
    }

    @ViewBuilder
    private var subject: some View {
        switch PermissionInlineCopy.content(for: permission, parse: diffMemo.files) {
        case .dryRun:
            if let dryRun = permission.dryRun { dryRunNote(dryRun) }
        case .fields:
            if let sentence = permission.presentation?.sentence { sentenceLine(sentence) }
            proseLine(PermissionInlineCopy.commandPreview(for: permission))
            PermissionFieldList(fields: permission.presentation?.fields ?? [])
        case .diff(let files):
            PermissionDiffBox(files: files, maxHeight: diffMaxHeight)
                .id(permission.toolCallId)
        case .preview:
            commandBox
        }
    }

    private var commandBox: some View {
        ScrollView(.vertical) {
            Text(PermissionInlineCopy.commandPreview(for: permission))
                .font(MokunType.mono(MokunType.monoCaption))
                .foregroundStyle(MokunTheme.ink)
                .textSelection(.enabled)
                .frame(maxWidth: .infinity, alignment: .leading)
                .fixedSize(horizontal: false, vertical: true)
        }
        .frame(maxHeight: 180)
        .padding(.horizontal, 10)
        .padding(.vertical, 8)
        .background(
            RoundedRectangle(cornerRadius: MokunRadius.tile, style: .continuous)
                .fill(MokunTheme.panelBackground)
                .overlay(
                    RoundedRectangle(cornerRadius: MokunRadius.tile, style: .continuous)
                        .stroke(MokunTheme.borderSoft, lineWidth: 1)
                )
        )
    }

    /// What the call does, in the connector's words as the runtime learned them.
    private func sentenceLine(_ sentence: String) -> some View {
        Text(sentence)
            .font(MokunType.chrome(MokunType.body))
            .foregroundStyle(MokunTheme.ink)
            .textSelection(.enabled)
            .frame(maxWidth: .infinity, alignment: .leading)
            .fixedSize(horizontal: false, vertical: true)
    }

    /// Why the call is asked: beside a form that is the preview, beside a command or a change its own text.
    private func proseLine(_ text: String) -> some View {
        Text(text)
            .font(MokunType.chrome(MokunType.bodySmall))
            .foregroundStyle(MokunTheme.inkSecondary)
            .textSelection(.enabled)
            .frame(maxWidth: .infinity, alignment: .leading)
            .fixedSize(horizontal: false, vertical: true)
    }

    private func dryRunNote(_ ask: AgentDryRunAsk) -> some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(AgentDryRunAsk.explanation)
                .font(MokunType.chrome(MokunType.bodySmall))
                .foregroundStyle(MokunTheme.ink)
                .fixedSize(horizontal: false, vertical: true)
            if let hint = ask.hint {
                Text(hint.caption)
                    .font(MokunType.chrome(MokunType.caption))
                    .foregroundStyle(MokunTheme.inkMuted)
                    .fixedSize(horizontal: false, vertical: true)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    /// The agent's own words sit below the runtime's description and are
    /// marked as such: page text can steer what the agent writes here.
    private func purposeRow(_ purpose: String) -> some View {
        HStack(alignment: .firstTextBaseline, spacing: 6) {
            Image(systemName: "text.bubble")
                .font(MokunType.glyph(MokunIconSize.inline, weight: .semibold))
                .foregroundStyle(MokunTheme.inkMuted)
                .accessibilityHidden(true)
            Text("\(Text("Agent:").fontWeight(.semibold)) \(purpose)")
                .font(MokunType.chrome(MokunType.caption))
                .foregroundStyle(MokunTheme.inkMuted)
                .textSelection(.enabled)
                .fixedSize(horizontal: false, vertical: true)
            Spacer(minLength: 0)
        }
        .help("The agent's own reason. The box above is what will actually run.")
    }

    private func warningRow(_ warning: String) -> some View {
        HStack(alignment: .top, spacing: 8) {
            Image(systemName: isRefused ? "hand.raised.fill" : "exclamationmark.triangle.fill")
                .font(MokunType.glyph(MokunIconSize.inline, weight: .semibold))
                .foregroundStyle(MokunTheme.danger)
                .accessibilityHidden(true)
            VStack(alignment: .leading, spacing: 2) {
                Text(warning)
                    .font(MokunType.chrome(MokunType.caption, weight: .semibold))
                    .foregroundStyle(MokunTheme.ink)
                    .fixedSize(horizontal: false, vertical: true)
                Text(isRefused
                     ? String(localized: "Mokun will not run this.")
                     : String(localized: "This cannot be remembered — you will be asked every time."))
                    .font(MokunType.chrome(MokunType.caption))
                    .foregroundStyle(MokunTheme.inkMuted)
            }
            Spacer(minLength: 0)
        }
        .padding(.horizontal, 10)
        .padding(.vertical, 8)
        .background(
            RoundedRectangle(cornerRadius: MokunRadius.tile, style: .continuous)
                .fill(MokunTheme.danger.opacity(MokunOpacity.tint))
                .overlay(
                    RoundedRectangle(cornerRadius: MokunRadius.tile, style: .continuous)
                        .stroke(MokunTheme.danger.opacity(MokunOpacity.tintStrong), lineWidth: 1)
                )
        )
    }

    /// Deny on the left, the grant on the right where Send sits.
    private var actions: some View {
        HStack(spacing: 8) {
            Button(action: onDeny) {
                HStack(spacing: 6) {
                    Text(isRefused ? String(localized: "Close") : isDryRunQuestion ? String(localized: "Skip") : String(localized: "Deny"))
                    keycap("esc")
                }
            }
            .buttonStyle(MokunSecondaryButtonStyle(size: .medium))
            .fixedSize()
            .keyboardShortcut(armsKeys && !escapeClaimed ? KeyboardShortcut(.escape, modifiers: []) : nil)
            .help(isRefused ? String(localized: "Dismiss") : isDryRunQuestion ? String(localized: "Skip") : String(localized: "Deny this action"))

            Spacer(minLength: 0)

            if PermissionInlineCopy.canAllow(permission) {
                if !options.isEmpty { alwaysButton }
                if isDryRunQuestion {
                    Button("Run for real", action: onAllow)
                        .buttonStyle(MokunSecondaryButtonStyle(size: .medium))
                        .fixedSize()
                } else {
                    Button(action: onAllow) {
                        HStack(spacing: 6) {
                            Text("Allow once")
                            Text("⏎").font(MokunType.chrome(MokunType.caption)).opacity(MokunOpacity.strong)
                                .accessibilityHidden(true)
                        }
                    }
                    .buttonStyle(MokunPrimaryButtonStyle(size: .medium))
                    .fixedSize()
                    .keyboardShortcut(armsKeys && isArmed ? KeyboardShortcut(.return, modifiers: []) : nil)
                }
            }
        }
    }

    private func keycap(_ text: String) -> some View {
        Text(text)
            .font(MokunType.mono(MokunType.badge, weight: .semibold))
            .foregroundStyle(MokunTheme.inkMuted)
            .accessibilityHidden(true)
    }

    /// One scope grants directly; several open a menu of them.
    private var alwaysButton: some View {
        Button {
            if options.count == 1, let only = options.first { grant(only) } else { showsAlwaysOptions.toggle() }
        } label: {
            HStack(spacing: 6) {
                Text(permission.presentation?.alwaysLabel ?? "")
                    .lineLimit(1)
                    .truncationMode(.middle)
                    .frame(maxWidth: 220, alignment: .leading)
                if options.count > 1 {
                    Image(systemName: "chevron.down")
                        .font(MokunType.glyph(MokunIconSize.chevron, weight: .semibold))
                        .foregroundStyle(MokunTheme.inkMuted)
                        .accessibilityHidden(true)
                } else {
                    keycap("A")
                }
            }
        }
        .buttonStyle(MokunSecondaryButtonStyle(size: .medium))
        .layoutPriority(-1)
        .keyboardShortcut(armsKeys && isArmed ? KeyboardShortcut("a", modifiers: []) : nil)
        .help(options.count == 1 ? (options.first?.help ?? "") : (permission.presentation?.alwaysLabel ?? ""))
        .popover(isPresented: $showsAlwaysOptions, arrowEdge: .top) {
            ComposerPopoverScaffold(title: String(localized: "Always allow without asking"), width: 300) {
                VStack(alignment: .leading, spacing: 10) {
                    ForEach(Array(PermissionAlwaysOption.sections(options).enumerated()), id: \.offset) { _, section in
                        alwaysSection(section.heading, section.options)
                    }
                }
            }
        }
    }

    private func alwaysSection(_ heading: String?, _ options: [PermissionAlwaysOption]) -> some View {
        VStack(alignment: .leading, spacing: 2) {
            if let heading {
                Text(heading)
                    .font(MokunType.chrome(MokunType.bodySmall, weight: .semibold))
                    .foregroundStyle(MokunTheme.ink)
                    .lineLimit(1)
                    .truncationMode(.middle)
                    .help(options.first?.help ?? "")
                    .accessibilityAddTraits(.isHeader)
            }
            ForEach(options) { option in
                ComposerMenuRow(icon: "checkmark.shield", title: option.shortLabel ?? option.label, titleLines: 3) {
                    showsAlwaysOptions = false
                    grant(option)
                }
                .accessibilityLabel(option.label)
            }
        }
    }

    private func grant(_ option: PermissionAlwaysOption) {
        switch option.kind {
        case .path: onAllowAlwaysPath(option.value)
        case .rule: onAllowAlwaysRule(option.value)
        case .mode: onAllowAlwaysMode(option.value)
        case .prefix, .mcpTool: onAllowAlways(option)
        }
    }
}
