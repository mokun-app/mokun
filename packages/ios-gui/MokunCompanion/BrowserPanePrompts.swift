import SwiftUI

/// Page prompts as native alerts and sheets, answered through the store. A
/// refused answer brings the prompt back (the store forgets that it answered).
private struct BrowserPanePromptsModifier: ViewModifier {
    @ObservedObject var store: BrowserPaneStore
    @State private var text = ""
    @State private var username = ""
    @State private var password = ""

    func body(content: Content) -> some View {
        content
            .alert(alertTitle, isPresented: .constant(alertPrompt != nil)) {
                alertButtons
            } message: {
                Text(alertMessage)
            }
            .sheet(isPresented: .constant(sheetPrompt != nil)) {
                if let prompt = sheetPrompt { sheet(prompt) }
            }
            .onChange(of: store.visiblePrompt?.id, initial: true) {
                if case .dialog(_, _, let value)? = store.visiblePrompt?.kind { text = value }
                username = ""
                password = ""
            }
    }

    private var alertPrompt: BrowserPaneState.Prompt? {
        guard let prompt = store.visiblePrompt else { return nil }
        switch prompt.kind {
        case .dialog, .macOnly: return prompt
        case .select, .auth: return nil
        }
    }

    private var sheetPrompt: BrowserPaneState.Prompt? {
        guard let prompt = store.visiblePrompt else { return nil }
        switch prompt.kind {
        case .select, .auth: return prompt
        case .dialog, .macOnly: return nil
        }
    }

    private var alertTitle: LocalizedStringKey {
        "\(alertPrompt?.site ?? "") says"
    }

    private var alertMessage: String {
        switch alertPrompt?.kind {
        case .dialog(_, let message, _)?: return message
        case .macOnly(let file)?:
            return file
                ? String(localized: "This page wants you to choose a file. Answer it on the \(HostKind.current.name).")
                : String(localized: "This page asks for a passkey. Answer it on the \(HostKind.current.name).")
        default: return ""
        }
    }

    @ViewBuilder
    private var alertButtons: some View {
        if let prompt = alertPrompt {
            switch prompt.kind {
            case .dialog(let type, _, _):
                if type == "prompt" { TextField("", text: $text) }
                Button("OK") { store.answer(prompt, accept: true, value: type == "prompt" ? text : nil) }
                if type != "alert" { Button("Cancel", role: .cancel) { store.answer(prompt, accept: false) } }
            default:
                Button("OK", role: .cancel) { store.dismissLocally(prompt) }
            }
        }
    }

    @ViewBuilder
    private func sheet(_ prompt: BrowserPaneState.Prompt) -> some View {
        NavigationStack {
            switch prompt.kind {
            case .select(let options, let selected):
                List(options.indices, id: \.self) { index in
                    Button {
                        store.answer(prompt, accept: true, index: index)
                    } label: {
                        HStack {
                            Text(options[index].label)
                            Spacer()
                            if index == selected { Image(systemName: "checkmark") }
                        }
                    }
                    .disabled(options[index].disabled)
                }
                .navigationTitle("Choose an option")
                .navigationBarTitleDisplayMode(.inline)
                .toolbar { cancelButton(prompt) }
            case .auth(let realm):
                Form {
                    Section {
                        TextField("Username", text: $username)
                            .textInputAutocapitalization(.never)
                            .autocorrectionDisabled()
                        SecureField("Password", text: $password)
                    } header: {
                        Text("Sign in to \(prompt.site)")
                    } footer: {
                        Text(realm)
                    }
                }
                .navigationTitle("Sign in")
                .navigationBarTitleDisplayMode(.inline)
                .toolbar {
                    cancelButton(prompt)
                    ToolbarItem(placement: .confirmationAction) {
                        Button("Sign in") {
                            store.answer(prompt, accept: true, username: username, password: password)
                            password = ""
                        }
                    }
                }
            default:
                EmptyView()
            }
        }
        .interactiveDismissDisabled()
    }

    private func cancelButton(_ prompt: BrowserPaneState.Prompt) -> some ToolbarContent {
        ToolbarItem(placement: .cancellationAction) {
            Button("Cancel") { store.answer(prompt, accept: false) }
        }
    }
}

extension View {
    func browserPanePrompts(store: BrowserPaneStore) -> some View {
        modifier(BrowserPanePromptsModifier(store: store))
    }
}
