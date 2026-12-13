import SwiftUI

/// Which chat is incognito. The runtime names it in the full `state` of the focused chat, so a
/// chat shown from the cache or another focus never reads as one.
enum IncognitoChatPolicy {
    static func isIncognito(_ state: CompanionState, sessionId: String) -> Bool {
        state.sessionId == sessionId && state.incognito == true
    }
}

/// Shown under the navigation bar while the open chat is incognito, so it never reads as an
/// ordinary one. Tapping it leaves: a chat that exists asks first (leaving deletes it), a draft just turns off.
struct IncognitoPill: View {
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            HStack(spacing: CompanionSpace.s4) {
                CompanionSymbolImage(name: CompanionSymbol.incognito, size: CompanionIconSize.tiny)
                    .accessibilityHidden(true)
                Text("Incognito · deleted when you leave")
                    .companionFont(CompanionTheme.chrome(CompanionType.badge, weight: .medium))
                    .lineLimit(1)
            }
            .foregroundStyle(CompanionTheme.accent)
            .padding(.horizontal, CompanionSpace.s10)
            .padding(.vertical, CompanionSpace.s4)
            // Solid under the tint: the transcript scrolls behind the pill like behind the header buttons.
            .background(
                RoundedRectangle(cornerRadius: CompanionRadius.tile, style: .continuous)
                    .fill(CompanionTheme.panelBackground)
                    .overlay(
                        RoundedRectangle(cornerRadius: CompanionRadius.tile, style: .continuous)
                            .fill(CompanionTheme.accent.opacity(CompanionOpacity.tint))
                    )
                    .companionElevation(.raised)
            )
            .overlay(
                RoundedRectangle(cornerRadius: CompanionRadius.tile, style: .continuous)
                    .stroke(CompanionTheme.accent.opacity(CompanionOpacity.faint), lineWidth: 1)
            )
        }
        .buttonStyle(.plain)
        .frame(maxWidth: .infinity)
        .padding(.vertical, CompanionSpace.s6)
        .accessibilityLabel("Incognito chat. Leave incognito")
    }
}

/// The incognito chat's chrome: the pill under the navigation bar while the chat (or the draft) is incognito.
struct IncognitoChatModifier: ViewModifier {
    let isActive: Bool
    let action: () -> Void

    func body(content: Content) -> some View {
        content.safeAreaInset(edge: .top, spacing: CompanionSpace.s0) {
            if isActive { IncognitoPill(action: action) }
        }
    }
}

extension View {
    func incognitoChat(isActive: Bool, action: @escaping () -> Void) -> some View {
        modifier(IncognitoChatModifier(isActive: isActive, action: action))
    }
}
