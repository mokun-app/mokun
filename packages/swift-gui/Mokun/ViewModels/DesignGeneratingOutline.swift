// DesignGeneratingOutline.swift
// The strokes a sketch primitive is drawn with, in unit-sheet coordinates
// (x and y both 0…1 across the sheet). One geometry feeds the stroke, the
// and the fill, so the drawn stroke always lies on the shape being filled.

import CoreGraphics
import Foundation

struct DesignGeneratingOutline: Equatable {
    /// Open polylines, drawn in order; a closed shape repeats its first point.
    let strokes: [[CGPoint]]
    /// The area a soft fill covers.
    let fill: [CGPoint]
    /// Sheet width over height: lengths are measured in this corrected space so
    /// a stroke advances at an even visual speed whatever the sheet's shape.
    let aspect: CGFloat

    private func length(of stroke: [CGPoint]) -> CGFloat {
        zip(stroke, stroke.dropFirst()).reduce(0) { $0 + hypot(($1.1.x - $1.0.x) * aspect, $1.1.y - $1.0.y) }
    }

    /// The way along the strokes, the lifts between them included.
    var totalLength: CGFloat {
        strokes.reduce(0) { $0 + length(of: $1) } + zip(strokes, strokes.dropFirst()).reduce(0) { $0 + lift(from: $1.0, to: $1.1) }
    }

    private func lift(from stroke: [CGPoint], to next: [CGPoint]) -> CGFloat {
        guard let end = stroke.last, let start = next.first else { return 0 }
        return hypot((start.x - end.x) * aspect, start.y - end.y)
    }

    /// The strokes cut off after `fraction` (0…1) of their total length.
    func trimmed(to fraction: CGFloat) -> [[CGPoint]] { slice(from: 0, to: fraction) }

    /// The part of the strokes between two fractions (0…1) of their total length.
    private func slice(from lower: CGFloat, to upper: CGFloat) -> [[CGPoint]] {
        let total = totalLength
        let low = max(0, min(1, lower)) * total
        let high = max(0, min(1, upper)) * total
        guard high > low else { return [] }
        var offset: CGFloat = 0
        var result: [[CGPoint]] = []
        for (position, stroke) in strokes.enumerated() {
            if position > 0 { offset += lift(from: strokes[position - 1], to: stroke) }
            var piece: [CGPoint] = []
            for (a, b) in zip(stroke, stroke.dropFirst()) {
                let span = hypot((b.x - a.x) * aspect, b.y - a.y)
                let near = offset
                offset += span
                guard offset > low, near < high else {
                    if !piece.isEmpty { result.append(piece) }
                    piece = []
                    continue
                }
                let from = span > 0 ? max(low - near, 0) / span : 0
                let to = span > 0 ? min(high - near, span) / span : 1
                if piece.isEmpty { piece.append(Self.point(a, b, from)) }
                piece.append(Self.point(a, b, to))
            }
            if !piece.isEmpty { result.append(piece) }
        }
        return result
    }

    private static func point(_ a: CGPoint, _ b: CGPoint, _ t: CGFloat) -> CGPoint {
        t <= 0 ? a : t >= 1 ? b : CGPoint(x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t)
    }
}

extension DesignGeneratingOutline {
    /// The series a chart plots, as heights 0…1.
    static let chartSeries: [CGFloat] = [0.60, 0.45, 0.55, 0.30, 0.40, 0.20, 0.30, 0.12, 0.18]

    /// `pulse` (-1…1) breathes a chart's line; other kinds ignore it.
    static func make(kind: DesignGeneratingSketch.Kind, rect: CGRect, aspect: CGFloat, pulse: CGFloat = 0) -> Self {
        switch kind {
        case .block: return rounded(rect, aspect: aspect, round: 0.14)
        case .bar: return rounded(rect, aspect: aspect, round: 0.5)
        case .button: return rounded(rect, aspect: aspect, round: 0.32)
        case .phone: return phone(rect, aspect: aspect)
        case .image: return image(rect, aspect: aspect)
        case .circle:
            let width = rect.height / aspect
            return ellipse(CGRect(x: rect.midX - width / 2, y: rect.minY, width: width, height: rect.height), aspect: aspect)
        case .ellipse: return ellipse(rect, aspect: aspect)
        case .chart: return chart(rect, aspect: aspect, pulse: pulse)
        case .cube: return cube(rect, aspect: aspect)
        }
    }

    private static func rounded(_ rect: CGRect, aspect: CGFloat, round: CGFloat) -> Self {
        let ring = roundedRing(rect, aspect: aspect, round: round)
        return Self(strokes: [ring], fill: ring, aspect: aspect)
    }

    /// A rounded rectangle walked clockwise from just after its top-left corner;
    /// `round` is the corner radius as a share of the shorter side.
    private static func roundedRing(_ rect: CGRect, aspect: CGFloat, round: CGFloat) -> [CGPoint] {
        let radiusY = min(rect.width * aspect, rect.height) * round
        let radiusX = radiusY / aspect
        let corners: [(center: CGPoint, start: CGFloat)] = [
            (CGPoint(x: rect.maxX - radiusX, y: rect.minY + radiusY), -.pi / 2),
            (CGPoint(x: rect.maxX - radiusX, y: rect.maxY - radiusY), 0),
            (CGPoint(x: rect.minX + radiusX, y: rect.maxY - radiusY), .pi / 2),
            (CGPoint(x: rect.minX + radiusX, y: rect.minY + radiusY), .pi)
        ]
        var ring: [CGPoint] = []
        for corner in corners {
            for step in 0...4 {
                let angle = corner.start + CGFloat(step) / 4 * (.pi / 2)
                ring.append(CGPoint(x: corner.center.x + cos(angle) * radiusX, y: corner.center.y + sin(angle) * radiusY))
            }
        }
        ring.append(ring[0])
        return ring
    }

    private static func ellipse(_ rect: CGRect, aspect: CGFloat) -> Self {
        let ring = (0...36).map { step -> CGPoint in
            let angle = CGFloat(step) / 36 * 2 * .pi - .pi / 2
            return CGPoint(x: rect.midX + cos(angle) * rect.width / 2, y: rect.midY + sin(angle) * rect.height / 2)
        }
        return Self(strokes: [ring], fill: ring, aspect: aspect)
    }

    private static func image(_ rect: CGRect, aspect: CGFloat) -> Self {
        let ring = roundedRing(rect, aspect: aspect, round: 0.06)
        let strokes = [
            ring,
            [CGPoint(x: rect.minX, y: rect.minY), CGPoint(x: rect.maxX, y: rect.maxY)],
            [CGPoint(x: rect.maxX, y: rect.minY), CGPoint(x: rect.minX, y: rect.maxY)]
        ]
        return Self(strokes: strokes, fill: ring, aspect: aspect)
    }

    private static func phone(_ rect: CGRect, aspect: CGFloat) -> Self {
        let ring = roundedRing(rect, aspect: aspect, round: 0.2)
        let speaker = [
            CGPoint(x: rect.midX - rect.width * 0.14, y: rect.minY + rect.height * 0.03),
            CGPoint(x: rect.midX + rect.width * 0.14, y: rect.minY + rect.height * 0.03)
        ]
        return Self(strokes: [ring, speaker], fill: ring, aspect: aspect)
    }

    private static func chart(_ rect: CGRect, aspect: CGFloat, pulse: CGFloat) -> Self {
        let axes = [
            CGPoint(x: rect.minX, y: rect.minY),
            CGPoint(x: rect.minX, y: rect.maxY),
            CGPoint(x: rect.maxX, y: rect.maxY)
        ]
        let last = CGFloat(chartSeries.count - 1)
        let line = chartSeries.enumerated().map { index, value -> CGPoint in
            let wobble = pulse * 0.025 * cos(CGFloat(index) * 1.7)
            return CGPoint(
                x: rect.minX + rect.width * (0.04 + 0.96 * CGFloat(index) / last),
                y: rect.minY + rect.height * (0.06 + 0.88 * (1 - value) + wobble)
            )
        }
        let area = line + [CGPoint(x: rect.maxX, y: rect.maxY), CGPoint(x: line[0].x, y: rect.maxY)]
        return Self(strokes: [axes, line], fill: area, aspect: aspect)
    }

    /// An isometric box: hexagon silhouette plus the three inner edges.
    private static func cube(_ rect: CGRect, aspect: CGFloat) -> Self {
        let top = CGPoint(x: rect.midX, y: rect.minY)
        let upperRight = CGPoint(x: rect.maxX, y: rect.minY + rect.height * 0.25)
        let lowerRight = CGPoint(x: rect.maxX, y: rect.minY + rect.height * 0.75)
        let bottom = CGPoint(x: rect.midX, y: rect.maxY)
        let lowerLeft = CGPoint(x: rect.minX, y: rect.minY + rect.height * 0.75)
        let upperLeft = CGPoint(x: rect.minX, y: rect.minY + rect.height * 0.25)
        let center = CGPoint(x: rect.midX, y: rect.midY)
        let hull = [top, upperRight, lowerRight, bottom, lowerLeft, upperLeft, top]
        return Self(strokes: [hull, [upperLeft, center, upperRight], [center, bottom]], fill: hull, aspect: aspect)
    }
}
