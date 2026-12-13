import SwiftUI
import UIKit

/// Premium haptic vocabulary. Generators are cached + `prepare()`d right before
/// firing so the Taptic Engine is warm — that's what makes feedback feel instant
/// and "expensive" rather than laggy. Semantic names keep call sites readable.
@MainActor
enum Haptics {
    private static let soft = UIImpactFeedbackGenerator(style: .soft)
    private static let light = UIImpactFeedbackGenerator(style: .light)
    private static let rigid = UIImpactFeedbackGenerator(style: .rigid)
    private static let medium = UIImpactFeedbackGenerator(style: .medium)
    private static let selectionGen = UISelectionFeedbackGenerator()
    private static let notificationGen = UINotificationFeedbackGenerator()

    /// The Settings switch; on unless the user turned it off.
    private static var isEnabled: Bool {
        UserDefaults.standard.object(forKey: CompanionPreferenceKey.haptics) as? Bool ?? true
    }

    /// A light, dry tick for incidental taps (icon buttons, opening a sheet).
    static func tap() {
        guard isEnabled else { return }
        light.prepare()
        light.impactOccurred(intensity: 0.45)
    }

    /// Confident, crisp thunk when a message leaves the composer.
    static func send() {
        guard isEnabled else { return }
        rigid.prepare()
        rigid.impactOccurred(intensity: 0.85)
    }

    /// Weightier bump for interrupting generation.
    static func stop() {
        guard isEnabled else { return }
        medium.prepare()
        medium.impactOccurred(intensity: 0.9)
    }

    /// Soft detent for expand/collapse, toggles, mode switches.
    static func selection() {
        guard isEnabled else { return }
        selectionGen.prepare()
        selectionGen.selectionChanged()
    }

    /// Rounded, satisfying confirm — attach complete, permission allowed.
    static func success() {
        guard isEnabled else { return }
        notificationGen.prepare()
        notificationGen.notificationOccurred(.success)
    }

    /// Gentle "are you sure" for denials / cancels.
    static func warning() {
        guard isEnabled else { return }
        notificationGen.prepare()
        notificationGen.notificationOccurred(.warning)
    }

    /// Airy touch for pressing-in (long-press menus, voice start).
    static func press() {
        guard isEnabled else { return }
        soft.prepare()
        soft.impactOccurred(intensity: 0.6)
    }

    /// Warm the engine ahead of an imminent interaction (call in onAppear).
    static func warm() {
        soft.prepare()
        rigid.prepare()
        selectionGen.prepare()
    }
}

extension View {
    /// Guarantees at least a 44×44 pt hit area (Apple HIG minimum) around a
    /// control while leaving its visible glyph size untouched.
    func hitTarget(_ size: CGFloat = 44) -> some View {
        frame(minWidth: size, minHeight: size).contentShape(Rectangle())
    }
}
