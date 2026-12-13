// App/MokunThemeCSS.swift
// MokunTheme tokens as CSS colors, for the web pages the app renders (Markdown
// previews, math, Mermaid) that cannot read a dynamic NSColor.

import AppKit
import SwiftUI

extension MokunTheme {
    /// A token as static sRGB under the given appearance. Asset-catalog colors take their
    /// Increase Contrast variant from the system setting, so no appearance override is needed.
    static func resolvedSRGB(_ color: Color, dark: Bool) -> NSColor? {
        var result: NSColor?
        (NSAppearance(named: dark ? .darkAqua : .aqua) ?? .currentDrawing()).performAsCurrentDrawingAppearance {
            guard let rgb = NSColor(color).usingColorSpace(.sRGB) else { return }
            var channels = [rgb.redComponent, rgb.greenComponent, rgb.blueComponent, rgb.alphaComponent]
            result = NSColor(colorSpace: .sRGB, components: &channels, count: 4)
        }
        return result
    }

    /// `#rrggbb` of a dynamic token resolved under the given appearance.
    static func cssHex(_ color: Color, dark: Bool) -> String {
        guard let rgb = resolvedSRGB(color, dark: dark) else { return "#000000" }
        func channel(_ value: CGFloat) -> String {
            let byte = Int((min(max(value, 0), 1) * 255).rounded())
            return byte < 16 ? "0" + String(byte, radix: 16) : String(byte, radix: 16)
        }
        return "#" + channel(rgb.redComponent) + channel(rgb.greenComponent) + channel(rgb.blueComponent)
    }
}
