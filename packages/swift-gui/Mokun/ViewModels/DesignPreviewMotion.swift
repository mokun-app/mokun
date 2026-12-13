// DesignPreviewMotion.swift
// A motion page's film as the Design preview's page agent reports it
// (`motion { duration, scenes, time, playing }`, seconds; fixture
// `contracts/design-preview-agent.json`) and what the Mac does with it: the
// transport bar's state, the throttled seek a drag sends (`motionGo`) and the
// moment a comment pin carries (`at`, `scene`). Everything decoded here is
// page data, read as tolerantly as the runtime's `parseDesignPreviewMotionState`.
// Mirrors that function and `designPreviewMotionSceneAt`.

import Foundation

/// A named point in the film (the motion kit's `scene:<id>` label), seconds.
struct DesignMotionScene: Equatable {
    let id: String
    let at: Double
}

/// Where a comment pin was placed in the film: the time and the scene it falls in.
struct DesignMotionMoment: Equatable {
    let at: Double
    let scene: String?

    /// "0:03.2 · hook" — the time, then the scene when there is one.
    var caption: String {
        scene.map { "\(DesignMotionClock.text(at)) · \($0)" } ?? DesignMotionClock.text(at)
    }

    /// The `at` / `scene` fields of an `updateArtifactComments` add op.
    var wireValue: [String: Any] {
        var value: [String: Any] = ["at": (at * 1000).rounded() / 1000]
        if let scene { value["scene"] = scene }
        return value
    }

    /// The moment of a stored pin; nil for a pin without a valid `at`.
    static func decode(at: Any?, scene: Any?) -> DesignMotionMoment? {
        guard let seconds = DesignPreviewWire.number(at), seconds >= 0 else { return nil }
        let name = (scene as? String).flatMap { $0.isEmpty ? nil : $0 }
        return DesignMotionMoment(at: seconds, scene: name)
    }
}

/// The film of the shown motion page.
struct DesignMotionState: Equatable {
    let duration: Double
    /// Sorted by time.
    let scenes: [DesignMotionScene]
    var time: Double
    var playing: Bool

    /// The most scenes and the longest id the runtime keeps; the agent already
    /// cuts to these, so a page that sends more is not the agent.
    static let maxScenes = 200
    static let maxSceneIdLength = 80

    /// Tolerant: a malformed film is dropped (nil), a stray scene is skipped.
    static func decode(_ payload: [String: Any]) -> DesignMotionState? {
        guard let duration = DesignPreviewWire.number(payload["duration"]), duration > 0,
              let time = DesignPreviewWire.number(payload["time"]) else { return nil }
        let scenes = (payload["scenes"] as? [Any] ?? []).compactMap { entry -> DesignMotionScene? in
            guard let record = entry as? [String: Any],
                  let id = record["id"] as? String, !id.isEmpty, id.count <= maxSceneIdLength,
                  let at = DesignPreviewWire.number(record["at"]), at >= 0, at <= duration else { return nil }
            return DesignMotionScene(id: id, at: at)
        }
        return DesignMotionState(
            duration: duration,
            scenes: Array(scenes.sorted { $0.at < $1.at }.prefix(maxScenes)),
            time: min(duration, max(0, time)),
            playing: payload["playing"] as? Bool == true
        )
    }

    /// The scene that plays at `time`: the last one that starts at or before it.
    func sceneID(at time: Double) -> String? {
        sceneNumber(at: time).map { scenes[$0 - 1].id }
    }

    /// The one-based place of the scene that plays at `time`; nil before the first one starts.
    func sceneNumber(at time: Double) -> Int? {
        scenes.lastIndex { $0.at <= time }.map { $0 + 1 }
    }

    /// The film's time `elapsed` seconds after this report, while it plays.
    func time(after elapsed: TimeInterval) -> Double {
        guard playing else { return time }
        return min(duration, max(0, time + elapsed))
    }

    func moment(at time: Double) -> DesignMotionMoment {
        let clamped = min(duration, max(0, time))
        return DesignMotionMoment(at: clamped, scene: sceneID(at: clamped))
    }
}

/// An open comment of a film page on the scrubber: its pin's number and where its moment falls.
struct DesignMotionMarker: Equatable, Identifiable {
    let id: String
    let number: Int
    let at: Double
    /// `at` over the film's length, 0...1.
    let fraction: Double
    let caption: String

    /// The open, attached pins that carry a moment, numbered like their markers on the page, by time.
    static func markers(of pins: DesignPins, duration: Double) -> [DesignMotionMarker] {
        guard duration > 0 else { return [] }
        let numbers = pins.markerNumbers
        return pins.attachedOpenPins.compactMap { pin -> DesignMotionMarker? in
            guard let moment = pin.moment, let number = numbers[pin.id] else { return nil }
            return DesignMotionMarker(
                id: pin.id, number: number, at: min(duration, moment.at),
                fraction: min(1, max(0, moment.at / duration)), caption: moment.caption
            )
        }
        .sorted { ($0.at, $0.number) < ($1.at, $1.number) }
    }

    /// The marker a press at `x` of a `width`-point scrubber lands on: the nearest within `reach` points.
    static func marker(at x: Double, in markers: [DesignMotionMarker], width: Double, reach: Double) -> DesignMotionMarker? {
        markers
            .map { ($0, abs($0.fraction * width - x)) }
            .filter { $0.1 <= reach }
            .min { $0.1 < $1.1 }?.0
    }
}

/// host → agent, for a motion page (`motionGo`).
enum DesignPreviewMotionCommand: Equatable {
    case seek(Double)
    case play, pause

    var wireValue: [String: Any] {
        switch self {
        case .seek(let time): return DesignPreviewWire.message("motionGo", ["command": "seek", "time": max(0, time)])
        case .play: return DesignPreviewWire.message("motionGo", ["command": "play"])
        case .pause: return DesignPreviewWire.message("motionGo", ["command": "pause"])
        }
    }
}

/// Film times as the bar writes them: minutes, seconds and tenths ("0:03.2").
/// Digits only, so it reads the same in every language.
enum DesignMotionClock {
    /// Cut to the tenth, never rounded up: 59.96 s is 0:59.9, not 0:60.0.
    static func text(_ seconds: Double) -> String {
        let tenths = Int((max(0, seconds.isFinite ? seconds : 0) * 10).rounded(.down))
        return String(format: "%d:%02d.%d", tenths / 600, (tenths % 600) / 10, tenths % 10)
    }
}

/// Seeks while the reader drags the scrubber: the first goes at once, the
/// ones inside the interval collapse into the newest, sent when the interval
/// has passed (or by `final`, the drag's end). A seek runs the page's film once
/// and re-renders it, so more than the display can show only queues page work.
@MainActor
final class DesignMotionSeekThrottle {
    /// Seconds between two seeks: every second frame of a 60 Hz display.
    static let interval: TimeInterval = 1.0 / 30

    var now: () -> Date = Date.init
    private var lastSent: Date?
    private var latest: Double?
    private var trailing: Task<Void, Never>?

    func request(_ time: Double, final: Bool = false, deliver: @escaping (Double) -> Void) {
        latest = time
        let wait = lastSent.map { Self.interval - now().timeIntervalSince($0) } ?? 0
        if final || wait <= 0 {
            flush(deliver)
        } else if trailing == nil {
            trailing = Task { [weak self] in
                try? await Task.sleep(for: .seconds(wait))
                guard !Task.isCancelled else { return }
                self?.flush(deliver)
            }
        }
    }

    /// Drops a seek still waiting (the page is gone).
    func cancel() {
        trailing?.cancel()
        trailing = nil
        latest = nil
        lastSent = nil
    }

    private func flush(_ deliver: (Double) -> Void) {
        trailing?.cancel()
        trailing = nil
        guard let time = latest else { return }
        latest = nil
        lastSent = now()
        deliver(time)
    }
}
