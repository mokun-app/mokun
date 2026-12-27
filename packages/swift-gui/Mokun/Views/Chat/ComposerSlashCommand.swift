import Foundation

struct ComposerCommandHint {
    let id: String
    let label: String
    let category: String
    let detail: String?
    let preferredTool: String?
    let artifactType: String?
    let instruction: String
    let source: String?
    let skillId: String?
    let reason: String?

    /// Wire payload for sendComposer. Builtin metadata is owned by runtime
    /// `COMPOSER_COMMANDS` — only send the id so the client cannot drift.
    var payload: [String: Any] {
        if source == "skill" {
            var value: [String: Any] = [
                "id": id,
                "label": label,
                "category": category,
                "instruction": instruction,
                "source": "skill"
            ]
            if let detail { value["detail"] = detail }
            if let skillId { value["skillId"] = skillId }
            if let reason { value["reason"] = reason }
            return value
        }
        var value: [String: Any] = ["id": id]
        if let source { value["source"] = source }
        return value
    }
}

struct ComposerSlashCommand: Identifiable, Hashable, Codable {
    let id: String
    let label: String
    let category: String
    let detail: String
    let icon: String
    let preferredTool: String?
    let artifactType: String?
    let instruction: String
    let source: String?
    let skillId: String?
    let reason: String?
    /// Surfaces where this command is offered. Empty/nil means both chat and code.
    let surfaces: [String]?

    init(
        id: String,
        label: String,
        category: String,
        detail: String,
        icon: String? = nil,
        preferredTool: String? = nil,
        artifactType: String? = nil,
        instruction: String = "",
        source: String? = nil,
        skillId: String? = nil,
        reason: String? = nil,
        surfaces: [String]? = nil
    ) {
        self.id = id
        self.label = label
        self.category = category
        self.detail = detail
        self.icon = icon ?? Self.defaultIcon(id: id, category: category, source: source, artifactType: artifactType)
        self.preferredTool = preferredTool
        self.artifactType = artifactType
        self.instruction = instruction
        self.source = source
        self.skillId = skillId
        self.reason = reason
        self.surfaces = surfaces ?? Self.defaultSurfaces(for: category)
    }

    enum CodingKeys: String, CodingKey {
        case id, label, category, detail, icon, preferredTool, artifactType, instruction, source, skillId, reason, surfaces
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        let id = try c.decode(String.self, forKey: .id)
        let label = (try? c.decode(String.self, forKey: .label)) ?? id
        let category = (try? c.decode(String.self, forKey: .category)) ?? "Command"
        let source = try? c.decode(String.self, forKey: .source)
        let artifactType = try? c.decode(String.self, forKey: .artifactType)
        self.init(
            id: id,
            label: label,
            category: category,
            detail: (try? c.decode(String.self, forKey: .detail)) ?? "",
            icon: try? c.decode(String.self, forKey: .icon),
            preferredTool: try? c.decode(String.self, forKey: .preferredTool),
            artifactType: artifactType,
            instruction: (try? c.decode(String.self, forKey: .instruction)) ?? "",
            source: source,
            skillId: try? c.decode(String.self, forKey: .skillId),
            reason: try? c.decode(String.self, forKey: .reason),
            surfaces: try? c.decode([String].self, forKey: .surfaces)
        )
    }

    var hint: ComposerCommandHint {
        ComposerCommandHint(
            id: id,
            label: label,
            category: category,
            detail: detail.isEmpty ? nil : detail,
            preferredTool: preferredTool,
            artifactType: artifactType,
            instruction: instruction,
            source: source ?? "builtin",
            skillId: skillId,
            reason: reason
        )
    }

    func isAvailable(on mode: MokunSurfaceMode) -> Bool {
        let allowed = surfaces ?? Self.defaultSurfaces(for: category)
        guard !allowed.isEmpty else { return true }
        return allowed.contains { $0.caseInsensitiveCompare(mode.rawValue) == .orderedSame }
    }

    private static func defaultSurfaces(for category: String) -> [String] {
        category.caseInsensitiveCompare("Code") == .orderedSame ? ["code"] : ["chat", "code"]
    }

    private static func defaultIcon(id: String, category: String, source: String?, artifactType: String?) -> String {
        if source == "skill" { return MokunSymbol.skill }
        if let artifactType {
            switch artifactType {
            case "dashboard": return "chart.bar.xaxis"
            case "planner": return "calendar.badge.clock"
            case "tracker": return "checklist.checked"
            case "whiteboard": return "rectangle.split.2x2"
            case "inline-widget", "inline-table", "comparison": return "rectangle.grid.2x2"
            default: break
            }
        }
        switch id {
        case "compact": return "arrow.down.right.and.arrow.up.left"
        case "goal": return "target"
        case "research": return "magnifyingglass"
        case "review": return "checkmark.seal"
        case "debug": return "stethoscope"
        case "fix": return MokunSymbol.tools
        case "test": return "testtube.2"
        case "verify": return "checkmark.shield"
        case "security": return "lock.shield"
        case "commit": return "arrow.triangle.merge"
        case "plan": return "list.bullet.clipboard"
        case "handoff": return "arrowshape.turn.up.right"
        case "dashboard": return "chart.bar.xaxis"
        case "planner": return "calendar.badge.clock"
        case "tracker": return "checklist.checked"
        case "whiteboard": return "rectangle.split.2x2"
        case "widget", "table", "compare": return "rectangle.grid.2x2"
        case "artifact", "prototype": return "chevron.left.forwardslash.chevron.right"
        case "report": return "doc.richtext"
        case "summarize": return "text.alignleft"
        case "explain": return "questionmark.bubble"
        default: return category == "Code" ? "chevron.left.forwardslash.chevron.right" : "command"
        }
    }

    /// Offline display stubs only — instructions / preferred tools live in runtime
    /// `COMPOSER_COMMANDS`. The live palette is filled by `listComposerCommands`.
    static let all: [ComposerSlashCommand] = [
        .init(id: "compact", label: String(localized: "Compact"), category: "Session", detail: String(localized: "Summarize older context into a bridge now")),
        .init(id: "goal", label: String(localized: "Goal"), category: "Session", detail: String(localized: "Do not stop to ask until the task is finished")),
        .init(id: "dashboard", label: String(localized: "Dashboard"), category: "Create", detail: String(localized: "KPI, ranking, business or operational data"), artifactType: "dashboard"),
        .init(id: "planner", label: String(localized: "Planner"), category: "Create", detail: String(localized: "Trips, schedules, routes, programs and day plans"), artifactType: "planner"),
        .init(id: "tracker", label: String(localized: "Tracker"), category: "Create", detail: String(localized: "Habits, fitness, health, goals and progress"), artifactType: "tracker"),
        .init(id: "whiteboard", label: String(localized: "Whiteboard"), category: "Create", detail: String(localized: "Frames you drag, resize, and annotate"), artifactType: "whiteboard"),
        .init(id: "widget", label: String(localized: "Inline widget"), category: "Create", detail: String(localized: "Small native tables, cards, metrics and timelines"), artifactType: "inline-widget"),
        .init(id: "table", label: String(localized: "Table"), category: "Analyze", detail: String(localized: "Extract, structure or compare as rows and columns"), artifactType: "inline-table"),
        .init(id: "artifact", label: String(localized: "HTML file"), category: "Create", detail: String(localized: "Generic app, page, prototype or visual output"), artifactType: "html"),
        .init(id: "research", label: String(localized: "Research"), category: "Analyze", detail: String(localized: "Gather current sources and synthesize findings")),
        .init(id: "report", label: String(localized: "Report"), category: "Create", detail: String(localized: "A designed report page from sources or your own content"), artifactType: "report", surfaces: ["chat"]),
        .init(id: "compare", label: String(localized: "Compare"), category: "Analyze", detail: String(localized: "Tradeoffs, recommendation and compact matrix"), artifactType: "comparison"),
        .init(id: "summarize", label: String(localized: "Summarize"), category: "Analyze", detail: String(localized: "Condense context into decisions and next actions")),
        .init(id: "review", label: String(localized: "Review"), category: "Code", detail: String(localized: "Find bugs, risks, regressions and test gaps"), surfaces: ["code"]),
        .init(id: "debug", label: String(localized: "Debug"), category: "Code", detail: String(localized: "Reproduce, inspect evidence, isolate root cause"), surfaces: ["code"]),
        .init(id: "fix", label: String(localized: "Fix"), category: "Code", detail: String(localized: "Narrow repair with verification"), surfaces: ["code"]),
        .init(id: "test", label: String(localized: "Test"), category: "Code", detail: String(localized: "Add or run focused behavior checks"), surfaces: ["code"]),
        .init(id: "verify", label: String(localized: "Verify"), category: "Code", detail: String(localized: "Build, test, inspect or run the result"), surfaces: ["code"]),
        .init(id: "refactor", label: String(localized: "Refactor"), category: "Code", detail: String(localized: "Improve structure without behavior changes"), surfaces: ["code"]),
        .init(id: "explain", label: String(localized: "Explain"), category: "Analyze", detail: String(localized: "Grounded explanation of code, files or concepts")),
        .init(id: "security", label: String(localized: "Security"), category: "Code", detail: String(localized: "Check auth, secrets, injection and unsafe behavior"), surfaces: ["code"]),
        .init(id: "commit", label: String(localized: "Commit prep"), category: "Code", detail: String(localized: "Diff summary, risks and commit message"), surfaces: ["code"]),
        .init(id: "plan", label: String(localized: "Plan"), category: "Analyze", detail: String(localized: "Assumptions, steps, risks and validation")),
        .init(id: "prototype", label: String(localized: "Prototype"), category: "Create", detail: String(localized: "Usable file or design demo"), artifactType: "prototype"),
        .init(id: "handoff", label: String(localized: "Continue later"), category: "Analyze", detail: String(localized: "Continuation summary and exact next steps"))
    ]

    static func forSurface(_ mode: MokunSurfaceMode) -> [ComposerSlashCommand] {
        all.filter { $0.isAvailable(on: mode) }
    }

    /// Section order of the palette; categories outside it follow, alphabetically.
    static let categoryOrder = ["Skill", "Create", "Analyze", "Code"]

    /// Stable regroup by section, so the list index the keyboard moves along is the row order on screen.
    static func groupedForDisplay(_ commands: [ComposerSlashCommand]) -> [ComposerSlashCommand] {
        func rank(_ command: ComposerSlashCommand) -> Int {
            categoryOrder.firstIndex { $0.caseInsensitiveCompare(command.category) == .orderedSame } ?? categoryOrder.count
        }
        return commands.enumerated()
            .sorted { lhs, rhs in
                let (l, r) = (rank(lhs.element), rank(rhs.element))
                if l != r { return l < r }
                if l == categoryOrder.count, lhs.element.category != rhs.element.category {
                    return lhs.element.category < rhs.element.category
                }
                return lhs.offset < rhs.offset
            }
            .map(\.element)
    }

    static func filtered(_ commands: [ComposerSlashCommand], by query: String) -> [ComposerSlashCommand] {
        groupedForDisplay(ranked(commands, by: query))
    }

    private static func ranked(_ commands: [ComposerSlashCommand], by query: String) -> [ComposerSlashCommand] {
        let sorted = commands.sorted { lhs, rhs in
            let lhsSkill = lhs.category.caseInsensitiveCompare("Skill") == .orderedSame
            let rhsSkill = rhs.category.caseInsensitiveCompare("Skill") == .orderedSame
            if lhsSkill != rhsSkill { return lhsSkill && !rhsSkill }
            if lhs.category != rhs.category { return lhs.category < rhs.category }
            return lhs.label.localizedCaseInsensitiveCompare(rhs.label) == .orderedAscending
        }
        let q = query.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        guard !q.isEmpty else { return sorted }
        return sorted
            .compactMap { command -> (Int, ComposerSlashCommand)? in
                let haystack = "\(command.id) \(command.label) \(command.category) \(command.detail)".lowercased()
                if command.id.hasPrefix(q) { return (0, command) }
                if command.label.lowercased().hasPrefix(q) { return (1, command) }
                if haystack.contains(q) { return (2, command) }
                return nil
            }
            .sorted { lhs, rhs in
                if lhs.0 != rhs.0 { return lhs.0 < rhs.0 }
                return lhs.1.id < rhs.1.id
            }
            .map(\.1)
    }

    static func leadingCommand(in text: String, commands: [ComposerSlashCommand] = all) -> ComposerSlashCommand? {
        let trimmed = text.trimmingCharacters(in: .whitespacesAndNewlines)
        guard trimmed.hasPrefix("/") else { return nil }
        let withoutSlash = trimmed.dropFirst()
        let id = withoutSlash.split(whereSeparator: { $0 == " " || $0 == "\n" }).first.map(String.init) ?? ""
        guard !id.isEmpty else { return nil }
        return commands.first { $0.id.caseInsensitiveCompare(id) == .orderedSame }
    }
}
