import SwiftUI

/// What follows the card's "Save as flow" menu item: the saving spinner, the replace question, the saved line or
/// the error — nothing while idle or naming.
struct BrowserFlowOutcomeLine: View {
    let model: BrowserFlowSaveModel
    @Environment(\.chatFontSize) private var fontSize

    @ViewBuilder
    var body: some View {
        switch model.phase {
        case .idle, .naming:
            EmptyView()
        case .saving:
            MokunSpinner()
        case .askingReplace(let name):
            line {
                Text("A flow named “\(name)” already exists. Replace it?")
                    .foregroundStyle(MokunTheme.inkSecondary)
                Button("Replace") { Task { await model.confirmReplace() } }
                    .buttonStyle(.plain)
                    .foregroundStyle(MokunTheme.accent)
                Button("Cancel") { model.cancel() }
                    .buttonStyle(.plain)
                    .foregroundStyle(MokunTheme.inkMuted)
            }
        case .saved(let name, let steps):
            line {
                Text("\(Text("Flow “\(name)” saved")) · \(Text("\(steps) steps"))")
            }
        case .failed(let message):
            line {
                Text(message).foregroundStyle(MokunTheme.danger)
                Button("Try again") { model.beginNaming() }
                    .buttonStyle(.plain)
                    .foregroundStyle(MokunTheme.accent)
            }
        }
    }

    private func line<Content: View>(@ViewBuilder _ content: () -> Content) -> some View {
        HStack(spacing: 8, content: content)
            .font(MokunType.chatCaption(fontSize, weight: .medium))
    }
}

extension View {
    /// The name prompt of the card's "Save as flow".
    func browserFlowNameSheet(_ model: BrowserFlowSaveModel) -> some View {
        mokunSheet(isPresented: Binding(get: { model.isNaming }, set: { if !$0 { model.cancel() } })) {
            BrowserFlowNameSheet { name in Task { await model.save(name: name) } }
        }
    }
}

/// Names the flow before it is saved.
struct BrowserFlowNameSheet: View {
    let onSave: (String) -> Void
    @Environment(\.dismiss) private var dismiss
    @State private var name = ""

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            Text("Save as flow")
                .font(MokunType.chrome(MokunType.body, weight: .semibold))
            Text("Replays these steps later without a model. Typed text is never stored.")
                .font(MokunType.chrome(MokunType.bodySmall))
                .foregroundStyle(MokunTheme.inkSecondary)
                .fixedSize(horizontal: false, vertical: true)
            TextField("Flow name", text: $name)
                .textFieldStyle(.plain)
                .font(MokunType.chrome(MokunType.body))
                .onSubmit(save)
            HStack {
                Spacer()
                Button("Cancel") { dismiss() }
                    .buttonStyle(MokunSecondaryButtonStyle())
                Button("Save", action: save)
                    .buttonStyle(MokunPrimaryButtonStyle())
                    .keyboardShortcut(.defaultAction)
                    .disabled(name.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
            }
            .mokunActionRow()
        }
        .padding(20)
        .frame(width: 380)
    }

    private func save() {
        let trimmed = name.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else { return }
        onSave(trimmed)
        dismiss()
    }
}
