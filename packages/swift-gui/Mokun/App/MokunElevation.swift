// App/MokunElevation.swift
// Drop shadows by level. A surface names how far it floats (`.mokunElevation(.popover)`) instead of
// choosing radius, offset and alpha; the numbers per level come from `contracts/palette.json`
// (`MokunElevation+Levels.generated.swift`, docs/Theming.md) and Tauri draws the same levels.

import SwiftUI

private struct MokunElevationModifier: ViewModifier {
    let level: MokunElevation
    @Environment(\.colorScheme) private var colorScheme

    private func shadow<Content: View>(_ content: Content, _ layer: MokunElevation.Layer) -> some View {
        let alpha = colorScheme == .dark ? layer.darkAlpha : layer.lightAlpha
        return content.shadow(color: MokunTheme.shadowInk.opacity(alpha), radius: layer.radius, y: layer.y)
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
    func mokunElevation(_ level: MokunElevation) -> some View {
        modifier(MokunElevationModifier(level: level))
    }
}
