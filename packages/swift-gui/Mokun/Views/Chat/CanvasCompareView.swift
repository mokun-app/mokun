import SwiftUI

/// The Canvas panel of "Compare with the running app": the address field with the addresses used
/// before, then — as the runtime answered — a progress line, the question about a host that is not
/// this computer, the failure, or the mockup and the running app side by side with the differences
/// in plain words. The state lives in `CanvasCompareModel`; this only draws it.
struct CanvasCompareView: View {
    @Bindable var model: CanvasCompareModel
    /// Sends the request; the host is the one the user just confirmed.
    let onCompare: (_ confirmedHost: String?) -> Void
    let onClose: () -> Void

    @FocusState private var addressFocused: Bool

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 12) {
                HStack {
                    Text(MokunAction.designCompareWithApp.label)
                        .font(MokunType.chrome(MokunType.sectionTitle, weight: .semibold))
                        .foregroundStyle(MokunTheme.ink)
                    Spacer()
                    Button("Back to the page", action: onClose)
                        .buttonStyle(MokunSecondaryButtonStyle(size: .compact))
                }
                form
                recents
                statusView
            }
            .padding(.horizontal, 16)
            .padding(.vertical, 14)
            .frame(maxWidth: .infinity, alignment: .leading)
        }
        .mokunFocusOnAppear { addressFocused = true }
    }

    private var isRunning: Bool { model.status == .running }

    private var form: some View {
        HStack(spacing: 8) {
            TextField("http://localhost:5173/pricing", text: $model.address)
                .focused($addressFocused)
                .mokunTextFieldChrome(monospaced: true)
                .onSubmit { if !isRunning { onCompare(nil) } }
                .accessibilityLabel("Address of the running route")
            Button("Compare") { onCompare(nil) }
                .buttonStyle(MokunPrimaryButtonStyle())
                .disabled(isRunning || model.address.trimmingCharacters(in: .whitespaces).isEmpty)
        }
    }

    @ViewBuilder
    private var recents: some View {
        if !model.remembered.isEmpty {
            HStack(spacing: 6) {
                ForEach(model.remembered, id: \.self) { entry in
                    Button(entry) { model.address = entry }
                        .buttonStyle(MokunSecondaryButtonStyle(size: .mini))
                        .lineLimit(1)
                }
            }
            .accessibilityElement(children: .contain)
            .accessibilityLabel("Recent addresses")
        }
    }

    @ViewBuilder
    private var statusView: some View {
        switch model.status {
        case .idle:
            EmptyView()
        case .running:
            HStack(spacing: 8) {
                MokunSpinner()
                Text("Comparing…").foregroundStyle(MokunTheme.inkSecondary)
            }
        case .confirm(let host):
            confirmation(host)
        case .failed(let message):
            Text(message)
                .font(MokunType.chrome(MokunType.caption))
                .foregroundStyle(MokunTheme.danger)
                .fixedSize(horizontal: false, vertical: true)
        case .done(let compared):
            CanvasCompareResultView(compared: compared, sides: .mockupApp)
        }
    }

    private func confirmation(_ host: String) -> some View {
        let shape = RoundedRectangle(cornerRadius: MokunRadius.panel, style: .continuous)
        return VStack(alignment: .leading, spacing: 8) {
            Text("Open \(host)?")
                .font(MokunType.chrome(MokunType.body, weight: .semibold))
                .foregroundStyle(MokunTheme.ink)
            Text("\(host) is not on this computer. Mokun opens it in a hidden browser to take a picture and measure its styles.")
                .foregroundStyle(MokunTheme.inkSecondary)
                .fixedSize(horizontal: false, vertical: true)
            HStack(spacing: 8) {
                Button("Open and compare") { onCompare(host) }
                    .buttonStyle(MokunPrimaryButtonStyle())
                Button("Cancel") { model.cancelConfirmation() }
                    .buttonStyle(MokunSecondaryButtonStyle())
            }
            .mokunActionRow()
        }
        .padding(12)
        .overlay(shape.stroke(MokunTheme.borderSoft.opacity(MokunOpacity.strong), lineWidth: 1))
    }
}
