// RuntimeEnvironment.swift
// Shared detection of "inert" boots — contexts where the app must not perform
// side effects that could touch a live session (Harness 2.0 §7.3).
//
// The concrete incident: an XCTest host launching the app reached into
// ~/.mokun/run and killed a running dev session. Under XCTest — or when
// MOKUN_INERT=1 is set — the app skips process reaping and runtime spawning.

import Foundation

enum MokunRuntimeEnvironment {
    /// True when running under XCTest or with MOKUN_INERT=1. In these contexts
    /// the app must never reap processes, spawn runtimes, or mutate lease files.
    static var isInert: Bool {
        let env = ProcessInfo.processInfo.environment
        if env["XCTestConfigurationFilePath"] != nil { return true }
        if env["MOKUN_INERT"] == "1" { return true }
        return false
    }
}

/// Wall-time marks for the session open/switch/list pipeline, logged only with
/// MOKUN_SESSION_TIMING=1 (`launchctl setenv MOKUN_SESSION_TIMING 1`, relaunch).
/// The runtime logs the same `[session-timing]` prefix under the same flag, so
/// one interactive switch correlates across both halves of the IPC boundary.
enum SessionTiming {
    static let enabled = ProcessInfo.processInfo.environment["MOKUN_SESSION_TIMING"] == "1"

    /// First half of a mark: the clock, or nil while the gate is off.
    static func begin() -> DispatchTime? {
        enabled ? DispatchTime.now() : nil
    }

    /// Ends a mark begun with `begin()`. Safe to call from `defer`, so early
    /// returns are still measured.
    static func end(_ op: String, _ began: DispatchTime?) {
        guard let began else { return }
        let elapsedMs = Double(DispatchTime.now().uptimeNanoseconds - began.uptimeNanoseconds) / 1_000_000
        NSLog("[session-timing] %@ %.0fms", op, elapsedMs)
    }

    /// Wraps a synchronous section (or a detached task body) in one mark.
    static func mark<T>(_ op: String, _ body: () throws -> T) rethrows -> T {
        let began = begin()
        defer { end(op, began) }
        return try body()
    }

    /// `mark` for an awaited section (RPC round trips). Main-actor isolated so
    /// a non-Sendable body closure stays in its caller's region.
    @MainActor
    static func markAsync<T>(_ op: String, _ body: () async throws -> T) async rethrows -> T {
        let began = begin()
        defer { end(op, began) }
        return try await body()
    }
}
