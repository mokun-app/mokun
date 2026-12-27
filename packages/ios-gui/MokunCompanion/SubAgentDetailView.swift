import MokunGUIKit
import SwiftUI

/// One sub-agent run, pushed inside the info sheet: header, task, report and steps, resolved live from the
/// chat's run records so a running agent keeps updating.
struct SubAgentDetailView: View {
    let key: SubAgentRunKey
    let runs: [SubAgentRunPresentation]

    var body: some View {
        Group {
            if let run = SubAgentRunFacts.resolve(key, in: runs) {
                SubAgentDetailBody(run: run)
            } else {
                CompanionEmptyState(
                    title: Text("This sub-agent run is no longer available"),
                    systemImage: ChatInfoSlot.agents.icon
                )
                .padding(CompanionSpace.s16)
            }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .top)
        .background(CompanionTheme.panelBackground)
        .navigationTitle(Text("Sub-Agents"))
        .navigationBarTitleDisplayMode(.inline)
        .toolbar(.visible, for: .navigationBar)
    }
}

private struct SubAgentDetailBody: View {
    let run: SubAgentRunPresentation
    @State private var taskOpen = false
    @State private var reportOpen = true
    @State private var stepsOpen: Bool

    init(run: SubAgentRunPresentation) {
        self.run = run
        _stepsOpen = State(initialValue: run.isRunning)
    }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: CompanionSpace.s20) {
                header
                if let brief = SubAgentRunFacts.trimmed(run.brief) { taskSection(brief) }
                if let report = SubAgentRunFacts.trimmed(run.report) { reportSection(report) }
                if !run.steps.isEmpty || (run.omittedSteps ?? 0) > 0 { stepsSection }
                usageLine
            }
            .padding(.horizontal, CompanionSpace.s20)
            .padding(.vertical, CompanionSpace.s16)
            .frame(maxWidth: .infinity, alignment: .leading)
        }
        .onChange(of: run.state) { _, state in
            if state != .running { withAnimation { stepsOpen = false } }
        }
    }

    private var header: some View {
        HStack(alignment: .top, spacing: CompanionSpace.s12) {
            SubAgentCup(icon: run.icon, side: 36)
            VStack(alignment: .leading, spacing: CompanionSpace.s4) {
                Text(run.name)
                    .companionFont(CompanionTheme.chrome(CompanionType.heading, weight: .semibold))
                    .foregroundStyle(run.isFailed ? CompanionTheme.danger : CompanionTheme.ink)
                if let title = SubAgentRunFacts.trimmed(run.title) {
                    Text(title)
                        .companionFont(CompanionTheme.chrome(CompanionType.label))
                        .foregroundStyle(CompanionTheme.inkSecondary)
                }
                SubAgentStatusLine(run: run)
            }
        }
        .accessibilityElement(children: .combine)
    }

    private func taskSection(_ brief: String) -> some View {
        VStack(alignment: .leading, spacing: CompanionSpace.s8) {
            SubAgentFoldHeader(title: String(localized: "Task"), open: $taskOpen)
            Text(brief)
                .companionFont(CompanionTheme.chrome(CompanionType.label))
                .foregroundStyle(CompanionTheme.ink)
                .lineLimit(taskOpen ? nil : 3)
                .frame(maxWidth: .infinity, alignment: .leading)
                .textSelection(.enabled)
        }
    }

    private func reportSection(_ report: String) -> some View {
        VStack(alignment: .leading, spacing: CompanionSpace.s8) {
            SubAgentFoldHeader(title: String(localized: "Report"), open: $reportOpen)
            if reportOpen { MarkdownView(text: report, proseSize: CompanionType.label) }
        }
    }

    private var stepsSection: some View {
        VStack(alignment: .leading, spacing: CompanionSpace.s8) {
            SubAgentFoldHeader(title: String(localized: "Steps"), open: $stepsOpen)
            if stepsOpen {
                if let omitted = run.omittedSteps, omitted > 0 {
                    Text("\(omitted) earlier steps not shown")
                        .companionFont(CompanionTheme.chrome(CompanionType.sectionLabel))
                        .foregroundStyle(CompanionTheme.inkMuted)
                }
                ForEach(run.steps) { step in SubAgentStepRow(step: step) }
            }
        }
    }

    @ViewBuilder
    private var usageLine: some View {
        let parts = SubAgentRunFacts.usageParts(run)
        if !parts.isEmpty {
            Text(parts.joined(separator: " · "))
                .companionFont(CompanionTheme.chrome(CompanionType.sectionLabel))
                .foregroundStyle(CompanionTheme.inkMuted)
        }
    }
}

/// A section label that folds its body, the chevron turning with it.
private struct SubAgentFoldHeader: View {
    let title: String
    @Binding var open: Bool

    var body: some View {
        Button {
            withAnimation { open.toggle() }
        } label: {
            HStack(spacing: CompanionSpace.s6) {
                chatInfoSectionHeader(LocalizedStringKey(title))
                Image(systemName: "chevron.right")
                    .companionFont(CompanionTheme.chrome(CompanionType.micro, weight: .semibold))
                    .foregroundStyle(CompanionTheme.inkMuted)
                    .rotationEffect(.degrees(open ? 90 : 0))
                    .accessibilityHidden(true)
                Spacer(minLength: CompanionSpace.s0)
            }
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityValue(open ? String(localized: "Expanded") : String(localized: "Collapsed"))
    }
}

private struct SubAgentStepRow: View {
    let step: SubAgentRunStepPresentation

    var body: some View {
        HStack(alignment: .top, spacing: CompanionSpace.s10) {
            CompanionSymbolImage(name: presentationSymbolName(step.presentationIcon), size: CompanionIconSize.inline)
                .foregroundStyle(CompanionTheme.inkSecondary)
                .frame(width: CompanionIconSize.toolbar)
                .accessibilityHidden(true)
            VStack(alignment: .leading, spacing: CompanionSpace.s2) {
                Text(step.title)
                    .companionFont(CompanionTheme.chrome(CompanionType.label))
                    .foregroundStyle(step.phase == "failed" ? CompanionTheme.danger : CompanionTheme.ink)
                    .lineLimit(2)
                if let subtitle = SubAgentRunFacts.trimmed(step.subtitle) {
                    Text(subtitle)
                        .companionFont(CompanionTheme.chrome(CompanionType.sectionLabel))
                        .foregroundStyle(CompanionTheme.inkMuted)
                        .lineLimit(2)
                }
            }
            Spacer(minLength: CompanionSpace.s6)
            phaseMark
        }
        .accessibilityElement(children: .combine)
    }

    @ViewBuilder
    private var phaseMark: some View {
        switch step.phase {
        case "running":
            ProgressView().controlSize(.mini)
        case "failed":
            Image(systemName: "xmark").foregroundStyle(CompanionTheme.danger).accessibilityLabel(Text("Failed"))
        default:
            Image(systemName: "checkmark").foregroundStyle(CompanionTheme.inkMuted).accessibilityHidden(true)
        }
    }
}
