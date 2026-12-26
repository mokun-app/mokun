// RuntimeStartupWarm.swift
// Reads the runtime's startup files in parallel while it starts.

import Foundation

/// An on-access scanner (Microsoft Defender for Mac, other endpoint security) checks every file on its
/// first open after an install, an update, a reboot or a signature update. Node opens its ~3,400 startup
/// modules one after another, so those checks run in series in front of every cold start (measured with
/// Defender on Windows: ~40 s). Opened here on every core at once, the checks run side by side and Node
/// finds the files checked. The list is recorded when the runtime is bundled
/// (`scripts/record-startup-files.mjs`); the Tauri shell's twin is `startup_warm.rs`. Without a scanner the
/// reads are a few hundred milliseconds of background I/O.
enum RuntimeStartupWarm {
    /// Beside the runtime's `host-dist`, one '/'-separated relative path per line.
    static let listName = "startup-files.txt"

    /// The listed files under `root`; lines that are empty, absolute or climb out of the root are skipped.
    static func startupFiles(root: URL, list: String) -> [URL] {
        list.split(whereSeparator: \.isNewline).compactMap { line in
            let relative = line.trimmingCharacters(in: .whitespaces)
            let parts = relative.split(separator: "/", omittingEmptySubsequences: false)
            guard !relative.isEmpty, !relative.hasPrefix("/"),
                  parts.allSatisfy({ !$0.isEmpty && $0 != "." && $0 != ".." })
            else { return nil }
            return root.appendingPathComponent(relative)
        }
    }

    /// Starts the parallel reads and returns at once; a bundle without a list reads nothing.
    static func warm(root: String) {
        let rootURL = URL(fileURLWithPath: root, isDirectory: true)
        guard let list = try? String(contentsOf: rootURL.appendingPathComponent(listName), encoding: .utf8)
        else { return }
        let files = startupFiles(root: rootURL, list: list)
        let lanes = max(1, ProcessInfo.processInfo.activeProcessorCount)
        DispatchQueue.global(qos: .utility).async {
            DispatchQueue.concurrentPerform(iterations: lanes) { lane in
                for file in stride(from: lane, to: files.count, by: lanes) {
                    _ = try? Data(contentsOf: files[file])
                }
            }
        }
    }
}
