import MokunGUIKit
import SwiftUI

/// What the plan strip shows, derived once from the todos so the line, its bar and the sheet agree
/// (the phone's counterpart of the Mac composer dock's plan line).
struct PlanSummary: Equatable {
    /// Effective status per item (`TodoProgressPresentation`), in plan order.
    let statuses: [String]
    let completed: Int
    let total: Int
    /// Every item settled and the run idle.
    let allDone: Bool
    /// The step the collapsed line names: the one in progress, else the next open one, else the last.
    let current: String?

    init(todos: [CompanionTodo], isGenerating: Bool) {
        let progress = TodoProgressPresentation(statuses: todos.map(\.status), isGenerating: isGenerating)
        statuses = progress.statuses
        completed = progress.completedCount
        total = progress.totalCount
        allDone = progress.allDone
        let index = progress.activeIndex
            ?? todos.firstIndex { TodoProgressPresentation.isOpenWork($0.status) }
            ?? todos.indices.last
        current = index.map { todos[$0].content.trimmingCharacters(in: .whitespacesAndNewlines) }
    }

    var progressLabel: String { "\(completed.formatted())/\(total.formatted())" }
}

/// A finished plan leaves the dock when the person sends the next message; a new or changed plan
/// shows again. The plan's identity is its chat, item ids and statuses.
enum PlanVisibility {
    static func signature(sessionId: String, todos: [CompanionTodo]) -> String {
        sessionId + "|" + todos.map { "\($0.id):\($0.status)" }.joined(separator: ",")
    }

    /// The signature to hide at send time, or nil while the plan is still in play.
    static func dismissalOnSend(sessionId: String, todos: [CompanionTodo], isGenerating: Bool) -> String? {
        PlanSummary(todos: todos, isGenerating: isGenerating).allDone
            ? signature(sessionId: sessionId, todos: todos) : nil
    }

    static func isShown(sessionId: String, todos: [CompanionTodo], dismissed: String?) -> Bool {
        !todos.isEmpty && dismissed != signature(sessionId: sessionId, todos: todos)
    }
}

/// One line above the composer while a plan exists: count, a segment per step, the step in play.
/// A tap opens the whole plan.
struct PlanStrip: View {
    let todos: [CompanionTodo]
    let isGenerating: Bool
    let onOpen: () -> Void

    var body: some View {
        let summary = PlanSummary(todos: todos, isGenerating: isGenerating)
        Button {
            Haptics.selection()
            onOpen()
        } label: {
            HStack(spacing: CompanionSpace.s8) {
                Image(systemName: summary.allDone ? "checkmark.circle.fill" : "checklist")
                    .companionFont(CompanionTheme.chrome(CompanionType.label, weight: .semibold))
                    .foregroundStyle(summary.allDone ? CompanionTheme.success : CompanionTheme.accent)
                    .accessibilityHidden(true)
                Text(summary.progressLabel)
                    .companionFont(CompanionTheme.chrome(CompanionType.label, weight: .semibold))
                    .monospacedDigit()
                    .foregroundStyle(summary.allDone ? CompanionTheme.success : CompanionTheme.inkSecondary)
                    .contentTransition(.numericText())
                PlanSegments(statuses: summary.statuses)
                if !summary.allDone, let step = summary.current, !step.isEmpty {
                    Text(step)
                        .companionFont(CompanionTheme.chrome(CompanionType.label))
                        .foregroundStyle(CompanionTheme.inkSecondary)
                        .lineLimit(1)
                        .truncationMode(.tail)
                }
                Spacer(minLength: CompanionSpace.s0)
                Image(systemName: "chevron.up")
                    .companionFont(CompanionTheme.chrome(CompanionType.micro, weight: .semibold))
                    .foregroundStyle(CompanionTheme.inkMuted)
                    .accessibilityHidden(true)
            }
            .padding(.horizontal, CompanionSpace.s12)
            .frame(minHeight: 44)
            .background(RoundedRectangle(cornerRadius: CompanionRadius.bubble, style: .continuous)
                .fill(CompanionTheme.panelMuted))
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityLabel(Text("Plan"))
        .accessibilityValue(Text(verbatim: summary.progressLabel + (summary.current.map { ", " + $0 } ?? "")))
        .accessibilityHint(Text("Shows the whole plan"))
    }
}

/// One short segment per step: done, in progress, still to do.
struct PlanSegments: View {
    let statuses: [String]

    /// Segment geometry of the strip's bar; the bar stops growing past `maxWidth`.
    /// @provenance design
    private static let segmentWidth: CGFloat = 12
    private static let maxWidth: CGFloat = 84
    private static let segmentHeight: CGFloat = 4

    var body: some View {
        HStack(spacing: CompanionSpace.s2) {
            ForEach(statuses.indices, id: \.self) { index in
                Capsule(style: .continuous)
                    .fill(color(statuses[index]))
                    .frame(height: Self.segmentHeight)
            }
        }
        .frame(width: min(CGFloat(statuses.count) * Self.segmentWidth, Self.maxWidth))
        .accessibilityHidden(true)
    }

    private func color(_ status: String) -> Color {
        switch status {
        case "completed": CompanionTheme.success
        case "in_progress": CompanionTheme.accent
        default: CompanionTheme.borderSoft
        }
    }
}

/// The whole plan on a sheet: progress, then every step with its state.
struct PlanSheet: View {
    let todos: [CompanionTodo]
    let isGenerating: Bool
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        let summary = PlanSummary(todos: todos, isGenerating: isGenerating)
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: CompanionSpace.s12) {
                    HStack(spacing: CompanionSpace.s10) {
                        Text(summary.progressLabel)
                            .companionFont(CompanionTheme.chrome(CompanionType.label, weight: .semibold))
                            .monospacedDigit()
                            .foregroundStyle(CompanionTheme.inkSecondary)
                        PlanSegments(statuses: summary.statuses)
                    }
                    VStack(alignment: .leading, spacing: CompanionSpace.s4) {
                        ForEach(Array(todos.enumerated()), id: \.element.id) { index, todo in
                            TodoRow(content: todo.content, status: summary.statuses[index])
                        }
                    }
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                .padding(.horizontal, CompanionSpace.s16)
                .padding(.vertical, CompanionSpace.s12)
            }
            .companionBackground()
            .navigationTitle(Text("Plan"))
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .confirmationAction) { Button("Done") { dismiss() } }
            }
        }
        .presentationDetents([.medium, .large])
        .presentationDragIndicator(.visible)
    }
}
