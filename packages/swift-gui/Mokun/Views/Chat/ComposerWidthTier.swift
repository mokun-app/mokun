// Chat/ComposerWidthTier.swift
// How much of the composer bar's labelling the card's width can afford. The
// bar is one row at every width: a narrower card only drops labels, in this
// order, and never moves a control to another row.

import CoreGraphics

enum ComposerWidthTier: Hashable, CaseIterable {
    /// Everything: context ring with its percentage, full labels.
    case wide
    /// The ring loses its percentage.
    case medium
    /// The approval chip keeps icon and tint but loses its name; the model name shortens.
    case narrow
    /// Context chips are icon-only, the thinking label goes, the model name shortens again.
    case compact

    /// Side inset of the bar inside the card; the tier meter's copies carry it, so a need compares to the card's width.
    /// @provenance design
    static var barInset: CGFloat { 8 }

    /// The widest tier whose bar needs no more than `width`, given each tier's measured ideal bar width
    /// (`ComposerTierMeter`). A tier not measured yet does not fit; `.compact` is the floor, and with
    /// nothing measured at all the bar keeps its full form until the first measurement arrives.
    static func widest(fitting width: CGFloat, needs: [ComposerWidthTier: CGFloat]) -> ComposerWidthTier {
        guard !needs.isEmpty else { return .wide }
        return allCases.first { needs[$0].map { $0 <= width } ?? false } ?? .compact
    }

    var showsModeLabel: Bool { self == .wide || self == .medium }
    var showsChipLabels: Bool { self != .compact }
    var showsThinkingLabel: Bool { self != .compact }

    /// Widest the model name may grow before it truncates. The compact cap is what lets that tier's bar fit
    /// the narrowest chat column (`ComposerResizeTests` measures it). @provenance derived
    var modelNameMaxWidth: CGFloat {
        switch self {
        case .wide, .medium: return 220
        case .narrow: return 120
        case .compact: return 56
        }
    }

    /// Longest a working-folder name may grow inside its context chip.
    var folderNameMaxWidth: CGFloat {
        switch self {
        case .wide, .medium, .narrow: return 160
        case .compact: return 96
        }
    }
}
