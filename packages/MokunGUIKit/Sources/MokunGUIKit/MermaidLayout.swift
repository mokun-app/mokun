import Foundation

/// A diagram's natural size: the SVG viewBox, in CSS pixels.
public struct MermaidSize: Equatable, Hashable, Sendable {
    public var width: Double
    public var height: Double

    public init(width: Double, height: Double) {
        self.width = width
        self.height = height
    }

    /// False for a degenerate viewBox: no layout policy divides by it.
    public var isUsable: Bool { width.isFinite && height.isFinite && width > 0 && height > 0 }

    func scaled(by factor: Double) -> MermaidSize {
        MermaidSize(width: width * factor, height: height * factor)
    }
}

/// How an inline diagram sits in the chat column.
public struct MermaidInlineLayout: Equatable, Sendable {
    /// Applied to the natural size; `1` means Mermaid's own 16 px labels.
    public let scale: Double
    /// Real layout size of the drawing — set as width/height, never a transform.
    public let renderedSize: MermaidSize
    /// The drawing is wider than the column: the block pans horizontally.
    public let overflowsHorizontally: Bool
}

/// Height of an inline block after the viewport cap.
public struct MermaidBlockHeight: Equatable, Sendable {
    public let height: Double
    /// Content is taller than the cap and the block shows only its top.
    public let isClipped: Bool
    /// The "Show all" / "Show less" control is offered.
    public let canToggle: Bool
}

/// Which edges of a panning block hide more content.
public struct MermaidEdgeFade: Equatable, Sendable {
    public let leading: Bool
    public let trailing: Bool
}

/// Where a document sits along one axis of the viewer.
public struct MermaidAxisLayout: Equatable, Sendable {
    /// Scrollable length: the drawing plus its inset, or the viewport when smaller.
    public let documentLength: Double
    /// Offset of the drawing's leading edge inside the document.
    public let origin: Double
}

/// Pure sizing policy for Mermaid diagrams, identical on every client. Clients
/// own measuring (available width, viewport height) and drawing; numbers that
/// decide how big a diagram is live here only.
public enum MermaidLayout {
    /// Label size the theme draws at, in CSS pixels (`MermaidTheme` `fontSize`).
    /// @provenance design — one step under body text, so diagrams read as figures, not prose.
    public static let diagramFontSize: Double = 14

    /// Smallest label size an inline diagram may be scaled to.
    /// @provenance design — below 12 px labels stop being comfortably legible.
    public static let minLegibleLabelSize: Double = 12

    /// Smallest inline scale: labels never drop below `minLegibleLabelSize`; under it the
    /// block pans instead of shrinking.
    public static let inlineScaleFloor: Double = minLegibleLabelSize / diagramFontSize

    /// Share of the visible chat height an inline block may take before it clips.
    /// @provenance design — a diagram never pushes the message that follows it a screen away.
    public static let heightCapFraction: Double = 0.7

    /// Fitted viewer scale ceiling. @provenance design — a small diagram opens at most twice
    /// its size instead of filling the screen with blown-up strokes.
    public static let viewerFitCeiling: Double = 2

    /// Viewer zoom range. @provenance design — 0.2 shows a very large diagram whole,
    /// 6 reads the smallest edge label.
    public static let zoomRange: ClosedRange<Double> = 0.2...6

    /// One +/- button press. @provenance design — about three presses from fit to 100 %.
    public static let zoomButtonFactor: Double = 1.25

    /// Longest raster side of a PNG export. @provenance cap — WebKit and Core Graphics
    /// refuse far larger bitmaps; the cap only bounds a runaway export.
    public static let maxExportPixels: Double = 8_192

    /// Fit to the column, never above 1, never below the floor.
    /// An unmeasured column (`availableWidth <= 0`) yields the natural size.
    public static func inline(natural: MermaidSize, availableWidth: Double) -> MermaidInlineLayout {
        guard natural.isUsable, availableWidth.isFinite, availableWidth > 0 else {
            return MermaidInlineLayout(scale: 1, renderedSize: natural, overflowsHorizontally: false)
        }
        let fitted = min(1, availableWidth / natural.width)
        let scale = max(fitted, inlineScaleFloor)
        let size = natural.scaled(by: scale)
        return MermaidInlineLayout(
            scale: scale,
            renderedSize: size,
            overflowsHorizontally: size.width > availableWidth + 0.5
        )
    }

    /// Clip a block at `heightCapFraction` of the visible chat height. An unmeasured
    /// viewport (`<= 0`) applies no cap.
    public static func height(
        contentHeight: Double,
        viewportHeight: Double,
        isExpanded: Bool
    ) -> MermaidBlockHeight {
        guard viewportHeight.isFinite, viewportHeight > 0 else {
            return MermaidBlockHeight(height: contentHeight, isClipped: false, canToggle: false)
        }
        let cap = viewportHeight * heightCapFraction
        guard contentHeight > cap else {
            return MermaidBlockHeight(height: contentHeight, isClipped: false, canToggle: false)
        }
        return MermaidBlockHeight(
            height: isExpanded ? contentHeight : cap,
            isClipped: !isExpanded,
            canToggle: true
        )
    }

    /// Edge fades for a horizontally panning block.
    public static func edgeFade(offset: Double, viewportWidth: Double, contentWidth: Double) -> MermaidEdgeFade {
        MermaidEdgeFade(
            leading: offset > 1,
            trailing: offset + viewportWidth < contentWidth - 1
        )
    }

    /// Viewer opening scale: the whole diagram in view, at most `viewerFitCeiling`.
    public static func viewerFit(natural: MermaidSize, available: MermaidSize) -> Double {
        guard natural.isUsable, available.isUsable else { return 1 }
        let fitted = min(available.width / natural.width, available.height / natural.height, viewerFitCeiling)
        return clampZoom(fitted)
    }

    public static func clampZoom(_ scale: Double) -> Double {
        guard scale.isFinite else { return 1 }
        return min(max(scale, zoomRange.lowerBound), zoomRange.upperBound)
    }

    /// Scale after a +/- press (`direction` > 0 zooms in).
    public static func steppedZoom(from scale: Double, direction: Int) -> Double {
        clampZoom(direction >= 0 ? scale * zoomButtonFactor : scale / zoomButtonFactor)
    }

    /// Placement along one viewer axis: the drawing is centred while it is smaller
    /// than the viewport and `inset` away from the edges once it is larger.
    public static func viewerAxis(drawing: Double, viewport: Double, inset: Double) -> MermaidAxisLayout {
        let padded = drawing + 2 * inset
        guard padded < viewport else { return MermaidAxisLayout(documentLength: padded, origin: inset) }
        return MermaidAxisLayout(documentLength: viewport, origin: (viewport - drawing) / 2)
    }

    /// Scroll offset after a zoom that keeps the diagram point under `anchor`
    /// (a viewport coordinate) where it was. `natural` is the diagram's length on this
    /// axis; the result is clamped to the new document.
    public static func zoomedOffset(
        offset: Double,
        anchor: Double,
        natural: Double,
        old: (scale: Double, axis: MermaidAxisLayout),
        new: (scale: Double, axis: MermaidAxisLayout),
        viewport: Double
    ) -> Double {
        guard natural > 0, old.scale > 0 else { return 0 }
        let local = (offset + anchor - old.axis.origin) / old.scale
        let target = new.axis.origin + local * new.scale - anchor
        return min(max(target, 0), max(0, new.axis.documentLength - viewport))
    }

    /// Pixel scale of a PNG export: 2x, lowered only when the longest side would pass `maxExportPixels`.
    public static func exportPixelScale(natural: MermaidSize, requested: Double = 2) -> Double {
        guard natural.isUsable else { return requested }
        return min(requested, maxExportPixels / max(natural.width, natural.height))
    }
}
