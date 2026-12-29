import XCTest
@testable import Mokun

/// A folder has one runtime: the app attaches to another client's, lets its own go instead of killing
/// it when others are connected, and its sweeps never signal a shared one.
final class RuntimeStartupLineTests: XCTestCase {
    func testReadyLineCarriesPortTokenAndBuild() {
        XCTAssertEqual(
            RuntimeStartupLine.parse(#"{"port":4100,"pid":7,"token":"test-token","buildHash":"abc"}"#),
            .ready(port: 4100, token: "test-token", buildHash: "abc")
        )
    }

    func testRefusalNamesTheRuntimeInTheWay() {
        let line = #"{"refused":{"code":"runtime_already_running","incumbent":{"pid":4242,"port":4101,"instanceId":"11111111-2222","lifetime":"clients","buildHash":"abc","protocolVersion":1}}}"#
        XCTAssertEqual(
            RuntimeStartupLine.parse(line),
            .refused(RuntimeRefusal(code: "runtime_already_running", pid: 4242, port: 4101, instanceId: "11111111-2222"))
        )
        XCTAssertEqual(
            RuntimeStartupLine.parse(#"{"refused":{"code":"runtime_starting"}}"#),
            .refused(RuntimeRefusal(code: "runtime_starting"))
        )
    }

    func testOtherLinesAreNotTheStartupLine() {
        XCTAssertNil(RuntimeStartupLine.parse("[mokun] gui run starting"))
        XCTAssertNil(RuntimeStartupLine.parse(#"{"refused":true}"#))
        XCTAssertNil(RuntimeStartupLine.parse(#"{"port":0}"#))
    }
}

final class RuntimeAttachVerdictTests: XCTestCase {
    private let refusal = RuntimeRefusal(code: "runtime_already_running", pid: 7, port: 4100, instanceId: "one")
    private let lease = RuntimeLeaseRecord(
        file: URL(fileURLWithPath: "/tmp/mokun-attach-code.json"), pid: 7, port: 4100, token: "test-token",
        instanceId: "one"
    )

    private func health(protocolVersion: Int = 1, build: String = "app", instance: String? = "one") -> RuntimeHealthPayload {
        RuntimeHealthPayload(ok: true, buildHash: build, protocolVersion: protocolVersion, instanceId: instance)
    }

    private func verdict(_ lease: RuntimeLeaseRecord?, _ health: RuntimeHealthPayload?) -> RuntimeAttachVerdict {
        RuntimeAttach.verdict(refusal: refusal, lease: lease, health: health, expectedBuildHash: "app")
    }

    func testAHealthyRuntimeOfTheSameProtocolIsAttached() {
        XCTAssertEqual(verdict(lease, health()), .attach(buildDrift: false))
    }

    func testAnotherBuildOnlyNotesTheDrift() {
        XCTAssertEqual(verdict(lease, health(build: "other")), .attach(buildDrift: true))
    }

    func testAnotherProtocolIsRefused() {
        XCTAssertEqual(verdict(lease, health(protocolVersion: 2)), .protocolMismatch(2))
    }

    func testARuntimeStillStartingIsLookedAtAgain() {
        XCTAssertEqual(verdict(nil, nil), .notReady)
        XCTAssertEqual(verdict(lease, nil), .notReady)
        XCTAssertEqual(verdict(lease, health(instance: "two")), .notReady)
        var replaced = lease
        replaced.instanceId = "two"
        XCTAssertEqual(verdict(replaced, health(instance: "two")), .notReady, "not the runtime the refusal named")
    }

    func testTheChatProjectIsFoundByItsFolder() {
        let listed: [String: Any] = ["records": [
            ["id": "default-chat", "rootPath": "/tmp/mokun-attach/Chat"],
            ["id": "garden", "rootPath": "/tmp/mokun-attach/garden"]
        ]]
        let garden = URL(fileURLWithPath: "/tmp/mokun-attach/garden", isDirectory: true)
        XCTAssertEqual(RuntimeAttach.projectId(forRoot: garden, in: listed), "garden")
        XCTAssertNil(RuntimeAttach.projectId(forRoot: URL(fileURLWithPath: "/tmp/elsewhere"), in: listed))
    }
}

/// What the manager asked of the outside, in order.
private final class Journal: @unchecked Sendable {
    private let lock = NSLock()
    private var values: [String] = []
    func add(_ value: String) {
        lock.lock()
        defer { lock.unlock() }
        values.append(value)
    }
    var all: [String] {
        lock.lock()
        defer { lock.unlock() }
        return values
    }
}

private struct FakeSocket: RuntimeClientSocket {
    var isClosed: Bool { true }
}

private func sleepingChild() throws -> Process {
    let process = Process()
    process.executableURL = URL(fileURLWithPath: "/bin/sleep")
    process.arguments = ["30"]
    try process.run()
    setpgid(process.processIdentifier, process.processIdentifier)
    return process
}

@MainActor
final class RuntimeReleaseTests: XCTestCase {
    private var children: [Process] = []

    override func tearDown() async throws {
        for child in children where child.isRunning { child.terminate() }
        children = []
    }

    private func manager(keeps: Bool, journal: Journal) -> RuntimeManager {
        let manager = RuntimeManager()
        manager.closeClientSockets = { port in
            journal.add("close \(port)")
            return [FakeSocket()]
        }
        manager.keepsRuntime = { port, _ in
            journal.add("release \(port)")
            return keeps
        }
        return manager
    }

    private func spawned(port: Int = 4100) throws -> (RuntimeManager.PooledRuntime, Process) {
        let child = try sleepingChild()
        children.append(child)
        let pooled = RuntimeManager.PooledRuntime(
            key: "code|/tmp/garden-\(port)", workspace: URL(fileURLWithPath: "/tmp/garden"), mode: .code,
            process: child, port: port, token: "test-token"
        )
        return (pooled, child)
    }

    private func waitForExit(_ process: Process) async {
        let deadline = Date().addingTimeInterval(3)
        while process.isRunning, Date() < deadline { try? await Task.sleep(for: .milliseconds(20)) }
    }

    func testAKeptRuntimeIsDroppedWithoutASignal() async throws {
        let journal = Journal()
        let manager = manager(keeps: true, journal: journal)
        let (pooled, child) = try spawned()
        await manager.retire(pooled).value
        try await Task.sleep(for: .milliseconds(200))
        XCTAssertTrue(child.isRunning)
        XCTAssertEqual(journal.all, ["close 4100", "release 4100"], "the sockets close before the release")
        XCTAssertTrue(manager.retiring.isEmpty)
    }

    func testARuntimeNobodyElseNeedsIsTerminated() async throws {
        let manager = manager(keeps: false, journal: Journal())
        let (pooled, child) = try spawned()
        await manager.retire(pooled).value
        await waitForExit(child)
        XCTAssertFalse(child.isRunning)
    }

    func testARuntimeThatDoesNotAnswerIsTerminatedAfterTheTimeout() async throws {
        // Accepts the connection and never answers.
        let listener = socket(AF_INET, SOCK_STREAM, 0)
        defer { close(listener) }
        var address = sockaddr_in()
        address.sin_family = sa_family_t(AF_INET)
        address.sin_addr.s_addr = inet_addr("127.0.0.1")
        var length = socklen_t(MemoryLayout<sockaddr_in>.size)
        let bound = withUnsafeMutablePointer(to: &address) { pointer in
            pointer.withMemoryRebound(to: sockaddr.self, capacity: 1) {
                Darwin.bind(listener, $0, length) == 0 && Darwin.listen(listener, 1) == 0 && getsockname(listener, $0, &length) == 0
            }
        }
        XCTAssertTrue(bound)
        let port = Int(UInt16(bigEndian: address.sin_port))

        let started = Date()
        let kept = await RuntimeRelease.keeps(port: port, token: "test-token")
        XCTAssertFalse(kept)
        XCTAssertLessThan(Date().timeIntervalSince(started), RuntimeRelease.answerTimeout + 1.5)
    }

    func testAnAttachedRuntimeOnlyLosesTheSockets() async throws {
        let journal = Journal()
        let manager = manager(keeps: false, journal: journal)
        let child = try sleepingChild()
        children.append(child)
        let handle = AttachedRuntime(pid: child.processIdentifier) { _ in }
        let pooled = RuntimeManager.PooledRuntime(
            key: "code|/tmp/garden", workspace: URL(fileURLWithPath: "/tmp/garden"), mode: .code,
            host: .attached(handle), port: 4200, token: "test-token"
        )
        await manager.retire(pooled).value
        XCTAssertEqual(journal.all, ["close 4200"], "no release, no signal")
        XCTAssertTrue(child.isRunning)
        XCTAssertEqual(manager.processesToTerminateOnQuit(), [])
        XCTAssertTrue(child.isRunning)
    }

    func testQuitTerminatesOnlyWhatNobodyElseNeeds() throws {
        let journal = Journal()
        let manager = RuntimeManager()
        manager.closeClientSockets = { port in
            journal.add("close \(port)")
            return []
        }
        manager.keepsRuntime = { port, _ in port == 4100 }
        let (shared, _) = try spawned(port: 4100)
        let (lonely, lonelyChild) = try spawned(port: 4101)
        manager.pool = [shared.key: shared, lonely.key: lonely]
        XCTAssertEqual(manager.processesToTerminateOnQuit().map(\.processIdentifier), [lonelyChild.processIdentifier])
        XCTAssertEqual(journal.all.sorted(), ["close 4100", "close 4101"])
    }
}

/// A real `gui run` stand-in that refuses the way the runtime does, against a lease on disk.
@MainActor
final class RuntimeAttachFlowTests: XCTestCase {
    private var folder: URL!
    private var incumbent: Process!

    override func setUp() async throws {
        folder = FileManager.default.temporaryDirectory.appendingPathComponent("mokun-attach-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        incumbent = try sleepingChild()
    }

    override func tearDown() async throws {
        if incumbent.isRunning { incumbent.terminate() }
        try? FileManager.default.removeItem(at: folder)
    }

    private func manager(refusal: String, protocolVersion: Int) throws -> RuntimeManager {
        let script = folder.appendingPathComponent("refuse.sh")
        try "printf '%s\\n' '\(refusal)'\nexit 75\n".write(to: script, atomically: true, encoding: .utf8)
        let manager = RuntimeManager()
        manager.runDirectory = folder
        manager.spawnToolsOverride = (
            "/bin/sh",
            RuntimeManager.RuntimeBundle(entry: script.path, root: folder.path, nodeModulesPath: nil, buildHash: nil)
        )
        manager.runtimeHealth = { _, _ in
            RuntimeHealthPayload(
                ok: true, buildHash: nil, protocolVersion: protocolVersion, instanceId: "one", sandboxFloor: "require"
            )
        }
        return manager
    }

    private func writeLease() throws {
        let lease: [String: Any] = [
            "pid": Int(incumbent.processIdentifier), "port": 9, "authToken": "test-token",
            "instanceId": "one", "lifetime": "clients", "mode": "code"
        ]
        try JSONSerialization.data(withJSONObject: lease).write(to: folder.appendingPathComponent("abc-code.json"))
    }

    private var refusal: String {
        #"{"refused":{"code":"runtime_already_running","incumbent":{"pid":\#(incumbent.processIdentifier),"port":9,"instanceId":"one"}}}"#
    }

    func testARefusedStartAttachesAndNoticesWhenTheRuntimeEnds() async throws {
        try writeLease()
        let manager = try manager(refusal: refusal, protocolVersion: 1)
        await manager.launch(workspace: folder)
        XCTAssertEqual(manager.state, .running)
        XCTAssertEqual(manager.port, 9)
        XCTAssertEqual(manager.authToken, "test-token")
        XCTAssertTrue(manager.servesAttachedRuntime)
        XCTAssertEqual(manager.activeSandboxFloor, "require")

        incumbent.terminate()
        let deadline = Date().addingTimeInterval(3)
        while manager.state == .running, Date() < deadline { try await Task.sleep(for: .milliseconds(20)) }
        XCTAssertEqual(manager.state, .crashed)
        XCTAssertTrue(manager.pool.isEmpty)
    }

    func testAnotherProtocolSaysSoAndLeavesTheRuntimeAlone() async throws {
        try writeLease()
        let manager = try manager(refusal: refusal, protocolVersion: 2)
        await manager.launch(workspace: folder)
        XCTAssertEqual(manager.state, .crashed)
        XCTAssertEqual(manager.errorMessage, RuntimeAttach.protocolMessage)
        XCTAssertTrue(incumbent.isRunning)
    }

    func testAStartThatStaysBlockedGivesUp() async throws {
        let manager = try manager(refusal: #"{"refused":{"code":"runtime_starting"}}"#, protocolVersion: 1)
        await manager.launch(workspace: folder)
        XCTAssertEqual(manager.state, .crashed)
        XCTAssertEqual(manager.errorMessage, RuntimeAttach.silentMessage)
    }
}

final class RuntimeReaperTests: XCTestCase {
    private var runDirectory: URL!
    private let journal = Journal()

    override func setUpWithError() throws {
        runDirectory = FileManager.default.temporaryDirectory.appendingPathComponent("mokun-reaper-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: runDirectory, withIntermediateDirectories: true)
    }

    override func tearDownWithError() throws {
        try? FileManager.default.removeItem(at: runDirectory)
    }

    @discardableResult
    private func lease(pid: Int32, port: Int, lifetime: String, heartbeatAt: Double = 0) throws -> URL {
        let file = runDirectory.appendingPathComponent("\(pid)-code.json")
        let body: [String: Any] = [
            "pid": Int(pid), "port": port, "authToken": "test-token", "mode": "code",
            "lifetime": lifetime, "heartbeatAt": heartbeatAt
        ]
        try JSONSerialization.data(withJSONObject: body).write(to: file)
        return file
    }

    /// Every pid is alive and a runtime; `ignores` names ports that do not answer.
    private func probes(guiRun: [Int32] = [], parents: [Int32: Int32] = [:], kept: Set<Int> = [], answering: Set<Int> = []) -> RuntimeReaperProbes {
        let journal = journal
        return RuntimeReaperProbes(
            runDirectory: runDirectory,
            isAlive: { _ in false },
            isRuntime: { _ in true },
            guiRunPids: { guiRun },
            parentPid: { parents[$0] },
            health: { port, _ in
                journal.add("health \(port)")
                return answering.contains(port)
                    ? RuntimeHealthPayload(ok: true, buildHash: nil, protocolVersion: 1) : nil
            },
            keeps: { port, _ in
                journal.add("release \(port)")
                return kept.contains(port)
            },
            signal: { pid, number in journal.add("signal \(pid) \(number)") }
        )
    }

    func testTheSweepLeavesSharedRuntimesAndKillsATrueOrphan() async throws {
        try lease(pid: 901, port: 1, lifetime: "clients")
        try lease(pid: 902, port: 2, lifetime: "owned")
        try lease(pid: 903, port: 3, lifetime: "owned")
        let probes = probes(
            guiRun: [901, 902, 903, 904, 905],
            parents: [901: 1, 902: 1, 903: 1, 904: 1, 905: 500],
            kept: [2]
        )
        await RuntimeReaper.killOrphans(probes)
        XCTAssertEqual(
            journal.all,
            ["release 2", "release 3", "signal -903 \(SIGTERM)", "signal -904 \(SIGTERM)"],
            "901 says clients, 902 has clients, 905 has a parent"
        )
    }

    func testAStaleLeaseIsProbedBeforeItsRuntimeIsSignalled() async throws {
        let awake = try lease(pid: 911, port: 11, lifetime: "clients")
        let silent = try lease(pid: 912, port: 12, lifetime: "owned")
        var probes = probes(answering: [11])
        // Alive at the judgement, gone after SIGTERM.
        let journal = journal
        probes.isAlive = { pid in !journal.all.contains("signal -\(pid) \(SIGTERM)") }
        await RuntimeReaper.reapStaleLeases(probes, nowMs: 1_000_000)
        XCTAssertEqual(journal.all.filter { $0.hasPrefix("signal") }, ["signal -912 \(SIGTERM)"])
        XCTAssertTrue(journal.all.contains("health 11"))
        XCTAssertTrue(FileManager.default.fileExists(atPath: awake.path))
        XCTAssertFalse(FileManager.default.fileExists(atPath: silent.path))
    }
}

/// A loopback runtime that answers every request with the next queued status and body.
private final class AnsweringRuntime: @unchecked Sendable {
    private let listener: Int32
    private let lock = NSLock()
    private var answers: [(status: Int, body: String)]
    private var served = 0
    private(set) var port = 0

    init(_ answers: [(status: Int, body: String)]) {
        self.answers = answers
        listener = socket(AF_INET, SOCK_STREAM, 0)
        var address = sockaddr_in()
        address.sin_family = sa_family_t(AF_INET)
        address.sin_addr.s_addr = inet_addr("127.0.0.1")
        var length = socklen_t(MemoryLayout<sockaddr_in>.size)
        _ = withUnsafeMutablePointer(to: &address) { pointer in
            pointer.withMemoryRebound(to: sockaddr.self, capacity: 1) {
                Darwin.bind(listener, $0, length) == 0 && Darwin.listen(listener, 4) == 0
                    && getsockname(listener, $0, &length) == 0
            }
        }
        port = Int(UInt16(bigEndian: address.sin_port))
        Thread.detachNewThread { [self] in serve() }
    }

    var requests: Int {
        lock.lock()
        defer { lock.unlock() }
        return served
    }

    func stop() { close(listener) }

    private func serve() {
        while true {
            let client = accept(listener, nil, nil)
            guard client >= 0 else { return }
            readRequest(client)
            lock.lock()
            served += 1
            let answer = answers.isEmpty ? (status: 500, body: "{}") : answers.removeFirst()
            lock.unlock()
            let reply = "HTTP/1.1 \(answer.status) Answer\r\nContent-Type: application/json\r\n"
                + "Content-Length: \(answer.body.utf8.count)\r\nConnection: close\r\n\r\n\(answer.body)"
            _ = reply.withCString { send(client, $0, strlen($0), 0) }
            close(client)
        }
    }

    /// Headers and the announced body, so closing afterwards does not reset the connection.
    private func readRequest(_ client: Int32) {
        var data = Data()
        var buffer = [UInt8](repeating: 0, count: 4096)
        while true {
            let count = recv(client, &buffer, buffer.count, 0)
            guard count > 0 else { return }
            data.append(contentsOf: buffer[0..<count])
            let text = String(decoding: data, as: UTF8.self)
            guard let end = text.range(of: "\r\n\r\n") else { continue }
            let length = text[..<end.lowerBound].lowercased().components(separatedBy: "\r\n")
                .first { $0.hasPrefix("content-length:") }
                .flatMap { Int($0.dropFirst("content-length:".count).trimmingCharacters(in: .whitespaces)) } ?? 0
            if text[end.upperBound...].utf8.count >= length { return }
        }
    }
}

@MainActor
final class RuntimeEndingTests: XCTestCase {
    private let api = MokunAPIService.shared
    private var runtimes: [AnsweringRuntime] = []
    private var restore: (() -> Void)?

    override func setUp() async throws {
        let api = api
        let (base, token, hook) = (api.baseURL, api.authToken, api.replaceEndingRuntime)
        restore = { (api.baseURL, api.authToken, api.replaceEndingRuntime) = (base, token, hook) }
    }

    override func tearDown() async throws {
        restore?()
        runtimes.forEach { $0.stop() }
        runtimes = []
    }

    private let ending = (status: 503, body: #"{"id":"unknown","error":{"code":503,"message":"This runtime is shutting down","reason":"runtime_ending"}}"#)
    private let done = (status: 200, body: #"{"id":"a","result":{"success":true}}"#)

    private func runtime(_ answers: [(status: Int, body: String)]) -> AnsweringRuntime {
        let runtime = AnsweringRuntime(answers)
        runtimes.append(runtime)
        return runtime
    }

    private func point(at runtime: AnsweringRuntime) {
        api.baseURL = "http://127.0.0.1:\(runtime.port)"
        api.authToken = "test-token"
    }

    func testARefusalOfAnEndingRuntimeGoesOnceMoreToItsSuccessor() async throws {
        let old = runtime([ending])
        let next = runtime([done])
        point(at: old)
        var replaced: [Int] = []
        api.replaceEndingRuntime = { [self] port in
            replaced.append(port)
            point(at: next)
            return true
        }
        let answered = try await api.performActionRaw(method: "listSessions", params: [:]) as? [String: Any]
        XCTAssertEqual(answered?["success"] as? Bool, true)
        XCTAssertEqual(replaced, [old.port])
        XCTAssertEqual([old.requests, next.requests], [1, 1])
    }

    func testARequestIsSentAgainOnlyOnce() async {
        let old = runtime([ending, ending, done])
        point(at: old)
        api.replaceEndingRuntime = { _ in true }
        await assertEnding { try await self.api.performActionRaw(method: "listSessions", params: [:]) }
        XCTAssertEqual(old.requests, 2)
    }

    func testWithoutASuccessorTheRefusalStands() async {
        let old = runtime([ending, done])
        point(at: old)
        api.replaceEndingRuntime = { _ in false }
        await assertEnding { try await self.api.performActionRaw(method: "listSessions", params: [:]) }
        XCTAssertEqual(old.requests, 1)
    }

    private func assertEnding(_ send: () async throws -> Any?) async {
        do {
            _ = try await send()
            XCTFail("the runtime refused")
        } catch {
            XCTAssertEqual(error as? APIError, .runtimeEnding("This runtime is shutting down"))
        }
    }

    func testRefusalsOfOneEndingRuntimeShareOneReplacement() async {
        let connection = RuntimeConnectionModel()
        var started: [Int] = []
        var connected: [Int] = []
        connection.connect = { port, _ in connected.append(port) }
        connection.successor = { port in
            started.append(port)
            try? await Task.sleep(for: .milliseconds(50))
            return (port: 9002, token: "b")
        }
        connection.portChanged(to: 9001, token: "a")
        async let first = connection.replace(endingPort: 9001)
        async let second = connection.replace(endingPort: 9001)
        let answers = await [first, second]
        XCTAssertEqual(answers, [true, true])
        XCTAssertEqual(started, [9001])
        let late = await connection.replace(endingPort: 9001)
        XCTAssertTrue(late, "the client already holds the successor")
        XCTAssertEqual(started, [9001])
        XCTAssertEqual(connected.last, 9002)
    }
}

/// The window's runtime says it is ending: the manager starts over instead of showing a crash.
@MainActor
final class RuntimeReplacementTests: XCTestCase {
    private var folder: URL!
    private var children: [Process] = []

    override func setUp() async throws {
        folder = FileManager.default.temporaryDirectory.appendingPathComponent("mokun-ending-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
    }

    override func tearDown() async throws {
        for child in children where child.isRunning { child.terminate() }
        try? FileManager.default.removeItem(at: folder)
    }

    /// A runtime another client started on `port`: a lease, and a start that refuses because of it.
    private func incumbent(port: Int) throws -> Process {
        let child = try sleepingChild()
        children.append(child)
        let pid = Int(child.processIdentifier)
        let lease: [String: Any] = [
            "pid": pid, "port": port, "authToken": "token-\(port)", "instanceId": "i-\(port)",
            "lifetime": "clients", "mode": "code"
        ]
        try JSONSerialization.data(withJSONObject: lease).write(to: folder.appendingPathComponent("abc-code.json"))
        let refusal = #"{"refused":{"code":"runtime_already_running","incumbent":{"pid":\#(pid),"port":\#(port),"instanceId":"i-\#(port)"}}}"#
        try "printf '%s\\n' '\(refusal)'\nexit 75\n"
            .write(to: folder.appendingPathComponent("refuse.sh"), atomically: true, encoding: .utf8)
        return child
    }

    private func manager() -> RuntimeManager {
        let manager = RuntimeManager()
        manager.runDirectory = folder
        manager.spawnToolsOverride = (
            "/bin/sh",
            RuntimeManager.RuntimeBundle(
                entry: folder.appendingPathComponent("refuse.sh").path, root: folder.path, nodeModulesPath: nil,
                buildHash: nil
            )
        )
        manager.runtimeHealth = { [folder] _, _ in
            let data = try? Data(contentsOf: folder!.appendingPathComponent("abc-code.json"))
            let lease = data.flatMap { try? JSONSerialization.jsonObject(with: $0) as? [String: Any] }
            return RuntimeHealthPayload(
                ok: true, buildHash: nil, protocolVersion: 1, instanceId: lease?["instanceId"] as? String
            )
        }
        return manager
    }

    func testAnEndingRuntimeIsLeftToExitAndItsSuccessorTaken() async throws {
        let old = try incumbent(port: 9)
        let manager = manager()
        await manager.launch(workspace: folder)
        XCTAssertEqual(manager.port, 9)
        _ = try incumbent(port: 10)
        Task {
            try? await Task.sleep(for: .milliseconds(200))
            old.terminate()
        }
        let next = await manager.replaceEndingRuntime(port: 9)
        XCTAssertEqual(next?.port, 10)
        XCTAssertEqual(next?.token, "token-10")
        XCTAssertEqual(manager.state, .running)
        XCTAssertFalse(old.isRunning, "the successor is started once the old one is gone")
    }

    func testARuntimeThatExitedBeforeTheAnswerWasReadIsReplacedToo() async throws {
        let old = try incumbent(port: 9)
        let manager = manager()
        await manager.launch(workspace: folder)
        old.terminate()
        let deadline = Date().addingTimeInterval(3)
        while manager.state == .running, Date() < deadline { try await Task.sleep(for: .milliseconds(20)) }
        _ = try incumbent(port: 10)
        let next = await manager.replaceEndingRuntime(port: 9)
        XCTAssertEqual(next?.port, 10)
        XCTAssertEqual(manager.state, .running)
    }
}

/// The warm chat runtime moves to the project that is opened; it is not ended for it.
@MainActor
final class WarmChatRuntimeTests: XCTestCase {
    private let garden = URL(fileURLWithPath: "/tmp/mokun-warm-garden")
    private let kitchen = URL(fileURLWithPath: "/tmp/mokun-warm-kitchen")
    private let listed = (
        status: 200,
        body: #"{"id":"a","result":{"records":[{"id":"kitchen","rootPath":"/tmp/mokun-warm-kitchen"}]}}"#
    )
    private var child: Process?
    private var runtime: AnsweringRuntime?

    override func tearDown() async throws {
        if let child, child.isRunning { child.terminate() }
        runtime?.stop()
    }

    private func warm(_ answers: [(status: Int, body: String)]) throws -> (RuntimeManager, RuntimeManager.PooledRuntime) {
        let process = try sleepingChild()
        let answering = AnsweringRuntime(answers)
        (child, runtime) = (process, answering)
        let key = RuntimeManager.poolKey(workspace: garden, mode: .chat)
        let pooled = RuntimeManager.PooledRuntime(
            key: key, workspace: garden, mode: .chat, process: process, port: answering.port, token: "test-token"
        )
        let manager = RuntimeManager()
        manager.pool = [key: pooled]
        return (manager, pooled)
    }

    func testOpeningAnotherProjectKeepsTheRunningRuntime() async throws {
        let (manager, pooled) = try warm([listed, (status: 200, body: #"{"id":"b","result":{"success":true}}"#)])
        await manager.launch(workspace: kitchen, mode: .chat)
        XCTAssertEqual(child?.isRunning, true)
        XCTAssertEqual(manager.state, .running)
        XCTAssertEqual(manager.port, pooled.port)
        XCTAssertEqual(manager.currentWorkspace, kitchen)
        XCTAssertEqual(pooled.served, kitchen)
    }

    func testARuntimeThatCannotMoveDoesNotServeTheProject() async throws {
        let (manager, pooled) = try warm([listed, (status: 200, body: #"{"id":"b","result":{"success":false}}"#)])
        let moved = await manager.serve(kitchen, on: pooled)
        XCTAssertFalse(moved)
        XCTAssertEqual(pooled.served, garden)
    }
}
