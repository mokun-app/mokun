import SwiftUI

// iOS mirror of the Mac scales in swift-gui `App/MokunFonts.swift` (`MokunSpace`, `MokunRadius`,
// `MokunIconSize`). The alpha scale and elevation levels are generated
// (`CompanionTokens+Generated.swift`); `swift-client-boundary.inventory.test.ts` pins these
// three to the Mac values. Text stays on Dynamic Type through `CompanionTheme`.

/// Spacing steps in pt, named by value: the Mac `MokunSpace.scale`.
enum CompanionSpace {
    static let s0: CGFloat = 0
    static let s1: CGFloat = 1
    static let s2: CGFloat = 2
    static let s4: CGFloat = 4
    static let s6: CGFloat = 6
    static let s8: CGFloat = 8
    static let s10: CGFloat = 10
    static let s12: CGFloat = 12
    static let s14: CGFloat = 14
    static let s16: CGFloat = 16
    static let s20: CGFloat = 20
    static let s24: CGFloat = 24
    static let s28: CGFloat = 28
    static let s32: CGFloat = 32
    static let s40: CGFloat = 40
    static let s48: CGFloat = 48
    static let s64: CGFloat = 64
}

/// Corner radii by role (all `.continuous`), the Mac `MokunRadius` names and values.
enum CompanionRadius {
    static let tick: CGFloat = 2
    static let badge: CGFloat = 4
    static let inlineCode: CGFloat = 5
    static let glyph: CGFloat = 2
    static let thumbnail: CGFloat = 4
    static let segment: CGFloat = 6
    static let toolbarButton: CGFloat = 7
    static let row: CGFloat = 8
    static let tile: CGFloat = 9
    static let textField: CGFloat = 9
    static let control: CGFloat = 10
    static let cluster: CGFloat = 11
    static let panel: CGFloat = 12
    static let popover: CGFloat = 12
    static let card: CGFloat = 14
    static let bubble: CGFloat = 16
    static let emptyCard: CGFloat = 18
    static let composer: CGFloat = 20
}

/// Glyph and mark sizes in pt, the Mac `MokunIconSize` values.
enum CompanionIconSize {
    static let statusDot: CGFloat = 6
    static let chevron: CGFloat = 10
    static let tiny: CGFloat = 11
    static let caption: CGFloat = 12
    static let inline: CGFloat = 13
    static let control: CGFloat = 14
    static let title: CGFloat = 15
    static let toolbar: CGFloat = 16
    static let large: CGFloat = 20
    static let prominent: CGFloat = 22
    static let empty: CGFloat = 24
    static let hero: CGFloat = 26
    static let display: CGFloat = 28
}

private struct CompanionElevationModifier: ViewModifier {
    let level: CompanionElevation
    @Environment(\.colorScheme) private var colorScheme

    private func shadow<Content: View>(_ content: Content, _ layer: CompanionElevation.Layer) -> some View {
        let alpha = colorScheme == .dark ? layer.darkAlpha : layer.lightAlpha
        return content.shadow(color: CompanionTheme.shadowInk.opacity(alpha), radius: layer.radius, y: layer.y)
    }

    @ViewBuilder
    func body(content: Content) -> some View {
        if let contact = level.contact {
            shadow(shadow(content, level.ambient), contact)
        } else {
            shadow(content, level.ambient)
        }
    }
}

extension View {
    /// The drop shadow of an elevation level, in the colour scheme of the environment.
    func companionElevation(_ level: CompanionElevation) -> some View {
        modifier(CompanionElevationModifier(level: level))
    }
}

/// Text sizes by role in pt: the Mac `MokunType` role names on the iOS type ramp (body 17, callout 16,
/// subheadline 15, footnote 13, caption 12, title 20 / 22, large title 34), because a phone is read at
/// arm's length and the Mac's 13–14 pt chrome reads tiny next to other iOS apps. `CompanionTheme.chrome`
/// / `prose` / `mono` grow and shrink them with Dynamic Type, so a role is the size at the default text size.
enum CompanionType {
    static let body: CGFloat = 17
    /// A list row's title (drawer chats), one step under body.
    static let callout: CGFloat = 16
    static let label: CGFloat = 15
    /// A section header of a settings page, one step above row titles.
    static let sectionTitle: CGFloat = 17
    static let caption: CGFloat = 13
    static let sectionLabel: CGFloat = 13
    static let badge: CGFloat = 12
    static let micro: CGFloat = 11
    /// A pane title, an alert title.
    static let heading: CGFloat = 20
    /// Panel and empty-state title.
    static let panelTitle: CGFloat = 22
    static let pageTitle: CGFloat = 34
}
