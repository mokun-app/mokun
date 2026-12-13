// Agents/AgentResultsViews.swift
// Results inbox, pause switch and banner, and the editor's Runs panel. Layout
// only; AgentsViewModel / AgentEditorModel own the data and AgentInbox.swift
// the decisions.

import SwiftUI

// MARK: - Results

/// The finished runs of every agent: filter chips, then one row per run.
struct AgentResultsSection: View {
    @Bindable var viewModel: AgentsViewModel
    @Environment(MokunAppState.self) private var appState

    var body: some View {
        settingsSection(String(localized: "Results")) {
            MokunSegmentedControl(
                segments: AgentInboxFilter.allCases.map { filter in
                    .init(value: filter, title: .verbatim(filter.title), help: .verbatim(filter.title))
                },
                selection: viewModel.inboxFilter,
                scale: .settings,
                accessibilityLabel: "Filter results"
            ) { viewModel.selectInbox(filter: $0) }

            if let error = viewModel.inboxError {
                inboxError(error)
            }
            if viewModel.inbox.isEmpty {
                if viewModel.isLoadingInbox {
                    MokunListSkeleton(rows: 2, rowHeight: MokunControlSize.row)
                } else if viewModel.inboxError == nil {
                    Text(emptyText)
                        .font(MokunType.chrome(MokunType.bodySmall))
                        .foregroundStyle(MokunTheme.inkSecondary)
                        .frame(minHeight: MokunControlSize.row, alignment: .leading)
                }
            } else {
                ForEach(viewModel.visibleInbox) { run in
                    AgentInboxRowView(row: AgentInboxRow.make(run), onOpen: { viewModel.open(run) }, onOpenLibrary: { appState.presentLibrary() })
                }
                if viewModel.hasMoreInbox {
                    Button("Show more") { viewModel.showMoreInbox() }
                        .buttonStyle(MokunSecondaryButtonStyle(size: .compact))
                }
            }
        }
    }

    private func inboxError(_ message: String) -> some View {
        MokunNoticeCard(tone: .danger, title: String(localized: "Couldn't load results"), systemImage: "exclamationmark.triangle", content: {
            MokunNoticeText(message)
        }, trailing: {
            Button("Retry") { viewModel.loadInbox() }
                .buttonStyle(MokunSecondaryButtonStyle(size: .compact))
        })
    }

    private var emptyText: String {
        switch viewModel.inboxFilter {
        case .all: return String(localized: "No runs yet. Finished runs of your automations show up here.")
        case .unread: return String(localized: "Nothing unread.")
        case .problems: return String(localized: "No problems.")
        }
    }
}

struct AgentInboxRowView: View {
    let row: AgentInboxRow
    let onOpen: () -> Void
    /// Opens the Library, where a delivered answer lives.
    var onOpenLibrary: () -> Void = {}

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            main
            if let file = row.deliveredFile {
                Button(action: onOpenLibrary) {
                    Label(AgentDeliveredFile.name(file), systemImage: "doc.text")
                        .font(MokunType.chrome(MokunType.caption, weight: .semibold))
                        .foregroundStyle(MokunTheme.accent)
                }
                .buttonStyle(.plain)
                .padding(.leading, 8 + 12 + MokunControlSize.compactIcon + 12)
                .padding(.bottom, 6)
                .help(String(localized: "Open the library"))
                .accessibilityLabel(String(localized: "Saved as \(AgentDeliveredFile.name(file)). Open the library."))
            }
        }
    }

    private var main: some View {
        Button(action: onOpen) {
            HStack(spacing: 12) {
                Circle()
                    .fill(row.unread ? MokunTheme.accent : Color.clear)
                    .frame(width: 8, height: 8)
                    .accessibilityHidden(true)
                MokunIconTile(systemImage: row.triggerSystemImage, size: MokunControlSize.compactIcon, tint: MokunTheme.inkSecondary)
                    .accessibilityHidden(true)
                VStack(alignment: .leading, spacing: 2) {
                    Text(row.title)
                        .font(MokunType.chrome(MokunType.body, weight: row.unread ? .semibold : .medium))
                        .foregroundStyle(MokunTheme.ink)
                        .lineLimit(1)
                    if let reason = row.reason {
                        Text(reason)
                            .font(MokunType.chrome(MokunType.bodySmall))
                            .foregroundStyle(MokunTheme.inkSecondary)
                            .lineLimit(2)
                            .fixedSize(horizontal: false, vertical: true)
                    }
                }
                Spacer(minLength: 8)
                Text(row.time)
                    .font(MokunType.chrome(MokunType.caption))
                    .foregroundStyle(MokunTheme.inkMuted)
                    .lineLimit(1)
                AgentStatusPillView(pill: row.pill)
            }
            .frame(minHeight: MokunControlSize.row)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityElement(children: .combine)
        .accessibilityValue(row.unread ? String(localized: "Unread") : "")
        .accessibilityHint(row.opensChat ? String(localized: "Open run chat") : String(localized: "Check now"))
    }
}

// MARK: - Pause

/// "Active" switch of one agent; off = paused.
struct AgentPauseSwitch: View {
    let isPaused: Bool
    var isEnabled = true
    /// The editor's switch acts on the saved agent at once; its help says so.
    var takesEffectAtOnce = false
    let onChange: (Bool) -> Void

    var body: some View {
        Toggle(
            String(localized: "automation.active", defaultValue: "Active", comment: "Switch of an automation: on = it runs on its triggers, off = paused"),
            isOn: Binding(get: { !isPaused }, set: { onChange(!$0) })
        )
        .labelsHidden()
        .toggleStyle(.mokunSwitch)
        .controlSize(.small)
        .tint(MokunTheme.accent)
        .disabled(!isEnabled)
        .help(helpText)
        .accessibilityLabel(String(localized: "automation.active", defaultValue: "Active", comment: "Switch of an automation: on = it runs on its triggers, off = paused"))
    }

    private var helpText: String {
        let base = isPaused ? String(localized: "Paused: schedules and folders do not start it. Turn on to resume.") : String(localized: "Pause schedules and folders for this automation.")
        return takesEffectAtOnce ? base + "\n" + String(localized: "Takes effect at once, without Save.") : base
    }
}

/// Shown while every agent trigger of the app is paused.
struct AgentsPausedNotice: View {
    let onResume: () -> Void

    var body: some View {
        MokunNoticeCard(
            tone: .warning,
            title: String(localized: "All automations are paused"),
            systemImage: "pause.circle",
            content: {
                MokunNoticeText(String(localized: "No schedule or folder starts an automation. @ and Run now still work."))
            },
            trailing: {
                Button("Resume", action: onResume)
                    .buttonStyle(MokunPrimaryButtonStyle(size: .compact))
            }
        )
    }
}

// MARK: - Editor: Runs

/// The newest run in detail (status, trigger, duration, tools) and the earlier ones; each opens its chat.
struct AgentRunsPanel: View {
    let model: AgentEditorModel

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            HStack(spacing: 12) {
                MokunIconTile(systemImage: "clock.arrow.circlepath", size: MokunControlSize.compactIcon)
                    .accessibilityHidden(true)
                Text("Runs")
                    .font(MokunType.chrome(MokunType.body, weight: .semibold))
                    .foregroundStyle(MokunTheme.ink)
                    .accessibilityAddTraits(.isHeader)
            }
            if let latest = model.latestRun, let newest = model.runs.first {
                latestRun(latest, sessionId: newest.sessionId)
                if !model.earlierRuns.isEmpty {
                    Text("Earlier")
                        .mokunSectionLabel()
                    VStack(alignment: .leading, spacing: 4) {
                        ForEach(model.earlierRuns) { earlierRun($0) }
                    }
                }
            } else {
                Text("No runs yet. Runs started by a schedule, a folder or @ are listed here.")
                    .font(MokunType.chrome(MokunType.bodySmall))
                    .foregroundStyle(MokunTheme.inkSecondary)
                    .fixedSize(horizontal: false, vertical: true)
            }
        }
        .agentInspectorCard()
    }

    private func latestRun(_ run: AgentRunHistoryRow, sessionId: String) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            HStack(spacing: 8) {
                AgentStatusPillView(pill: run.pill)
                Spacer(minLength: 0)
                Text(run.time)
                    .font(MokunType.chrome(MokunType.caption))
                    .foregroundStyle(MokunTheme.inkMuted)
            }
            fact(systemImage: run.triggerSystemImage, text: run.triggerTitle)
            if let duration = run.duration {
                fact(systemImage: "timer", text: duration)
            }
            if !model.latestRunToolLabels.isEmpty {
                fact(systemImage: "wrench.and.screwdriver", text: model.latestRunToolLabels.joined(separator: ", "))
            }
            if run.opensChat {
                Button("Open run chat") { model.onOpenSession?(sessionId) }
                    .buttonStyle(MokunSecondaryButtonStyle(size: .regular))
            } else {
                Button("Check now") { model.checkNow() }
                    .buttonStyle(MokunSecondaryButtonStyle(size: .regular))
                    .disabled(model.isChecking)
            }
        }
    }

    private func fact(systemImage: String, text: String) -> some View {
        HStack(alignment: .firstTextBaseline, spacing: 8) {
            MokunSymbolImage(name: systemImage, pointSize: MokunIconSize.inline, weight: .medium)
                .foregroundStyle(MokunTheme.inkMuted)
                .frame(width: MokunIconSize.inline + 4)
                .accessibilityHidden(true)
            Text(text)
                .font(MokunType.chrome(MokunType.bodySmall))
                .foregroundStyle(MokunTheme.inkSecondary)
                .fixedSize(horizontal: false, vertical: true)
        }
    }

    private func earlierRun(_ row: AgentRunHistoryRow) -> some View {
        Button { if row.opensChat { model.onOpenSession?(row.id) } else { model.checkNow() } } label: {
            HStack(spacing: 8) {
                AgentStatusPillView(pill: row.pill)
                Spacer(minLength: 4)
                Text(row.time)
                    .font(MokunType.chrome(MokunType.caption))
                    .foregroundStyle(MokunTheme.inkMuted)
                    .lineLimit(1)
                    .minimumScaleFactor(0.8)
            }
            .frame(minHeight: MokunControlSize.compactIcon)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .help(row.triggerTitle)
        .accessibilityLabel("\(row.triggerTitle), \(row.time)")
        .accessibilityHint(row.opensChat ? String(localized: "Open run chat") : String(localized: "Check now"))
    }
}
