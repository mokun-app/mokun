// DesignGeneratingPlan.swift
// When each new shape of a segment is drawn on. The schedule is a pure
// function of the segment, so the sketch stays a pure function of time.

import CoreGraphics
import Foundation
import Synchronization

extension DesignGeneratingSketch {
    /// One stretch of a segment in which a shape new to it is drawn on.
    struct Task: Equatable {
        let index: Int
        /// Position among the shapes new to this segment.
        let ordinal: Int
        let start: Double
        let end: Double
    }

    /// A segment's compositions and the draw-on schedule over them.
    struct Plan {
        let segment: Int
        let current: Composition
        let previous: Composition?
        let tasks: [Task]

        /// Shapes that carried over from the previous composition.
        var known: Int { previous?.primitives.count ?? 0 }
        var appearing: Int { max(0, current.primitives.count - known) }

        func before(_ index: Int) -> Primitive? {
            previous.flatMap { index < $0.primitives.count ? $0.primitives[index] : nil }
        }

        func after(_ index: Int) -> Primitive? {
            index < current.primitives.count ? current.primitives[index] : nil
        }

        func task(for index: Int) -> Task? { tasks.first { $0.index == index } }
    }

    private struct PlanKey: Hashable {
        let segment: Int
        let seed: Int
        let aspect: Int
        let kind: PageKind
    }

    private static let plans = Mutex<[PlanKey: Plan]>([:])

    static func plan(segment: Int, seed: Int, aspect: CGFloat, kind: PageKind = .unknown) -> Plan {
        let key = PlanKey(segment: segment, seed: seed, aspect: Int(aspect * 1000), kind: kind)
        if let cached = plans.withLock({ $0[key] }) { return cached }
        let plan = makePlan(segment: segment, seed: seed, aspect: aspect, kind: kind)
        plans.withLock {
            if $0.count > 96 { $0.removeAll() }
            $0[key] = plan
        }
        return plan
    }

    /// The shapes new to a segment are drawn on in order at a hand's pace, unless there is too much
    /// to draw; the time left over becomes the gap between them.
    private static func makePlan(segment: Int, seed: Int, aspect: CGFloat, kind: PageKind) -> Plan {
        let current = composition(at: segment, seed: seed, kind: kind)
        let previous = segment > 0 ? composition(at: segment - 1, seed: seed, kind: kind) : nil
        let known = min(previous?.primitives.count ?? 0, current.primitives.count)
        let order = Array(known..<current.primitives.count)
        let natural = order.map { index -> Double in
            let primitive = current.primitives[index]
            let outline = DesignGeneratingOutline.make(kind: primitive.kind, rect: primitive.rect, aspect: aspect)
            return max(0.22, Double(outline.totalLength) / 1.7)
        }
        let budget = taskEnd - taskStart
        let scale = min(1, (budget - taskGap * Double(max(order.count - 1, 0))) / max(natural.reduce(0, +), 0.001))
        let rides = natural.map { $0 * scale }
        let gap = order.count > 1 ? (budget - rides.reduce(0, +)) / Double(order.count - 1) : 0
        var cursor = taskStart
        var tasks: [Task] = []
        for (position, index) in order.enumerated() {
            tasks.append(Task(index: index, ordinal: position, start: cursor, end: cursor + rides[position]))
            cursor += rides[position] + gap
        }
        return Plan(segment: segment, current: current, previous: previous, tasks: tasks)
    }

    /// How far a new shape is drawn: the build gate and the stroke's ease.
    static func rideProgress(_ task: Task, plan: Plan, u: Double, build: Double?) -> Double {
        let window = clamp((u - task.start) / (task.end - task.start))
        return gate(ordinal: task.ordinal, of: plan.appearing, build: build, u: u) * sine(window)
    }
}
