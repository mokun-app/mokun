// Chat/ComposerDockPlan.swift
// The todo plan as a section of the composer dock: one line that opens the
// list, the list's rows, and the tab the plan becomes while something more
// urgent is open. Each reads the plan itself, so a plan patch wakes only these
// views and not the composer column.

import SwiftUI

/// The plan as the dock's one-line header: count, a segment per step, the step
/// in play. Its click toggles the list below it.
struct ComposerPlanLine: View {
    @Binding var expanded: Bool
    @Environment(MokunAPIService.self) private var apiService

    var body: some View {
        let state = apiService.currentState
        let todos = state?.todos ?? []
        let railGroup = state?.liveTurnPresentation?.groups?.last { $0.collapses && $0.todo != nil }
        let summary = ComposerPlanSummary(
            todos: todos, isGenerating: state?.generating == true, railTodoId: railGroup?.todo?.id
        )
        let tint = summary.allDone ? MokunTheme.success : MokunTheme.todoProgress
        let labelTint = summary.allDone ? MokunTheme.success : MokunTheme.inkSecondary
        Button {
            withAnimation(MokunMotion.standard) { expanded.toggle() }
        } label: {
            HStack(spacing: 8) {
                MokunSymbolImage(
                    name: summary.allDone ? "checkmark.circle.fill" : "checklist",
                    pointSize: MokunIconSize.control,
                    weight: .semibold
                )
                .foregroundStyle(tint)
                if todos.isEmpty {
                    Text("Plan not synced")
                        .font(MokunType.chrome(MokunType.label, weight: .semibold))
                        .foregroundStyle(MokunTheme.warning)
                } else {
                    Text(summary.progressLabel)
                        .font(MokunType.chrome(MokunType.label, weight: .semibold))
                        .monospacedDigit()
                        .foregroundStyle(labelTint)
                        .contentTransition(.numericText())
                        .animation(MokunMotion.standard, value: summary.progressLabel)
                    if !expanded {
                        ComposerPlanProgressBar(statuses: summary.statuses)
                        if let step = summary.lineStep {
                            if summary.lineStepIsNext {
                                Text(String(localized: "plan.next"))
                                    .font(MokunType.chrome(MokunType.label))
                                    .foregroundStyle(MokunTheme.railInk)
                                    .lineLimit(1)
                                    .fixedSize()
                            }
                            Text(step)
                                .font(MokunType.chrome(MokunType.label))
                                .foregroundStyle(MokunTheme.inkSecondary)
                                .lineLimit(1)
                                .truncationMode(.tail)
                                .contentTransition(.opacity)
                                .animation(MokunMotion.standard, value: step)
                        }
                    }
                }
                Spacer(minLength: 0)
                if !todos.isEmpty {
                    Image(systemName: "chevron.up")
                        .font(MokunType.glyph(MokunIconSize.chevron, weight: .semibold))
                        .foregroundStyle(MokunTheme.inkMuted)
                        .rotationEffect(.degrees(expanded ? 180 : 0))
                        .animation(MokunMotion.standard, value: expanded)
                        .accessibilityHidden(true)
                }
            }
            .frame(minHeight: MokunControlSize.miniIcon)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .disabled(todos.isEmpty)
        .accessibilityLabel(todos.isEmpty ? String(localized: "Plan not synced") : "\(String(localized: "Tasks")) \(summary.progressLabel)")
    }
}

/// One short segment per step: done, in progress, still to do.
private struct ComposerPlanProgressBar: View {
    let statuses: [String]

    private static let segmentWidth: CGFloat = 12
    private static let segmentGap: CGFloat = 2
    private static let height: CGFloat = 4
    private static let maxWidth: CGFloat = 96

    var body: some View {
        HStack(spacing: Self.segmentGap) {
            ForEach(statuses.indices, id: \.self) { index in
                Capsule(style: .continuous)
                    .fill(color(statuses[index]))
                    .frame(height: Self.height)
            }
        }
        .frame(width: min(CGFloat(statuses.count) * Self.segmentWidth, Self.maxWidth))
        .animation(MokunMotion.standard, value: statuses)
        .accessibilityHidden(true)
    }

    private func color(_ status: String) -> Color {
        switch status {
        case "completed": return MokunTheme.success
        case "in_progress": return MokunTheme.todoProgress
        default: return MokunTheme.borderSoft
        }
    }
}

/// The expanded plan: the dock scrolls it once it passes its cap.
struct ComposerPlanRows: View {
    @Environment(MokunAPIService.self) private var apiService

    var body: some View {
        let state = apiService.currentState
        let todos = state?.todos ?? []
        VStack(alignment: .leading, spacing: 0) {
            ForEach(todos) { todo in
                TodoItemRow(todo: todo, allTodos: todos, isGenerating: state?.generating == true)
            }
        }
    }
}

/// The plan while something more urgent is open: its count, one click opens it.
struct ComposerPlanTab: View {
    let onOpen: () -> Void
    @Environment(MokunAPIService.self) private var apiService

    var body: some View {
        let state = apiService.currentState
        let summary = ComposerPlanSummary(todos: state?.todos ?? [], isGenerating: state?.generating == true)
        let label = summary.total == 0 ? String(localized: "Tasks") : "\(String(localized: "Tasks")) \(summary.progressLabel)"
        Button(action: onOpen) {
            ComposerDockTabLabel(icon: "checklist", text: summary.total == 0 ? label : summary.progressLabel, isAlert: false)
        }
        .buttonStyle(.plain)
        .help(label)
        .accessibilityLabel(label)
    }
}

/// The label every dock tab shares.
struct ComposerDockTabLabel: View {
    let icon: String
    let text: String
    let isAlert: Bool

    var body: some View {
        HStack(spacing: 4) {
            MokunSymbolImage(name: icon, pointSize: MokunIconSize.tiny, weight: .semibold)
            Text(text)
                .font(MokunType.chrome(MokunType.sectionLabel, weight: .semibold))
        }
        .foregroundStyle(isAlert ? MokunTheme.danger : MokunTheme.inkSecondary)
        .padding(.horizontal, 8)
        .frame(height: MokunControlSize.miniIcon)
        .background(Capsule(style: .continuous).fill(isAlert ? MokunTheme.danger.opacity(MokunOpacity.tint) : MokunTheme.panelBackground))
        .overlay(Capsule(style: .continuous).strokeBorder(isAlert ? MokunTheme.danger.opacity(MokunOpacity.faint) : MokunTheme.borderSoft, lineWidth: 1))
        .clipShape(Capsule(style: .continuous))
        .contentShape(Capsule(style: .continuous))
    }
}

// MARK: - Todo Item Row

struct TodoItemRow: View {
    let todo: TodoItem
    var allTodos: [TodoItem] = []
    var isGenerating: Bool = false
    @Environment(\.chatFontSize) private var fontSize

    private var displayStatus: String {
        effectiveTodoStatus(todo, in: allTodos.isEmpty ? [todo] : allTodos, isGenerating: isGenerating)
    }

    private var isCompleted: Bool { displayStatus == "completed" }
    private var isInProgress: Bool { displayStatus == "in_progress" }
    private var isCancelled: Bool { displayStatus == "cancelled" }

    var body: some View {
        HStack(alignment: .top, spacing: 10) {
            ZStack {
                if isInProgress {
                    MokunPulseDot(tint: MokunTheme.todoProgress, size: MokunIconSize.chat(fontSize, offset: -1) * 0.6, style: .breathing)
                        .mokunStatus(.running)
                } else if isCompleted {
                    Image(systemName: "checkmark.circle.fill")
                        .font(MokunType.glyph(MokunIconSize.chat(fontSize, offset: -1)))
                        .foregroundStyle(MokunTheme.success)
                        .transition(.scale.combined(with: .opacity))
                        .mokunStatus(.done)
                } else if isCancelled {
                    Image(systemName: "minus.circle")
                        .font(MokunType.glyph(MokunIconSize.chat(fontSize, offset: -1)))
                        .foregroundStyle(MokunTheme.inkMuted)
                        .mokunStatus(.stopped)
                } else {
                    Image(systemName: "circle")
                        .font(MokunType.glyph(MokunIconSize.chat(fontSize, offset: -1)))
                        .foregroundStyle(MokunTheme.inkMuted.opacity(MokunOpacity.dimmed))
                        .mokunStatus(.pending)
                }
            }
            // A glyph at a large chat size is wider than 14 pt; a fixed frame would
            // spill it past the row's left edge, where the dock's ScrollView clips it.
            .frame(minWidth: 14, minHeight: 14)
            .padding(.top, 1)

            Text(cleanTodoContent(todo.content))
                .font(MokunType.chatChrome(fontSize, offset: -3, weight: isInProgress ? .semibold : .regular))
                .foregroundStyle(isInProgress ? MokunTheme.ink : (isCompleted || isCancelled) ? MokunTheme.inkMuted : MokunTheme.inkSecondary)
                .lineLimit(3)
                .fixedSize(horizontal: false, vertical: true)
                .animation(MokunMotion.standard, value: displayStatus)
        }
        .padding(.vertical, 6)
        .frame(maxWidth: .infinity, alignment: .leading)
        .animation(MokunMotion.standard, value: displayStatus)
    }
}
