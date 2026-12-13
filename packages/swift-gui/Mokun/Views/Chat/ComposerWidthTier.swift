// Chat/ComposerWidthTier.swift
// How much of the composer bar's labelling the card's width can afford. The
// bar is one row at every width: a narrower card only drops labels, in this
// order, and never moves a control to another row.

import CoreGraphics

enum ComposerWidthTier: Equatable, CaseIterable {
    /// Everything: context ring with its percentage, full labels.
    case wide
    /// The ring loses its percentage.
    case medium
    /// The approval chip keeps icon and tint but loses its name; the model name shortens.
    case narrow
    /// Context chips are icon-only, the thinking label goes, the model name shortens again.
    case compact

    /// Lower bounds of the card width in points, widest tier first.
    static let wideFloor: CGFloat = 720
    static let mediumFloor: CGFloat = 560
    static let narrowFloor: CGFloat = 420

    init(cardWidth: CGFloat) {
        if cardWidth >= Self.wideFloor {
            self = .wide
        } else if cardWidth >= Self.mediumFloor {
            self = .medium
        } else if cardWidth >= Self.narrowFloor {
            self = .narrow
        } else {
            self = .compact
        }
    }

    var showsModeLabel: Bool { self == .wide || self == .medium }
    var showsChipLabels: Bool { self != .compact }
    var showsThinkingLabel: Bool { self != .compact }

    /// Widest the model name may grow before it truncates.
    var modelNameMaxWidth: CGFloat {
        switch self {
        case .wide, .medium: return 220
        case .narrow: return 120
        case .compact: return 76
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
