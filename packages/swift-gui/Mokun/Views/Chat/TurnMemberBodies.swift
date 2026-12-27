import MokunGUIKit
import SwiftUI

/// One step of a merged row that has a body to open: its own message and row policy.
struct TurnMemberBody: Identifiable {
    let step: TurnStepSnapshot
    let message: StoreMessage?
    let policy: TurnToolRowPolicy

    var id: String { step.id }
}

/// The members of a merged row that have a body, in order. A single step has none: it opens
/// with its own policy.
func resolveTurnMemberBodies(
    _ members: [TurnStepSnapshot],
    index: ChatToolMessageIndex,
    density: ChatToolDensity
) -> [TurnMemberBody] {
    guard members.count > 1 else { return [] }
    return members.compactMap { step in
        let message = index.message(forToolCallId: step.toolCallId)
        let policy = resolveTurnToolRowPolicy(step: step, message: message, density: density)
        return policy.isExpandable ? TurnMemberBody(step: step, message: message, policy: policy) : nil
    }
}

/// Every member body of a merged row; with several, each opens under a line naming its target.
struct TurnMemberBodies: View {
    let bodies: [TurnMemberBody]
    var bodiesDeferred: Bool = false
    var onNeedHeavyBodies: (() -> Void)? = nil
    @Environment(\.chatFontSize) private var fontSize

    var body: some View {
        ForEach(bodies) { member in
            VStack(alignment: .leading, spacing: 4) {
                if bodies.count > 1 {
                    Text(target(of: member.step))
                        .font(MokunType.chatCaption(fontSize))
                        .foregroundStyle(MokunTheme.railInk)
                        .lineLimit(1)
                        .truncationMode(.middle)
                }
                TurnToolStepExpandedContent(
                    step: member.step,
                    message: member.message,
                    expandKind: member.policy.expandKind,
                    bodiesDeferred: bodiesDeferred,
                    onNeedHeavyBodies: onNeedHeavyBodies
                )
            }
        }
    }

    private func target(of step: TurnStepSnapshot) -> String {
        let subtitle = step.subtitle?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
        return subtitle.isEmpty ? step.displayTitle : subtitle
    }
}
