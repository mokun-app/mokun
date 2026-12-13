import SwiftUI

/// Names a new browser workflow recording before it starts.
struct BrowserWorkflowRecordSheet: View {
    let onStart: (String) -> Void
    @Environment(\.dismiss) private var dismiss
    @State private var name = ""

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            Text("Record a browser flow")
                .font(MokunType.chrome(MokunType.body, weight: .semibold))
            Text("Take the steps in the pane — your clicks and typing are recorded — then stop the recording to save.")
                .font(MokunType.chrome(MokunType.bodySmall))
                .foregroundStyle(MokunTheme.inkSecondary)
                .fixedSize(horizontal: false, vertical: true)
            TextField("Flow name", text: $name)
                .textFieldStyle(.plain)
                .font(MokunType.chrome(MokunType.body))
                .onSubmit(start)
            HStack {
                Spacer()
                Button("Cancel") { dismiss() }
                    .buttonStyle(MokunSecondaryButtonStyle())
                Button("Start recording", action: start)
                    .buttonStyle(MokunPrimaryButtonStyle())
                    .keyboardShortcut(.defaultAction)
                    .disabled(name.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
            }
            .mokunActionRow()
        }
        .padding(20)
        .frame(width: 380)
    }

    private func start() {
        let trimmed = name.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else { return }
        onStart(trimmed)
        dismiss()
    }
}
