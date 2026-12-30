import SwiftUI

// The pieces of the window-level palettes: ⌘K (`GlobalSearchPalette`) and Go to
// File (`WorkspaceQuickOpenHost`) wear the same card, field, rows, group header
// and footer. Tauri twin: `features/search/PaletteCard.tsx`.

/// The palette's container: a 640 pt card with the modal elevation and a soft border.
struct PaletteCard<Content: View>: View {
    @ViewBuilder var content: Content

    var body: some View {
        let shape = RoundedRectangle(cornerRadius: MokunRadius.emptyCard, style: .continuous)
        VStack(spacing: 0) { content }
            .frame(width: 640)
            .background(shape.fill(MokunTheme.panelBackground).mokunElevation(.modal))
            .clipShape(shape)
            .overlay(shape.stroke(MokunTheme.borderSoft.opacity(MokunOpacity.nearSolid), lineWidth: 1))
            .accessibilityAddTraits(.isModal)
    }
}

/// The field row: magnifier, the text field, a spinner while a search runs.
/// `onKey` sees every key press the field gets before the field itself does.
struct PaletteSearchField: View {
    let placeholder: LocalizedStringKey
    @Binding var text: String
    var isSearching = false
    let onKey: (KeyPress) -> KeyPress.Result
    let onSubmit: () -> Void
    let onExit: () -> Void
    @FocusState private var focused: Bool

    var body: some View {
        HStack(spacing: 10) {
            MokunSymbolImage(name: "magnifyingglass", pointSize: MokunIconSize.toolbar, weight: .semibold)
                .foregroundStyle(MokunTheme.inkMuted)
            TextField(placeholder, text: $text)
                .textFieldStyle(.plain)
                .font(MokunType.chrome(MokunType.heading))
                .focused($focused)
                .onKeyPress(phases: [.down, .repeat], action: onKey)
                .onSubmit(onSubmit)
                .onExitCommand(perform: onExit)
            if isSearching { MokunSpinner() }
        }
        .padding(.horizontal, 16)
        .frame(height: MokunControlSize.textField)
        .padding(.vertical, 10)
        .mokunFocusOnAppear { focused = true }
    }
}

/// The scrolling result list; `selectedId` keeps the highlighted row in view.
struct PaletteResults<Content: View>: View {
    var selectedId: AnyHashable?
    @ViewBuilder var content: Content

    var body: some View {
        ScrollViewReader { proxy in
            ScrollView {
                LazyVStack(alignment: .leading, spacing: 2) { content }
                    .padding(8)
            }
            .frame(maxHeight: 440)
            .onChange(of: selectedId) { _, id in
                if let id { proxy.scrollTo(id) }
            }
        }
    }
}

/// A group title over its rows; the first group sits closer to the field. `keycap` is the group's
/// jump shortcut, faint at the trailing edge.
struct PaletteGroupHeader: View {
    let title: String
    var isFirst = false
    var keycap: String?

    var body: some View {
        HStack {
            Text(title)
                .font(MokunType.chrome(MokunType.caption, weight: .semibold))
                .foregroundStyle(MokunTheme.inkMuted)
                .accessibilityAddTraits(.isHeader)
            Spacer(minLength: 0)
            if let keycap { PaletteKeycap(label: keycap).opacity(MokunOpacity.dimmed) }
        }
        .padding(.horizontal, 10)
        .padding(.top, isFirst ? 4 : 12)
        .padding(.bottom, 4)
    }
}

/// A small bordered key cap (↵, ⌘1, esc). Hidden from VoiceOver: the control it sits on says what it does.
struct PaletteKeycap: View {
    let label: String

    var body: some View {
        Text(label)
            .font(MokunType.chrome(MokunType.sectionLabel, weight: .medium))
            .foregroundStyle(MokunTheme.inkMuted)
            .padding(.horizontal, 6)
            .frame(minWidth: MokunIconSize.control, minHeight: MokunIconSize.control)
            .background(
                RoundedRectangle(cornerRadius: MokunRadius.segment, style: .continuous)
                    .stroke(MokunTheme.borderSoft.opacity(MokunOpacity.nearSolid), lineWidth: 1)
            )
            .accessibilityHidden(true)
    }
}

/// One result row: leading glyph, content, accent fill while highlighted.
struct PaletteRow<Leading: View, Content: View, Trailing: View>: View {
    let isSelected: Bool
    @ViewBuilder var leading: Leading
    @ViewBuilder var content: Content
    @ViewBuilder var trailing: Trailing

    var body: some View {
        HStack(spacing: 12) {
            leading
            content
            Spacer(minLength: 0)
            trailing
        }
        .padding(.horizontal, 10)
        .padding(.vertical, 6)
        .frame(minHeight: MokunControlSize.row + 8)
        .background(
            RoundedRectangle(cornerRadius: MokunRadius.control, style: .continuous)
                .fill(isSelected ? MokunTheme.accent.opacity(MokunOpacity.tint) : Color.clear)
        )
        .contentShape(Rectangle())
        .animation(MokunMotion.quick, value: isSelected)
        .accessibilityElement(children: .combine)
        .accessibilityAddTraits(isSelected ? [.isButton, .isSelected] : .isButton)
    }
}

/// A line of centered muted text: an error, an empty state, "No matching files".
struct PaletteMessage: View {
    let text: String

    var body: some View {
        Text(text)
            .font(MokunType.chrome(MokunType.bodySmall))
            .foregroundStyle(MokunTheme.inkMuted)
            .frame(maxWidth: .infinity)
            .padding(20)
    }
}

/// The key hints under the results; Esc closes at the trailing edge.
struct PaletteFooter: View {
    let hints: [Text]

    var body: some View {
        HStack(spacing: 16) {
            ForEach(Array(hints.enumerated()), id: \.offset) { $0.element }
            Spacer(minLength: 0)
            Text("Esc Close")
        }
        .font(MokunType.chrome(MokunType.caption))
        .foregroundStyle(MokunTheme.inkMuted)
        .padding(.horizontal, 16)
        .padding(.vertical, 8)
        .accessibilityHidden(true)
    }
}

extension View {
    /// Tells that the pointer moved over this row. A row that opens or scrolls in under a resting pointer
    /// does not count: Return belongs to the row the keyboard chose.
    func onPalettePointerMove(_ action: @escaping () -> Void) -> some View {
        modifier(PalettePointerMove(action: action))
    }
}

private struct PalettePointerMove: ViewModifier {
    let action: () -> Void
    @State private var resting: CGPoint?

    func body(content: Content) -> some View {
        content.onContinuousHover(coordinateSpace: .global) { phase in
            guard case .active = phase else { return resting = nil }
            let pointer = NSEvent.mouseLocation
            if let resting, resting != pointer { action() }
            resting = pointer
        }
    }
}
