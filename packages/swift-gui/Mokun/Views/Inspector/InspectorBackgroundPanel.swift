import SwiftUI

/// The Background slot: the agent's background shell work (`shell_exec` /
/// `shell_start`) — running tasks with a kill, then the ones that finished.
/// What the agent ran in the foreground is already inline in the transcript.
/// The model polls while an inspector surface is on screen (`InspectorSlotsHost`).
struct InspectorBackgroundPanel: View {
    let model: BackgroundTasksModel

    var body: some View {
        VStack(spacing: 0) {
            MokunPaneHeader {
                MokunSymbolImage(name: InspectorTab.background.icon, pointSize: MokunIconSize.inline, weight: .semibold)
                Text("\(model.runningCount) running")
            }
            MokunDivider(strength: .section)

            if model.tasks.isEmpty, model.lastError == nil {
                MokunEmptyState(
                    systemImage: InspectorTab.background.icon,
                    title: "No background commands",
                    text: "Commands the agent starts in the background appear here."
                )
                .frame(maxWidth: .infinity, maxHeight: .infinity)
            } else {
                ScrollView {
                    BackgroundTasksSection(model: model)
                }
                .frame(maxWidth: .infinity, maxHeight: .infinity)
            }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .top)
    }
}

// MARK: - Background tasks

/// A forgotten dev server must be visible and stoppable without the terminal lane.
private struct BackgroundTasksSection: View {
    @Environment(MokunAPIService.self) private var apiService
    @Environment(MokunAppState.self) private var appState
    @Bindable var model: BackgroundTasksModel
    @AppStorage(MokunDefaultsKey.inspectorFinishedTasksCollapsed) private var finishedCollapsed = MokunDefaultsKey.Default.inspectorFinishedTasksCollapsed

    var body: some View {
        let running = model.runningTasks
        let finished = model.finishedTasks
        VStack(alignment: .leading, spacing: 8) {
            if let error = model.lastError {
                Text(error)
                    .font(MokunType.chrome(MokunType.caption))
                    .foregroundStyle(MokunTheme.danger)
                    .frame(maxWidth: .infinity, alignment: .leading)
            }
            MokunPanelStack {
                if !running.isEmpty {
                    MokunPanelSection {
                        MokunSectionHeader(title: String(localized: "Running"), count: running.count)
                        LazyVStack(alignment: .leading, spacing: 8) { ForEach(running) { row($0) } }
                    }
                }
                if !finished.isEmpty {
                    MokunPanelSection {
                        MokunSectionHeader(
                            title: String(localized: "Finished"),
                            count: finished.count,
                            isOpen: !finishedCollapsed,
                            onToggle: { withAnimation(MokunMotion.quick) { finishedCollapsed.toggle() } }
                        )
                        if !finishedCollapsed {
                            LazyVStack(alignment: .leading, spacing: 8) { ForEach(finished) { row($0) } }
                        }
                    }
                }
            }
        }
        .padding(14)
    }

    /// The chat a command belongs to, unless it is the open one.
    private func otherChatTitle(of task: InspectorShellTaskItem) -> String? {
        guard let id = task.sessionId, id != appState.selectedSessionId else { return nil }
        return apiService.cachedSessions?.first { $0.id == id }?.title
    }

    private func row(_ task: InspectorShellTaskItem) -> some View {
        BackgroundTaskRow(
            task: task,
            chatTitle: otherChatTitle(of: task),
            uptime: { model.uptime(for: task, now: $0) },
            isOpen: model.openTaskId == task.taskId,
            output: model.openOutput,
            onToggle: { Task { await model.toggleOutput(task) } },
            onKill: { Task { await model.kill(task) } }
        )
    }
}

private struct BackgroundTaskRow: View {
    let task: InspectorShellTaskItem
    let chatTitle: String?
    let uptime: (Date) -> String?
    let isOpen: Bool
    let output: String?
    let onToggle: () -> Void
    let onKill: () -> Void

    /// Only a run that ended well carries the check mark.
    private var outcome: MokunStatusKind {
        switch task.status {
        case "running": return .running
        case "completed": return .done
        case "killed": return .stopped
        default: return .failed
        }
    }

    private var tint: Color {
        switch outcome {
        case .running: return MokunTheme.accent
        case .failed: return MokunTheme.danger
        default: return MokunTheme.inkMuted
        }
    }

    /// Tallest the output grows before it scrolls. @provenance design
    private static let outputMaxHeight: CGFloat = 220

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            header
            if isOpen, let output {
                ScrollView {
                    Text(verbatim: output.isEmpty ? String(localized: "Nothing printed so far") : output)
                        .font(MokunType.mono(MokunType.monoCaption))
                        .foregroundStyle(output.isEmpty ? MokunTheme.inkMuted : MokunTheme.inkSecondary)
                        .textSelection(.enabled)
                        .frame(maxWidth: .infinity, alignment: .leading)
                }
                .defaultScrollAnchor(.bottom)
                .frame(maxHeight: Self.outputMaxHeight)
                .fixedSize(horizontal: false, vertical: true)
            }
        }
        .padding(10)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(
            RoundedRectangle(cornerRadius: MokunRadius.tile, style: .continuous)
                .fill(MokunTheme.panelBackground.opacity(MokunOpacity.nearSolid))
                .overlay(
                    RoundedRectangle(cornerRadius: MokunRadius.tile, style: .continuous)
                        .stroke(MokunTheme.borderSoft.opacity(MokunOpacity.strong), lineWidth: 1)
                )
        )
    }

    private var header: some View {
        HStack(alignment: .top, spacing: 8) {
            Button(action: onToggle) { facts }
                .buttonStyle(.plain)
                .help(isOpen ? String(localized: "Hide output") : String(localized: "Show output"))
                .accessibilityHint(isOpen ? String(localized: "Hide output") : String(localized: "Show output"))
            if task.isRunning {
                Button(action: onKill) {
                    Image(systemName: "xmark.circle.fill")
                        .font(MokunType.glyph(MokunIconSize.inline, weight: .semibold))
                        .foregroundStyle(MokunTheme.danger)
                        .accessibilityHidden(true)
                }
                .buttonStyle(.plain)
                .help(String(localized: "Stop this background task"))
                .accessibilityLabel(String(localized: "Stop this background task"))
            }
        }
    }

    private var facts: some View {
        HStack(alignment: .top, spacing: 8) {
            Image(systemName: task.isRunning ? "play.circle.fill" : outcome.systemImage)
                .font(MokunType.glyph(MokunIconSize.inline, weight: .semibold))
                .foregroundStyle(tint)
                .padding(.top, 1)
                .accessibilityLabel(outcome.label)

            VStack(alignment: .leading, spacing: 4) {
                Text(task.command)
                    .font(MokunType.mono(MokunType.monoCaption, weight: .semibold))
                    .foregroundStyle(MokunTheme.ink)
                    .lineLimit(2)
                    .multilineTextAlignment(.leading)
                    .frame(maxWidth: .infinity, alignment: .leading)

                if let chatTitle {
                    Text(verbatim: chatTitle)
                        .font(MokunType.chrome(MokunType.badge, weight: .medium))
                        .foregroundStyle(MokunTheme.inkSecondary)
                        .lineLimit(1)
                }

                HStack(spacing: 6) {
                    Text(task.statusLabel)
                        .font(MokunType.chrome(MokunType.badge, weight: .semibold))
                        .foregroundStyle(task.isRunning ? MokunTheme.accent.opacity(MokunOpacity.nearSolid) : MokunTheme.inkMuted)
                    TimelineView(.periodic(from: .now, by: 1)) { context in
                        if let uptime = uptime(context.date) {
                            Text(uptime)
                                .font(MokunType.chrome(MokunType.badge, weight: .medium))
                                .foregroundStyle(MokunTheme.inkMuted)
                        }
                    }
                    if let exitCode = task.exitCode, exitCode != 0 {
                        Text("exit \(exitCode)")
                            .font(MokunType.chrome(MokunType.badge, weight: .medium))
                            .foregroundStyle(MokunTheme.danger.opacity(MokunOpacity.nearSolid))
                    }
                    if let pid = task.pid {
                        Text(verbatim: "pid \(pid)")
                            .font(MokunType.chrome(MokunType.badge, weight: .medium))
                            .foregroundStyle(MokunTheme.inkMuted)
                    }
                }
                .lineLimit(1)
            }
            MokunSymbolImage(name: isOpen ? "chevron.down" : "chevron.right", pointSize: MokunIconSize.chevron, weight: .semibold)
                .foregroundStyle(MokunTheme.inkMuted)
                .padding(.top, 4)
                .accessibilityHidden(true)
        }
        .contentShape(Rectangle())
    }
}
