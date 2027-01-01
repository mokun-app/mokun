import SwiftUI

// The app's only switch, checkbox and spinner. Stock `.toggleStyle(.switch|.checkbox)` and a raw
// `ProgressView()` are fenced by `swift-client-boundary.inventory.test.ts`; the Tauri client draws
// the same geometry (`ui/primitives/Switch.tsx`, `.cx-spinner`).

/// The switch. `.row` puts the label left and the switch right (settings rows, dialog
/// acknowledgements); `.switchOnly` draws just the switch for a toggle whose label lives elsewhere.
/// `.controlSize(.small | .mini)` selects the compact 44x20 track, otherwise 54x24.
struct MokunToggleStyle: ToggleStyle {
    enum Layout {
        case row
        case switchOnly
    }

    var layout: Layout = .row

    @Environment(\.controlSize) private var controlSize
    @Environment(\.isEnabled) private var isEnabled

    func makeBody(configuration: Configuration) -> some View {
        let track = MokunSwitchTrack(isOn: configuration.isOn, compact: controlSize == .small || controlSize == .mini)
        Group {
            switch layout {
            case .switchOnly:
                track
            case .row:
                HStack(spacing: 16) {
                    configuration.label
                        .font(MokunType.chrome(MokunType.body, weight: .medium))
                        .foregroundStyle(MokunTheme.ink)
                    Spacer(minLength: 16)
                    track
                }
                .frame(minHeight: MokunControlSize.row)
            }
        }
        .contentShape(Rectangle())
        .accessibilityElement(children: layout == .row ? .combine : .ignore)
        .mokunTapAction(isEnabled: isEnabled) { configuration.isOn.toggle() }
        .accessibilityValue(configuration.isOn ? Text("On") : Text("Off"))
    }
}

extension ToggleStyle where Self == MokunToggleStyle {
    static var mokunRow: MokunToggleStyle { MokunToggleStyle(layout: .row) }
    static var mokunSwitch: MokunToggleStyle { MokunToggleStyle(layout: .switchOnly) }
}

private struct MokunSwitchTrack: View {
    let isOn: Bool
    let compact: Bool
    @Environment(\.isEnabled) private var isEnabled

    var body: some View {
        let width: CGFloat = compact ? 44 : 54
        let height: CGFloat = compact ? 20 : 24
        let knobWidth: CGFloat = compact ? 26 : 32
        let inset: CGFloat = 2
        ZStack(alignment: isOn ? .trailing : .leading) {
            Capsule().fill(isOn ? MokunTheme.accentFill : MokunTheme.ink.opacity(MokunOpacity.tint))
            Capsule()
                .fill(Color.white)
                .shadow(color: MokunTheme.shadowInk.opacity(MokunOpacity.tintStrong), radius: 1, y: 0.5)
                .frame(width: knobWidth, height: height - 2 * inset)
                .padding(inset)
        }
        .frame(width: width, height: height)
        .opacity(isEnabled ? 1 : MokunOpacity.dimmed)
        .animation(MokunMotion.quick, value: isOn)
    }
}

/// The checkbox: a 16 pt rounded square, accent when on, a dash when only part of it is, label trailing.
struct MokunCheckboxStyle: ToggleStyle {
    @Environment(\.isEnabled) private var isEnabled

    func makeBody(configuration: Configuration) -> some View {
        let box = RoundedRectangle(cornerRadius: MokunRadius.badge, style: .continuous)
        let isFilled = configuration.isOn || configuration.isMixed
        HStack(spacing: 8) {
            box
                .fill(isFilled ? MokunTheme.accentFill : Color.clear)
                .overlay(box.stroke(isFilled ? Color.clear : MokunTheme.border, lineWidth: 1))
                .overlay {
                    if isFilled {
                        Image(systemName: configuration.isMixed ? "minus" : "checkmark")
                            .font(MokunType.glyph(MokunIconSize.chevron, weight: .bold))
                            .foregroundStyle(MokunTheme.onAccent)
                            .accessibilityHidden(true)
                    }
                }
                .frame(width: 16, height: 16)
                .accessibilityHidden(true)
            configuration.label
        }
        .opacity(isEnabled ? 1 : MokunOpacity.dimmed)
        .contentShape(Rectangle())
        .accessibilityElement(children: .combine)
        .mokunTapAction(isEnabled: isEnabled) { configuration.isOn.toggle() }
        .accessibilityValue(configuration.isMixed ? Text("Partly") : configuration.isOn ? Text("On") : Text("Off"))
    }
}

extension ToggleStyle where Self == MokunCheckboxStyle {
    static var mokunCheckbox: MokunCheckboxStyle { MokunCheckboxStyle() }
}

/// The indeterminate spinner: `.small` (16 pt) beside a label or in a loading panel, `.mini` (10 pt)
/// inside a row or chip. A determinate bar stays `ProgressView(value:)`.
struct MokunSpinner: View {
    enum Size {
        case small
        case mini
    }

    var size: Size = .small
    var tint: Color?

    var body: some View {
        ProgressView()
            .controlSize(size == .small ? .small : .mini)
            .tint(tint)
    }
}

/// A status dot. `.ripple` (attention: waiting for you) pulses with an expanding halo; `.breathing` (a quiet
/// run in progress) eases the dot itself between a softer and a fuller state. Both stay still under Reduce Motion.
struct MokunPulseDot: View {
    enum Style: Equatable {
        case ripple
        case breathing
    }

    /// One end of the breath, for a frame that must not move (snapshots).
    enum Breath: Equatable {
        case softest
        case fullest
    }

    var tint: Color
    var pulsing = true
    var size: CGFloat = 8
    var style: Style = .ripple
    /// Holds a `.breathing` dot at one end of its cycle instead of animating it.
    var holding: Breath?

    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @Environment(\.mokunBreathHold) private var environmentHold
    @State private var expanded = false

    private var held: Breath? { holding ?? environmentHold }
    private var animates: Bool { Self.animates(pulsing: pulsing, reduceMotion: reduceMotion, holding: held) }

    /// Whether the dot moves: not when it is still by choice, under Reduce Motion, or held at one end.
    static func animates(pulsing: Bool, reduceMotion: Bool, holding: Breath?) -> Bool {
        pulsing && !reduceMotion && holding == nil
    }

    /// The breath at rest or held: fullest unless asked for the softest end.
    private var isFull: Bool { held != .softest }

    var body: some View {
        Group {
            switch style {
            case .ripple: ripple
            case .breathing: breathing
            }
        }
        .frame(width: size, height: size)
        .frame(width: size * 2, height: size * 2)
        .task(id: animates) { await startIfNeeded() }
        .accessibilityHidden(true)
    }

    private var ripple: some View {
        ZStack {
            if animates {
                Circle()
                    .fill(tint.opacity(expanded ? 0 : 0.45))
                    .scaleEffect(expanded ? 2.1 : 1)
            }
            Circle()
                .fill(tint)
                .scaleEffect(animates && expanded ? 0.82 : 1)
        }
    }

    /// `expanded` is the fuller half of the breath; without motion the dot rests at its fuller state.
    private var breathing: some View {
        let full = animates ? expanded : isFull
        return Circle()
            .fill(tint.opacity(full ? MokunOpacity.dimmed : MokunOpacity.faint))
            .scaleEffect(full ? 1 : MokunMotion.restingBreathScale)
    }

    /// Starts on the shared cycle boundary, so several working chats in the sidebar move in step
    /// instead of each from its own appear.
    private func startIfNeeded() async {
        var reset = Transaction()
        reset.disablesAnimations = true
        withTransaction(reset) { expanded = false }
        guard animates else { return }
        let breathes = style == .breathing
        let delay = breathes ? MokunMotion.restingBreathLockDelay() : MokunMotion.rippleLockDelay()
        try? await Task.sleep(for: .seconds(delay), tolerance: .zero)
        guard !Task.isCancelled else { return }
        withAnimation(breathes ? MokunMotion.restingBreath : MokunMotion.ripple) { expanded = true }
    }
}

private struct MokunBreathHoldKey: EnvironmentKey {
    static let defaultValue: MokunPulseDot.Breath? = nil
}

extension EnvironmentValues {
    /// Holds every breathing dot below at one end of its cycle: a render that must show a chosen frame.
    var mokunBreathHold: MokunPulseDot.Breath? {
        get { self[MokunBreathHoldKey.self] }
        set { self[MokunBreathHoldKey.self] = newValue }
    }
}

/// A chosen row's mark: a solid apricot disc with the on-accent check. Solid shapes take `accentFill`, never the text accent.
struct MokunCheckBadge: View {
    var size: CGFloat = 16
    /// Spoken state; nil hides the badge from VoiceOver (the row already says it).
    var label: String? = nil

    var body: some View {
        Circle().fill(MokunTheme.accentFill)
            .overlay {
                Image(systemName: "checkmark")
                    .font(MokunType.glyph(MokunIconSize.chevron, weight: .bold))
                    .foregroundStyle(MokunTheme.onAccent)
                    .accessibilityHidden(true)
            }
            .frame(width: size, height: size)
            .accessibilityElement(children: .ignore)
            .accessibilityLabel(label ?? "")
            .accessibilityHidden(label == nil)
    }
}
