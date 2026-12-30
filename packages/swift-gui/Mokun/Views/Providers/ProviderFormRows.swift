// Views/Providers/ProviderFormRows.swift
// The rows of the Connection form: a label column and its control, a note and a field error beneath. A field
// commits on Return and on focus loss; an invalid value shows its error and is not saved.

import SwiftUI

private struct ProvidersNarrowKey: EnvironmentKey {
    static let defaultValue = false
}

private struct ProviderDetailFocusKey: EnvironmentKey {
    static let defaultValue = 0
}

private struct ProviderOpenFieldKey: EnvironmentKey {
    static let defaultValue: ProviderOpenField? = nil
}

extension EnvironmentValues {
    /// The pane is too narrow for a label column: labels sit above their fields.
    var providersNarrow: Bool {
        get { self[ProvidersNarrowKey.self] }
        set { self[ProvidersNarrowKey.self] = newValue }
    }

    /// Bumped when the list hands the keyboard to the detail (Return, →): the first field takes it.
    var providerDetailFocusTick: Int {
        get { self[ProviderDetailFocusKey.self] }
        set { self[ProviderDetailFocusKey.self] = newValue }
    }

    var providerOpenField: ProviderOpenField? {
        get { self[ProviderOpenFieldKey.self] }
        set { self[ProviderOpenFieldKey.self] = newValue }
    }
}

struct ProviderFormRow<Control: View>: View {
    let label: String
    var note: String?
    var error: String?
    @ViewBuilder let control: () -> Control

    @Environment(\.providersNarrow) private var narrow

    var body: some View {
        let layout = narrow ? AnyLayout(VStackLayout(alignment: .leading, spacing: 6)) : AnyLayout(HStackLayout(alignment: .firstTextBaseline, spacing: 16))
        layout {
            Text(label)
                .font(MokunType.chrome(MokunType.body, weight: .medium))
                .foregroundStyle(MokunTheme.ink)
                .frame(width: narrow ? nil : ProviderFormMetrics.labelWidth, alignment: .leading)
            VStack(alignment: .leading, spacing: 6) {
                control()
                if let note {
                    Text(note)
                        .font(MokunType.chrome(MokunType.bodySmall))
                        .foregroundStyle(MokunTheme.inkSecondary)
                        .fixedSize(horizontal: false, vertical: true)
                }
                if let error {
                    Label(error, systemImage: "exclamationmark.triangle.fill")
                        .font(MokunType.chrome(MokunType.bodySmall))
                        .foregroundStyle(MokunTheme.danger)
                        .fixedSize(horizontal: false, vertical: true)
                        .accessibilityAddTraits(.updatesFrequently)
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
        }
        .accessibilityElement(children: .contain)
    }
}

enum ProviderFormMetrics {
    static let labelWidth: CGFloat = 132
}

/// A plain or monospaced text field of the form.
struct ProviderTextRow: View {
    let label: String
    var placeholder = ""
    var isMono = true
    let stored: String
    var note: String?
    var error: String?
    var takesDetailFocus = false
    let onCommit: (String) -> Void

    @State private var draft = ""
    @FocusState private var focused: Bool
    @Environment(\.providerDetailFocusTick) private var focusTick
    @Environment(\.providerOpenField) private var openField

    var body: some View {
        ProviderFormRow(label: label, note: note, error: error) {
            TextField(placeholder, text: $draft)
                .mokunTextFieldChrome(monospaced: isMono)
                .focused($focused)
                .onSubmit(commit)
                .accessibilityLabel(label)
        }
        .onAppear { draft = stored }
        .onChange(of: stored) { _, value in if !focused { draft = value } }
        .onChange(of: draft) { _, text in if focused { openField?.note { onCommit(text) } } }
        .onChange(of: focused) { _, isFocused in if !isFocused { commit() } }
        .onChange(of: focusTick) { _, _ in if takesDetailFocus { focused = true } }
    }

    private func commit() {
        openField?.close()
        onCommit(draft)
    }
}

/// The key row: a saved key reads as such with "Replace…"; no key (or a replacement) is a secure field.
struct ProviderKeyRow: View {
    let label: String
    var placeholder = "…"
    let isStored: Bool
    let credential: ConnectedProviderRow.Credential
    var keyPage: URL?
    var note: String?
    var error: String?
    var takesDetailFocus = false
    /// True when the key was accepted for saving; an invalid one keeps what was typed beside its error.
    let onCommit: (String) -> Bool

    @State private var draft = ""
    @State private var isReplacing = false
    @FocusState private var focused: Bool
    @Environment(\.providerDetailFocusTick) private var focusTick
    @Environment(\.providerOpenField) private var openField

    private var showsField: Bool { !isStored || isReplacing }

    var body: some View {
        ProviderFormRow(label: label, note: note, error: error) {
            if showsField { field } else { saved }
        }
        .onChange(of: isStored) { _, stored in
            if stored { isReplacing = false; draft = "" }
        }
        .onChange(of: focusTick) { _, _ in if takesDetailFocus, showsField { focused = true } }
    }

    private var field: some View {
        HStack(spacing: 10) {
            SecureField(placeholder, text: $draft)
                .mokunTextFieldChrome(monospaced: true)
                .focused($focused)
                .mokunFocusOnAppear(isReplacing) { focused = true }
                .onSubmit(commit)
                .onExitCommand(perform: cancel)
                .accessibilityLabel(label)
            if let keyPage, !isStored {
                Link(destination: keyPage) {
                    Label("Get API key", systemImage: "arrow.up.right")
                        .labelStyle(.titleAndIcon)
                        .font(MokunType.chrome(MokunType.label, weight: .medium))
                        .foregroundStyle(MokunTheme.accent)
                }
                .fixedSize()
            }
        }
        .onChange(of: draft) { _, text in if focused, !text.isEmpty { openField?.note { take(text) } } }
        .onChange(of: focused) { _, isFocused in if !isFocused { commit() } }
    }

    private var saved: some View {
        HStack(spacing: 10) {
            if credential == .rejected {
                MokunStatusDot(kind: .failed, tint: MokunTheme.danger)
                Text("Saved key was rejected").foregroundStyle(MokunTheme.danger)
            } else {
                Text("Saved in Keychain").foregroundStyle(MokunTheme.inkSecondary)
            }
            Spacer(minLength: 8)
            Button(credential == .rejected ? String(localized: "Replace key…") : String(localized: "Replace…")) {
                isReplacing = true
            }
            .buttonStyle(MokunSecondaryButtonStyle(size: .compact))
        }
        .font(MokunType.chrome(MokunType.body))
        .frame(minHeight: MokunControlSize.compactIcon)
    }

    private func commit() {
        openField?.close()
        take(draft)
    }

    private func take(_ typed: String) {
        let text = typed.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !text.isEmpty, onCommit(text) else { return }
        draft = ""
        isReplacing = false
    }

    private func cancel() {
        openField?.close()
        draft = ""
        isReplacing = false
    }
}
