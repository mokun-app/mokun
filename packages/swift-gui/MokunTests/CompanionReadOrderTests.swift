import XCTest
@testable import Mokun

/// An answer the companion gave before a change on this Mac must not undo that change.
@MainActor
final class CompanionReadOrderTests: XCTestCase {
    /// The companion's routes, each call answered when the test says so.
    @MainActor
    private final class Companion {
        private var waiting: [(route: String, answer: CheckedContinuation<Data?, Never>)] = []

        func call(_ route: String) async -> Data? {
            await withCheckedContinuation { waiting.append((route, $0)) }
        }

        /// Answers the oldest open call of `route`, then lets its caller run on.
        func answer(_ route: String, _ json: String) async {
            while !waiting.contains(where: { $0.route == route }) { await Task.yield() }
            let index = waiting.firstIndex { $0.route == route }!
            waiting.remove(at: index).answer.resume(returning: Data(json.utf8))
        }

        /// Returns once `count` calls are open.
        func opened(_ count: Int) async {
            while waiting.count < count { await Task.yield() }
        }
    }

    private static let bothPhones = """
    {"devices":[{"id":"a","name":"Phone A","createdAt":1},{"id":"b","name":"Phone B","createdAt":1}]}
    """
    private static let onlyPhoneB = #"{"devices":[{"id":"b","name":"Phone B","createdAt":1}]}"#

    private let companion = Companion()

    private func makeManager() -> RuntimeManager {
        let manager = RuntimeManager()
        let companion = companion
        manager.companionAdminStub = { route, _ in await companion.call(route) }
        manager.companionPort = 8790
        manager.companionRunning = true
        manager.companionDevices = ["a", "b"].map {
            CompanionDevice(id: $0, name: "Phone \($0.uppercased())", createdAt: 1, lastSeenAt: nil)
        }
        return manager
    }

    func testADeviceListAskedForBeforeARevocationIsDropped() async {
        let manager = makeManager()
        let poll = Task { await manager.refreshCompanionDevices() }
        await companion.opened(1)
        let revoke = Task { await manager.revokeCompanionDevice(manager.companionDevices[0]) }
        await companion.answer("devices/revoke", "{}")
        await companion.opened(2)

        // The poll's list is older than the one the revocation asks for.
        await companion.answer("devices", Self.bothPhones)
        await poll.value
        XCTAssertEqual(manager.companionDevices.map(\.id), ["b"])

        await companion.answer("devices", Self.onlyPhoneB)
        await revoke.value
        XCTAssertEqual(manager.companionDevices.map(\.id), ["b"])
    }

    func testAnswersOfAStoppedCompanionAreDropped() async {
        let manager = makeManager()
        let poll = Task { await manager.refreshCompanionDevices() }
        let pairing = Task { await manager.newCompanionPairing(address: "192.168.1.9") }
        await companion.opened(2)
        manager.stopCompanion()

        await companion.answer("devices", Self.bothPhones)
        await companion.answer("pairing", #"{"link":"mokun-companion://pair?code=old","expiresAt":1}"#)
        await poll.value
        await pairing.value
        XCTAssertTrue(manager.companionDevices.isEmpty)
        XCTAssertNil(manager.companionPairing)
    }

    func testOnlyTheNewestPairingRequestIsShown() async {
        let manager = makeManager()
        let first = Task { await manager.newCompanionPairing(address: "192.168.1.9") }
        await companion.opened(1)
        let second = Task { await manager.newCompanionPairing(address: "192.168.1.9") }
        await companion.opened(2)

        await companion.answer("pairing", #"{"link":"mokun-companion://pair?code=old","expiresAt":1}"#)
        await first.value
        XCTAssertNil(manager.companionPairing)
        await companion.answer("pairing", #"{"link":"mokun-companion://pair?code=new","expiresAt":1}"#)
        await second.value
        XCTAssertEqual(manager.companionPairing?.link, "mokun-companion://pair?code=new")
    }

    func testACodeChatReadDoesNotFlipTheSwitchBack() async {
        let manager = makeManager()
        let read = Task { await manager.refreshCompanionAllowCodeChats() }
        await companion.opened(1)
        let write = Task { await manager.setCompanionAllowCodeChats(false) }
        await companion.opened(2)

        // Oldest first: the read, asked for while code chats were still allowed.
        await companion.answer("settings", #"{"allowCodeChats":true}"#)
        await read.value
        XCTAssertFalse(manager.companionAllowCodeChats)
        await companion.answer("settings", #"{"allowCodeChats":false}"#)
        await write.value
        XCTAssertFalse(manager.companionAllowCodeChats)
    }
}
