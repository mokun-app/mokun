import MokunGUIKit
import Foundation

/// The chat info sheet's slots, in the Mac inspector's order (Overview · Files · Sub-Agents · Background); Tools is the
/// phone's home for the per-project MCP picker the Mac keeps in Settings.
enum ChatInfoSlot: String, CaseIterable, Identifiable {
    case overview
    case files
    case agents
    case background
    case tools

    var id: String { rawValue }

    /// Background shows only while the chat has background work, as on the Mac.
    static func visible(hasBackground: Bool) -> [ChatInfoSlot] {
        allCases.filter { $0 != .background || hasBackground }
    }

    var title: String {
        switch self {
        case .overview: return String(localized: "Overview")
        case .files: return String(localized: "Files")
        case .agents: return String(localized: "Sub-Agents")
        case .background: return String(localized: "Background")
        case .tools: return String(localized: "Tools")
        }
    }

    /// SF Symbols, and the Mac's sub-agent robot glyph as a bundled asset.
    var icon: String {
        switch self {
        case .overview: return "square.grid.2x2"
        case .files: return "doc.richtext"
        case .agents: return CompanionSymbol.robot
        case .background: return "clock"
        case .tools: return "puzzlepiece.extension"
        }
    }
}

/// What the info sheet derives from the transcript's run records and citations.
enum ChatInfoFacts {
    /// Sub-agent runs still working; the count the toolbar badge and the Sub-Agents slot show.
    static func runningCount(_ runs: [SubAgentRunPresentation]) -> Int {
        runs.filter(\.isRunning).count
    }

    /// The running count a slot carries; only Sub-Agents and Background count anything.
    static func badge(for slot: ChatInfoSlot, runs: [SubAgentRunPresentation], tasks: [CompanionBackgroundTask]) -> Int {
        switch slot {
        case .agents: return runningCount(runs)
        case .background: return BackgroundTaskFacts.runningCount(tasks)
        default: return 0
        }
    }

    /// The "⋯" badge: running sub-agents plus running background commands.
    static func menuBadge(runs: [SubAgentRunPresentation], tasks: [CompanionBackgroundTask]) -> Int {
        runningCount(runs) + BackgroundTaskFacts.runningCount(tasks)
    }

    /// Running runs first, each group in transcript order.
    static func orderedRuns(_ runs: [SubAgentRunPresentation]) -> [SubAgentRunPresentation] {
        runs.filter(\.isRunning) + runs.filter { !$0.isRunning }
    }

    /// Every distinct source behind the chat's answers, in first-cited order. A site's icon, which only
    /// a loaded page carries, shows on every source of that site.
    static func sources(_ messages: [ChatMessage]) -> [MessageCitation] {
        let all = messages.flatMap { $0.citations ?? [] }
        var icons: [String: String] = [:]
        for citation in all where citation.webURL != nil {
            if let favicon = citation.favicon, icons[BrowserPaneFavicon.host(of: citation.url)] == nil {
                icons[BrowserPaneFavicon.host(of: citation.url)] = favicon
            }
        }
        var seen = Set<String>()
        return all.filter { seen.insert($0.url).inserted }.map { citation in
            guard citation.webURL != nil else { return citation }
            var shown = citation
            shown.favicon = citation.favicon ?? icons[BrowserPaneFavicon.host(of: citation.url)]
            return shown
        }
    }

    /// The settled share of the plan, 0...1, for the progress bar.
    static func progressFraction(_ progress: TodoProgressPresentation) -> Double {
        progress.totalCount == 0 ? 0 : Double(progress.completedCount) / Double(progress.totalCount)
    }

    /// The count text of the toolbar badge; nil hides it.
    static func badgeText(_ count: Int) -> String? {
        count > 0 ? "\(count)" : nil
    }
}
