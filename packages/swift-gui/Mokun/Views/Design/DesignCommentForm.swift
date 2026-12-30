import SwiftUI

/// The comment on a picked element: a large field, a chip or two that fill it with a short request, then
/// "Ask Mokun to change" (Return, ⌘Return), which keeps the pin and sends it as a request, or "Save as note",
/// which only keeps it. A saved note changes nothing, so the card then says that and still offers to ask. A
/// surface that has no other way to refer to the element offers "Ask in chat", which references it in your next
/// message instead. The Design tab's comment card and the chat Canvas's comment card share it.
struct DesignCommentForm: View {
    let comments: DesignCommentsStore
    /// Held by the card, so it survives a visit to its edit view.
    @Binding var text: String
    /// Saves the pending comment; true once the runtime took it.
    let save: (_ text: String) async -> Bool
    /// The card's work is done.
    let onSaved: () -> Void
    /// Nil where the surface offers the reference elsewhere (the Design tab's chat chip).
    var onAskInChat: (() -> Void)? = nil

    @FocusState private var commentFocused: Bool

    var body: some View {
        if comments.filedNoteId != nil { filed } else { form }
    }

    private var filed: some View {
        VStack(alignment: .leading, spacing: 8) {
            Text("Note saved. Nothing on the page has changed yet.")
                .font(MokunType.chrome(MokunType.body))
                .foregroundStyle(MokunTheme.ink)
                .fixedSize(horizontal: false, vertical: true)
            errorLine
            HStack(spacing: 6) {
                Spacer(minLength: 0)
                Button("Close", action: onSaved)
                    .buttonStyle(MokunSecondaryButtonStyle(size: .mini))
                Button("Ask Mokun to change") {
                    Task { if await comments.sendFiledNote() { onSaved() } }
                }
                .buttonStyle(MokunPrimaryButtonStyle(size: .mini))
                .disabled(comments.isSending)
            }
        }
    }

    private var form: some View {
        let trimmed = text.trimmingCharacters(in: .whitespacesAndNewlines)
        let canSubmit = !trimmed.isEmpty && !comments.isSending
        return VStack(alignment: .leading, spacing: 12) {
            if let moment = comments.pendingMoment {
                Text(moment.caption)
                    .font(MokunType.chrome(MokunType.caption, weight: .semibold))
                    .monospacedDigit()
                    .foregroundStyle(MokunTheme.accent)
                    .lineLimit(1)
            }
            TextField("What should change?", text: $text, axis: .vertical)
                .textFieldStyle(.plain)
                .font(MokunType.chrome(MokunType.panelTitle))
                .foregroundStyle(MokunTheme.ink)
                .accentColor(MokunTheme.accent)
                .lineLimit(2...8)
                .focused($commentFocused)
                .onSubmit { if canSubmit { submit(asking: true) } }
                .accessibilityLabel(MokunAction.designComment.label)
            errorLine
            HStack(spacing: 6) {
                ForEach(DesignCommentSuggestion.all) { suggestion in
                    Button { text = suggestion.filling(text) } label: {
                        MokunChip { Text(suggestion.title).lineLimit(1) }
                    }
                    .buttonStyle(.mokunFocusablePlain(cornerRadius: MokunRadius.tile))
                }
                Spacer(minLength: 0)
            }
            HStack(spacing: 6) {
                Spacer(minLength: 0)
                Button("Save as note") { submit(asking: false) }
                    .buttonStyle(MokunSecondaryButtonStyle(size: .mini))
                    .disabled(!canSubmit)
                    .help("Keep it with this page's comments")
                Button("Ask Mokun to change") { submit(asking: true) }
                    .buttonStyle(MokunPrimaryButtonStyle(size: .mini))
                    .keyboardShortcut(.return, modifiers: .command)
                    .disabled(!canSubmit)
                    .help("Send it to Mokun (Return)")
            }
            if let onAskInChat {
                quietButton("Ask in chat", help: "Reference this element in your next message instead", action: onAskInChat)
            }
        }
        .mokunFocusOnAppear { commentFocused = true }
    }

    @ViewBuilder
    private var errorLine: some View {
        if let error = comments.error {
            Text(error)
                .font(MokunType.chrome(MokunType.caption))
                .foregroundStyle(MokunTheme.danger)
                .fixedSize(horizontal: false, vertical: true)
        }
    }

    private func quietButton(_ title: LocalizedStringResource, help: LocalizedStringResource, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            Text(title)
                .font(MokunType.chrome(MokunType.caption, weight: .semibold))
                .padding(.vertical, 2)
        }
        .buttonStyle(.mokunFocusablePlain(cornerRadius: MokunRadius.badge))
        .foregroundStyle(MokunTheme.inkMuted)
        .help(help)
    }

    /// `asking`: the filed note goes to Mokun at once; a send that fails leaves the saved note's card.
    private func submit(asking: Bool) {
        let draft = text
        Task {
            // The text stays in the field until the pin is saved.
            guard await save(draft) else { return }
            if text == draft { text = "" }
            guard comments.filedNoteId != nil else { return onSaved() }
            if asking, await comments.sendFiledNote() { onSaved() }
        }
    }
}

/// A short request a chip puts into the comment field.
struct DesignCommentSuggestion: Identifiable, Equatable {
    let title: String
    let request: String
    var id: String { title }

    static var all: [DesignCommentSuggestion] {
        [
            DesignCommentSuggestion(title: String(localized: "Shorter"), request: String(localized: "Make this shorter.")),
            DesignCommentSuggestion(title: String(localized: "Clearer"), request: String(localized: "Make this clearer."))
        ]
    }

    /// The field after the chip: the request alone in an empty field, else added after what is written.
    func filling(_ text: String) -> String {
        let trimmed = text.trimmingCharacters(in: .whitespacesAndNewlines)
        return trimmed.isEmpty ? request : trimmed + " " + request
    }
}
