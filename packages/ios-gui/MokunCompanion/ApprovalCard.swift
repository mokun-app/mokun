import MokunGUIKit
import SwiftUI

/// The tool-permission ask, inline in the transcript where the work stopped. The command is what will
/// run (monospaced); the agent's own reason sits quietly under it, marked as the agent's. A flagged
/// command makes Deny the emphasised answer. Remember choices appear only when the ask offered them.
struct ApprovalCard: View {
    let ask: PendingPermission
    /// Answers the ask; the outcome comes back so the chat can say when another client answered first.
    let onDecide: (ApprovalDecision) async -> ApprovalOutcome
    var onOutcome: (ApprovalOutcome) -> Void = { _ in }

    @State private var busy = false
    private var choices: ApprovalChoices { ApprovalChoices.make(for: ask) }

    var body: some View {
        VStack(alignment: .leading, spacing: CompanionSpace.s12) {
            header
            if let warning = ask.safetyWarning, !warning.isEmpty { SafetyBanner(warning: warning, refused: !choices.canAllow) }
            subject
            if let why = ask.presentation?.why { proseLine(why) }
            if let purpose = ask.agentPurpose { PurposeRow(text: purpose) }
            actions
        }
        .padding(CompanionSpace.s14)
        .background(
            RoundedRectangle(cornerRadius: CompanionRadius.card, style: .continuous)
                .fill(CompanionTheme.panelBackground)
                .overlay(
                    RoundedRectangle(cornerRadius: CompanionRadius.card, style: .continuous)
                        .stroke(ask.isSafetyFlagged ? CompanionTheme.danger.opacity(CompanionOpacity.strong) : CompanionTheme.borderSoft, lineWidth: 1)
                )
        )
        .disabled(busy)
        .accessibilityElement(children: .contain)
        .accessibilityLabel(title)
    }

    // MARK: - Subject

    /// What the card draws as the thing that will happen (form, diff, preview or a dry run's note).
    static func content(for ask: PendingPermission) -> PermissionCardContent {
        PermissionCardContent.choose(
            isDryRun: ApprovalChoices.make(for: ask).kind == .dryRun,
            hasFields: !(ask.presentation?.fields ?? []).isEmpty,
            diff: ask.presentation?.diff,
            parse: { ToolDiffParseCache.shared.previews(toolName: nil, text: "", structuredDiff: $0) })
    }

    @ViewBuilder
    private var subject: some View {
        switch Self.content(for: ask) {
        case .dryRun:
            Text("Mokun is checking what this tool would do. Allow to run it for real, or skip it.")
                .companionFont(CompanionTheme.chrome(CompanionType.label))
                .foregroundStyle(CompanionTheme.ink)
        case .fields:
            if let sentence = ask.presentation?.sentence {
                Text(sentence)
                    .companionFont(CompanionTheme.chrome(CompanionType.callout))
                    .foregroundStyle(CompanionTheme.ink)
                    .fixedSize(horizontal: false, vertical: true)
            }
            // Beside a form the preview is prose (why the call is asked), not a command to read.
            ForEach(previewLines, id: \.self, content: proseLine)
            FieldList(fields: ask.presentation?.fields ?? [])
        case .diff(let files):
            DiffBox(files: files)
                .id(ask.toolCallId)
        case .preview:
            CommandBox(lines: previewLines)
        }
    }

    private func proseLine(_ text: String) -> some View {
        Text(text)
            .companionFont(CompanionTheme.chrome(CompanionType.label))
            .foregroundStyle(CompanionTheme.inkSecondary)
            .fixedSize(horizontal: false, vertical: true)
    }

    // MARK: - Header

    private var header: some View {
        HStack(alignment: .center, spacing: CompanionSpace.s10) {
            Image(systemName: glyph)
                .companionFont(CompanionTheme.chrome(CompanionIconSize.title, weight: .semibold))
                .foregroundStyle(ask.isSafetyFlagged ? CompanionTheme.danger : CompanionTheme.inkSecondary)
                .accessibilityHidden(true)
            VStack(alignment: .leading, spacing: CompanionSpace.s2) {
                Text(title)
                    .companionFont(CompanionTheme.chrome(CompanionType.callout, weight: .semibold))
                    .foregroundStyle(CompanionTheme.ink)
                Text(subtitle)
                    .companionFont(CompanionTheme.chrome(CompanionType.caption))
                    .foregroundStyle(CompanionTheme.inkMuted)
                    .lineLimit(1)
                    .truncationMode(.middle)
            }
            Spacer(minLength: CompanionSpace.s0)
        }
    }

    private var tool: String { ask.toolName ?? "" }

    private var glyph: String {
        if ask.rememberPathPrefix != nil { return "folder.badge.questionmark" }
        if tool.hasPrefix("mcp_") { return "puzzlepiece.extension.fill" }
        return tool == "browser" ? "globe" : "terminal.fill"
    }

    /// The runtime's title and tool label (`PermissionPresentation`); only the tool name when a runtime sent none.
    private var title: String { ask.presentation?.title ?? tool }
    private var subtitle: String { ask.presentation?.subtitle ?? "" }

    /// What will run, as the runtime describes it; the ask's own reason when it sent no preview.
    private var previewLines: [String] {
        [ask.presentation?.preview ?? ask.reason ?? ""].filter { !$0.isEmpty }
    }

    // MARK: - Answers

    private var actions: some View {
        HStack(spacing: CompanionSpace.s8) {
            ApprovalButton(
                title: choices.kind == .refused ? String(localized: "Close")
                    : choices.kind == .dryRun ? String(localized: "Skip") : String(localized: "Deny"),
                role: choices.denyIsDefault || choices.kind == .refused ? .primary : .secondary
            ) { decide(.deny) }
            Spacer(minLength: CompanionSpace.s0)
            if choices.canAllow {
                if let only = choices.directRemember {
                    ApprovalButton(title: ask.presentation?.alwaysLabel ?? only.label, role: .secondary) { decide(.allow(only)) }
                        .accessibilityHint(only.label)
                } else if !choices.remember.isEmpty {
                    rememberMenu
                }
                ApprovalButton(
                    title: choices.kind == .dryRun ? String(localized: "Run for real") : String(localized: "Allow"),
                    role: choices.denyIsDefault ? .danger : .primary
                ) { decide(.allowOnce) }
            }
        }
    }

    private var rememberMenu: some View {
        Menu {
            ForEach(choices.remember) { option in
                Button { decide(.allow(option)) } label: {
                    Label(option.label, systemImage: "checkmark.shield")
                }
            }
        } label: {
            HStack(spacing: CompanionSpace.s4) {
                Text(ask.presentation?.alwaysLabel ?? "")
                Image(systemName: "chevron.down").companionFont(CompanionTheme.chrome(CompanionIconSize.chevron, weight: .semibold))
            }
            .companionFont(CompanionTheme.chrome(CompanionType.label, weight: .medium))
            .foregroundStyle(CompanionTheme.ink)
            .padding(.horizontal, CompanionSpace.s10)
            .padding(.vertical, CompanionSpace.s8)
            .hitTarget(44)
        }
        .accessibilityLabel("Remember this answer")
    }

    private func decide(_ decision: ApprovalDecision) {
        guard !busy else { return }
        busy = true
        switch decision {
        case .deny: Haptics.warning()
        case .allowOnce, .allow: Haptics.success()
        }
        Task {
            let outcome = await onDecide(decision)
            busy = false
            onOutcome(outcome)
        }
    }
}

// MARK: - Parts

private struct CommandBox: View {
    let lines: [String]

    var body: some View {
        ScrollView(.vertical) {
            VStack(alignment: .leading, spacing: CompanionSpace.s6) {
                ForEach(Array(lines.enumerated()), id: \.offset) { index, line in
                    if index > 0 { Divider().opacity(CompanionOpacity.faint) }
                    Text(line)
                        .companionFont(CompanionTheme.mono(CompanionType.caption))
                        .foregroundStyle(CompanionTheme.ink)
                        .textSelection(.enabled)
                        .frame(maxWidth: .infinity, alignment: .leading)
                }
            }
        }
        .verticalScrollCue(animation: CompanionMotion.quick)
        .frame(maxHeight: CommandBox.maxHeight)
        .padding(CompanionSpace.s10)
        .background(
            RoundedRectangle(cornerRadius: CompanionRadius.tile, style: .continuous)
                .fill(CompanionTheme.panelMuted)
        )
    }

    /// A long command scrolls inside the card rather than pushing the buttons off a small screen.
    private static let maxHeight: CGFloat = 180
}

/// The file edit asked about: every file's diff one after the other.
private struct DiffBox: View {
    let files: [ToolDiffPreviewData]

    var body: some View {
        ScrollView(.vertical) {
            VStack(alignment: .leading, spacing: CompanionSpace.s8) {
                ForEach(files) { ToolDiffPreview(preview: $0) }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
        }
        .verticalScrollCue(animation: CompanionMotion.quick)
        .frame(maxHeight: DiffBox.maxHeight)
    }

    /// A long diff scrolls inside the card rather than pushing the buttons off a small screen.
    /// @provenance design
    private static let maxHeight: CGFloat = 260
}

/// The call's arguments as a read-only form: a label above each value, a long or multi-line
/// value monospaced, nested fields indented under their group.
private struct FieldList: View {
    let fields: [PermissionField]

    var body: some View {
        ScrollView(.vertical) {
            VStack(alignment: .leading, spacing: CompanionSpace.s8) {
                ForEach(Array(fields.enumerated()), id: \.offset) { _, field in
                    VStack(alignment: .leading, spacing: CompanionSpace.s2) {
                        Text(field.label)
                            .companionFont(CompanionTheme.chrome(CompanionType.caption, weight: .semibold))
                            .foregroundStyle(field.isGroup ? CompanionTheme.ink : CompanionTheme.inkMuted)
                        if !field.isGroup {
                            Text(field.value)
                                .companionFont(field.isBlock ? CompanionTheme.mono(CompanionType.caption) : CompanionTheme.chrome(CompanionType.label))
                                .foregroundStyle(CompanionTheme.ink)
                                .textSelection(.enabled)
                                .frame(maxWidth: .infinity, alignment: .leading)
                        }
                    }
                    .padding(.leading, CGFloat(field.depth) * CompanionSpace.s12)
                    .accessibilityElement(children: .combine)
                }
            }
        }
        .verticalScrollCue(animation: CompanionMotion.quick)
        .frame(maxHeight: FieldList.maxHeight)
        .padding(CompanionSpace.s10)
        .background(
            RoundedRectangle(cornerRadius: CompanionRadius.tile, style: .continuous)
                .fill(CompanionTheme.panelMuted)
        )
    }

    /// Many fields scroll inside the card rather than pushing the buttons off a small screen.
    private static let maxHeight: CGFloat = 240
}

private struct SafetyBanner: View {
    let warning: String
    let refused: Bool

    var body: some View {
        HStack(alignment: .top, spacing: CompanionSpace.s8) {
            Image(systemName: refused ? "hand.raised.fill" : "exclamationmark.triangle.fill")
                .companionFont(CompanionTheme.chrome(CompanionIconSize.title, weight: .semibold))
                .foregroundStyle(CompanionTheme.danger)
                .accessibilityHidden(true)
            VStack(alignment: .leading, spacing: CompanionSpace.s2) {
                Text(warning)
                    .companionFont(CompanionTheme.chrome(CompanionType.label, weight: .semibold))
                    .foregroundStyle(CompanionTheme.ink)
                Text(refused
                     ? String(localized: "Mokun will not run this.")
                     : String(localized: "This cannot be remembered — you will be asked every time."))
                    .companionFont(CompanionTheme.chrome(CompanionType.caption))
                    .foregroundStyle(CompanionTheme.inkSecondary)
            }
            Spacer(minLength: CompanionSpace.s0)
        }
        .padding(CompanionSpace.s10)
        .background(
            RoundedRectangle(cornerRadius: CompanionRadius.tile, style: .continuous)
                .fill(CompanionTheme.danger.opacity(CompanionOpacity.tint))
                .overlay(
                    RoundedRectangle(cornerRadius: CompanionRadius.tile, style: .continuous)
                        .stroke(CompanionTheme.danger.opacity(CompanionOpacity.tintStrong), lineWidth: 1)
                )
        )
    }
}

/// The agent's own words, marked as such: what the model writes here can be steered by page text.
private struct PurposeRow: View {
    let text: String

    var body: some View {
        HStack(alignment: .firstTextBaseline, spacing: CompanionSpace.s6) {
            Image(systemName: "text.bubble")
                .companionFont(CompanionTheme.chrome(CompanionIconSize.caption, weight: .semibold))
                .foregroundStyle(CompanionTheme.inkMuted)
                .accessibilityHidden(true)
            Text("Agent: \(text)")
                .companionFont(CompanionTheme.chrome(CompanionType.caption))
                .foregroundStyle(CompanionTheme.inkMuted)
                .textSelection(.enabled)
        }
    }
}

private struct ApprovalButton: View {
    enum Role { case primary, secondary, danger }
    let title: String
    let role: Role
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            Text(title)
                .lineLimit(1)
                .padding(.horizontal, CompanionSpace.s4)
        }
        .buttonStyle(ApprovalButtonStyle(role: role))
    }
}

private struct ApprovalButtonStyle: ButtonStyle {
    let role: ApprovalButton.Role

    func makeBody(configuration: Configuration) -> some View {
        let shape = RoundedRectangle(cornerRadius: CompanionRadius.control, style: .continuous)
        configuration.label
            .companionFont(CompanionTheme.chrome(CompanionType.label, weight: .semibold))
            .foregroundStyle(foreground)
            .padding(.horizontal, CompanionSpace.s14)
            .frame(minHeight: 44)
            .background(background(configuration, shape))
            .contentShape(shape)
    }

    private var foreground: Color {
        switch role {
        case .primary: return CompanionTheme.onAccent
        case .secondary: return CompanionTheme.ink
        case .danger: return CompanionTheme.danger
        }
    }

    @ViewBuilder
    private func background(_ configuration: Configuration, _ shape: RoundedRectangle) -> some View {
        switch role {
        case .primary:
            CompanionAccentFill(shape: shape, isPressed: configuration.isPressed)
        case .secondary:
            shape.fill(CompanionTheme.panelMuted.opacity(configuration.isPressed ? CompanionOpacity.strong : 1))
                .overlay(shape.strokeBorder(CompanionTheme.borderSoft, lineWidth: 1))
        case .danger:
            shape.fill(CompanionTheme.danger.opacity(configuration.isPressed ? CompanionOpacity.tintStrong : CompanionOpacity.tint))
                .overlay(shape.strokeBorder(CompanionTheme.danger.opacity(CompanionOpacity.strong), lineWidth: 1))
        }
    }
}
