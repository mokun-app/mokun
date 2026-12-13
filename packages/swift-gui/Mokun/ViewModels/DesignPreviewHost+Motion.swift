import Foundation

/// A motion page's film as the host sees it: the time now, the moment a comment pins, play and pause.
extension DesignPreviewHost {
    /// The film's time now: a playing film runs on from its last report.
    func motionTime(at date: Date) -> Double? {
        motion.map { $0.time(after: date.timeIntervalSince(motionReportedAt)) }
    }

    /// Where a comment pinned right now sits in the film; nil on a page without one.
    var motionMoment: DesignMotionMoment? {
        guard let motion, let time = motionTime(at: now()) else { return nil }
        return motion.moment(at: time)
    }

    func playMotion() { send(.motionGo(.play)) }

    func pauseMotion() { send(.motionGo(.pause)) }
}
