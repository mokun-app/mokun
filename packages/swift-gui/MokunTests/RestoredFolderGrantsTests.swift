import XCTest
@testable import Mokun

@MainActor
private final class GrantsPort: RestoredFolderGrantsPort {
    var listed: [RestoredFolderGrant] = []
    var failing: [String: String] = [:]
    var unreachable = false
    private(set) var calls: [String] = []

    func listRestoredFolderGrants() async throws -> RestoredFolderGrantsReply {
        calls.append("list")
        return try reply()
    }

    func confirmRestoredFolderGrants(ids: [String]) async throws -> RestoredFolderGrantsReply {
        calls.append("confirm \(ids.joined(separator: ","))")
        listed.removeAll { ids.contains($0.id) && failing[$0.id] == nil }
        let failed = ids.compactMap { id in failing[id].map { RestoredFolderGrantsReply.Failure(id: id, error: $0) } }
        return try reply(failed: failed)
    }

    func dropRestoredFolderGrants(ids: [String]) async throws -> RestoredFolderGrantsReply {
        calls.append("drop \(ids.joined(separator: ","))")
        listed.removeAll { ids.contains($0.id) }
        return try reply()
    }

    private func reply(failed: [RestoredFolderGrantsReply.Failure]? = nil) throws -> RestoredFolderGrantsReply {
        if unreachable { throw URLError(.cannotConnectToHost) }
        return RestoredFolderGrantsReply(grants: listed, failed: failed)
    }
}

@MainActor
final class RestoredFolderGrantsTests: XCTestCase {
    private let wire = """
    {"success":true,"grants":[
      {"id":"g1","kind":"working-folder","ownerType":"project","ownerId":"p1","ownerName":"Garden plan",
       "path":"/Volumes/Archive/garden","access":"write"},
      {"id":"g2","kind":"allowed-path","ownerType":"app","ownerId":"","path":"/Volumes/Archive/shared","access":"read"},
      {"id":"g3","kind":"memory-link","ownerType":"project","ownerId":"p1","ownerName":"Garden plan",
       "path":"p2","linkName":"Balcony","access":"read"},
      {"id":"g4","kind":"working-folder","ownerType":"chat","ownerId":"c1","path":"/Volumes/Archive/notes","access":"write"}
    ]}
    """

    private func decoded() throws -> [RestoredFolderGrant] {
        try JSONDecoder().decode(RestoredFolderGrantsReply.self, from: Data(wire.utf8)).grants
    }

    func testTheListDecodesAndGroupsByOwnerInItsOrder() throws {
        let groups = RestoredGrantGroup.make(try decoded())

        XCTAssertEqual(groups.map(\.id), ["project/p1", "app/", "chat/c1"])
        XCTAssertEqual(groups[0].grants.map(\.id), ["g1", "g3"])
        XCTAssertEqual(groups[0].title, "Garden plan")
        XCTAssertEqual(groups[1].title, String(localized: "Remembered folders"))
        XCTAssertNil(groups[1].kindText)
        XCTAssertEqual(groups[2].title, String(localized: "Untitled chat"))
        XCTAssertEqual(groups[2].kindText, String(localized: "Chat"))
        XCTAssertEqual(groups[0].grants[1].folderText(home: "/Users/demo"), "Balcony")
        XCTAssertEqual(groups[0].grants[0].accessText, String(localized: "Read & write"))
    }

    func testARestoreResultCarriesTheWaitingAccess() throws {
        let json = """
        {"success":true,"pendingFolderGrants":[
          {"id":"g1","kind":"read-only","ownerType":"design-folder","ownerId":"d1","ownerName":"Posters",
           "path":"/Volumes/Archive/posters","access":"read"}]}
        """
        let result = try JSONDecoder().decode(MokunAPIService.MokunBackupResult.self, from: Data(json.utf8))

        XCTAssertEqual(result.pendingFolderGrants?.map(\.id), ["g1"])
    }

    func testAllowingReloadsAndKeepsAFailedEntryWithItsReason() async throws {
        let port = GrantsPort()
        port.listed = try decoded()
        port.failing = ["g2": "That folder does not exist."]
        let model = RestoredFolderGrantsModel()
        await model.load(port: port)
        var reloads = 0

        await model.allow(ids: ["g1", "g2"], port: port) { reloads += 1 }

        XCTAssertEqual(port.calls, ["list", "confirm g1,g2"])
        XCTAssertEqual(model.grants.map(\.id), ["g2", "g3", "g4"])
        XCTAssertEqual(model.errors, ["g2": "That folder does not exist."])
        XCTAssertEqual(reloads, 1)
    }

    func testNothingAllowedReloadsNothing() async throws {
        let port = GrantsPort()
        port.listed = try decoded()
        port.failing = ["g1": "That folder does not exist."]
        let model = RestoredFolderGrantsModel()
        var reloads = 0

        await model.allow(ids: ["g1"], port: port) { reloads += 1 }

        XCTAssertEqual(reloads, 0)
    }

    func testDroppingEveryEntryLeavesNothingToShow() async throws {
        let port = GrantsPort()
        port.listed = try decoded()
        let model = RestoredFolderGrantsModel()
        model.show(port.listed)

        await model.drop(ids: ["g1", "g2", "g3", "g4"], port: port)

        XCTAssertEqual(port.calls, ["drop g1,g2,g3,g4"])
        XCTAssertTrue(model.groups.isEmpty)
    }

    func testAnUnreachableRuntimeKeepsWhatIsShown() async throws {
        let port = GrantsPort()
        port.unreachable = true
        let model = RestoredFolderGrantsModel()
        model.show(try decoded())

        await model.load(port: port)
        await model.drop(ids: ["g1"], port: port)

        XCTAssertEqual(model.grants.count, 4)
        XCTAssertNotNil(model.failure)
    }
}
