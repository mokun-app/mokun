import AppKit
import MokunGUIKit
import SwiftUI

/// Inline, directly editable e-mail card for a `draft_email` row
/// (`presentation.emailDraft`). Edits save debounced through the runtime,
/// which also builds the `mailto:` URL "Open in Mail" hands to the default mail client.
struct EmailDraftCard: View {
    let messageId: String
    /// The chat the card stands in: a save on the way out belongs to it.
    let sessionId: String?
    let draft: EmailDraftPresentation

    @Environment(MokunAPIService.self) private var apiService
    @State private var model: EmailDraftModel
    @State private var isOpening = false
    @State private var didCopy = false

    init(messageId: String, sessionId: String? = nil, draft: EmailDraftPresentation) {
        self.messageId = messageId
        self.sessionId = sessionId
        self.draft = draft
        _model = State(initialValue: EmailDraftModel(seed: draft))
    }

    var body: some View {
        @Bindable var model = model
        let shape = RoundedRectangle(cornerRadius: MokunRadius.card, style: .continuous)
        VStack(alignment: .leading, spacing: 0) {
            header
                .padding(.horizontal, 12)
                .padding(.vertical, 10)
            fieldRow(String(localized: "To"), text: $model.toText)
            fieldRow(String(localized: "Cc"), text: $model.ccText)
            fieldRow(String(localized: "Bcc"), text: $model.bccText)
            divider
            HStack(spacing: 8) {
                TextField(String(localized: "Subject"), text: $model.subject)
                    .textFieldStyle(.plain)
                    .font(MokunType.chrome(MokunType.body, weight: .semibold))
                    .foregroundStyle(MokunTheme.ink)
                    .accessibilityLabel(String(localized: "Subject"))
            }
            .padding(.horizontal, 12)
            .padding(.vertical, 10)
            divider
            // The editor's own text inset (~5 x 8 pt) brings the body flush with the rows above.
            EmailDraftBody(text: $model.body)
                .padding(.horizontal, 8)
                .padding(.top, 6)
                .padding(.bottom, 8)
            if let failure = model.failure {
                Text(failure)
                    .font(MokunType.chrome(MokunType.caption))
                    .foregroundStyle(MokunTheme.danger)
                    .fixedSize(horizontal: false, vertical: true)
                    .padding(.horizontal, 12)
                    .padding(.bottom, 10)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(shape.fill(MokunTheme.panelBackground))
        .overlay(shape.stroke(MokunTheme.borderSoft.opacity(MokunOpacity.nearSolid), lineWidth: 1))
        .padding(.vertical, 6)
        .onAppear { attachSaver() }
        .onChange(of: model.fields) { model.fieldsChanged() }
        .onChange(of: draft) { model.adopt(draft) }
        .onDisappear { model.cancelPendingWork() }
        .copyFeedback($didCopy)
    }

    private var header: some View {
        HStack(spacing: 10) {
            MokunIconTile(systemImage: "envelope", size: 28)
            Text("Email draft")
                .font(MokunType.chrome(MokunType.body, weight: .semibold))
                .foregroundStyle(MokunTheme.ink)
            Spacer(minLength: 4)
            Button(didCopy ? String(localized: "Copied") : String(localized: "Copy")) { copyBody() }
                .buttonStyle(MokunSecondaryButtonStyle(size: .compact))
                .help("Copy the message text")
            Button {
                openInMail()
            } label: {
                HStack(spacing: 6) {
                    if isOpening { MokunSpinner(size: .mini) }
                    Text("Open in Mail")
                }
            }
            .buttonStyle(MokunPrimaryButtonStyle(size: .compact))
            .disabled(isOpening)
        }
    }

    private var divider: some View {
        Rectangle().fill(MokunTheme.borderSoft.opacity(MokunOpacity.nearSolid)).frame(height: 1)
    }

    private func fieldRow(_ label: String, text: Binding<String>) -> some View {
        VStack(spacing: 0) {
            divider
            HStack(spacing: 8) {
                Text(label)
                    .font(MokunType.chrome(MokunType.label))
                    .foregroundStyle(MokunTheme.inkMuted)
                    .frame(width: 44, alignment: .leading)
                    .accessibilityHidden(true)
                TextField(String(localized: "Add recipients"), text: text)
                    .textFieldStyle(.plain)
                    .font(MokunType.chrome(MokunType.body))
                    .foregroundStyle(MokunTheme.ink)
                    .accessibilityLabel(label)
            }
            .padding(.horizontal, 12)
            .padding(.vertical, 8)
        }
    }

    private func attachSaver() {
        PendingWrites.register(model)
        model.saver = { [apiService, messageId, sessionId] fields in
            await apiService.updateEmailDraft(messageId: messageId, draft: fields, sessionId: sessionId)
        }
    }

    private func copyBody() {
        ChatRichCopy.copyMessage(markdown: model.body, citations: [])
        didCopy = true
    }

    private func openInMail() {
        isOpening = true
        Task {
            defer { isOpening = false }
            guard await model.flush() else { return }
            guard let url = URL(string: model.mailtoUrl), NSWorkspace.shared.open(url) else {
                model.failure = String(localized: "No mail app could be opened.")
                return
            }
        }
    }
}

/// The message body: rendered as markdown while it is only read, a plain
/// multi-line editor while it is focused. The editor grows with its text (a
/// hidden mirror `Text` sets the height), so the card never scrolls inside itself.
private struct EmailDraftBody: View {
    @Binding var text: String
    @FocusState private var focused: Bool
    @State private var editing = false

    private var showsEditor: Bool { editing || text.isEmpty }

    var body: some View {
        Group {
            if showsEditor { editor } else { rendered }
        }
        .frame(minHeight: 96, alignment: .topLeading)
        .onChange(of: focused) { _, isFocused in if !isFocused { editing = false } }
    }

    private var rendered: some View {
        MarkdownText(text, stripXml: false)
            .font(MokunType.chrome(MokunType.body))
            .foregroundStyle(MokunTheme.ink)
            .environment(\.markdownProseForeground, MokunTheme.ink)
            .markdownPreferUiFont(true)
            .fixedSize(horizontal: false, vertical: true)
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(.horizontal, 6)
            .padding(.vertical, 8)
            .mokunTapAction { editing = true }
            .accessibilityLabel(String(localized: "Message"))
    }

    private var editor: some View {
        ZStack(alignment: .topLeading) {
            Text(text + "\n")
                .font(MokunType.chrome(MokunType.body))
                .hidden()
                .frame(maxWidth: .infinity, alignment: .leading)
                .padding(.horizontal, 6)
                .padding(.vertical, 8)
                .accessibilityHidden(true)
            TextEditor(text: $text)
                .font(MokunType.chrome(MokunType.body))
                .foregroundStyle(MokunTheme.ink)
                .scrollContentBackground(.hidden)
                .scrollDisabled(true)
                .focused($focused)
                .accessibilityLabel(String(localized: "Message"))
        }
        .onAppear { if editing { focused = true } }
        .onChange(of: focused) { _, isFocused in if isFocused { editing = true } }
    }
}
