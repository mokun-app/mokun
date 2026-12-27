// Services/RuntimeManagerProcessSpawn.swift
// Runtime process spawning, startup handshake, and bundle discovery
// extracted from RuntimeManager.swift.

import Foundation
import Darwin

extension RuntimeManager {
    // MARK: - Process spawning

    /// How long a runtime may take to print its ready line; cold starts from a
    /// bundled .app (first-launch module scan, deferred init) can exceed 30 s.
    nonisolated static var startupTimeoutSeconds: Int { 90 }

    /// The runtime of a folder: a process of this app, or, when another client's runtime already
    /// serves it, an attachment to that one. Does not touch the active connection — callers decide
    /// whether to activate the result.
    func spawnRuntime(
        workspace: URL,
        mode: MokunSurfaceMode,
        key: String,
        userInitiated: Bool
    ) async -> PooledRuntime? {
        let request = RuntimeRequest(workspace: workspace, mode: mode, key: key, userInitiated: userInitiated)
        guard let tools = spawnTools(userInitiated: userInitiated) else { return nil }
        for attempt in 1...RuntimeAttach.attempts {
            switch await startRuntime(request, tools: tools) {
            case .started(let pooled): return pooled
            case .failed: return nil
            case .refused(let refusal):
                switch await attach(to: refusal, for: request, expectedBuildHash: tools.bundle.buildHash) {
                case .attached(let pooled): return pooled
                case .failed(let message):
                    reportSpawnFailure(message, userInitiated: isWaitedOn(request))
                    return nil
                case .retry:
                    if attempt < RuntimeAttach.attempts { try? await Task.sleep(for: RuntimeAttach.retryPause) }
                }
            }
        }
        reportSpawnFailure(RuntimeAttach.silentMessage, userInitiated: isWaitedOn(request))
        return nil
    }

    /// The node binary and runtime bundle to start, or nil after reporting what is missing.
    private func spawnTools(userInitiated: Bool) -> (node: String, bundle: RuntimeBundle)? {
        if let spawnToolsOverride { return spawnToolsOverride }
        guard let node = findNodeBinary() else {
            reportSpawnFailure(
                String(localized: "Node.js not found. Checked /opt/homebrew/bin/node, /usr/local/bin/node, ~/.nvm, and ~/.local/share/fnm. Install Node.js via Homebrew (brew install node) or nvm."),
                userInitiated: userInitiated
            )
            return nil
        }
        guard let bundle = findRuntimeBundle() else {
            reportSpawnFailure(runtimeMissingMessage, userInitiated: userInitiated)
            return nil
        }
        return (node, bundle)
    }

    /// A failure only takes over the window when this spawn is for what the user waits on.
    private func isWaitedOn(_ request: RuntimeRequest) -> Bool {
        request.userInitiated
            && Self.poolKey(workspace: currentWorkspace ?? request.workspace, mode: surfaceMode) == request.key
    }

    private enum StartOutcome {
        case started(PooledRuntime)
        case refused(RuntimeRefusal)
        case failed
    }

    /// One `gui run`: spawn it and wait for the line it prints.
    private func startRuntime(
        _ request: RuntimeRequest, tools: (node: String, bundle: RuntimeBundle)
    ) async -> StartOutcome {
        RuntimeStartupWarm.warm(root: tools.bundle.root)
        let pipe = Pipe()
        let proc = makeRuntimeProcess(request, tools: tools, output: pipe)
        do {
            try proc.run()
        } catch {
            reportSpawnFailure(
                String(localized: "Failed to start runtime: \(error.localizedDescription)"),
                userInitiated: request.userInitiated
            )
            return .failed
        }

        bootingProcesses.append(proc)
        defer { bootingProcesses.removeAll { $0 === proc } }

        // Foundation's `Process` already leads the child's own process group
        // (pgid == pid), so `kill(-pid, …)` reaches the runtime and its MCP children.

        switch await readStartupLine(from: pipe) {
        case .refused(let refusal):
            return .refused(refusal)
        case .ready(let port, let token, let buildHash):
            return await connectSpawned(
                proc, port: port, token: token ?? "", readyBuildHash: buildHash,
                for: request, bundle: tools.bundle
            )
        case nil:
            reportSpawnFailure(
                runtimeStartupFailureMessage(
                    base: String(localized: "Runtime did not become ready within 90 seconds."),
                    logPath: RuntimeLogSink.shared.path
                ),
                userInitiated: isWaitedOn(request)
            )
            Self.terminate(proc, grace: Self.terminationGraceSeconds, blocking: false)
            return .failed
        }
    }

    private func connectSpawned(
        _ proc: Process, port: Int, token: String, readyBuildHash: String?,
        for request: RuntimeRequest, bundle: RuntimeBundle
    ) async -> StartOutcome {
        expectedBuildHash = bundle.buildHash ?? expectedBuildHash
        let handshake = await performIdentityHandshake(
            port: port,
            token: token,
            readyBuildHash: readyBuildHash,
            expectedBuildHash: expectedBuildHash
        )
        if handshake.blocksConnect {
            reportSpawnFailure(
                handshake.mismatch?.bannerMessage ?? String(localized: "Runtime protocol mismatch."),
                userInitiated: request.userInitiated
            )
            Self.terminate(proc, grace: Self.terminationGraceSeconds, blocking: false)
            return .failed
        }
        identityMismatch = handshake.mismatch
        // Background and phone-woken runtimes are never attached to the window, which is
        // otherwise the only path that hands a runtime its provider keys.
        if let base = URL(string: "http://127.0.0.1:\(port)") {
            await RuntimeKeySeed.seed(baseURL: base, token: token)
        }
        return .started(PooledRuntime(
            key: request.key,
            workspace: Self.processWorkspace(for: request.workspace, mode: request.mode),
            mode: request.mode,
            process: proc,
            port: port,
            token: token,
            served: request.workspace
        ))
    }

    private func makeRuntimeProcess(
        _ request: RuntimeRequest, tools: (node: String, bundle: RuntimeBundle), output: Pipe
    ) -> Process {
        let proc = Process()
        proc.executableURL = URL(fileURLWithPath: tools.node)
        // One chat runtime serves every chat project: it runs in the Chat
        // Workspace and opens `workspace` (the project) first.
        let processRoot = Self.processWorkspace(for: request.workspace, mode: request.mode)
        proc.arguments = [tools.bundle.entry, "gui", "run", "--workspace", processRoot.path, "--port", "0"]
        proc.currentDirectoryURL = URL(fileURLWithPath: tools.bundle.root, isDirectory: true)
        var environment = Self.runtimeEnvironment(bundle: tools.bundle)
        environment["MOKUN_GUI_MODE"] = request.mode.rawValue
        if request.mode == .chat, !Self.sameFolder(processRoot, request.workspace) {
            environment["MOKUN_CHAT_PROJECT_ROOT"] = request.workspace.path
        } else {
            environment.removeValue(forKey: "MOKUN_CHAT_PROJECT_ROOT")
        }
        // Pipe stderr into the shared runtime.log for diagnostics
        let logSink = RuntimeLogSink.shared
        environment["MOKUN_LOG_DIR"] = logSink.directoryURL.path
        proc.environment = environment
        proc.standardOutput = output
        let stderrWriter = logSink.makeLineWriter()
        let stderrPipe = Pipe()
        stderrPipe.fileHandleForReading.readabilityHandler = { handle in
            let data = handle.availableData
            // EOF (child exited) must detach the handler — an installed handler
            // keeps firing on empty reads forever, pegging a background core
            // per ever-spawned runtime. Mirrors the stdout handler cleanup.
            guard !data.isEmpty else {
                stderrWriter.finish()
                handle.readabilityHandler = nil
                return
            }
            stderrWriter.feed(data)
        }
        proc.standardError = stderrPipe
        proc.qualityOfService = .userInitiated

        // Pool-aware termination handling: drop the runtime from the pool;
        // only surface a crash if it was the ACTIVE runtime.
        proc.terminationHandler = { [weak self] p in
            Task { @MainActor [weak self] in
                self?.runtimeExited(status: p.terminationStatus) {
                    if case .spawned(let process) = $0.host { return process === p }
                    return false
                }
            }
        }
        return proc
    }

    /// The environment every runtime process gets, GUI and companion alike.
    nonisolated static func runtimeEnvironment(bundle: RuntimeBundle) -> [String: String] {
        var environment = ProcessInfo.processInfo.environment
        environment["MOKUN_FORCE_FILE_BACKED_SHELL"] = "1"
        environment["MOKUN_BUNDLE_ROOT"] = bundle.root
        // Every runtime the Mac starts gets its provider keys from the Keychain after boot
        // (`RuntimeKeySeed`); until then its submits wait for them instead of calling without.
        environment["MOKUN_PROVIDER_KEYS_FROM_HOST"] = "1"
        MokunAppPaths.applyNodeCompileCache(to: &environment)
        // Let the runtime watch us: if we're killed abruptly (Xcode Stop =
        // SIGKILL, Force-Quit, crash) applicationWillTerminate never fires, so
        // the runtime self-terminates when it sees this pid disappear.
        environment["MOKUN_PARENT_PID"] = String(ProcessInfo.processInfo.processIdentifier)
        if let nodeModules = bundle.nodeModulesPath {
            let existing = environment["NODE_PATH"] ?? ""
            environment["NODE_PATH"] = existing.isEmpty ? nodeModules : "\(nodeModules):\(existing)"
        }
        // Expose the app's Resources directory so the runtime can locate bundled
        // tools (e.g. the codegraph wrapper script) and add them to PATH when
        // spawning MCP subprocesses. Handle both direct and nested layout.
        if let resourcesPath = Bundle.main.resourceURL?.path {
            let nestedPath = (resourcesPath as NSString).appendingPathComponent("Resources")
            let nestedNode = (nestedPath as NSString).appendingPathComponent("node")
            environment["MOKUN_RESOURCES"] =
                FileManager.default.fileExists(atPath: nestedNode) ? nestedPath : resourcesPath
        }
        return environment
    }

    struct HandshakeResult {
        let mismatch: RuntimeIdentityMismatch?
        var blocksConnect: Bool { mismatch?.blocksConnect == true }
    }

    func performIdentityHandshake(
        port: Int,
        token: String,
        readyBuildHash: String?,
        expectedBuildHash: String?
    ) async -> HandshakeResult {
        let health = await RuntimeHealthProbe.fetch(port: port, token: token)

        let payload = health ?? RuntimeHealthPayload(
            ok: true,
            buildHash: readyBuildHash,
            protocolVersion: RuntimeProtocol.expectedVersion
        )
        let mismatch = RuntimeHealthProbe.evaluate(
            expectedBuildHash: expectedBuildHash,
            health: payload
        )
        return HandshakeResult(mismatch: mismatch)
    }

    // MARK: - Binary / Entry Discovery

    func findNodeBinary() -> String? {
        // 1. Bundled node inside the .app (fully self-contained distribution)
        //    Check both the direct path and one level nested (Xcode folder-ref quirk)
        let resourceURL = Bundle.main.resourceURL
        let nodeCandidates = [
            resourceURL?.appendingPathComponent("node").path,
            resourceURL?.appendingPathComponent("Resources/node").path
        ].compactMap { $0 }

        for candidate in nodeCandidates {
            if FileManager.default.isExecutableFile(atPath: candidate) {
                return candidate
            }
        }

        let homeDir = FileManager.default.homeDirectoryForCurrentUser.path

        // 2. Explicit candidates — GUI apps don't inherit the user's PATH so we
        //    must enumerate known locations. Ordered by likelihood on a dev machine.
        let candidates = [
            // Homebrew Apple Silicon (default since M1)
            "/opt/homebrew/bin/node",
            // Homebrew Intel
            "/usr/local/bin/node",
            // System node (rare on macOS)
            "/usr/bin/node",
            // nvm default alias (most common dev setup)
            "\(homeDir)/.nvm/alias/default",   // symlink → version dir
        ]

        for path in candidates {
            // Handle the nvm alias symlink: it points to a version string like "20.11.0"
            if path.hasSuffix("/alias/default") {
                if let alias = try? String(contentsOfFile: path, encoding: .utf8)
                    .trimmingCharacters(in: .whitespacesAndNewlines) {
                    let nvmNode = "\(homeDir)/.nvm/versions/node/v\(alias.hasPrefix("v") ? String(alias.dropFirst()) : alias)/bin/node"
                    if FileManager.default.isExecutableFile(atPath: nvmNode) {
                        return nvmNode
                    }
                }
                // Also try scanning nvm versions dir for any installed version
                let versionsDir = "\(homeDir)/.nvm/versions/node"
                if let versions = try? FileManager.default.contentsOfDirectory(atPath: versionsDir) {
                    if let latest = Self.latestNodeVersion(in: versions) {
                        let nvmNode = "\(versionsDir)/\(latest)/bin/node"
                        if FileManager.default.isExecutableFile(atPath: nvmNode) {
                            return nvmNode
                        }
                    }
                }
                continue
            }
            if FileManager.default.isExecutableFile(atPath: path) {
                return path
            }
        }

        // 3. fnm (Fast Node Manager) — stores versions under ~/.local/share/fnm
        let fnmBase = "\(homeDir)/.local/share/fnm/node-versions"
        if let versions = try? FileManager.default.contentsOfDirectory(atPath: fnmBase) {
            if let latest = Self.latestNodeVersion(in: versions) {
                let fnmNode = "\(fnmBase)/\(latest)/installation/bin/node"
                if FileManager.default.isExecutableFile(atPath: fnmNode) {
                    return fnmNode
                }
            }
        }

        return nil
    }

    /// The highest `vMAJOR.MINOR.PATCH` directory name, compared numerically
    /// (a plain string sort ranks `v9.x` above `v20.x`).
    nonisolated static func latestNodeVersion(in names: [String]) -> String? {
        func parts(_ name: String) -> [Int]? {
            guard name.hasPrefix("v") else { return nil }
            let numbers = name.dropFirst().split(separator: ".").map { Int($0) }
            return numbers.contains(nil) || numbers.isEmpty ? nil : numbers.compactMap { $0 }
        }
        return names
            .compactMap { name in parts(name).map { (name, $0) } }
            .max { $0.1.lexicographicallyPrecedes($1.1) }?.0
    }

    struct RuntimeBundle {
        let entry: String
        let root: String
        let nodeModulesPath: String?
        let buildHash: String?
    }

    func runtimeStartupFailureMessage(base: String, logPath: String, sink: RuntimeLogSink = .shared) -> String {
        sink.drain()
        guard let log = try? String(contentsOfFile: logPath, encoding: .utf8) else {
            return "\(base) See ~/Library/Application Support/mokun/logs/runtime.log"
        }
        let tail = log.split(whereSeparator: \.isNewline).suffix(12).joined(separator: "\n")
        guard !tail.isEmpty else {
            return "\(base) See ~/Library/Application Support/mokun/logs/runtime.log"
        }
        return "\(base)\n\nRecent runtime log:\n\(tail)"
    }

    /// Single runtime resolution point (§7.7) with an explicit, logged order.
    ///
    /// Debug builds prefer the repo's freshly built `packages/host/dist`, so a
    /// stale bundled copy inside Resources can never mask a fix.
    ///
    /// A **release** build resolves the bundled runtime or nothing. It used to
    /// fall back to scanning `~/Developer/*/mokun/packages/host/dist` as a last
    /// resort — meaning a shipped `/Applications/Mokun.app` with a damaged bundle
    /// would silently boot a developer checkout instead of saying it is broken.
    /// Set `MOKUN_DEV_RUNTIME=1` to opt back in for a release-configuration build
    /// you are debugging locally.
    func findRuntimeBundle() -> RuntimeBundle? {
        if devRuntimeAllowed, let dev = devRuntimeBundle() {
            NSLog("[mokun] runtime resolved: dev repo dist at %@", dev.entry)
            return dev
        }
        if let bundled = bundledRuntimeBundle() {
            NSLog("[mokun] runtime resolved: bundled Resources/runtime at %@", bundled.entry)
            return bundled
        }
        NSLog("[mokun] runtime resolution failed: no bundled runtime found")
        return nil
    }

    /// A developer sees the build step; a user with a shipped app sees the only
    /// thing that helps them. Telling a user to run a repo script is noise.
    var runtimeMissingMessage: String {
        #if DEBUG
        return String(localized: "Mokun runtime not found. Run `./scripts/bundle-runtime.sh` then rebuild the macOS app.")
        #else
        return String(localized: "Mokun runtime not found — this installation is incomplete. Reinstall Mokun to restore it.")
        #endif
    }

    /// Whether the repo checkout may be used as a runtime source.
    var devRuntimeAllowed: Bool {
        #if DEBUG
        return true
        #else
        return ProcessInfo.processInfo.environment["MOKUN_DEV_RUNTIME"] == "1"
        #endif
    }

    func bundledRuntimeBundle() -> RuntimeBundle? {
        func bundleAt(base: URL, entryRelative: String, buildHash: String? = nil) -> RuntimeBundle? {
            let entryURL = base.appendingPathComponent(entryRelative)
            guard FileManager.default.fileExists(atPath: entryURL.path) else { return nil }
            let root = base.path
            let nodeModules = base.appendingPathComponent("node_modules").path
            let nodeModulesPath = FileManager.default.fileExists(atPath: nodeModules) ? nodeModules : nil
            return RuntimeBundle(
                entry: entryURL.path,
                root: root,
                nodeModulesPath: nodeModulesPath,
                buildHash: buildHash
            )
        }

        if let resourceURL = Bundle.main.resourceURL {
            let manifestCandidates = [
                resourceURL.appendingPathComponent("runtime/manifest.json"),
                resourceURL.appendingPathComponent("Resources/runtime/manifest.json")
            ]
            for manifestURL in manifestCandidates {
                if let data = try? Data(contentsOf: manifestURL),
                   let json = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
                   let entry = json["entry"] as? String,
                   let bundle = bundleAt(
                    base: manifestURL.deletingLastPathComponent(),
                    entryRelative: entry,
                    buildHash: json["buildHash"] as? String
                   ) {
                    return bundle
                }
            }

            // Manifest missing/corrupt: fall back to the same bundled runtime by
            // its known entry path. There is intentionally no fallback to any
            // other copy — Resources/runtime is the only runtime in the app.
            let fallbackCandidates: [(URL, String)] = [
                (resourceURL, "runtime/host-dist/bin.js"),
                (resourceURL, "Resources/runtime/host-dist/bin.js")
            ]
            for (base, entryRelative) in fallbackCandidates {
                if let bundle = bundleAt(base: base, entryRelative: entryRelative) {
                    if bundle.nodeModulesPath == nil, let resourcePath = Bundle.main.resourceURL?.path {
                        let nested = [
                            (resourcePath as NSString).appendingPathComponent("runtime/node_modules"),
                            (resourcePath as NSString).appendingPathComponent("Resources/runtime/node_modules")
                        ]
                        if let modules = nested.first(where: { FileManager.default.fileExists(atPath: $0) }) {
                            return RuntimeBundle(
                                entry: bundle.entry,
                                root: bundle.root,
                                nodeModulesPath: modules,
                                buildHash: nil
                            )
                        }
                    }
                    return bundle
                }
            }
        }
        return nil
    }

    func devRuntimeBundle() -> RuntimeBundle? {
        let homeDir = FileManager.default.homeDirectoryForCurrentUser.path
        let devCandidates: [String] = [
            "\(homeDir)/Developer/mokun/packages/host/dist/bin.js",
            "\(homeDir)/dev/mokun/packages/host/dist/bin.js",
            "\(homeDir)/projects/mokun/packages/host/dist/bin.js",
            "\(homeDir)/code/mokun/packages/host/dist/bin.js",
        ]
        var entries = devCandidates
        let developerDir = URL(fileURLWithPath: homeDir).appendingPathComponent("Developer")
        let siblings = (try? FileManager.default.contentsOfDirectory(at: developerDir, includingPropertiesForKeys: nil)) ?? []
        entries += siblings.map { $0.appendingPathComponent("mokun/packages/host/dist/bin.js").path }
        guard let found = entries.first(where: { FileManager.default.fileExists(atPath: $0) }) else { return nil }
        let rootURL = URL(fileURLWithPath: found).deletingLastPathComponent()
        let repoRootURL = rootURL.deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent()
        let nodeModules = repoRootURL.appendingPathComponent("node_modules").path
        let nodeModulesPath = FileManager.default.fileExists(atPath: nodeModules) ? nodeModules : nil
        return RuntimeBundle(entry: found, root: rootURL.path, nodeModulesPath: nodeModulesPath, buildHash: nil)
    }
}

