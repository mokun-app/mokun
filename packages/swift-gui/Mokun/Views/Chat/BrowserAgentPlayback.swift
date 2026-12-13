import CoreGraphics
import Foundation

/// What the page area maps an intent through: the drawn frame inside the area, and the viewport it shows.
struct BrowserAgentGeometry: Equatable {
    var imageRect: CGRect
    var viewport: CGSize

    var isUsable: Bool { imageRect.width > 0 && imageRect.height > 0 && viewport.width > 0 && viewport.height > 0 }
}

/// An intent's target in the page area's points.
struct BrowserAgentTarget: Equatable {
    /// Where the arrow's tip rests.
    var hotspot: CGPoint
    /// The element's frame; nil for a point target or a scroll.
    var frame: CGRect?
    /// `drag`: where the arrow is carried to.
    var dragEnd: CGPoint?
}

/// Which intents the cursor plays, how it moves, and where it rests. Pure: the
/// runtime's `ageMs` is the only clock.
enum BrowserAgentPlayback {
    /// The cursor leaves this long after it arrived.
    static let idleFadeMs = 1_500
    static let glideRangeMs = 180...320
    /// The distance (points) at which the glide takes its longest.
    static let longGlideDistance: CGFloat = 600
    /// A glide with less left than this is not worth drawing: the arrow jumps.
    static let minimumGlideMs = 60

    enum Decision: Equatable {
        case play
        /// This seq already played.
        case played
        /// An older seq than the one played.
        case older
        /// Published so long ago that the cursor would already have left.
        case stale
    }

    static func decide(lastPlayed: Int?, intent: BrowserPaneAgentIntent) -> Decision {
        if let lastPlayed {
            if intent.seq == lastPlayed { return .played }
            if intent.seq < lastPlayed { return .older }
        }
        return intent.ageMs >= Double(idleFadeMs) ? .stale : .play
    }

    /// 180 ms for a short hop up to 320 ms for a long one.
    static func glideMs(distance: CGFloat) -> Int {
        let share = Double(min(max(distance / longGlideDistance, 0), 1))
        let span = glideRangeMs.upperBound - glideRangeMs.lowerBound
        return glideRangeMs.lowerBound + Int((Double(span) * share).rounded())
    }

    /// Milliseconds still to animate; 0 = jump. The action runs while the arrow
    /// glides, so what the runtime says has passed since the intent comes off the
    /// glide, and a newer intent arriving mid-glide jumps.
    static func animatedMs(distance: CGFloat, ageMs: Double, midGlide: Bool, reduceMotion: Bool) -> Int {
        if midGlide || reduceMotion { return 0 }
        let left = glideMs(distance: distance) - Int(ageMs.rounded())
        return left < minimumGlideMs ? 0 : left
    }

    /// The intent's target in the page area; nil while the geometry is not known.
    static func target(for intent: BrowserPaneAgentIntent, geometry: BrowserAgentGeometry) -> BrowserAgentTarget? {
        guard geometry.isUsable else { return nil }
        func local(_ region: BrowserPaneRegion) -> CGRect {
            BrowserPaneGeometry.localRect(
                viewportRect: region.cgRect, imageRect: geometry.imageRect, viewport: geometry.viewport)
        }
        func clamped(_ point: CGPoint) -> CGPoint {
            CGPoint(
                x: min(max(point.x, geometry.imageRect.minX), geometry.imageRect.maxX),
                y: min(max(point.y, geometry.imageRect.minY), geometry.imageRect.maxY))
        }
        let box = local(intent.rect)
        let center = CGPoint(x: box.midX, y: box.midY)
        var hotspot = center
        if intent.kind == .type, box.width > 0 {
            // Parked at the field's end, so the field itself stays readable.
            hotspot = CGPoint(x: box.maxX - min(box.width / 4, 16), y: box.midY)
        }
        let hasFrame = box.width >= 4 && box.height >= 4 && intent.kind != .scroll
        var dragEnd: CGPoint?
        if intent.kind == .drag, let to = intent.to {
            let end = local(to)
            dragEnd = clamped(CGPoint(x: end.midX, y: end.midY))
        }
        return BrowserAgentTarget(hotspot: clamped(hotspot), frame: hasFrame ? box : nil, dragEnd: dragEnd)
    }
}

/// Where the agent dock sits in the page area: at the bottom (above the DevTools
/// drawer), or at the top when it would cover the agent's target.
enum BrowserAgentDockLayout {
    enum Edge: Equatable { case bottom, top }

    static let margin: CGFloat = 12
    /// The gap kept between the dock and the target.
    static let clearance: CGFloat = 8

    static func frame(edge: Edge, dock: CGSize, area: CGSize, drawerHeight: CGFloat) -> CGRect {
        let x = (area.width - dock.width) / 2
        let y = edge == .top ? margin : area.height - drawerHeight - margin - dock.height
        return CGRect(x: x, y: y, width: dock.width, height: dock.height)
    }

    /// Bottom unless that would cover `avoiding`; top when that is free.
    static func edge(dock: CGSize, area: CGSize, drawerHeight: CGFloat, avoiding: CGRect?) -> Edge {
        guard let avoiding else { return .bottom }
        let zone = avoiding.insetBy(dx: -clearance, dy: -clearance)
        let bottom = frame(edge: .bottom, dock: dock, area: area, drawerHeight: drawerHeight)
        guard bottom.intersects(zone) else { return .bottom }
        let top = frame(edge: .top, dock: dock, area: area, drawerHeight: drawerHeight)
        return top.intersects(zone) ? .bottom : .top
    }

    /// What the dock must stay clear of: the target's frame or tip, and a drag's whole path.
    static func avoidance(_ target: BrowserAgentTarget, cursorReach: CGFloat) -> CGRect {
        var rect = target.frame ?? CGRect(origin: target.hotspot, size: .zero)
            .insetBy(dx: -cursorReach, dy: -cursorReach)
        if let end = target.dragEnd {
            rect = rect.union(CGRect(origin: end, size: .zero).insetBy(dx: -cursorReach, dy: -cursorReach))
        }
        return rect
    }
}

/// Who drives the page, when the dock shows at all.
enum BrowserAgentDockMode: Equatable {
    case acting
    case driving

    /// Nil while nobody acts: the dock is gone. The user driving outlasts the agent's action.
    static func of(_ state: BrowserPaneState?) -> BrowserAgentDockMode? {
        if state?.userDriving == true { return .driving }
        return state?.agentActing == true ? .acting : nil
    }
}

/// The dock's words: who drives, and what the agent does now.
enum BrowserAgentDockText {
    /// "Step 2 of 5" only where the runtime knows the total; the action's label otherwise.
    static func detail(step: BrowserPaneAgentIntent.Step?, label: String?) -> String? {
        let label = label?.trimmingCharacters(in: .whitespacesAndNewlines)
        let action = (label?.isEmpty == false) ? label : nil
        guard let step, step.total > 0 else { return action }
        let position = String(localized: "Step \(step.index) of \(step.total)")
        return action.map { "\(position) · \($0)" } ?? position
    }

    /// The runtime's label for the agent's last action, else the intent's verb.
    static func actionLabel(lastAction: BrowserPaneLastAction?, intent: BrowserPaneAgentIntent?) -> String? {
        if let lastAction, lastAction.actor == "agent", !lastAction.label.isEmpty { return lastAction.label }
        return intent?.kind.text
    }
}

extension BrowserAgentVerb {
    /// The cursor label's verb.
    var text: String {
        switch self {
        case .click: String(localized: "clicks")
        case .type: String(localized: "types")
        case .hover: String(localized: "hovers")
        case .drag: String(localized: "drags")
        case .scroll: String(localized: "scrolls")
        case .select: String(localized: "selects")
        }
    }
}
