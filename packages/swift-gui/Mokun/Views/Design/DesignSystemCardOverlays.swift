import SwiftUI

/// What a design-system card offers in its context menu and to VoiceOver.
/// Only a system the user imported can change; the pack's systems and "None"
/// offer nothing, so their cards attach no menu at all.
enum DesignSystemCardAction: String, CaseIterable, Identifiable {
    case rename
    case remove

    var id: String { rawValue }

    static func offered(for system: DesignSystemEntry?) -> [DesignSystemCardAction] {
        system?.imported == true ? allCases : []
    }
}

/// The card's own steps for those actions. They sit on the card because the
/// card also lives in a popover, and a sheet or alert window takes key status
/// from the popover and closes it.
struct DesignSystemCardOverlay: View {
    let action: DesignSystemCardAction
    let title: String
    let shape: RoundedRectangle
    let onCancel: () -> Void
    let onRename: (String) -> Void
    let onRemove: () -> Void

    var body: some View {
        switch action {
        case .remove:
            DesignSystemRemoveConfirmation(title: title, shape: shape, onCancel: onCancel, onRemove: onRemove)
        case .rename:
            DesignSystemRenameField(title: title, shape: shape, onCancel: onCancel, onRename: onRename)
        }
    }
}

private struct DesignSystemOverlayPanel<Content: View>: View {
    let shape: RoundedRectangle
    @ViewBuilder let content: Content

    var body: some View {
        VStack(alignment: .leading, spacing: 8) { content }
            .multilineTextAlignment(.leading)
            .padding(12)
            .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .center)
            .background(shape.fill(MokunTheme.panelBackground.opacity(0.97)))
            .contentShape(shape)
            .accessibilityElement(children: .contain)
    }
}

private struct DesignSystemRemoveConfirmation: View {
    let title: String
    let shape: RoundedRectangle
    let onCancel: () -> Void
    let onRemove: () -> Void

    var body: some View {
        DesignSystemOverlayPanel(shape: shape) {
            Text("Remove “\(title)”?")
                .font(MokunType.chrome(MokunType.label, weight: .semibold))
                .foregroundStyle(MokunTheme.ink)
                .lineLimit(2)
            Text("Designs that already use it keep their copy.")
                .font(MokunType.chrome(MokunType.caption))
                .foregroundStyle(MokunTheme.inkSecondary)
                .lineLimit(3)
            ViewThatFits(in: .horizontal) {
                HStack(spacing: 6) { buttons }
                VStack(alignment: .leading, spacing: 6) { buttons }
            }
            .mokunActionRow()
            .padding(.top, 4)
        }
    }

    @ViewBuilder
    private var buttons: some View {
        Button("Cancel", role: .cancel, action: onCancel)
            .buttonStyle(MokunSecondaryButtonStyle())
        Button("Remove", role: .destructive, action: onRemove)
            .buttonStyle(MokunDangerButtonStyle())
            .accessibilityIdentifier(MokunDestructiveAction.designSystemRemove.rawValue)
    }
}

private struct DesignSystemRenameField: View {
    let title: String
    let shape: RoundedRectangle
    let onCancel: () -> Void
    let onRename: (String) -> Void

    @State private var text: String
    @FocusState private var isFocused: Bool

    init(title: String, shape: RoundedRectangle, onCancel: @escaping () -> Void, onRename: @escaping (String) -> Void) {
        self.title = title
        self.shape = shape
        self.onCancel = onCancel
        self.onRename = onRename
        _text = State(initialValue: title)
    }

    private var trimmed: String { text.trimmingCharacters(in: .whitespacesAndNewlines) }
    private var canRename: Bool { !trimmed.isEmpty && trimmed != title }

    var body: some View {
        DesignSystemOverlayPanel(shape: shape) {
            Text("Rename design system")
                .font(MokunType.chrome(MokunType.label, weight: .semibold))
                .foregroundStyle(MokunTheme.ink)
                .lineLimit(2)
            TextField("Name", text: $text)
                .mokunTextFieldChrome(height: MokunControlSize.compactIcon)
                .focused($isFocused)
                .onSubmit(commit)
                .onExitCommand(perform: onCancel)
                .accessibilityLabel("Name")
            ViewThatFits(in: .horizontal) {
                HStack(spacing: 6) { buttons }
                VStack(alignment: .leading, spacing: 6) { buttons }
            }
            .mokunActionRow()
            .padding(.top, 4)
        }
        .mokunFocusOnAppear { isFocused = true }
    }

    @ViewBuilder
    private var buttons: some View {
        Button("Cancel", role: .cancel, action: onCancel)
            .buttonStyle(MokunSecondaryButtonStyle())
        Button("Rename", action: commit)
            .buttonStyle(MokunPrimaryButtonStyle())
            .disabled(!canRename)
    }

    private func commit() {
        guard !trimmed.isEmpty else { return }
        if canRename { onRename(trimmed) } else { onCancel() }
    }
}
