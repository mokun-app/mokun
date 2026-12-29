// DesignGeneratingSketch.swift
// The drawing desk shown while a design page is being written: a sheet on
// which page layouts are sketched, filled, annotated and morphed
// into the next one, without ever blanking or resting. Pure: `frame(at:seed:)`
// turns a time into what to paint, so the view holds no animation state.
// Layouts are in DesignGeneratingCompositions.swift, stroke geometry in
// DesignGeneratingOutline.swift, the draw-on schedule in DesignGeneratingPlan.swift.

import CoreGraphics
import Foundation

enum DesignGeneratingSketch {
    enum Kind: Equatable { case block, bar, circle, ellipse, image, button, chart, cube, phone }

    enum Tone: Equatable {
        case outline, soft, panel, accent

        /// How much of its colour the shape's fill carries once filled.
        var fillLevel: Double {
            switch self {
            case .outline: return 0
            case .soft: return 0.55
            case .panel: return 0.9
            case .accent: return 0.24
            }
        }
    }

    struct Primitive: Equatable {
        let kind: Kind
        let rect: CGRect
        let tone: Tone
    }

    struct Guide: Equatable {
        enum Axis: Equatable { case vertical, horizontal }
        let axis: Axis
        let position: CGFloat
    }

    /// A measured span; the label is a bare number, never a word.
    struct Dimension: Equatable {
        let label: String
        let from: CGPoint
        let to: CGPoint
    }

    struct Composition: Equatable {
        let guides: [Guide]
        let primitives: [Primitive]
        let dimensions: [Dimension]
    }

    struct Frame: Equatable {
        struct Item: Equatable {
            let kind: Kind
            let rect: CGRect
            let tone: Tone
            /// Share of the outline drawn, 0…1.
            let draw: Double
            /// Share of the tone's fill shown, 0…1.
            let fill: Double
            let alpha: Double
            /// -1…1; breathes a chart's line.
            let pulse: Double
            /// Highlight position across a text bar (-0.25…1.25).
            let shimmer: Double
        }

        struct GuideMark: Equatable {
            let axis: Guide.Axis
            let position: CGFloat
            let extent: Double
            let alpha: Double
        }

        struct DimensionMark: Equatable {
            let label: String
            let from: CGPoint
            let to: CGPoint
            let alpha: Double
        }

        let guides: [GuideMark]
        let items: [Item]
        let dimensions: [DimensionMark]
    }

    /// How the sheet floats: all in points, `angle` in radians.
    struct Float: Equatable {
        let offset: CGSize
        let angle: Double
        /// Depth shift the layers apply in proportion to how near they are.
        let parallax: CGVector
    }

    /// One composition's turn on the sheet; the next one's morph and first strokes overlap its end.
    static let segmentDuration: TimeInterval = 11
    static let referenceAspect: CGFloat = 1.6
    /// A moment in the first segment when the sketch is fully drawn, filled and annotated.
    static let restingTime: TimeInterval = 9

    static let morphDuration = 2.4
    static let taskStart = 0.8
    static let taskEnd = segmentDuration - 2.6
    static let taskGap = 0.3

    static func composition(at index: Int, seed: Int, kind: PageKind = .unknown) -> Composition {
        let family = compositions(for: kind)
        return family[((index + seed) % family.count + family.count) % family.count]
    }

    /// The sheet inside a slot: about 80% of its width up to 960 pt, its shape following the slot's.
    static func sheetSize(in slot: CGSize) -> CGSize {
        guard slot.width > 0, slot.height > 0 else { return .zero }
        let aspect = max(1.3, min(1.9, slot.width * 0.8 / (slot.height * 0.72)))
        let width = min(slot.width * 0.8, 960, slot.height * 0.72 * aspect)
        return CGSize(width: width, height: width / aspect)
    }

    /// Where the sheet sits in a slot: centred, a little high so the caption fits under it.
    static func sheetRect(in slot: CGSize) -> CGRect {
        let size = sheetSize(in: slot)
        return CGRect(x: (slot.width - size.width) / 2, y: (slot.height - size.height) / 2 - 16, width: size.width, height: size.height)
    }

    /// The sheet's slow bob, sway and depth shift; every layer reads the same clock.
    static func float(at time: TimeInterval) -> Float {
        Float(
            offset: CGSize(width: 1.2 * sin(time * 0.25 + 1), height: 1.6 * sin(time * 0.33)),
            angle: 0.0035 * sin(time * 0.19 + 0.5),
            parallax: CGVector(dx: 4 * sin(time * 0.14), dy: 3 * cos(time * 0.17))
        )
    }

    /// `build` (0…1, from how much of the page is written) lets the draw-on of
    /// later shapes wait for it; the clock still finishes every shape in time.
    static func frame(
        at time: TimeInterval, seed: Int, aspect: CGFloat = referenceAspect, build: Double? = nil, kind: PageKind = .unknown
    ) -> Frame {
        let time = max(0, time)
        let segment = Int(time / segmentDuration)
        let u = time - Double(segment) * segmentDuration
        let plan = plan(segment: segment, seed: seed, aspect: aspect, kind: kind)
        return Frame(
            guides: guideMarks(previous: plan.previous?.guides ?? [], current: plan.current.guides, u: u),
            items: items(plan: plan, u: u, build: build),
            dimensions: plan.current.dimensions.enumerated().map { index, mark in
                let fadeIn = ease(clamp((u - 6.2 - 0.6 * Double(index)) / 1.1))
                let fadeOut = 1 - ease(clamp((u - (segmentDuration - 1.8)) / 1.4))
                return .init(label: mark.label, from: mark.from, to: mark.to, alpha: fadeIn * fadeOut)
            }
        )
    }

    // MARK: Items

    private static func items(plan: Plan, u: Double, build: Double?) -> [Frame.Item] {
        let time = Double(plan.segment) * segmentDuration + u
        let pulse = envelope(u) * sin(time * 2 * .pi / 6)
        var items: [Frame.Item] = []
        for index in 0..<max(plan.known, plan.current.primitives.count) {
            guard let rect = geometry(index: index, plan: plan, u: u) else { continue }
            let before = plan.before(index)
            let after = plan.after(index)
            let moved = morphProgress(index: index, u: u)
            let shimmer = fract(time * 0.2 - Double(index) * 0.11) * 1.5 - 0.25
            switch (before, after) {
            case let (before?, after?):
                let fillStart = 2.8 + Double(min(index, 14)) * 0.2
                let fill = u < fillStart
                    ? before.tone.fillLevel * (1 - moved)
                    : after.tone.fillLevel * ease(clamp((u - fillStart) / 1.1))
                let tone = u < fillStart ? before.tone : after.tone
                if before.kind == after.kind {
                    items.append(.init(kind: after.kind, rect: rect, tone: tone, draw: 1, fill: fill, alpha: 1, pulse: pulse, shimmer: shimmer))
                } else {
                    items.append(.init(kind: before.kind, rect: rect, tone: before.tone, draw: 1, fill: before.tone.fillLevel * (1 - moved), alpha: 1 - moved, pulse: pulse, shimmer: shimmer))
                    items.append(.init(kind: after.kind, rect: rect, tone: tone, draw: 1, fill: fill, alpha: moved, pulse: pulse, shimmer: shimmer))
                }
            case let (nil, after?):
                guard let task = plan.task(for: index) else { continue }
                let draw = rideProgress(task, plan: plan, u: u, build: build)
                let settled = clamp((draw - 0.7) / 0.3)
                let fill = after.tone.fillLevel * ease(clamp((u - task.end + 0.4) / 0.9)) * settled
                let alpha = clamp((u - task.start) / 0.5)
                items.append(.init(kind: after.kind, rect: rect, tone: after.tone, draw: draw, fill: fill, alpha: alpha, pulse: pulse, shimmer: shimmer))
            case let (before?, nil):
                items.append(.init(kind: before.kind, rect: rect, tone: before.tone, draw: 1, fill: before.tone.fillLevel, alpha: 1 - moved, pulse: 0, shimmer: shimmer))
            case (nil, nil):
                break
            }
        }
        return items
    }

    /// Where a shape is at `u`: morphed, popped in, or folding away, plus its own idle drift.
    static func geometry(index: Int, plan: Plan, u: Double) -> CGRect? {
        let moved = morphProgress(index: index, u: u)
        let time = Double(plan.segment) * segmentDuration + u
        let rect: CGRect
        switch (plan.before(index), plan.after(index)) {
        case let (before?, after?):
            rect = lerp(before.rect, after.rect, moved)
        case let (nil, after?):
            let start = plan.task(for: index)?.start ?? 0
            rect = scale(after.rect, by: 0.9 + 0.1 * backOut(clamp((u - start) / 1.4)))
        case let (before?, nil):
            guard moved < 1 else { return nil }
            rect = scale(before.rect, by: 1 - 0.35 * moved)
        case (nil, nil):
            return nil
        }
        return rect.offsetBy(dx: 0.0022 * sin(time * (0.3 + 0.04 * Double(index % 5)) + 1.7 * Double(index)),
                             dy: 0.0034 * sin(time * (0.25 + 0.04 * Double(index % 4)) + 2.3 * Double(index) + 1))
    }

    private static func morphProgress(index: Int, u: Double) -> Double {
        ease(clamp((u - Double(min(index, 12)) * 0.05) / morphDuration))
    }

    // MARK: Guides

    private static func guideMarks(previous: [Guide], current: [Guide], u: Double) -> [Frame.GuideMark] {
        let moved = ease(clamp(u / morphDuration))
        let resting = 0.35 + 0.65 * sin(Double.pi * clamp(u / segmentDuration))
        var marks: [Frame.GuideMark] = []
        for index in 0..<max(previous.count, current.count) {
            let before = index < previous.count ? previous[index] : nil
            let after = index < current.count ? current[index] : nil
            switch (before, after) {
            case let (before?, after?) where before.axis == after.axis:
                marks.append(.init(axis: after.axis, position: before.position + (after.position - before.position) * CGFloat(moved), extent: 1, alpha: resting))
            case let (before?, after?):
                marks.append(.init(axis: before.axis, position: before.position, extent: 1, alpha: 0.35 * (1 - moved)))
                marks.append(.init(axis: after.axis, position: after.position, extent: 1, alpha: resting * moved))
            case let (nil, after?):
                let extent = ease(clamp((u - 0.2 - 0.2 * Double(index)) / 1.6))
                marks.append(.init(axis: after.axis, position: after.position, extent: extent, alpha: resting))
            case let (before?, nil):
                if moved < 1 { marks.append(.init(axis: before.axis, position: before.position, extent: 1, alpha: 0.35 * (1 - moved))) }
            case (nil, nil):
                break
            }
        }
        return marks
    }

    // MARK: Timing

    /// Whether the written part of the page has reached a shape yet; the clock
    /// lets every shape through well before the segment is over.
    static func gate(ordinal: Int, of count: Int, build: Double?, u: Double) -> Double {
        guard let build else { return 1 }
        let share = Double(ordinal + 1) / Double(count)
        let reached = clamp((0.35 + 0.65 * clamp(build) - share) / 0.12 + 0.5)
        let overdue = ease(clamp((u - 6) / 2))
        return max(reached, overdue)
    }

    /// Rises from 0 to 1 and back over the part of a segment after the morph.
    private static func envelope(_ u: Double) -> Double {
        sin(Double.pi * clamp((u - morphDuration) / (segmentDuration - morphDuration)))
    }

    static func clamp(_ value: Double) -> Double { max(0, min(1, value)) }
    private static func fract(_ value: Double) -> Double { value - value.rounded(.down) }
    static func sine(_ x: Double) -> Double { 0.5 - 0.5 * cos(Double.pi * x) }
    static func ease(_ x: Double) -> Double { x < 0.5 ? 4 * x * x * x : 1 - pow(-2 * x + 2, 3) / 2 }

    /// Overshoots once and settles at 1: a shape popping into place.
    private static func backOut(_ x: Double) -> Double {
        let c = 1.2
        return 1 + (c + 1) * pow(x - 1, 3) + c * pow(x - 1, 2)
    }

    private static func lerp(_ a: CGRect, _ b: CGRect, _ t: Double) -> CGRect {
        let t = CGFloat(t)
        return CGRect(
            x: a.minX + (b.minX - a.minX) * t, y: a.minY + (b.minY - a.minY) * t,
            width: a.width + (b.width - a.width) * t, height: a.height + (b.height - a.height) * t
        )
    }

    private static func scale(_ rect: CGRect, by factor: Double) -> CGRect {
        let factor = CGFloat(factor)
        return CGRect(x: rect.midX - rect.width * factor / 2, y: rect.midY - rect.height * factor / 2, width: rect.width * factor, height: rect.height * factor)
    }
}
