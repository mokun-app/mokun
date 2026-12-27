import Foundation

/// The project index as the app finds it at launch, before a runtime answers: its projects in the order the
/// runtime will list them, pinned ones on top.
struct ChatProjectIndexSnapshot: Decodable {
    var activeProjectId: String?
    var projects: [ChatProject]
    var designFolders: [DesignFolder]

    /// One undecodable entry must not hide every other project.
    private struct Lossy: Decodable {
        let project: ChatProject?
        init(from decoder: Decoder) throws { project = try? ChatProject(from: decoder) }
    }

    private enum CodingKeys: String, CodingKey { case activeProjectId, projects, projectOrder, designFolders }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        activeProjectId = try c.decodeIfPresent(String.self, forKey: .activeProjectId)
        let placed = ChatProjectStore.placing(
            (try? c.decodeIfPresent([String].self, forKey: .projectOrder)) ?? [],
            in: try c.decode([Lossy].self, forKey: .projects).compactMap(\.project)
        )
        projects = placed.filter(\.isPinned) + placed.filter { !$0.isPinned }
        designFolders = ((try? c.decodeIfPresent([DesignFolder.Lossy].self, forKey: .designFolders)) ?? [])
            .compactMap(\.folder)
    }

    /// Launch-time read of the runtime-owned index. Never written from here; an
    /// unreadable index reads as empty and the runtime repairs it on start.
    static func read(under appSupportRoot: URL) -> ChatProjectIndexSnapshot? {
        let url = appSupportRoot
            .appendingPathComponent("Chat Projects", isDirectory: true)
            .appendingPathComponent("index.json")
        guard let data = try? Data(contentsOf: url) else { return nil }
        do {
            return try JSONDecoder().decode(ChatProjectIndexSnapshot.self, from: data)
        } catch {
            NSLog("[ChatProjectStore] index unreadable at launch: %@", String(describing: error))
            return nil
        }
    }
}
