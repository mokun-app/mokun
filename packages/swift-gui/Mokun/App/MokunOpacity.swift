// App/MokunOpacity.swift
// Opacity by role. Views name what a translucent layer is for instead of
// choosing a number, so the same job looks the same in every panel. Tauri has
// no opacity table; it takes its alpha from the layer values in `tokens.ts`.

import SwiftUI

enum MokunOpacity {
    /// A border or hairline that stays almost solid but sits a step behind the
    /// full-strength token (`borderSoft.opacity(MokunOpacity.nearSolid)`).
    /// 0.82 – 0.95 in use.
    static let nearSolid: Double = 0.9
    /// A separator or outline one step lighter than `nearSolid`, and the dimmed
    /// ink of a secondary state. 0.7 – 0.8 in use.
    static let strong: Double = 0.75
    /// A control or row that cannot be used, a muted ink, a focused-field
    /// stroke at half strength. 0.5 – 0.6 in use.
    static let dimmed: Double = 0.55
    /// A mark that should barely register: placeholder ink, an inactive edge.
    /// 0.35 – 0.45 in use.
    static let faint: Double = 0.4
    /// The wash behind a status or accent chip, a selected row or a pressed
    /// control. 0.10 – 0.16 in use.
    static let tint: Double = 0.12
    /// A wash where `tint` would vanish: a hover over a tinted row, a badge on
    /// a busy surface. 0.18 – 0.25 in use.
    static let tintStrong: Double = 0.2
    /// The hover fill of a plain row or button. 0.06 – 0.09 in use.
    static let hoverFill: Double = 0.08
    /// A fill that only separates one surface from the next. 0.03 – 0.05 in use.
    static let subtleFill: Double = 0.05
    /// A hit-testable layer that must paint nothing visible.
    static let hitTarget: Double = 0.001
}
