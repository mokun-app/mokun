import SwiftUI

/// The comment on a picked element: a large field, a chip or two that fill it with a short request, and
/// "Note" (Return), which keeps the pin with the page's other comments; they go to Mokun from the page
/// panel or from the pin's own card. A surface that has no other way to refer to the element offers
/// "Ask in chat", which references it in your next message instead. The Design tab's comment card and the
/// chat Canvas's comment card share it.
struct DesignCommentForm: View {
    let comments: DesignCommentsStore
    /// Held by the card, so it survives a visit to its edit view.
    @Binding var text: String
    /// Saves the pending comment; true once the runtime took it.
    let save: (_ text: String) async -> Bool
    /// The comment is saved: the card's work is done.
    let onSaved: () -> Void
    /// Nil where the surface offers the reference elsewhere (the Design tab's chat chip).
    var onAskInChat: (() -> Void)? = nil

    @FocusState private var commentFocused: Bool

    var body: some View {
        let trimmed = text.trimmingCharacters(in: .whitespacesAndNewlines)
        let canNote = !trimmed.isEmpty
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
                .onSubmit { if canNote { submit() } }
                .accessibilityLabel(MokunAction.designComment.label)
            if let error = comments.error {
                Text(error)
                    .font(MokunType.chrome(MokunType.caption))
                    .foregroundStyle(MokunTheme.danger)
                    .fixedSize(horizontal: false, vertical: true)
            }
            HStack(spacing: 6) {
                ForEach(DesignCommentSuggestion.all) { suggestion in
                    Button { text = suggestion.filling(text) } label: {
                        MokunChip { Text(suggestion.title).lineLimit(1) }
                    }
                    .buttonStyle(.mokunFocusablePlain(cornerRadius: MokunRadius.tile))
                }
                Spacer(minLength: 0)
                Button("Note") { submit() }
                    .buttonStyle(MokunPrimaryButtonStyle(size: .mini))
                    .disabled(!canNote)
                    .help("Keep it with this page's comments (Return)")
            }
            if let onAskInChat {
                quietButton("Ask in chat", help: "Reference this element in your next message instead", action: onAskInChat)
            }
        }
        .onAppear { commentFocused = true }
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

    private func submit() {
        let draft = text
        Task {
            // The text stays in the field until the pin is saved.
            guard await save(draft) else { return }
            if text == draft { text = "" }
            onSaved()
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
