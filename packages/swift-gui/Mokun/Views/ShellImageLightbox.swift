// ShellImageLightbox.swift
// An image shown large over the dimmed, blurred shell (`ShellModal.image`):
// the picture only, no dialog card. ✕, Esc and a click beside the picture close it.

import SwiftUI

struct ShellImageLightbox: View {
    let path: String
    let onClose: () -> Void
    @State private var image: NSImage?
    @State private var failed = false

    /// Decode ceiling: larger than any window, so zooming the fit stays sharp.
    private static let maxPixels = 3200
    private static let margin: CGFloat = 24

    var body: some View {
        ZStack {
            // Beside the picture is the backdrop: a click there closes.
            Color.clear
                .mokunDismissScrim(perform: onClose)

            if let image {
                let shape = RoundedRectangle(cornerRadius: MokunRadius.card, style: .continuous)
                Image(nsImage: image)
                    .resizable()
                    .aspectRatio(contentMode: .fit)
                    .clipShape(shape)
                    .overlay(shape.stroke(MokunTheme.borderSoft.opacity(MokunOpacity.strong), lineWidth: 1))
                    .mokunElevation(.modal)
                    .padding(Self.margin)
                    .accessibilityLabel(URL(fileURLWithPath: path).lastPathComponent)
            } else if failed {
                Image(systemName: "photo")
                    .font(MokunType.glyph(MokunIconSize.hero, weight: .light))
                    .foregroundStyle(MokunTheme.inkMuted)
                    .accessibilityHidden(true)
            } else {
                MokunSpinner()
            }
        }
        .overlay(alignment: .topTrailing) {
            ShellModalCloseButton(action: onClose)
                .background(
                    RoundedRectangle(cornerRadius: MokunRadius.tile, style: .continuous)
                        .fill(MokunTheme.windowBackground.opacity(MokunOpacity.nearSolid))
                        .frame(width: 32, height: 32)
                        .padding(.top, 14)
                        .padding(.trailing, 16),
                    alignment: .topTrailing
                )
        }
        .task(id: path) {
            image = nil
            failed = false
            let url = URL(fileURLWithPath: path)
            let pixels = Self.maxPixels
            image = await Task.detached(priority: .userInitiated) {
                LocalImageCache.thumbnail(for: url, maxPixel: pixels)
            }.value
            failed = image == nil
        }
    }
}
