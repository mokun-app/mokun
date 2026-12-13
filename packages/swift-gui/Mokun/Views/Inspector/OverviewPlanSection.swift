import SwiftUI

/// Plan: the model's checklist. The composer dock owns the live progress, so the header carries no count;
/// finished steps fold into one "Done · 3" row and the running step leads.
struct OverviewPlanSection: View {
    let todos: [TodoItem]
    let isGenerating: Bool
    let isOpen: Bool
    let onToggle: () -> Void
    @State private var showsDone = false

    private var steps: [(text: String, status: String)] {
        todos.map { (cleanTodoContent($0.content), effectiveTodoStatus($0, in: todos, isGenerating: isGenerating)) }
    }

    var body: some View {
        let steps = self.steps
        let done = steps.filter { $0.status == "completed" || $0.status == "cancelled" }
        let open = steps.filter { $0.status != "completed" && $0.status != "cancelled" }
        MokunSectionHeader(title: String(localized: "Plan"), isOpen: isOpen, onToggle: onToggle)
        if isOpen {
            VStack(alignment: .leading, spacing: 0) {
                if !done.isEmpty {
                    doneFold(count: done.count)
                    if showsDone {
                        ForEach(Array(done.enumerated()), id: \.offset) { _, step in
                            OverviewTodoRow(text: step.text, status: step.status)
                        }
                    }
                }
                ForEach(Array(open.enumerated()), id: \.offset) { _, step in
                    OverviewTodoRow(text: step.text, status: step.status)
                }
            }
        }
    }

    private func doneFold(count: Int) -> some View {
        Button {
            withAnimation(MokunMotion.standard) { showsDone.toggle() }
        } label: {
            HStack(spacing: 10) {
                Image(systemName: "checkmark.circle.fill")
                    .font(MokunType.glyph(MokunIconSize.control, weight: .semibold))
                    .foregroundStyle(MokunTheme.success)
                    .frame(width: 16)
                    .accessibilityHidden(true)
                Text("Done · \(count)")
                    .font(MokunTier.row.font(weight: .regular))
                    .foregroundStyle(MokunTheme.inkMuted)
                Spacer(minLength: 0)
                Image(systemName: "chevron.right")
                    .font(MokunType.glyph(MokunIconSize.chevron, weight: .bold))
                    .foregroundStyle(MokunTheme.inkMuted)
                    .rotationEffect(.degrees(showsDone ? 90 : 0))
                    .accessibilityHidden(true)
            }
            .padding(.vertical, 6)
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityValue(showsDone ? String(localized: "Expanded") : String(localized: "Collapsed"))
    }
}
