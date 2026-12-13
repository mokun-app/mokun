// Services/RuntimeLogSink.swift
// The one writer of `runtime.log`, shared by every spawned runtime.

import Foundation
import Darwin

/// Chat and code runtimes run concurrently and each pipes its stderr here. A
/// file handle per runtime would keep one offset per handle and overwrite the
/// others mid-line, so the sink owns a single `O_APPEND` descriptor and every
/// write goes through one serial queue. Each runtime gets a `LineWriter` that
/// re-cuts the pipe chunks into whole lines, one `write(2)` per line.
final class RuntimeLogSink: @unchecked Sendable {
    static let shared = RuntimeLogSink(directory: MokunAppPaths.applicationSupportRoot
        .appendingPathComponent("logs", isDirectory: true))
    static let companion = RuntimeLogSink(
        directory: MokunAppPaths.applicationSupportRoot.appendingPathComponent("logs", isDirectory: true),
        fileName: "companion.log"
    )

    static let fileName = "runtime.log"
    static let maxFileBytes: Int64 = 10 * 1024 * 1024
    /// Rotated copies kept next to the live file (`runtime.log.1` … `.3`).
    static let rotatedGenerations = 3
    /// A partial line this long is flushed as a line of its own.
    static let maxPartialLineBytes = 64 * 1024
    private static let newline: UInt8 = 0x0A

    let directoryURL: URL
    let path: String
    fileprivate let queue = DispatchQueue(label: "mokun.runtime-log")
    private var descriptor: Int32 = -1
    private var size: Int64 = 0

    init(directory: URL, fileName: String = RuntimeLogSink.fileName) {
        directoryURL = directory
        path = directory.appendingPathComponent(fileName).path
        Self.restrictPermissions(directory: directory, path: path)
    }

    /// Runtime lines carry paths and provider error text: owner-only,
    /// for the directory and every file in it, including those an earlier build left at 0644.
    private static func restrictPermissions(directory: URL, path: String) {
        let manager = FileManager.default
        try? manager.createDirectory(at: directory, withIntermediateDirectories: true)
        try? manager.setAttributes([.posixPermissions: 0o700], ofItemAtPath: directory.path)
        for generation in 0...rotatedGenerations {
            let file = generation == 0 ? path : "\(path).\(generation)"
            if manager.fileExists(atPath: file) {
                try? manager.setAttributes([.posixPermissions: 0o600], ofItemAtPath: file)
            }
        }
    }

    deinit {
        if descriptor >= 0 { close(descriptor) }
    }

    /// A writer for one runtime's stderr pipe.
    func makeLineWriter() -> LineWriter {
        LineWriter(sink: self)
    }

    /// Blocks until every write queued so far has reached the file.
    func drain() {
        queue.sync {}
    }

    // MARK: - Queue-confined file access

    fileprivate func appendOnQueue(_ line: Data) {
        openIfNeeded()
        guard descriptor >= 0 else { return }
        if size > 0, size + Int64(line.count) > Self.maxFileBytes {
            rotate()
            openIfNeeded()
            guard descriptor >= 0 else { return }
        }
        writeAll(line)
        size += Int64(line.count)
    }

    private func openIfNeeded() {
        guard descriptor < 0 else { return }
        let opened = Darwin.open(path, O_WRONLY | O_APPEND | O_CREAT | O_CLOEXEC, 0o600)
        guard opened >= 0 else { return }
        fchmod(opened, 0o600)
        descriptor = opened
        var info = stat()
        size = fstat(opened, &info) == 0 ? Int64(info.st_size) : 0
    }

    private func rotate() {
        if descriptor >= 0 {
            close(descriptor)
            descriptor = -1
        }
        unlink(generationPath(Self.rotatedGenerations))
        for generation in (0..<Self.rotatedGenerations).reversed() {
            rename(generationPath(generation), generationPath(generation + 1))
            chmod(generationPath(generation + 1), 0o600)
        }
        size = 0
    }

    private func generationPath(_ generation: Int) -> String {
        generation == 0 ? path : "\(path).\(generation)"
    }

    private func writeAll(_ data: Data) {
        let target = descriptor
        data.withUnsafeBytes { (raw: UnsafeRawBufferPointer) in
            guard var cursor = raw.baseAddress else { return }
            var remaining = raw.count
            while remaining > 0 {
                let written = Darwin.write(target, cursor, remaining)
                if written < 0 {
                    if errno == EINTR { continue }
                    return
                }
                if written == 0 { return }
                cursor = cursor.advanced(by: written)
                remaining -= written
            }
        }
    }

    // MARK: - Per-runtime line buffering

    /// Accumulates one pipe's bytes and hands the sink whole lines. Its buffer
    /// is only touched on the sink queue, so `feed` is safe from any thread.
    final class LineWriter: @unchecked Sendable {
        private let sink: RuntimeLogSink
        private var pending = Data()

        fileprivate init(sink: RuntimeLogSink) {
            self.sink = sink
        }

        func feed(_ chunk: Data) {
            sink.queue.async { self.consume(chunk) }
        }

        /// EOF: the unterminated remainder becomes a final line.
        func finish() {
            sink.queue.async { self.flushPending() }
        }

        private func consume(_ chunk: Data) {
            pending.append(chunk)
            var lineStart = pending.startIndex
            while let newline = pending[lineStart...].firstIndex(of: RuntimeLogSink.newline) {
                let lineEnd = pending.index(after: newline)
                sink.appendOnQueue(Data(pending[lineStart..<lineEnd]))
                lineStart = lineEnd
            }
            if lineStart > pending.startIndex {
                pending.removeSubrange(pending.startIndex..<lineStart)
            }
            if pending.count > RuntimeLogSink.maxPartialLineBytes {
                flushPending()
            }
        }

        private func flushPending() {
            guard !pending.isEmpty else { return }
            var line = pending
            line.append(RuntimeLogSink.newline)
            pending.removeAll()
            sink.appendOnQueue(line)
        }
    }
}
