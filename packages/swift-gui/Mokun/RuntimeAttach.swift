// RuntimeAttach.swift
// A start was refused because a runtime already serves the folder: judge that runtime and, if it
// speaks this app's protocol, connect to it without owning it.

import Foundation

enum RuntimeAttachVerdict: Equatable {
    case attach(buildDrift: Bool)
    case protocolMismatch(Int)
    /// No lease yet, no healthy answer, or another instance than the refusal named: look again.
    case notReady
}

enum RuntimeAttach {
    /// Starts tried while the runtime in the way neither answers nor leaves. Each refused start has
    /// already waited out the runtime's own handover window.
    /// @provenance design
    static let attempts = 3
    /// @provenance design
    static let retryPause: Duration = .seconds(1)

    static func verdict(
        refusal: RuntimeRefusal,
        lease: RuntimeLeaseRecord?,
        health: RuntimeHealthPayload?,
        expectedBuildHash: String?
    ) -> RuntimeAttachVerdict {
        guard let lease, let health, health.ok, lease.port != nil, lease.token != nil else { return .notReady }
        if let named = refusal.instanceId, let held = lease.instanceId, named != held { return .notReady }
        if let held = lease.instanceId, health.instanceId != held { return .notReady }
        switch RuntimeHealthProbe.evaluate(expectedBuildHash: expectedBuildHash, health: health) {
        case .protocolVersion(_, let actual): return .protocolMismatch(actual)
        case .buildHash: return .attach(buildDrift: true)
        case nil: return .attach(buildDrift: false)
        }
    }

    static var protocolMessage: String {
        String(localized: "Another Mokun client with a different version serves this folder. Close it, or update both, then try again.")
    }

    static var silentMessage: String {
        String(localized: "Another Mokun client serves this folder but does not answer. Close it, then try again.")
    }

    /// The id of the chat project whose folder is `root`, from a `listProjects` answer.
    static func projectId(forRoot root: URL, in listed: Any?) -> String? {
        let records = (listed as? [String: Any])?["records"] as? [[String: Any]] ?? []
        let record = records.first {
            guard let path = $0["rootPath"] as? String else { return false }
            return RuntimeManager.sameFolder(URL(fileURLWithPath: path), root)
        }
        return record?["id"] as? String
    }
}

/// The sandbox mode Settings shows: the stored choice, unless the runtime enforces a stricter one.
struct SandboxModePresentation: Equatable {
    let shown: String
    let isLocked: Bool
    let lockReason: String?

    static func make(stored: String, runtimeFloor: String?) -> SandboxModePresentation {
        guard runtimeFloor == "require" else {
            let raised = runtimeFloor == "prefer" && stored == "off"
            return SandboxModePresentation(shown: raised ? "prefer" : stored, isLocked: false, lockReason: nil)
        }
        return SandboxModePresentation(
            shown: "require",
            isLocked: true,
            lockReason: String(localized: "This folder's runtime was started by another Mokun client and always sandboxes commands.")
        )
    }
}

/// The folder and surface one spawn or attach is for.
struct RuntimeRequest {
    let workspace: URL
    let mode: MokunSurfaceMode
    let key: String
    let userInitiated: Bool
}

enum RuntimeAttachOutcome {
    case attached(RuntimeManager.PooledRuntime)
    case retry
    case failed(String)
}

extension RuntimeManager {
    func attach(to refusal: RuntimeRefusal, for request: RuntimeRequest, expectedBuildHash: String?) async -> RuntimeAttachOutcome {
        let lease = RuntimeLeases.all(in: runDirectory).first { $0.pid == refusal.pid && $0.mode != "companion" }
        var health: RuntimeHealthPayload?
        if let port = lease?.port, let token = lease?.token {
            health = await runtimeHealth(port, token)
        }
        let verdict = RuntimeAttach.verdict(
            refusal: refusal, lease: lease, health: health, expectedBuildHash: expectedBuildHash
        )
        switch verdict {
        case .notReady:
            return .retry
        case .protocolMismatch:
            return .failed(RuntimeAttach.protocolMessage)
        case .attach(let buildDrift):
            guard let lease, let port = lease.port, let token = lease.token else { return .retry }
            if buildDrift { NSLog("[mokun] attached to a runtime of another build (%@)", lease.buildHash ?? "?") }
            return await connectAttached(
                lease: lease, port: port, token: token, sandboxFloor: health?.sandboxFloor, for: request
            )
        }
    }

    private func connectAttached(
        lease: RuntimeLeaseRecord, port: Int, token: String, sandboxFloor: String?, for request: RuntimeRequest
    ) async -> RuntimeAttachOutcome {
        identityMismatch = nil
        if let base = URL(string: "http://127.0.0.1:\(port)") {
            await RuntimeKeySeed.seed(baseURL: base, token: token)
        }
        if request.mode == .chat,
           case .failed(let failure) = await openChatProject(at: request.workspace, port: port, token: token) {
            return .failed(failure)
        }
        let handle = AttachedRuntime(pid: lease.pid) { [weak self] ended in
            self?.runtimeExited(status: nil) {
                if case .attached(let runtime) = $0.host { return runtime === ended }
                return false
            }
        }
        NSLog("[mokun] attached to the running runtime pid=%d", lease.pid)
        return .attached(PooledRuntime(
            key: request.key,
            workspace: Self.processWorkspace(for: request.workspace, mode: request.mode),
            mode: request.mode,
            host: .attached(handle),
            port: port,
            token: token,
            served: request.workspace,
            sandboxFloor: sandboxFloor
        ))
    }

    private enum ProjectOpening {
        case opened
        /// The folder is no chat project the runtime lists.
        case unlisted
        case failed(String)
    }

    /// Whether a running runtime serves `root` now. One chat runtime serves every chat project, so it is asked
    /// to move there first; what it already runs for another project keeps going.
    func serve(_ root: URL, on pooled: PooledRuntime) async -> Bool {
        if Self.sameFolder(pooled.served, root) { return true }
        guard pooled.mode == .chat,
              case .opened = await openChatProject(at: root, port: pooled.port, token: pooled.token)
        else { return false }
        pooled.served = root
        return true
    }

    /// Asks a chat runtime for the project at `root`: it serves whichever its last client left it on.
    private func openChatProject(at root: URL, port: Int, token: String) async -> ProjectOpening {
        guard let base = URL(string: "http://127.0.0.1:\(port)") else { return .unlisted }
        let listed = await RuntimeActionCall.run(
            "listProjects", params: ["detail": true], baseURL: base, token: token
        )
        guard let id = RuntimeAttach.projectId(forRoot: root, in: listed) else { return .unlisted }
        let answer = await RuntimeActionCall.run(
            "openChatProject", params: ["projectId": id], baseURL: base, token: token
        ) as? [String: Any]
        if answer?["success"] as? Bool == true { return .opened }
        let reason = answer?["error"] as? String ?? RuntimeAttach.silentMessage
        return .failed(String(localized: "Could not open the project: \(reason)"))
    }
}
