// MokunAccessibility.swift
// The one place a non-Button view becomes an action for VoiceOver and the
// keyboard, and where decoration and status-by-colour are settled.

import SwiftUI
import AppKit

/// The keyboard focus ring. The app switches the system ring off (it is a
/// heavy rectangle); each custom control draws this one instead. It shows only
/// while Full Keyboard Access is on, so a click never leaves a ring behind.
struct MokunFocusRing<S: InsettableShape>: View {
    let shape: S
    @Environment(\.isFocused) private var isFocused

    var body: some View {
        shape
            .strokeBorder(MokunTheme.accent, lineWidth: 2)
            .opacity(isFocused && NSApp.isFullKeyboardAccessEnabled ? 1 : 0)
            .allowsHitTesting(false)
            .accessibilityHidden(true)
    }
}

private struct MokunTapActionModifier: ViewModifier {
    let isEnabled: Bool
    let takesFocus: Bool
    let drawsFocusRing: Bool
    let perform: () -> Void

    func body(content: Content) -> some View {
        content
            .contentShape(Rectangle())
            .onTapGesture { if isEnabled { perform() } }
            .focusable(takesFocus && isEnabled)
            .overlay {
                // `isFocused` is inherited: a row that is no focus stop of its own
                // would draw the ring whenever the list around it has focus.
                if takesFocus && drawsFocusRing && isEnabled {
                    MokunFocusRing(shape: RoundedRectangle(cornerRadius: MokunRadius.row, style: .continuous))
                }
            }
            .onKeyPress(.return) { guard takesFocus, isEnabled else { return .ignored }; perform(); return .handled }
            .onKeyPress(.space) { guard takesFocus, isEnabled else { return .ignored }; perform(); return .handled }
            .accessibilityAddTraits(.isButton)
            .accessibilityAction { if isEnabled { perform() } }
    }
}

extension View {
    /// An invisible zero-size host for a `Button("")` that only carries a
    /// keyboard shortcut: no pixels, no hit target, no VoiceOver element.
    func mokunShortcutCarrier() -> some View {
        frame(width: 0, height: 0)
            .opacity(0)
            .allowsHitTesting(false)
            .accessibilityHidden(true)
    }

    /// A row or card that acts on a click and is not a `Button` (a `Button`
    /// would nest the row's own buttons or break its layout). Adds what a
    /// `Button` brings: the button trait and default action for VoiceOver,
    /// and — unless the parent owns the selection with arrow keys
    /// (`takesFocus: false`) — a keyboard focus stop on Return / Space.
    /// `drawsFocusRing: false` is for a host that shows keyboard focus itself
    /// (a menu row's accent fill). `onTapGesture` for a single click lives only
    /// here (ratchet).
    func mokunTapAction(
        isEnabled: Bool = true,
        takesFocus: Bool = true,
        drawsFocusRing: Bool = true,
        perform: @escaping () -> Void
    ) -> some View {
        modifier(MokunTapActionModifier(isEnabled: isEnabled, takesFocus: takesFocus, drawsFocusRing: drawsFocusRing, perform: perform))
    }

    /// Hands the keyboard to a field as it appears; `take` sets the field's focus state. A new field joins
    /// the window's responder chain after `onAppear`: focus set there goes to the window's first button
    /// instead, and the next key presses it. One hop later the field can take it.
    func mokunFocusOnAppear(_ isWanted: Bool = true, take: @escaping @MainActor () -> Void) -> some View {
        task {
            guard isWanted else { return }
            await Task.yield()
            take()
        }
    }

    /// A backdrop that closes its layer on a click. VoiceOver and the keyboard
    /// close it through Esc / the layer's own Close button, so the backdrop
    /// itself is not an element.
    func mokunDismissScrim(perform: @escaping () -> Void) -> some View {
        contentShape(Rectangle())
            .onTapGesture(perform: perform)
            .accessibilityHidden(true)
    }
}

/// What a status mark says, in words. A glyph that stands alone for a state
/// carries one of these labels (`mokunStatus`), so the state never rests on
/// colour or on the picture alone.
enum MokunStatusKind {
    case done, failed, warning, running, pending, stopped

    var label: String {
        switch self {
        case .done: return String(localized: "Done")
        case .failed: return String(localized: "Failed")
        case .warning: return String(localized: "Needs attention")
        case .running: return String(localized: "In progress")
        case .pending: return String(localized: "Waiting")
        case .stopped: return String(localized: "Stopped")
        }
    }

    var systemImage: String {
        switch self {
        case .done: return "checkmark.circle.fill"
        case .failed: return "xmark.circle.fill"
        case .warning: return "exclamationmark.triangle.fill"
        case .running: return "circle.dotted.circle"
        case .pending: return "circle"
        case .stopped: return "minus.circle"
        }
    }
}

private struct MokunSymbolPulseModifier: ViewModifier {
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    func body(content: Content) -> some View {
        content.symbolEffect(.pulse, options: .repeating, isActive: !reduceMotion)
    }
}

extension View {
    /// The repeating "working on it" pulse of a symbol; still under Reduce Motion.
    func mokunSymbolPulse() -> some View { modifier(MokunSymbolPulseModifier()) }

    func mokunStatus(_ kind: MokunStatusKind) -> some View {
        accessibilityLabel(kind.label)
    }
}

/// A coloured status dot. With System Settings › Accessibility › Display ›
/// Differentiate Without Colour on, the dot becomes the kind's glyph, so the
/// colour is no longer the only signal.
struct MokunStatusDot: View {
    let kind: MokunStatusKind
    let tint: Color
    /// Nil when text beside the dot already says it (the dot is then decoration).
    var label: String?

    @Environment(\.accessibilityDifferentiateWithoutColor) private var differentiate

    var body: some View {
        if let label {
            mark.accessibilityElement(children: .ignore).accessibilityLabel(label)
        } else {
            mark.accessibilityHidden(true)
        }
    }

    @ViewBuilder
    private var mark: some View {
        if differentiate {
            Image(systemName: kind.systemImage)
                .accessibilityHidden(true)
                .font(MokunType.glyph(MokunIconSize.chevron, weight: .bold))
                .foregroundStyle(tint)
        } else {
            Circle().fill(tint).frame(width: MokunIconSize.statusDot, height: MokunIconSize.statusDot)
        }
    }
}

/// Bare-key shortcuts (Return, A) on a prompt that appears on its own.
enum MokunKeyArming {
    /// A prompt ignores its bare-key shortcuts for this long after it appears,
    /// so a Return the user was already pressing for something else does not
    /// answer it. Its buttons work at once. Several key repeats, well under a
    /// deliberate reach for the key.
    /// @provenance design
    static let delay: Duration = .milliseconds(400)

    /// True once `delay` has passed; false when the wait is cancelled (the
    /// prompt went away or was replaced).
    static func waitUntilArmed() async -> Bool {
        (try? await Task.sleep(for: delay)) != nil
    }
}

enum MokunAnnouncer {
    /// VoiceOver speaks `message` now. For something that needs the user and
    /// appears without them moving focus (a permission request).
    @MainActor
    static func announce(_ message: String) {
        AccessibilityNotification.Announcement(message).post()
    }
}
