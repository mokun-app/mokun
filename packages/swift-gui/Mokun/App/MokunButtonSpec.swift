import SwiftUI

/// The button table of `contracts/button-spec.json`: sizes of a text button and
/// the state layers of every button style. The styles read these numbers and
/// never name a step of `MokunOpacity` themselves; `MokunButtonSpecContractTests`
/// and the Tauri `button-spec.test.tsx` fail when either client or the contract
/// drifts.
enum MokunButtonSpec {
    enum Text {
        static let gap: CGFloat = 6
        static let glyph: CGFloat = MokunIconSize.control
        static let radius: CGFloat = MokunRadius.control
    }

    enum Primary {
        static let gloss: Double = 0.22
        static let glossPressed: Double = 0.08
        static let rim: Double = MokunOpacity.tintStrong
        static let shadow: Double = MokunOpacity.tint
        static let shadowPressed: Double = MokunOpacity.subtleFill
        static let disabledFill: Double = MokunOpacity.faint
        static let disabledLabel: Double = MokunOpacity.strong
    }

    enum Secondary {
        static let fill: Double = MokunOpacity.nearSolid
        static let fillPressed: Double = MokunOpacity.dimmed
        static let stroke: Double = MokunOpacity.nearSolid
        static let disabled: Double = MokunOpacity.dimmed
    }

    enum DangerIcon {
        static let size: CGFloat = 28
        static let radius: CGFloat = MokunRadius.row
        static let label: Double = MokunOpacity.strong
        static let labelPressed: Double = MokunOpacity.nearSolid
        static let fill: Double = MokunOpacity.tintStrong
        static let fillPressed: Double = MokunOpacity.dimmed
        static let stroke: Double = MokunOpacity.tintStrong
    }

    enum Toolbar {
        static let size: CGFloat = MokunControlSize.toolbarButton
        static let radius: CGFloat = MokunRadius.toolbarButton
        static let labelledPaddingX: CGFloat = 8
        static let gap: CGFloat = 6
        static let hover: Double = MokunOpacity.strong
        static let pressed: Double = MokunOpacity.nearSolid
        static let active: Double = MokunOpacity.tint
        static let activePressed: Double = MokunOpacity.tintStrong
        static let disabled: Double = MokunOpacity.faint
        static let separator: Double = MokunOpacity.strong
    }
}
