import Foundation

/// A repo the Mac can run code chats in, as `listCodeProjects` names it: a stable id (its `/code/<id>`
/// base path), the folder name, and whether that repo's code runtime is up. Never a path.
struct CodeProject: Equatable, Hashable, Identifiable {
    let projectId: String
    let name: String
    let live: Bool
    var id: String { projectId }
}

/// The `listCodeProjects` answer. `enabled` is the Mac's "Allow code chats from your phone" switch.
struct CodeProjectsReply: Equatable {
    var enabled = false
    var projects: [CodeProject] = []

    /// The Code row of the drawer: only while the Mac allows code chats and has a repo to open.
    var showsInDrawer: Bool { enabled && !projects.isEmpty }

    /// Whether a reply with this status says what the Mac offers: the list, or an older Mac's "no such
    /// method". A sleeping runtime, a lockout or a failure says nothing about the repos.
    static func isVerdict(status: Int) -> Bool { [200, 400, 403, 404].contains(status) }

    /// A reply an older Mac cannot give (`unknown method`, 403) reads as "no code" rather than an error.
    static func decode(reply data: Data?) -> CodeProjectsReply {
        struct Row: Decodable {
            let projectId: String?
            let name: String?
            let live: Bool?
        }
        struct Body: Decodable { let enabled: Bool?; let projects: [Row]? }
        struct Wrapper: Decodable { let result: Body? }
        guard let data, let body = (try? JSONDecoder().decode(Wrapper.self, from: data))?.result else {
            return CodeProjectsReply()
        }
        let projects = (body.projects ?? []).compactMap { row -> CodeProject? in
            guard let id = row.projectId, !id.isEmpty else { return nil }
            return CodeProject(projectId: id, name: row.name ?? id, live: row.live ?? false)
        }
        return CodeProjectsReply(enabled: body.enabled ?? false, projects: projects)
    }
}

extension CodeProjectsReply {
    /// The repos as last seen; none of them is live while the Mac is out of reach.
    init(cached: CachedCodeProjects) {
        self.init(enabled: cached.enabled, projects: cached.projects.map {
            CodeProject(projectId: $0.projectId, name: $0.name, live: false)
        })
    }
}

extension CachedCodeProjects {
    init(_ reply: CodeProjectsReply) {
        self.init(enabled: reply.enabled, projects: reply.projects.map { Row(projectId: $0.projectId, name: $0.name) })
    }
}

/// `wakeCodeProject`: the Mac starts that repo's code runtime.
enum WakeAnswer: Equatable {
    case live, waking, disabled, unknown
    /// An older Mac that has no such method, or no answer at all.
    case unsupported

    static func decode(reply data: Data?, status: Int?) -> WakeAnswer {
        struct Body: Decodable { let status: String? }
        struct Wrapper: Decodable { let result: Body? }
        guard status == 200, let data,
              let raw = (try? JSONDecoder().decode(Wrapper.self, from: data))?.result?.status else { return .unsupported }
        switch raw {
        case "live": return .live
        case "waking": return .waking
        case "disabled": return .disabled
        case "unknown": return .unknown
        default: return .unsupported
        }
    }
}

extension CompanionAPI {
    /// The repos the phone may open code chats in (chat surface). An older Mac answers "no code"; while
    /// the Mac cannot answer, the repos as last seen.
    func listCodeProjects() async -> CodeProjectsReply {
        guard let answered = await rawAction("listCodeProjects", params: [:]),
              CodeProjectsReply.isVerdict(status: answered.status) else {
            return ChatCache.loadCodeProjects().map(CodeProjectsReply.init(cached:)) ?? CodeProjectsReply()
        }
        let reply = CodeProjectsReply.decode(reply: answered.data)
        ChatCache.saveCodeProjects(CachedCodeProjects(reply))
        return reply
    }

    /// Ask the Mac to start a repo's code runtime (chat surface).
    func wakeCodeProject(_ projectId: String) async -> WakeAnswer {
        let reply = await rawAction("wakeCodeProject", params: ["projectId": projectId])
        return WakeAnswer.decode(reply: reply?.data, status: reply?.status)
    }
}
