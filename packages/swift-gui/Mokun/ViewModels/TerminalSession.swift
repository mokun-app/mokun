// ViewModels/TerminalSession.swift
// One terminal tab: the user's own login shell on a runtime PTY. The runtime
// owns the process (`ipc/inspector-shell-tasks.ts`: start → long-poll read →
// raw key input → resize → kill); the screen draws its bytes.

import Foundation

/// What draws the shell's bytes — SwiftTerm in the app (`TerminalScreenView.swift`), a fake in tests.
@MainActor
protocol TerminalScreen: AnyObject {
    /// Raw terminal text, escape sequences intact.
    func feed(_ text: String)
    /// A line of Mokun's own (a shell exit notice), drawn after whatever the shell printed.
    func note(_ text: String)
    func reset()
    func focus()
    /// Size in cells once laid out.
    var size: (cols: Int, rows: Int)? { get }
    /// Keys the user typed, as the bytes the shell should read.
    var onInput: ((String) -> Void)? { get set }
    var onResize: ((_ cols: Int, _ rows: Int) -> Void)? { get set }
}

@MainActor
@Observable
final class TerminalSession {
    enum Phase: Equatable {
        case idle
        case starting
        case running
        /// The shell ended; the associated note was shown in the terminal.
        case exited(String)
    }

    private(set) var phase: Phase = .idle

    var isStarting: Bool { phase == .starting }
    var hasExited: Bool {
        if case .exited = phase { return true }
        return false
    }

    /// How long one read waits for output before the loop asks again; below the runtime's own cap.
    static let readWaitMs = 10_000
    /// Reads that may fail in a row before the shell counts as lost.
    static let maxReadFailures = 3
    /// PTY size until the screen reports its own.
    static let columns = 120
    static let rows = 32

    private var workspaceRoot: String?
    private let shell: InspectorShellTaskRunning
    private var screen: TerminalScreen?
    private var activeTaskId: String?
    /// UTF-16 offset into the shell's output (JS string index).
    private var readOffset = 0
    private var readTask: Task<Void, Never>?
    /// Bumped whenever a shell starts or ends, so a late reply never lands in the next one.
    private var generation = 0
    private var pendingSize: (cols: Int, rows: Int)?
    private var inputBuffer = ""
    private var isWriting = false
    /// Output that arrived before a screen was attached.
    private var unshown = ""
    /// Most output kept while no screen is attached.
    static let unshownLimit = 1_000_000
    /// Names the runtime the shell client talks to now; a shell belongs to the one it started on.
    private let runtimeIdentity: () -> String
    private var shellRuntime: String?

    /// Resolved inside the initializer, not as a default argument: a default is
    /// evaluated in a nonisolated context, so `.shared` (main-actor isolated)
    /// cannot be referenced there.
    init(shell: InspectorShellTaskRunning? = nil, runtimeIdentity: (() -> String)? = nil) {
        self.shell = shell ?? MokunAPIService.shared
        self.runtimeIdentity = runtimeIdentity ?? { MokunAPIService.shared.baseURL }
    }

    /// A dropped tab ends its shell; the read loop holds no strong reference, so nothing keeps the session alive.
    isolated deinit {
        readTask?.cancel()
        guard let taskId = activeTaskId, shellRuntime == runtimeIdentity() else { return }
        let shell = shell
        Task { _ = try? await shell.killInspectorShellTask(taskId) }
    }

    func attach(screen: TerminalScreen) {
        self.screen = screen
        screen.onInput = { [weak self] input in self?.send(input) }
        screen.onResize = { [weak self] cols, rows in self?.screenResized(cols: cols, rows: rows) }
        if !unshown.isEmpty {
            screen.feed(unshown)
            unshown = ""
        }
    }

    func focus() { screen?.focus() }

    /// A new workspace is a new shell in a fresh screen; the same one changes nothing.
    func configure(workspaceRoot: String?) {
        guard self.workspaceRoot != workspaceRoot else { return }
        endShell()
        self.workspaceRoot = workspaceRoot
        screen?.reset()
        unshown = ""
        if workspaceRoot?.isEmpty == false { startShell() } else { phase = .idle }
    }

    /// Ends the current shell (if any) and opens a new one in the same screen.
    func restart() {
        endShell()
        if workspaceRoot?.isEmpty == false { startShell() }
    }

    func stop() {
        endShell()
        phase = .idle
    }

    // MARK: - Shell lane

    private func startShell() {
        generation += 1
        let mine = generation
        phase = .starting
        let size = pendingSize ?? screen?.size ?? (Self.columns, Self.rows)
        Task { await begin(generation: mine, size: size) }
    }

    private func begin(generation mine: Int, size: (cols: Int, rows: Int)) async {
        let started: InspectorShellTaskStart
        do {
            started = try await shell.startInspectorShellTask(cols: size.cols, rows: size.rows)
        } catch {
            if mine == generation { finish(note: String(localized: "could not start the shell: \(error.localizedDescription)")) }
            return
        }
        guard mine == generation else {
            // Closed or replaced before the shell existed — don't leave it running.
            if let orphan = started.taskId { _ = try? await shell.killInspectorShellTask(orphan) }
            return
        }
        guard started.success, let taskId = started.taskId else {
            finish(note: String(localized: "could not start the shell: \(started.error ?? "")"))
            return
        }
        activeTaskId = taskId
        shellRuntime = runtimeIdentity()
        readOffset = 0
        phase = .running
        // The screen may have been laid out while the shell was starting.
        if let latest = pendingSize, latest != size {
            Task { _ = try? await shell.resizeInspectorShellTask(taskId, cols: latest.cols, rows: latest.rows) }
        }
        flushInput()
        readTask = Task { [weak self, shell] in
            // The long poll awaits without `self`, so a closed tab is released instead of kept by its own loop.
            var failures = 0
            while !Task.isCancelled {
                guard let offset = self?.offsetToRead(generation: mine) else { return }
                do {
                    let read = try await shell.readInspectorShellTask(taskId, offset: offset, waitMs: Self.readWaitMs)
                    guard let self, self.isCurrent(mine) else { return }
                    failures = 0
                    if self.apply(read) { return }
                } catch {
                    guard let self, self.isCurrent(mine) else { return }
                    failures += 1
                    if failures >= Self.maxReadFailures {
                        self.finish(note: String(localized: "lost the connection to the shell"))
                        return
                    }
                    try? await Task.sleep(for: .milliseconds(500 * failures))
                }
            }
        }
    }

    private func isCurrent(_ mine: Int) -> Bool { mine == generation }

    /// Where the next read starts; nil when this loop is stale, or the shell lives on a runtime that has gone
    /// (the new runtime knows no such task: the tab says so instead of reporting a lost connection).
    private func offsetToRead(generation mine: Int) -> Int? {
        guard isCurrent(mine) else { return nil }
        guard shellRuntime == runtimeIdentity() else {
            finish(note: String(localized: "the project changed; this shell belonged to the previous one"))
            return nil
        }
        return readOffset
    }

    /// Folds one read into the screen; true when the shell has ended.
    @discardableResult
    func apply(_ read: InspectorShellTaskRead) -> Bool {
        if let nextOffset = read.nextOffset {
            readOffset = nextOffset
        } else if !read.output.isEmpty {
            readOffset += read.output.utf16.count
        }
        if !read.output.isEmpty { show(read.output) }
        guard !read.isRunning else { return false }
        if !read.success {
            finish(note: String(localized: "lost the connection to the shell"))
        } else if let exitCode = read.exitCode {
            finish(note: String(localized: "shell exited with code \(exitCode)"))
        } else {
            finish(note: String(localized: "shell closed"))
        }
        return true
    }

    private func show(_ text: String) {
        if let screen {
            screen.feed(text)
        } else {
            unshown += text
            if unshown.utf16.count > Self.unshownLimit { unshown = String(unshown.suffix(Self.unshownLimit / 2)) }
        }
    }

    private func finish(note: String) {
        activeTaskId = nil
        readTask?.cancel()
        readTask = nil
        inputBuffer = ""
        phase = .exited(note)
        screen?.note(note)
    }

    private func endShell() {
        generation += 1
        readTask?.cancel()
        readTask = nil
        inputBuffer = ""
        guard let taskId = activeTaskId else { return }
        activeTaskId = nil
        // Another runtime does not know this task; killing there would hit the wrong shell.
        guard shellRuntime == runtimeIdentity() else { return }
        Task { _ = try? await shell.killInspectorShellTask(taskId) }
    }

    // MARK: - Input

    /// Keys typed into the screen. Raw and in order: what is typed while a
    /// write is in flight goes out as one chunk behind it.
    func send(_ input: String) {
        guard phase == .running || phase == .starting else { return }
        inputBuffer += input
        flushInput()
    }

    private func flushInput() {
        guard !isWriting, let taskId = activeTaskId, !inputBuffer.isEmpty else { return }
        isWriting = true
        let mine = generation
        Task { [weak self] in
            while let self, mine == self.generation, !self.inputBuffer.isEmpty {
                let chunk = self.inputBuffer
                self.inputBuffer = ""
                let ok = (try? await self.shell.writeInspectorShellTask(taskId, input: chunk)) ?? false
                if !ok { break }
            }
            self?.isWriting = false
        }
    }

    private func screenResized(cols: Int, rows: Int) {
        pendingSize = (cols, rows)
        guard let taskId = activeTaskId else { return }
        Task { _ = try? await shell.resizeInspectorShellTask(taskId, cols: cols, rows: rows) }
    }
}
