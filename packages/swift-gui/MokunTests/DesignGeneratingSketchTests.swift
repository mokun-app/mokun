import XCTest
@testable import Mokun

/// The generating stage's drawing desk: frames are a pure function of time, the
/// sketch never blanks or jumps between compositions, and every value stays in
/// range. The painting itself is not tested here.
final class DesignGeneratingSketchTests: XCTestCase {
    private typealias Sketch = DesignGeneratingSketch
    private let unit = CGRect(x: -1e-6, y: -1e-6, width: 1 + 2e-6, height: 1 + 2e-6)
    private let seeds = [0, 1, 4, 7]
    private let aspects: [CGFloat] = [1.3, 1.6, 1.9]

    private func samples(until end: Double = 80, every step: Double = 0.25) -> [Double] {
        Array(stride(from: 0.0, to: end, by: step))
    }

    // MARK: Determinism and ranges

    func testAFrameIsAPureFunctionOfTimeAndSeed() {
        for seed in seeds {
            for t in samples(until: 30, every: 0.7) {
                XCTAssertEqual(Sketch.frame(at: t, seed: seed), Sketch.frame(at: t, seed: seed))
            }
        }
        XCTAssertNotEqual(Sketch.frame(at: 20, seed: 0), Sketch.frame(at: 20, seed: 1))
    }

    func testProgressAndOpacityStayInRange() {
        for seed in seeds {
            for t in samples() {
                let frame = Sketch.frame(at: t, seed: seed, build: t.truncatingRemainder(dividingBy: 2) < 1 ? 0.3 : nil)
                for item in frame.items {
                    for value in [item.draw, item.fill, item.alpha] {
                        XCTAssertTrue((0...1).contains(value), "t=\(t) \(item)")
                    }
                    XCTAssertTrue((-1...1).contains(item.pulse))
                    XCTAssertTrue((-0.25...1.25).contains(item.shimmer))
                }
                for guide in frame.guides {
                    XCTAssertTrue((0...1).contains(guide.alpha) && (0...1).contains(guide.extent), "t=\(t)")
                }
                for mark in frame.dimensions { XCTAssertTrue((0...1).contains(mark.alpha), "t=\(t)") }
            }
        }
    }

    func testEverythingStaysInsideTheSheet() {
        for aspect in aspects {
            for t in samples(until: 45) {
                let frame = Sketch.frame(at: t, seed: 2, aspect: aspect)
                for item in frame.items {
                    XCTAssertTrue(unit.contains(item.rect), "t=\(t) \(item.rect)")
                    let outline = DesignGeneratingOutline.make(kind: item.kind, rect: item.rect, aspect: aspect, pulse: CGFloat(item.pulse))
                    for point in outline.strokes.joined() + outline.fill {
                        XCTAssertTrue(unit.contains(point), "t=\(t) \(item.kind) \(point) aspect \(aspect)")
                    }
                }
                for guide in frame.guides { XCTAssertTrue((0...1).contains(guide.position)) }
                for mark in frame.dimensions {
                    XCTAssertTrue(unit.contains(mark.from) && unit.contains(mark.to), mark.label)
                }
            }
        }
    }

    func testDimensionLabelsAreBareNumbers() {
        for kind in Sketch.PageKind.allCases {
            for mark in Sketch.compositions(for: kind).flatMap(\.dimensions) { XCTAssertNotNil(Int(mark.label), mark.label) }
        }
    }

    // MARK: Kinds

    private func shapes(_ kind: Sketch.PageKind) -> Set<String> {
        Set(Sketch.compositions(for: kind).flatMap(\.primitives).map { "\($0.kind)" })
    }

    func testEachOutputTypeDrawsItsOwnKind() {
        XCTAssertEqual(Sketch.PageKind(outputType: "app_mockup"), .screens)
        XCTAssertEqual(Sketch.PageKind(outputType: "website"), .website)
        XCTAssertEqual(Sketch.PageKind(outputType: "deck"), .slides)
        XCTAssertEqual(Sketch.PageKind(outputType: "auto"), .unknown)
        XCTAssertEqual(Sketch.PageKind(outputType: nil), .unknown)
        XCTAssertTrue(shapes(.screens).contains("phone"))
        for kind in Sketch.PageKind.allCases where kind != .screens { XCTAssertFalse(shapes(kind).contains("phone"), "\(kind)") }
        for kind in Sketch.PageKind.allCases where kind != .dashboard { XCTAssertFalse(shapes(kind).contains("chart"), "\(kind)") }
        for kind in Sketch.PageKind.allCases where kind != .object { XCTAssertFalse(shapes(kind).contains("cube"), "\(kind)") }
    }

    func testAnUnknownTypeClaimsNothing() {
        XCTAssertTrue(shapes(.unknown).isSubset(of: ["bar", "block"]))
    }

    func testEveryKindStaysInsideTheSheet() {
        for kind in Sketch.PageKind.allCases {
            for t in samples(until: 30) {
                let frame = Sketch.frame(at: t, seed: 1, kind: kind)
                for item in frame.items { XCTAssertTrue(unit.contains(item.rect), "\(kind) t=\(t) \(item.rect)") }
            }
        }
    }

    // MARK: Phases

    private func firstSegmentTask(_ ordinal: Int, seed: Int = 0) -> Sketch.Task {
        Sketch.plan(segment: 0, seed: seed, aspect: Sketch.referenceAspect).tasks[ordinal]
    }

    func testTheSheetStartsBlankAndRestsFullyDrawn() {
        XCTAssertTrue(Sketch.frame(at: 0.2, seed: 0).items.allSatisfy { $0.draw == 0 })
        for seed in seeds {
            let frame = Sketch.frame(at: Sketch.restingTime, seed: seed)
            XCTAssertEqual(frame.items.count, Sketch.composition(at: 0, seed: seed).primitives.count)
            XCTAssertTrue(frame.items.allSatisfy { $0.draw == 1 && $0.alpha == 1 && abs($0.fill - $0.tone.fillLevel) < 1e-9 }, "seed \(seed)")
            XCTAssertTrue(frame.dimensions.allSatisfy { $0.alpha > 0.9 })
        }
    }

    func testShapesDrawOnOneAfterAnother() {
        let task = firstSegmentTask(3)
        let progress = Sketch.frame(at: (task.start + task.end) / 2, seed: 0).items.map(\.draw)
        XCTAssertGreaterThan(progress.first ?? 0, progress.last ?? 1)
        XCTAssertTrue(progress.contains { $0 > 0 && $0 < 1 })
    }

    func testShapesPopInWithAnOvershoot() {
        let task = firstSegmentTask(2)
        let base = Sketch.composition(at: 0, seed: 0).primitives[task.index].rect
        let early = Sketch.frame(at: task.start, seed: 0).items[task.index].rect
        let popping = Sketch.frame(at: task.start + 0.9, seed: 0).items[task.index].rect
        XCTAssertLessThan(early.width, base.width)
        XCTAssertGreaterThan(popping.width, base.width)
        XCTAssertEqual(Sketch.frame(at: Sketch.restingTime, seed: 0).items[task.index].rect.width, base.width, accuracy: 1e-9)
    }

    func testOnlyShapesNewToASegmentAreScheduled() {
        for segment in 0..<8 {
            let plan = Sketch.plan(segment: segment, seed: 0, aspect: Sketch.referenceAspect)
            XCTAssertEqual(plan.tasks.map(\.index), Array(plan.known..<(plan.known + plan.appearing)), "segment \(segment)")
            XCTAssertEqual(plan.tasks.map(\.ordinal), Array(0..<plan.appearing))
            XCTAssertTrue(plan.tasks.allSatisfy { $0.start >= Sketch.taskStart && $0.end <= Sketch.taskEnd + 1e-9 })
        }
    }

    func testDimensionsAppearOnlyAfterTheSketchIsFilled() {
        XCTAssertTrue(Sketch.frame(at: 5, seed: 0).dimensions.allSatisfy { $0.alpha == 0 })
    }

    func testTheClockOverridesALateBuild() {
        let t = firstSegmentTask(6).start
        let waiting = Sketch.frame(at: t, seed: 0, build: 0)
        let free = Sketch.frame(at: t, seed: 0)
        XCTAssertLessThan(waiting.items.map(\.draw).reduce(0, +), free.items.map(\.draw).reduce(0, +) + 1e-9)
        XCTAssertTrue(Sketch.frame(at: 8.6, seed: 0, build: 0).items.allSatisfy { $0.draw == 1 })
    }

    // MARK: Liveliness

    /// How much changed between two frames: every shape's move, draw and fill and every guide's fade.
    private func change(_ a: Sketch.Frame, _ b: Sketch.Frame) -> Double {
        var total = 0.0
        for (x, y) in zip(a.guides, b.guides) { total += abs(x.alpha - y.alpha) + Double(abs(x.position - y.position)) }
        guard a.items.count == b.items.count else { return total + 1 }
        for (x, y) in zip(a.items, b.items) {
            total += Double(abs(x.rect.minX - y.rect.minX) + abs(x.rect.minY - y.rect.minY) + abs(x.rect.width - y.rect.width))
            total += abs(x.draw - y.draw) + abs(x.fill - y.fill)
        }
        return total
    }

    func testNothingRestsOverAFullCycle() {
        let cycle = Double(Sketch.compositions(for: .unknown).count) * Sketch.segmentDuration
        for seed in [0, 3] {
            var previous = Sketch.frame(at: 0, seed: seed)
            for t in stride(from: 0.25, through: cycle + Sketch.segmentDuration, by: 0.25) {
                let frame = Sketch.frame(at: t, seed: seed)
                XCTAssertGreaterThan(change(previous, frame), 0.004, "seed \(seed) t=\(t)")
                previous = frame
            }
        }
    }

    func testTheSheetFloats() {
        let floats = samples(until: 30, every: 1.3).map { Sketch.float(at: $0) }
        XCTAssertTrue(floats.allSatisfy { abs($0.offset.height) <= 1.6 && abs($0.angle) <= 0.0036 && abs($0.parallax.dx) <= 4 })
        XCTAssertGreaterThan(Set(floats.map(\.offset.height)).count, 10)
    }

    // MARK: Continuity and looping

    private func visible(_ frame: Sketch.Frame) -> [Sketch.Frame.Item] {
        frame.items.filter { $0.alpha > 0.001 && $0.draw > 0.001 }
            .sorted { ($0.rect.minX, $0.rect.minY, $0.rect.width) < ($1.rect.minX, $1.rect.minY, $1.rect.width) }
    }

    func testMorphIsContinuousAcrossSegmentBoundaries() {
        let epsilon = 1e-4
        for seed in seeds {
            for segment in 1...12 {
                let boundary = Double(segment) * Sketch.segmentDuration
                let before = Sketch.frame(at: boundary - epsilon, seed: seed)
                let after = Sketch.frame(at: boundary + epsilon, seed: seed)
                let (a, b) = (visible(before), visible(after))
                XCTAssertEqual(a.count, b.count, "segment \(segment) seed \(seed)")
                for (x, y) in zip(a, b) {
                    XCTAssertEqual(x.kind, y.kind)
                    XCTAssertEqual(x.rect.minX, y.rect.minX, accuracy: 0.005)
                    XCTAssertEqual(x.rect.minY, y.rect.minY, accuracy: 0.005)
                    XCTAssertEqual(x.rect.width, y.rect.width, accuracy: 0.005)
                    XCTAssertEqual(x.fill, y.fill, accuracy: 0.01)
                    XCTAssertEqual(x.alpha, y.alpha, accuracy: 0.01)
                    XCTAssertEqual(x.draw, y.draw, accuracy: 0.01)
                }
                let lines = { (frame: Sketch.Frame) in frame.guides.filter { $0.alpha > 0.001 && $0.extent > 0.001 }.count }
                XCTAssertEqual(lines(before), lines(after), "guides, segment \(segment) seed \(seed)")
                XCTAssertEqual(before.dimensions.map(\.alpha).max() ?? 0, after.dimensions.map(\.alpha).max() ?? 0, accuracy: 0.01)
            }
        }
    }

    func testTheSheetNeverBlanksBetweenCompositions() {
        for t in samples(until: 60, every: 0.1) where t > 1 {
            XCTAssertFalse(visible(Sketch.frame(at: t, seed: 3)).isEmpty, "t=\(t)")
        }
    }

    func testTheCycleLoops() {
        let count = Sketch.compositions(for: .unknown).count
        for seed in seeds {
            XCTAssertEqual(Sketch.composition(at: 2, seed: seed), Sketch.composition(at: 2 + count, seed: seed))
            XCTAssertEqual(Sketch.composition(at: -1, seed: seed), Sketch.composition(at: count - 1, seed: seed))
        }
        let period = Double(count) * Sketch.segmentDuration
        for t in [17.75, 23.7, 33.8, 43.15] {
            let (a, b) = (Sketch.frame(at: t, seed: 1), Sketch.frame(at: t + period, seed: 1))
            XCTAssertEqual(a.items.count, b.items.count)
            for (x, y) in zip(a.items, b.items) {
                XCTAssertEqual(x.rect.minX, y.rect.minX, accuracy: 0.01)
                XCTAssertEqual(x.draw, y.draw, accuracy: 1e-9)
                XCTAssertEqual(x.fill, y.fill, accuracy: 1e-9)
            }
            XCTAssertEqual(a.guides.map(\.axis), b.guides.map(\.axis))
            for (x, y) in zip(a.guides, b.guides) {
                XCTAssertEqual(x.position, y.position, accuracy: 1e-9)
                XCTAssertEqual(x.alpha, y.alpha, accuracy: 1e-9)
                XCTAssertEqual(x.extent, y.extent, accuracy: 1e-9)
            }
        }
    }

    func testTheSeedRotatesTheOrder() {
        XCTAssertNotEqual(Sketch.composition(at: 0, seed: 0), Sketch.composition(at: 0, seed: 1))
        XCTAssertEqual(Sketch.composition(at: 0, seed: 1), Sketch.composition(at: 1, seed: 0))
    }

    // MARK: Sheet and outlines

    func testSheetSizeFollowsTheSlot() {
        XCTAssertEqual(Sketch.sheetSize(in: .zero), .zero)
        let wide = Sketch.sheetSize(in: CGSize(width: 2400, height: 900))
        XCTAssertLessThanOrEqual(wide.width, 960)
        let narrow = Sketch.sheetSize(in: CGSize(width: 500, height: 700))
        XCTAssertEqual(narrow.width, 400, accuracy: 0.001)
        for slot in [CGSize(width: 500, height: 700), CGSize(width: 1400, height: 800), CGSize(width: 900, height: 300)] {
            let size = Sketch.sheetSize(in: slot)
            XCTAssertTrue((1.3...1.9).contains(size.width / size.height), "\(slot)")
            XCTAssertLessThanOrEqual(size.height, slot.height * 0.72 + 0.001)
        }
        let rect = Sketch.sheetRect(in: CGSize(width: 1000, height: 700))
        XCTAssertEqual(rect.midX, 500, accuracy: 0.001)
    }

    func testTrimmingStopsWhereTheFractionSays() {
        let outline = DesignGeneratingOutline.make(kind: .block, rect: CGRect(x: 0.2, y: 0.2, width: 0.4, height: 0.3), aspect: 1.6)
        XCTAssertEqual(outline.trimmed(to: 1), outline.strokes)
        XCTAssertTrue(outline.trimmed(to: 0).isEmpty)
        let half = outline.trimmed(to: 0.5)
        XCTAssertEqual(half.count, 1)
        XCTAssertLessThan(half[0].count, outline.strokes[0].count)
        let image = DesignGeneratingOutline.make(kind: .image, rect: CGRect(x: 0, y: 0, width: 0.5, height: 0.5), aspect: 1.6)
        XCTAssertEqual(image.strokes.count, 3)
        XCTAssertEqual(image.trimmed(to: 0.999).count, 3)
    }
}
