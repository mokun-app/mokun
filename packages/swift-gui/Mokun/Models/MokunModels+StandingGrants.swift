import Foundation

/// One "always" the user gave (runtime `contracts/standing-grants-wire.ts`).
struct StandingGrant: Equatable, Identifiable, Sendable {
    enum Kind: String, CaseIterable, Sendable {
        case command, folder, host, credential, connectorTool, site
    }

    enum Cleanup: Equatable, Sendable {
        /// No command starts like this.
        case unusable
        /// Another entry already allows it; nil when several together do.
        case covered(by: String?)
    }

    let kind: Kind
    let value: String
    var label: String? = nil
    var mayWrite: Bool? = nil
    var isShipped = false
    var isForGeneralChats = false
    var countsOutsideProjects = false
    var cleanup: Cleanup? = nil

    var id: String { "\(kind.rawValue)|\(isShipped)|\(isForGeneralChats)|\(value)" }

    init(
        kind: Kind, value: String, label: String? = nil, mayWrite: Bool? = nil, isShipped: Bool = false,
        isForGeneralChats: Bool = false, countsOutsideProjects: Bool = false, cleanup: Cleanup? = nil
    ) {
        self.kind = kind
        self.value = value
        self.label = label
        self.mayWrite = mayWrite
        self.isShipped = isShipped
        self.isForGeneralChats = isForGeneralChats
        self.countsOutsideProjects = countsOutsideProjects
        self.cleanup = cleanup
    }

    /// Nil for a kind this app does not know.
    init?(wire: [String: Any]) {
        guard let kind = (wire["kind"] as? String).flatMap(Kind.init(rawValue:)),
              let value = wire["value"] as? String, !value.isEmpty else { return nil }
        self.init(
            kind: kind, value: value, label: wire["label"] as? String,
            mayWrite: (wire["access"] as? String).map { $0 == "write" },
            isShipped: wire["shipped"] as? Bool ?? false,
            isForGeneralChats: wire["generalChats"] as? Bool ?? false,
            countsOutsideProjects: wire["outsideProjects"] as? Bool ?? false
        )
        switch wire["cleanup"] as? String {
        case "unusable": cleanup = .unusable
        case "covered": cleanup = .covered(by: wire["coveredBy"] as? String)
        default: break
        }
    }

    /// The grant as `revokeStandingGrants` takes it.
    var reference: [String: Any] {
        var reference: [String: Any] = ["kind": kind.rawValue, "value": value]
        if isShipped { reference["shipped"] = true }
        if isForGeneralChats { reference["generalChats"] = true }
        return reference
    }

    /// Whether adding the prefix again puts it back as it was.
    var canBeRestored: Bool { kind == .command && !isShipped && !isForGeneralChats }
}

struct StandingGrants: Equatable, Sendable {
    var grants: [StandingGrant] = []
    /// In a project's list: how many grants for every project apply here too.
    var everywhere = 0

    static func decode(from result: Any?) -> StandingGrants {
        let dict = result as? [String: Any]
        return StandingGrants(
            grants: (dict?["grants"] as? [[String: Any]] ?? []).compactMap(StandingGrant.init(wire:)),
            everywhere: dict?["everywhere"] as? Int ?? 0
        )
    }
}

/// How one grant reads in the list.
extension StandingGrant {
    var title: String {
        if let label, !label.isEmpty { return label }
        return kind == .folder ? KnowledgeIndexPresentation.abbreviate(value, home: NSHomeDirectory()) : value
    }

    var systemImage: String {
        switch kind {
        case .command: return "terminal"
        case .folder: return "folder"
        case .host, .site: return "globe"
        case .credential: return "key"
        case .connectorTool: return MokunSymbol.mcp
        }
    }

    /// What the title does not say: how far the grant goes, or where it counts.
    var detail: String? {
        let place = isForGeneralChats
            ? String(localized: "Only in general chats")
            : countsOutsideProjects ? String(localized: "Also outside projects") : nil
        return [reach, place].compactMap { $0 }.joined(separator: " · ").nilIfEmpty
    }

    private var reach: String? {
        switch kind {
        case .command, .connectorTool: return nil
        case .folder: return mayWrite == true ? String(localized: "Read and write") : String(localized: "Read")
        case .host: return String(localized: "Internet", comment: "A server commands may reach from the sandbox")
        case .credential: return String(localized: "Credential file")
        case .site: return mayWrite == true ? String(localized: "View and operate") : String(localized: "View only")
        }
    }

    /// Why cleaning up offers it.
    var cleanupReason: String? {
        switch cleanup {
        case .unusable: return String(localized: "never applies")
        case .covered(let prefix?): return String(localized: "included in “\(prefix)”")
        case .covered(nil): return String(localized: "included in other entries")
        case nil: return nil
        }
    }
}

/// The filter above the list; only kinds the list holds are offered.
enum StandingGrantFilter: CaseIterable, Identifiable {
    case all, commands, folders, access, connectors, websites

    var id: Self { self }

    var title: String {
        switch self {
        case .all: return String(localized: "All")
        case .commands: return String(localized: "Commands")
        case .folders: return String(localized: "Folders")
        case .access: return String(localized: "Access", comment: "Filter: servers and credential files the sandbox may reach")
        case .connectors: return String(localized: "Connectors")
        case .websites: return String(localized: "Websites")
        }
    }

    func includes(_ kind: StandingGrant.Kind) -> Bool {
        switch self {
        case .all: return true
        case .commands: return kind == .command
        case .folders: return kind == .folder
        case .access: return kind == .host || kind == .credential
        case .connectors: return kind == .connectorTool
        case .websites: return kind == .site
        }
    }
}
