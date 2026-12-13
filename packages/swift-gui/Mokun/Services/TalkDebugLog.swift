// Services/TalkDebugLog.swift
// Timings and decisions of talk mode, written only when asked for: the environment variable
// `MOKUN_TALK_DEBUG=1` or the user default `talkDebugLog`. It never carries what the user said,
// only how much of it (`describe`).

import Foundation

enum TalkDebugLog {
    /// The log is cut to its newest half when it grows past this.
    /// @provenance cap
    static let maxBytes = 512 * 1024

    static var isEnabled: Bool {
        ProcessInfo.processInfo.environment["MOKUN_TALK_DEBUG"] == "1"
            || UserDefaults.standard.bool(forKey: MokunDefaultsKey.talkDebugLog)
    }

    /// What a log line may say about user text: its size.
    static func describe(_ text: String) -> String { "\(text.count) characters" }

    private static let url = FileManager.default.homeDirectoryForCurrentUser
        .appendingPathComponent("Library/Logs/mokun-talk-debug.log")

    static func write(_ line: @autoclosure () -> String) {
        guard isEnabled else { return }
        let entry = Data("\(Date()) \(line())\n".utf8)
        trimIfNeeded()
        if let handle = try? FileHandle(forWritingTo: url) {
            handle.seekToEndOfFile(); handle.write(entry); try? handle.close()
        } else {
            try? entry.write(to: url)
        }
    }

    private static func trimIfNeeded() {
        guard let size = (try? FileManager.default.attributesOfItem(atPath: url.path))?[.size] as? Int,
              size > maxBytes, let data = try? Data(contentsOf: url) else { return }
        let tail = data.suffix(maxBytes / 2)
        // Start on a whole line.
        let start = tail.firstIndex(of: UInt8(ascii: "\n")).map { tail.index(after: $0) } ?? tail.startIndex
        try? Data(tail[start...]).write(to: url)
    }
}
