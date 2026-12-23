import SwiftUI

/// The messages of this chat that wait for the Mac, above the composer: each can be pulled back into
/// the composer to edit or cancelled until it is sent.
struct OutboxList: View {
    @ObservedObject var outbox: Outbox
    let sessionId: String
    /// Called after a message left the queue through Edit or Cancel.
    let onRemove: () -> Void
    let onEdit: (String) -> Void

    var body: some View {
        let items = outbox.items(inSession: sessionId)
        if !items.isEmpty {
            VStack(spacing: CompanionSpace.s6) {
                ForEach(items) { item in
                    row(item)
                }
            }
            .padding(.horizontal, CompanionSpace.s12)
            .padding(.top, CompanionSpace.s8)
        }
    }

    private func row(_ item: OutboxItem) -> some View {
        let refusal = outbox.refusals[item.id]
        return HStack(alignment: .center, spacing: CompanionSpace.s8) {
            VStack(alignment: .leading, spacing: CompanionSpace.s2) {
                Text(item.text)
                    .companionFont(CompanionTheme.chrome(CompanionType.label))
                    .foregroundStyle(CompanionTheme.ink)
                    .lineLimit(2)
                Text(refusal ?? String(localized: "Waiting for your \(HostKind.current.name)"))
                    .companionFont(CompanionTheme.chrome(CompanionType.caption))
                    .foregroundStyle(refusal == nil ? CompanionTheme.inkMuted : CompanionTheme.danger)
                    .lineLimit(2)
            }
            Spacer(minLength: CompanionSpace.s0)
            Button("Edit") {
                Haptics.tap()
                onEdit(item.text)
                outbox.cancel(id: item.id)
                onRemove()
            }
            .hitTarget()
            Button("Cancel") {
                Haptics.tap()
                outbox.cancel(id: item.id)
                onRemove()
            }
            .hitTarget()
        }
        .companionFont(CompanionTheme.chrome(CompanionType.label))
        .foregroundStyle(CompanionTheme.inkSecondary)
        .padding(.horizontal, CompanionSpace.s12)
        .padding(.vertical, CompanionSpace.s4)
        .background(RoundedRectangle(cornerRadius: CompanionRadius.bubble, style: .continuous).fill(CompanionTheme.panelMuted))
        .accessibilityElement(children: .contain)
    }
}
