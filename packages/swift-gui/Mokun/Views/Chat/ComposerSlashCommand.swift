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
    /// The runtime's icon key (`contracts/composer-command-icons.json`); `icon` is its glyph here.
    let iconKey: String
    let preferredTool: String?
    let artifactType: String?
    let instruction: String
    let source: String?
    let skillId: String?
    let reason: String?
    /// The heading the runtime sorted the command under; nil in a search, which has none.
    var group: String?
    /// What to write after it, as the command's author put it: `[number]`.
    var argumentHint: String?
    /// Acts on the chat itself instead of asking the model (`/compact`).
    var control: Bool?
    /// Opens this part of the app instead of leading a message (runtime `opens`).
    var opens: String?
    /// Surfaces where this command is offered. Empty/nil means both chat and code.
    let surfaces: [String]?

    init(
        id: String,
        label: String,
        category: String,
        detail: String,
        iconKey: String = "command",
        preferredTool: String? = nil,
        artifactType: String? = nil,
        instruction: String = "",
        source: String? = nil,
        skillId: String? = nil,
        reason: String? = nil,
        group: String? = nil,
        surfaces: [String]? = nil
    ) {
        self.id = id
        self.label = label
        self.category = category
        self.detail = detail
        self.iconKey = iconKey
        self.preferredTool = preferredTool
        self.artifactType = artifactType
        self.instruction = instruction
        self.source = source
        self.skillId = skillId
        self.reason = reason
        self.group = group
        self.surfaces = surfaces ?? Self.defaultSurfaces(for: category)
    }

    enum CodingKeys: String, CodingKey {
        case id, label, category, detail, iconKey, preferredTool, artifactType, instruction, source, skillId, reason, group, argumentHint, control, opens, surfaces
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
            iconKey: (try? c.decode(String.self, forKey: .iconKey)) ?? "command",
            preferredTool: try? c.decode(String.self, forKey: .preferredTool),
            artifactType: artifactType,
            instruction: (try? c.decode(String.self, forKey: .instruction)) ?? "",
            source: source,
            skillId: try? c.decode(String.self, forKey: .skillId),
            reason: try? c.decode(String.self, forKey: .reason),
            group: try? c.decode(String.self, forKey: .group),
            surfaces: try? c.decode([String].self, forKey: .surfaces)
        )
        argumentHint = try? c.decode(String.self, forKey: .argumentHint)
        control = try? c.decode(Bool.self, forKey: .control)
        opens = try? c.decode(String.self, forKey: .opens)
    }

    /// Nil for a page this build does not have: the command then stays text.
    var page: ComposerCommandPage? { opens.flatMap(ComposerCommandPage.init(wire:)) }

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

    /// SF Symbol per runtime icon key; a key this build does not know draws the generic command glyph.
    static let symbols: [String: String] = [
        "calendar": "calendar.badge.clock",
        "chart": "chart.bar.xaxis",
        "checklist": "checklist.checked",
        "code": "chevron.left.forwardslash.chevron.right",
        "command": "command",
        "commit": "arrow.triangle.merge",
        "compact": "arrow.down.right.and.arrow.up.left",
        "compare": "rectangle.grid.2x2",
        "connection": "powerplug",
        "continue": "arrowshape.turn.up.right",
        "debug": "stethoscope",
        "explain": "questionmark.bubble",
        "frames": "rectangle.split.2x2",
        "goal": "target",
        "grid": "rectangle.grid.2x2",
        "plan": "list.bullet.clipboard",
        "prototype": "chevron.left.forwardslash.chevron.right",
        "refactor": "chevron.left.forwardslash.chevron.right",
        "report": "doc.richtext",
        "review": "checkmark.seal",
        "search": "magnifyingglass",
        "security": "lock.shield",
        "setup": "folder.badge.gearshape",
        "skill": MokunSymbol.skill,
        "summary": "text.alignleft",
        "table": "rectangle.grid.2x2",
        "test": "testtube.2",
        "tools": MokunSymbol.tools,
        "verify": "checkmark.shield"
    ]

    var icon: String { Self.symbols[iconKey] ?? "command" }

    /// Tooltip: the `/id`, then the catalog's words once it has sent them.
    var helpText: String {
        let words = [label, detail].filter { !$0.isEmpty }.joined(separator: " — ")
        return words.isEmpty ? "/\(id)" : "/\(id) · \(words)"
    }

    /// The built-in commands before the first `listComposerCommands` answer: enough to type, place and
    /// draw a row. Their words and everything else come from the runtime's catalog.
    static let all: [ComposerSlashCommand] = [
        stub("compact", "Session", "compact"), stub("goal", "Session", "goal"),
        stub("dashboard", "Create", "chart"), stub("planner", "Create", "calendar"),
        stub("tracker", "Create", "checklist"), stub("whiteboard", "Create", "frames"),
        stub("widget", "Create", "grid"), stub("table", "Analyze", "table"),
        stub("artifact", "Create", "code"), stub("research", "Analyze", "search"),
        stub("report", "Create", "report", surfaces: ["chat"]), stub("compare", "Analyze", "compare"),
        stub("summarize", "Analyze", "summary"), stub("review", "Code", "review"),
        stub("debug", "Code", "debug"), stub("fix", "Code", "tools"),
        stub("test", "Code", "test"), stub("verify", "Code", "verify"),
        stub("refactor", "Code", "refactor"), stub("explain", "Analyze", "explain"),
        stub("security", "Code", "security"), stub("commit", "Code", "commit"),
        stub("init", "Code", "setup"),
        stub("plan", "Analyze", "plan"), stub("prototype", "Create", "prototype"),
        stub("handoff", "Analyze", "continue")
    ]

    private static func stub(
        _ id: String, _ category: String, _ iconKey: String, surfaces: [String]? = nil
    ) -> ComposerSlashCommand {
        ComposerSlashCommand(id: id, label: "", category: category, detail: "", iconKey: iconKey, surfaces: surfaces)
    }

    static func forSurface(_ mode: MokunSurfaceMode) -> [ComposerSlashCommand] {
        all.filter { $0.isAvailable(on: mode) }
    }

    /// The commands for `query`: all of them in the runtime's order without one, else those whose name
    /// matches, the closest first and under no heading. Only when no name matches do the descriptions count.
    static func filtered(_ commands: [ComposerSlashCommand], by query: String) -> [ComposerSlashCommand] {
        let needle = query.trimmingCharacters(in: .whitespacesAndNewlines).lowercased()
        guard !needle.isEmpty else { return commands }
        let bare = commands.map { command in
            var command = command
            command.group = nil
            return command
        }
        let ranks = bare.map { $0.nameRank(needle) }
        let named: [ComposerSlashCommand] = (0...2).flatMap { rank in
            bare.indices.filter { ranks[$0] == rank }.map { bare[$0] }
        }
        return named.isEmpty ? bare.filter { "\($0.label) \($0.detail)".lowercased().contains(needle) } : named
    }

    /// Neighbours of one group, each to go under its heading.
    static func sections(of commands: [ComposerSlashCommand]) -> [(group: String?, commands: [ComposerSlashCommand])] {
        var sections: [(group: String?, commands: [ComposerSlashCommand])] = []
        for command in commands {
            if let last = sections.indices.last, sections[last].group == command.group {
                sections[last].commands.append(command)
            } else {
                sections.append((command.group, [command]))
            }
        }
        return sections
    }

    /// How closely the name matches the lowercased query, 0 the closest; nil when it does not.
    private func nameRank(_ query: String) -> Int? {
        let name = id.lowercased()
        if name == query { return 0 }
        if name.hasPrefix(query) { return 1 }
        return name.contains(query) ? 2 : nil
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
