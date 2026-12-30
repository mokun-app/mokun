import SwiftUI

/// A site asks for a user name and password (HTTP sign-in). The password lives
/// in this view's state until it is sent, then the field is cleared; it is
/// never written to a log or kept by the store.
struct BrowserAuthPromptCard: View {
    let prompt: BrowserPanePrompt
    let onSubmit: (_ username: String, _ password: String) -> Void
    let onCancel: () -> Void

    @State private var username = ""
    @State private var password = ""
    @FocusState private var focus: Field?

    private enum Field { case username, password }

    var body: some View {
        let shape = RoundedRectangle(cornerRadius: MokunRadius.card, style: .continuous)
        VStack(alignment: .leading, spacing: 10) {
            HStack(spacing: 10) {
                MokunIconTile(systemImage: "lock")
                VStack(alignment: .leading, spacing: 1) {
                    Text("Sign in to \(prompt.site)")
                        .font(MokunType.chrome(MokunType.body, weight: .semibold))
                        .foregroundStyle(MokunTheme.ink)
                        .lineLimit(1)
                    if let realm = prompt.realm, !realm.isEmpty {
                        Text(realm)
                            .font(MokunType.chrome(MokunType.caption))
                            .foregroundStyle(MokunTheme.inkMuted)
                            .lineLimit(2)
                    }
                }
            }
            field { TextField("User name", text: $username).focused($focus, equals: .username) }
            field { SecureField("Password", text: $password).focused($focus, equals: .password) }
                .onSubmit(submit)
            HStack(spacing: 8) {
                Spacer()
                Button("Cancel") { clear(); onCancel() }
                    .buttonStyle(MokunSecondaryButtonStyle())
                    .keyboardShortcut(.cancelAction)
                Button("Sign In", action: submit)
                    .buttonStyle(MokunPrimaryButtonStyle())
                    .keyboardShortcut(.defaultAction)
                    .disabled(username.isEmpty && password.isEmpty)
            }
            .mokunActionRow()
        }
        .padding(16)
        .frame(maxWidth: 380)
        .background(shape.fill(MokunTheme.panelBackground))
        .overlay(shape.stroke(MokunTheme.borderSoft, lineWidth: 1))
        .mokunElevation(.overlay)
        .mokunFocusOnAppear { focus = .username }
        .onDisappear(perform: clear)
    }

    private func field<Content: View>(@ViewBuilder _ content: () -> Content) -> some View {
        content()
            .textFieldStyle(.plain)
            .font(MokunType.chrome(MokunType.body))
            .padding(.horizontal, 10)
            .frame(height: 32)
            .background(
                RoundedRectangle(cornerRadius: MokunRadius.textField, style: .continuous)
                    .fill(MokunTheme.panelMuted.opacity(MokunOpacity.dimmed))
            )
            .overlay(
                RoundedRectangle(cornerRadius: MokunRadius.textField, style: .continuous)
                    .stroke(MokunTheme.borderSoft.opacity(MokunOpacity.strong), lineWidth: 1)
            )
    }

    private func submit() {
        let (user, secret) = (username, password)
        clear()
        onSubmit(user, secret)
    }

    private func clear() {
        username = ""
        password = ""
    }
}
