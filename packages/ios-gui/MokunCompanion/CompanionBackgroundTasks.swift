import Foundation

/// One command the model runs (or ran) in the background on the Mac. The runtime sends the program name
/// only, never the command line (`projectBackgroundTasks`).
struct CompanionBackgroundTask: Codable, Hashable, Identifiable {
    let id: String
    let title: String
    /// `running` | `completed` | `failed` | `killed` | `error`
    let status: String
    let startedAtMs: Double
    var endedAtMs: Double? = nil

    var isRunning: Bool { status == "running" }
    var isFailed: Bool { status == "failed" || status == "error" }

    /// When the row's relative time counts from: the end of a settled task, else its start.
    var anchor: Date {
        Date(timeIntervalSince1970: (endedAtMs ?? startedAtMs) / 1000)
    }
}

enum BackgroundTaskFacts {
    /// Running tasks first (as the runtime lists them), then settled ones, most recently ended first.
    static func ordered(_ tasks: [CompanionBackgroundTask]) -> [CompanionBackgroundTask] {
        tasks.filter(\.isRunning)
            + tasks.filter { !$0.isRunning }.sorted { ($0.endedAtMs ?? 0) > ($1.endedAtMs ?? 0) }
    }

    static func runningCount(_ tasks: [CompanionBackgroundTask]) -> Int {
        tasks.filter(\.isRunning).count
    }
}
