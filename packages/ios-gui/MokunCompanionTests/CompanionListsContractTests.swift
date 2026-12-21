import CoreGraphics
import XCTest
@testable import MokunCompanion

/// `contracts/companion-lists.json`, the app's half: the age of a row, its actions and origin, the drawer's
/// rows, the project catalog, the drawer gestures and the shell's small decisions. The date groups and the
/// library filters are read by `CompanionListsContractTests` in MokunGUIKit.
final class CompanionListsContractTests: XCTestCase {
    private typealias Json = [String: Any]

    private func table() throws -> Json {
        let url = URL(fileURLWithPath: #filePath)
            .deletingLastPathComponent().deletingLastPathComponent()
            .deletingLastPathComponent().deletingLastPathComponent()
            .appendingPathComponent("contracts/companion-lists.json")
        return try XCTUnwrap(JSONSerialization.jsonObject(with: Data(contentsOf: url)) as? Json)
    }

    private func cases(_ key: String) throws -> [Json] {
        let all = try XCTUnwrap(try table()[key] as? [Json], key)
        XCTAssertFalse(all.isEmpty, key)
        return all
    }

    private func name(_ entry: Json) -> String { entry["name"] as? String ?? "" }

    private func number(_ value: Any?) -> Double? { (value as? NSNumber)?.doubleValue }

    private func session(_ raw: Json) throws -> SessionSummary {
        try JSONDecoder().decode(SessionSummary.self, from: JSONSerialization.data(withJSONObject: raw))
    }

    private func sessions(_ raw: Any?) throws -> [SessionSummary] { try (raw as? [Json] ?? []).map(session) }

    private func calendar(_ zone: String) throws -> Calendar {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = try XCTUnwrap(TimeZone(identifier: zone))
        return calendar
    }

    private func date(_ ms: Any?) -> Date { Date(timeIntervalSince1970: (number(ms) ?? 0) / 1000) }

    private func actionName(_ action: ChatRowAction) -> String {
        let names: [ChatRowAction: String] = [
            .pin: "pin", .unpin: "unpin", .archive: "archive", .restore: "restore", .rename: "rename", .delete: "delete"
        ]
        return names[action] ?? ""
    }

    func testChatAge() throws {
        let now = Date(timeIntervalSince1970: 1_700_000_000)
        let utc = try calendar("UTC")
        let english = Locale(identifier: "en_US")
        for entry in try cases("chatAge") {
            let text = ChatAge.text(
                for: now.addingTimeInterval(-(number(entry["secondsAgo"]) ?? 0)), now: now, calendar: utc, locale: english)
            if let want = entry["english"] as? String { XCTAssertEqual(text, want, name(entry)) }
            if let month = entry["englishContains"] as? String { XCTAssertTrue(text.contains(month), text) }
        }
    }

    func testRowPolicyAndOrigin() throws {
        for entry in try cases("rowPolicy") {
            var raw: Json = ["id": "s"]
            if let kind = entry["kind"] as? String { raw["kind"] = kind }
            if entry["archived"] as? Bool == true { raw["archivedAt"] = 1 }
            if entry["pinned"] as? Bool == true { raw["pinnedAt"] = 1 }
            let row = try session(raw)
            XCTAssertEqual(ChatRowPolicy.leadingSwipe(for: row).map(actionName), entry["leading"] as? [String], name(entry))
            XCTAssertEqual(ChatRowPolicy.trailingSwipe(for: row).map(actionName), entry["trailing"] as? [String], name(entry))
            XCTAssertEqual(ChatRowPolicy.contextMenu(for: row).map(actionName), entry["contextMenu"] as? [String], name(entry))
        }
        let confirms = try XCTUnwrap(try table()["confirms"] as? [String: Bool])
        for action in [ChatRowAction.pin, .unpin, .archive, .restore, .rename, .delete] {
            XCTAssertEqual(action.requiresConfirmation, confirms[actionName(action)], actionName(action))
        }
        for entry in try cases("origin") {
            var raw: Json = ["id": "s"]
            for key in ["kind", "projectId", "projectName", "projectIcon", "projectColor"] {
                if let value = entry[key] as? String { raw[key] = value }
            }
            let want = entry["expect"] as? Json ?? [:]
            switch ChatRowOrigin.of(try session(raw)) {
            case .code: XCTAssertEqual(want["origin"] as? String, "code", name(entry))
            case .none: XCTAssertEqual(want["origin"] as? String, "none", name(entry))
            case .project(let projectName, let icon, let color):
                XCTAssertEqual(want["origin"] as? String, "project", name(entry))
                XCTAssertEqual(projectName, want["name"] as? String, name(entry))
                XCTAssertEqual(icon, want["icon"] as? String, name(entry))
                XCTAssertEqual(color, want["color"] as? String, name(entry))
            }
        }
    }

    func testListLayoutAndArchivePage() throws {
        for entry in try cases("listLayout") {
            let scope: ChatsListLayout.Scope = (entry["scope"] as? String).map { $0 == "recents" ? .recents : .project($0) } ?? .recents
            let layout = ChatsListLayout.make(
                sessions: try sessions(entry["sessions"]), scope: scope, now: date(entry["nowMs"]),
                calendar: try calendar(entry["timeZone"] as? String ?? "UTC"))
            XCTAssertEqual(layout.rows.map(\.id), entry["rows"] as? [String], name(entry))
            XCTAssertEqual(layout.archivedCount, (entry["archivedCount"] as? NSNumber)?.intValue, name(entry))
            XCTAssertEqual(layout.showsArchiveRow, entry["showsArchiveRow"] as? Bool, name(entry))
        }
        for entry in try cases("archivePage") {
            XCTAssertEqual(ChatsListLayout.archived(try sessions(entry["sessions"])).map(\.id), entry["ids"] as? [String], name(entry))
        }
    }

    private func entries(_ raw: Any?) -> [ChatProjectEntry]? {
        (raw as? [Json])?.map { e in
            ChatProjectEntry(
                id: e["id"] as? String ?? "", name: e["name"] as? String ?? "", workspaceRoot: e["workspaceRoot"] as? String,
                icon: e["icon"] as? String, color: e["color"] as? String, pinned: e["pinned"] as? Bool ?? false,
                isDesign: e["isDesign"] as? Bool ?? false, archived: e["archived"] as? Bool ?? false,
                purpose: e["purpose"] as? String ?? "", fileCount: (e["fileCount"] as? NSNumber)?.intValue ?? 0,
                hasInstructions: e["hasInstructions"] as? Bool ?? false)
        }
    }

    private func groupFacts(_ group: ChatProjectGroup) -> Json {
        [
            "id": group.id, "name": group.name, "sessionIds": group.sessions.map(\.id),
            "workspaceRoot": group.workspaceRoot ?? NSNull(), "icon": group.icon ?? NSNull(), "color": group.color ?? NSNull(),
            "pinned": group.pinned, "archived": group.archived, "purpose": group.purpose,
            "fileCount": group.fileCount, "hasInstructions": group.hasInstructions
        ]
    }

    func testProjectCatalog() throws {
        for entry in try cases("projectCatalog") {
            let catalog = entries(entry["catalog"])
            let kept = ChatProjectCatalog.reconcile(try sessions(entry["sessions"]), catalog: catalog)
            if let want = entry["reconciled"] as? [Json] {
                let got = kept.map { [$0.id, $0.projectName, $0.projectIcon, $0.projectColor, $0.projectPinned.map { "\($0)" }] }
                let wanted = want.map { w in
                    [w["id"] as? String, w["projectName"] as? String, w["projectIcon"] as? String, w["projectColor"] as? String,
                     (w["projectPinned"] as? Bool).map { "\($0)" }]
                }
                XCTAssertEqual(got, wanted, name(entry))
            }
            let groups = ChatProjectCatalog.groups(sessions: kept, catalog: catalog)
            XCTAssertEqual(
                groups.map { NSDictionary(dictionary: groupFacts($0)) },
                (entry["groups"] as? [Json] ?? []).map { NSDictionary(dictionary: $0) }, name(entry))
            let archived = ChatProjectCatalog.archivedGroups(sessions: kept, catalog: catalog)
            XCTAssertEqual(
                archived.map { NSDictionary(dictionary: groupFacts($0)) },
                (entry["archivedGroups"] as? [Json] ?? []).map { NSDictionary(dictionary: $0) }, name(entry))
        }
    }

    func testDrawerGestures() throws {
        let drawer = try XCTUnwrap(try table()["drawer"] as? Json)
        let constants = try XCTUnwrap(drawer["constants"] as? Json)
        XCTAssertEqual(DrawerGesture.widthFraction, CGFloat(number(constants["widthFraction"]) ?? 0))
        XCTAssertEqual(DrawerGesture.openZoneFraction, CGFloat(number(constants["openZoneFraction"]) ?? 0))
        XCTAssertEqual(DrawerGesture.horizontalBias, CGFloat(number(constants["horizontalBias"]) ?? 0))
        XCTAssertEqual(DrawerGesture.minimumTravel, CGFloat(number(constants["minimumTravel"]) ?? 0))
        XCTAssertEqual(DrawerGesture.drawerParallax, CGFloat(number(constants["drawerParallax"]) ?? 0))
        XCTAssertEqual(DrawerGesture.edgeSlack, CGFloat(number(constants["edgeSlack"]) ?? 0))
        XCTAssertEqual(DrawerGesture.cardRadius, CGFloat(number(constants["cardRadius"]) ?? 0))
        func f(_ entry: Json, _ key: String) -> CGFloat { CGFloat(number(entry[key]) ?? 0) }
        func drag(_ entry: Json) -> CGSize { CGSize(width: f(entry, "dx"), height: f(entry, "dy")) }
        for entry in drawer["width"] as? [Json] ?? [] {
            XCTAssertEqual(DrawerGesture.width(container: f(entry, "container")), f(entry, "width"), accuracy: 1e-9)
        }
        for entry in drawer["opens"] as? [Json] ?? [] {
            XCTAssertEqual(
                DrawerGesture.opens(startX: f(entry, "startX"), translation: drag(entry), container: f(entry, "container")),
                entry["expect"] as? Bool, name(entry))
        }
        for entry in drawer["closes"] as? [Json] ?? [] {
            XCTAssertEqual(DrawerGesture.closes(translation: drag(entry)), entry["expect"] as? Bool, name(entry))
        }
        let owners: [DrawerGesture.Owner: String] = [.undecided: "undecided", .drawer: "drawer", .content: "content"]
        for entry in drawer["owner"] as? [Json] ?? [] {
            let owner = DrawerGesture.owner(
                open: entry["open"] as? Bool ?? false, startX: f(entry, "startX"), translation: drag(entry),
                container: f(entry, "container"))
            XCTAssertEqual(owners[owner], entry["expect"] as? String, name(entry))
        }
        for entry in drawer["contentKeepsRightwardDrag"] as? [Json] ?? [] {
            XCTAssertEqual(
                DrawerGesture.contentKeepsRightwardDrag(
                    offsetX: f(entry, "offsetX"), leadingInset: f(entry, "leadingInset"),
                    contentWidth: f(entry, "contentWidth"), viewportWidth: f(entry, "viewportWidth")),
                entry["expect"] as? Bool, name(entry))
        }
        for entry in drawer["drawerOffset"] as? [Json] ?? [] {
            XCTAssertEqual(
                DrawerGesture.drawerOffset(progress: Double(f(entry, "progress")), width: f(entry, "width")),
                f(entry, "expect"), accuracy: 1e-9, name(entry))
        }
        for entry in drawer["progress"] as? [Json] ?? [] {
            XCTAssertEqual(
                DrawerGesture.progress(open: entry["open"] as? Bool ?? false, drag: f(entry, "drag"), width: f(entry, "width")),
                Double(f(entry, "expect")), accuracy: 1e-9, name(entry))
        }
        for entry in drawer["settlesOpen"] as? [Json] ?? [] {
            XCTAssertEqual(
                DrawerGesture.settlesOpen(
                    open: entry["open"] as? Bool ?? false, predictedTravel: f(entry, "predictedTravel"), width: f(entry, "width")),
                entry["expect"] as? Bool, name(entry))
        }
    }

    private func target(_ text: String) throws -> ChatTarget {
        let parts = text.split(separator: ":", maxSplits: 1).map(String.init)
        if parts[0] == "draft" { return .draft(DraftChat(id: UUID(uuidString: "00000000-0000-0000-0000-00000000000\(parts[1])") ?? UUID())) }
        return .chat(try session(["id": parts[1]]))
    }

    func testShellDecisions() throws {
        let shell = try XCTUnwrap(try table()["shell"] as? Json)
        XCTAssertEqual(ChatProjectCatalog.genericId, shell["genericProjectId"] as? String)
        XCTAssertEqual(DraftPickerLayout.visibleRepos, (shell["visibleRepos"] as? NSNumber)?.intValue)
        func list(_ raw: Any?) throws -> [SessionSummary] {
            try (raw as? [Json] ?? []).map { try session(["id": $0["id"] ?? "", "archivedAt": $0["archived"] as? Bool == true ? 1 : NSNull()]) }
        }
        for entry in shell["chatLeftList"] as? [Json] ?? [] {
            XCTAssertEqual(
                ChatShellPolicy.chatLeftList(id: entry["id"] as? String ?? "", old: try list(entry["old"]), new: try list(entry["new"])),
                entry["expect"] as? Bool, name(entry))
        }
        for entry in shell["asksBeforeLeaving"] as? [Json] ?? [] {
            XCTAssertEqual(
                ChatShellPolicy.asksBeforeLeaving(
                    current: try target(entry["current"] as? String ?? ""), next: try target(entry["next"] as? String ?? ""),
                    currentIsIncognito: entry["incognito"] as? Bool ?? false),
                entry["expect"] as? Bool, name(entry))
        }
        for entry in shell["createRequest"] as? [Json] ?? [] {
            let project = (entry["projectId"] as? String).map {
                DraftProject(ChatProjectGroup(id: $0, name: "P", sessions: [], workspaceRoot: nil, icon: nil, color: nil))
            }
            let request = ChatDraftPolicy.createRequest(for: DraftChat(project: project, incognito: entry["incognito"] as? Bool ?? false))
            let want = entry["expect"] as? Json ?? [:]
            XCTAssertEqual(request.chatProjectId, want["chatProjectId"] as? String, name(entry))
            XCTAssertEqual(request.incognito, want["incognito"] as? Bool, name(entry))
        }
        for entry in shell["pickerTitle"] as? [Json] ?? [] {
            let project = (entry["projectName"] as? String).map {
                DraftProject(ChatProjectGroup(id: "p", name: $0, sessions: [], workspaceRoot: nil, icon: nil, color: nil))
            }
            let code = (entry["codeName"] as? String).map { CodeProject(projectId: "r", name: $0, live: true) }
            let title = ChatDraftPolicy.pickerTitle(DraftChat(project: project, codeProject: code), generic: "<generic>")
            XCTAssertEqual(title, entry["title"] as? String ?? "<generic>", name(entry))
        }
        for entry in shell["projectChoices"] as? [Json] ?? [] {
            let groups = try (entry["groups"] as? [Json] ?? []).map { raw -> ChatProjectGroup in
                let design = raw["design"] as? Bool == true
                let chats = design ? [try session(["id": "d", "projectDesign": true])] : []
                return ChatProjectGroup(
                    id: raw["id"] as? String ?? "", name: "P", sessions: chats, workspaceRoot: nil, icon: nil, color: nil,
                    archived: raw["archived"] as? Bool ?? false)
            }
            XCTAssertEqual(ChatDraftPolicy.projectChoices(groups).map(\.id), entry["ids"] as? [String], name(entry))
        }
        for entry in shell["pickerLayout"] as? [Json] ?? [] {
            let repos = (0..<((entry["repos"] as? NSNumber)?.intValue ?? 0)).map { CodeProject(projectId: "r\($0)", name: "R\($0)", live: false) }
            let layout = DraftPickerLayout.make(projects: [], code: CodeProjectsReply(enabled: entry["enabled"] as? Bool ?? false, projects: repos))
            XCTAssertEqual(layout.repos.count, (entry["visible"] as? NSNumber)?.intValue, name(entry))
            XCTAssertEqual(layout.moreRepos.count, (entry["more"] as? NSNumber)?.intValue, name(entry))
        }
        for entry in shell["notificationTarget"] as? [Json] ?? [] {
            let rows = try (entry["sessions"] as? [String] ?? []).map { try session(["id": $0]) }
            let found = ChatShellPolicy.notificationTarget(sessionId: entry["sessionId"] as? String ?? "", sessions: rows) != nil
            XCTAssertEqual(found, entry["found"] as? Bool, name(entry))
        }
    }
}
