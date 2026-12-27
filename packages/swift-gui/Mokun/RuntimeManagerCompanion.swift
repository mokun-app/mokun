// Services/RuntimeManagerCompanion.swift
// iOS companion server process (start / stop / token rotation / audit log)
// split out of RuntimeManager.swift.

import CryptoKit
import Foundation
import Darwin
import Security

extension RuntimeManager {
    // MARK: - iOS companion server (docs/tracker/ios-companion-plan.md §3.2b)

    /// The companion shares the REAL generic "Mokun Chat" workspace (project id
    /// `default-chat`), NOT a dedicated dir — so new phone chats land in Mokun
    /// Chat exactly like the Mac app, and existing project chats keep their own
    /// workspace attribution (the runtime preserves each session's stored root).
    /// Its own `-companion` lockfile mode key prevents a lease fight with the
    /// Mac GUI's chat runtime on the same workspace.
    private static var companionWorkspaceURL: URL {
        MokunAppPaths.chatWorkspaceURL
    }

    /// Connection audit log written by the companion runtime (JSONL, rotated
    /// to `.1` at ~512KB). Read directly off disk — same Mac, no IPC needed.
    /// `nonisolated` so the reader (also nonisolated) can build the path.
    private nonisolated static var companionAuditFileURL: URL {
        FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask).first!
            .appendingPathComponent("mokun", isDirectory: true)
            .appendingPathComponent("companion-audit.jsonl")
    }

    struct CompanionAuditEvent: Identifiable {
        let id = UUID()
        let type: String
        let remote: String
        let at: Date
        let detail: String?

        /// The paired phone behind the event, when there is one.
        let device: String?

        var isFailure: Bool { type == "auth_fail" || type == "lockout" }
    }

    /// Last `limit` audit events, newest first (current file + one rotation).
    nonisolated static func readCompanionAudit(limit: Int = 10) -> [CompanionAuditEvent] {
        var lines: [String] = []
        let rotated = companionAuditFileURL.path + ".1"
        for path in [rotated, companionAuditFileURL.path] {
            if let content = try? String(contentsOfFile: path, encoding: .utf8) {
                lines.append(contentsOf: content.split(separator: "\n").map(String.init))
            }
        }
        return lines.suffix(limit).reversed().compactMap { line in
            guard let data = line.data(using: .utf8),
                  let obj = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
                  let type = obj["type"] as? String,
                  let remote = obj["remote"] as? String,
                  let at = obj["at"] as? Double
            else { return nil }
            return CompanionAuditEvent(
                type: type,
                remote: remote,
                at: Date(timeIntervalSince1970: at / 1000),
                detail: obj["detail"] as? String,
                device: obj["device"] as? String
            )
        }
    }

    func startCompanion(port: Int) async {
        guard companionProcess == nil else { return }
        companionError = nil
        companionStopRequested = false
        guard let node = findNodeBinary() else {
            companionError = String(localized: "Node.js not found. Install via Homebrew (brew install node) or nvm.")
            return
        }
        guard let bundle = findRuntimeBundle() else {
            companionError = runtimeMissingMessage
            return
        }
        // Shared generic "Mokun Chat" workspace (per-chat folders live under chats/).
        let workspace = (try? MokunAppPaths.ensureChatWorkspace()) ?? Self.companionWorkspaceURL

        RuntimeStartupWarm.warm(root: bundle.root)
        let proc = Process()
        let pipe = Pipe()
        proc.executableURL = URL(fileURLWithPath: node)
        proc.arguments = [
            bundle.entry, "gui", "run", "--companion",
            "--workspace", workspace.path,
            "--port", String(port)
        ]
        proc.currentDirectoryURL = URL(fileURLWithPath: bundle.root, isDirectory: true)
        var environment = Self.runtimeEnvironment(bundle: bundle)
        environment["MOKUN_COMPANION"] = "1"
        // The runtime binds loopback unless told otherwise; all interfaces is
        // the user's explicit "other devices" opt-in (Tauri `CompanionBind`).
        environment["MOKUN_COMPANION_BIND"] = Self.companionAllowsNetwork ? "0.0.0.0" : "127.0.0.1"
        proc.environment = environment
        proc.standardOutput = pipe

        let logSink = RuntimeLogSink.companion
        let stderrWriter = logSink.makeLineWriter()
        let stderrPipe = Pipe()
        stderrPipe.fileHandleForReading.readabilityHandler = { handle in
            let data = handle.availableData
            // EOF must detach — see the matching comment in
            // RuntimeManagerProcessSpawn.swift (busy-spin class).
            guard !data.isEmpty else {
                stderrWriter.finish()
                handle.readabilityHandler = nil
                return
            }
            stderrWriter.feed(data)
        }
        proc.standardError = stderrPipe
        proc.qualityOfService = .utility

        proc.terminationHandler = { [weak self] p in
            Task { @MainActor [weak self] in
                guard let self, self.companionProcess === p else { return }
                self.companionProcess = nil
                self.companionRunning = false
                self.companionPort = nil
                if !self.companionStopRequested {
                    self.companionError =
                        "Companion runtime exited unexpectedly (code \(p.terminationStatus))."
                }
            }
        }

        do {
            try proc.run()
        } catch {
            companionError = String(localized: "Failed to start companion: \(error.localizedDescription)")
            return
        }
        companionProcess = proc

        let startup = await readStartupLine(from: pipe)
        // Stopped, restarted or crashed while booting: the handler or the newer
        // start owns the state now, and this one must not touch it.
        guard companionProcess === proc else { return }
        guard case .ready(let listenPort, let token, _) = startup else {
            companionError = runtimeStartupFailureMessage(
                base: "Companion runtime did not become ready within \(Self.startupTimeoutSeconds) seconds.",
                logPath: logSink.path,
                sink: logSink
            )
            stopCompanion()
            return
        }
        companionPort = listenPort
        companionToken = token
        companionRunning = true
        startCompanionWakeLoop()
        Task { @MainActor [weak self] in await self?.refreshCompanionAllowCodeChats() }
    }

    /// Returns the process that was asked to stop, so callers that need the port
    /// back (rotate) can await its exit.
    @discardableResult
    func stopCompanion() -> Process? {
        companionStopRequested = true
        companionWakeTask?.cancel()
        companionWakeTask = nil
        let proc = companionProcess
        if let proc {
            Self.terminate(proc, grace: Self.terminationGraceSeconds, blocking: false)
        }
        companionProcess = nil
        companionRunning = false
        companionPort = nil
        companionPairing = nil
        companionDevices = []
        companionReads.supersedeAll()
        return proc
    }

    /// `@AppStorage` key of the "Allow connections from other devices" opt-in.

    static var companionAllowsNetwork: Bool {
        UserDefaults.standard.bool(forKey: MokunDefaultsKey.companionAllowNetwork)
    }

    /// Cuts every paired phone off: each device token is revoked, so all of
    /// them must pair again.
    func revokeAllCompanionDevices() async {
        await refreshCompanionDevices()
        await revokeCompanionDevices(companionDevices)
    }

    /// Reads the "Allow code chats from your phone" switch from the companion runtime.
    func refreshCompanionAllowCodeChats() async {
        let read = companionReads.begin(.codeChats)
        guard let data = await companionAdmin("settings", nil),
              let reply = try? JSONDecoder().decode(CompanionSettingsReply.self, from: data)
        else { return }
        guard companionReads.isCurrent(read) else { return }
        companionAllowCodeChats = reply.allowCodeChats
    }

    /// Sets the switch; the shown value follows the runtime's answer, so a refused write snaps back.
    func setCompanionAllowCodeChats(_ allow: Bool) async {
        companionAllowCodeChats = allow
        let write = companionReads.supersede(.codeChats)
        guard let data = await companionAdmin("settings", ["allowCodeChats": allow]),
              let reply = try? JSONDecoder().decode(CompanionSettingsReply.self, from: data)
        else {
            await refreshCompanionAllowCodeChats()
            return
        }
        guard companionReads.isCurrent(write) else { return }
        companionReads.supersede(.codeChats)
        companionAllowCodeChats = reply.allowCodeChats
    }

    /// Long-polls the companion runtime for runtimes the phone asked for (the chat runtime, a
    /// repo's code runtime) and starts each one without switching the window. Ends with the
    /// companion; backs off while the runtime errors.
    func startCompanionWakeLoop() {
        companionWakeTask?.cancel()
        companionWakeTask = Task { @MainActor [weak self] in
            var failures = 0
            while !Task.isCancelled {
                guard let self, self.companionRunning else { return }
                if let requests = await self.pollCompanionWake() {
                    failures = 0
                    for request in requests {
                        let workspace = URL(fileURLWithPath: request.workspace, isDirectory: true)
                        Task { @MainActor [weak self] in
                            await self?.wakeRuntimeForPhone(workspace: workspace, mode: request.mode)
                        }
                    }
                } else {
                    failures += 1
                    let delay = min(Self.wakeBackoffCapSeconds, pow(2.0, Double(failures)))
                    try? await Task.sleep(for: .seconds(delay))
                }
            }
        }
    }

    /// The longest pause between failed wake polls.
    /// @provenance design
    private static let wakeBackoffCapSeconds: Double = 30

    /// A poll waits up to the runtime's 25 s cap; this leaves it room before the client gives up.
    /// @provenance design
    private static let wakePollTimeoutSeconds: TimeInterval = 40

    /// One poll: the requests it brought (empty after the runtime's cap), nil when the call failed.
    private func pollCompanionWake() async -> [CompanionWakeRequest]? {
        guard let data = await companionAdmin("wake", nil, timeout: Self.wakePollTimeoutSeconds),
              let reply = try? JSONDecoder().decode(CompanionWakeReply.self, from: data)
        else { return nil }
        return reply.requests
    }

    func revokeCompanionDevice(_ device: CompanionDevice) async {
        await revokeCompanionDevices([device])
    }

    /// Takes every phone the companion confirmed off the list at once, then reads it again.
    private func revokeCompanionDevices(_ devices: [CompanionDevice]) async {
        var revoked: Set<String> = []
        for device in devices where await companionAdmin("devices/revoke", ["id": device.id]) != nil {
            revoked.insert(device.id)
        }
        companionReads.supersede(.devices)
        companionDevices.removeAll { revoked.contains($0.id) }
        await refreshCompanionDevices()
    }

    func refreshCompanionDevices() async {
        let read = companionReads.begin(.devices)
        guard let data = await companionAdmin("devices", nil),
              let reply = try? JSONDecoder().decode(CompanionDeviceList.self, from: data)
        else { return }
        guard companionReads.isCurrent(read) else { return }
        companionDevices = reply.devices
    }

    /// A fresh one-time pairing code, already wrapped in the link the QR carries.
    func newCompanionPairing(address: String) async {
        let port = companionPort ?? 0
        let request = companionReads.supersede(.pairing)
        guard let data = await companionAdmin("pairing", ["url": "https://\(address):\(port)"]),
              let reply = try? JSONDecoder().decode(CompanionPairingReply.self, from: data)
        else { return }
        guard companionReads.isCurrent(request) else { return }
        companionPairing = CompanionPairingOffer(
            link: reply.link,
            expiresAt: Date(timeIntervalSince1970: reply.expiresAt / 1000)
        )
    }

    /// SHA-256 of the DER certificate the runtime serves, read from the file it
    /// keeps next to the device registry: the Mac pins its own companion too.
    nonisolated static func companionCertificateFingerprint() -> String? {
        let url = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask).first!
            .appendingPathComponent("mokun/secrets/companion/tls-cert.pem")
        guard let pem = try? String(contentsOf: url, encoding: .utf8) else { return nil }
        let body = pem.split(separator: "\n").filter { !$0.hasPrefix("-----") }.joined()
        guard let der = Data(base64Encoded: body) else { return nil }
        return SHA256.hash(data: der).map { String(format: "%02x", $0) }.joined()
    }

    /// One call to the companion runtime's Mac-only routes (loopback, per-start token, pinned certificate).
    private func companionAdmin(
        _ route: String, _ body: [String: Any]?, timeout: TimeInterval? = nil
    ) async -> Data? {
        if let companionAdminStub { return await companionAdminStub(route, body) }
        guard let port = companionPort, let token = companionToken,
              let pin = Self.companionCertificateFingerprint(),
              let url = URL(string: "https://127.0.0.1:\(port)/api/companion/\(route)")
        else { return nil }
        var request = URLRequest(url: url)
        if let timeout { request.timeoutInterval = timeout }
        request.setValue(token, forHTTPHeaderField: "X-Mokun-Token")
        if let body {
            request.httpMethod = "POST"
            request.setValue("application/json", forHTTPHeaderField: "Content-Type")
            request.httpBody = try? JSONSerialization.data(withJSONObject: body)
        }
        let session = URLSession(
            configuration: .ephemeral, delegate: CompanionPinDelegate(fingerprint: pin), delegateQueue: nil
        )
        defer { session.finishTasksAndInvalidate() }
        guard let (data, response) = try? await session.data(for: request),
              (response as? HTTPURLResponse)?.statusCode == 200
        else { return nil }
        return data
    }

    /// Restart a running companion so a changed bind scope or token applies.
    func restartCompanion(port: Int, whileStopped: () -> Void = {}) async {
        let wasRunning = companionRunning || companionProcess != nil
        let stopping = stopCompanion()
        whileStopped()
        if wasRunning {
            // Wait for the old process to release the listening port — a graceful
            // stop is not instant, and restarting into a bound port fails.
            if let stopping {
                await Self.awaitExit(stopping, grace: Self.terminationGraceSeconds)
            }
            await startCompanion(port: port)
        }
    }

    /// Non-blocking wait for a process we already signalled.
    private static func awaitExit(_ process: Process, grace: Double) async {
        let deadline = Date().addingTimeInterval(grace + 0.5)
        while process.isRunning, Date() < deadline {
            try? await Task.sleep(for: .milliseconds(50))
        }
    }
}

/// Orders the companion's answers with the changes made on this Mac. Every change raises the
/// count of its field, and an answer asked for under an older count is dropped. One count per
/// field, so a new pairing code does not discard a device list on its way.
struct CompanionReadOrder {
    enum Field: CaseIterable { case devices, pairing, codeChats }

    struct Request: Equatable {
        fileprivate let field: Field
        fileprivate let count: Int
    }

    private var counts: [Field: Int] = [:]

    func begin(_ field: Field) -> Request {
        Request(field: field, count: counts[field, default: 0])
    }

    func isCurrent(_ request: Request) -> Bool { begin(request.field) == request }

    /// Drops every answer for `field` still on its way; returns the request that does.
    @discardableResult
    mutating func supersede(_ field: Field) -> Request {
        counts[field, default: 0] += 1
        return begin(field)
    }

    mutating func supersedeAll() {
        for field in Field.allCases { supersede(field) }
    }
}

/// A phone paired with this Mac, as the companion runtime lists it.
struct CompanionDevice: Decodable, Identifiable, Equatable {
    let id: String
    let name: String
    /// Unix ms.
    let createdAt: Double
    /// Unix ms; nil until the phone first connects.
    let lastSeenAt: Double?
}

struct CompanionSettingsReply: Decodable {
    let allowCodeChats: Bool
}

/// A code runtime the phone asked this Mac to start: the repo root, never sent to a phone.
struct CompanionWakeRequest: Decodable, Equatable {
    let projectId: String
    let workspace: String
    let mode: MokunSurfaceMode
}

struct CompanionWakeReply: Decodable {
    let requests: [CompanionWakeRequest]
}

struct CompanionDeviceList: Decodable {
    let devices: [CompanionDevice]
}

struct CompanionPairingReply: Decodable {
    let link: String
    /// Unix ms.
    let expiresAt: Double
}

/// The link the pairing QR carries and when its one-time code stops working.
struct CompanionPairingOffer: Equatable {
    let link: String
    let expiresAt: Date
}

/// Trusts exactly one certificate: the one whose SHA-256 the Mac read from the
/// companion's own state. No CA is consulted.
final class CompanionPinDelegate: NSObject, URLSessionDelegate, Sendable {
    private let fingerprint: String

    init(fingerprint: String) { self.fingerprint = fingerprint }

    func urlSession(
        _ session: URLSession,
        didReceive challenge: URLAuthenticationChallenge,
        completionHandler: @escaping (URLSession.AuthChallengeDisposition, URLCredential?) -> Void
    ) {
        guard challenge.protectionSpace.authenticationMethod == NSURLAuthenticationMethodServerTrust,
              let trust = challenge.protectionSpace.serverTrust,
              let leaf = (SecTrustCopyCertificateChain(trust) as? [SecCertificate])?.first
        else {
            completionHandler(.cancelAuthenticationChallenge, nil)
            return
        }
        let seen = SHA256.hash(data: SecCertificateCopyData(leaf) as Data)
            .map { String(format: "%02x", $0) }.joined()
        if seen == fingerprint {
            completionHandler(.useCredential, URLCredential(trust: trust))
        } else {
            completionHandler(.cancelAuthenticationChallenge, nil)
        }
    }
}
