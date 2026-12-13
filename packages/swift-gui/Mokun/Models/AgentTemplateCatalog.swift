import Foundation

// Pure mapping of the runtime's template catalog (`listAgentTemplates`) to what
// the Agents page shows and what "Use template" pre-fills. The runtime owns the
// templates, their words and their hints; nothing here invents one.

enum AgentTemplateCategory: String, CaseIterable, Hashable, Sendable {
    case work, documents, learning, home, watchers
    case onCall = "on_call"

    var title: String {
        switch self {
        case .work: return String(localized: "Work")
        case .documents: return String(localized: "Documents")
        case .learning: return String(localized: "Learning")
        case .home: return String(localized: "Home")
        case .watchers: return String(localized: "Watchers")
        case .onCall: return String(localized: "On call")
        }
    }

    var systemImage: String {
        switch self {
        case .work: return "briefcase"
        case .documents: return "doc.text"
        case .learning: return "graduationcap"
        case .home: return "house"
        case .watchers: return "eye"
        case .onCall: return "at"
        }
    }
}

/// What the Mac knows about the user's MCP connectors: the catalog's titles and which are connected.
struct AgentConnectorState: Equatable, Sendable {
    var titles: [String: String] = [:]
    var connected: Set<String> = []

    static let unknown = AgentConnectorState()
}

/// What the user still has to fill in before a template is useful (`setup` hints).
enum AgentTemplateSetup: String, Hashable, Sendable {
    case time, folder, text

    var hint: String {
        switch self {
        case .time: return String(localized: "Pick a time")
        case .folder: return String(localized: "Choose a folder")
        case .text: return String(localized: "Fill in the details")
        }
    }
}

struct AgentConnectorNeed: Equatable, Identifiable, Sendable {
    let id: String
    let title: String
    let connected: Bool
}

/// One template as a row of the Templates section.
struct AgentTemplateCard: Identifiable, Equatable, Sendable {
    let id: String
    let title: String
    let description: String
    /// nil for a category a newer runtime adds: listed under All only.
    let category: AgentTemplateCategory?
    /// "Weekdays at 08:00"; nil without a trigger the form can show.
    let triggerSummary: String?
    let connectors: [AgentConnectorNeed]
    let setup: [AgentTemplateSetup]
    /// "Use template" asks for the folder first: the template names one that the trigger and the grant are written for.
    var choosesFolder = false

    /// The line under the description: when it runs, then what is left to set up.
    var caption: String? {
        let parts = ([triggerSummary] + setup.map { Optional($0.hint) }).compactMap { $0 }
        return parts.isEmpty ? nil : parts.joined(separator: " · ")
    }

    var missingConnectors: [AgentConnectorNeed] { connectors.filter { !$0.connected } }

    /// "Needs Linear, Notion"; nil when every connector is connected or none is hinted.
    var connectorHint: String? {
        let names = missingConnectors.map(\.title)
        return names.isEmpty ? nil : String(localized: "Needs \(ListFormatter.localizedString(byJoining: names))")
    }
}

/// Where the editor puts the cursor after "Use template": the piece the template cannot know.
enum AgentEditorFocus: Equatable, Sendable {
    /// The trigger sheet, editing the trigger at the index, or adding one that starts as a single date and time.
    case trigger(index: Int?)
    case instruction
    /// The title field (the handle follows it until typed into).
    case title
    case handle
    /// The command of a script agent.
    case command
}

/// "Use template": the fields a template fills in, and the piece left to the user.
struct AgentTemplateSeed: Equatable {
    var title: String
    var handle: String
    var instruction: String
    var triggers: [AgentTrigger]
    var tools: [String]
    var grants: [String]
    var notifyMode: AgentNotifyMode
    var session: String
    var deliver: [String]
    var focus: AgentEditorFocus?
}

enum AgentTemplateCatalog {
    static func cards(
        _ templates: [BundledAgentTemplate],
        connectors: AgentConnectorState = .unknown,
        showsTriggers: Bool = true
    ) -> [AgentTemplateCard] {
        templates.map { template in
            AgentTemplateCard(
                id: template.id,
                title: template.title,
                description: template.description,
                category: AgentTemplateCategory(rawValue: template.category),
                triggerSummary: showsTriggers ? triggerSummary(template) : nil,
                connectors: template.connectors.map { id in
                    AgentConnectorNeed(id: id, title: connectors.titles[id] ?? fallbackTitle(id), connected: connectors.connected.contains(id))
                },
                setup: template.setup.compactMap(AgentTemplateSetup.init(rawValue:)),
                choosesFolder: showsTriggers && template.setup.contains("folder") && template.grantFolder != nil
            )
        }
    }

    /// Categories that have at least one template, in the catalog's own order.
    static func categories(in cards: [AgentTemplateCard]) -> [AgentTemplateCategory] {
        let present = Set(cards.compactMap(\.category))
        return AgentTemplateCategory.allCases.filter(present.contains)
    }

    static func filter(_ cards: [AgentTemplateCard], by category: AgentTemplateCategory?) -> [AgentTemplateCard] {
        guard let category else { return cards }
        return cards.filter { $0.category == category }
    }

    /// A connector id the Mac has no title for reads as its id with a capital.
    static func fallbackTitle(_ id: String) -> String {
        id.prefix(1).uppercased() + id.dropFirst()
    }

    private static func triggerSummary(_ template: BundledAgentTemplate) -> String? {
        let kept = template.triggers.indices.filter { index in
            if case .folder(let folder) = template.triggers[index] { return !folder.path.isEmpty }
            return true
        }
        guard !kept.isEmpty else { return nil }
        let summaries = kept.map { template.triggerSummaries.indices.contains($0) ? template.triggerSummaries[$0] : "" }
        return AgentTriggerFormat.line(summaries: summaries, triggers: kept.map { template.triggers[$0] })
    }

    /// What the editor starts with. `editsTriggers` is false in a code workspace, where an agent starts with `@` only.
    static func seed(_ template: BundledAgentTemplate, editsTriggers: Bool = true, folder: String? = nil) -> AgentTemplateSeed {
        var triggers = editsTriggers ? template.triggers : []
        var grants = template.grants
        if let folder = folder?.nilIfEmpty, let placeholder = template.grantFolder {
            triggers = triggers.map { relocated($0, from: placeholder, to: folder) }
            grants = grants.map { $0.replacingOccurrences(of: placeholder, with: folder) }
        }
        return AgentTemplateSeed(
            title: template.title,
            handle: template.handle,
            instruction: template.instruction,
            triggers: triggers,
            tools: template.tools,
            grants: grants,
            notifyMode: AgentNotifyMode(wire: template.notifyMode),
            session: template.session,
            deliver: template.deliver,
            focus: focus(for: template, triggers: triggers, editsTriggers: editsTriggers)
        )
    }

    /// A folder trigger with the template's folder text replaced; other triggers are untouched.
    static func relocated(_ trigger: AgentTrigger, from placeholder: String, to folder: String) -> AgentTrigger {
        guard case .folder(var watched) = trigger else { return trigger }
        watched.path = watched.path.replacingOccurrences(of: placeholder, with: folder)
        return .folder(watched)
    }

    /// Time first (no clock in the template), then the folder, then the instruction text.
    static func focus(for template: BundledAgentTemplate, triggers: [AgentTrigger], editsTriggers: Bool) -> AgentEditorFocus? {
        let setup = template.setup
        if editsTriggers, setup.contains("time") {
            return .trigger(index: triggers.firstIndex { if case .schedule = $0 { return true } else { return false } })
        }
        if editsTriggers, setup.contains("folder") {
            return .trigger(index: triggers.firstIndex { if case .folder = $0 { return true } else { return false } })
        }
        return setup.contains("text") ? .instruction : nil
    }
}
