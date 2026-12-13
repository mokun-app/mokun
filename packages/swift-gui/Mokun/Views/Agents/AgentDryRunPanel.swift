// Agents/AgentDryRunPanel.swift
// The inspector's dry-run result: the question about an MCP tool while the run waits, what the agent
// would have done (calls that were only listed) and, when its grants fall short, "This agent needs …" with Allow all / Review.
// Layout only; AgentEditorModel+DryRun decides.

import SwiftUI

struct AgentDryRunPanel: View {
    let model: AgentEditorModel

    var body: some View {
        if let run = model.dryRun {
            VStack(alignment: .leading, spacing: 12) {
                header(run)
                if !run.isFinished {
                    waiting(run)
                    steps
                    if !run.wouldDo.isEmpty { wouldDo(run) }
                } else if run.status == .failed || run.status == .cancelled {
                    Text("The dry run did not finish.")
                        .font(MokunType.chrome(MokunType.bodySmall))
                        .foregroundStyle(MokunTheme.inkSecondary)
                    openChat(run)
                } else {
                    steps
                    wouldDo(run)
                    needs(run)
                }
            }
            .agentInspectorCard()
        }
    }

    private func header(_ run: AgentDryRunResult) -> some View {
        HStack(spacing: 12) {
            MokunIconTile(systemImage: "eye", size: MokunControlSize.compactIcon)
                .accessibilityHidden(true)
            VStack(alignment: .leading, spacing: 2) {
                Text("Dry run")
                    .font(MokunType.chrome(MokunType.body, weight: .medium))
                    .foregroundStyle(MokunTheme.ink)
                Text(Date(timeIntervalSince1970: run.startedAt / 1000).formatted(.relative(presentation: .named)))
                    .font(MokunType.chrome(MokunType.caption))
                    .foregroundStyle(MokunTheme.inkMuted)
            }
        }
    }

    private func waiting(_ run: AgentDryRunResult) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            if let question = model.dryRunQuestion {
                AgentDryRunQuestion(item: question) { model.onAnswerWaiting?(question, $0) }
            } else {
                HStack(spacing: 8) {
                    MokunSpinner()
                    Group {
                        if run.status == .waiting {
                            Text("Waiting for your answer in the chat.")
                        } else {
                            Text("Running. Built-in writes are only listed.")
                        }
                    }
                    .font(MokunType.chrome(MokunType.bodySmall))
                    .foregroundStyle(MokunTheme.inkSecondary)
                }
            }
            Button("Show full run") { model.onOpenSession?(run.sessionId) }
                .buttonStyle(MokunSecondaryButtonStyle(size: .regular))
        }
    }

    private func openChat(_ run: AgentDryRunResult) -> some View {
        Button("Open chat") { model.onOpenSession?(run.sessionId) }
            .buttonStyle(MokunSecondaryButtonStyle(size: .regular))
    }

    @ViewBuilder
    private var steps: some View {
        if !model.dryRunSteps.isEmpty {
            VStack(alignment: .leading, spacing: 6) {
                Text("Steps")
                    .font(MokunType.chrome(MokunType.caption, weight: .medium))
                    .foregroundStyle(MokunTheme.inkMuted)
                ForEach(model.dryRunSteps) { step in
                    Text(step.title)
                        .font(MokunType.chrome(MokunType.bodySmall))
                        .foregroundStyle(step.failed ? MokunTheme.danger : MokunTheme.inkSecondary)
                        .lineLimit(2)
                }
            }
        }
    }

    @ViewBuilder
    private func wouldDo(_ run: AgentDryRunResult) -> some View {
        if run.wouldDo.isEmpty {
            Text("Nothing would have been changed.")
                .font(MokunType.chrome(MokunType.bodySmall))
                .foregroundStyle(MokunTheme.inkSecondary)
        } else {
            VStack(alignment: .leading, spacing: 8) {
                Text("It would")
                    .font(MokunType.chrome(MokunType.caption, weight: .medium))
                    .foregroundStyle(MokunTheme.inkMuted)
                ForEach(Array(run.wouldDo.enumerated()), id: \.offset) { _, item in
                    HStack(alignment: .firstTextBaseline, spacing: 8) {
                        if let access = item.access { AgentAccessIcon(access: access) }
                        VStack(alignment: .leading, spacing: 2) {
                            Text(item.access == nil ? String(localized: "Would call \(item.label)") : item.label)
                                .font(MokunType.chrome(MokunType.bodySmall, weight: .medium))
                                .foregroundStyle(item.access == .delete ? MokunTheme.danger : MokunTheme.ink)
                                .lineLimit(2)
                            if !item.argsSummary.isEmpty {
                                Text(item.argsSummary)
                                    .font(MokunType.chrome(MokunType.caption))
                                    .foregroundStyle(MokunTheme.inkMuted)
                                    .lineLimit(2)
                            }
                        }
                    }
                }
            }
        }
    }

    @ViewBuilder
    private func needs(_ run: AgentDryRunResult) -> some View {
        if let summary = model.dryRunNeedsSummary {
            MokunNoticeCard(tone: .info, title: String(localized: "This automation needs"), systemImage: "lock.open") {
                VStack(alignment: .leading, spacing: 10) {
                    Text(summary)
                        .font(MokunType.chrome(MokunType.bodySmall))
                        .foregroundStyle(MokunTheme.ink)
                        .fixedSize(horizontal: false, vertical: true)
                    if !model.isReadOnly {
                        HStack(spacing: 8) {
                            Button("Allow all") { model.allowAllNeeded() }
                                .buttonStyle(MokunPrimaryButtonStyle(size: .compact))
                            Button("Review") { model.reviewNeeded() }
                                .buttonStyle(MokunSecondaryButtonStyle(size: .compact))
                        }
                    }
                }
            }
        } else if !run.neededGrants.isEmpty {
            Label {
                Text("Added to Allowed when unattended. They are saved with Save.")
                    .font(MokunType.chrome(MokunType.bodySmall))
            } icon: {
                MokunSymbolImage(name: "checkmark.circle", pointSize: MokunIconSize.inline, weight: .semibold)
                    .accessibilityHidden(true)
            }
            .foregroundStyle(MokunTheme.accent)
        }
    }
}

/// A dry run waits to know whether an MCP tool may run for real. Two answers only: nothing is remembered.
struct AgentDryRunQuestion: View {
    let item: AgentsStatus.Waiting
    let onAnswer: (AgentWaitingAnswer.Choice) -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            if let title = item.askText {
                Text(title)
                    .font(MokunType.chrome(MokunType.bodySmall, weight: .semibold))
                    .foregroundStyle(MokunTheme.ink)
                    .fixedSize(horizontal: false, vertical: true)
            }
            Text(AgentDryRunAsk.explanation)
                .font(MokunType.chrome(MokunType.caption))
                .foregroundStyle(MokunTheme.inkSecondary)
                .fixedSize(horizontal: false, vertical: true)
            if let hint = item.dryRun?.hint {
                Text(hint.caption)
                    .font(MokunType.chrome(MokunType.caption))
                    .foregroundStyle(MokunTheme.inkMuted)
                    .fixedSize(horizontal: false, vertical: true)
            }
            if let args = item.dryRun?.argsSummary {
                Text(args)
                    .font(MokunType.mono(MokunType.monoCaption))
                    .foregroundStyle(MokunTheme.inkMuted)
                    .lineLimit(3)
                    .textSelection(.enabled)
            }
            HStack(spacing: 8) {
                Button("Skip") { onAnswer(.skip) }
                    .buttonStyle(MokunSecondaryButtonStyle(size: .compact))
                Button("Run for real") { onAnswer(.once) }
                    .buttonStyle(MokunSecondaryButtonStyle(size: .compact))
            }
        }
        .accessibilityElement(children: .contain)
    }
}
