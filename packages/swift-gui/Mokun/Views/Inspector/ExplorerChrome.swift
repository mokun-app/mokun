import SwiftUI

/// "Go to file" field under the explorer toolbar. Down-arrow hands focus to the results.
struct ExplorerSearchField: View {
    @Binding var filter: String
    let prompt: LocalizedStringKey
    let isSearching: Bool
    let focus: FocusState<Bool>.Binding
    let onSubmit: () -> Void
    /// True when the key was used (results exist to move into).
    let onDownArrow: () -> Bool

    var body: some View {
        HStack(spacing: 8) {
            Image(systemName: "magnifyingglass")
                .font(MokunType.glyph(MokunIconSize.inline, weight: .semibold))
                .foregroundStyle(MokunTheme.inkMuted)
                .accessibilityHidden(true)
            TextField(prompt, text: $filter)
                .textFieldStyle(.plain)
                .font(MokunType.chrome(MokunType.caption, weight: .medium))
                .focused(focus)
                .onSubmit(onSubmit)
                .onKeyPress(.downArrow) { onDownArrow() ? .handled : .ignored }
                .onExitCommand { filter = "" }
            if isSearching {
                MokunSpinner(size: .mini)
            } else if !filter.isEmpty {
                Button { filter = "" } label: {
                    Image(systemName: "xmark.circle.fill").foregroundStyle(MokunTheme.inkMuted)
                        .accessibilityHidden(true)
                }
                .buttonStyle(.plain)
                .help("Clear filter")
                .accessibilityLabel("Clear filter")
            }
        }
        .padding(.horizontal, 10)
        .frame(height: 32)
        .background(
            MokunTheme.panelMuted.opacity(MokunOpacity.dimmed),
            in: RoundedRectangle(cornerRadius: MokunRadius.textField, style: .continuous)
        )
        .overlay(
            RoundedRectangle(cornerRadius: MokunRadius.textField, style: .continuous)
                .stroke(focus.wrappedValue ? MokunTheme.accentFill.opacity(MokunOpacity.dimmed) : MokunTheme.borderSoft.opacity(MokunOpacity.strong), lineWidth: 1)
        )
        .padding(.horizontal, 12)
        .padding(.bottom, 10)
    }
}

/// The explorer's operation-failure strip.
struct ExplorerErrorStrip: View {
    let message: String
    let onDismiss: () -> Void

    var body: some View {
        HStack(spacing: 8) {
            Image(systemName: "exclamationmark.triangle.fill").foregroundStyle(MokunTheme.danger)
                .accessibilityHidden(true)
            Text(message)
                .font(MokunType.chrome(MokunType.caption, weight: .medium))
                .foregroundStyle(MokunTheme.ink)
                .lineLimit(3)
            Spacer(minLength: 4)
            ExplorerDismissButton(help: String(localized: "Dismiss error"), action: onDismiss)
        }
        .padding(.horizontal, 12)
        .padding(.vertical, 6)
        .background(MokunTheme.danger.opacity(MokunOpacity.hoverFill))
    }
}

extension View {
    /// "Delete “x”?" for `candidate`; confirming hands the node to `onConfirm`.
    func explorerDeleteConfirmation(
        _ candidate: Binding<WorkspaceFileNode?>,
        onConfirm: @escaping (WorkspaceFileNode) -> Void
    ) -> some View {
        mokunAlert(
            LocalizedStringResource("Delete “\(candidate.wrappedValue?.name ?? "")”?"), action: .explorerDelete,
            isPresented: Binding(
                get: { candidate.wrappedValue != nil },
                set: { if !$0 { candidate.wrappedValue = nil } }
            ),
            presenting: candidate.wrappedValue
        ) { node in
            Button("Delete", role: .destructive) {
                candidate.wrappedValue = nil
                onConfirm(node)
            }
            Button("Cancel", role: .cancel) { candidate.wrappedValue = nil }
        } message: { node in
            Text(node.isDirectory
                ? String(localized: "The folder and everything in it will be removed. You can undo this right after, or later with Restore checkpoint.")
                : String(localized: "You can undo this right after, or later with Restore checkpoint."))
        }
    }
}
