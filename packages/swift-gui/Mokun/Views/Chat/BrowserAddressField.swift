import SwiftUI

extension View {
    /// The look of a header field (the browser pane's address, the Design bar's page): height, radius, fill and border.
    func mokunHeaderFieldChrome(isFocused: Bool = false) -> some View {
        let shape = RoundedRectangle(cornerRadius: MokunRadius.textField, style: .continuous)
        return padding(.horizontal, 10)
            .frame(height: MokunControlSize.toolbarButton)
            .background(shape.fill(MokunTheme.panelMuted.opacity(MokunOpacity.dimmed)))
            .overlay(shape.stroke(isFocused ? MokunTheme.accentFill.opacity(MokunOpacity.dimmed) : MokunTheme.borderSoft.opacity(MokunOpacity.strong), lineWidth: 1))
    }
}

/// The pane's address field with suggestions that follow the typing; ↑ ↓ move
/// through them, Return opens the highlighted one, Esc closes the list.
struct BrowserAddressField: View {
    @Binding var text: String
    var focused: FocusState<Bool>.Binding
    let tools: BrowserPageToolsStore
    let sessionId: String?
    /// The launchpad server the page is on ("web :5173"); shown in front of the path while the field is not edited.
    var badge: String?
    let onSubmit: (String) -> Void

    var body: some View {
        let showsBadge = badge != nil && !focused.wrappedValue && !text.isEmpty
        TextField("Search or enter address", text: $text)
            .opacity(showsBadge ? 0 : 1)
            .overlay(alignment: .leading) {
                if showsBadge, let badge { badgeLabel(badge) }
            }
            .textFieldStyle(.plain)
            .font(MokunType.mono(MokunType.monoCaption))
            .foregroundStyle(MokunTheme.ink)
            .lineLimit(1)
            .focused(focused)
            .onSubmit(submit)
            .onChange(of: text) { _, value in
                if focused.wrappedValue { tools.suggest(value, sessionId: sessionId) }
            }
            .onChange(of: focused.wrappedValue) { _, isFocused in
                if !isFocused { tools.clearSuggestions() }
            }
            .onKeyPress(.downArrow) { move(1) }
            .onKeyPress(.upArrow) { move(-1) }
            .onKeyPress(.escape) {
                guard !tools.suggestions.isEmpty else { return .ignored }
                tools.clearSuggestions()
                return .handled
            }
            .mokunHeaderFieldChrome(isFocused: focused.wrappedValue)
            .frame(maxWidth: .infinity)
            .layoutPriority(1)
            .overlay(alignment: .topLeading) {
                if !tools.suggestions.isEmpty, focused.wrappedValue { list.offset(y: MokunControlSize.toolbarButton + 4) }
            }
            .zIndex(2)
    }

    private func badgeLabel(_ badge: String) -> some View {
        let shape = RoundedRectangle(cornerRadius: MokunRadius.badge, style: .continuous)
        return HStack(spacing: 8) {
            HStack(spacing: 6) {
                Circle().fill(MokunTheme.success).frame(width: 6, height: 6)
                Text(verbatim: badge)
                    .font(MokunType.chrome(MokunType.badge, weight: .semibold))
            }
            .foregroundStyle(MokunTheme.success)
            .padding(.horizontal, 6)
            .padding(.vertical, 2)
            .background(shape.fill(MokunTheme.success.opacity(MokunOpacity.tint)))
            Text(verbatim: BrowserServerBadge.displayPath(of: text))
                .font(MokunType.mono(MokunType.monoCaption))
                .foregroundStyle(MokunTheme.ink)
                .lineLimit(1)
        }
        .allowsHitTesting(false)
        .accessibilityElement(children: .combine)
        .accessibilityLabel(Text("Server \(badge), \(text)"))
    }

    private func move(_ step: Int) -> KeyPress.Result {
        guard !tools.suggestions.isEmpty else { return .ignored }
        tools.moveSuggestion(by: step)
        return .handled
    }

    private func submit() {
        let index = tools.suggestionIndex
        let chosen = tools.suggestions.indices.contains(index) ? tools.suggestions[index].url : text
        tools.clearSuggestions()
        onSubmit(chosen)
    }

    private var list: some View {
        let shape = RoundedRectangle(cornerRadius: MokunRadius.card, style: .continuous)
        return VStack(alignment: .leading, spacing: 0) {
            ForEach(Array(tools.suggestions.enumerated()), id: \.element.id) { index, suggestion in
                Button {
                    tools.clearSuggestions()
                    onSubmit(suggestion.url)
                } label: {
                    VStack(alignment: .leading, spacing: 1) {
                        if !suggestion.title.isEmpty {
                            Text(suggestion.title)
                                .font(MokunType.chrome(MokunType.bodySmall, weight: .medium))
                                .foregroundStyle(MokunTheme.ink)
                        }
                        Text(suggestion.url)
                            .font(MokunType.mono(MokunType.monoCaption))
                            .foregroundStyle(MokunTheme.inkMuted)
                    }
                    .lineLimit(1)
                    .padding(.horizontal, 10)
                    .padding(.vertical, 4)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .background(index == tools.suggestionIndex ? MokunTheme.accent.opacity(MokunOpacity.tint) : Color.clear)
                    .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
            }
        }
        .padding(.vertical, 4)
        .background(shape.fill(MokunTheme.panelBackground))
        .overlay(shape.stroke(MokunTheme.borderSoft, lineWidth: 1))
        .shadow(color: MokunTheme.shadowInk.opacity(MokunOpacity.tint), radius: 12, y: 4)
        .accessibilityElement(children: .contain)
        .accessibilityLabel(Text("Address suggestions"))
    }
}
