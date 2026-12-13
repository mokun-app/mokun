import SwiftUI

/// The comments of the page on screen, and a field for a new one. A comment is about the whole page: the phone
/// cannot pick an element. Sending it hands it to Mokun in the design's chat on the computer.
struct DesignCommentsSheet: View {
    let model: DesignCommentsModel
    @Environment(\.dismiss) private var dismiss
    @State private var draft = ""
    @FocusState private var focused: Bool

    private var canSend: Bool {
        !draft.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty && !model.isSending
    }

    var body: some View {
        NavigationStack {
            List {
                if model.comments.open.isEmpty {
                    Text("No open comments")
                        .companionFont(CompanionTheme.chrome(CompanionType.body))
                        .foregroundStyle(CompanionTheme.inkMuted)
                        .listRowBackground(Color.clear)
                } else {
                    ForEach(model.comments.open) { comment in
                        DesignCommentRow(comment: comment, canResend: !model.isSending) {
                            Task { await model.resend(comment) }
                        }
                        .listRowBackground(CompanionTheme.panelBackground)
                    }
                }
            }
            .scrollContentBackground(.hidden)
            .companionGroundBackground()
            .safeAreaInset(edge: .bottom) { composer }
            .navigationTitle("Comments")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .topBarLeading) { Button("Done") { dismiss() } }
            }
        }
        .presentationDetents([.medium, .large])
    }

    private var composer: some View {
        VStack(alignment: .leading, spacing: CompanionSpace.s6) {
            if let failure = model.failure {
                Text(failure)
                    .companionFont(CompanionTheme.chrome(CompanionType.caption))
                    .foregroundStyle(CompanionTheme.danger)
            }
            HStack(alignment: .bottom, spacing: CompanionSpace.s8) {
                TextField("Comment on this page", text: $draft, axis: .vertical)
                    .companionFont(CompanionTheme.chrome(CompanionType.body))
                    .lineLimit(1...4)
                    .focused($focused)
                    .padding(.horizontal, CompanionSpace.s12)
                    .padding(.vertical, CompanionSpace.s8)
                    .background(
                        RoundedRectangle(cornerRadius: CompanionRadius.composer, style: .continuous)
                            .fill(CompanionTheme.panelBackground))
                Button {
                    Haptics.tap()
                    Task {
                        if await model.submit(text: draft).clearsDraft {
                            draft = ""
                            focused = false
                        }
                    }
                } label: {
                    if model.isSending {
                        ProgressView().controlSize(.small).frame(width: 28, height: 28)
                    } else {
                        Image(systemName: "arrow.up.circle.fill")
                            .companionFont(CompanionTheme.chrome(CompanionIconSize.display))
                            .foregroundStyle(canSend ? CompanionTheme.accent : CompanionTheme.inkMuted)
                    }
                }
                .disabled(!canSend)
                .accessibilityLabel("Send to Mokun")
            }
        }
        .padding(.horizontal, CompanionSpace.s16)
        .padding(.vertical, CompanionSpace.s8)
        .background(.bar)
    }
}

/// One open comment: who wrote it, the text and whether it went to Mokun; a saved one that did not has its own Send.
private struct DesignCommentRow: View {
    let comment: DesignComment
    let canResend: Bool
    let resend: () -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: CompanionSpace.s4) {
            Text(comment.text)
                .companionFont(CompanionTheme.chrome(CompanionType.body))
                .foregroundStyle(CompanionTheme.ink)
            HStack(spacing: CompanionSpace.s8) {
                Text(comment.author == "mokun" ? "Mokun" : String(localized: "You"))
                    .companionFont(CompanionTheme.chrome(CompanionType.caption, weight: .medium))
                    .foregroundStyle(CompanionTheme.inkSecondary)
                if comment.isSent {
                    Text("Sent")
                        .companionFont(CompanionTheme.chrome(CompanionType.caption))
                        .foregroundStyle(CompanionTheme.inkMuted)
                } else if comment.author != "mokun" {
                    Button("Send", action: resend)
                        .companionFont(CompanionTheme.chrome(CompanionType.caption, weight: .medium))
                        .tint(CompanionTheme.ink)
                        .disabled(!canResend)
                }
            }
        }
        .padding(.vertical, CompanionSpace.s2)
        .accessibilityElement(children: .combine)
    }
}
