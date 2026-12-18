// MokunFonts.swift
// Font registration and SwiftUI helpers.

import SwiftUI
import AppKit
import MokunGUIKit
import os

extension NSAppearance {
    var mokunIsDarkMode: Bool {
        bestMatch(from: [.darkAqua, .aqua]) == .darkAqua
    }
}

enum MokunSplitCursor {
    /// `set`/`arrow` rather than push/pop — unbalanced pop left a stuck resize cursor.
    static func setHovering(_ hovering: Bool, cursor: NSCursor) {
        if hovering {
            cursor.set()
        } else {
            NSCursor.arrow.set()
        }
    }
}

enum MokunAppearanceMode: String, CaseIterable, Identifiable, Hashable {
    case system
    case light
    case dark

    var id: String { rawValue }

    var label: String {
        switch self {
        case .system: return "System"
        case .light: return "Light"
        case .dark: return "Dark"
        }
    }

    var preferredColorScheme: ColorScheme? {
        switch self {
        case .system: return nil
        case .light: return .light
        case .dark: return .dark
        }
    }
}

enum MokunFonts {
    /// Register bundled fonts at launch. Currently the Phosphor icon font used for
    /// project icons (system fonts are used for all text).
    static func registerFonts() {
        ProjectAppearance.registerPhosphorFont()
    }
}

/// Chrome type ramp — one step above the dense macOS defaults (product
/// decision 2026-10-09, "comfortable" sizing next to Claude / ChatGPT, which
/// set UI text at 14–16 px). Tauri mirrors it in `typeScale`.
enum MokunType {
    static let body: CGFloat = 14
    static let bodySmall: CGFloat = 13
    static let label: CGFloat = 13
    /// Section header of a Settings / Customize page, one step above row titles.
    static let sectionTitle: CGFloat = 15
    static let caption: CGFloat = 12
    static let sectionLabel: CGFloat = 11
    static let badge: CGFloat = 11
    static let monoCaption: CGFloat = 12
    static let micro: CGFloat = 10
    /// A settings pane title, an alert title.
    static let heading: CGFloat = 17
    /// Panel and empty-state title (prose face).
    static let panelTitle: CGFloat = 20
    static let headline: CGFloat = 22
    /// Shell modal (Settings / Customize) pane title, set in the prose face.
    static let modalTitle: CGFloat = 26
    static let pageTitle: CGFloat = 28
    static let displayTitle: CGFloat = 34

    /// Every text size a view may set (macOS type ramp + the 14 / 15 chat
    /// sizes and two display steps). 10 is the legibility floor. Ratchet:
    /// `swift-client-boundary.inventory.test.ts`; Tauri `textSizeScale`.
    static let textScale: [CGFloat] = [10, 11, 12, 13, 14, 15, 17, 20, 22, 26, 28, 34]

    /// Prose rhythm by role (extra leading as a fraction of the font size).
    /// The answer is what people read, so it gets the loosest rhythm; thinking
    /// and tool chrome (sans, `markdownPreferUiFont`) read as a side note:
    /// a step smaller and tighter. Tauri mirrors these in `typeScale`. 0.28
    /// (≈ 4 pt at 15 pt) by the user's pick from rendered variants (2026-10-10):
    /// 0.45 read airy like a book page, 0.28 sits near ChatGPT / Claude.
    static let answerLineSpacing: CGFloat = 0.28
    static let secondaryLineSpacing: CGFloat = 0.25
    static func clamped(_ value: CGFloat, min minValue: CGFloat, max maxValue: CGFloat) -> CGFloat {
        Swift.min(Swift.max(value, minValue), maxValue)
    }

    /// Text in the chrome: a token size, grown by the app's text size
    /// (`MokunTextScale`). Reading the scale inside a view body makes the view
    /// follow a change of it.
    static func chrome(_ size: CGFloat, weight: Font.Weight = .regular) -> Font {
        MokunTheme.chromeFont(MokunTextScale.shared.scaled(size), weight: weight)
    }

    static func mono(_ size: CGFloat, weight: Font.Weight = .regular) -> Font {
        glyph(MokunTextScale.shared.scaled(size), weight: weight, design: .monospaced)
    }

    /// A point size that is already final: symbol glyphs sized by
    /// `MokunIconSize`, art, and text sized from the chat text size. The only
    /// fixed-size font a view may build (ratchet: no `.system(size:)`).
    static func glyph(_ size: CGFloat, weight: Font.Weight = .regular, design: Font.Design = .default) -> Font {
        .system(size: size, weight: weight, design: design)
    }

    static func chatChrome(
        _ baseSize: Double,
        offset: CGFloat,
        min minValue: CGFloat = caption,
        max maxValue: CGFloat = body,
        weight: Font.Weight = .regular
    ) -> Font {
        glyph(chatSize(baseSize, offset: offset, min: minValue, max: maxValue), weight: weight)
    }

    /// Sans-serif for tool / thinking rows, one step under the prose: SF Pro’s
    /// taller x-height already reads ~1pt larger at the same nominal size, and
    /// the rail must not outweigh the serif it sits beside.
    static func chatUi(_ baseSize: Double, weight: Font.Weight = .regular) -> Font {
        glyph(proseMatchedSansSize(baseSize), weight: weight)
    }

    /// Point size for sans chrome sitting next to `MokunTheme.proseFont(baseSize)`.
    static func proseMatchedSansSize(_ baseSize: Double) -> CGFloat {
        ProseFace.sans.bodyPoints(chatPoints: CGFloat(baseSize))
    }

    /// Point size for monospaced text sitting next to `MokunTheme.proseFont(baseSize)`.
    /// SF Mono’s taller x-height reads ~1pt larger than Palatino at the same nominal size
    /// (same optical direction as `proseMatchedSansSize`).
    static func proseMatchedMonoSize(_ baseSize: Double) -> CGFloat {
        max(11, CGFloat(baseSize) - 2)
    }

    /// Monospaced chat chrome (tool rails, captions). Hierarchy via `offset` only —
    /// for mono inside Palatino prose use `proseMatchedMonoSize` / `mono(...)` instead.
    static func chatMono(
        _ baseSize: Double,
        offset: CGFloat,
        min minValue: CGFloat = monoCaption,
        max maxValue: CGFloat = body,
        weight: Font.Weight = .regular
    ) -> Font {
        glyph(chatSize(baseSize, offset: offset, min: minValue, max: maxValue), weight: weight, design: .monospaced)
    }

    static func chatSize(
        _ baseSize: Double,
        offset: CGFloat,
        min minValue: CGFloat,
        max maxValue: CGFloat
    ) -> CGFloat {
        clamped(CGFloat(baseSize) + offset, min: minValue, max: maxValue)
    }
}

/// Text by role: size, weight, face, extra leading and tracking in one value, so
/// a view names what the text is, not its numbers. Titles are set in the prose
/// face, everything else in the chrome sans. `lineSpacing` is the leading beyond
/// the natural line box (what `.lineSpacing` takes). Tauri mirrors the table in
/// `textRoles` (`tokens.ts`); `tokens.test.ts` pins it.
struct MokunTextRole: Sendable {
    enum Face: Sendable { case chrome, prose }

    let size: CGFloat
    let weight: Font.Weight
    var face: Face = .chrome
    var lineSpacing: CGFloat = 0
    var tracking: CGFloat = 0

    var font: Font {
        switch face {
        case .chrome: MokunType.chrome(size, weight: weight)
        case .prose: MokunTheme.proseFont(size, weight: weight)
        }
    }

    static let displayTitle = MokunTextRole(size: MokunType.displayTitle, weight: .medium, face: .prose)
    static let pageTitle = MokunTextRole(size: MokunType.pageTitle, weight: .medium, face: .prose)
    static let modalTitle = MokunTextRole(size: MokunType.modalTitle, weight: .medium, face: .prose)
    static let headline = MokunTextRole(size: MokunType.headline, weight: .semibold, face: .prose)
    static let panelTitle = MokunTextRole(size: MokunType.panelTitle, weight: .semibold, face: .prose)
    static let heading = MokunTextRole(size: MokunType.heading, weight: .semibold)
    static let sectionTitle = MokunTextRole(size: MokunType.sectionTitle, weight: .semibold)
    static let body = MokunTextRole(size: MokunType.body, weight: .regular)
    static let bodySmall = MokunTextRole(size: MokunType.bodySmall, weight: .regular)
    static let label = MokunTextRole(size: MokunType.label, weight: .medium)
    static let caption = MokunTextRole(size: MokunType.caption, weight: .regular)
    static let sectionLabel = MokunTextRole(
        size: MokunType.sectionLabel, weight: .semibold, tracking: MokunLabelSpec.eyebrowKerning)
    static let badge = MokunTextRole(size: MokunType.badge, weight: .medium, tracking: 0.2)
    static let monoCaption = MokunTextRole(size: MokunType.monoCaption, weight: .regular)
    static let micro = MokunTextRole(size: MokunType.micro, weight: .regular)
}

/// The one text scale: chrome text (`MokunType.chrome` / `mono`) grows with the
/// chat text size (⌘+ / Settings › Appearance) and never drops below its token
/// size. macOS has no Dynamic Type; the chat text size is the app's own setting.
/// Observable, so a view that built a font in its body redraws when it moves.
@Observable
final class MokunTextScale: Sendable {
    static let shared = MokunTextScale()

    /// Chrome at the largest chat size stays inside its fixed control heights
    /// (24 – 44 pt) with room for one line of text.
    /// @provenance design
    static let maxFactor: CGFloat = 1.2

    /// The largest chat size at which chrome keeps its token sizes. Palatino
    /// prose has a smaller x-height than SF chrome (19 pt Palatino ≈ 17 pt SF),
    /// so a step or two above the default is a reading preference for answers;
    /// growing the chrome with it would make the chrome outweigh the prose.
    /// @provenance design
    static let anchorChatPoints: Double = 19

    /// Read from any isolation (chrome fonts are built in nonisolated code); the
    /// lock guards the value, `access` / `withMutation` keep Observation working.
    @ObservationIgnored private let storage = OSAllocatedUnfairLock<CGFloat>(initialState: 1)

    var factor: CGFloat {
        access(keyPath: \.factor)
        return storage.withLock { $0 }
    }

    static func factor(forChatPoints points: Double) -> CGFloat {
        MokunType.clamped(CGFloat(points / anchorChatPoints), min: 1, max: maxFactor)
    }

    func follow(chatPoints points: Double) {
        let next = Self.factor(forChatPoints: points)
        guard next != factor else { return }
        withMutation(keyPath: \.factor) { storage.withLock { $0 = next } }
    }

    /// Half-point steps keep glyph hinting stable.
    func scaled(_ size: CGFloat) -> CGFloat {
        factor == 1 ? size : (size * factor * 2).rounded() / 2
    }
}

/// The spacing scale (points) for paddings, stack spacings and insets,
/// derived from the values the views already used most (≈ 85 % of all
/// literals sat on it). Literal paddings / spacings in views must be one
/// of these; values above the last step are page-scale layout and free.
/// Ratchet: `swift-client-boundary.inventory.test.ts`; Tauri mirrors it
/// in `spaceScale` (`tokens.ts`).
enum MokunSpace {
    static let scale: [CGFloat] = [0, 1, 2, 4, 6, 8, 10, 12, 14, 16, 20, 24, 28, 32, 40, 48, 64]
}

/// Motion by role (V4). Views animate only through these, so durations live
/// in one place and Reduce Motion (System Settings › Accessibility) turns
/// every one of them off. Durations, curves and springs of the named steps come
/// from `contracts/motion.json` (`MokunMotion+Tokens.generated.swift`). Springs are
/// for direct manipulation and the named moments `press` and `send`; `pop` is the
/// one other sanctioned exception — the playful confirmation (copied ✓, the pet).
/// Ratchet: `swift-client-boundary.inventory.test.ts`; Tauri `motion`.
@MainActor
enum MokunMotion {
    private static var reduced: Bool { NSWorkspace.shared.accessibilityDisplayShouldReduceMotion }
    private typealias Tokens = MokunMotionTokens
    private static func curve(_ bezier: MokunBezier, _ duration: TimeInterval) -> Animation {
        .timingCurve(bezier.x1, bezier.y1, bezier.x2, bezier.y2, duration: duration)
    }
    /// Hover, press, disclosure chevrons, small state flips (120 ms).
    static var quick: Animation? { reduced ? nil : curve(Tokens.quickCurve, Tokens.quickDuration) }
    /// Expand / collapse, panels, list and layout changes, crossfades (180 ms).
    static var standard: Animation? { reduced ? nil : curve(Tokens.standardCurve, standardDuration) }
    /// A card that leaves on its own (toast): a slower fade than `standard`, so it reads as drifting away (350 ms).
    static var fade: Animation? { reduced ? nil : curve(Tokens.fadeCurve, Tokens.fadeDuration) }
    /// A page growing out of its board tile and falling back into it (280 ms); under Reduce Motion a cross-fade of `standard`'s length.
    static let zoomDuration: TimeInterval = Tokens.zoomDuration
    static var zoom: Animation { curve(Tokens.zoomCurve, reduced ? standardDuration : zoomDuration) }
    /// `standard`'s length, for keyframe tracks (`shellSurfaceTransition`).
    static let standardDuration: TimeInterval = Tokens.standardDuration
    /// A pressed control shrinking to `pressScale` and springing back.
    static var press: Animation? {
        reduced ? nil : .spring(response: Tokens.pressSpringResponse, dampingFraction: Tokens.pressSpringDamping)
    }
    /// The composer's send moment, a little softer than `press`.
    static var send: Animation? {
        reduced ? nil : .spring(response: Tokens.sendSpringResponse, dampingFraction: Tokens.sendSpringDamping)
    }
    static let pressScale: CGFloat = Tokens.pressScale
    /// A live indicator's breath: down to the contract's minimum opacity and back, one alive period per cycle.
    static var aliveBreath: Animation? {
        reduced ? nil : .easeInOut(duration: Tokens.aliveBreathPeriod / 2).repeatForever(autoreverses: true)
    }
    /// How far an entering element rises while it fades in over `quick`, in points.
    static let appearRise: CGFloat = Tokens.appearRise
    /// False under Reduce Motion: entrances that are not an `Animation` skip.
    static var isEnabled: Bool { !reduced }
    /// How long a toast stays; one that offers an action stays `toastActionSeconds` so the action can be reached.
    static let toastSeconds: TimeInterval = 4
    static let toastActionSeconds: TimeInterval = 6
    /// How long the "Copied" check replaces a copy control's glyph.
    static let copiedSeconds: TimeInterval = 1.4
    /// The agent cursor gliding to its target: ease-out (0.2, 0.8, 0.2, 1) over `milliseconds`; nil = jump.
    static func glide(milliseconds: Int) -> Animation? {
        reduced || milliseconds <= 0 ? nil : .timingCurve(0.2, 0.8, 0.2, 1, duration: Double(milliseconds) / 1000)
    }
    /// The empty chat handing over to its first turn: the composer glides to its slot over this long.
    static let stageGlideMilliseconds = 450
    static var stageGlide: Animation? { glide(milliseconds: stageGlideMilliseconds) }
    /// The greeting and starters leaving the empty chat: ease-in over `standard`'s length; under Reduce Motion a 120 ms crossfade.
    static var stageLeave: Animation? { .easeIn(duration: reduced ? 0.12 : standardDuration) }
    /// How far the greeting and starters blur as they leave (Tauri `firstSend.leaveBlur`); none under Reduce Motion.
    static var stageLeaveBlur: CGFloat { reduced ? 0 : 4 }
    /// The first message arriving as the composer starts to move: ease-out 260 ms after a 120 ms wait; under Reduce Motion a 120 ms crossfade.
    static var stageReveal: Animation? { reduced ? .easeOut(duration: 0.12) : .easeOut(duration: 0.26).delay(0.12) }
    /// The agent cursor's click ring, once (280 ms).
    static var ring: Animation? { reduced ? nil : .easeOut(duration: 0.28) }
    /// The agent cursor leaving after its idle time (200 ms).
    static var cursorFade: Animation? { reduced ? nil : .easeOut(duration: 0.2) }
    /// Confirmation pop.
    static var pop: Animation? { reduced ? nil : .spring(response: 0.26, dampingFraction: 0.65) }
    /// A bar filling toward its value: a smooth spring without overshoot, so progress never seems to step back (500 ms).
    static var fill: Animation? { reduced ? nil : .smooth(duration: 0.5) }
    /// A steady heartbeat for a mark that says "working on this right now" (900 ms each way).
    static var pulse: Animation? { reduced ? nil : .easeInOut(duration: 0.9).repeatForever(autoreverses: true) }
    /// A loading placeholder's slow idle breathing between shimmer sweeps (1.5 s each way).
    static var breathe: Animation? { reduced ? nil : .easeInOut(duration: 1.5).repeatForever(autoreverses: true) }
    /// A status dot's halo growing out and fading, then starting over (1.1 s per ring).
    static let rippleDuration: TimeInterval = 1.1
    static var ripple: Animation? { reduced ? nil : .easeInOut(duration: rippleDuration).repeatForever(autoreverses: false) }
    /// Seconds until the next ring starts on the wall clock: every dot that waits
    /// this long before rippling rings in the same phase as the ones already running.
    static func rippleLockDelay(at date: Date = Date()) -> TimeInterval {
        let into = date.timeIntervalSinceReferenceDate.truncatingRemainder(dividingBy: rippleDuration)
        return into == 0 ? 0 : rippleDuration - into
    }
    /// One resting breath of a working chat's dot, in and out: slow and even so a long run reads as calm, not busy. @provenance design
    static let restingBreathCycle: TimeInterval = 4
    /// The dot at its softest end of the breath is this much smaller than at its fullest. @provenance design
    static let restingBreathScale: CGFloat = 0.88
    static var restingBreath: Animation? {
        reduced ? nil : .easeInOut(duration: restingBreathCycle / 2).repeatForever(autoreverses: true)
    }
    /// Seconds until the next breath starts on the wall clock (see `rippleLockDelay`).
    static func restingBreathLockDelay(at date: Date = Date()) -> TimeInterval {
        let into = date.timeIntervalSinceReferenceDate.truncatingRemainder(dividingBy: restingBreathCycle)
        return into == 0 ? 0 : restingBreathCycle - into
    }
}

enum MokunIconSize {
    static let statusDot: CGFloat = 6
    static let chevron: CGFloat = 10
    static let tiny: CGFloat = 11
    /// Beside caption text.
    static let caption: CGFloat = 12
    static let inline: CGFloat = 13
    static let control: CGFloat = 14
    /// Beside a section title.
    static let title: CGFloat = 15
    static let toolbar: CGFloat = 16
    static let large: CGFloat = 20
    static let prominent: CGFloat = 22
    static let empty: CGFloat = 24
    static let hero: CGFloat = 26
    static let display: CGFloat = 28

    static func chat(
        _ baseSize: Double,
        offset: CGFloat,
        min minValue: CGFloat = inline,
        max maxValue: CGFloat = toolbar
    ) -> CGFloat {
        MokunType.chatSize(baseSize, offset: offset, min: minValue, max: maxValue)
    }
}

/// Square tiles that hold a glyph (icon tile, toolbar button, project badge).
/// Tauri mirrors them in `tileSizes`.
enum MokunTileSize {
    static let xs: CGFloat = 20
    static let sm: CGFloat = 24
    static let md: CGFloat = 28
    static let lg: CGFloat = 36
    static let xl: CGFloat = 40
}

/// Corner radii by role (all `.continuous`). Tauri mirrors them in `radii`
/// (`apps/tauri-gui/src/ui/theme/tokens.ts`).
enum MokunRadius {
    /// An indicator bar or quote rule.
    static let tick: CGFloat = 2
    /// A small badge or inline chip.
    static let badge: CGFloat = 4
    static let inlineCode: CGFloat = 5
    /// A stop-square or other small solid glyph drawn as a shape.
    static let glyph: CGFloat = 2
    /// A thumbnail's or swatch's rounded edge.
    static let thumbnail: CGFloat = 4
    static let segment: CGFloat = 6
    static let toolbarButton: CGFloat = 7
    static let row: CGFloat = 8
    static let tile: CGFloat = 9
    static let textField: CGFloat = 9
    static let control: CGFloat = 10
    static let cluster: CGFloat = 11
    /// A framed widget or summary card.
    static let panel: CGFloat = 12
    /// A floating popover or menu card.
    static let popover: CGFloat = 12
    static let card: CGFloat = 14
    static let bubble: CGFloat = 16
    static let emptyCard: CGFloat = 18
    /// The composer card.
    static let composer: CGFloat = 20
}

/// The eyebrow label's letter spacing and the chip's padding and gap: one value
/// per client. Tauri mirrors them in `labelSpec` / `chipSpec` (tokens.ts).
enum MokunLabelSpec {
    static let eyebrowKerning: CGFloat = 1.2
}

enum MokunChipSpec {
    static let paddingRegular: CGFloat = 8
    static let paddingCompact: CGFloat = 6
    static let gap: CGFloat = 6
}

/// Control heights on one scale — 24 · 28 · 32 · 36 · 40 · 44 (chips, tabs,
/// toolbar buttons, secondary buttons and rows, primary buttons and fields,
/// large). Sized next to Claude (40) and ChatGPT (36–44), measured
/// 2026-10-09. Tauri mirrors it in `controlSizes`.
enum MokunControlSize {
    static let scale: [CGFloat] = [24, 28, 32, 36, 40, 44]
    static let toolbarButton: CGFloat = 32
    static let miniIcon: CGFloat = 24
    static let compactIcon: CGFloat = 28
    static let regularIcon: CGFloat = 32
    static let toolbarIcon: CGFloat = 36
    static let compactPill: CGFloat = 32
    static let fontStepper: CGFloat = 24
    static let primaryButton: CGFloat = 40
    static let heroButton: CGFloat = 44
    static let secondaryButton: CGFloat = 36
    static let textField: CGFloat = 40
    static let row: CGFloat = 36
    static let menuRow: CGFloat = 36
    /// File / outline tree rows (explorer, planned files).
    static let treeRow: CGFloat = 32
    static let segment: CGFloat = 32
}

private struct MokunTextFieldChromeModifier: ViewModifier {
    let height: CGFloat
    let cornerRadius: CGFloat
    let design: Font.Design
    /// A field that wraps onto several lines: `height` is its minimum.
    let growsVertically: Bool

    func body(content: Content) -> some View {
        content
            .textFieldStyle(.plain)
            .font(design == .monospaced ? MokunType.mono(MokunType.body) : MokunType.chrome(MokunType.body))
            .foregroundStyle(MokunTheme.ink)
            .accentColor(MokunTheme.accent)
            .padding(.horizontal, 10)
            .padding(.vertical, growsVertically ? 6 : 0)
            .frame(minHeight: growsVertically ? height : nil)
            .frame(height: growsVertically ? nil : height)
            .background(
                RoundedRectangle(cornerRadius: cornerRadius, style: .continuous)
                    .fill(MokunTheme.chromeRaised.opacity(MokunOpacity.nearSolid))
                    .overlay(
                        RoundedRectangle(cornerRadius: cornerRadius, style: .continuous)
                            .stroke(MokunTheme.borderSoft.opacity(MokunOpacity.nearSolid), lineWidth: 1)
                    )
            )
            .focusEffectDisabled()
    }
}

extension View {
    /// The text-field chrome around a control that is not a text field (a date and time field).
    func mokunControlFieldChrome(height: CGFloat = MokunControlSize.textField, cornerRadius: CGFloat = MokunRadius.textField) -> some View {
        padding(.horizontal, 10)
            .frame(height: height)
            .background(
                RoundedRectangle(cornerRadius: cornerRadius, style: .continuous)
                    .fill(MokunTheme.chromeRaised.opacity(MokunOpacity.nearSolid))
                    .overlay(
                        RoundedRectangle(cornerRadius: cornerRadius, style: .continuous)
                            .stroke(MokunTheme.borderSoft.opacity(MokunOpacity.nearSolid), lineWidth: 1)
                    )
            )
    }

    func mokunTextFieldChrome(
        height: CGFloat = MokunControlSize.textField,
        cornerRadius: CGFloat = 9,
        monospaced: Bool = false,
        growsVertically: Bool = false
    ) -> some View {
        modifier(
            MokunTextFieldChromeModifier(
                height: height,
                cornerRadius: cornerRadius,
                design: monospaced ? .monospaced : .default,
                growsVertically: growsVertically
            )
        )
    }
}
