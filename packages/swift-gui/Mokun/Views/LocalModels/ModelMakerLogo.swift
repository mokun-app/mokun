// Views/LocalModels/ModelMakerLogo.swift
// The logo of a local model's maker, or the first letter of its name until there is one.

import SwiftUI

struct ModelMakerLogo: View {
    let maker: String
    /// Stands in where nothing names a maker.
    let model: String
    let makers: ModelMakers
    var size: CGFloat = MokunTileSize.lg

    var body: some View {
        let shape = RoundedRectangle(cornerRadius: MokunRadius.tile, style: .continuous)
        Group {
            if let logo = BrowserFavicon.image(makers.known[maker]?.logo) {
                Image(nsImage: logo).resizable().interpolation(.high).scaledToFill()
            } else {
                Text(verbatim: String((maker.isEmpty ? model : makers.name(maker)).prefix(1)).uppercased())
                    .font(MokunType.chrome(size * 0.42, weight: .semibold))
                    .foregroundStyle(MokunTheme.inkSecondary)
            }
        }
        .frame(width: size, height: size)
        .background(MokunTheme.panelMuted, in: shape)
        .clipShape(shape)
        .overlay(shape.strokeBorder(MokunTheme.borderSoft, lineWidth: 1))
        .accessibilityHidden(true)
    }
}
