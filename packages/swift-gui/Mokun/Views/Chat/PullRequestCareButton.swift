import SwiftUI

/// "Look after it" in the git strip, and the box it opens: what the chat does for its pull request.
struct PullRequestCareButton: View {
    let number: Int
    /// Nil while the chat looks after none.
    let care: PullRequestCare?
    let isBusy: Bool
    let height: CGFloat
    let onChange: (PullRequestCareOptions?) -> Void

    @State private var isPresented = false

    var body: some View {
        let shape = RoundedRectangle(cornerRadius: MokunRadius.row, style: .continuous)
        Button { isPresented.toggle() } label: {
            HStack(spacing: 6) {
                if isBusy {
                    MokunSpinner(size: .mini)
                } else if let care {
                    Circle()
                        .fill(GitStripPolicy.careProblem(care) == nil ? MokunTheme.accent : MokunTheme.warning)
                        .frame(width: 6, height: 6)
                        .accessibilityHidden(true)
                }
                Text(care == nil ? String(localized: "Look after it") : String(localized: "Looking after it"))
                    .font(MokunType.chrome(MokunType.caption, weight: .semibold))
                    .foregroundStyle(MokunTheme.ink)
                    .lineLimit(1)
            }
            .padding(.horizontal, 10)
            .frame(height: height)
            .overlay(shape.stroke(MokunTheme.borderSoft.opacity(MokunOpacity.nearSolid), lineWidth: 1))
            .contentShape(shape)
        }
        .buttonStyle(.mokunFocusablePlain(cornerRadius: MokunRadius.row))
        .help(care.flatMap(GitStripPolicy.careProblem) ?? "")
        .accessibilityHint(care.flatMap(GitStripPolicy.careProblem) ?? "")
        .popover(isPresented: $isPresented, arrowEdge: .top) {
            PullRequestCareBox(number: number, care: care, onChange: onChange) { isPresented = false }
        }
    }
}

struct PullRequestCareBox: View {
    let number: Int
    let care: PullRequestCare?
    let onChange: (PullRequestCareOptions?) -> Void
    let onClose: () -> Void

    /// What the switches show; a care that is on takes each change at once.
    @State private var options: PullRequestCareOptions

    init(
        number: Int, care: PullRequestCare?,
        onChange: @escaping (PullRequestCareOptions?) -> Void, onClose: @escaping () -> Void
    ) {
        self.number = number
        self.care = care
        self.onChange = onChange
        self.onClose = onClose
        _options = State(initialValue: care?.options ?? PullRequestCareOptions())
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            VStack(alignment: .leading, spacing: 4) {
                Text("Look after #\(number)")
                    .font(MokunType.chrome(MokunType.body, weight: .semibold))
                    .foregroundStyle(MokunTheme.ink)
                    .accessibilityAddTraits(.isHeader)
                Text(care.flatMap(GitStripPolicy.careProblem) ?? String(localized: "Looks at GitHub every few minutes, commits what it changes and posts no comments there by itself. Ends when the pull request is merged or closed, and pauses while Mokun is not running."))
                    .font(MokunType.chrome(MokunType.caption))
                    .foregroundStyle(MokunTheme.inkSecondary)
                    .fixedSize(horizontal: false, vertical: true)
            }
            VStack(spacing: 4) {
                Toggle("Fix failing checks", isOn: $options.fixChecks)
                Toggle("Work on review comments", isOn: $options.answerComments)
                Toggle("Push without asking", isOn: $options.pushWithoutAsking)
            }
            .toggleStyle(.mokunRow)
            .controlSize(.small)
            actions
        }
        .padding(16)
        .frame(width: 320)
        .onChange(of: options) { _, changed in
            if let care, care.options != changed { onChange(changed) }
        }
        // "Always for this PR" in a question changes the switch while the box is open.
        .onChange(of: care?.options) { _, current in
            if let current { options = current }
        }
    }

    @ViewBuilder
    private var actions: some View {
        HStack(spacing: 8) {
            Spacer(minLength: 0)
            if care == nil {
                Button("Cancel", action: onClose)
                    .buttonStyle(MokunSecondaryButtonStyle(size: .compact))
                Button("Start") {
                    onChange(options)
                    onClose()
                }
                .buttonStyle(MokunPrimaryButtonStyle(size: .compact))
            } else {
                Button("Stop looking after it") {
                    onChange(nil)
                    onClose()
                }
                .buttonStyle(MokunSecondaryButtonStyle(size: .compact))
            }
        }
    }
}
