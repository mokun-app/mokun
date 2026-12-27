// Agents/AgentsPageRows.swift
// Rows and cards of the Agents overview: describe card, waiting run, agent row,
// status pill and template row.

import SwiftUI

/// The describe field: "Continue" has the runtime draft the agent (a confirm card follows); a chip
/// or "Button only" pre-fills the editor with the text as the instruction.
struct AgentsDescribeCard: View {
    @Bindable var viewModel: AgentsViewModel

    private var isDrafting: Bool {
        if case .drafting = viewModel.draftPhase { return true }
        return false
    }

    private var isEmpty: Bool {
        viewModel.describeText.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            TextField(
                String(localized: "Describe what the automation should do…"),
                text: $viewModel.describeText,
                axis: .vertical
            )
            .lineLimit(2...5)
            .mokunTextFieldChrome(height: MokunControlSize.primaryButton, growsVertically: true)
            .accessibilityLabel("Describe the automation")

            FlowLayout(spacing: 8, fillsWidth: false) {
                if viewModel.triggersEditable {
                    ForEach(AgentTriggerChip.all) { chip in
                        Button {
                            viewModel.beginFromDescribeField(trigger: chip.trigger)
                        } label: {
                            Label(chip.title, systemImage: chip.trigger.systemImage)
                        }
                        .buttonStyle(MokunSecondaryButtonStyle(size: .compact))
                    }
                    Button {
                        viewModel.beginFromDescribeField()
                    } label: {
                        Label("Button only", systemImage: "hand.tap")
                    }
                    .buttonStyle(MokunSecondaryButtonStyle(size: .compact))
                    Button("More…") { viewModel.beginFromDescribeField(opensTriggerSheet: true) }
                        .buttonStyle(.plain)
                        .font(MokunType.chrome(MokunType.caption, weight: .semibold))
                        .foregroundStyle(MokunTheme.accent)
                        .frame(height: MokunControlSize.compactIcon)
                }
            }
            HStack {
                if case .drafting = viewModel.draftPhase { AgentDraftingNote() }
                Spacer(minLength: 0)
                Button("Continue") { viewModel.continueFromDescribeField() }
                    .buttonStyle(MokunPrimaryButtonStyle())
                    .disabled(isEmpty || isDrafting)
            }
        }
        .padding(16)
        .agentCardBackground()
    }
}

/// A run that waits for the user: what it wants to do, and the three answers (two for a dry run's question).
struct AgentWaitingRow: View {
    let item: AgentsStatus.Waiting
    let isBusy: Bool
    let canAlwaysAllow: Bool
    let onOpen: () -> Void
    let onAnswer: (AgentsViewModel.WaitingChoice) -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack(alignment: .firstTextBaseline, spacing: 8) {
                Text(item.title)
                    .font(MokunType.chrome(MokunType.body, weight: .semibold))
                    .foregroundStyle(MokunTheme.ink)
                    .lineLimit(1)
                Spacer(minLength: 8)
                Button("Open chat", action: onOpen)
                    .buttonStyle(.plain)
                    .font(MokunType.chrome(MokunType.caption, weight: .semibold))
                    .foregroundStyle(MokunTheme.accent)
            }
            if item.dryRun != nil {
                AgentDryRunQuestion(item: item, onAnswer: onAnswer)
                    .disabled(isBusy)
                    .opacity(isBusy ? 0.55 : 1)
            } else {
                if let detail = detailText {
                    Text(detail)
                        .font(MokunType.chrome(MokunType.bodySmall))
                        .foregroundStyle(MokunTheme.inkSecondary)
                        .fixedSize(horizontal: false, vertical: true)
                }
                HStack(spacing: 8) {
                    Button("End run") { onAnswer(.end) }
                        .buttonStyle(MokunSecondaryButtonStyle(size: .compact))
                    Button("Only this time") { onAnswer(.once) }
                        .buttonStyle(MokunSecondaryButtonStyle(size: .compact))
                    Button("Always allow") { onAnswer(.always) }
                        .buttonStyle(MokunPrimaryButtonStyle(size: .compact))
                        .disabled(!canAlwaysAllow)
                        .help(canAlwaysAllow ? "" : String(localized: "This request cannot be remembered."))
                }
                .disabled(isBusy)
                .opacity(isBusy ? 0.55 : 1)
            }
        }
        .accessibilityElement(children: .contain)
    }

    /// What the run wants, in the runtime's words; the tool name when it gave no reason.
    private var detailText: String? { item.askText }
}

struct AgentListRow: View {
    let agent: AgentSummary
    /// The home project's quiet tag after the title; nil for an automation without a project (and in the Code tab).
    var homeProject: AgentHomeProject?
    var globalPaused = false
    /// Triggers that fired and wait to start.
    var pending: [AgentPendingLine] = []
    /// The latest occurrence that did not run; the view model leaves it out while occurrences are pending.
    var didNotRun: AgentDidNotRunLine?
    let onEdit: () -> Void
    let onCheck: () -> Void
    let onRunNow: () -> Void
    let onSetPaused: (Bool) -> Void
    let onDelete: () -> Void

    var body: some View {
        HStack(spacing: 12) {
            MokunIconTile(
                systemImage: agent.triggers.first?.systemImage ?? "at",
                size: MokunControlSize.compactIcon,
                tint: MokunTheme.inkSecondary
            )
            .accessibilityHidden(true)
            VStack(alignment: .leading, spacing: 2) {
                HStack(spacing: 8) {
                    Text(agent.title)
                        .font(MokunType.chrome(MokunType.body, weight: .semibold))
                        .foregroundStyle(MokunTheme.ink)
                        .lineLimit(1)
                    if agent.readOnly {
                        Text("Imported")
                            .font(MokunType.chrome(MokunType.caption))
                            .foregroundStyle(MokunTheme.inkMuted)
                    }
                    if let homeProject { AgentHomeTag(project: homeProject) }
                }
                Text(AgentTriggerFormat.line(summaries: agent.triggerSummaries, triggers: agent.triggers))
                    .font(MokunType.chrome(MokunType.bodySmall))
                    .foregroundStyle(MokunTheme.inkSecondary)
                    .lineLimit(1)
                if !pending.isEmpty { AgentPendingNote(lines: pending) }
                if let didNotRun { AgentDidNotRunNote(line: didNotRun, onCheck: onCheck) }
                if let problem = AgentDiagnosticText.summary(agent.diagnostics) {
                    HStack(alignment: .firstTextBaseline, spacing: 4) {
                        MokunSymbolImage(name: "exclamationmark.triangle", pointSize: MokunIconSize.tiny, weight: .semibold)
                            .accessibilityHidden(true)
                        Text(problem)
                            .font(MokunType.chrome(MokunType.caption))
                            .lineLimit(2)
                    }
                    .foregroundStyle(MokunTheme.inkSecondary)
                }
            }
            Spacer(minLength: 8)
            if !agent.paused, !globalPaused, let next = AgentTriggerFormat.nextRunText(agent.nextRunAt) {
                Text("Next: \(next)")
                    .font(MokunType.chrome(MokunType.caption))
                    .foregroundStyle(MokunTheme.inkMuted)
                    .lineLimit(1)
            }
            // The switch beside it says "paused" for this agent; only a pause of all automations has no switch of its own.
            if let badge = agent.badge, badge.key != "paused" || globalPaused {
                AgentStatusPillView(badge: badge)
            }
            if !agent.readOnly {
                AgentPauseSwitch(isPaused: agent.paused, onChange: onSetPaused)
            }
            MokunToolbarMenu(help: "More actions for \(agent.title)") {
                Button { onEdit() } label: { Label(agent.readOnly ? String(localized: "View") : String(localized: "Edit"), systemImage: "pencil") }
                Button { onRunNow() } label: { Label("Run now", systemImage: "play") }
                Button { onCheck() } label: { Label("Check now", systemImage: "checkmark.shield") }
                if !agent.readOnly {
                    Divider()
                    Button(role: .destructive) { onDelete() } label: { Label("Delete", systemImage: "trash") }
                }
            }
        }
        .contentShape(Rectangle())
        .mokunTapAction(perform: onEdit)
        .accessibilityElement(children: .contain)
    }
}

/// State as glyph and word (never colour alone); colour only for the minority that needs attention.
struct AgentStatusPillView: View {
    private let title: String
    private let systemImage: String
    private let statusTone: AgentStatusPill.Tone

    init(pill: AgentStatusPill) {
        (title, systemImage, statusTone) = (pill.title, pill.systemImage, pill.tone)
    }

    init(badge: AgentRowBadge) {
        (title, systemImage, statusTone) = (badge.label, badge.systemImage, badge.tone)
    }

    private var tone: MokunChipTone {
        switch statusTone {
        case .attention: return .accent
        case .danger: return .danger
        case .neutral: return .neutral
        }
    }

    var body: some View {
        MokunChip(tone: tone, size: .compact, systemImage: systemImage) {
            Text(title)
                .lineLimit(1)
        }
        .fixedSize()
    }
}
