import SwiftUI
import MokunGUIKit

/// The quiet "↻ N retries" line under the row (or run round) that followed failed steps a later
/// step retried with success. Warning tone, never danger: nothing is left broken. Opening it shows
/// the failure each step's own row policy resolves.
struct TurnRetryLine: View {
    let steps: [TurnStepSnapshot]
    /// A run round names the first failure on the line itself; a plain row keeps it in the expand.
    var showsReason = false
    var bodiesDeferred = false
    var onNeedHeavyBodies: (() -> Void)? = nil
    @Environment(\.chatToolMessageIndex) private var toolMessageIndex
    @Environment(\.chatToolDensity) private var density
    @Environment(\.chatFontSize) private var fontSize
    @State private var expanded = false

    private func policy(_ step: TurnStepSnapshot) -> (message: StoreMessage?, policy: TurnToolRowPolicy) {
        let message = toolMessageIndex.message(forToolCallId: step.toolCallId)
        return (message, resolveTurnToolRowPolicy(step: step, message: message, density: density))
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            Button {
                if !expanded, bodiesDeferred { onNeedHeavyBodies?() }
                withTransaction(Transaction(animation: nil)) { expanded.toggle() }
            } label: {
                HStack(spacing: 4) {
                    Image(systemName: "arrow.clockwise")
                        .font(MokunType.glyph(MokunIconSize.chevron, weight: .semibold))
                        .accessibilityHidden(true)
                    Text(RailRunLabels.retries(steps.count))
                    if showsReason, let reason = steps.lazy.compactMap({ policy($0).policy.collapsedDetail }).first {
                        Text("– \(reason)").lineLimit(1).truncationMode(.tail)
                    }
                }
                .font(MokunType.chatCaption(fontSize))
                .foregroundStyle(MokunTheme.warning)
                .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .accessibilityValue(expanded ? String(localized: "Expanded") : String(localized: "Collapsed"))
            .followsRailBodies($expanded, hydrate: bodiesDeferred ? onNeedHeavyBodies : nil)

            if expanded {
                ForEach(steps) { step in
                    let resolved = policy(step)
                    VStack(alignment: .leading, spacing: 4) {
                        if let detail = resolved.policy.collapsedDetail {
                            Text(detail)
                                .font(MokunType.chatCaption(fontSize))
                                .foregroundStyle(MokunTheme.railInk)
                                .textSelection(.enabled)
                        }
                        if resolved.policy.isExpandable {
                            TurnToolStepExpandedContent(
                                step: step,
                                message: resolved.message,
                                expandKind: resolved.policy.expandKind,
                                bodiesDeferred: bodiesDeferred,
                                onNeedHeavyBodies: onNeedHeavyBodies
                            )
                        }
                    }
                }
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }
}

extension View {
    /// Indents content under a rail row's text column (past the icon column).
    func turnRailTextColumn() -> some View {
        TurnAlignedRow {
            Color.clear.frame(width: TurnActivityMetrics.iconSize, height: 1)
        } content: {
            self
        }
    }
}
