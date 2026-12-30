import SwiftUI

// The ⌘K palette's pure layout: which rows, in which groups, under which caps,
// with which secondary line, time label and highlighted spans. The runtime ranks
// every group; nothing here re-ranks. Tauri twin: `features/search/search-palette-model.ts`.

/// The app commands the palette offers when the query names one.
enum GlobalSearchCommand: String, CaseIterable, Identifiable, Hashable {
    case newChat
    case newIncognitoChat
    case newProject
    case library
    case agents
    case skills
    case connectors
    case archive
    case settings
    case customize
    case onboarding

    var id: String { rawValue }

    var title: String {
        switch self {
        case .newChat: return String(localized: "New chat")
        case .newIncognitoChat: return String(localized: "New incognito chat")
        case .newProject: return String(localized: "New project")
        case .library: return String(localized: "Library")
        case .agents: return String(localized: "Automations", comment: "Saved recipes that run on request, on a schedule or when a file arrives")
        case .skills: return ChatDestination.skills.title
        case .connectors: return ChatDestination.connectors.title
        case .archive: return ChatDestination.archive.title
        case .settings: return String(localized: "Settings")
        case .customize: return String(localized: "Project Settings")
        case .onboarding: return String(localized: "Show welcome again")
        }
    }

    /// Words a person may type that the title does not carry. English on purpose, like the settings pages' terms.
    var searchTerms: [String] {
        switch self {
        case .onboarding: return ["onboarding", "setup"]
        case .skills: return ["skill", "instructions", "scripts"]
        case .connectors: return ["mcp", "server", "connection", "connector", "tools", "integration"]
        default: return []
        }
    }

    var systemImage: String {
        switch self {
        case .newChat: return "square.and.pencil"
        case .newIncognitoChat: return MokunSymbol.incognito
        case .newProject: return "folder.badge.plus"
        case .library: return ChatDestination.library.systemImage
        case .agents: return ChatDestination.agents.systemImage
        case .skills: return ChatDestination.skills.systemImage
        case .connectors: return ChatDestination.connectors.systemImage
        case .archive: return ChatDestination.archive.systemImage
        case .settings: return "gearshape"
        case .customize: return "slider.horizontal.3"
        case .onboarding: return "sparkles"
        }
    }
}

/// An automation the palette can open or run: the few fields a row shows.
struct GlobalSearchAutomation: Hashable, Sendable {
    let name: String
    let projectId: String?
    let title: String
    let detail: String
    let paused: Bool

    init(name: String, projectId: String?, title: String, detail: String, paused: Bool) {
        self.name = name
        self.projectId = projectId
        self.title = title.isEmpty ? name : title
        self.detail = detail
        self.paused = paused
    }

    init(_ agent: AgentSummary) {
        self.init(name: agent.name, projectId: agent.projectId, title: agent.title, detail: agent.description, paused: agent.paused)
    }
}

enum GlobalSearchCatalog {
    enum Group: String, Hashable {
        case commands
        case chats
        case projects
        case artifacts
        case lines
        case automations
        case settings
        case ask

        func title(isRecent: Bool = false) -> String {
            switch self {
            case .commands: return String(localized: "Commands")
            case .chats: return isRecent ? String(localized: "Recent chats") : String(localized: "Chats")
            case .projects: return String(localized: "Projects")
            case .artifacts: return String(localized: "Files")
            case .automations: return String(localized: "Automations", comment: "Saved recipes that run on request, on a schedule or when a file arrives")
            case .settings: return String(localized: "Settings")
            case .lines, .ask: return ""
            }
        }
    }

    struct Row: Identifiable, Hashable {
        enum Content: Hashable {
            case command(GlobalSearchCommand)
            case hit(GlobalSearchHit)
            /// A line of a project file that holds the query.
            case line(path: String, WorkspaceTextMatches.Line)
            /// "Show all N chats": switches to that group's tab.
            case showAll(Group, total: Int?, atLeast: Bool)
            case automation(GlobalSearchAutomation)
            case setting(SettingsSearchHit)
            /// Starts a chat with the query.
            case ask(String)
        }

        let group: Group
        let content: Content

        var id: String {
            switch content {
            case .command(let command): return "command:\(command.rawValue)"
            case .hit(let hit): return hit.id
            case .line(let path, let line): return "line:\(line.line):\(path)"
            case .showAll(let group, _, _): return "showAll:\(group.rawValue)"
            case .automation(let automation): return "automation:\(automation.projectId ?? ""):\(automation.name)"
            case .setting(let hit): return "setting:\(hit.id)"
            case .ask: return "ask"
            }
        }
    }

    /// Rows a group shows under the "All" tab; a larger total adds a "Show all" row.
    static let groupCap = 5
    static let automationCap = 3
    static let settingCap = 3

    /// Commands whose title or search terms contain every word of the query, in catalog order; none without a query.
    /// Incognito chats exist in the Chat tab only (`offersIncognito`).
    static func commands(matching query: String, offersIncognito: Bool = false) -> [GlobalSearchCommand] {
        let words = query.split(whereSeparator: \.isWhitespace).map(String.init)
        guard !words.isEmpty else { return [] }
        return GlobalSearchCommand.allCases.filter { command in
            (offersIncognito || command != .newIncognitoChat) && words.allSatisfy { word in
                ([command.title] + command.searchTerms).contains { $0.localizedCaseInsensitiveContains(word) }
            }
        }
    }

    /// Automations whose title, handle or description contains every word of the query, at most `automationCap`.
    static func automations(matching query: String, in agents: [GlobalSearchAutomation]) -> [GlobalSearchAutomation] {
        let words = query.split(whereSeparator: \.isWhitespace).map(String.init)
        guard !words.isEmpty else { return [] }
        return Array(agents.filter { agent in
            words.allSatisfy { word in
                [agent.title, agent.name, agent.detail].contains { $0.localizedCaseInsensitiveContains(word) }
            }
        }.prefix(automationCap))
    }

    /// What the rows are laid out from beside the runtime's answer.
    struct Extras {
        var commands: [GlobalSearchCommand] = []
        var automations: [GlobalSearchAutomation] = []
        var settings: [SettingsSearchHit] = []
        /// The query an "Ask Mokun" row starts a chat with; nil hides the row.
        var ask: String?
    }

    /// Commands lead (a named command is the clearest intent), then the runtime's groups, each capped under
    /// the "All" tab (`tab` is the one the answer was requested for), then automations, settings and "Ask".
    static func rows(_ result: GlobalSearchResult, tab: GlobalSearchKindFilter = .all, extras: Extras = Extras()) -> [Row] {
        var rows = extras.commands.map { Row(group: .commands, content: .command($0)) }
        rows += hitRows(result.chats, .chats, kind: .chat, result: result, capped: tab == .all)
        rows += hitRows(result.projects, .projects, kind: .project, result: result, capped: tab == .all)
        rows += hitRows(result.artifacts, .artifacts, kind: .artifact, result: result, capped: tab == .all)
        rows += extras.automations.map { Row(group: .automations, content: .automation($0)) }
        rows += extras.settings.prefix(settingCap).map { Row(group: .settings, content: .setting($0)) }
        if let ask = extras.ask { rows.append(Row(group: .ask, content: .ask(ask))) }
        return rows
    }

    static func rows(_ matches: WorkspaceTextMatches) -> [Row] {
        matches.files.flatMap { file in
            file.matches.map { Row(group: .lines, content: .line(path: file.path, $0)) }
        }
    }

    private static func hitRows(
        _ hits: [GlobalSearchHit], _ group: Group, kind: GlobalSearchHit.Kind, result: GlobalSearchResult, capped: Bool
    ) -> [Row] {
        var rows = (capped ? Array(hits.prefix(groupCap)) : hits).map { Row(group: group, content: .hit($0)) }
        guard capped else { return rows }
        let total = result.totals[kind]
        if total.map({ $0 > groupCap }) ?? (hits.count > groupCap) {
            rows.append(Row(group: group, content: .showAll(group, total: total, atLeast: result.totalsAtLeast.contains(kind))))
        }
        return rows
    }

    /// "Show all 12 chats"; "Show more chats" when the total is a lower bound or unknown.
    static func showAllTitle(_ group: Group, total: Int?, atLeast: Bool) -> String {
        guard let total, !atLeast else {
            switch group {
            case .projects: return String(localized: "Show more projects")
            case .artifacts: return String(localized: "Show more files")
            default: return String(localized: "Show more chats")
            }
        }
        switch group {
        case .projects: return String(localized: "Show all \(total) projects")
        case .artifacts: return String(localized: "Show all \(total) files")
        default: return String(localized: "Show all \(total) chats")
        }
    }

    /// The tab a "Show all" row opens.
    static func tab(for group: Group) -> GlobalSearchKindFilter {
        switch group {
        case .projects: return .projects
        case .artifacts: return .files
        default: return .chats
        }
    }

    /// A tab's count: "12", or "50+" when the total is a lower bound; nil while unknown and for none (the dimmed tab says it).
    static func totalLabel(_ tab: GlobalSearchKindFilter, in result: GlobalSearchResult) -> String? {
        guard let kind = tab.kinds?.first, let total = result.totals[kind], total > 0 else { return nil }
        return result.totalsAtLeast.contains(kind) ? "\(total)+" : "\(total)"
    }

    /// ⌘1 / ⌘2 / ⌘3 jump to the first chat / project / artifact.
    static let jumpGroups: [Character: Group] = ["1": .chats, "2": .projects, "3": .artifacts]

    static func jumpKey(of group: Group) -> Character? {
        jumpGroups.first { $0.value == group }?.key
    }

    static func firstIndex(of group: Group, in rows: [Row]) -> Int? {
        rows.firstIndex { $0.group == group }
    }

    // MARK: Row text

    /// A row's second line: an optional lead (where the hit lives) and the text the spans refer to.
    struct SecondaryLine: Equatable {
        var lead: String?
        var text: String
        var ranges: [Range<Int>] = []
    }

    /// Chat → project · passage; project → summary or chat count; file → project · chat. Never the date or
    /// the scope (the time label and the scope control say those); the workspace scope omits the project.
    static func secondary(for hit: GlobalSearchHit, scope: GlobalSearchScope) -> SecondaryLine? {
        let line: SecondaryLine
        switch hit.kind {
        case .chat:
            let passage = passageWithoutTitleEcho(hit)
            line = SecondaryLine(lead: scope == .workspace ? nil : hit.projectName, text: passage.text, ranges: passage.ranges)
        case .project:
            if !hit.subtitle.isEmpty {
                line = SecondaryLine(text: hit.subtitle, ranges: hit.subtitleRanges)
            } else {
                // Plural forms come from the String Catalog (one / few / many / other per language).
                line = SecondaryLine(text: hit.chatCount.flatMap { $0 > 0 ? String(localized: "\($0) chats") : nil } ?? "")
            }
        case .artifact:
            if !hit.subtitle.isEmpty {
                line = SecondaryLine(lead: hit.projectName, text: hit.subtitle, ranges: hit.subtitleRanges)
            } else {
                line = SecondaryLine(lead: hit.projectName, text: hit.sessionTitle ?? "")
            }
        }
        return line.lead?.nilIfEmpty == nil && line.text.isEmpty ? nil : line
    }

    /// A chat's passage without a leading repeat of its title (the row's first line says it); the match ranges
    /// (UTF-16 offsets) move with the cut.
    private static func passageWithoutTitleEcho(_ hit: GlobalSearchHit) -> (text: String, ranges: [Range<Int>]) {
        let cut = ProjectHomeChatList.titleEchoCount(in: hit.subtitle, title: hit.title)
        guard cut > 0 else { return (hit.subtitle, hit.subtitleRanges) }
        let units = hit.subtitle.prefix(cut).utf16.count
        let ranges = hit.subtitleRanges.filter { $0.upperBound > units }.map { max($0.lowerBound, units) - units..<$0.upperBound - units }
        return (String(hit.subtitle.dropFirst(cut)), ranges)
    }

    /// The clock time for today, else the sidebar's date label; the archived scope shows the archive date.
    static func timeLabel(
        for hit: GlobalSearchHit,
        scope: GlobalSearchScope,
        now: Date = Date(),
        calendar: Calendar = .current,
        locale: Locale = .current
    ) -> String? {
        let millis = scope == .archived ? (hit.archivedAt ?? hit.modifiedAt) : hit.modifiedAt
        guard millis > 0 else { return nil }
        let date = Date(timeIntervalSince1970: millis / 1000)
        if scope != .archived, calendar.isDate(date, inSameDayAs: now) {
            return date.formatted(.dateTime.hour().minute().locale(locale))
        }
        return sidebarSessionDateLabel(for: date)
    }

    /// The quiet tag of a row: where a chat lives outranks why it matched.
    static func tag(for hit: GlobalSearchHit, scope: GlobalSearchScope) -> String? {
        if hit.archived, scope != .archived { return String(localized: "Archived") }
        if hit.isDesign { return String(localized: "Design") }
        return hit.isSemantic ? String(localized: "Related") : nil
    }

    /// `text` with a soft accent background over the UTF-16 `ranges`; spans outside the text are skipped.
    static func highlighted(_ text: String, ranges: [Range<Int>]) -> AttributedString {
        var attributed = AttributedString(text)
        let units = text.utf16.count
        for range in ranges where range.upperBound <= units {
            let lower = String.Index(utf16Offset: range.lowerBound, in: text)
            let upper = String.Index(utf16Offset: range.upperBound, in: text)
            if let span = Range(lower..<upper, in: attributed) {
                attributed[span].backgroundColor = MokunTheme.accentSoft
            }
        }
        return attributed
    }
}
