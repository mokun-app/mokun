import MokunGUIKit
import SwiftUI
import UIKit

/// Inline, directly editable e-mail card for a `draft_email` row
/// (`presentation.emailDraft`) — the Mac card's phone port. Edits save
/// debounced through the Mac runtime, which also builds the `mailto:` URL
/// "Open in Mail" hands to the phone's default mail app.
struct EmailDraftCard: View {
    let messageId: String
    let draft: EmailDraftPresentation
    var proseSize: CGFloat = 17

    @EnvironmentObject private var api: CompanionAPI
    @State private var model: EmailDraftModel
    @State private var isOpening = false
    @State private var didCopy = false

    init(messageId: String, draft: EmailDraftPresentation, proseSize: CGFloat = 17) {
        self.messageId = messageId
        self.draft = draft
        self.proseSize = proseSize
        _model = State(initialValue: EmailDraftModel(seed: draft))
    }

    private var chromeSize: CGFloat { max(13, proseSize - 2) }

    var body: some View {
        @Bindable var model = model
        let shape = RoundedRectangle(cornerRadius: CompanionRadius.panel, style: .continuous)
        VStack(alignment: .leading, spacing: CompanionSpace.s0) {
            header
                .padding(.horizontal, CompanionSpace.s12)
                .padding(.vertical, CompanionSpace.s10)
            recipientRow(String(localized: "To"), text: $model.toText)
            recipientRow(String(localized: "Cc"), text: $model.ccText)
            recipientRow(String(localized: "Bcc"), text: $model.bccText)
            Divider().opacity(0.45)
            TextField(String(localized: "Subject"), text: $model.subject)
                .companionFont(CompanionTheme.chrome(chromeSize, weight: .semibold))
                .foregroundStyle(CompanionTheme.ink)
                .accessibilityLabel(String(localized: "Subject"))
                .padding(.horizontal, CompanionSpace.s12)
                .padding(.vertical, CompanionSpace.s10)
            Divider().opacity(0.45)
            TextField(String(localized: "Message"), text: $model.body, axis: .vertical)
                .lineLimit(4...)
                .companionFont(CompanionTheme.chrome(chromeSize))
                .foregroundStyle(CompanionTheme.ink)
                .accessibilityLabel(String(localized: "Message"))
                .padding(.horizontal, CompanionSpace.s12)
                .padding(.vertical, CompanionSpace.s10)
            if let failure = model.failure {
                Text(failure)
                    .companionFont(CompanionTheme.chrome(CompanionType.caption))
                    .foregroundStyle(CompanionTheme.danger)
                    .fixedSize(horizontal: false, vertical: true)
                    .padding(.horizontal, CompanionSpace.s12)
                    .padding(.bottom, CompanionSpace.s10)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(
            shape.fill(CompanionTheme.panelBackground)
                .overlay(shape.stroke(CompanionTheme.borderSoft.opacity(0.85), lineWidth: 1))
        )
        .padding(.vertical, CompanionSpace.s4)
        .onAppear { attachSaver() }
        .onChange(of: model.fields) { model.fieldsChanged() }
        .onChange(of: draft) { model.adopt(draft) }
        .onDisappear { model.cancelPendingWork() }
        .task(id: didCopy) {
            guard didCopy else { return }
            try? await Task.sleep(for: .seconds(1.5))
            didCopy = false
        }
    }

    private var header: some View {
        HStack(spacing: CompanionSpace.s8) {
            Image(systemName: "envelope")
                .foregroundStyle(CompanionTheme.inkSecondary)
            Text("Email draft")
                .companionFont(CompanionTheme.chrome(chromeSize, weight: .semibold))
                .foregroundStyle(CompanionTheme.ink)
            Spacer(minLength: 4)
            Button(didCopy ? String(localized: "Copied") : String(localized: "Copy")) { copyBody() }
                .buttonStyle(.plain)
                .companionFont(CompanionTheme.chrome(CompanionType.label, weight: .semibold))
                .foregroundStyle(CompanionTheme.ink)
                .hitTarget()
                .accessibilityHint(String(localized: "Copy the message text"))
            Button {
                openInMail()
            } label: {
                HStack(spacing: CompanionSpace.s6) {
                    if isOpening { ProgressView().controlSize(.mini) }
                    Text("Open in Mail")
                }
                .companionFont(CompanionTheme.chrome(CompanionType.label, weight: .semibold))
                .padding(.horizontal, CompanionSpace.s10)
                .padding(.vertical, CompanionSpace.s6)
                .background(Capsule().fill(CompanionTheme.accentWash))
                .foregroundStyle(CompanionTheme.accent)
                .hitTarget()
            }
            .buttonStyle(.plain)
            .disabled(isOpening)
        }
    }

    private func recipientRow(_ label: String, text: Binding<String>) -> some View {
        VStack(spacing: CompanionSpace.s0) {
            Divider().opacity(0.45)
            HStack(spacing: CompanionSpace.s8) {
                Text(label)
                    .companionFont(CompanionTheme.chrome(CompanionType.label))
                    .foregroundStyle(CompanionTheme.inkMuted)
                    .frame(minWidth: 40, alignment: .leading)
                    .accessibilityHidden(true)
                TextField(String(localized: "Add recipients"), text: text)
                    .companionFont(CompanionTheme.chrome(chromeSize))
                    .foregroundStyle(CompanionTheme.ink)
                    .keyboardType(.emailAddress)
                    .textContentType(.emailAddress)
                    .textInputAutocapitalization(.never)
                    .autocorrectionDisabled()
                    .accessibilityLabel(label)
            }
            .padding(.horizontal, CompanionSpace.s12)
            .padding(.vertical, CompanionSpace.s8)
        }
    }

    private func attachSaver() {
        model.saver = { [api, messageId] fields in
            await api.updateEmailDraft(messageId: messageId, draft: fields)
        }
    }

    private func copyBody() {
        Haptics.success()
        UIPasteboard.general.string = model.body
        didCopy = true
    }

    private func openInMail() {
        isOpening = true
        Haptics.tap()
        Task {
            defer { isOpening = false }
            guard await model.flush() else { return }
            guard let url = URL(string: model.mailtoUrl), await UIApplication.shared.open(url) else {
                model.failure = String(localized: "No mail app could be opened.")
                return
            }
        }
    }
}
