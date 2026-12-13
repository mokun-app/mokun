import SwiftUI

/// Talk mode's controls at the bottom of the screen: mute, type instead, and the accent "End", with the
/// disclosure that the voice is synthetic under them.
struct TalkDock: View {
    @ObservedObject var talk: TalkModeController
    let onTypeInstead: () -> Void
    @ScaledMetric(relativeTo: .body) private var roundSide: CGFloat = 52

    var body: some View {
        VStack(spacing: CompanionSpace.s14) {
            HStack(spacing: CompanionSpace.s14) {
                roundButton(
                    symbol: talk.isMuted ? "mic.slash" : "mic",
                    label: talk.isMuted ? String(localized: "Unmute microphone") : String(localized: "Mute microphone"),
                    isActive: talk.isMuted
                ) {
                    Haptics.tap()
                    talk.toggleMute()
                }
                roundButton(symbol: "keyboard", label: String(localized: "Type instead"), isActive: false) {
                    Haptics.tap()
                    onTypeInstead()
                }
                endButton
            }
            Text("Synthetic voice")
                .companionFont(CompanionTheme.chrome(CompanionType.sectionLabel))
                .foregroundStyle(CompanionTheme.inkMuted)
        }
        .frame(maxWidth: .infinity)
        .padding(.horizontal, CompanionSpace.s20)
        .padding(.bottom, CompanionSpace.s8)
    }

    private var endButton: some View {
        Button {
            Haptics.stop()
            talk.stop()
        } label: {
            Text("End")
                .companionFont(CompanionTheme.chrome(CompanionType.body, weight: .semibold))
                .foregroundStyle(CompanionTheme.onAccent)
                .padding(.horizontal, CompanionSpace.s28)
                .frame(height: roundSide)
                .background { CompanionAccentFill(shape: Capsule(style: .continuous)) }
        }
        .buttonStyle(.plain)
        .hitTarget()
    }

    private func roundButton(symbol: String, label: String, isActive: Bool, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            Image(systemName: symbol)
                .companionFont(CompanionTheme.chrome(CompanionType.heading, weight: .medium))
                .foregroundStyle(isActive ? CompanionTheme.onAccent : CompanionTheme.ink)
                .contentTransition(.symbolEffect(.replace))
                .frame(width: roundSide, height: roundSide)
                .background {
                    if isActive {
                        CompanionAccentFill(shape: Circle())
                    } else {
                        Circle().fill(CompanionTheme.panelMuted)
                    }
                }
        }
        .buttonStyle(.plain)
        .hitTarget()
        .accessibilityLabel(label)
    }
}
