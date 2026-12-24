import SwiftUI
import UIKit

/// The messages of this chat that wait for the Mac, above the composer: each can be pulled back into
/// the composer to edit or cancelled until it is sent. Messages whose chat is gone show above every
/// composer, to be copied or deleted; once its chat is back, such a message is sent only by "Try again".
struct OutboxList: View {
    @ObservedObject var outbox: Outbox
    let sessionId: String
    /// Called after Edit, Cancel or "Try again" changed what can be sent.
    let onQueueChange: () -> Void
    let onEdit: (String) -> Void

    var body: some View {
        let items = outbox.stranded + outbox.items(inSession: sessionId)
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

    /// The line under a waiting message: why it has not gone.
    static func status(of item: OutboxItem, refusal: String?, host: String) -> String {
        if item.isStranded { return String(localized: "Its chat is no longer available on your \(host).") }
        if let refusal { return refusal }
        if item.isHeld { return String(localized: "Not sent yet. Send it when you are ready.") }
        return String(localized: "Waiting for your \(host)")
    }

    /// Puts a stranded message's text on the pasteboard; the message stays until it is deleted.
    static func copy(_ item: OutboxItem, to pasteboard: UIPasteboard = .general) {
        pasteboard.string = item.text
    }

    private func row(_ item: OutboxItem) -> some View {
        let refusal = outbox.refusals[item.id]
        // Three buttons leave the text no room beside them: they go under it.
        let layout = item.isHeld
            ? AnyLayout(VStackLayout(alignment: .trailing, spacing: CompanionSpace.s4))
            : AnyLayout(HStackLayout(alignment: .center, spacing: CompanionSpace.s8))
        return layout {
            VStack(alignment: .leading, spacing: CompanionSpace.s2) {
                Text(item.text)
                    .companionFont(CompanionTheme.chrome(CompanionType.label))
                    .foregroundStyle(CompanionTheme.ink)
                    .lineLimit(2)
                Text(Self.status(of: item, refusal: refusal, host: HostKind.current.name))
                    .companionFont(CompanionTheme.chrome(CompanionType.caption))
                    .foregroundStyle(
                        refusal == nil && !item.isStranded && !item.isHeld ? CompanionTheme.inkMuted : CompanionTheme.danger)
                    .lineLimit(2)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            HStack(spacing: CompanionSpace.s8) {
                if item.isStranded {
                    strandedButtons(item)
                } else {
                    waitingButtons(item)
                }
            }
        }
        .companionFont(CompanionTheme.chrome(CompanionType.label))
        .foregroundStyle(CompanionTheme.inkSecondary)
        .padding(.horizontal, CompanionSpace.s12)
        .padding(.vertical, CompanionSpace.s4)
        .background(RoundedRectangle(cornerRadius: CompanionRadius.bubble, style: .continuous).fill(CompanionTheme.panelMuted))
        .accessibilityElement(children: .contain)
    }

    @ViewBuilder
    private func waitingButtons(_ item: OutboxItem) -> some View {
        if item.isHeld {
            Button("Send") {
                Haptics.tap()
                outbox.release(id: item.id)
                onQueueChange()
            }
            .hitTarget()
        }
        Button("Edit") {
            Haptics.tap()
            onEdit(item.text)
            outbox.cancel(id: item.id)
            onQueueChange()
        }
        .hitTarget()
        Button("Cancel") {
            Haptics.tap()
            outbox.cancel(id: item.id)
            onQueueChange()
        }
        .hitTarget()
    }

    /// A message without a chat can only be copied out or deleted.
    @ViewBuilder
    private func strandedButtons(_ item: OutboxItem) -> some View {
        Button("Copy") {
            Haptics.tap()
            Self.copy(item)
        }
        .hitTarget()
        Button("Delete") {
            Haptics.tap()
            outbox.cancel(id: item.id)
        }
        .hitTarget()
    }
}
