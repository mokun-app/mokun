import Foundation

/// One page of a design: a single HTML file. Pages of one folder are variants of the same design.
struct DesignPage: Equatable, Hashable, Identifiable {
    /// The chat-relative file ref (`artifacts/<folder>/<page>.html`).
    let ref: String
    let title: String?
    /// Last write (ms epoch): a new picture is asked for when it changes.
    var modifiedAt: Double = 0
    var id: String { ref }

    /// What the page picker and the viewer's title show: the page's own title, else its file name.
    var label: String {
        if let title, !title.isEmpty { return title }
        let file = ref.split(separator: "/").last.map(String.init) ?? ref
        return (file as NSString).deletingPathExtension
    }
}

/// The pages of one artifact folder (`listChatArtifactPreviews`), addressed through the chat that owns them.
struct DesignUnit: Equatable, Hashable, Identifiable {
    let sessionId: String
    /// `artifacts/<folder>`, or the page's own ref when it sits directly in artifacts/.
    let unit: String
    let modifiedAt: Double
    let pages: [DesignPage]
    /// The Mac can export the unit as slides: it is a deck, and the page itself pages through its slides.
    let isDeck: Bool
    /// The export formats the runtime lists for the unit (`exports`): what a page of it can be shared as.
    var exports: [String] = []

    var id: String { sessionId + "/" + unit }
}

/// A page with the chat that owns it: what the viewer shows, comments on and asks a thumbnail of.
struct DesignPageRef: Equatable, Hashable, Identifiable {
    let sessionId: String
    let page: DesignPage
    let isDeck: Bool
    var exports: [String] = []
    var id: String { sessionId + "/" + page.ref }
    /// Identifies the page as it is now: a changed page has another key, so its old picture is not reused.
    var pictureKey: String { id + "@" + String(Int(page.modifiedAt)) }
}

/// One design of the Mac's Design tab: a design project, with the folder it sits in (nil: loose) and the chat the
/// phone reads its pages through.
struct DesignSummary: Hashable, Identifiable {
    let id: String
    let name: String
    let folderName: String?
    /// The design's most recently updated chat; any chat of the design lists all its pages.
    let readingChatId: String
}

enum DesignListing {
    /// The units of a `listChatArtifactPreviews` reply; a unit without pages or a malformed row is skipped.
    static func decodeUnits(reply data: Data) -> [DesignUnit]? {
        struct Page: Decodable { let ref: String?; let title: String?; let modifiedAt: Double? }
        struct Unit: Decodable {
            let sessionId: String?
            let unit: String?
            let modifiedAt: Double?
            let pages: [Page]?
            let exports: [String]?
        }
        struct Body: Decodable { let success: Bool?; let units: [Unit]? }
        struct Reply: Decodable { let result: Body? }
        guard let body = (try? JSONDecoder().decode(Reply.self, from: data))?.result,
              body.success != false, let units = body.units else { return nil }
        return units.compactMap { raw in
            guard let sessionId = raw.sessionId, !sessionId.isEmpty, let unit = raw.unit, !unit.isEmpty else { return nil }
            let pages = (raw.pages ?? []).compactMap { page -> DesignPage? in
                guard let ref = page.ref, !ref.isEmpty else { return nil }
                return DesignPage(ref: ref, title: page.title, modifiedAt: page.modifiedAt ?? 0)
            }
            guard !pages.isEmpty else { return nil }
            let isDeck = (raw.exports ?? []).contains { $0 == "pptx" || $0 == "pptx_image" }
            return DesignUnit(
                sessionId: sessionId, unit: unit, modifiedAt: raw.modifiedAt ?? 0, pages: pages, isDeck: isDeck, exports: raw.exports ?? [])
        }
    }

    /// Every page of a design, newest folder first, variants in the order the runtime lists them.
    static func pages(of units: [DesignUnit]) -> [DesignPageRef] {
        units.sorted { $0.modifiedAt > $1.modifiedAt }.flatMap { unit in
            unit.pages.map { DesignPageRef(sessionId: unit.sessionId, page: $0, isDeck: unit.isDeck, exports: unit.exports) }
        }
    }

    /// The designs the phone lists: every design project that has a chat, loose ones and folders alike, most
    /// recently worked on first.
    static func summaries(
        catalog: [ChatProjectEntry], folderNames: [String: String], designChats: [SessionSummary]
    ) -> [DesignSummary] {
        var latest: [String: SessionSummary] = [:]
        for chat in designChats {
            guard let project = chat.projectId else { continue }
            if (latest[project]?.updatedAt ?? -1) < (chat.updatedAt ?? 0) { latest[project] = chat }
        }
        return catalog.filter(\.isDesign).compactMap { entry -> (DesignSummary, Double)? in
            guard let chat = latest[entry.id] else { return nil }
            let folder = entry.designFolderId.flatMap { folderNames[$0] }
            let summary = DesignSummary(id: entry.id, name: entry.name, folderName: folder, readingChatId: chat.id)
            return (summary, chat.updatedAt ?? 0)
        }
        .sorted { $0.1 > $1.1 }
        .map(\.0)
    }
}
